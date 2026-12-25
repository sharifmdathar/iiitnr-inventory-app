import './test-setup.js';

import { describe, test, beforeAll, afterAll, beforeEach, afterEach } from 'bun:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/drizzle/db.js';
import { component, request } from '../src/drizzle/schema.js';
import * as RequestService from '../src/services/RequestService.js';
import { expireOverdueRequests } from '../src/services/request-expiry.js';
import { syncAccruedFees } from '../src/services/late-fee.js';
import { IST_DAY_MS, istDayStart } from '../src/services/date-utils.js';
import {
  createComponent,
  createRequest,
  createUser,
  deleteAllRequests,
  deleteComponents,
  deleteUsers,
  findComponentById,
  findRequestById,
  UserRole,
} from './helpers.js';

let app: Awaited<ReturnType<typeof buildApp>>;
let adminToken: string;
let studentToken: string;
let facultyToken: string;
let studentId: string;
let adminUserId: string;
let facultyId: string;
let createdComponentIds: string[] = [];

const createdOtherUserIds: string[] = [];
const requestStatus = {
  APPROVED: 'APPROVED',
  ISSUED: 'ISSUED',
  PARTIALLY_ISSUED: 'PARTIALLY_ISSUED',
  RETURNED: 'RETURNED',
  PARTIALLY_RETURNED: 'PARTIALLY_RETURNED',
} as const;

beforeAll(async () => {
  app = await buildApp();

  const suffix = crypto.randomUUID();
  const passwordHash = await Bun.password.hash('password123', { algorithm: 'bcrypt', cost: 12 });

  const adminUser = await createUser({
    email: `admin_${suffix}@example.com`,
    passwordHash,
    name: 'Admin User',
    role: UserRole.ADMIN,
  });
  adminUserId = adminUser.id;
  adminToken = app.jwt.sign({ sub: adminUser.id, role: adminUser.role }, { expiresIn: '1h' });

  const studentUser = await createUser({
    email: `student_${suffix}@example.com`,
    passwordHash,
    name: 'Student User',
    role: UserRole.STUDENT,
  });
  studentId = studentUser.id;
  studentToken = app.jwt.sign({ sub: studentUser.id, role: studentUser.role }, { expiresIn: '1h' });

  const facultyUser = await createUser({
    email: `faculty_${suffix}@example.com`,
    passwordHash,
    name: 'Faculty User',
    role: UserRole.FACULTY,
  });
  facultyId = facultyUser.id;
  facultyToken = app.jwt.sign({ sub: facultyUser.id, role: facultyUser.role }, { expiresIn: '1h' });
});

afterAll(async () => {
  await deleteAllRequests();
  const userIds = [adminUserId, studentId, facultyId, ...createdOtherUserIds].filter(Boolean);
  await deleteUsers(userIds);
  await app.close();
});

