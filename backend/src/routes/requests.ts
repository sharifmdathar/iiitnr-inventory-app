import type { FastifyPluginCallback, FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { canExportCsv, requireAuth, isAdminOrLA } from '../middleware/auth.js';
import { RequestStatus, requestStatusValues, UserRole, AuditActionType } from '../utils/enums.js';
import type { LocationValue, RequestStatusValue, UserRoleValue } from '../utils/enums.js';
import { canAccessLab, getLabScope, toLabValue } from '../services/lab-scope.js';
import { logAudit, getUserIdFromRequest } from '../utils/audit.js';
import { isValidationError, sanitizeString } from '../utils/validation.js';
import type { ValidationError } from '../utils/validation.js';
import { escapeCsvField } from '../utils/csv.js';
import { expireOverdueRequests } from '../services/request-expiry.js';
import { fanOutExpiredRequests } from '../services/expiry-fanout.js';
import { notifyRenewalRejected, notifyRequestTransition } from '../services/NotificationService.js';
import type { NotificationContext } from '../services/NotificationService.js';
import { events, EventType, notifyRequestsUpdated } from '../utils/events.js';
import type { EventMessage } from 'fastify-sse-v2';
import { pushable } from 'it-pushable';
import * as RequestService from '../services/RequestService.js';
import type {
  IssueItemInput,
  ReturnItemInput,
  RequestItemInput,
  RequestWithRelations,
} from '../services/RequestService.js';

interface CurrentUser {
  sub?: string;
  role?: UserRoleValue;
}

interface CreateRequestBody {
  items?: RequestItemInput[];
  targetFacultyId?: string;
  projectTitle?: string;
}

interface RequestQuery {
  userId?: string;
  status?: string;
  mine?: string;
  lab?: string;
}

interface NormalizedItem {
  componentId: string;
  quantity: number;
}

interface UpdateStatusBody {
  status?: string;
  lastRenewReason?: string;
  rejectionReason?: string;
  issueItems?: IssueItemInput[];
  returnItems?: ReturnItemInput[];
}

interface MergeItemsBody {
  items?: RequestItemInput[];
}

const createRequestSchema = {
  body: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          properties: {
            componentId: { type: 'string', maxLength: 100 },
            quantity: { type: 'integer', minimum: 1 },
          },
          additionalProperties: false,
        },
      },
      targetFacultyId: { type: 'string', maxLength: 100 },
      projectTitle: { type: 'string', minLength: 1, maxLength: 300 },
    },
    additionalProperties: false,
  },
} as const;

const mergeItemsSchema = {
  body: {
    type: 'object',
    required: ['items'],
    properties: {
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          properties: {
            componentId: { type: 'string', maxLength: 100 },
            quantity: { type: 'integer', minimum: 1 },
          },
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
} as const;

const updateRequestStatusSchema = {
  body: {
    type: 'object',
    required: ['status'],
    properties: {
      status: { type: 'string', maxLength: 50 },
      lastRenewReason: { type: 'string', maxLength: 500 },
      rejectionReason: { type: 'string', maxLength: 500 },
      issueItems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            componentId: { type: 'string', maxLength: 100 },
            quantity: { type: 'integer', minimum: 1 },
          },
          required: ['componentId', 'quantity'],
          additionalProperties: false,
        },
      },
      returnItems: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            componentId: { type: 'string', maxLength: 100 },
            quantity: { type: 'integer', minimum: 1 },
            outcome: { type: 'string', enum: ['RETURNED', 'CONSUMED', 'LOST'] },
          },
          required: ['componentId', 'quantity'],
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
} as const;

function getCurrentUser(req: FastifyRequest): CurrentUser {
  return req.user as CurrentUser;
}

/**
 * LAs only ever see and act on requests in their assigned labs. Other roles
 * (admins, faculty and students) keep their existing reach. Callers answer 404
 * when this returns false, so an LA cannot discover another lab's requests.
 */
async function requestVisibleToStaff(
  currentUser: CurrentUser,
  lab: LocationValue | null | undefined,
  ownerId?: string | null,
): Promise<boolean> {
  if (currentUser.role !== UserRole.LA) return true;
  // An LA keeps every student power on their own requests, in any lab.
  if (ownerId && ownerId === currentUser.sub) return true;
  return canAccessLab({ id: currentUser.sub ?? '', role: currentUser.role }, lab);
}

/** Shared guard used by every request action that is not a plain list. */
async function denyOtherLabRequest(
  currentUser: CurrentUser,
  lab: LocationValue | null | undefined,
  reply: FastifyReply,
  ownerId?: string | null,
): Promise<boolean> {
  if (await requestVisibleToStaff(currentUser, lab, ownerId)) return false;
  reply.code(404).send({ error: 'request not found' });
  return true;
}

