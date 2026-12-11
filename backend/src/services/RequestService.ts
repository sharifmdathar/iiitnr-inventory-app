import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../drizzle/db.js';
import { component, request, requestItem, user } from '../drizzle/schema.js';
import { RequestStatus, UserRole } from '../utils/enums.js';
import type { LocationValue, RequestStatusValue } from '../utils/enums.js';
import { notifyRequestsUpdated } from '../utils/events.js';
import { consumeOtp } from './otpStore.js';
import { computeLateFee } from './fine-policy.js';
import { istDaysBetween } from './date-utils.js';
import {
  BadRequestError,
  ExcessReturnQuantityError,
  InsufficientQuantityError,
  NotFoundError,
} from '../utils/errors.js';

export {
  consumeOtp,
  generateRequestOtp,
  invalidateOtpForRequest,
  isOtpLookupBlocked,
  recordOtpLookupFailure,
  clearOtpLookupFailures,
} from './otpStore.js';

export const REQUEST_RETURN_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;

export interface RequestItemInput {
  componentId: string;
  quantity: number;
}

export interface IssueItemInput {
  componentId: string;
  quantity: number;
}

export type ReturnOutcome = 'RETURNED' | 'CONSUMED' | 'LOST';

export interface ReturnItemInput {
  componentId: string;
  quantity: number;
  outcome?: ReturnOutcome;
}

export async function fetchRequestWithItems(id: string) {
  const [row] = await db.query.request.findMany({
    where: eq(request.id, id),
    with: { requestItems: { with: { component: true } } },
  });
  return row;
}

export type RequestWithRelations = Awaited<ReturnType<typeof fetchRequestWithItems>>;

export async function fetchFullRequest(id: string) {
  const [row] = await db.query.request.findMany({
    where: eq(request.id, id),
    with: {
      requestItems: { with: { component: true } },
      user_userId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
      user_targetFacultyId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
    },
  });
  return row;
}

export type FullRequest = Awaited<ReturnType<typeof fetchFullRequest>>;

export function shapeRequest(row: NonNullable<FullRequest>) {
  return {
    ...row,
    items: row.requestItems,
    user: row.user_userId,
    targetFaculty: row.user_targetFacultyId,
  };
}

export async function fetchExactAndShapeRequest(id: string) {
  const row = await fetchFullRequest(id);
  return row ? shapeRequest(row) : null;
}

export async function fetchAndShapeRequest(query: string) {
  const row = await fetchFullRequestByOtpOrId(query);
  return row ? shapeRequest(row) : null;
}

export async function fetchFullRequestByOtpOrId(query: string) {
  const trimmed = query.trim();
  if (!trimmed) return null;

  let row = await fetchFullRequest(trimmed);
  if (row) return row;

  if (/^\d{4}$/.test(trimmed)) {
    const requestId = consumeOtp(trimmed);
    if (requestId) {
      row = await fetchFullRequest(requestId);
      if (row) return row;
    }
  }

  const [prefixRow] = await db.query.request.findMany({
    where: (r, { ilike }) => ilike(r.id, `${trimmed}%`),
    orderBy: desc(request.createdAt),
    with: {
      requestItems: { with: { component: true } },
      user_userId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
      user_targetFacultyId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
    },
  });

  return prefixRow || null;
}

export async function updateRequestStatus(id: string, status: RequestStatusValue) {
  await db
    .update(request)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(request.id, id));
  notifyRequestsUpdated();
}

export async function validateFacultyExists(facultyId: string): Promise<boolean> {
  const facultyRow = await db.query.user.findFirst({
    columns: { id: true },
    where: (u, { eq, and }) => and(eq(u.id, facultyId), eq(u.role, UserRole.FACULTY)),
  });
  return Boolean(facultyRow);
}

export async function validateComponentsExist(componentIds: string[]): Promise<boolean> {
  const existingComponents = await db
    .select({ id: component.id })
    .from(component)
    .where(inArray(component.id, componentIds));
  return existingComponents.length === componentIds.length;
}

/** Distinct labs of a set of components, used to reject mixed-lab carts early. */
export async function getLabsForComponents(componentIds: string[]): Promise<LocationValue[]> {
  if (componentIds.length === 0) return [];
  const rows = await db
    .select({ location: component.location })
    .from(component)
    .where(inArray(component.id, componentIds));
  return [...new Set(rows.map((row) => row.location))];
}

