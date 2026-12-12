import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-minimum-32-chars';

type RecordRow = Record<string, any>;

function matchesContains(value: unknown, needle: string): boolean {
  if (typeof value !== 'string') return false;
  return value.toLowerCase().includes(needle.toLowerCase());
}

function matchesWhere(row: RecordRow, where?: RecordRow): boolean {
  if (!where) return true;

  for (const [key, condition] of Object.entries(where)) {
    if (condition === undefined) continue;

    if (key === 'OR' && Array.isArray(condition)) {
      const anyMatched = condition.some((subWhere) => matchesWhere(row, subWhere));
      if (!anyMatched) return false;
      continue;
    }

    if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
      if ('contains' in condition) {
        if (!matchesContains(row[key], String(condition.contains))) return false;
        continue;
      }
    }

    if (row[key] !== condition) {
      return false;
    }
  }

  return true;
}

function projectSelect(row: RecordRow, select?: RecordRow): RecordRow {
  if (!select) return { ...row };
  const result: RecordRow = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled === true) {
      result[key] = row[key];
    }
  }
  return result;
}

function sortByCreatedDesc<T extends { created_at: Date }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

function createInMemoryPrisma() {
  const brokers: RecordRow[] = [];
  const refreshTokens: RecordRow[] = [];
  const drivers: RecordRow[] = [];
  const driverDocuments: RecordRow[] = [];
  const clients: RecordRow[] = [];
  let dbHealthy = true;

  const client: any = {
    __setHealthy(healthy: boolean) {
      dbHealthy = healthy;
    },

    async $connect() {
      return undefined;
    },

    async $disconnect() {
      return undefined;
    },

    async $queryRaw() {
      if (!dbHealthy) {
        throw new Error('DB down');
      }
      return [{ '?column?': 1 }];
    },

    async $transaction(arg: any) {
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return arg(client);
    },

    broker: {
      async findUnique({ where, select }: { where: RecordRow; select?: RecordRow }) {
        const found = brokers.find((b) => matchesWhere(b, where));
        return found ? projectSelect(found, select) : null;
      },

      async findMany({
        where,
        select,
        skip = 0,
        take = 20,
      }: {
        where?: RecordRow;
        select?: RecordRow;
        skip?: number;
        take?: number;
      }) {
        const filtered = sortByCreatedDesc(brokers.filter((b) => matchesWhere(b, where)));
        return filtered.slice(skip, skip + take).map((b) => projectSelect(b, select));
      },

      async count({ where }: { where?: RecordRow } = {}) {
        return brokers.filter((b) => matchesWhere(b, where)).length;
      },

      async create({ data, select }: { data: RecordRow; select?: RecordRow }) {
        if (brokers.some((b) => b.phone === data.phone)) {
          throw new Error('Unique phone violation');
        }
        const row: RecordRow = {
          id: crypto.randomUUID(),
          company_name: null,
          role: 'BROKER',
          status: 'PENDING_APPROVAL',
          approved_at: null,
          stamp_image_url: null,
          created_at: new Date(),
          ...data,
        };
        brokers.push(row);
        return projectSelect(row, select);
      },

      async update({
        where,
        data,
        select,
      }: {
        where: RecordRow;
        data: RecordRow;
        select?: RecordRow;
      }) {
        const found = brokers.find((b) => matchesWhere(b, where));
        if (!found) {
          throw new Error('Record not found');
        }
        Object.assign(found, data);
        return projectSelect(found, select);
      },
    },

    refreshToken: {
      async findUnique({
        where,
        include,
      }: {
        where: RecordRow;
        include?: { broker?: { select?: RecordRow } };
      }) {
        const found = refreshTokens.find((rt) => matchesWhere(rt, where));
        if (!found) return null;
        const result: RecordRow = { ...found };
        if (include?.broker) {
          const broker = brokers.find((b) => b.id === found.broker_id);
          result.broker = broker ? projectSelect(broker, include.broker.select) : null;
        }
        return result;
      },

      async create({ data }: { data: RecordRow }) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          device_info: null,
          revoked_at: null,
          created_at: new Date(),
          ...data,
        };
        refreshTokens.push(row);
        return { ...row };
      },

      async updateMany({ where, data }: { where: RecordRow; data: RecordRow }) {
        let count = 0;
        for (const rt of refreshTokens) {
          if (matchesWhere(rt, where)) {
            Object.assign(rt, data);
            count += 1;
          }
        }
        return { count };
      },
    },

    driver: {
      async findMany({
        where,
        select,
        skip = 0,
        take = 20,
      }: {
        where?: RecordRow;
        select?: RecordRow;
        skip?: number;
        take?: number;
      }) {
        const filtered = sortByCreatedDesc(drivers.filter((d) => matchesWhere(d, where)));
        return filtered.slice(skip, skip + take).map((d) => {
          const projected = projectSelect(d, select);
          if (select?._count) {
            projected._count = {
              documents: driverDocuments.filter((doc) => doc.driver_id === d.id).length,
            };
          }
          return projected;
        });
      },

      async count({ where }: { where?: RecordRow } = {}) {
        return drivers.filter((d) => matchesWhere(d, where)).length;
      },

      async findFirst({ where, select }: { where: RecordRow; select?: RecordRow }) {
        const found = drivers.find((d) => matchesWhere(d, where));
        if (!found) return null;
        const projected = projectSelect(found, select);
        if (select?._count) {
          projected._count = {
            documents: driverDocuments.filter((doc) => doc.driver_id === found.id).length,
          };
        }
        return projected;
      },

      async create({ data, select }: { data: RecordRow; select?: RecordRow }) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          reliability_tier: 'MEDIUM',
          passport_no: null,
          license_no: null,
          notes: null,
          created_at: new Date(),
          ...data,
        };
        drivers.push(row);
        const projected = projectSelect(row, select);
        if (select?._count) {
          projected._count = { documents: 0 };
        }
        return projected;
      },

      async update({
        where,
        data,
        select,
      }: {
        where: RecordRow;
        data: RecordRow;
        select?: RecordRow;
      }) {
        const found = drivers.find((d) => matchesWhere(d, where));
        if (!found) throw new Error('Driver not found');
        Object.assign(found, data);
        const projected = projectSelect(found, select);
        if (select?._count) {
          projected._count = {
            documents: driverDocuments.filter((doc) => doc.driver_id === found.id).length,
          };
        }
        return projected;
      },

      async deleteMany({ where }: { where: RecordRow }) {
        let count = 0;
        for (let i = drivers.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(drivers[i], where)) {
            drivers.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },

    driverDocument: {
      async findMany({ where, select }: { where?: RecordRow; select?: RecordRow }) {
        return driverDocuments
          .filter((doc) => matchesWhere(doc, where))
          .map((doc) => projectSelect(doc, select));
      },
    },

    client: {
      async findMany({
        where,
        select,
        skip = 0,
        take = 20,
      }: {
        where?: RecordRow;
        select?: RecordRow;
        skip?: number;
        take?: number;
      }) {
        const filtered = sortByCreatedDesc(clients.filter((c) => matchesWhere(c, where)));
        return filtered.slice(skip, skip + take).map((c) => projectSelect(c, select));
      },

      async count({ where }: { where?: RecordRow } = {}) {
        return clients.filter((c) => matchesWhere(c, where)).length;
      },

      async findFirst({ where, select }: { where: RecordRow; select?: RecordRow }) {
        const found = clients.find((c) => matchesWhere(c, where));
        return found ? projectSelect(found, select) : null;
      },

      async create({ data, select }: { data: RecordRow; select?: RecordRow }) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          phone: null,
          notes: null,
          created_at: new Date(),
          ...data,
        };
        clients.push(row);
        return projectSelect(row, select);
      },

      async update({
        where,
        data,
        select,
      }: {
        where: RecordRow;
        data: RecordRow;
        select?: RecordRow;
      }) {
        const found = clients.find((c) => matchesWhere(c, where));
        if (!found) throw new Error('Client not found');
        Object.assign(found, data);
        return projectSelect(found, select);
      },

      async deleteMany({ where }: { where: RecordRow }) {
        let count = 0;
        for (let i = clients.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(clients[i], where)) {
            clients.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
  };

  return client;
}