function validateCreateRequestBody(body: CreateRequestBody): ValidationError | null {
  const items = body?.items ?? [];
  const targetFacultyId = body?.targetFacultyId?.trim();
  const projectTitle = body?.projectTitle?.trim();

  if (!Array.isArray(items) || items.length === 0) {
    return { code: 400, message: 'items are required' };
  }
  if (!targetFacultyId) {
    return { code: 400, message: 'targetFacultyId is required' };
  }
  if (!projectTitle) {
    return { code: 400, message: 'projectTitle is required' };
  }
  return null;
}

function normalizeAndValidateItems(items: RequestItemInput[]): NormalizedItem[] | ValidationError {
  const normalized: NormalizedItem[] = [];

  for (const item of items) {
    const componentId = item?.componentId?.trim();
    const quantity = item?.quantity;

    if (!componentId) {
      return { code: 400, message: 'componentId is required' };
    }
    if (typeof quantity !== 'number' || quantity <= 0) {
      return { code: 400, message: 'quantity must be a positive number' };
    }
    normalized.push({ componentId, quantity });
  }

  const componentIds = normalized.map((item) => item.componentId);
  if (new Set(componentIds).size !== componentIds.length) {
    return { code: 400, message: 'duplicate componentId in request' };
  }

  return normalized;
}

function validateStatusInput(status: string | undefined): ValidationError | null {
  const trimmed = status?.trim();

  if (!trimmed) {
    return { code: 400, message: 'status is required' };
  }
  if (!requestStatusValues.includes(trimmed as RequestStatusValue)) {
    return { code: 400, message: 'invalid status' };
  }

  return null;
}

function toNotificationShapedRequest(
  request: NonNullable<Awaited<ReturnType<typeof RequestService.fetchAndShapeRequest>>>,
) {
  return { ...request, items: request.items ?? [] };
}

async function notifyTransitionSafely(
  app: { log: { error: (err: unknown) => void } },
  updatedRequest: NonNullable<Awaited<ReturnType<typeof RequestService.fetchAndShapeRequest>>>,
  actorUserId?: string,
  context?: NotificationContext,
) {
  try {
    await notifyRequestTransition(
      toNotificationShapedRequest(updatedRequest),
      actorUserId,
      context,
    );
  } catch (err) {
    app.log.error(err);
  }
}

function canRenewApproveOrRejectRequest(
  currentUser: CurrentUser,
  existingRequest: { targetFacultyId: string | null },
): ValidationError | null {
  if (currentUser.role === UserRole.FACULTY) {
    if (existingRequest.targetFacultyId !== currentUser.sub) {
      return { code: 403, message: 'forbidden: can only approve/reject requests targeting you' };
    }
    return null;
  }

  if (!isAdminOrLA(currentUser.role)) {
    return {
      code: 403,
      message: 'forbidden: only faculty, admin, or LA can approve/reject requests',
    };
  }

  return null;
}

function canIssueRequest(currentUser: CurrentUser): ValidationError | null {
  if (!isAdminOrLA(currentUser.role)) {
    return { code: 403, message: 'forbidden: only admin or LA can issue requests' };
  }
  return null;
}

function canRequestRenewal(
  currentUser: CurrentUser,
  existingRequest: { userId: string },
): ValidationError | null {
  if (existingRequest.userId !== currentUser.sub) {
    return { code: 403, message: 'forbidden: can only request renewal for your own request' };
  }
  return null;
}

function statusBeforeRenewal(
  items: { quantity: number; fulfilledQuantity: number | null }[],
): RequestStatusValue {
  const fullyIssued = items.every((item) => (item.fulfilledQuantity ?? 0) >= item.quantity);
  return fullyIssued ? RequestStatus.ISSUED : RequestStatus.PARTIALLY_ISSUED;
}

function canDeleteRequest(
  currentUser: CurrentUser,
  existingRequest: { userId: string; status: string },
): ValidationError | null {
  const isOwner = existingRequest.userId === currentUser.sub;
  const isPrivileged = isAdminOrLA(currentUser.role);

  if (!isOwner && !isPrivileged) {
    return { code: 403, message: 'forbidden: cannot delete this request' };
  }
  if (existingRequest.status !== RequestStatus.PENDING) {
    return { code: 400, message: 'request can only be deleted when status is PENDING' };
  }
  return null;
}

