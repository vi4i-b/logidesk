import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-minimum-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-minimum-32-chars';

type RecordRow = Record<string, any>;

function matchesCondition(rowVal: unknown, condition: any): boolean {
  if (condition === undefined) return true;

  if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
    if ('contains' in condition) {
      if (typeof rowVal !== 'string') return false;
      return rowVal.toLowerCase().includes(String(condition.contains).toLowerCase());
    }
    if ('startsWith' in condition) {
      if (typeof rowVal !== 'string') return false;
      return rowVal.startsWith(String(condition.startsWith));
    }
    if ('in' in condition && Array.isArray(condition.in)) {
      return condition.in.includes(rowVal);
    }
    if ('gte' in condition || 'lte' in condition || 'gt' in condition || 'lt' in condition) {
      if (rowVal === null || rowVal === undefined) return false;
      const valMs = rowVal instanceof Date ? rowVal.getTime() : Number(rowVal);
      if ('gte' in condition && condition.gte !== undefined) {
        const bound = condition.gte instanceof Date ? condition.gte.getTime() : Number(condition.gte);
        if (valMs < bound) return false;
      }
      if ('lte' in condition && condition.lte !== undefined) {
        const bound = condition.lte instanceof Date ? condition.lte.getTime() : Number(condition.lte);
        if (valMs > bound) return false;
      }
      if ('gt' in condition && condition.gt !== undefined) {
        const bound = condition.gt instanceof Date ? condition.gt.getTime() : Number(condition.gt);
        if (valMs <= bound) return false;
      }
      if ('lt' in condition && condition.lt !== undefined) {
        const bound = condition.lt instanceof Date ? condition.lt.getTime() : Number(condition.lt);
        if (valMs >= bound) return false;
      }
      return true;
    }
  }

  return rowVal === condition;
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

function sortRows(rows: RecordRow[], orderBy?: RecordRow | RecordRow[]): RecordRow[] {
  const list = [...rows];
  if (!orderBy) return list;
  const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
  return list.sort((a, b) => {
    for (const spec of specs) {
      for (const [field, dir] of Object.entries(spec)) {
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        if (av === bv) continue;
        const cmp = av < bv ? -1 : 1;
        return dir === 'desc' ? -cmp : cmp;
      }
    }
    return 0;
  });
}