describe('Request API', () => {
  beforeEach(async () => {
    await deleteAllRequests();
    createdComponentIds = [];
  });

  afterEach(async () => {
    await deleteAllRequests();
    if (createdComponentIds.length > 0) {
      await deleteComponents(createdComponentIds);
    }
  });

  describe('GET /faculty - List faculty', () => {
    test('returns 401 without token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/faculty',
      });
      assert.equal(response.statusCode, 401);
    });

    test('returns list of faculty users', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/faculty',
        headers: { authorization: `Bearer ${studentToken}` },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.ok(Array.isArray(body.faculty));
      assert.ok(
        body.faculty.some(
          (u: { id: string; role: string }) => u.id === facultyId && u.role === 'FACULTY',
        ),
      );
    });
  });

  describe('POST /requests - Create request', () => {
    test('returns 401 without token', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        payload: {
          items: [{ componentId: 'component-1', quantity: 1 }],
        },
      });

      assert.equal(response.statusCode, 401);
    });

    test('returns 400 when items are missing', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: {
          authorization: `Bearer ${studentToken}`,
        },
        payload: {},
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 400 when targetFacultyId is missing', async () => {
      const component = await createComponent({
        name: 'Resistor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(component.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: component.id, quantity: 1 }],
          projectTitle: 'Test',
        },
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 400 when projectTitle is missing', async () => {
      const component = await createComponent({
        name: 'Resistor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(component.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: component.id, quantity: 1 }],
          targetFacultyId: facultyId,
        },
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 400 when quantity is invalid', async () => {
      const component = await createComponent({
        name: 'Resistor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(component.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: component.id, quantity: 0 }],
          targetFacultyId: facultyId,
          projectTitle: 'Test',
        },
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 400 when item does not exist', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: 'missing-component', quantity: 2 }],
          targetFacultyId: facultyId,
          projectTitle: 'Test',
        },
      });

      assert.equal(response.statusCode, 400);
    });

    test('creates a request with multiple items', async () => {
      const item1 = await createComponent({
        name: 'Arduino',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      const item2 = await createComponent({
        name: 'Breadboard',
        totalQuantity: 20,
        availableQuantity: 20,
      });
      createdComponentIds.push(item1.id, item2.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [
            { componentId: item1.id, quantity: 1 },
            { componentId: item2.id, quantity: 2 },
          ],
          targetFacultyId: facultyId,
          projectTitle: 'Multi-Item Project',
        },
      });

      assert.equal(response.statusCode, 201);
      const body = response.json();
      assert.equal(body.request.userId, studentId);
      assert.equal(body.request.status, 'PENDING');
      assert.equal(body.request.items.length, 2);
      assert.equal(body.request.targetFacultyId, facultyId);
    });

    test('creates a request with targetFacultyId', async () => {
      const item = await createComponent({
        name: 'Requested to Faculty',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: item.id, quantity: 1 }],
          targetFacultyId: facultyId,
          projectTitle: 'Faculty Request',
        },
      });

      assert.equal(response.statusCode, 201);
      const body = response.json();
      assert.equal(body.request.targetFacultyId, facultyId);
      assert.ok(body.request.targetFaculty);
      assert.equal(body.request.targetFaculty.id, facultyId);
      assert.equal(body.request.targetFaculty.role, 'FACULTY');
    });

    test('returns 400 for invalid targetFacultyId', async () => {
      const item = await createComponent({
        name: 'Invalid Faculty',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: item.id, quantity: 1 }],
          targetFacultyId: studentId,
          projectTitle: 'Test',
        },
      });

      assert.equal(response.statusCode, 400);
    });

    test('creates a request with projectTitle', async () => {
      const item = await createComponent({
        name: 'With Project',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: item.id, quantity: 1 }],
          targetFacultyId: facultyId,
          projectTitle: 'My IoT Project',
        },
      });

      assert.equal(response.statusCode, 201);
      const body = response.json();
      assert.equal(body.request.projectTitle, 'My IoT Project');
    });

    test('returns 400 for duplicate componentId in request', async () => {
      const item = await createComponent({
        name: 'Duplicate Check',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const response = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [
            { componentId: item.id, quantity: 1 },
            { componentId: item.id, quantity: 2 },
          ],
          targetFacultyId: facultyId,
          projectTitle: 'Duplicate Project',
        },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('duplicate componentId'));
    });
  });

  describe('POST /requests/:id/merge - Merge items into a pending request', () => {
    test('returns 401 without token', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/requests/some-id/merge',
        payload: { items: [{ componentId: 'component-1', quantity: 1 }] },
      });

      assert.equal(response.statusCode, 401);
    });

    test('returns 400 when items are missing', async () => {
      const item = await createComponent({
        name: 'Merge Missing Items',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Missing Items Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {},
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 404 when the request does not exist', async () => {
      const response = await app.inject({
        method: 'POST',
        url: `/requests/${crypto.randomUUID()}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { items: [{ componentId: 'component-1', quantity: 1 }] },
      });

      assert.equal(response.statusCode, 404);
    });

    test('merges items into own pending request and reserves only the added stock', async () => {
      const held = await createComponent({
        name: 'Merge Held',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      const fresh = await createComponent({
        name: 'Merge Fresh',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(held.id, fresh.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Target',
        items: [{ componentId: held.id, quantity: 2 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [
            { componentId: held.id, quantity: 3 },
            { componentId: fresh.id, quantity: 1 },
          ],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.id, req.id);

      const updated = await findRequestById(req.id);
      const heldItem = updated?.items.find((i) => i.componentId === held.id);
      const freshItem = updated?.items.find((i) => i.componentId === fresh.id);
      assert.equal(heldItem?.quantity, 5);
      assert.equal(freshItem?.quantity, 1);

      const heldAfter = await findComponentById(held.id);
      const freshAfter = await findComponentById(fresh.id);
      assert.equal(heldAfter?.availableQuantity, 7);
      assert.equal(freshAfter?.availableQuantity, 4);
    });

    test('returns 400 when merging into a non-pending request', async () => {
      const item = await createComponent({
        name: 'Merge Non Pending',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Non Pending Request',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { items: [{ componentId: item.id, quantity: 1 }] },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('PENDING'));
    });

    test('student cannot merge into someone else request', async () => {
      const item = await createComponent({
        name: 'Merge Foreign',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: adminUserId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Foreign Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { items: [{ componentId: item.id, quantity: 1 }] },
      });

      assert.equal(response.statusCode, 403);
    });

    test('admin can merge into any pending request', async () => {
      const item = await createComponent({
        name: 'Merge By Admin',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge By Admin Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { items: [{ componentId: item.id, quantity: 2 }] },
      });

      assert.equal(response.statusCode, 200);
      const updated = await findRequestById(req.id);
      assert.equal(updated?.items.find((i) => i.componentId === item.id)?.quantity, 3);
    });

    test('insufficient stock rejects the merge and leaves the request unchanged', async () => {
      const item = await createComponent({
        name: 'Merge Shortage',
        totalQuantity: 5,
        availableQuantity: 1,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Shortage Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { items: [{ componentId: item.id, quantity: 2 }] },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('insufficient quantity'));

      const updated = await findRequestById(req.id);
      assert.equal(updated?.items.find((i) => i.componentId === item.id)?.quantity, 1);
      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 1);
    });

    test('returns 400 for duplicate componentId in merge payload', async () => {
      const item = await createComponent({
        name: 'Merge Duplicate',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Merge Duplicate Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/merge`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [
            { componentId: item.id, quantity: 1 },
            { componentId: item.id, quantity: 2 },
          ],
        },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('duplicate componentId'));
    });
  });

  describe('DELETE /requests/:id - Retract request', () => {
    test('student can delete own pending request', async () => {
      const component = await createComponent({
        name: 'To Delete',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(component.id);

      const createResponse = await app.inject({
        method: 'POST',
        url: '/requests',
        headers: { authorization: `Bearer ${studentToken}` },
        payload: {
          items: [{ componentId: component.id, quantity: 1 }],
          targetFacultyId: facultyId,
          projectTitle: 'To Delete',
        },
      });

      assert.equal(createResponse.statusCode, 201);
      const createdId = createResponse.json().request.id;

      const deleteResponse = await app.inject({
        method: 'DELETE',
        url: `/requests/${createdId}`,
        headers: {
          authorization: `Bearer ${studentToken}`,
        },
      });

      assert.equal(deleteResponse.statusCode, 204);
      const exists = await findRequestById(createdId);
      assert.equal(exists, null);
    });

    test('student cannot delete someone else request', async () => {
      const component = await createComponent({
        name: 'Other User Component',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(component.id);

      const otherUser = await createUser({
        email: `other_${crypto.crypto.randomUUID()}@example.com`,
        passwordHash: 'hash',
        name: 'Other User',
        role: UserRole.STUDENT,
      });
      createdOtherUserIds.push(otherUser.id);

      const req = await createRequest({
        userId: otherUser.id,
        targetFacultyId: facultyId,
        projectTitle: 'Other User Project',
        items: [{ componentId: component.id, quantity: 1 }],
      });

      const deleteResponse = await app.inject({
        method: 'DELETE',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${studentToken}` },
      });

      assert.equal(deleteResponse.statusCode, 403);
    });

    test('cannot delete non-pending request', async () => {
      const component = await createComponent({
        name: 'Approved Component',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(component.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Approved Component',
        status: requestStatus.APPROVED,
        items: [{ componentId: component.id, quantity: 1 }],
      });

      const deleteResponse = await app.inject({
        method: 'DELETE',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${studentToken}` },
      });

      assert.equal(deleteResponse.statusCode, 400);
      const stillExists = await findRequestById(req.id);
      assert.ok(stillExists);
    });
  });

  describe('GET /requests - List by user/status', () => {
    test('returns 401 without token', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/requests',
      });

      assert.equal(response.statusCode, 401);
    });

    test('student only sees own requests even with userId filter', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const otherUser = await createUser({
        email: `other_${crypto.crypto.randomUUID()}@example.com`,
        passwordHash: 'hash',
        name: 'Other User',
        role: UserRole.STUDENT,
      });
      createdOtherUserIds.push(otherUser.id);

      await createRequest({
        userId: otherUser.id,
        targetFacultyId: facultyId,
        projectTitle: 'Other User Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Student Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'GET',
        url: `/requests?userId=${otherUser.id}`,
        headers: {
          authorization: `Bearer ${studentToken}`,
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.requests.length, 1);
      assert.equal(body.requests[0].userId, studentId);
    });

    test('mine=true returns own requests even for faculty', async () => {
      const item = await createComponent({
        name: 'Mine Filter',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      // A request the faculty submitted targeting someone else: the default
      // faculty list (requests targeting them) must not include it.
      const req = await createRequest({
        userId: facultyId,
        targetFacultyId: adminUserId,
        projectTitle: 'Faculty Own Request',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const mineResponse = await app.inject({
        method: 'GET',
        url: '/requests?mine=true',
        headers: { authorization: `Bearer ${facultyToken}` },
      });

      assert.equal(mineResponse.statusCode, 200);
      const mineBody = mineResponse.json();
      assert.deepEqual(
        mineBody.requests.map((r: { id: string }) => r.id),
        [req.id],
      );

      const defaultResponse = await app.inject({
        method: 'GET',
        url: '/requests',
        headers: { authorization: `Bearer ${facultyToken}` },
      });

      assert.equal(defaultResponse.statusCode, 200);
      const defaultBody = defaultResponse.json();
      assert.ok(!defaultBody.requests.some((r: { id: string }) => r.id === req.id));
    });

    test('admin can filter by user and status', async () => {
      const item = await createComponent({
        name: 'Display',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Display Project',
        status: requestStatus.APPROVED,
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'GET',
        url: `/requests?userId=${studentId}&status=APPROVED`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.ok(body.requests.some((r: { id: string }) => r.id === req.id));
    });

    test('returns 400 for invalid status filter', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/requests?status=INVALID_STATUS',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('invalid status'));
    });

    test('overdue checked-out requests are returned as EXPIRED', async () => {
      const item = await createComponent({
        name: 'Overdue Sensor',
        totalQuantity: 10,
        availableQuantity: 9,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Overdue Checkout',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 1 }],
      });
      const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
      await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

      const response = await app.inject({
        method: 'GET',
        url: '/requests?status=EXPIRED',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.ok(
        body.requests.some(
          (r: { id: string; status: string }) => r.id === req.id && r.status === 'EXPIRED',
        ),
      );
      assert.equal((await findRequestById(req.id))?.status, 'EXPIRED');
    });

    for (const partialStatus of ['PARTIALLY_ISSUED', 'PARTIALLY_RETURNED'] as const) {
      test(`overdue ${partialStatus} requests are swept to EXPIRED`, async () => {
        const item = await createComponent({
          name: `Overdue ${partialStatus} Sensor`,
          totalQuantity: 10,
          availableQuantity: 9,
        });
        createdComponentIds.push(item.id);
        const req = await createRequest({
          userId: studentId,
          targetFacultyId: facultyId,
          projectTitle: `Overdue ${partialStatus} Checkout`,
          status: partialStatus,
          items: [{ componentId: item.id, quantity: 2, fulfilledQuantity: 1 }],
        });
        const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
        await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

        const response = await app.inject({
          method: 'GET',
          url: '/requests?status=EXPIRED',
          headers: { authorization: `Bearer ${adminToken}` },
        });

        assert.equal(response.statusCode, 200);
        const body = response.json();
        assert.ok(
          body.requests.some(
            (r: { id: string; status: string }) => r.id === req.id && r.status === 'EXPIRED',
          ),
        );
        assert.equal((await findRequestById(req.id))?.status, 'EXPIRED');
      });
    }

    test('overdue REQUESTED_RENEW requests are not swept to EXPIRED', async () => {
      const item = await createComponent({
        name: 'Overdue Renewal Sensor',
        totalQuantity: 10,
        availableQuantity: 9,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Overdue Renewal Pending',
        status: 'REQUESTED_RENEW',
        items: [{ componentId: item.id, quantity: 1, fulfilledQuantity: 1 }],
      });
      const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
      await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

      const response = await app.inject({
        method: 'GET',
        url: '/requests?status=EXPIRED',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.ok(
        !body.requests.some((r: { id: string }) => r.id === req.id),
        'a pending renewal must not expire while faculty have not decided',
      );
      assert.equal((await findRequestById(req.id))?.status, 'REQUESTED_RENEW');
    });

    test('expiring a request writes the outstanding stock off the component total', async () => {
      const item = await createComponent({
        name: 'Write Off Sensor',
        totalQuantity: 10,
        availableQuantity: 6,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Write Off Checkout',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
      });
      const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
      await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

      const response = await app.inject({
        method: 'GET',
        url: '/requests?status=EXPIRED',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 200);
      assert.equal((await findRequestById(req.id))?.status, 'EXPIRED');

      const updatedItem = (await findRequestById(req.id))?.items[0];
      assert.equal(updatedItem?.writtenOffQuantity, 4);
      assert.equal(updatedItem?.returnedQuantity, 0);

      const updatedComponent = await findComponentById(item.id);
      // Written off: leaves totalQuantity, but available was already reduced at issue.
      assert.equal(updatedComponent?.totalQuantity, 6);
      assert.equal(updatedComponent?.availableQuantity, 6);
    });

    test('repeated expiry sweeps do not write off twice', async () => {
      const item = await createComponent({
        name: 'Idempotent Write Off Sensor',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Idempotent Write Off',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
      });
      const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
      await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

      const firstSweep = await expireOverdueRequests();
      assert.ok(firstSweep.some((r) => r.id === req.id));
      const afterFirst = await findComponentById(item.id);
      assert.equal(afterFirst?.totalQuantity, 7);

      const secondSweep = await expireOverdueRequests();
      assert.ok(!secondSweep.some((r) => r.id === req.id));
      const afterSecond = await findComponentById(item.id);
      assert.equal(afterSecond?.totalQuantity, 7);
      assert.equal((await findRequestById(req.id))?.items[0].writtenOffQuantity, 3);
    });

    test('faculty sees all requests targeting them', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const approvedRequest = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Approved Request',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const pendingRequest = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Pending Request',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const rejectedRequest = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Rejected Request',
        status: 'REJECTED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const otherFaculty = await createUser({
        email: `other_faculty_${crypto.crypto.randomUUID()}@example.com`,
        passwordHash: 'hash',
        name: 'Other Faculty',
        role: UserRole.FACULTY,
      });
      createdOtherUserIds.push(otherFaculty.id);

      const otherFacultyRequest = await createRequest({
        userId: studentId,
        targetFacultyId: otherFaculty.id,
        projectTitle: 'Other Faculty Request',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'GET',
        url: '/requests',
        headers: {
          authorization: `Bearer ${facultyToken}`,
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      // Should see all 3 requests targeting this faculty
      assert.equal(body.requests.length, 3);

      const requestIds = body.requests.map((r: { id: string }) => r.id);
      assert.ok(
        body.requests.every((r: { targetFacultyId: string }) => r.targetFacultyId === facultyId),
      );
      assert.ok(requestIds.includes(pendingRequest.id));
      assert.ok(requestIds.includes(approvedRequest.id));
      assert.ok(requestIds.includes(rejectedRequest.id));

      // Verify requests not targeting this faculty are not included
      assert.ok(!requestIds.includes(otherFacultyRequest.id));
    });
  });

  describe('PUT /requests/:id - Update request status (approve/reject)', () => {
    test('returns 401 without token', async () => {
      const response = await app.inject({
        method: 'PUT',
        url: '/requests/some-id',
        payload: { status: 'APPROVED' },
      });

      assert.equal(response.statusCode, 401);
    });

    test('returns 400 when status is missing', async () => {
      const response = await app.inject({
        method: 'PUT',
        url: '/requests/some-id',
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: {},
      });

      assert.equal(response.statusCode, 400);
    });

    test('returns 400 when status is invalid', async () => {
      const response = await app.inject({
        method: 'PUT',
        url: '/requests/some-id',
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'INVALID' },
      });

      assert.equal(response.statusCode, 400);
    });

    test('faculty can approve pending request targeting them', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Approve Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'APPROVED' },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'APPROVED');
      assert.equal(body.request.id, req.id);
    });

    test('faculty can reject pending request targeting them', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Reject Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'REJECTED' },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'REJECTED');
      assert.equal(body.request.id, req.id);
    });

    describe('GET /requests/export/csv', () => {
      test('returns 401 without token', async () => {
        const response = await app.inject({
          method: 'GET',
          url: '/requests/export/csv',
        });
        assert.equal(response.statusCode, 401);
      });

      test('returns 403 for STUDENT role', async () => {
        const response = await app.inject({
          method: 'GET',
          url: '/requests/export/csv',
          headers: { authorization: `Bearer ${studentToken}` },
        });
        assert.equal(response.statusCode, 403);
      });

      test('returns 200 and CSV content for ADMIN', async () => {
        const item = await createComponent({
          name: 'Export Request Item',
          totalQuantity: 10,
          availableQuantity: 10,
        });
        createdComponentIds.push(item.id);

        await createRequest({
          userId: studentId,
          targetFacultyId: facultyId,
          projectTitle: 'CSV Export Project',
          status: 'PENDING',
          items: [{ componentId: item.id, quantity: 2 }],
        });

        try {
          const response = await app.inject({
            method: 'GET',
            url: '/requests/export/csv',
            headers: { authorization: `Bearer ${adminToken}` },
          });

          assert.equal(response.statusCode, 200);
          assert.equal(response.headers['content-type'], 'text/csv');
          assert.ok(response.payload.includes('CSV Export Project'));
          assert.ok(response.payload.includes('Export Request Item (Req:2)'));
          assert.ok(
            response.payload.includes(
              'Request ID,User Email,User Name,Target Faculty,Project Title,Status,Created At,Return Due At,Late Fee (INR),Items Summary',
            ),
          );
        } finally {
          // cleanup handled by beforeEach / afterEach deleteAllRequests
        }
      });
    });

    test('faculty cannot approve/reject request not targeting them', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const otherFaculty = await createUser({
        email: `other_faculty_${crypto.crypto.randomUUID()}@example.com`,
        passwordHash: 'hash',
        name: 'Other Faculty',
        role: UserRole.FACULTY,
      });
      createdOtherUserIds.push(otherFaculty.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: otherFaculty.id,
        projectTitle: 'Other Faculty Approve Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'APPROVED' },
      });

      assert.equal(response.statusCode, 403);
    });

    test('cannot update non-pending request', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Cannot Update Non-Pending',
        status: 'RETURNED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'REJECTED' },
      });

      assert.equal(response.statusCode, 400);
    });

    test('admin can approve/reject any pending request', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Admin Approve Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'APPROVED' },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'APPROVED');
    });

    test('student cannot approve/reject requests', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Student Approve Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { status: 'APPROVED' },
      });

      assert.equal(response.statusCode, 403);
    });

    test('ISSUED cannot be set directly from PENDING', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Issued Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('PENDING requests can only be'));
    });

    test('ISSUED requires Admin or LA role', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Issued Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'ISSUED' },
      });

      assert.equal(response.statusCode, 403);
    });

    test('successful ISSUED keeps the stock reserved at creation', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Issued Incremental Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 3 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });

      assert.equal(response.statusCode, 200);
      const updatedComponent = await findComponentById(item.id);
      assert.equal(updatedComponent?.availableQuantity, 7);
      assert.equal((await findRequestById(req.id))?.items[0].fulfilledQuantity, 3);
    });

    test('returns 400 when ISSUED is requested with nothing to issue', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Nothing To Issue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 5 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [{ componentId: crypto.crypto.randomUUID(), quantity: 1 }],
        },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('at least one item'));
      assert.equal((await findRequestById(req.id))?.status, 'APPROVED');
      assert.equal((await findComponentById(item.id))?.availableQuantity, 5);
    });

    test('successful RETURNED increments availableQuantity', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 6,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Return Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 4 }],
      });

      const fulfillRes = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });
      assert.equal(fulfillRes.statusCode, 200);
      assert.equal((await findComponentById(item.id))?.availableQuantity, 6);

      const returnRes = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(returnRes.statusCode, 200);
      assert.equal((await findComponentById(item.id))?.availableQuantity, 10);
      const body = returnRes.json();
      assert.equal(body.request.status, 'RETURNED');
      assert.ok(body.request.returnedAt);
      const updatedReq = await findRequestById(req.id);
      assert.equal(updatedReq?.items[0].fulfilledQuantity, 4);
      assert.equal(updatedReq?.items[0].returnedQuantity, 4);
      const updatedComponent = await findComponentById(item.id);
      assert.equal(updatedComponent?.availableQuantity, 10);
    });

    test('RETURNED requires Admin or LA role', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Return Auth Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(response.statusCode, 403);
    });

    test('APPROVED request cannot be set to RETURNED directly', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Skip Fulfill Return',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('ISSUED'));
    });

    test('returnDueAt is set to 1 month from fulfilled time', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Return Due At Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const res = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });
      const { returnDueAt } = res.json().request;
      const actualTime = new Date(returnDueAt).getTime();
      const expectedTime =
        new Date(res.json().request.fulfilledAt).getTime() + 30 * 24 * 60 * 60 * 1000;

      const diff = Math.abs(actualTime - expectedTime);
      assert.ok(
        diff < 10000,
        `Time difference too large: ${diff}ms, expected ${expectedTime}ms, actual ${actualTime}ms`,
      );
    });

    test('when return would exceed totalQuantity, total is raised to match new available', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Raise Total Return',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 3 }],
      });

      await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });

      const now = new Date().toISOString();
      await db
        .update(component)
        .set({ totalQuantity: 2, updatedAt: now })
        .where(eq(component.id, item.id));

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(response.statusCode, 200);
      const updated = await findComponentById(item.id);
      assert.equal(updated?.availableQuantity, 10);
      assert.equal(updated?.totalQuantity, 10);
    });

    test('student can request renewal', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Renewal Request Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 1 }],
      });
      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${studentToken}` },
        payload: { status: 'REQUESTED_RENEW', lastRenewReason: 'Renewal Reason' },
      });
      assert.equal(response.statusCode, 200);
      const updated = await findRequestById(req.id);
      assert.ok(updated?.lastRenewReason);
      assert.equal(updated?.lastRenewReason, 'Renewal Reason');
    });

    test('faculty can approve renewal request', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);
      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Renewed Test',
        status: 'REQUESTED_RENEW',
        items: [{ componentId: item.id, quantity: 1 }],
      });
      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${facultyToken}` },
        payload: { status: 'RENEWED' },
      });
      assert.equal(response.statusCode, 200);
      const updated = await findRequestById(req.id);
      assert.equal(updated?.status, 'RENEWED');
    });

    test('successful RETURNED from RENEWED increments availableQuantity', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 6,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Renewed Return Test',
        status: 'RENEWED',
        items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'RETURNED');
      const updatedReq = await findRequestById(req.id);
      assert.equal(updatedReq?.items[0].fulfilledQuantity, 4);
      assert.equal(updatedReq?.items[0].returnedQuantity, 4);
      const updatedComponent = await findComponentById(item.id);
      assert.equal(updatedComponent?.availableQuantity, 10);
    });

    test('expired request can be marked returned by admin', async () => {
      const item = await createComponent({
        name: 'Expired Return Sensor',
        totalQuantity: 10,
        availableQuantity: 6,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Expired Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
      });
      const overdueAt = new Date(Date.now() - 60 * 1000).toISOString();
      await db.update(request).set({ returnDueAt: overdueAt }).where(eq(request.id, req.id));

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'RETURNED' },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      // The deadline was missed, so the request stays EXPIRED after the late return.
      assert.equal(body.request.status, 'EXPIRED');
      const updatedReq = await findRequestById(req.id);
      assert.equal(updatedReq?.status, 'EXPIRED');
      assert.equal(updatedReq?.items[0].fulfilledQuantity, 4);
      assert.equal(updatedReq?.items[0].returnedQuantity, 4);
      // Expiry wrote the 4 units off the total, the late return reclaimed them.
      assert.equal(updatedReq?.items[0].writtenOffQuantity, 0);
      const updatedComponent = await findComponentById(item.id);
      assert.equal(updatedComponent?.availableQuantity, 10);
      assert.equal(updatedComponent?.totalQuantity, 10);
    });

    test('RENEWED request cannot be set to ISSUED', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 6,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Renewed Fulfill Test',
        status: 'RENEWED',
        items: [{ componentId: item.id, quantity: 4 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'ISSUED' },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error.includes('RETURNED'));
      assert.equal((await findRequestById(req.id))?.status, 'RENEWED');
      assert.equal((await findComponentById(item.id))?.availableQuantity, 6);
    });
  });

  describe('Partial Issue/Return', () => {
    test('partial issue sets PARTIALLY_ISSUED and releases the unissued remainder', async () => {
      const item1 = await createComponent({
        name: 'Component A',
        totalQuantity: 5,
        availableQuantity: 0,
      });
      const item2 = await createComponent({
        name: 'Component B',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item1.id, item2.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Partial Issue Test',
        status: 'APPROVED',
        items: [
          { componentId: item1.id, quantity: 5 },
          { componentId: item2.id, quantity: 3 },
        ],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [
            { componentId: item1.id, quantity: 2 },
            { componentId: item2.id, quantity: 3 },
          ],
        },
      });

      assert.equal(response.statusCode, 200);
      assert.equal(response.json().request.status, 'PARTIALLY_ISSUED');
      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'PARTIALLY_ISSUED');

      const item1Row = updatedReq.items.find(
        (i: { componentId: string; fulfilledQuantity: number }) => i.componentId === item1.id,
      );
      const item2Row = updatedReq.items.find(
        (i: { componentId: string; fulfilledQuantity: number }) => i.componentId === item2.id,
      );
      assert.equal(item1Row?.fulfilledQuantity, 2);
      assert.equal(item2Row?.fulfilledQuantity, 3);

      // The 3 units of A that were reserved but not issued go straight back.
      assert.equal((await findComponentById(item1.id))?.availableQuantity, 3);
      assert.equal((await findComponentById(item2.id))?.availableQuantity, 7);
    });

    test('partial issue with issueItems matching requested qty sets ISSUED', async () => {
      const item = await createComponent({
        name: 'Full Issue',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Full Issue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 3 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [{ componentId: item.id, quantity: 3 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'ISSUED');
    });

    test('PARTIALLY_ISSUED cannot be issued again', async () => {
      const item = await createComponent({
        name: 'Reissue Component',
        totalQuantity: 10,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Reissue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 5 }],
      });

      await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [{ componentId: item.id, quantity: 2 }],
        },
      });

      const updated = await findRequestById(req.id);
      assert.equal(updated?.status, 'PARTIALLY_ISSUED');
      assert.equal(updated?.items[0].fulfilledQuantity, 2);
      assert.equal((await findComponentById(item.id))?.availableQuantity, 8);

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [{ componentId: item.id, quantity: 3 }],
        },
      });

      assert.equal(response.statusCode, 400);
      const after = await findRequestById(req.id);
      assert.equal(after?.status, 'PARTIALLY_ISSUED');
      assert.equal(after?.items[0].fulfilledQuantity, 2);
      assert.equal((await findComponentById(item.id))?.availableQuantity, 8);
    });

    test('partial return sets PARTIALLY_RETURNED when some items remain', async () => {
      const item1 = await createComponent({
        name: 'Return Comp A',
        totalQuantity: 10,
        availableQuantity: 8,
      });
      const item2 = await createComponent({
        name: 'Return Comp B',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item1.id, item2.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Partial Return Test',
        status: 'ISSUED',
        items: [
          { componentId: item1.id, quantity: 3, fulfilledQuantity: 3 },
          { componentId: item2.id, quantity: 2, fulfilledQuantity: 2 },
        ],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'RETURNED',
          returnItems: [{ componentId: item1.id, quantity: 2 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'PARTIALLY_RETURNED');

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'PARTIALLY_RETURNED');

      const item1Row = updatedReq.items.find(
        (i: { componentId: string; fulfilledQuantity: number; returnedQuantity: number }) =>
          i.componentId === item1.id,
      );
      const item2Row = updatedReq.items.find(
        (i: { componentId: string; fulfilledQuantity: number; returnedQuantity: number }) =>
          i.componentId === item2.id,
      );
      assert.equal(item1Row?.fulfilledQuantity, 3);
      assert.equal(item1Row?.returnedQuantity, 2);
      assert.equal(item2Row?.fulfilledQuantity, 2);
      assert.equal(item2Row?.returnedQuantity, 0);

      const comp1 = await findComponentById(item1.id);
      const comp2 = await findComponentById(item2.id);
      assert.equal(comp1?.availableQuantity, 10);
      assert.equal(comp2?.availableQuantity, 7);
    });

    test('partial return of all fulfilled quantity sets RETURNED', async () => {
      const item = await createComponent({
        name: 'Full Return',
        totalQuantity: 10,
        availableQuantity: 7,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Full Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'RETURNED',
          returnItems: [{ componentId: item.id, quantity: 3 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'RETURNED');

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'RETURNED');
      assert.equal(updatedReq.items[0].fulfilledQuantity, 3);
      assert.equal(updatedReq.items[0].returnedQuantity, 3);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 10);
    });

    test('issueItems above the requested quantity is clamped to the request', async () => {
      const item = await createComponent({
        name: 'Low Stock',
        totalQuantity: 5,
        availableQuantity: 2,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Exceed Request Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 3 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'ISSUED',
          issueItems: [{ componentId: item.id, quantity: 9 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const updated = await findRequestById(req.id);
      assert.equal(updated?.status, 'ISSUED');
      assert.equal(updated?.items[0].fulfilledQuantity, 3);
      assert.equal((await findComponentById(item.id))?.availableQuantity, 2);
    });

    test('returns 400 when returnItems exceeds fulfilled quantity', async () => {
      const item = await createComponent({
        name: 'Return Exceed',
        totalQuantity: 10,
        availableQuantity: 8,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Exceed Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 2, fulfilledQuantity: 2 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'RETURNED',
          returnItems: [{ componentId: item.id, quantity: 5 }],
        },
      });

      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error);
    });

    test('PARTIALLY_ISSUED can transition to RETURNED', async () => {
      const item = await createComponent({
        name: 'Partial Issued Return',
        totalQuantity: 10,
        availableQuantity: 8,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Partial Issued Return',
        status: 'PARTIALLY_ISSUED',
        items: [{ componentId: item.id, quantity: 5, fulfilledQuantity: 3 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'RETURNED',
          returnItems: [{ componentId: item.id, quantity: 3 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'RETURNED');
      const updatedReq = await findRequestById(req.id);
      assert.equal(updatedReq?.items[0].fulfilledQuantity, 3);
      assert.equal(updatedReq?.items[0].returnedQuantity, 3);
    });

    test('PARTIALLY_RETURNED can transition to RETURNED', async () => {
      const item = await createComponent({
        name: 'Partial Returned Return',
        totalQuantity: 10,
        availableQuantity: 8,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Partial Returned Return',
        status: 'PARTIALLY_RETURNED',
        items: [{ componentId: item.id, quantity: 5, fulfilledQuantity: 2, returnedQuantity: 1 }],
      });

      const response = await app.inject({
        method: 'PUT',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          status: 'RETURNED',
          returnItems: [{ componentId: item.id, quantity: 1 }],
        },
      });

      assert.equal(response.statusCode, 200);
      const body = response.json();
      assert.equal(body.request.status, 'RETURNED');
      const updatedReq = await findRequestById(req.id);
      assert.equal(updatedReq?.items[0].fulfilledQuantity, 2);
      assert.equal(updatedReq?.items[0].returnedQuantity, 2);
    });
  });

  describe('Concurrent Issue and Return', () => {
    test('two parallel PUT /requests/:id full ISSUED issues once and keeps the reservation', async () => {
      const item = await createComponent({
        name: 'Concurrent Full Issue Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Concurrent Full Issue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 10 }],
      });

      const responses = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { status: 'ISSUED' },
        }),
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { status: 'ISSUED' },
        }),
      ]);

      assert.deepEqual(responses.map((res) => res.statusCode).sort(), [200, 400]);

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'ISSUED');
      assert.equal(updatedReq.items[0].fulfilledQuantity, 10);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 10);
    });

    test('two parallel PUT /requests/:id partial ISSUED lets one win and releases the remainder once', async () => {
      const item = await createComponent({
        name: 'Concurrent Partial Issue Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Concurrent Partial Issue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 10 }],
      });

      const responses = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: {
            status: 'ISSUED',
            issueItems: [{ componentId: item.id, quantity: 5 }],
          },
        }),
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: {
            status: 'ISSUED',
            issueItems: [{ componentId: item.id, quantity: 5 }],
          },
        }),
      ]);

      assert.deepEqual(responses.map((res) => res.statusCode).sort(), [200, 400]);

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'PARTIALLY_ISSUED');
      assert.equal(updatedReq.items[0].fulfilledQuantity, 5);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 15);
    });

    test('two parallel issueRequestTransaction direct calls issue exactly once', async () => {
      const item = await createComponent({
        name: 'Direct Concurrent Issue Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Direct Concurrent Issue Test',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 10 }],
      });

      const results = await Promise.allSettled([
        RequestService.issueRequestTransaction(req),
        RequestService.issueRequestTransaction(req),
      ]);

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(results.filter((r) => r.status === 'rejected').length, 1);

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'ISSUED');
      assert.equal(updatedReq.items[0].fulfilledQuantity, 10);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 10);
    });

    test('two parallel PUT /requests/:id full RETURNED increments stock exactly once', async () => {
      const item = await createComponent({
        name: 'Concurrent Full Return Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Concurrent Full Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 10, fulfilledQuantity: 10 }],
      });

      const responses = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { status: 'RETURNED' },
        }),
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: { status: 'RETURNED' },
        }),
      ]);

      for (const res of responses) {
        assert.ok(res.statusCode === 200 || res.statusCode === 400);
      }
      assert.ok(responses.some((res) => res.statusCode === 200));

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'RETURNED');
      assert.equal(updatedReq.items[0].returnedQuantity, 10);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 20);
    });

    test('two parallel PUT /requests/:id partial RETURNED accumulates returnedQuantity and increments stock properly', async () => {
      const item = await createComponent({
        name: 'Concurrent Partial Return Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Concurrent Partial Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 10, fulfilledQuantity: 10 }],
      });

      const [res1, res2] = await Promise.all([
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: {
            status: 'RETURNED',
            returnItems: [{ componentId: item.id, quantity: 5 }],
          },
        }),
        app.inject({
          method: 'PUT',
          url: `/requests/${req.id}`,
          headers: { authorization: `Bearer ${adminToken}` },
          payload: {
            status: 'RETURNED',
            returnItems: [{ componentId: item.id, quantity: 5 }],
          },
        }),
      ]);

      assert.equal(res1.statusCode, 200);
      assert.equal(res2.statusCode, 200);

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'RETURNED');
      assert.equal(updatedReq.items[0].returnedQuantity, 10);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 20);
    });

    test('two parallel returnRequestTransaction direct calls with Promise.all increments stock exactly once', async () => {
      const item = await createComponent({
        name: 'Direct Concurrent Return Comp',
        totalQuantity: 20,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Direct Concurrent Return Test',
        status: 'ISSUED',
        items: [{ componentId: item.id, quantity: 10, fulfilledQuantity: 10 }],
      });

      await Promise.all([
        RequestService.returnRequestTransaction(req),
        RequestService.returnRequestTransaction(req),
      ]);

      const updatedReq = await findRequestById(req.id);
      assert.ok(updatedReq);
      assert.equal(updatedReq.status, 'RETURNED');
      assert.equal(updatedReq.items[0].returnedQuantity, 10);

      const comp = await findComponentById(item.id);
      assert.equal(comp?.availableQuantity, 20);
    });
  });

  describe('DELETE /requests/:id - Retract/Delete request', () => {
    test('admin can delete any pending request', async () => {
      const item = await createComponent({
        name: 'Sensor',
        totalQuantity: 10,
        availableQuantity: 10,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'Admin Delete Test',
        status: 'PENDING',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'DELETE',
        url: `/requests/${req.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(response.statusCode, 204);
      const exists = await findRequestById(req.id);
      assert.equal(exists, null);
    });
  });

  describe('OTP Generation & Lookup', () => {
    test('generateRequestOtp creates a 4-digit numeric OTP and returns expiration', () => {
      const requestId = crypto.randomUUID();
      const res = RequestService.generateRequestOtp(requestId);

      assert.ok(res.otp);
      assert.equal(/^\d{4}$/.test(res.otp), true);
      assert.ok(res.expiresAt);

      const secondRes = RequestService.generateRequestOtp(requestId);
      assert.equal(secondRes.otp, res.otp);
    });

    test('POST /requests/:id/otp generates OTP for valid request', async () => {
      const item = await createComponent({
        name: 'OTP Component',
        totalQuantity: 5,
        availableQuantity: 5,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'OTP Test Request',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/otp`,
        headers: { authorization: `Bearer ${studentToken}` },
      });

      assert.equal(response.statusCode, 200);
      const json = response.json();
      assert.ok(json.otp);
      assert.equal(/^\d{4}$/.test(json.otp), true);

      const lookupResponse = await app.inject({
        method: 'GET',
        url: `/requests/${json.otp}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(lookupResponse.statusCode, 200);
      const lookupJson = lookupResponse.json();
      assert.equal(lookupJson.request.id, req.id);
      assert.equal(lookupJson.request.projectTitle, 'OTP Test Request');

      const replayResponse = await app.inject({
        method: 'GET',
        url: `/requests/${json.otp}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      assert.equal(replayResponse.statusCode, 404);
    });

    test('POST /requests/:id/otp is forbidden for a request the caller cannot see', async () => {
      const item = await createComponent({
        name: 'OTP Authz Component',
        totalQuantity: 1,
        availableQuantity: 1,
      });
      createdComponentIds.push(item.id);

      const req = await createRequest({
        userId: studentId,
        targetFacultyId: facultyId,
        projectTitle: 'OTP Authz Request',
        status: 'APPROVED',
        items: [{ componentId: item.id, quantity: 1 }],
      });

      const outsider = await createUser({
        email: `outsider_${crypto.randomUUID()}@example.com`,
        passwordHash: await Bun.password.hash('password123', { algorithm: 'bcrypt', cost: 12 }),
        name: 'Outsider',
        role: UserRole.STUDENT,
      });
      createdOtherUserIds.push(outsider.id);
      const outsiderToken = app.jwt.sign(
        { sub: outsider.id, role: outsider.role },
        { expiresIn: '1h' },
      );

      const response = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/otp`,
        headers: { authorization: `Bearer ${outsiderToken}` },
      });
      assert.equal(response.statusCode, 403);

      const ownerResponse = await app.inject({
        method: 'POST',
        url: `/requests/${req.id}/otp`,
        headers: { authorization: `Bearer ${studentToken}` },
      });
      assert.equal(ownerResponse.statusCode, 200);
    });

    test('repeated wrong OTP guesses lock the user out', async () => {
      const guesser = await createUser({
        email: `guesser_${crypto.randomUUID()}@example.com`,
        passwordHash: await Bun.password.hash('password123', { algorithm: 'bcrypt', cost: 12 }),
        name: 'Guesser',
        role: UserRole.STUDENT,
      });
      createdOtherUserIds.push(guesser.id);
      const guesserToken = app.jwt.sign(
        { sub: guesser.id, role: guesser.role },
        { expiresIn: '1h' },
      );

      const codes = ['9001', '9002', '9003', '9004', '9005'];
      for (const code of codes) {
        const res = await app.inject({
          method: 'GET',
          url: `/requests/${code}`,
          headers: { authorization: `Bearer ${guesserToken}` },
        });
        assert.equal(res.statusCode, 404);
      }

      const blocked = await app.inject({
        method: 'GET',
        url: `/requests/9006`,
        headers: { authorization: `Bearer ${guesserToken}` },
      });
      assert.equal(blocked.statusCode, 429);
    });

    test('consumeOtp and invalidateOtpForRequest clear the mapping', () => {
      const reqId = crypto.randomUUID();
      const res = RequestService.generateRequestOtp(reqId);

      assert.equal(RequestService.consumeOtp(res.otp), reqId);
      assert.equal(RequestService.consumeOtp(res.otp), null);

      const reqId2 = crypto.randomUUID();
      const res2 = RequestService.generateRequestOtp(reqId2);
      RequestService.invalidateOtpForRequest(reqId2);
      assert.equal(RequestService.consumeOtp(res2.otp), null);
    });
  });
});

describe('Write-off and reclaim', () => {
  const setOverdue = (requestId: string) =>
    db
      .update(request)
      .set({ returnDueAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(request.id, requestId));

  test('partial return after expiry reclaims only the quantity that came back', async () => {
    const item = await createComponent({
      name: 'Reclaim Partial Sensor',
      totalQuantity: 10,
      availableQuantity: 5,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Reclaim Partial',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 5, fulfilledQuantity: 5 }],
    });
    await setOverdue(req.id);
    await expireOverdueRequests();

    let comp = await findComponentById(item.id);
    assert.equal(comp?.totalQuantity, 5);
    assert.equal(comp?.availableQuantity, 5);

    // 3 of the 5 written-off units come back.
    await RequestService.returnRequestTransaction({ id: req.id }, [
      { componentId: item.id, quantity: 3 },
    ]);

    comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 8);
    assert.equal(comp?.totalQuantity, 8);
    let itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.returnedQuantity, 3);
    assert.equal(itemRow?.writtenOffQuantity, 2);

    // The remaining 2 arrive later: full round trip back to the original state.
    await RequestService.returnRequestTransaction({ id: req.id }, [
      { componentId: item.id, quantity: 2 },
    ]);

    comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 10);
    assert.equal(comp?.totalQuantity, 10);
    itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.returnedQuantity, 5);
    assert.equal(itemRow?.writtenOffQuantity, 0);
  });

  test('returning stock that was never written off does not inflate the total', async () => {
    const item = await createComponent({
      name: 'No Reclaim Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'No Reclaim',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });

    await RequestService.returnRequestTransaction({ id: req.id }, [
      { componentId: item.id, quantity: 4 },
    ]);

    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 10);
    assert.equal(comp?.totalQuantity, 10);
    assert.equal((await findRequestById(req.id))?.items[0].writtenOffQuantity, 0);
  });

  test('returning more than the outstanding quantity is rejected after expiry', async () => {
    const item = await createComponent({
      name: 'Over Reclaim Sensor',
      totalQuantity: 10,
      availableQuantity: 7,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Over Reclaim',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
    });
    await setOverdue(req.id);
    await expireOverdueRequests();

    await assert.rejects(
      () =>
        RequestService.returnRequestTransaction({ id: req.id }, [
          { componentId: item.id, quantity: 4 },
        ]),
      /excess/i,
    );

    const comp = await findComponentById(item.id);
    assert.equal(comp?.totalQuantity, 7);
    assert.equal(comp?.availableQuantity, 7);
  });
});

describe('Expired partial return via API', () => {
  test('returnItems are honoured and the request stays EXPIRED', async () => {
    const item = await createComponent({
      name: 'Expired Partial API Sensor',
      totalQuantity: 10,
      availableQuantity: 4,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Expired Partial API',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 6, fulfilledQuantity: 6 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(request.id, req.id));
    await expireOverdueRequests();

    const response = await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        status: 'RETURNED',
        returnItems: [{ componentId: item.id, quantity: 4 }],
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().request.status, 'EXPIRED');

    const itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.returnedQuantity, 4);
    // 6 written off, 4 of them came back, 2 stay lost.
    assert.equal(itemRow?.writtenOffQuantity, 2);

    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 8);
    assert.equal(comp?.totalQuantity, 8);
  });
});

describe('Return outcomes', () => {
  const putReturn = (requestId: string, returnItems: unknown[]) =>
    app.inject({
      method: 'PUT',
      url: `/requests/${requestId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED', returnItems },
    });

  test('mixed outcomes settle the request and reduce total stock for consumed and lost', async () => {
    const item = await createComponent({
      name: 'Outcome Mixed Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Mixed',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });

    const response = await putReturn(req.id, [
      { componentId: item.id, quantity: 1, outcome: 'RETURNED' },
      { componentId: item.id, quantity: 2, outcome: 'CONSUMED' },
      { componentId: item.id, quantity: 1, outcome: 'LOST' },
    ]);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().request.status, 'RETURNED');
    const itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.returnedQuantity, 1);
    assert.equal(itemRow?.consumedQuantity, 2);
    assert.equal(itemRow?.lostQuantity, 1);
    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 7);
    assert.equal(comp?.totalQuantity, 7);
  });

  test('omitting outcome still means RETURNED', async () => {
    const item = await createComponent({
      name: 'Outcome Default Sensor',
      totalQuantity: 10,
      availableQuantity: 7,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Default',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
    });

    const response = await putReturn(req.id, [{ componentId: item.id, quantity: 3 }]);

    assert.equal(response.statusCode, 200);
    const itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.returnedQuantity, 3);
    assert.equal(itemRow?.consumedQuantity, 0);
    assert.equal(itemRow?.lostQuantity, 0);
    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 10);
    assert.equal(comp?.totalQuantity, 10);
  });

  test('settling only part of the issued quantity leaves the request PARTIALLY_RETURNED', async () => {
    const item = await createComponent({
      name: 'Outcome Partial Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Partial',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });

    const response = await putReturn(req.id, [
      { componentId: item.id, quantity: 1, outcome: 'CONSUMED' },
    ]);

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().request.status, 'PARTIALLY_RETURNED');
    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 6);
    assert.equal(comp?.totalQuantity, 9);
  });

  test('settling more than was issued across outcomes is rejected', async () => {
    const item = await createComponent({
      name: 'Outcome Excess Sensor',
      totalQuantity: 10,
      availableQuantity: 7,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Excess',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
    });

    const response = await putReturn(req.id, [
      { componentId: item.id, quantity: 2, outcome: 'RETURNED' },
      { componentId: item.id, quantity: 2, outcome: 'LOST' },
    ]);

    assert.equal(response.statusCode, 400);
    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 7);
    assert.equal(comp?.totalQuantity, 10);
  });

  test('an explicit empty returnItems array is rejected and changes nothing', async () => {
    const item = await createComponent({
      name: 'Outcome Empty Sensor',
      totalQuantity: 10,
      availableQuantity: 7,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Empty',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
    });

    const response = await putReturn(req.id, []);

    assert.equal(response.statusCode, 400);
    assert.equal((await findRequestById(req.id))?.status, 'ISSUED');
    const comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 7);
    assert.equal(comp?.totalQuantity, 10);
  });

  test('an unknown outcome is rejected by validation', async () => {
    const item = await createComponent({
      name: 'Outcome Invalid Sensor',
      totalQuantity: 10,
      availableQuantity: 7,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Invalid',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 3, fulfilledQuantity: 3 }],
    });

    const response = await putReturn(req.id, [
      { componentId: item.id, quantity: 1, outcome: 'STOLEN' },
    ]);

    assert.equal(response.statusCode, 400);
  });

  test('marking written-off stock as lost after expiry does not reduce total twice', async () => {
    const item = await createComponent({
      name: 'Outcome Expired Sensor',
      totalQuantity: 10,
      availableQuantity: 5,
    });
    createdComponentIds.push(item.id);
    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Outcome Expired',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 5, fulfilledQuantity: 5 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: new Date(Date.now() - 60_000).toISOString() })
      .where(eq(request.id, req.id));
    await expireOverdueRequests();

    let comp = await findComponentById(item.id);
    assert.equal(comp?.totalQuantity, 5);

    const lost = await putReturn(req.id, [{ componentId: item.id, quantity: 2, outcome: 'LOST' }]);
    assert.equal(lost.statusCode, 200);
    comp = await findComponentById(item.id);
    assert.equal(comp?.totalQuantity, 5);
    let itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.lostQuantity, 2);
    assert.equal(itemRow?.writtenOffQuantity, 3);

    const back = await putReturn(req.id, [{ componentId: item.id, quantity: 3 }]);
    assert.equal(back.statusCode, 200);
    comp = await findComponentById(item.id);
    assert.equal(comp?.availableQuantity, 8);
    assert.equal(comp?.totalQuantity, 8);
    itemRow = (await findRequestById(req.id))?.items[0];
    assert.equal(itemRow?.writtenOffQuantity, 0);
  });
});