async function handleCreateRequest(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const body = req.body as CreateRequestBody;
  const userId = getCurrentUser(req)?.sub;
  if (!userId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const bodyError = validateCreateRequestBody(body);
  if (bodyError) {
    reply.code(bodyError.code).send({ error: bodyError.message });
    return;
  }

  const targetFacultyId = body.targetFacultyId?.trim();
  const projectTitle = sanitizeString(body.projectTitle);
  const rawItems = body.items;
  if (!targetFacultyId || !projectTitle || !Array.isArray(rawItems)) {
    reply.code(400).send({ error: 'invalid request body' });
    return;
  }

  const itemsResult = normalizeAndValidateItems(rawItems);
  if (isValidationError(itemsResult)) {
    reply.code(itemsResult.code).send({ error: itemsResult.message });
    return;
  }
  const normalizedItems = itemsResult;

  if (!(await RequestService.validateFacultyExists(targetFacultyId))) {
    await reply.code(400).send({ error: 'invalid targetFacultyId' });
    return;
  }

  const componentIds = normalizedItems.map((item) => item.componentId);
  if (!(await RequestService.validateComponentsExist(componentIds))) {
    await reply.code(400).send({ error: 'one or more components not found' });
    return;
  }

  const componentLabs = await RequestService.getLabsForComponents(componentIds);
  if (componentLabs.length !== 1) {
    await reply.code(400).send({
      error:
        'all items in a request must belong to the same lab; submit a separate request for each lab',
    });
    return;
  }

  const requestId = await RequestService.createRequest(
    userId,
    targetFacultyId,
    projectTitle,
    normalizedItems,
  );

  const createdRequest = await RequestService.fetchExactAndShapeRequest(requestId);
  if (!createdRequest) {
    throw new Error('failed to create request');
  }

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.CREATE,
      entityType: 'Request',
      entityId: requestId,
      newValues: createdRequest as Record<string, unknown>,
    },
    req,
  );

  await notifyTransitionSafely(app, createdRequest, userId);

  reply.code(201).send({ request: createdRequest });
  notifyRequestsUpdated();
}

async function handleMergeItems(req: FastifyRequest, reply: FastifyReply) {
  const params = req.params as { id?: string };
  const id = params?.id;
  if (!id) {
    reply.code(400).send({ error: 'request id is required' });
    return;
  }

  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const body = req.body as MergeItemsBody;
  const itemsResult = normalizeAndValidateItems(body.items ?? []);
  if (isValidationError(itemsResult)) {
    reply.code(itemsResult.code).send({ error: itemsResult.message });
    return;
  }
  const normalizedItems = itemsResult;

  const existingRequest = await RequestService.fetchRequestWithItems(id);
  if (!existingRequest) {
    reply.code(404).send({ error: 'request not found' });
    return;
  }

  const isOwner = existingRequest.userId === currentUserId;
  if (!isOwner && !isAdminOrLA(currentUser.role)) {
    reply.code(403).send({ error: 'forbidden: cannot merge into this request' });
    return;
  }

  if (existingRequest.status !== RequestStatus.PENDING) {
    reply.code(400).send({ error: 'only PENDING requests can be merged into' });
    return;
  }

  const componentIds = normalizedItems.map((item) => item.componentId);
  if (!(await RequestService.validateComponentsExist(componentIds))) {
    reply.code(400).send({ error: 'one or more components not found' });
    return;
  }

  if (await denyOtherLabRequest(currentUser, existingRequest.lab, reply, existingRequest.userId)) {
    return;
  }

  const mergedLabs = await RequestService.getLabsForComponents(componentIds);
  const existingLab =
    existingRequest.lab ?? existingRequest.requestItems[0]?.component?.location ?? null;
  if (mergedLabs.length !== 1 || (existingLab && mergedLabs[0] !== existingLab)) {
    reply.code(400).send({ error: 'merged items must belong to the same lab as the request' });
    return;
  }

  // The transaction re-checks PENDING under the row lock, so a request that
  // was approved between the fetch and the merge fails cleanly with a 400.
  await RequestService.mergeItemsIntoRequestTransaction(existingRequest, normalizedItems);
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.UPDATE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: {
        items: existingRequest.requestItems.map((item) => ({
          componentId: item.componentId,
          quantity: item.quantity,
        })),
      },
      newValues: { items: updatedRequest?.items ?? [] },
    },
    req,
  );

  reply.send({ request: updatedRequest });
}

async function handleGetFaculty(
  app: { log: { error: (err: unknown) => void } },
  reply: FastifyReply,
) {
  const faculty = await RequestService.getFaculty();
  reply.send({ faculty });
}

function validateLabFilter(
  rawLab: string | undefined,
  requestedLab: LocationValue | null,
  role: UserRoleValue | undefined,
): ValidationError | null {
  if (rawLab && !requestedLab) return { code: 400, message: 'invalid lab' };
  if (requestedLab && role !== UserRole.ADMIN && role !== UserRole.LA) {
    return { code: 403, message: 'forbidden: only staff may filter by lab' };
  }
  return null;
}

