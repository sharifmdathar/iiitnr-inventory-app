import './test-setup.js';

import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'bun:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/drizzle/db.js';
import { auditLog, component as componentTable } from '../src/drizzle/schema.js';
import {
  createComponent,
  createUser,
  deleteAllRequests,
  deleteComponents,
  deleteUsers,
  ComponentCategory,
  Location,
  UserRole,
} from './helpers.js';
import { findOrCreateGoogleUser } from '../src/routes/auth.js';
import { getAssignedLabs, getLabScope } from '../src/services/lab-scope.js';
import type { UserRoleValue } from '../src/utils/enums.js';

let app: Awaited<ReturnType<typeof buildApp>>;

let adminUserId: string;
let adminToken: string;
let studentId: string;
let studentToken: string;
let facultyId: string;
let facultyToken: string;
let laIotId: string;
let laIotToken: string;
let laRoboId: string;
let laRoboToken: string;
let laBothId: string;
let laBothToken: string;

let iotComponentId: string;
let roboComponentId: string;

const createdUserIds: string[] = [];
const createdComponentIds: string[] = [];

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const tokenFor = (id: string, role: (typeof UserRole)[keyof typeof UserRole]) =>
  app.jwt.sign({ sub: id, role }, { expiresIn: '1h' });

async function submit(items: { componentId: string; quantity: number }[], token = studentToken) {
  return app.inject({
    method: 'POST',
    url: '/requests',
    headers: bearer(token),
    payload: {
      items,
      targetFacultyId: facultyId,
      projectTitle: `Lab scope ${crypto.randomUUID()}`,
    },
  });
}

async function transition(requestId: string, status: string, token: string) {
  return app.inject({
    method: 'PUT',
    url: `/requests/${requestId}`,
    headers: bearer(token),
    payload: { status },
  });
}

beforeAll(async () => {
  app = await buildApp();

  const suffix = crypto.randomUUID();

  const admin = await createUser({
    email: `scope-admin_${suffix}@example.com`,
    name: 'Scope Admin',
    role: UserRole.ADMIN,
  });
  adminUserId = admin.id;
  adminToken = tokenFor(admin.id, UserRole.ADMIN);

  const student = await createUser({
    email: `scope-student_${suffix}@example.com`,
    name: 'Scope Student',
    role: UserRole.STUDENT,
  });
  studentId = student.id;
  studentToken = tokenFor(student.id, UserRole.STUDENT);

  const faculty = await createUser({
    email: `scope-faculty_${suffix}@example.com`,
    name: 'Scope Faculty',
    role: UserRole.FACULTY,
  });
  facultyId = faculty.id;
  facultyToken = tokenFor(faculty.id, UserRole.FACULTY);

  const laIot = await createUser({
    email: `scope-la-iot_${suffix}@example.com`,
    name: 'IoT LA',
    role: UserRole.LA,
    labs: [Location.IoT_Lab],
  });
  laIotId = laIot.id;
  laIotToken = tokenFor(laIot.id, UserRole.LA);

  const laRobo = await createUser({
    email: `scope-la-robo_${suffix}@example.com`,
    name: 'Robo LA',
    role: UserRole.LA,
    labs: [Location.Robo_Lab],
  });
  laRoboId = laRobo.id;
  laRoboToken = tokenFor(laRobo.id, UserRole.LA);

  const laBoth = await createUser({
    email: `scope-la-both_${suffix}@example.com`,
    name: 'Both LA',
    role: UserRole.LA,
    labs: [Location.IoT_Lab, Location.Robo_Lab],
  });
  laBothId = laBoth.id;
  laBothToken = tokenFor(laBoth.id, UserRole.LA);

  createdUserIds.push(adminUserId, studentId, facultyId, laIotId, laRoboId, laBothId);

  const iot = await createComponent({
    name: `Scope IoT ${suffix}`,
    totalQuantity: 20,
    category: ComponentCategory.Sensors,
    location: Location.IoT_Lab,
  });
  iotComponentId = iot.id;
  const robo = await createComponent({
    name: `Scope Robo ${suffix}`,
    totalQuantity: 20,
    category: ComponentCategory.Actuators,
    location: Location.Robo_Lab,
  });
  roboComponentId = robo.id;
  createdComponentIds.push(iotComponentId, roboComponentId);
});