function createFullInMemoryPrisma() {
  const brokers: RecordRow[] = [];
  const refreshTokens: RecordRow[] = [];
  const otpCodes: RecordRow[] = [];
  const clients: RecordRow[] = [];
  const drivers: RecordRow[] = [];
  const driverDocuments: RecordRow[] = [];
  const trips: RecordRow[] = [];
  const locationTokens: RecordRow[] = [];
  const tripLocations: RecordRow[] = [];
  const payments: RecordRow[] = [];
  const storedFiles: RecordRow[] = [];

  function matchesWhere(row: RecordRow, where?: RecordRow, table?: string): boolean {
    if (!where) return true;
    for (const [key, condition] of Object.entries(where)) {
      if (condition === undefined) continue;
      if (key === 'OR' && Array.isArray(condition)) {
        if (!condition.some((sub) => matchesWhere(row, sub, table))) return false;
        continue;
      }
      if (table === 'trips' && key === 'driver' && condition && typeof condition === 'object') {
        const drv = drivers.find((d) => d.id === row.driver_id);
        if (!drv || !matchesWhere(drv, condition, 'drivers')) return false;
        continue;
      }
      if (table === 'trips' && key === 'client' && condition && typeof condition === 'object') {
        const cli = clients.find((c) => c.id === row.client_id);
        if (!cli || !matchesWhere(cli, condition, 'clients')) return false;
        continue;
      }
      if (!matchesCondition(row[key], condition)) {
        return false;
      }
    }
    return true;
  }

  function hydrateTrip(row: RecordRow, include?: RecordRow, select?: RecordRow): RecordRow {
    const base = select ? projectSelect(row, select) : { ...row };
    const spec = include ?? select ?? {};

    if (spec.client) {
      const cli = clients.find((c) => c.id === row.client_id) || null;
      base.client = cli
        ? spec.client === true
          ? { ...cli }
          : projectSelect(cli, spec.client.select)
        : null;
    }

    if (spec.driver) {
      const drv = drivers.find((d) => d.id === row.driver_id) || null;
      if (drv) {
        const drvOut =
          spec.driver === true ? { ...drv } : projectSelect(drv, spec.driver.select);
        if (spec.driver?.select?._count) {
          drvOut._count = {
            documents: driverDocuments.filter((doc) => doc.driver_id === drv.id).length,
          };
        }
        base.driver = drvOut;
      } else {
        base.driver = null;
      }
    }

    if (spec.broker) {
      const brk = brokers.find((b) => b.id === row.broker_id) || null;
      base.broker = brk
        ? spec.broker === true
          ? { ...brk }
          : projectSelect(brk, spec.broker.select)
        : null;
    }

    if (spec.payments) {
      let list = payments.filter((p) => p.trip_id === row.id);
      if (spec.payments.orderBy) list = sortRows(list, spec.payments.orderBy);
      base.payments = list.map((p) =>
        spec.payments.select ? projectSelect(p, spec.payments.select) : { ...p }
      );
    }

    if (spec.locations) {
      let list = tripLocations.filter((l) => l.trip_id === row.id);
      if (spec.locations.orderBy) list = sortRows(list, spec.locations.orderBy);
      if (spec.locations.take) list = list.slice(0, spec.locations.take);
      base.locations = list.map((l) => ({ ...l }));
    }

    if (spec.location_tokens) {
      let list = locationTokens.filter(
        (t) => t.trip_id === row.id && matchesWhere(t, spec.location_tokens.where)
      );
      if (spec.location_tokens.orderBy) list = sortRows(list, spec.location_tokens.orderBy);
      if (spec.location_tokens.take) list = list.slice(0, spec.location_tokens.take);
      base.location_tokens = list.map((t) =>
        spec.location_tokens.select ? projectSelect(t, spec.location_tokens.select) : { ...t }
      );
    }

    return base;
  }

  const client: any = {
    __getLocationTokens: () => locationTokens,
    __getTrips: () => trips,

    async $connect() {
      return undefined;
    },
    async $disconnect() {
      return undefined;
    },
    async $queryRaw() {
      return [{ '?column?': 1 }];
    },
    async $transaction(arg: any) {
      if (Array.isArray(arg)) return Promise.all(arg);
      return arg(client);
    },

    broker: {
      async findUnique({ where, select }: { where: RecordRow; select?: RecordRow }) {
        const found = brokers.find((b) => matchesWhere(b, where));
        return found ? projectSelect(found, select) : null;
      },
      async findFirst({ where, select }: { where: RecordRow; select?: RecordRow }) {
        const found = brokers.find((b) => matchesWhere(b, where));
        return found ? projectSelect(found, select) : null;
      },
      async findMany({ where, select, skip = 0, take = 20, orderBy }: any) {
        const list = sortRows(
          brokers.filter((b) => matchesWhere(b, where)),
          orderBy || { created_at: 'desc' }
        );
        return list.slice(skip, skip + take).map((b) => projectSelect(b, select));
      },
      async count({ where }: any = {}) {
        return brokers.filter((b) => matchesWhere(b, where)).length;
      },
      async create({ data, select }: any) {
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
      async update({ where, data, select }: any) {
        const found = brokers.find((b) => matchesWhere(b, where));
        if (!found) throw new Error('Broker not found');
        Object.assign(found, data);
        return projectSelect(found, select);
      },
    },

    refreshToken: {
      async findUnique({ where, include }: any) {
        const found = refreshTokens.find((rt) => matchesWhere(rt, where));
        if (!found) return null;
        const result: RecordRow = { ...found };
        if (include?.broker) {
          const b = brokers.find((x) => x.id === found.broker_id);
          result.broker = b ? projectSelect(b, include.broker.select) : null;
        }
        return result;
      },
      async create({ data }: any) {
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
      async updateMany({ where, data }: any) {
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

    otpCode: {
      async count({ where }: any = {}) {
        return otpCodes.filter((o) => matchesWhere(o, where)).length;
      },
      async findFirst({ where, orderBy }: any) {
        const list = sortRows(
          otpCodes.filter((o) => matchesWhere(o, where)),
          orderBy
        );
        return list[0] ? { ...list[0] } : null;
      },
      async create({ data }: any) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          attempts: 0,
          is_used: false,
          created_at: new Date(),
          ...data,
        };
        otpCodes.push(row);
        return { ...row };
      },
      async update({ where, data, select }: any) {
        const found = otpCodes.find((o) => matchesWhere(o, where));
        if (!found) throw new Error('OTP not found');
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in v) {
            found[k] = Number(found[k] || 0) + Number((v as any).increment);
          } else {
            found[k] = v;
          }
        }
        return projectSelect(found, select);
      },
      async updateMany({ where, data }: any) {
        let count = 0;
        for (const o of otpCodes) {
          if (matchesWhere(o, where)) {
            Object.assign(o, data);
            count += 1;
          }
        }
        return { count };
      },
    },

    client: {
      async findMany({ where, select, skip = 0, take = 20, orderBy }: any) {
        const list = sortRows(
          clients.filter((c) => matchesWhere(c, where)),
          orderBy || { created_at: 'desc' }
        );
        return list.slice(skip, skip + take).map((c) => projectSelect(c, select));
      },
      async count({ where }: any = {}) {
        return clients.filter((c) => matchesWhere(c, where)).length;
      },
      async findFirst({ where, select }: any) {
        const found = clients.find((c) => matchesWhere(c, where));
        return found ? projectSelect(found, select) : null;
      },
      async create({ data, select }: any) {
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
      async update({ where, data, select }: any) {
        const found = clients.find((c) => matchesWhere(c, where));
        if (!found) throw new Error('Client not found');
        Object.assign(found, data);
        return projectSelect(found, select);
      },
      async deleteMany({ where }: any) {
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

    driver: {
      async findMany({ where, select, skip = 0, take = 20, orderBy }: any) {
        const list = sortRows(
          drivers.filter((d) => matchesWhere(d, where)),
          orderBy || { created_at: 'desc' }
        );
        return list.slice(skip, skip + take).map((d) => {
          const out = projectSelect(d, select);
          if (select?._count) {
            out._count = {
              documents: driverDocuments.filter((doc) => doc.driver_id === d.id).length,
            };
          }
          return out;
        });
      },
      async count({ where }: any = {}) {
        return drivers.filter((d) => matchesWhere(d, where)).length;
      },
      async findFirst({ where, select }: any) {
        const found = drivers.find((d) => matchesWhere(d, where));
        if (!found) return null;
        const out = projectSelect(found, select);
        if (select?._count) {
          out._count = {
            documents: driverDocuments.filter((doc) => doc.driver_id === found.id).length,
          };
        }
        return out;
      },
      async create({ data, select }: any) {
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
        const out = projectSelect(row, select);
        if (select?._count) out._count = { documents: 0 };
        return out;
      },
      async update({ where, data, select }: any) {
        const found = drivers.find((d) => matchesWhere(d, where));
        if (!found) throw new Error('Driver not found');
        Object.assign(found, data);
        const out = projectSelect(found, select);
        if (select?._count) {
          out._count = {
            documents: driverDocuments.filter((doc) => doc.driver_id === found.id).length,
          };
        }
        return out;
      },
      async deleteMany({ where }: any) {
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
      async findMany({ where, select, orderBy }: any) {
        const list = sortRows(
          driverDocuments.filter((d) => matchesWhere(d, where)),
          orderBy
        );
        return list.map((d) => projectSelect(d, select));
      },
      async findFirst({ where, select }: any) {
        const found = driverDocuments.find((d) => matchesWhere(d, where));
        return found ? projectSelect(found, select) : null;
      },
      async create({ data }: any) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          uploaded_at: new Date(),
          ...data,
        };
        driverDocuments.push(row);
        return { ...row };
      },
      async deleteMany({ where }: any) {
        let count = 0;
        for (let i = driverDocuments.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(driverDocuments[i], where)) {
            driverDocuments.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },

    trip: {
      async findMany({ where, include, select, skip = 0, take = 100, orderBy }: any) {
        const list = sortRows(
          trips.filter((t) => matchesWhere(t, where, 'trips')),
          orderBy || { created_at: 'desc' }
        );
        return list.slice(skip, skip + take).map((t) => hydrateTrip(t, include, select));
      },
      async count({ where }: any = {}) {
        return trips.filter((t) => matchesWhere(t, where, 'trips')).length;
      },
      async findFirst({ where, include, select }: any) {
        const found = trips.find((t) => matchesWhere(t, where, 'trips'));
        return found ? hydrateTrip(found, include, select) : null;
      },
      async create({ data, include, select }: any) {
        if (
          trips.some(
            (t) => t.broker_id === data.broker_id && t.trip_code === data.trip_code
          )
        ) {
          throw new Prisma.PrismaClientKnownRequestError('Duplicate trip_code', {
            code: 'P2002',
            clientVersion: '6.16.0',
          });
        }
        const row: RecordRow = {
          id: crypto.randomUUID(),
          status: 'LOADING',
          cmr_status: 'PENDING',
          cmr_file_key: null,
          track_schedule: 'NONE',
          created_at: new Date(),
          ...data,
        };
        trips.push(row);
        return hydrateTrip(row, include, select);
      },
      async update({ where, data, include, select }: any) {
        const found = trips.find((t) => matchesWhere(t, where, 'trips'));
        if (!found) throw new Error('Trip not found');
        Object.assign(found, data);
        return hydrateTrip(found, include, select);
      },
    },

    locationToken: {
      async findUnique({ where, include }: any) {
        const found = locationTokens.find((t) => matchesWhere(t, where));
        if (!found) return null;
        const out: RecordRow = { ...found };
        if (include?.trip) {
          const trip = trips.find((tr) => tr.id === found.trip_id);
          out.trip = trip ? hydrateTrip(trip, undefined, include.trip.select) : null;
        }
        return out;
      },
      async create({ data }: any) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          is_used: false,
          created_at: new Date(),
          ...data,
        };
        locationTokens.push(row);
        return { ...row };
      },
      async update({ where, data }: any) {
        const found = locationTokens.find((t) => matchesWhere(t, where));
        if (!found) throw new Error('LocationToken not found');
        Object.assign(found, data);
        return { ...found };
      },
    },

    tripLocation: {
      async findMany({ where, orderBy }: any) {
        const list = sortRows(
          tripLocations.filter((l) => matchesWhere(l, where)),
          orderBy
        );
        return list.map((l) => ({ ...l }));
      },
      async create({ data }: any) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          latitude: null,
          longitude: null,
          fallback_status: null,
          is_problem: false,
          note: null,
          created_at: new Date(),
          ...data,
        };
        tripLocations.push(row);
        return { ...row };
      },
    },

    payment: {
      async findMany({ where, include, skip = 0, take = 50, orderBy }: any) {
        const list = sortRows(
          payments.filter((p) => matchesWhere(p, where)),
          orderBy
        );
        return list.slice(skip, skip + take).map((p) => {
          const out: RecordRow = { ...p };
          if (include?.trip) {
            const trip = trips.find((t) => t.id === p.trip_id);
            out.trip = trip ? hydrateTrip(trip, undefined, include.trip.select) : null;
          }
          return out;
        });
      },
      async count({ where }: any = {}) {
        return payments.filter((p) => matchesWhere(p, where)).length;
      },
      async create({ data }: any) {
        const row: RecordRow = {
          id: crypto.randomUUID(),
          is_advance: false,
          note: null,
          created_at: new Date(),
          ...data,
        };
        payments.push(row);
        return { ...row };
      },
      async deleteMany({ where }: any) {
        let count = 0;
        for (let i = payments.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(payments[i], where)) {
            payments.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },

    storedFile: {
      async upsert({ where, create, update }: any) {
        const existing = storedFiles.find((f) => matchesWhere(f, where));
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const row: RecordRow = {
          created_at: new Date(),
          ...create,
        };
        storedFiles.push(row);
        return { ...row };
      },
      async findUnique({ where, select }: any) {
        const found = storedFiles.find((f) => matchesWhere(f, where));
        return found ? projectSelect(found, select) : null;
      },
      async deleteMany({ where }: any) {
        let count = 0;
        for (let i = storedFiles.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(storedFiles[i], where)) {
            storedFiles.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
  };

  return client;
}

function buildMultipartBody(
  parts: Array<{ name: string; filename: string; contentType: string; content: Buffer }>
) {
  const boundary = `----LogiDeskBoundary${crypto.randomBytes(8).toString('hex')}`;
  const chunks: Buffer[] = [];

  for (const part of parts) {
    const header =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n` +
      `Content-Type: ${part.contentType}\r\n\r\n`;
    chunks.push(Buffer.from(header, 'utf8'));
    chunks.push(part.content);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat(chunks),
  };
}

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6f0AAAAASUVORK5CYII=',
  'base64'
);

describe('LogiDesk MVP Complete API (Sprints 2 & 3)', () => {
  let app: FastifyInstance;
  let mockDb: ReturnType<typeof createFullInMemoryPrisma>;
  const capturedOtps: Array<{ phone: string; code: string }> = [];
  let restoreSendOtp: (() => void) | null = null;

  let brokerAToken = '';
  let brokerARefresh = '';
  let brokerBToken = '';

  let extDriverId = '';
  let ownDriverId = '';
  let clientAId = '';
  let uploadedDocId = '';
  let uploadedDocUrl = '';

  let extTripId = '';
  let ownTripId = '';
  let extLocToken = '';
  let paymentId = '';

  before(async () => {
    const [{ WhatsAppService }, { buildApp }, { hashPassword }] = await Promise.all([
      import('../src/services/whatsapp.service'),
      import('../src/app'),
      import('../src/utils/crypto'),
    ]);

    const originalSendOtp = WhatsAppService.prototype.sendOtp;
    WhatsAppService.prototype.sendOtp = async function patchedSendOtp(phone: string, code: string) {
      capturedOtps.push({ phone, code });
      return true;
    };
    restoreSendOtp = () => {
      WhatsAppService.prototype.sendOtp = originalSendOtp;
    };

    mockDb = createFullInMemoryPrisma();
    const passHash = await hashPassword('Broker2026!');

    await mockDb.broker.create({
      data: {
        full_name: 'Rəşad Məmmədov',
        company_name: 'Rəşad Trans MMC',
        phone: '+994501234567',
        password_hash: passHash,
        role: 'BROKER',
        status: 'ACTIVE',
        approved_at: new Date(),
      },
    });

    await mockDb.broker.create({
      data: {
        full_name: 'Elvin Əliyev',
        company_name: 'Qafqaz Karqo',
        phone: '+994552223344',
        password_hash: passHash,
        role: 'BROKER',
        status: 'ACTIVE',
        approved_at: new Date(),
      },
    });

    app = await buildApp({
      prisma: mockDb as unknown as PrismaClient,
      logger: false,
    });

    const loginA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994501234567', password: 'Broker2026!', remember_me: true },
    });
    assert.equal(loginA.statusCode, 200);
    brokerAToken = loginA.json().data.access_token;
    brokerARefresh = loginA.json().data.refresh_token;

    const loginB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994552223344', password: 'Broker2026!', remember_me: true },
    });
    assert.equal(loginB.statusCode, 200);
    brokerBToken = loginB.json().data.access_token;
  });

  after(async () => {
    restoreSendOtp?.();
    await app.close();
  });

  it('WhatsApp OTP forgot/reset password enforces rate limit, validates OTP attempts, resets password, and revokes refresh tokens', async () => {
    const req1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { phone: '+994501234567' },
    });
    assert.equal(req1.statusCode, 200);
    assert.equal(req1.json().data.otp_sent, true);
    assert.equal(req1.json().data.expires_in_sec, 300);
    assert.equal(capturedOtps.length, 1);

    const validCode = capturedOtps[0].code;
    assert.match(validCode, /^\d{6}$/);

    // Wrong OTP increments attempts
    const badOtpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: {
        phone: '+994501234567',
        otp_code: validCode === '000000' ? '111111' : '000000',
        new_password: 'NewPassword2026!',
      },
    });
    assert.equal(badOtpRes.statusCode, 400);
    assert.equal(badOtpRes.json().error.code, 'INVALID_OTP');

    // Correct OTP resets password
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: {
        phone: '+994501234567',
        otp_code: validCode,
        new_password: 'NewPassword2026!',
      },
    });
    assert.equal(resetRes.statusCode, 200);
    assert.equal(resetRes.json().data.password_reset, true);

    // Old refresh token is revoked
    const oldRefreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refresh_token: brokerARefresh },
    });
    assert.equal(oldRefreshRes.statusCode, 401);

    // Old password rejected, new password works
    const oldPassLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994501234567', password: 'Broker2026!' },
    });
    assert.equal(oldPassLogin.statusCode, 401);

    const newPassLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '+994501234567', password: 'NewPassword2026!' },
    });
    assert.equal(newPassLogin.statusCode, 200);
    brokerAToken = newPassLogin.json().data.access_token;

    // Rate limit: 2 more allowed, 4th within 15 min -> 429
    const req2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { phone: '+994501234567' },
    });
    const req3 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { phone: '+994501234567' },
    });
    const req4 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { phone: '+994501234567' },
    });
    assert.equal(req2.statusCode, 200);
    assert.equal(req3.statusCode, 200);
    assert.equal(req4.statusCode, 429);
    assert.equal(req4.json().error.code, 'RATE_LIMITED');
  });

  it('Broker stamp upload persists file, returns signed /api/v1/files URL, and rejects tampered/expired signatures', async () => {
    const mp = buildMultipartBody([
      { name: 'file', filename: 'stamp.png', contentType: 'image/png', content: SAMPLE_PNG },
    ]);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/stamp',
      headers: {
        authorization: `Bearer ${brokerAToken}`,
        'content-type': mp.contentType,
      },
      payload: mp.payload,
    });
    assert.equal(uploadRes.statusCode, 200);
    const stampUrl: string = uploadRes.json().data.stamp_image_url;
    assert.ok(stampUrl.startsWith('/api/v1/files?key='));

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(meRes.statusCode, 200);
    assert.ok(meRes.json().data.stamp_image_url.startsWith('/api/v1/files?key='));

    const fileRes = await app.inject({ method: 'GET', url: stampUrl });
    assert.equal(fileRes.statusCode, 200);
    assert.equal(fileRes.headers['content-type'], 'image/png');
    assert.deepEqual(fileRes.rawPayload, SAMPLE_PNG);

    const parsed = new URL(stampUrl, 'http://localhost');
    parsed.searchParams.set('sig', '0'.repeat(64));
    const tamperedRes = await app.inject({
      method: 'GET',
      url: `${parsed.pathname}${parsed.search}`,
    });
    assert.equal(tamperedRes.statusCode, 403);

    parsed.searchParams.set('exp', '1');
    const expiredRes = await app.inject({
      method: 'GET',
      url: `${parsed.pathname}${parsed.search}`,
    });
    assert.equal(expiredRes.statusCode, 403);
  });

  it('Drivers accept trailer_plate "—" and Driver Document Gallery supports bulk upload, list, delete, and isolation', async () => {
    const createExt = await app.inject({
      method: 'POST',
      url: '/api/v1/drivers',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        full_name: 'Xəyal Hüseynov',
        phone: '+994503334455',
        driver_type: 'EXTERNAL',
        reliability_tier: 'HIGH',
        truck_plate: '99-JX-450',
        trailer_plate: '—',
        truck_type: 'Refrijerator (20t)',
        passport_no: 'AA1849201',
        license_no: 'AZ984120',
        notes: 'Moskva xətti üzrə daimi etibarlı sürücü',
      },
    });
    assert.equal(createExt.statusCode, 201);
    assert.equal(createExt.json().data.trailer_plate, '—');
    assert.equal(createExt.json().data.reliability_tier, 'HIGH');
    assert.equal(createExt.json().data.notes, 'Moskva xətti üzrə daimi etibarlı sürücü');
    extDriverId = createExt.json().data.id;

    const createOwn = await app.inject({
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
    assert.equal(createOwn.statusCode, 201);
    ownDriverId = createOwn.json().data.id;

    const mp = buildMultipartBody([
      { name: 'files', filename: 'pasport.png', contentType: 'image/png', content: SAMPLE_PNG },
      { name: 'files', filename: 'texpasport.png', contentType: 'image/png', content: SAMPLE_PNG },
    ]);

    const uploadDocs = await app.inject({
      method: 'POST',
      url: `/api/v1/drivers/${extDriverId}/documents`,
      headers: {
        authorization: `Bearer ${brokerAToken}`,
        'content-type': mp.contentType,
      },
      payload: mp.payload,
    });
    assert.equal(uploadDocs.statusCode, 201);
    assert.equal(uploadDocs.json().data.length, 2);
    uploadedDocId = uploadDocs.json().data[0].id;
    uploadedDocUrl = uploadDocs.json().data[0].url;

    const listDocs = await app.inject({
      method: 'GET',
      url: `/api/v1/drivers/${extDriverId}/documents`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(listDocs.statusCode, 200);
    assert.equal(listDocs.json().data.length, 2);

    const driversList = await app.inject({
      method: 'GET',
      url: '/api/v1/drivers',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    const extDriverSummary = driversList.json().data.find((d: any) => d.id === extDriverId);
    assert.equal(extDriverSummary.docs_count, 2);

    const docFileRes = await app.inject({ method: 'GET', url: uploadedDocUrl });
    assert.equal(docFileRes.statusCode, 200);
    assert.deepEqual(docFileRes.rawPayload, SAMPLE_PNG);

    // Cross-tenant isolation
    const crossList = await app.inject({
      method: 'GET',
      url: `/api/v1/drivers/${extDriverId}/documents`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossList.statusCode, 404);

    const crossDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/drivers/${extDriverId}/documents/${uploadedDocId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossDel.statusCode, 404);

    // Owner deletes 1 document
    const delDoc = await app.inject({
      method: 'DELETE',
      url: `/api/v1/drivers/${extDriverId}/documents/${uploadedDocId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(delDoc.statusCode, 200);
    assert.equal(delDoc.json().data.deleted, true);

    const deletedFileRes = await app.inject({ method: 'GET', url: uploadedDocUrl });
    assert.equal(deletedFileRes.statusCode, 404);
  });

  it('Trips enforce OWN driver NONE schedule, support CMR upload, and Zayavka excludes client & net_margin', async () => {
    const cliRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: { display_name: 'Xaçmaz Alma — Rəşad', phone: null },
    });
    assert.equal(cliRes.statusCode, 201);
    clientAId = cliRes.json().data.id;

    // External trip (overdue payment_due_date for finance summary verification)
    const createExtTrip = await app.inject({
      method: 'POST',
      url: '/api/v1/trips',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        client_id: clientAId,
        driver_id: extDriverId,
        origin: 'Xaçmaz, Azərbaycan',
        destination: 'Moskva, Rusiya',
        cargo_desc: 'Təzə alma (Ref +4°C)',
        weight_tons: 20.5,
        client_price: 3200,
        client_currency: 'USD',
        driver_price: 2850,
        driver_currency: 'USD',
        track_schedule: 'ONCE_DAILY',
        payment_due_date: '2020-01-15',
      },
    });
    assert.equal(createExtTrip.statusCode, 201);
    const extTrip = createExtTrip.json().data;
    assert.equal(extTrip.trip_code, 'LD-2026-0101');
    assert.equal(extTrip.net_margin, 350);
    assert.equal(extTrip.track_schedule, 'ONCE_DAILY');
    assert.ok(extTrip.active_location_token);
    extTripId = extTrip.id;
    extLocToken = extTrip.active_location_token;

    // OWN driver trip forces track_schedule = NONE and multi-currency net_margin = null
    const createOwnTrip = await app.inject({
      method: 'POST',
      url: '/api/v1/trips',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        client_id: clientAId,
        driver_id: ownDriverId,
        origin: 'Bakı, Azərbaycan',
        destination: 'Tbilisi, Gürcüstan',
        cargo_desc: 'Quru yük',
        weight_tons: 22,
        client_price: 2600,
        client_currency: 'AZN',
        driver_price: 1000,
        driver_currency: 'USD',
        track_schedule: 'TWICE_DAILY',
        payment_due_date: '2099-12-31',
      },
    });
    assert.equal(createOwnTrip.statusCode, 201);
    const ownTrip = createOwnTrip.json().data;
    assert.equal(ownTrip.trip_code, 'LD-2026-0102');
    assert.equal(ownTrip.track_schedule, 'NONE');
    assert.equal(ownTrip.net_margin, null);
    assert.equal(ownTrip.active_location_token, null);
    ownTripId = ownTrip.id;

    // Request location on OWN trip must fail with 400
    const ownReqLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/trips/${ownTripId}/request-location`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(ownReqLoc.statusCode, 400);

    // Request location on EXTERNAL trip returns honest delivery_mode + direct wa.me link with deployed origin
    const extReqLoc = await app.inject({
      method: 'POST',
      url: `/api/v1/trips/${extTripId}/request-location`,
      headers: {
        authorization: `Bearer ${brokerAToken}`,
        origin: 'https://app.logidesk.az',
      },
    });
    assert.equal(extReqLoc.statusCode, 200);
    const reqLocData = extReqLoc.json().data;
    assert.equal(reqLocData.whatsapp_sent, false);
    assert.equal(reqLocData.delivery_mode, 'MANUAL_WA_LINK');
    assert.ok(reqLocData.token);
    assert.equal(reqLocData.tracking_url, `https://app.logidesk.az/loc/${reqLocData.token}`);
    assert.ok(reqLocData.whatsapp_direct_url.startsWith('https://wa.me/994503334455?text='));

    // Filter with empty strings works cleanly
    const listFiltered = await app.inject({
      method: 'GET',
      url: '/api/v1/trips?status=&cmr_status=&driver_type=EXTERNAL&search=Moskva',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(listFiltered.statusCode, 200);
    assert.equal(listFiltered.json().data.length, 1);
    assert.equal(listFiltered.json().data[0].id, extTripId);

    // Upload CMR on OWN trip
    const cmrMp = buildMultipartBody([
      { name: 'file', filename: 'cmr.png', contentType: 'image/png', content: SAMPLE_PNG },
    ]);
    const cmrRes = await app.inject({
      method: 'POST',
      url: `/api/v1/trips/${ownTripId}/cmr`,
      headers: {
        authorization: `Bearer ${brokerAToken}`,
        'content-type': cmrMp.contentType,
      },
      payload: cmrMp.payload,
    });
    assert.equal(cmrRes.statusCode, 200);
    assert.equal(cmrRes.json().data.cmr_status, 'RECEIVED');
    assert.ok(cmrRes.json().data.cmr_url.startsWith('/api/v1/files?key='));

    // Zayavka data privacy check
    const zayavkaRes = await app.inject({
      method: 'GET',
      url: `/api/v1/trips/${extTripId}/zayavka-data`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(zayavkaRes.statusCode, 200);
    const zData = zayavkaRes.json().data;
    assert.equal(zData.trip_code, 'LD-2026-0101');
    assert.equal(zData.driver_price, 2850);
    assert.equal(zData.client_price, undefined);
    assert.equal(zData.net_margin, undefined);
    assert.equal(zData.client, undefined);
    assert.ok(zData.broker.stamp_image_url.startsWith('/api/v1/files?key='));

    // Cross-tenant detail is 404
    const crossDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/trips/${extTripId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossDetail.statusCode, 404);
  });

  it('Public /loc/:token hides client/price data, accepts GPS and Plan B buttons, and rejects expired tokens', async () => {
    const infoRes = await app.inject({
      method: 'GET',
      url: `/api/v1/loc/${extLocToken}`,
    });
    assert.equal(infoRes.statusCode, 200);
    const info = infoRes.json().data;
    assert.equal(info.trip_code, 'LD-2026-0101');
    assert.equal(info.route_label, 'Xaçmaz – Moskva');
    assert.equal(info.driver_first_name, 'Xəyal');
    assert.equal(info.broker_name, 'Rəşad Trans MMC');
    assert.equal(info.client_name, undefined);
    assert.equal(info.client_price, undefined);

    // Zero-zero GPS coordinates must be rejected as invalid
    const zeroGpsRes = await app.inject({
      method: 'POST',
      url: `/api/v1/loc/${extLocToken}`,
      payload: {
        source: 'GPS',
        latitude: 0,
        longitude: 0,
      },
    });
    assert.equal(zeroGpsRes.statusCode, 400);
    assert.equal(zeroGpsRes.json().error.code, 'VALIDATION_ERROR');

    const gpsRes = await app.inject({
      method: 'POST',
      url: `/api/v1/loc/${extLocToken}`,
      payload: {
        source: 'GPS',
        latitude: 47.2357,
        longitude: 39.7015,
      },
    });
    assert.equal(gpsRes.statusCode, 200);
    assert.match(gpsRes.json().data.saved_label, /47\.2357/);

    const fallbackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/loc/${extLocToken}`,
      payload: {
        source: 'FALLBACK_BUTTON',
        fallback_status: 'CUSTOMS',
        is_problem: false,
        note: 'Samur sərhədində növbə var',
      },
    });
    assert.equal(fallbackRes.statusCode, 200);
    assert.equal(fallbackRes.json().data.saved_label, 'Gömrükdəyəm');

    const problemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/loc/${extLocToken}`,
      payload: {
        source: 'FALLBACK_BUTTON',
        fallback_status: 'PROBLEM',
        is_problem: true,
        note: 'Təkər təmiri',
      },
    });
    assert.equal(problemRes.statusCode, 200);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/trips/${extTripId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().data.status, 'CUSTOMS');
    assert.equal(detailRes.json().data.locations.length, 3);
    assert.equal(detailRes.json().data.driver.reliability_tier, 'HIGH');
    assert.equal(detailRes.json().data.driver_reliability, 'HIGH');
    assert.equal(detailRes.json().data.whatsapp_automated, false);

    // Unknown token -> 410
    const unknownRes = await app.inject({
      method: 'GET',
      url: '/api/v1/loc/nonexistenttoken123',
    });
    assert.equal(unknownRes.statusCode, 410);
    assert.equal(unknownRes.json().error.code, 'LOCATION_TOKEN_EXPIRED');

    // Expired token -> 410
    const tokRecord = mockDb.__getLocationTokens().find((t: any) => t.token === extLocToken);
    tokRecord.expires_at = new Date(Date.now() - 60_000);
    const expiredRes = await app.inject({
      method: 'GET',
      url: `/api/v1/loc/${extLocToken}`,
    });
    assert.equal(expiredRes.statusCode, 410);
  });

  it('Payments CRUD & /finance/summary compute independent USD & AZN balances and overdue totals', async () => {
    const payIn = await app.inject({
      method: 'POST',
      url: '/api/v1/payments',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        trip_id: extTripId,
        direction: 'INCOMING_CLIENT',
        amount: 1000,
        currency: 'USD',
        method: 'TRANSFER',
        is_advance: true,
        paid_at: '2026-12-03',
        note: 'İlkin beh',
      },
    });
    assert.equal(payIn.statusCode, 201);
    assert.equal(payIn.json().data.amount, 1000);
    assert.equal(payIn.json().data.paid_at, '2026-12-03');
    paymentId = payIn.json().data.id;

    const payOut = await app.inject({
      method: 'POST',
      url: '/api/v1/payments',
      headers: { authorization: `Bearer ${brokerAToken}` },
      payload: {
        trip_id: extTripId,
        direction: 'OUTGOING_DRIVER',
        amount: 500,
        currency: 'USD',
        method: 'CASH',
        is_advance: true,
        paid_at: '2026-12-04',
      },
    });
    assert.equal(payOut.statusCode, 201);

    // Filter with empty strings works cleanly
    const listPayments = await app.inject({
      method: 'GET',
      url: '/api/v1/payments?currency=&direction=INCOMING_CLIENT&trip_id=&from=&to=',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(listPayments.statusCode, 200);
    assert.equal(listPayments.json().data.length, 1);
    assert.equal(listPayments.json().data[0].counterparty_name, 'Xaçmaz Alma — Rəşad');

    const summaryRes = await app.inject({
      method: 'GET',
      url: '/api/v1/finance/summary',
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(summaryRes.statusCode, 200);
    const summary = summaryRes.json().data;
    assert.equal(summary.active_trips_count, 2);
    assert.equal(summary.pending_cmr_count, 1);

    // USD: extTrip client 3200 - 1000 paid = 2200 receivable (overdue because due 2026-12-01 < 2026-12-09)
    // USD payable: extTrip driver 2850 - 500 = 2350, ownTrip driver 1000 - 0 = 1000 -> total 3350
    // USD net_profit: 3200 - (2850 + 1000) = -650
    assert.equal(summary.balances.USD.total_receivable, 2200);
    assert.equal(summary.balances.USD.overdue_receivable, 2200);
    assert.equal(summary.balances.USD.total_payable, 3350);
    assert.equal(summary.balances.USD.net_profit, -650);

    // AZN: ownTrip client 2600 - 0 = 2600 receivable, 0 payable, 2600 net_profit
    assert.equal(summary.balances.AZN.total_receivable, 2600);
    assert.equal(summary.balances.AZN.total_payable, 0);
    assert.equal(summary.balances.AZN.overdue_receivable, 0);
    assert.equal(summary.balances.AZN.net_profit, 2600);

    // Cross-tenant delete payment -> 404
    const crossDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/payments/${paymentId}`,
      headers: { authorization: `Bearer ${brokerBToken}` },
    });
    assert.equal(crossDel.statusCode, 404);

    // Owner delete -> 200
    const ownerDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/payments/${paymentId}`,
      headers: { authorization: `Bearer ${brokerAToken}` },
    });
    assert.equal(ownerDel.statusCode, 200);
    assert.equal(ownerDel.json().data.deleted, true);
  });

  it('WhatsAppService sends automatically via connected built-in Baileys manager', async () => {
    const { WhatsAppService } = await import('../src/services/whatsapp.service');
    const sentMessages: Array<{ phone: string; message: string }> = [];

    const fakeConnectedBaileys: any = {
      isConnected: () => true,
      getStatus: () => ({
        state: 'CONNECTED',
        connected: true,
        phone_number: '+994501112233',
        push_name: 'LogiDesk Dispatch',
        qr_data_url: null,
        qr_updated_at: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      }),
      sendText: async (phone: string, message: string) => {
        sentMessages.push({ phone, message });
        return { sent: true };
      },
    };

    const waService = new WhatsAppService(fakeConnectedBaileys);
    assert.equal(waService.isAutomatedConfigured(), true);
    assert.equal(waService.getActiveProviderName(), 'baileys');

    const res = await waService.sendLocationRequestDetailed({
      phone: '+994706414441',
      routeLabel: 'Sumqayıt – Maxaçqala',
      trackingUrl: 'https://p01--frontend--d6bpdkzmk8h.code.run/loc/test1234',
      brokerName: 'LogiDesk Core Team',
    });

    assert.equal(res.sent, true);
    assert.equal(res.delivery_mode, 'API_AUTOMATED');
    assert.equal(res.provider, 'baileys');
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].phone, '+994706414441');
    assert.match(sentMessages[0].message, /Sumqayıt – Maxaçqala/);

    // Verify BaileysWhatsAppManager bulk PostgreSQL upsert generates valid parameterized SQL
    const { BaileysWhatsAppManager } = await import('../src/services/whatsapp.baileys');
    const executedSql: Array<{ sql: string; values: unknown[] }> = [];
    const fakeBulkDb: any = {
      whatsAppSessionEntry: {},
      $executeRaw: async (sqlObj: { sql: string; values: unknown[] }) => {
        executedSql.push({ sql: sqlObj.sql, values: sqlObj.values });
        return 2;
      },
    };
    const mgr = new BaileysWhatsAppManager(fakeBulkDb);
    await (mgr as any).bulkUpsertEntries([
      { key: 'pre-key-1', value: '{"a":1}' },
      { key: 'pre-key-2', value: '{"b":2}' },
      { key: 'pre-key-1', value: '{"a":3}' }, // duplicate key deduped
    ]);
    assert.equal(executedSql.length, 1);
    assert.match(executedSql[0].sql, /INSERT INTO "whatsapp_session_entries"/);
    assert.match(executedSql[0].sql, /ON CONFLICT \("session_id", "key"\)/);
    assert.equal(executedSql[0].values.length, 6);
    assert.equal(executedSql[0].values[2], '{"a":3}');
  });
});