export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface LockedComponent {
  id: string;
  name: string;
  location: LocationValue;
  availableQuantity: number;
  totalQuantity: number;
}

/**
 * Locks the given components FOR UPDATE in ascending id order. One consistent
 * order stops two transactions that touch overlapping components from
 * deadlocking each other.
 */
export async function lockComponentsOrdered(
  tx: DbTx,
  componentIds: string[],
): Promise<Map<string, LockedComponent>> {
  const sortedComponentIds = [...new Set(componentIds)].sort();
  if (sortedComponentIds.length === 0) {
    return new Map();
  }

  const rows = await tx
    .select({
      id: component.id,
      name: component.name,
      location: component.location,
      availableQuantity: component.availableQuantity,
      totalQuantity: component.totalQuantity,
    })
    .from(component)
    .where(inArray(component.id, sortedComponentIds))
    .orderBy(component.id)
    .for('update');

  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Gives reserved stock back to the components. Available never exceeds total,
 * which also keeps requests that pre-date reservation from inflating stock.
 */
async function releaseReservedStock(
  tx: DbTx,
  items: { componentId: string; quantity: number }[],
  nowIso: string,
) {
  const releaseByComponent = new Map<string, number>();
  for (const item of items) {
    releaseByComponent.set(
      item.componentId,
      (releaseByComponent.get(item.componentId) ?? 0) + item.quantity,
    );
  }

  const lockedComponents = await lockComponentsOrdered(tx, [...releaseByComponent.keys()]);
  for (const [componentId, quantity] of releaseByComponent) {
    const comp = lockedComponents.get(componentId);
    if (!comp) continue;

    await tx
      .update(component)
      .set({
        availableQuantity: Math.min(comp.totalQuantity, comp.availableQuantity + quantity),
        updatedAt: nowIso,
      })
      .where(eq(component.id, componentId));
  }
}

/**
 * Moves a request out of a stock-reserving state (PENDING or APPROVED). The
 * status is re-checked under the row lock, and REJECTED returns the reserved
 * stock in the same transaction.
 */
async function transitionReservedRequest(
  requestId: string,
  expectedStatus: RequestStatusValue,
  newStatus: RequestStatusValue,
) {
  if (newStatus !== RequestStatus.APPROVED && newStatus !== RequestStatus.REJECTED) {
    throw new BadRequestError(`cannot move a ${expectedStatus} request to ${newStatus}`);
  }

  const updatedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, requestId))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', requestId);
    }
    if (lockedRequest.status !== expectedStatus) {
      throw new BadRequestError(`request is no longer ${expectedStatus}`);
    }

    if (newStatus === RequestStatus.REJECTED) {
      const items = await tx
        .select()
        .from(requestItem)
        .where(eq(requestItem.requestId, requestId))
        .orderBy(requestItem.id)
        .for('update');
      await releaseReservedStock(tx, items, updatedAt);
    }

    await tx.update(request).set({ status: newStatus, updatedAt }).where(eq(request.id, requestId));
  });
  notifyRequestsUpdated();
}

/** PENDING -> APPROVED (stock stays reserved) or REJECTED (stock released). */
export async function updatePendingRequestStatusTransaction(
  existingRequest: { id: string },
  newStatus: RequestStatusValue,
) {
  await transitionReservedRequest(existingRequest.id, RequestStatus.PENDING, newStatus);
}

/** APPROVED -> REJECTED by Admin/LA: the reserved stock is released. */
export async function rejectApprovedRequestTransaction(existingRequest: { id: string }) {
  await transitionReservedRequest(
    existingRequest.id,
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
  );
}

/**
 * One-shot issue. Stock was reserved when the request was created, so issuing
 * does not decrement it again; whatever is NOT issued is released back to the
 * component immediately. A PARTIALLY_ISSUED request can never be issued again.
 */