afterAll(async () => {
  await deleteAllRequests();
  await db.delete(auditLog).where(eq(auditLog.entityId, laIotId));
  await deleteComponents(createdComponentIds);
  await deleteUsers(createdUserIds);
  await app.close();
});

beforeEach(async () => {
  await deleteAllRequests();
  await db
    .update(componentTable)
    .set({ availableQuantity: 20 })
    .where(eq(componentTable.id, iotComponentId));
  await db
    .update(componentTable)
    .set({ availableQuantity: 20 })
    .where(eq(componentTable.id, roboComponentId));
});

describe('lab scope — components', () => {
  test('LA can only create components in their labs; admins can create anywhere', async () => {
    const allowed = await app.inject({
      method: 'POST',
      url: '/components',
      headers: bearer(laIotToken),
      payload: { name: 'LA IoT part', location: 'IoT Lab', totalQuantity: 2 },
    });
    assert.equal(allowed.statusCode, 201);
    createdComponentIds.push(allowed.json().component.id);

    const denied = await app.inject({
      method: 'POST',
      url: '/components',
      headers: bearer(laIotToken),
      payload: { name: 'LA Robo part', location: 'Robo Lab', totalQuantity: 2 },
    });
    assert.equal(denied.statusCode, 404);

    const adminCreate = await app.inject({
      method: 'POST',
      url: '/components',
      headers: bearer(adminToken),
      payload: { name: 'Admin Robo part', location: 'Robo Lab', totalQuantity: 2 },
    });
    assert.equal(adminCreate.statusCode, 201);
    createdComponentIds.push(adminCreate.json().component.id);
  });

  test('location is required on create', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/components',
      headers: bearer(adminToken),
      payload: { name: 'No lab part' },
    });
    assert.equal(response.statusCode, 400);
    assert.match(response.json().error, /location is required/);
  });

  test('LA gets 404 for another lab component on update and delete', async () => {
    const update = await app.inject({
      method: 'PUT',
      url: `/components/${roboComponentId}`,
      headers: bearer(laIotToken),
      payload: { name: 'Hacked Robo' },
    });
    assert.equal(update.statusCode, 404);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/components/${roboComponentId}`,
      headers: bearer(laIotToken),
    });
    assert.equal(remove.statusCode, 404);

    const own = await app.inject({
      method: 'PUT',
      url: `/components/${iotComponentId}`,
      headers: bearer(laIotToken),
      payload: { name: `Renamed ${crypto.randomUUID()}` },
    });
    assert.equal(own.statusCode, 200);
  });

  test('LA cannot move a component to another lab; admin can', async () => {
    const denied = await app.inject({
      method: 'PUT',
      url: `/components/${iotComponentId}`,
      headers: bearer(laIotToken),
      payload: { location: 'Robo Lab' },
    });
    assert.equal(denied.statusCode, 403);

    const adminMove = await app.inject({
      method: 'PUT',
      url: `/components/${iotComponentId}`,
      headers: bearer(adminToken),
      payload: { location: 'IoT Lab' },
    });
    assert.equal(adminMove.statusCode, 200);
  });

  test('CSV import only accepts rows in the LA labs; export only contains their labs', async () => {
    const bad = await app.inject({
      method: 'POST',
      url: '/components/import/csv',
      headers: { ...bearer(laIotToken), 'content-type': 'text/csv' },
      body: 'Name,Location,Total Quantity\nRobo from CSV,Robo Lab,2',
    });
    assert.equal(bad.statusCode, 400);

    const good = await app.inject({
      method: 'POST',
      url: '/components/import/csv',
      headers: { ...bearer(laIotToken), 'content-type': 'text/csv' },
      body: 'Name,Location,Total Quantity\nIoT from CSV,IoT Lab,2',
    });
    assert.equal(good.statusCode, 201);
    createdComponentIds.push(...good.json().components.map((c: { id: string }) => c.id));

    const exportResponse = await app.inject({
      method: 'GET',
      url: '/components/export/csv',
      headers: bearer(laIotToken),
    });
    assert.equal(exportResponse.statusCode, 200);
    assert.match(exportResponse.payload, /,IoT Lab,/);
    assert.doesNotMatch(exportResponse.payload, /,Robo Lab,/);
  });

  test('component image routes are scoped', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: `/components/${roboComponentId}/image`,
      headers: bearer(laIotToken),
    });
    assert.equal(response.statusCode, 404);
  });
});

describe('lab scope — requests', () => {
  test('mixed-lab items are rejected with 400; same-lab requests record the lab', async () => {
    const mixed = await submit([
      { componentId: iotComponentId, quantity: 1 },
      { componentId: roboComponentId, quantity: 1 },
    ]);
    assert.equal(mixed.statusCode, 400);
    assert.match(mixed.json().error, /same lab/);

    const single = await submit([{ componentId: iotComponentId, quantity: 1 }]);
    assert.equal(single.statusCode, 201);
    assert.equal(single.json().request.lab, Location.IoT_Lab);

    const adminRobo = await submit([{ componentId: roboComponentId, quantity: 1 }], adminToken);
    assert.equal(adminRobo.statusCode, 201);
    assert.equal(adminRobo.json().request.lab, Location.Robo_Lab);
  });

  test('merging cannot add an item from another lab', async () => {
    const created = await submit([{ componentId: iotComponentId, quantity: 1 }]);
    const id = created.json().request.id as string;

    const merge = await app.inject({
      method: 'POST',
      url: `/requests/${id}/merge`,
      headers: bearer(studentToken),
      payload: { items: [{ componentId: roboComponentId, quantity: 1 }] },
    });
    assert.equal(merge.statusCode, 400);
  });

  test('LA cannot read, approve, issue or delete another lab request', async () => {
    const roboRequest = await submit([{ componentId: roboComponentId, quantity: 1 }]);
    const id = roboRequest.json().request.id as string;

    const detail = await app.inject({
      method: 'GET',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
    });
    assert.equal(detail.statusCode, 404);

    const otp = await app.inject({
      method: 'POST',
      url: `/requests/${id}/otp`,
      headers: bearer(laIotToken),
    });
    assert.equal(otp.statusCode, 404);

    const approve = await transition(id, 'APPROVED', laIotToken);
    assert.equal(approve.statusCode, 404);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
    });
    assert.equal(remove.statusCode, 404);

    // A faculty member can still approve a request targeting them in any lab.
    const facultyApprove = await transition(id, 'APPROVED', facultyToken);
    assert.equal(facultyApprove.statusCode, 200);

    const laRoboApprove = await transition(id, 'REJECTED', laRoboToken);
    assert.equal(laRoboApprove.statusCode, 400); // only APPROVED -> REJECTED for staff
  });

  test('LA keeps student powers on their own request in another lab, but not staff actions', async () => {
    const created = await submit([{ componentId: roboComponentId, quantity: 1 }], laIotToken);
    assert.equal(created.statusCode, 201);
    const id = created.json().request.id as string;

    const detail = await app.inject({
      method: 'GET',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
    });
    assert.equal(detail.statusCode, 200);

    const otp = await app.inject({
      method: 'POST',
      url: `/requests/${id}/otp`,
      headers: bearer(laIotToken),
    });
    assert.equal(otp.statusCode, 200);

    // Default list stays scoped to the LA's labs; mine=true shows their own submissions.
    const scoped = await app.inject({
      method: 'GET',
      url: '/requests',
      headers: bearer(laIotToken),
    });
    const scopedIds = (scoped.json().requests as { id: string }[]).map((r) => r.id);
    assert.equal(scopedIds.includes(id), false);

    const mine = await app.inject({
      method: 'GET',
      url: '/requests?mine=true',
      headers: bearer(laIotToken),
    });
    const mineIds = (mine.json().requests as { id: string }[]).map((r) => r.id);
    assert.equal(mineIds.includes(id), true);

    // Staff-only transitions stay scoped to the LA's own labs.
    const selfApprove = await transition(id, 'APPROVED', laIotToken);
    assert.equal(selfApprove.statusCode, 404);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
    });
    assert.equal(remove.statusCode, 204);
  });

  test('LA can request a renewal on their own request in another lab', async () => {
    const created = await submit([{ componentId: roboComponentId, quantity: 1 }], laIotToken);
    const id = created.json().request.id as string;

    assert.equal((await transition(id, 'APPROVED', facultyToken)).statusCode, 200);
    const issue = await app.inject({
      method: 'PUT',
      url: `/requests/${id}`,
      headers: bearer(laRoboToken),
      payload: { status: 'ISSUED', issueItems: [{ componentId: roboComponentId, quantity: 1 }] },
    });
    assert.equal(issue.statusCode, 200);

    const renew = await app.inject({
      method: 'PUT',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
      payload: { status: 'REQUESTED_RENEW', lastRenewReason: 'Need more time' },
    });
    assert.equal(renew.statusCode, 200);
  });

  test('LA can act on requests in their own lab; issue and return stay scoped', async () => {
    const created = await submit([{ componentId: iotComponentId, quantity: 2 }]);
    const id = created.json().request.id as string;

    const approve = await transition(id, 'APPROVED', laIotToken);
    assert.equal(approve.statusCode, 200);

    const issue = await app.inject({
      method: 'PUT',
      url: `/requests/${id}`,
      headers: bearer(laIotToken),
      payload: { status: 'ISSUED', issueItems: [{ componentId: iotComponentId, quantity: 2 }] },
    });
    assert.equal(issue.statusCode, 200);

    const otherLabReturn = await app.inject({
      method: 'PUT',
      url: `/requests/${id}`,
      headers: bearer(laRoboToken),
      payload: { status: 'RETURNED' },
    });
    assert.equal(otherLabReturn.statusCode, 404);

    const returned = await transition(id, 'RETURNED', laIotToken);
    assert.equal(returned.statusCode, 200);
  });

  test('request list is scoped for LAs and filterable by lab for admins', async () => {
    await submit([{ componentId: iotComponentId, quantity: 1 }]);
    await submit([{ componentId: roboComponentId, quantity: 1 }]);

    const laList = await app.inject({
      method: 'GET',
      url: '/requests',
      headers: bearer(laIotToken),
    });
    assert.equal(laList.statusCode, 200);
    assert.ok(laList.json().requests.length > 0);
    assert.ok(laList.json().requests.every((r: { lab: string }) => r.lab === Location.IoT_Lab));

    const bothList = await app.inject({
      method: 'GET',
      url: '/requests',
      headers: bearer(laBothToken),
    });
    assert.equal(bothList.statusCode, 200);
    assert.ok(bothList.json().requests.some((r: { lab: string }) => r.lab === Location.Robo_Lab));

    const adminFilter = await app.inject({
      method: 'GET',
      url: '/requests?lab=Robo%20Lab',
      headers: bearer(adminToken),
    });
    assert.equal(adminFilter.statusCode, 200);
    assert.ok(adminFilter.json().requests.length > 0);
    assert.ok(
      adminFilter.json().requests.every((r: { lab: string }) => r.lab === Location.Robo_Lab),
    );
  });

  test('request CSV export is scoped for LAs', async () => {
    await submit([{ componentId: iotComponentId, quantity: 1 }]);
    await submit([{ componentId: roboComponentId, quantity: 1 }]);

    const response = await app.inject({
      method: 'GET',
      url: '/requests/export/csv',
      headers: bearer(laIotToken),
    });
    assert.equal(response.statusCode, 200);

    const list = await app.inject({
      method: 'GET',
      url: '/requests',
      headers: bearer(laIotToken),
    });
    assert.equal(list.statusCode, 200);
    const csvRows = response.payload.trim().split('\n').length - 1;
    assert.equal(csvRows, list.json().requests.length);
    assert.ok(csvRows > 0);
  });
});

describe('lab scope — staff fan-out and user management', () => {
  test('new request notifications reach admins and LAs of that lab only', async () => {
    const response = await submit([{ componentId: iotComponentId, quantity: 1 }]);
    assert.equal(response.statusCode, 201);

    const inbox = async (token: string) => {
      const res = await app.inject({
        method: 'GET',
        url: '/notifications',
        headers: bearer(token),
      });
      assert.equal(res.statusCode, 200);
      return res.json() as { notifications: { requestId: string | null }[] };
    };

    const requestId = response.json().request.id as string;
    const hasNotification = (inbox: { notifications: { requestId: string | null }[] }) =>
      inbox.notifications.some((n) => n.requestId === requestId);

    assert.ok(hasNotification(await inbox(adminToken)));
    assert.ok(hasNotification(await inbox(laIotToken)));
    assert.ok(hasNotification(await inbox(laBothToken)));
    assert.equal(hasNotification(await inbox(laRoboToken)), false);
  });

  test('admin can read and change an LA labs through user management', async () => {
    const list = await app.inject({
      method: 'GET',
      url: '/admin/users?limit=200',
      headers: bearer(adminToken),
    });
    assert.equal(list.statusCode, 200);
    const listed = list.json().users.find((u: { id: string }) => u.id === laIotId);
    assert.deepEqual(listed.labs, [Location.IoT_Lab]);

    const update = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${laIotId}`,
      headers: bearer(adminToken),
      payload: { labs: ['IoT Lab', 'VLSI Lab'] },
    });
    assert.equal(update.statusCode, 200);
    assert.deepEqual(update.json().user.labs, [Location.IoT_Lab, Location.VLSI_Lab]);

    const me = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: bearer(laIotToken),
    });
    assert.equal(me.statusCode, 200);
    assert.deepEqual(me.json().user.labs, [Location.IoT_Lab, Location.VLSI_Lab]);

    const invalid = await app.inject({
      method: 'PATCH',
      url: `/admin/users/${laIotId}`,
      headers: bearer(adminToken),
      payload: { labs: ['Mars Lab'] },
    });
    assert.equal(invalid.statusCode, 400);

    // Restore, so later tests still see the original scope.
    await app.inject({
      method: 'PATCH',
      url: `/admin/users/${laIotId}`,
      headers: bearer(adminToken),
      payload: { labs: ['IoT Lab'] },
    });
  });
});