// `mine=true` is the LA's own submissions in any lab, so it skips the lab scope.
async function resolveScopedLabs(
  currentUser: CurrentUser,
  requestedLab: LocationValue | null,
  mineOnly: boolean,
): Promise<LocationValue[] | undefined> {
  if (currentUser.role === UserRole.LA && !mineOnly) {
    const labs = await getLabScope(currentUser.sub ?? '');
    return requestedLab ? labs.filter((lab) => lab === requestedLab) : labs;
  }
  return requestedLab ? [requestedLab] : undefined;
}

async function handleGetRequests(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const query = req.query as RequestQuery;
  const requestedUserId = query?.userId?.trim();
  const status = query?.status?.trim();
  const requestedLab = query?.lab ? toLabValue(query.lab) : null;

  const labError = validateLabFilter(query?.lab, requestedLab, currentUser.role);
  if (labError) {
    reply.code(labError.code).send({ error: labError.message });
    return;
  }
  // `mine=true` always means "requests I submitted", even for faculty, whose
  // default list is the requests targeting them.
  const mineOnly = query.mine === 'true';

  if (status && !requestStatusValues.includes(status as RequestStatusValue)) {
    reply.code(400).send({ error: 'invalid status' });
    return;
  }

  if (status === RequestStatus.EXPIRED) {
    const expired = await expireOverdueRequests();
    await fanOutExpiredRequests(expired, (err, message) => req.log.error({ err }, message));
  }

  const isAdmin = isAdminOrLA(currentUser.role);
  const isFaculty = currentUser.role === UserRole.FACULTY;

  const scopedLabs = await resolveScopedLabs(currentUser, requestedLab, mineOnly);

  const requests = await RequestService.getRequests({
    userId: mineOnly ? currentUserId : isAdmin ? requestedUserId : currentUserId,
    targetFacultyId: !mineOnly && isFaculty ? currentUserId : undefined,
    status: status as RequestStatusValue,
    labs: scopedLabs,
  });

  reply.send({ requests });
}

async function handleGetRequestById(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
) {
  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const params = req.params as { id?: string };
  const id = params?.id;
  if (!id) {
    reply.code(400).send({ error: 'request id is required' });
    return;
  }

  const isOtpLookup = /^\d{4}$/.test(id.trim());
  if (isOtpLookup && RequestService.isOtpLookupBlocked(currentUserId)) {
    reply.code(429).send({ error: 'too many OTP attempts, try again later' });
    return;
  }

  const shaped = await RequestService.fetchAndShapeRequest(id);
  if (!shaped) {
    if (isOtpLookup) RequestService.recordOtpLookupFailure(currentUserId);
    reply.code(404).send({ error: 'request not found' });
    return;
  }

  if (await denyOtherLabRequest(currentUser, shaped.lab, reply, shaped.userId)) return;

  const isAdminOrLAUser = isAdminOrLA(currentUser.role);

  if (
    !isAdminOrLAUser &&
    shaped.userId !== currentUserId &&
    shaped.targetFacultyId !== currentUserId
  ) {
    reply.code(403).send({ error: 'forbidden' });
    return;
  }

  if (isOtpLookup) RequestService.clearOtpLookupFailures(currentUserId);

  reply.send({ request: shaped });
}

async function handlePendingStatusUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  newStatus: RequestStatusValue,
  currentUser: CurrentUser,
) {
  const allowedPendingTransitions: RequestStatusValue[] = [
    RequestStatus.REJECTED,
    RequestStatus.APPROVED,
  ];

  if (!allowedPendingTransitions.includes(newStatus)) {
    reply.code(400).send({ error: 'PENDING requests can only be APPROVED or REJECTED' });
    return;
  }

  const authError = canRenewApproveOrRejectRequest(currentUser, existingRequest);
  if (authError) {
    reply.code(authError.code).send({ error: authError.message });
    return;
  }

  await RequestService.updatePendingRequestStatusTransaction(existingRequest, newStatus);
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: { status: newStatus },
    },
    req,
  );

  if (updatedRequest) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      updatedRequest,
      currentUser.sub,
      { actorRole: currentUser.role },
    );
  }

  reply.send({ request: updatedRequest });
}

