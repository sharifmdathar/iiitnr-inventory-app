import { eq, inArray } from 'drizzle-orm';
import { db } from '../drizzle/db.js';
import { user, userLab } from '../drizzle/schema.js';
import { Location, UserRole } from '../utils/enums.js';
import type { LocationValue, UserRoleValue } from '../utils/enums.js';
import { NotFoundError } from '../utils/errors.js';

/**
 * A single place that decides whether an actor may touch a lab-scoped resource.
 * Labs are always read from the database, never from the JWT, so an admin
 * reassigning an LA takes effect without the user signing in again.
 */
export const ALL_LABS: readonly LocationValue[] = Object.values(Location);

export interface Actor {
  id: string;
  role?: UserRoleValue;
}

export async function isAdmin(userId: string): Promise<boolean> {
  const row = await db.query.user.findFirst({
    columns: { role: true },
    where: eq(user.id, userId),
  });
  return row?.role === UserRole.ADMIN;
}

/** Admins can work everywhere; LAs only in their assigned labs; nobody else. */
export async function getLabScope(userId: string): Promise<LocationValue[]> {
  const row = await db.query.user.findFirst({
    columns: { role: true },
    where: eq(user.id, userId),
  });

  if (row?.role === UserRole.ADMIN) return [...ALL_LABS];
  if (row?.role !== UserRole.LA) return [];

  const assignments = await db
    .select({ lab: userLab.lab })
    .from(userLab)
    .where(eq(userLab.userId, userId));
  return assignments.map((assignment) => assignment.lab);
}

/** Convenience overload for callers that already know the role from the JWT. */
export async function getLabScopeForRole(
  userId: string,
  role: UserRoleValue | undefined,
): Promise<LocationValue[]> {
  if (role === UserRole.ADMIN) return [...ALL_LABS];
  if (role !== UserRole.LA) return [];
  return getLabScope(userId);
}

export function labInScope(labs: readonly LocationValue[], lab: LocationValue | null | undefined) {
  return lab != null && labs.includes(lab);
}

/**
 * Throws a 404 (not a 403) for another lab's resource so an LA cannot probe
 * which labs exist. Admins are unrestricted.
 */
export async function requireStaffForLab(
  actor: Actor,
  lab: LocationValue | null | undefined,
  entity = 'Resource',
): Promise<void> {
  const labs = await getLabScope(actor.id);
  const admin = await isAdmin(actor.id);
  if (admin || labInScope(labs, lab)) return;
  throw new NotFoundError(entity, lab ?? 'unknown');
}

/** Non-throwing variant for list filtering. */
export async function canAccessLab(
  actor: Actor,
  lab: LocationValue | null | undefined,
  adminRole?: UserRoleValue,
): Promise<boolean> {
  if (adminRole === UserRole.ADMIN || (await isAdmin(actor.id))) return true;
  const labs = await getLabScope(actor.id);
  return labInScope(labs, lab);
}

/** Lab sets assigned to a user — exclusively an admin operation. */
export async function setUserLabs(
  userId: string,
  labs: LocationValue[],
  executor: Pick<typeof db, 'delete' | 'insert'> = db,
): Promise<LocationValue[]> {
  const unique = [...new Set(labs)];
  await executor.delete(userLab).where(eq(userLab.userId, userId));
  if (unique.length > 0) {
    await executor.insert(userLab).values(
      unique.map((lab) => ({
        userId,
        lab,
        createdAt: new Date().toISOString(),
      })),
    );
  }
  return unique;
}

export async function getAssignedLabs(userId: string): Promise<LocationValue[]> {
  const assignments = await db
    .select({ lab: userLab.lab })
    .from(userLab)
    .where(eq(userLab.userId, userId));
  return assignments.map((assignment) => assignment.lab);
}

/**
 * Add an admin's overview of a user's labs to a user-management response.
 * Single query for a page of users instead of per-row round trips.
 */
export async function getAssignedLabsByUserIds(
  userIds: string[],
): Promise<Map<string, LocationValue[]>> {
  const result = new Map<string, LocationValue[]>();
  if (userIds.length === 0) return result;

  const rows = await db
    .select({ userId: userLab.userId, lab: userLab.lab })
    .from(userLab)
    .where(inArray(userLab.userId, userIds));

  for (const row of rows) {
    const labs = result.get(row.userId) ?? [];
    labs.push(row.lab);
    result.set(row.userId, labs);
  }
  return result;
}

/**
 * Accepts both the stored enum value (`IoT_Lab`) and the human label (`IoT Lab`)
 * used by the component and signup forms.
 */
export function toLabValue(raw: string | null | undefined): LocationValue | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if ((ALL_LABS as readonly string[]).includes(trimmed)) return trimmed as LocationValue;
  const enumValue = trimmed.replace(/\s+/g, '_') as LocationValue;
  return (ALL_LABS as readonly string[]).includes(enumValue) ? enumValue : null;
}

export function areValidLabs(raw: unknown): raw is string[] {
  return Array.isArray(raw) && raw.every((value) => typeof value === 'string' && toLabValue(value));
}