describe('Fine finalization on return', () => {
  // Noon-anchored so the IST calendar-day math in computeLateFee/istDaysBetween
  // can't drift with wall-clock time; a negative offset lands in the future.
  function daysAgoIso(days: number): string {
    return new Date(
      istDayStart(new Date()).getTime() - days * IST_DAY_MS + 12 * 60 * 60 * 1000,
    ).toISOString();
  }

  test('on-time full return accrues no fee and does not stamp fineFinalizedAt', async () => {
    const item = await createComponent({
      name: 'On Time Return Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'On Time Return',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(-1) }) // due tomorrow
      .where(eq(request.id, req.id));

    const response = await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED' },
    });

    assert.equal(response.statusCode, 200);
    const updatedReq = await findRequestById(req.id);
    assert.ok(updatedReq?.returnedAt);
    assert.equal(updatedReq?.lateFeeAccrued, 0);
    assert.equal(updatedReq?.fineFinalizedAt, null);
  });

  test('late full return freezes the correct fee and stamps fineFinalizedAt', async () => {
    const item = await createComponent({
      name: 'Late Return Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Late Return',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(5) })
      .where(eq(request.id, req.id));

    const response = await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED' },
    });

    assert.equal(response.statusCode, 200);
    const updatedReq = await findRequestById(req.id);
    assert.ok(updatedReq?.returnedAt);
    assert.equal(updatedReq?.lateFeeAccrued, 5);
    assert.ok(updatedReq?.fineFinalizedAt);
  });

  test('recompute on return overwrites a stale swept lateFeeAccrued value', async () => {
    const item = await createComponent({
      name: 'Stale Fee Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Stale Fee Return',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(3), lateFeeAccrued: 999 })
      .where(eq(request.id, req.id));

    const response = await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED' },
    });

    assert.equal(response.statusCode, 200);
    const updatedReq = await findRequestById(req.id);
    assert.equal(updatedReq?.lateFeeAccrued, 3);
  });

  test('partial return does not finalize the fine', async () => {
    const item = await createComponent({
      name: 'Partial Fine Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Partial Return Fine',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 2, fulfilledQuantity: 2 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(4), lateFeeAccrued: 4 })
      .where(eq(request.id, req.id));

    const response = await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        status: 'RETURNED',
        returnItems: [{ componentId: item.id, quantity: 1 }],
      },
    });

    assert.equal(response.statusCode, 200);
    const updatedReq = await findRequestById(req.id);
    assert.equal(updatedReq?.returnedAt, null);
    assert.equal(updatedReq?.fineFinalizedAt, null);
    assert.equal(updatedReq?.lateFeeAccrued, 4);
  });

  test('a finalized fine survives the hourly sweep', async () => {
    const item = await createComponent({
      name: 'Sweep Survives Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Sweep Survives',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(6) })
      .where(eq(request.id, req.id));

    await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED' },
    });

    const beforeSweep = await findRequestById(req.id);
    assert.equal(beforeSweep?.lateFeeAccrued, 6);
    assert.ok(beforeSweep?.fineFinalizedAt);

    await syncAccruedFees();

    const afterSweep = await findRequestById(req.id);
    assert.equal(afterSweep?.lateFeeAccrued, beforeSweep?.lateFeeAccrued);
    assert.equal(afterSweep?.fineFinalizedAt, beforeSweep?.fineFinalizedAt);
  });

  test('fineSettledAt stays null through finalize and sweep', async () => {
    const item = await createComponent({
      name: 'Settled Null Sensor',
      totalQuantity: 10,
      availableQuantity: 6,
    });
    createdComponentIds.push(item.id);

    const req = await createRequest({
      userId: studentId,
      targetFacultyId: facultyId,
      projectTitle: 'Settled Null',
      status: 'ISSUED',
      items: [{ componentId: item.id, quantity: 4, fulfilledQuantity: 4 }],
    });
    await db
      .update(request)
      .set({ returnDueAt: daysAgoIso(2) })
      .where(eq(request.id, req.id));

    await app.inject({
      method: 'PUT',
      url: `/requests/${req.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'RETURNED' },
    });

    await syncAccruedFees();

    const updatedReq = await findRequestById(req.id);
    assert.equal(updatedReq?.fineSettledAt, null);
  });
});

describe('Stock reservation', () => {
  type Items = { componentId: string; quantity: number }[];

  let laToken: string;
  const reservedComponentIds: string[] = [];

  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  async function makeComponent(name: string, totalQuantity: number, availableQuantity?: number) {
    const item = await createComponent({
      name: `${name} ${crypto.randomUUID()}`,
      totalQuantity,
      availableQuantity: availableQuantity ?? totalQuantity,
    });
    reservedComponentIds.push(item.id);
    return item;
  }

  function submit(items: Items, token = studentToken) {
    return app.inject({
      method: 'POST',
      url: '/requests',
      headers: bearer(token),
      payload: {
        items,
        targetFacultyId: facultyId,
        projectTitle: `Reserve ${crypto.randomUUID()}`,
      },
    });
  }

  function update(id: string, token: string, payload: Record<string, unknown>) {
    return app.inject({ method: 'PUT', url: `/requests/${id}`, headers: bearer(token), payload });
  }

  async function submitApproved(items: Items) {
    const created = await submit(items);
    assert.equal(created.statusCode, 201);
    const id = created.json().request.id as string;
    const approved = await update(id, facultyToken, { status: 'APPROVED' });
    assert.equal(approved.statusCode, 200);
    return id;
  }

  async function availableOf(componentId: string) {
    return (await findComponentById(componentId))?.availableQuantity;
  }

  beforeAll(async () => {
    const la = await createUser({
      email: `la_${crypto.randomUUID()}@example.com`,
      passwordHash: await Bun.password.hash('password123', { algorithm: 'bcrypt', cost: 12 }),
      name: 'LA User',
      role: UserRole.LA,
    });
    createdOtherUserIds.push(la.id);
    laToken = app.jwt.sign({ sub: la.id, role: la.role }, { expiresIn: '1h' });
  });

  beforeEach(async () => {
    await deleteAllRequests();
    reservedComponentIds.length = 0;
  });

  afterEach(async () => {
    await deleteAllRequests();
    await deleteComponents(reservedComponentIds);
  });

  test('POST /requests reserves the requested stock', async () => {
    const item = await makeComponent('Reserve One', 10);

    const response = await submit([{ componentId: item.id, quantity: 3 }]);

    assert.equal(response.statusCode, 201);
    const updated = await findComponentById(item.id);
    assert.equal(updated?.availableQuantity, 7);
    assert.equal(updated?.totalQuantity, 10);
  });

  test('POST /requests rolls back every item when one is short', async () => {
    const plenty = await makeComponent('Plenty', 5);
    const scarce = await makeComponent('Scarce', 2);

    const response = await submit([
      { componentId: plenty.id, quantity: 3 },
      { componentId: scarce.id, quantity: 3 },
    ]);

    assert.equal(response.statusCode, 400);
    assert.ok(response.json().error.includes('insufficient quantity'));
    assert.equal(await availableOf(plenty.id), 5);
    assert.equal(await availableOf(scarce.id), 2);
    assert.equal((await db.select().from(request)).length, 0);
  });

  test('POST /requests with a duplicate componentId reserves nothing', async () => {
    const item = await makeComponent('Duplicate Reserve', 10);

    const response = await submit([
      { componentId: item.id, quantity: 1 },
      { componentId: item.id, quantity: 2 },
    ]);

    assert.equal(response.statusCode, 400);
    assert.equal(await availableOf(item.id), 10);
  });

  test('DELETE /requests/:id releases the reserved stock', async () => {
    const item = await makeComponent('Retract Release', 10);
    const created = await submit([{ componentId: item.id, quantity: 4 }]);
    assert.equal(created.statusCode, 201);
    assert.equal(await availableOf(item.id), 6);

    const response = await app.inject({
      method: 'DELETE',
      url: `/requests/${created.json().request.id}`,
      headers: bearer(studentToken),
    });

    assert.equal(response.statusCode, 204);
    assert.equal(await availableOf(item.id), 10);
  });

  test('PENDING to REJECTED releases the stock', async () => {
    const item = await makeComponent('Reject Pending', 10);
    const created = await submit([{ componentId: item.id, quantity: 4 }]);
    const id = created.json().request.id as string;
    assert.equal(await availableOf(item.id), 6);

    const response = await update(id, facultyToken, { status: 'REJECTED' });

    assert.equal(response.statusCode, 200);
    assert.equal((await findRequestById(id))?.status, 'REJECTED');
    assert.equal(await availableOf(item.id), 10);
  });

  test('PENDING to APPROVED keeps the stock reserved', async () => {
    const item = await makeComponent('Approve Keeps', 10);

    const id = await submitApproved([{ componentId: item.id, quantity: 4 }]);

    assert.equal((await findRequestById(id))?.status, 'APPROVED');
    assert.equal(await availableOf(item.id), 6);
  });

  test('APPROVED to REJECTED by Admin and LA restores the stock', async () => {
    for (const token of [adminToken, laToken]) {
      const item = await makeComponent('Reject Approved', 10);
      const id = await submitApproved([{ componentId: item.id, quantity: 4 }]);
      assert.equal(await availableOf(item.id), 6);

      const response = await update(id, token, {
        status: 'REJECTED',
        rejectionReason: 'Out of stock after audit',
      });

      assert.equal(response.statusCode, 200);
      assert.equal((await findRequestById(id))?.status, 'REJECTED');
      assert.equal(await availableOf(item.id), 10);
    }
  });

  test('APPROVED to REJECTED is forbidden for Student and Faculty', async () => {
    const item = await makeComponent('Reject Forbidden', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 4 }]);

    for (const token of [studentToken, facultyToken]) {
      const response = await update(id, token, {
        status: 'REJECTED',
        rejectionReason: 'Not allowed',
      });
      assert.equal(response.statusCode, 403);
    }

    assert.equal((await findRequestById(id))?.status, 'APPROVED');
    assert.equal(await availableOf(item.id), 6);
  });

  test('APPROVED to REJECTED requires a rejectionReason', async () => {
    const item = await makeComponent('Reject Reason', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 4 }]);

    for (const payload of [
      { status: 'REJECTED' },
      { status: 'REJECTED', rejectionReason: '   ' },
    ]) {
      const response = await update(id, adminToken, payload);
      assert.equal(response.statusCode, 400);
    }

    assert.equal((await findRequestById(id))?.status, 'APPROVED');
    assert.equal(await availableOf(item.id), 6);
  });

  test('partial issue releases the unissued remainder once and cannot be repeated', async () => {
    const item = await makeComponent('One Shot', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 5 }]);
    assert.equal(await availableOf(item.id), 5);

    const first = await update(id, adminToken, {
      status: 'ISSUED',
      issueItems: [{ componentId: item.id, quantity: 2 }],
    });
    assert.equal(first.statusCode, 200);
    assert.equal((await findRequestById(id))?.status, 'PARTIALLY_ISSUED');
    assert.equal(await availableOf(item.id), 8);

    const second = await update(id, adminToken, {
      status: 'ISSUED',
      issueItems: [{ componentId: item.id, quantity: 3 }],
    });
    assert.equal(second.statusCode, 400);
    assert.equal((await findRequestById(id))?.items[0].fulfilledQuantity, 2);
    assert.equal(await availableOf(item.id), 8);
  });

  test('issuing nothing returns 400 and keeps the reservation', async () => {
    const item = await makeComponent('Zero Issue', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 3 }]);

    const response = await update(id, adminToken, {
      status: 'ISSUED',
      issueItems: [{ componentId: crypto.randomUUID(), quantity: 1 }],
    });

    assert.equal(response.statusCode, 400);
    assert.ok(response.json().error.includes('at least one item'));
    assert.equal((await findRequestById(id))?.status, 'APPROVED');
    assert.equal(await availableOf(item.id), 7);
  });

  test('expiry after a partial issue writes off only what was issued', async () => {
    const item = await makeComponent('Expiry After Partial', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 5 }]);

    const issued = await update(id, adminToken, {
      status: 'ISSUED',
      issueItems: [{ componentId: item.id, quantity: 2 }],
    });
    assert.equal(issued.statusCode, 200);
    assert.equal(await availableOf(item.id), 8);

    await db
      .update(request)
      .set({ returnDueAt: new Date(Date.now() - 60 * 1000).toISOString() })
      .where(eq(request.id, id));
    const swept = await expireOverdueRequests();
    assert.ok(swept.some((r) => r.id === id));

    assert.equal((await findRequestById(id))?.items[0].writtenOffQuantity, 2);
    const after = await findComponentById(item.id);
    assert.equal(after?.totalQuantity, 8);
    assert.equal(after?.availableQuantity, 8);
  });

  test('three POST /requests racing for limited stock never oversubscribe it', async () => {
    const item = await makeComponent('Race Create', 5);

    const responses = await Promise.all([
      submit([{ componentId: item.id, quantity: 2 }]),
      submit([{ componentId: item.id, quantity: 2 }]),
      submit([{ componentId: item.id, quantity: 2 }]),
    ]);

    const codes = responses.map((res) => res.statusCode).sort();
    assert.deepEqual(codes, [201, 201, 400]);
    assert.equal(await availableOf(item.id), 1);
    assert.equal((await db.select().from(request)).length, 2);
  });

  test('approve racing with retract leaves one consistent outcome', async () => {
    const item = await makeComponent('Race Approve Retract', 10);
    const created = await submit([{ componentId: item.id, quantity: 3 }]);
    const id = created.json().request.id as string;

    const [approveRes, deleteRes] = await Promise.all([
      update(id, facultyToken, { status: 'APPROVED' }),
      app.inject({ method: 'DELETE', url: `/requests/${id}`, headers: bearer(studentToken) }),
    ]);

    const row = await findRequestById(id);
    if (row) {
      assert.equal(approveRes.statusCode, 200);
      assert.equal(deleteRes.statusCode, 400);
      assert.equal(row.status, 'APPROVED');
      assert.equal(await availableOf(item.id), 7);
    } else {
      assert.equal(deleteRes.statusCode, 204);
      assert.ok([400, 404].includes(approveRes.statusCode));
      assert.equal(await availableOf(item.id), 10);
    }
  });

  test('issue racing with reject-approved leaves one consistent outcome', async () => {
    const item = await makeComponent('Race Issue Reject', 10);
    const id = await submitApproved([{ componentId: item.id, quantity: 3 }]);

    const [issueRes, rejectRes] = await Promise.all([
      update(id, adminToken, { status: 'ISSUED' }),
      update(id, adminToken, { status: 'REJECTED', rejectionReason: 'Race' }),
    ]);

    const row = await findRequestById(id);
    if (row?.status === 'ISSUED') {
      assert.equal(issueRes.statusCode, 200);
      assert.equal(rejectRes.statusCode, 400);
      assert.equal(await availableOf(item.id), 7);
    } else {
      assert.equal(row?.status, 'REJECTED');
      assert.equal(rejectRes.statusCode, 200);
      assert.equal(issueRes.statusCode, 400);
      assert.equal(await availableOf(item.id), 10);
    }
  });
});