async function handleApprovedRejection(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  currentUser: CurrentUser,
) {
  if (!isAdminOrLA(currentUser.role)) {
    reply.code(403).send({ error: 'forbidden: only admin or LA can reject an approved request' });
    return;
  }

  const body = req.body as UpdateStatusBody;
  const rejectionReason = sanitizeString(body.rejectionReason);
  if (!rejectionReason) {
    reply.code(400).send({ error: 'rejectionReason is required' });
    return;
  }

  await RequestService.rejectApprovedRequestTransaction(existingRequest);
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  // Request has no rejectionReason column, so the reason lives in the audit trail.
  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: { status: RequestStatus.REJECTED, rejectionReason },
    },
    req,
  );

  if (updatedRequest) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      updatedRequest,
      currentUser.sub,
      { actorRole: currentUser.role, rejectionReason },
    );
  }

  reply.send({ request: updatedRequest });
}

async function handleApprovedStatusUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  newStatus: RequestStatusValue,
  currentUser: CurrentUser,
) {
  if (newStatus === RequestStatus.REJECTED) {
    await handleApprovedRejection(req, reply, existingRequest, currentUser);
    return;
  }

  if (newStatus !== RequestStatus.ISSUED) {
    reply.code(400).send({ error: 'approved request can only be set to ISSUED or REJECTED' });
    return;
  }

  const authError = canIssueRequest(currentUser);
  if (authError) {
    reply.code(authError.code).send({ error: authError.message });
    return;
  }

  const body = req.body as UpdateStatusBody;
  const issueItems = body.issueItems;

  await RequestService.issueRequestTransaction(existingRequest, issueItems);
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);
  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: {
        status: updatedRequest?.status ?? newStatus,
        fulfilledItems: updatedRequest?.items ?? existingRequest.requestItems,
      },
    },
    req,
  );

  if (updatedRequest) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      updatedRequest,
      currentUser.sub,
    );
  }

  reply.send({ request: updatedRequest });
}

async function handleRequestedRenewalStatusUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  newStatus: RequestStatusValue,
  currentUser: CurrentUser,
) {
  const isApproval = newStatus === RequestStatus.RENEWED;
  const revertStatus = statusBeforeRenewal(existingRequest.requestItems);
  const isRejection =
    newStatus === RequestStatus.ISSUED || newStatus === RequestStatus.PARTIALLY_ISSUED;

  if (!isApproval && !isRejection) {
    reply.code(400).send({
      error: 'requested renewal request can only be set to RENEWED, ISSUED, or PARTIALLY_ISSUED',
    });
    return;
  }

  if (isRejection && newStatus !== revertStatus) {
    reply.code(400).send({
      error: `renewal rejection for this request must set status to ${revertStatus}`,
    });
    return;
  }

  const authError = canRenewApproveOrRejectRequest(currentUser, existingRequest);
  if (authError) {
    reply.code(authError.code).send({ error: authError.message });
    return;
  }

  if (isApproval) {
    await RequestService.approveRenewRequestTransaction(existingRequest);
  } else {
    await RequestService.rejectRenewRequestTransaction(existingRequest, revertStatus);
  }
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: { status: newStatus },
    },
    req,
  );

  if (updatedRequest && isApproval) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      updatedRequest,
      currentUser.sub,
    );
  } else if (updatedRequest) {
    await notifyRenewalRejected(updatedRequest, currentUser.sub);
  }

  reply.send({ request: updatedRequest });
}

async function handleIssuedStatusUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  newStatus: RequestStatusValue,
  currentUser: CurrentUser,
  lastRenewReason: string | undefined,
) {
  if (
    newStatus !== RequestStatus.RETURNED &&
    newStatus !== RequestStatus.REQUESTED_RENEW &&
    newStatus !== RequestStatus.PARTIALLY_RETURNED
  ) {
    reply.code(400).send({
      error: 'issued request can only be set to RETURNED, PARTIALLY_RETURNED, or REQUESTED_RENEW',
    });
    return;
  }
  if (newStatus === RequestStatus.RETURNED || newStatus === RequestStatus.PARTIALLY_RETURNED) {
    const authError = canIssueRequest(currentUser);
    if (authError) {
      reply.code(authError.code).send({ error: authError.message });
      return;
    }
    const body = req.body as UpdateStatusBody;
    const returnItems = body.returnItems;
    await RequestService.returnRequestTransaction(existingRequest, returnItems);
  } else if (newStatus === RequestStatus.REQUESTED_RENEW) {
    const ownerError = canRequestRenewal(currentUser, existingRequest);
    if (ownerError) {
      reply.code(ownerError.code).send({ error: ownerError.message });
      return;
    }
    await RequestService.requestForRenewalTransaction(existingRequest, lastRenewReason);
  }
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: { status: newStatus },
    },
    req,
  );

  if (updatedRequest) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      updatedRequest,
      currentUser.sub,
    );
  }

  reply.send({ request: updatedRequest });
}