describe('lab scope — signup review', () => {
  test('a requested LA lab is stored for a student pending review and grants nothing', async () => {
    const email = `scope-pending-la_${crypto.randomUUID()}@example.com`;
    const created = await findOrCreateGoogleUser(
      `google-${crypto.randomUUID()}`,
      email,
      'Pending LA',
      null,
      UserRole.LA as UserRoleValue,
      'Robo_Lab',
    );
    createdUserIds.push(created.id);

    assert.equal(created.role, UserRole.STUDENT);
    assert.deepEqual(await getAssignedLabs(created.id), ['Robo_Lab']);
    assert.deepEqual(await getLabScope(created.id), []);
  });

  test('a lab sent with a non-LA role is ignored', async () => {
    const created = await findOrCreateGoogleUser(
      `google-${crypto.randomUUID()}`,
      `scope-plain-student_${crypto.randomUUID()}@example.com`,
      'Plain Student',
      null,
      UserRole.STUDENT as UserRoleValue,
      'Robo_Lab',
    );
    createdUserIds.push(created.id);

    assert.deepEqual(await getAssignedLabs(created.id), []);
  });
});

describe('lab scope — signup', () => {
  test('LA signup requires a lab', async () => {
    await expect(
      findOrCreateGoogleUser(
        `google-sub-no-lab-${crypto.randomUUID()}`,
        `la-no-lab-${crypto.randomUUID()}@iiitnr.edu.in`,
        'No Lab LA',
        null,
        UserRole.LA,
      ),
    ).rejects.toThrow(/lab is required/);
  });

  test('LA signup with a lab is active in that lab immediately', async () => {
    // Letters-only local part: the signup role is only kept as LA when the email derives it.
    const email = `${crypto
      .randomUUID()
      .replace(/[^a-z]/g, '')
      .slice(0, 12)}@iiitnr.edu.in`;
    const created = await findOrCreateGoogleUser(
      `google-sub-with-lab-${crypto.randomUUID()}`,
      email,
      'With Lab LA',
      null,
      UserRole.LA,
      'Robo Lab',
    );
    createdUserIds.push(created.id);

    const me = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: bearer(tokenFor(created.id, UserRole.LA)),
    });
    assert.equal(me.statusCode, 200);
    assert.deepEqual(me.json().user.labs, [Location.Robo_Lab]);
  });
});