export async function issueRequestTransaction(
  existingRequest: { id: string } | NonNullable<RequestWithRelations>,
  issueItems?: IssueItemInput[],
) {
  const fulfilledAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }
    if (lockedRequest.status !== RequestStatus.APPROVED) {
      throw new BadRequestError('only APPROVED requests can be issued');
    }

    const requestItems = await tx
      .select()
      .from(requestItem)
      .where(eq(requestItem.requestId, existingRequest.id))
      .orderBy(requestItem.id)
      .for('update');

    const plan = requestItems.map((item) => {
      const requestedQty = issueItems
        ? (issueItems.find((i) => i.componentId === item.componentId)?.quantity ?? 0)
        : item.quantity;
      return { item, issueQty: Math.min(Math.max(requestedQty, 0), item.quantity) };
    });

    const totalIssued = plan.reduce((sum, entry) => sum + entry.issueQty, 0);
    if (totalIssued <= 0) {
      throw new BadRequestError('at least one item must be issued');
    }

    const lockedComponents = await lockComponentsOrdered(
      tx,
      requestItems.map((item) => item.componentId),
    );

    let hasRemainingToFulfill = false;
    for (const { item, issueQty } of plan) {
      const lockedComp = lockedComponents.get(item.componentId);
      if (!lockedComp) {
        throw new NotFoundError('Component', item.componentId);
      }

      const unissuedQty = item.quantity - issueQty;

      await tx
        .update(requestItem)
        .set({ fulfilledQuantity: issueQty, updatedAt: fulfilledAt })
        .where(eq(requestItem.id, item.id));

      if (unissuedQty > 0) {
        hasRemainingToFulfill = true;
        await tx
          .update(component)
          .set({
            availableQuantity: Math.min(
              lockedComp.totalQuantity,
              lockedComp.availableQuantity + unissuedQty,
            ),
            updatedAt: fulfilledAt,
          })
          .where(eq(component.id, item.componentId));
      }
    }

    const returnDueAt = new Date(Date.now() + REQUEST_RETURN_LIMIT_MS).toISOString();
    const newStatus = hasRemainingToFulfill ? RequestStatus.PARTIALLY_ISSUED : RequestStatus.ISSUED;

    await tx
      .update(request)
      .set({
        status: newStatus,
        updatedAt: fulfilledAt,
        fulfilledAt,
        returnDueAt,
      })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function requestForRenewalTransaction(
  existingRequest: { id: string },
  lastRenewReason: string | undefined,
) {
  const requestedRenewalAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }

    await tx
      .update(request)
      .set({
        status: RequestStatus.REQUESTED_RENEW,
        updatedAt: requestedRenewalAt,
        lastRenewReason,
        renewalRequestedAt: requestedRenewalAt,
      })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function approveRenewRequestTransaction(existingRequest: { id: string }) {
  const renewedAt = new Date().toISOString();
  const newReturnDueAt = new Date(Date.now() + REQUEST_RETURN_LIMIT_MS).toISOString();

  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }

    await tx
      .update(request)
      .set({
        status: RequestStatus.RENEWED,
        updatedAt: renewedAt,
        returnDueAt: newReturnDueAt,
        lastRenewDate: renewedAt,
        renewalRequestedAt: null,
        renewalReminderSentAt: null,
      })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function rejectRenewRequestTransaction(
  existingRequest: { id: string },
  revertStatus: RequestStatusValue,
) {
  const rejectedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }

    await tx
      .update(request)
      .set({
        status: revertStatus,
        updatedAt: rejectedAt,
      })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function returnRequestTransaction(
  existingRequest: { id: string } | NonNullable<RequestWithRelations>,
  returnItems?: ReturnItemInput[],
  options: { preserveStatus?: boolean } = {},
) {
  const returnedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }

    const requestItems = await tx
      .select()
      .from(requestItem)
      .where(eq(requestItem.requestId, existingRequest.id))
      .orderBy(requestItem.id)
      .for('update');

    // Lock every component this return touches up front, in ascending id order,
    // so the order matches the other stock transactions and cannot deadlock.
    const lockedComponents = await lockComponentsOrdered(
      tx,
      requestItems
        .filter((item) => {
          const resolved =
            (item.returnedQuantity ?? 0) + (item.consumedQuantity ?? 0) + (item.lostQuantity ?? 0);
          if ((item.fulfilledQuantity ?? 0) - resolved <= 0) return false;
          if (!returnItems) return true;
          return returnItems.some((i) => i.componentId === item.componentId && i.quantity > 0);
        })
        .map((item) => item.componentId),
    );

    let hasIssuedRemaining = false;
    let hasAnyReturned = false;

    for (const item of requestItems) {
      const issuedQty = item.fulfilledQuantity ?? 0;
      const alreadyReturnedQty = item.returnedQuantity ?? 0;
      const alreadyWrittenOffQty = item.writtenOffQuantity ?? 0;
      const alreadyConsumedQty = item.consumedQuantity ?? 0;
      const alreadyLostQty = item.lostQuantity ?? 0;
      // What can still be settled, including stock written off on expiry.
      const outstandingQty = issuedQty - alreadyReturnedQty - alreadyConsumedQty - alreadyLostQty;
      // What the student physically holds: written-off stock is not with them.
      const currentlyHeldQty = outstandingQty - alreadyWrittenOffQty;

      if (outstandingQty <= 0) {
        continue;
      }

      const entries = returnItems?.filter((i) => i.componentId === item.componentId) ?? [];
      const sumFor = (outcome: ReturnOutcome) =>
        entries
          .filter((e) => (e.outcome ?? 'RETURNED') === outcome)
          .reduce((sum, e) => sum + e.quantity, 0);

      const returnQty = returnItems ? sumFor('RETURNED') : outstandingQty;
      const consumeQty = returnItems ? sumFor('CONSUMED') : 0;
      const lostQty = returnItems ? sumFor('LOST') : 0;
      const settleQty = returnQty + consumeQty + lostQty;

      if (settleQty > outstandingQty) {
        throw new ExcessReturnQuantityError(item.componentId, settleQty, outstandingQty);
      }

      if (settleQty <= 0) {
        hasIssuedRemaining = true;
        continue;
      }

      hasAnyReturned = true;

      const lockedComp = lockedComponents.get(item.componentId);

      if (!lockedComp) {
        throw new NotFoundError('Component', item.componentId);
      }

      // Stock coming back after a write-off is reclaimed: it returns to both
      // available and total, so the component stops counting it as lost.
      const reclaimedQty = Math.min(
        Math.max(0, returnQty - currentlyHeldQty),
        alreadyWrittenOffQty,
      );
      // Consumed and lost units come out of what the student still holds first.
      // Any excess was already written off at expiry, so total stock is already reduced.
      const heldAfterReturn = Math.max(0, currentlyHeldQty - returnQty);
      const lossQty = consumeQty + lostQty;
      const lossFromHeldQty = Math.min(lossQty, heldAfterReturn);
      const lossFromWrittenOffQty = lossQty - lossFromHeldQty;
      const newReturned = alreadyReturnedQty + returnQty;
      const newConsumed = alreadyConsumedQty + consumeQty;
      const newLost = alreadyLostQty + lostQty;
      const newWrittenOff = alreadyWrittenOffQty - reclaimedQty - lossFromWrittenOffQty;

      await tx
        .update(requestItem)
        .set({
          returnedQuantity: newReturned,
          consumedQuantity: newConsumed,
          lostQuantity: newLost,
          writtenOffQuantity: newWrittenOff,
          updatedAt: returnedAt,
        })
        .where(eq(requestItem.id, item.id));

      const nextAvailable = lockedComp.availableQuantity + returnQty;
      const nextTotal = Math.max(
        lockedComp.totalQuantity + reclaimedQty - lossFromHeldQty,
        nextAvailable,
      );

      await tx
        .update(component)
        .set({
          availableQuantity: nextAvailable,
          totalQuantity: nextTotal,
          updatedAt: returnedAt,
        })
        .where(eq(component.id, item.componentId));

      if (issuedQty - newReturned - newConsumed - newLost > 0) {
        hasIssuedRemaining = true;
      }
    }

    const newStatus =
      hasIssuedRemaining && hasAnyReturned
        ? RequestStatus.PARTIALLY_RETURNED
        : RequestStatus.RETURNED;

    // An expired request keeps EXPIRED after a late return: the deadline was
    // still missed. The stock movement above is what actually matters.
    const statusToSet = options.preserveStatus ? lockedRequest.status : newStatus;

    const isFullyReturned = newStatus === RequestStatus.RETURNED;

    // Recompute from the ACTUAL return time — never trust the swept value.
    const daysOverdue = lockedRequest.returnDueAt
      ? istDaysBetween(new Date(lockedRequest.returnDueAt), new Date(returnedAt))
      : 0;
    // On a full return, freeze the final fee. On a partial return, leave the
    // amount to the hourly sweep (the request is still out).
    const finalFine = isFullyReturned ? computeLateFee(daysOverdue) : lockedRequest.lateFeeAccrued;

    await tx
      .update(request)
      .set({
        status: statusToSet,
        updatedAt: returnedAt,
        returnedAt: isFullyReturned ? returnedAt : null,
        lateFeeAccrued: finalFine,
        // Stamp the freeze ONLY when there is actually a fee. Its presence
        // means "a finalized, unpaid bill lives here."
        fineFinalizedAt:
          isFullyReturned && finalFine > 0 ? returnedAt : lockedRequest.fineFinalizedAt,
      })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function createRequest(
  userId: string,
  targetFacultyId: string,
  projectTitle: string,
  items: { componentId: string; quantity: number }[],
) {
  const componentIds = items.map((item) => item.componentId);
  if (new Set(componentIds).size !== componentIds.length) {
    throw new BadRequestError('duplicate componentId in request');
  }

  const now = new Date().toISOString();
  const requestId = crypto.randomUUID();

  await db.transaction(async (tx) => {
    // Stock is reserved at submission: every item is checked and decremented
    // under a row lock, and any shortfall throws so the whole request rolls back.
    const lockedComponents = await lockComponentsOrdered(tx, componentIds);
    const reservations = items.map((item) => {
      const comp = lockedComponents.get(item.componentId);
      if (!comp || comp.availableQuantity < item.quantity) {
        throw new InsufficientQuantityError(comp?.name ?? 'unknown', item.quantity);
      }
      return { item, comp };
    });

    // A request may only hold items from one lab. Checking this under the same
    // component locks used for reservations keeps the snapshot trustworthy.
    const labs = new Set(reservations.map(({ comp }) => comp.location));
    if (labs.size !== 1) {
      throw new BadRequestError(
        'all items in a request must belong to the same lab; submit a separate request for each lab',
      );
    }
    const lab = reservations[0]?.comp.location;
    if (!lab || !labs.has(lab)) {
      throw new BadRequestError('items must belong to a lab');
    }

    for (const { item, comp } of reservations) {
      await tx
        .update(component)
        .set({ availableQuantity: comp.availableQuantity - item.quantity, updatedAt: now })
        .where(eq(component.id, item.componentId));
    }

    await tx.insert(request).values({
      id: requestId,
      userId,
      targetFacultyId,
      projectTitle,
      lab,
      status: RequestStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(requestItem).values(
      items.map((item) => ({
        id: crypto.randomUUID(),
        requestId,
        componentId: item.componentId,
        quantity: item.quantity,
        createdAt: now,
        updatedAt: now,
      })),
    );
  });

  return requestId;
}

/**
 * Adds items to a PENDING request. The extra quantities are reserved exactly
 * like a fresh request: checked and decremented under the component row locks,
 * and any shortfall rolls the whole merge back. A component the request
 * already holds has the quantities summed into its existing line.
 */
export async function mergeItemsIntoRequestTransaction(
  existingRequest: { id: string },
  items: { componentId: string; quantity: number }[],
) {
  const componentIds = items.map((item) => item.componentId);
  if (new Set(componentIds).size !== componentIds.length) {
    throw new BadRequestError('duplicate componentId in request');
  }

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx
      .select()
      .from(request)
      .where(eq(request.id, existingRequest.id))
      .for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', existingRequest.id);
    }
    if (lockedRequest.status !== RequestStatus.PENDING) {
      throw new BadRequestError('only PENDING requests can be merged into');
    }

    const existingItems = await tx
      .select()
      .from(requestItem)
      .where(eq(requestItem.requestId, existingRequest.id))
      .orderBy(requestItem.id)
      .for('update');

    // Lock order request -> items -> components matches the other stock
    // transactions, so a merge cannot deadlock against them.
    const lockedComponents = await lockComponentsOrdered(tx, componentIds);
    const reservations = items.map((item) => {
      const comp = lockedComponents.get(item.componentId);
      if (!comp || comp.availableQuantity < item.quantity) {
        throw new InsufficientQuantityError(comp?.name ?? 'unknown', item.quantity);
      }
      return { item, comp };
    });

    // Merging must keep the single-lab invariant. Legacy requests with no lab
    // inherit it from their existing items, which are all in the same lab.
    let requestLab = lockedRequest.lab;
    if (!requestLab) {
      const existingComponentIds = existingItems.map((row) => row.componentId);
      const existingRows =
        existingComponentIds.length > 0
          ? await tx
              .select({ location: component.location })
              .from(component)
              .where(inArray(component.id, existingComponentIds))
          : [];
      requestLab = existingRows[0]?.location ?? null;
    }
    const itemLabs = new Set(reservations.map(({ comp }) => comp.location));
    if (requestLab && (itemLabs.size !== 1 || !itemLabs.has(requestLab))) {
      throw new BadRequestError('merged items must belong to the same lab as the request');
    }
    if (!requestLab && itemLabs.size !== 1) {
      throw new BadRequestError('all items in a request must belong to the same lab');
    }
    const newLab = requestLab ?? [...itemLabs][0] ?? null;

    for (const { item, comp } of reservations) {
      await tx
        .update(component)
        .set({ availableQuantity: comp.availableQuantity - item.quantity, updatedAt: now })
        .where(eq(component.id, item.componentId));
    }

    for (const item of items) {
      const existing = existingItems.find((row) => row.componentId === item.componentId);
      if (existing) {
        await tx
          .update(requestItem)
          .set({ quantity: existing.quantity + item.quantity, updatedAt: now })
          .where(eq(requestItem.id, existing.id));
      } else {
        await tx.insert(requestItem).values({
          id: crypto.randomUUID(),
          requestId: existingRequest.id,
          componentId: item.componentId,
          quantity: item.quantity,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    await tx
      .update(request)
      .set({ lab: newLab, updatedAt: now })
      .where(eq(request.id, existingRequest.id));
  });
  notifyRequestsUpdated();
}

export async function getFaculty() {
  return await db
    .select({ id: user.id, email: user.email, name: user.name, role: user.role })
    .from(user)
    .where(eq(user.role, UserRole.FACULTY))
    .orderBy(desc(user.createdAt));
}

export async function getRequests(options: {
  userId?: string;
  targetFacultyId?: string;
  status?: RequestStatusValue;
  labs?: readonly LocationValue[];
}) {
  const conditions = [];

  if (options.status) {
    conditions.push(eq(request.status, options.status));
  }

  if (options.labs) {
    conditions.push(options.labs.length > 0 ? inArray(request.lab, [...options.labs]) : sql`false`);
  }

  if (options.targetFacultyId) {
    conditions.push(eq(request.targetFacultyId, options.targetFacultyId));
  } else if (options.userId) {
    conditions.push(eq(request.userId, options.userId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db.query.request.findMany({
    where: whereClause,
    orderBy: desc(request.createdAt),
    with: {
      requestItems: { with: { component: true } },
      user_userId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
      user_targetFacultyId: {
        columns: { id: true, email: true, name: true, role: true, batch: true, branch: true },
      },
    },
  });

  return rows.map(shapeRequest);
}

/** Retracts a PENDING request and gives its reserved stock back. */
export async function deleteRequest(id: string) {
  const releasedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [lockedRequest] = await tx.select().from(request).where(eq(request.id, id)).for('update');

    if (!lockedRequest) {
      throw new NotFoundError('Request', id);
    }
    if (lockedRequest.status !== RequestStatus.PENDING) {
      throw new BadRequestError('request can only be deleted when status is PENDING');
    }

    const items = await tx
      .select()
      .from(requestItem)
      .where(eq(requestItem.requestId, id))
      .orderBy(requestItem.id)
      .for('update');

    await releaseReservedStock(tx, items, releasedAt);
    await tx.delete(requestItem).where(eq(requestItem.requestId, id));
    await tx.delete(request).where(eq(request.id, id));
  });
  notifyRequestsUpdated();
}