async function handleExpiredStatusUpdate(
  req: FastifyRequest,
  reply: FastifyReply,
  existingRequest: NonNullable<RequestWithRelations>,
  newStatus: RequestStatusValue,
  currentUser: CurrentUser,
) {
  if (newStatus !== RequestStatus.RETURNED) {
    reply.code(400).send({
      error: 'EXPIRED request can only be set to RETURNED',
    });
    return;
  }

  const authError = canIssueRequest(currentUser);
  if (authError) {
    reply.code(authError.code).send({ error: authError.message });
    return;
  }

  const body = req.body as UpdateStatusBody;
  const itemsBefore = new Map(existingRequest.requestItems.map((item) => [item.componentId, item]));

  // preserveStatus: a late return does not undo the fact that the deadline was missed.
  await RequestService.returnRequestTransaction(existingRequest, body.returnItems, {
    preserveStatus: true,
  });
  const updatedRequest = await RequestService.fetchExactAndShapeRequest(existingRequest.id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.REQUEST_STATUS_CHANGE,
      entityType: 'Request',
      entityId: existingRequest.id,
      oldValues: { status: existingRequest.status },
      newValues: { status: updatedRequest?.status ?? RequestStatus.EXPIRED },
    },
    req,
  );

  for (const item of updatedRequest?.items ?? []) {
    const before = itemsBefore.get(item.componentId);
    if (!before) continue;
    const writtenOffBefore = before.writtenOffQuantity ?? 0;
    const returnedDelta = (item.returnedQuantity ?? 0) - (before.returnedQuantity ?? 0);
    const lossDelta =
      (item.consumedQuantity ?? 0) -
      (before.consumedQuantity ?? 0) +
      ((item.lostQuantity ?? 0) - (before.lostQuantity ?? 0));
    const heldBefore =
      (before.fulfilledQuantity ?? 0) -
      (before.returnedQuantity ?? 0) -
      (before.consumedQuantity ?? 0) -
      (before.lostQuantity ?? 0) -
      writtenOffBefore;
    const reclaimed = Math.min(Math.max(0, returnedDelta - heldBefore), writtenOffBefore);
    const lossFromHeld = Math.min(lossDelta, Math.max(0, heldBefore - returnedDelta));

    const adjustments = [
      { reason: 'RECLAIMED_AFTER_EXPIRY', delta: reclaimed },
      { reason: 'CONSUMED_OR_LOST_AFTER_EXPIRY', delta: -lossFromHeld },
    ];
    for (const { reason, delta } of adjustments) {
      if (delta === 0) continue;
      await logAudit(
        {
          userId: getUserIdFromRequest(req),
          action: AuditActionType.INVENTORY_ADJUST,
          entityType: 'Component',
          entityId: item.componentId,
          newValues: { totalQuantityDelta: delta },
          metadata: {
            reason,
            requestId: existingRequest.id,
            quantity: Math.abs(delta),
          },
        },
        req,
      );
    }
  }

  if (updatedRequest) {
    await notifyTransitionSafely(
      { log: { error: (err: unknown) => req.log.error(err) } },
      { ...updatedRequest, status: RequestStatus.EXPIRED },
      currentUser.sub,
    );
  }

  reply.send({ request: updatedRequest });
}

const UPDATABLE_REQUEST_STATUSES: RequestStatusValue[] = [
  RequestStatus.PENDING,
  RequestStatus.APPROVED,
  RequestStatus.ISSUED,
  RequestStatus.PARTIALLY_ISSUED,
  RequestStatus.REQUESTED_RENEW,
  RequestStatus.RENEWED,
  RequestStatus.PARTIALLY_RETURNED,
  RequestStatus.EXPIRED,
];