describe('LogiDesk Sprint 1 API', () => {
  let app: FastifyInstance;
  let mockDb: ReturnType<typeof createInMemoryPrisma>;
  let adminToken = '';
  let adminId = '';
  let brokerAToken = '';
  let brokerARefresh = '';
  let brokerAId = '';
  let brokerBToken = '';
  let brokerADriverId = '';
  let brokerAClientId = '';

  before(async () => {
    const [{ buildApp }, { hashPassword }] = await Promise.all([
      import('../src/app'),
      import('../src/utils/crypto'),
    ]);

    mockDb = createInMemoryPrisma();
    const adminPasswordHash = await hashPassword('Admin2026!');

    const admin = await mockDb.broker.create({
      data: {
        full_name: 'Cəlil',
        company_name: 'LogiDesk Core',
        phone: '+994501112244',
        password_hash: adminPasswordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        approved_at: new Date(),
      },
    });
    adminId = admin.id;

    app = await buildApp({
      prisma: mockDb as unknown as PrismaClient,
      logger: false,
    });
  });

  after(async () => {
    await app.close();
  });

  it('GET /health and /health/live verify DB health', async () => {
    const liveRes = await app.inject({ method: 'GET', url: '/health/live' });
    assert.equal(liveRes.statusCode, 200);
    assert.equal(liveRes.json().success, true);

    const okRes = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.json().data.db, 'connected');

    mockDb.__setHealthy(false);
    const downRes = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(downRes.statusCode, 503);
    assert.equal(downRes.json().success, false);
    assert.equal(downRes.json().error.code, 'SERVICE_UNAVAILABLE');
    mockDb.__setHealthy(true);
  });

  it('POST /auth/register creates PENDING_APPROVAL broker without tokens and rejects duplicate phone', async () => {
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name: 'Rəşad Məmmədov',
        phone: '050 123 45 67',
        password: 'Makler2026!',
        company_name: 'Rəşad Trans MMC',
      },
    });

    assert.equal(regRes.statusCode, 201);
    const body = regRes.json();
    assert.equal(body.success, true);
    assert.equal(body.data.status, 'PENDING_APPROVAL');
    assert.equal(body.data.access_token, undefined);

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name: 'Duplicate',
        phone: '+994501234567',
        password: 'Makler2026!',
      },
    });

    assert.equal(dupRes.statusCode, 409);
    assert.equal(dupRes.json().error.code, 'PHONE_ALREADY_EXISTS');
  });

  it('POST /auth/login blocks PENDING_APPROVAL and issues HttpOnly Secure cookie under X-Forwarded-Proto: https', async () => {
    const pendingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        phone: '+994501234567',
        password: 'Makler2026!',
      },
    });
    assert.equal(pendingRes.statusCode, 403);
    assert.equal(pendingRes.json().error.code, 'ACCOUNT_PENDING_APPROVAL');

    const badPassRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        phone: '+994501112244',
        password: 'WrongPassword!',
      },
    });
    assert.equal(badPassRes.statusCode, 401);
    assert.equal(badPassRes.json().error.code, 'INVALID_CREDENTIALS');

    const adminLoginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '198.51.100.10',
      },
      payload: {
        phone: '+994501112244',
        password: 'Admin2026!',
        remember_me: true,
      },
    });

    assert.equal(adminLoginRes.statusCode, 200);
    const loginBody = adminLoginRes.json();
    assert.equal(loginBody.success, true);
    assert.equal(loginBody.data.expires_in, 1800);
    assert.equal(loginBody.data.broker.role, 'ADMIN');
    assert.equal(loginBody.data.broker.password_hash, undefined);
    adminToken = loginBody.data.access_token;

    const setCookieHeader = adminLoginRes.headers['set-cookie'];
    const cookieStr = Array.isArray(setCookieHeader)
      ? setCookieHeader.join('; ')
      : String(setCookieHeader || '');
    assert.match(cookieStr, /logidesk_refresh_token=/);
    assert.match(cookieStr, /HttpOnly/i);
    assert.match(cookieStr, /Secure/i);
    assert.match(cookieStr, /SameSite=Lax/i);
  });

  it('Admin endpoints enforce ADMIN role, list pending brokers, and approve accounts', async () => {
    const listPending = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/brokers?status=PENDING_APPROVAL',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    assert.equal(listPending.statusCode, 200);
    const listBody = listPending.json();
    assert.equal(listBody.data.length, 1);
    assert.equal(listBody.meta.total, 1);
    brokerAId = listBody.data[0].id;

    const selfSuspend = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/brokers/${adminId}/status`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'SUSPENDED' },
    });
    assert.equal(selfSuspend.statusCode, 400);

    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/brokers/${brokerAId}/status`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ACTIVE' },
    });
    assert.equal(approveRes.statusCode, 200);
    assert.equal(approveRes.json().data.status, 'ACTIVE');
    assert.ok(approveRes.json().data.approved_at);
  });

  it('Approved broker can login, access /me, forbid /admin, rotate refresh token, and detect reuse', async () => {
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        phone: '+994501234567',
        password: 'Makler2026!',
        remember_me: true,
      },
    });
    assert.equal(loginRes.statusCode, 200);
    brokerAToken = loginRes.json().data.access_token;
    brokerARefresh = loginRes.json().data.refresh_token;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.json().data.phone, '+994501234567');

    const forbiddenAdminRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/brokers',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(forbiddenAdminRes.statusCode, 403);
    assert.equal(forbiddenAdminRes.json().error.code, 'FORBIDDEN');

    // Rotate refresh token
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: brokerARefresh },
    });
    assert.equal(refreshRes.statusCode, 200);
    const rotatedRefresh = refreshRes.json().data.refresh_token;
    assert.notEqual(rotatedRefresh, brokerARefresh);
    brokerAToken = refreshRes.json().data.access_token;

    // Reusing old token triggers family revocation
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: brokerARefresh },
    });
    assert.equal(reuseRes.statusCode, 401);
    assert.equal(reuseRes.json().error.code, 'INVALID_REFRESH_TOKEN');

    // Rotated token is now also revoked because reuse invalidated all broker sessions
    const afterReuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: rotatedRefresh },
    });
    assert.equal(afterReuseRes.statusCode, 401);

    // Re-login & test logout
    const reloginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994501234567', password: 'Makler2026!' },
    });
    brokerAToken = reloginRes.json().data.access_token;
    const activeRefresh = reloginRes.json().data.refresh_token;

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      payload: { refresh_token: activeRefresh },
    });
    assert.equal(logoutRes.statusCode, 200);
    assert.equal(logoutRes.json().data.logged_out, true);

    const postLogoutRefresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: activeRefresh },
    });
    assert.equal(postLogoutRefresh.statusCode, 401);
  });

  it('Drivers & Clients CRUD support filtering, nullable client phone, and strict multi-tenant isolation', async () => {
    // Register & approve Broker B
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        full_name: 'Elvin Əliyev',
        phone: '+994552223344',
        password: 'BrokerB2026!',
      },
    });
    const listAll = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/brokers?status=PENDING_APPROVAL',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const brokerBId = listAll.json().data[0].id;
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/brokers/${brokerBId}/status`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'ACTIVE' },
    });
    const brokerBLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994552223344', password: 'BrokerB2026!' },
    });
    brokerBToken = brokerBLogin.json().data.access_token;

    // Broker A creates EXTERNAL & OWN drivers
    const createExtDriver = await app.inject({
      method: 'POST',
      url: '/api/v1/drivers',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        full_name: 'Xəyal Hüseynov',
        phone: '+994503334455',
        driver_type: 'EXTERNAL',
        truck_plate: '99-JX-450',
        trailer_plate: '99-ZA-120',
        truck_type: 'Refrijerator (20t)',
        passport_no: 'AA1234567',
      },
    });
    assert.equal(createExtDriver.statusCode, 201);
    assert.equal(createExtDriver.json().data.docs_count, 0);
    assert.equal(createExtDriver.json().data.reliability_tier, 'MEDIUM');
    brokerADriverId = createExtDriver.json().data.id;

    await app.inject({
      method: 'POST',
      url: '/api/v1/drivers',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        full_name: 'Vüsal Quliyev',
        phone: '+994557718899',
        driver_type: 'OWN',
        truck_plate: '90-TT-808',
        trailer_plate: '90-ZB-808',
        truck_type: 'Tentli TIR (22t)',
      },
    });

    // Empty ?type= from frontend works cleanly and returns 2 drivers
    const listAllDrivers = await app.inject({
      method: 'GET',
      url: '/api/v1/drivers?type=&page=1&limit=10',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(listAllDrivers.statusCode, 200);
    assert.equal(listAllDrivers.json().data.length, 2);
    assert.equal(listAllDrivers.json().meta.total, 2);

    // Filter ?type=EXTERNAL&search=Xəyal
    const listFilteredDrivers = await app.inject({
      method: 'GET',
      url: '/api/v1/drivers?type=EXTERNAL&search=X%C9%99yal',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(listFilteredDrivers.statusCode, 200);
    assert.equal(listFilteredDrivers.json().data.length, 1);
    assert.equal(listFilteredDrivers.json().data[0].id, brokerADriverId);

    // Multi-tenant isolation: Broker B sees 0 drivers and gets 404 on Broker A's driver
    const brokerBDrivers = await app.inject({
      method: 'GET',
      url: '/api/v1/drivers',
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(brokerBDrivers.statusCode, 200);
    assert.equal(brokerBDrivers.json().data.length, 0);

    const crossRead = await app.inject({
      method: 'GET',
      url: `/api/v1/drivers/${brokerADriverId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossRead.statusCode, 404);

    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/drivers/${brokerADriverId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
      payload: { notes: 'hacked' },
    });
    assert.equal(crossPatch.statusCode, 404);

    const crossDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/drivers/${brokerADriverId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossDelete.statusCode, 404);

    // Broker A updates reliability tier + notes and creates client without phone
    const patchDriver = await app.inject({
      method: 'PATCH',
      url: `/api/v1/drivers/${brokerADriverId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: { reliability_tier: 'HIGH', notes: 'Moskva xətti' },
    });
    assert.equal(patchDriver.statusCode, 200);
    assert.equal(patchDriver.json().data.reliability_tier, 'HIGH');
    assert.equal(patchDriver.json().data.notes, 'Moskva xətti');

    // Filter by reliability=HIGH and search by notes
    const highDrivers = await app.inject({
      method: 'GET',
      url: '/api/v1/drivers?reliability=HIGH&search=Moskva',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(highDrivers.statusCode, 200);
    assert.equal(highDrivers.json().data.length, 1);
    assert.equal(highDrivers.json().data[0].id, brokerADriverId);

    const createClientNoPhone = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        display_name: 'Xaçmaz Alma — Rəşad',
        phone: null,
        notes: 'Boşaltmadan 3 gün sonra nağd ödəyir',
      },
    });
    assert.equal(createClientNoPhone.statusCode, 201);
    assert.equal(createClientNoPhone.json().data.phone, null);
    brokerAClientId = createClientNoPhone.json().data.id;

    const searchClients = await app.inject({
      method: 'GET',
      url: '/api/v1/clients?search=Alma',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(searchClients.statusCode, 200);
    assert.equal(searchClients.json().data.length, 1);

    // Multi-tenant isolation on Clients
    const crossClientRead = await app.inject({
      method: 'GET',
      url: `/api/v1/clients/${brokerAClientId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossClientRead.statusCode, 404);

    const updateClientPhone = await app.inject({
      method: 'PATCH',
      url: `/api/v1/clients/${brokerAClientId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: { phone: '050 900 11 22' },
    });
    assert.equal(updateClientPhone.statusCode, 200);
    assert.equal(updateClientPhone.json().data.phone, '+994509001122');

    const delClient = await app.inject({
      method: 'DELETE',
      url: `/api/v1/clients/${brokerAClientId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(delClient.statusCode, 200);
    assert.equal(delClient.json().data.deleted, true);

    const delDriver = await app.inject({
      method: 'DELETE',
      url: `/api/v1/drivers/${brokerADriverId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(delDriver.statusCode, 200);
    assert.equal(delDriver.json().data.deleted, true);
  });

  it('Suspending a broker immediately blocks protected endpoints', async () => {
    const suspendRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/brokers/${brokerAId}/status`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'SUSPENDED' },
    });
    assert.equal(suspendRes.statusCode, 200);

    const blockedMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(blockedMe.statusCode, 403);
    assert.equal(blockedMe.json().error.code, 'ACCOUNT_SUSPENDED');
  });

  it('Admin WhatsApp status/test endpoints enforce ADMIN role and report disconnected state cleanly', async () => {
    const adminStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/whatsapp/status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminStatus.statusCode, 200);
    assert.equal(adminStatus.json().data.state, 'DISCONNECTED');
    assert.equal(adminStatus.json().data.automated_ready, false);

    // Non-admin broker is forbidden
    const brokerForbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/whatsapp/status',
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(brokerForbidden.statusCode, 403);

    // Test message fails cleanly with 400 when not connected
    const testFail = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/whatsapp/test',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { phone: '+994501234567' },
    });
    assert.equal(testFail.statusCode, 400);
  });
});