async function handleUpdateRequestStatus(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const params = req.params as { id?: string };
  const body = req.body as UpdateStatusBody;
  const id = params?.id;

  if (!id) {
    reply.code(400).send({ error: 'request id is required' });
    return;
  }

  const statusError = validateStatusInput(body?.status);
  if (statusError) {
    reply.code(statusError.code).send({ error: statusError.message });
    return;
  }

  const statusRaw = typeof body.status === 'string' ? body.status.trim() : '';
  if (!statusRaw) {
    reply.code(400).send({ error: 'status is required' });
    return;
  }
  const newStatus = statusRaw as RequestStatusValue;

  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const expired = await expireOverdueRequests({ requestId: id });
  await fanOutExpiredRequests(expired, (err, message) => req.log.error({ err }, message));

  const existingRequest = await RequestService.fetchRequestWithItems(id);

  if (!existingRequest) {
    reply.code(404).send({ error: 'request not found' });
    return;
  }

  // An LA may ask for a renewal on their own request in any lab, like a student.
  // Every other transition stays limited to the LA's assigned labs.
  const isOwnRenewalRequest =
    existingRequest.userId === currentUserId && newStatus === RequestStatus.REQUESTED_RENEW;
  if (
    !isOwnRenewalRequest &&
    (await denyOtherLabRequest(currentUser, existingRequest.lab, reply))
  ) {
    return;
  }

  // Data-driven dispatch: adding a new updatable status means adding one
  // entry here (plus its handler, enum value, ACTIVE_LOAN_STATUSES and
  // buildNotificationPlan). Centralised so the updatable set lives in one place.
  const dispatch: Record<string, () => Promise<void>> = {
    [RequestStatus.PENDING]: async () =>
      handlePendingStatusUpdate(req, reply, existingRequest, newStatus, currentUser),
    [RequestStatus.APPROVED]: async () =>
      handleApprovedStatusUpdate(req, reply, existingRequest, newStatus, currentUser),
    [RequestStatus.ISSUED]: async () => {
      const lastRenewReason = sanitizeString(body.lastRenewReason);
      await handleIssuedStatusUpdate(
        req,
        reply,
        existingRequest,
        newStatus,
        currentUser,
        lastRenewReason,
      );
    },
    // Issuing is one-shot: a PARTIALLY_ISSUED request cannot be issued again, so an
    // ISSUED target falls through to handleIssuedStatusUpdate and is rejected with 400.
    [RequestStatus.PARTIALLY_ISSUED]: async () => {
      const lastRenewReason = sanitizeString(body.lastRenewReason);
      await handleIssuedStatusUpdate(
        req,
        reply,
        existingRequest,
        newStatus,
        currentUser,
        lastRenewReason,
      );
    },
    [RequestStatus.REQUESTED_RENEW]: async () =>
      handleRequestedRenewalStatusUpdate(req, reply, existingRequest, newStatus, currentUser),
    [RequestStatus.RENEWED]: async () => {
      const renewedLastRenewReason = sanitizeString(body.lastRenewReason);
      await handleIssuedStatusUpdate(
        req,
        reply,
        existingRequest,
        newStatus,
        currentUser,
        renewedLastRenewReason,
      );
    },
    [RequestStatus.PARTIALLY_RETURNED]: async () => {
      const renewedLastRenewReason = sanitizeString(body.lastRenewReason);
      await handleIssuedStatusUpdate(
        req,
        reply,
        existingRequest,
        newStatus,
        currentUser,
        renewedLastRenewReason,
      );
    },
    [RequestStatus.EXPIRED]: async () =>
      handleExpiredStatusUpdate(req, reply, existingRequest, newStatus, currentUser),
  };

  const handler = dispatch[existingRequest.status];
  if (!handler) {
    reply.code(400).send({
      error: `request status can only be updated when status is ${UPDATABLE_REQUEST_STATUSES.join(', ')}`,
    });
    return;
  }
  await handler();

  RequestService.invalidateOtpForRequest(existingRequest.id);
}

async function handleDeleteRequest(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const params = req.params as { id?: string };
  const id = params?.id;

  if (!id) {
    reply.code(400).send({ error: 'request id is required' });
    return;
  }

  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const expired = await expireOverdueRequests({ requestId: id });
  await fanOutExpiredRequests(expired, (err, message) => req.log.error({ err }, message));

  const existingRequest = await RequestService.fetchRequestWithItems(id);

  if (!existingRequest) {
    reply.code(404).send({ error: 'request not found' });
    return;
  }

  if (await denyOtherLabRequest(currentUser, existingRequest.lab, reply, existingRequest.userId)) {
    return;
  }

  const authError = canDeleteRequest(currentUser, existingRequest);
  if (authError) {
    reply.code(authError.code).send({ error: authError.message });
    return;
  }

  await RequestService.deleteRequest(id);
  RequestService.invalidateOtpForRequest(id);

  await logAudit(
    {
      userId: getUserIdFromRequest(req),
      action: AuditActionType.DELETE,
      entityType: 'Request',
      entityId: id,
      oldValues: { status: existingRequest.status, userId: existingRequest.userId },
    },
    req,
  );

  reply.code(204).send();
}

function generateRequestsCsv(
  requests: Awaited<ReturnType<typeof RequestService.getRequests>>,
): string {
  const header = [
    'Request ID',
    'User Email',
    'User Name',
    'Target Faculty',
    'Project Title',
    'Status',
    'Created At',
    'Return Due At',
    'Late Fee (INR)',
    'Items Summary',
  ].join(',');

  const rows = requests.map((req) => {
    const itemsSummary = req.items
      .map((item) => {
        const parts = [`Req:${item.quantity}`];
        if ((item.fulfilledQuantity ?? 0) > 0) {
          parts.push(`Ful:${item.fulfilledQuantity}`);
        }
        if ((item.returnedQuantity ?? 0) > 0) {
          parts.push(`Ret:${item.returnedQuantity}`);
        }
        return `${item.component?.name} (${parts.join(', ')})`;
      })
      .join('; ');

    return [
      escapeCsvField(req.id),
      escapeCsvField(req.user?.email),
      escapeCsvField(req.user?.name),
      escapeCsvField(req.targetFaculty?.name || req.targetFaculty?.email),
      escapeCsvField(req.projectTitle),
      escapeCsvField(req.status),
      escapeCsvField(req.createdAt),
      escapeCsvField(req.returnDueAt),
      escapeCsvField(String(req.lateFeeAccrued ?? 0)),
      escapeCsvField(itemsSummary),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

async function handleExportRequestsCsv(
  app: { log: { error: (err: unknown) => void } },
  req: FastifyRequest,
  reply: FastifyReply,
) {
  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    return reply.code(401).send({ error: 'unauthorized' });
  }

  const userRole = currentUser.role;
  if (!canExportCsv(userRole)) {
    return reply.code(403).send({ error: 'forbidden: admin, LA, or faculty role required' });
  }

  try {
    const isAdmin = isAdminOrLA(userRole);
    const isFaculty = userRole === UserRole.FACULTY;

    const requests = await RequestService.getRequests({
      userId: isAdmin ? undefined : currentUserId,
      targetFacultyId: isFaculty ? currentUserId : undefined,
      labs: userRole === UserRole.LA ? await getLabScope(currentUserId) : undefined,
    });

    const csv = generateRequestsCsv(requests);

    return reply
      .header('Content-Type', 'text/csv')
      .header('Content-Disposition', 'attachment; filename="requests.csv"')
      .send(csv);
  } catch (err) {
    app.log.error(err);
    return reply.code(500).send({ error: 'failed to export requests' });
  }
}

async function handleGenerateOtp(
  _app: FastifyInstance,
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
) {
  const requestId = req.params.id;
  const currentUser = getCurrentUser(req);
  const currentUserId = currentUser?.sub;
  if (!currentUserId) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }

  const existing = await RequestService.fetchFullRequest(requestId);
  if (!existing) {
    reply.code(404).send({ error: 'Request not found' });
    return;
  }

  if (await denyOtherLabRequest(currentUser, existing.lab, reply, existing.userId)) return;

  if (
    !isAdminOrLA(currentUser.role) &&
    existing.userId !== currentUserId &&
    existing.targetFacultyId !== currentUserId
  ) {
    reply.code(403).send({ error: 'forbidden' });
    return;
  }

  const result = RequestService.generateRequestOtp(requestId);
  reply.send(result);
}

const requestsRoutes: FastifyPluginCallback = (app, _opts, done) => {
  app.post('/requests', { preHandler: requireAuth, schema: createRequestSchema }, (req, reply) =>
    handleCreateRequest(app, req, reply),
  );

  app.post(
    '/requests/:id/merge',
    { preHandler: requireAuth, schema: mergeItemsSchema },
    (req, reply) => handleMergeItems(req, reply),
  );

  app.get('/faculty', { preHandler: requireAuth }, (_, reply) => handleGetFaculty(app, reply));

  app.get('/requests', { preHandler: requireAuth }, (req, reply) =>
    handleGetRequests(app, req, reply),
  );

  app.get('/requests/:id', { preHandler: requireAuth }, (req, reply) =>
    handleGetRequestById(app, req as FastifyRequest<{ Params: { id: string } }>, reply),
  );

  app.post('/requests/:id/otp', { preHandler: requireAuth }, (req, reply) =>
    handleGenerateOtp(app, req as FastifyRequest<{ Params: { id: string } }>, reply),
  );

  app.get('/requests/export/csv', { preHandler: requireAuth }, (req, reply) =>
    handleExportRequestsCsv(app, req, reply),
  );

  app.put(
    '/requests/:id',
    { preHandler: requireAuth, schema: updateRequestStatusSchema },
    (req, reply) => handleUpdateRequestStatus(app, req, reply),
  );

  app.delete('/requests/:id', { preHandler: requireAuth }, (req, reply) =>
    handleDeleteRequest(app, req, reply),
  );

  app.get('/requests/events', { preHandler: requireAuth }, (req, reply) => {
    const p = pushable<EventMessage>({ objectMode: true });
    const onUpdate = () => {
      p.push({ data: 'updated' });
    };

    events.on(EventType.REQUESTS_UPDATED, onUpdate);

    req.raw.on('close', () => {
      events.off(EventType.REQUESTS_UPDATED, onUpdate);
      p.end();
    });

    reply.sse(p);
  });

  done();
};

export default requestsRoutes;
