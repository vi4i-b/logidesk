import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { PrismaClient } from '@prisma/client';
import { env } from './config/env';
import { prisma as defaultPrisma } from './config/prisma';
import { AdminController } from './controllers/admin.controller';
import { AuthController } from './controllers/auth.controller';
import { ClientController } from './controllers/client.controller';
import { DriverController } from './controllers/driver.controller';
import { FinanceController } from './controllers/finance.controller';
import { LocationController } from './controllers/location.controller';
import { TripController } from './controllers/trip.controller';
import { createAuthMiddleware } from './middlewares/auth.middleware';
import { notFoundHandler, registerErrorHandlers } from './middlewares/errorHandler';
import { registerAdminRoutes } from './routes/admin.routes';
import { registerAuthRoutes } from './routes/auth.routes';
import { registerClientRoutes } from './routes/client.routes';
import { registerDriverRoutes } from './routes/driver.routes';
import { registerFileRoutes } from './routes/file.routes';
import { registerFinanceRoutes, registerPaymentRoutes } from './routes/finance.routes';
import { registerHealthRoutes } from './routes/health.routes';
import { registerLocationRoutes } from './routes/location.routes';
import { registerTripRoutes } from './routes/trip.routes';
import { AdminService } from './services/admin.service';
import { AuthService } from './services/auth.service';
import { ClientService } from './services/client.service';
import { DriverService } from './services/driver.service';
import { FinanceService } from './services/finance.service';
import { LocationService } from './services/location.service';
import { StorageService } from './services/storage.service';
import { TripService } from './services/trip.service';
import { BaileysWhatsAppManager } from './services/whatsapp.baileys';
import { WhatsAppService } from './services/whatsapp.service';
import { PublicAppUrlStore } from './utils/publicOrigin';

export interface BuildAppOptions {
  prisma?: PrismaClient;
  logger?: boolean;
  baileysManager?: BaileysWhatsAppManager;
  whatsappService?: WhatsAppService;
  publicOriginStore?: PublicAppUrlStore;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const db = options.prisma ?? defaultPrisma;
  const shouldLog = options.logger ?? env.NODE_ENV !== 'test';

  const app = Fastify({
    trustProxy: true,
    keepAliveTimeout: 65_000,
    connectionTimeout: 30_000,
    logger: shouldLog
      ? {
          level: env.NODE_ENV === 'production' ? 'info' : 'debug',
          redact: ['req.headers.authorization', 'req.headers.cookie'],
        }
      : false,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  await app.register(cookie);

  await app.register(multipart, {
    limits: {
      fileSize: 15 * 1024 * 1024,
      files: 15,
    },
  });

  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
    errorResponseBuilder: () => ({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Çox sayda sorğu göndərildi. Zəhmət olmasa bir az sonra yenidən cəhd edin.',
      },
    }),
  });

  app.setErrorHandler(registerErrorHandlers);
  app.setNotFoundHandler(notFoundHandler);

  const authenticate = createAuthMiddleware(db);

  const storageService = new StorageService(db);
  const baileysManager = options.baileysManager ?? new BaileysWhatsAppManager(db);
  const whatsappService = options.whatsappService ?? new WhatsAppService(baileysManager);
  const publicOriginStore = options.publicOriginStore ?? new PublicAppUrlStore(db);

  // Capture live deployed public HTTPS origin so background cron links never fall back to localhost
  app.addHook('onRequest', async (request) => {
    const originHeader = request.headers.origin;
    if (typeof originHeader === 'string' && originHeader.startsWith('http')) {
      publicOriginStore.recordObservedOrigin(originHeader);
      return;
    }
    const host = String(request.headers['x-forwarded-host'] || request.headers.host || '')
      .split(',')[0]
      .trim();
    const proto = String(request.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (host && (proto === 'https' || proto === 'http')) {
      publicOriginStore.recordObservedOrigin(`${proto}://${host}`);
    }
  });

  const authController = new AuthController(new AuthService(db, storageService, whatsappService));
  const adminController = new AdminController(
    new AdminService(db, whatsappService),
    whatsappService
  );
  const driverController = new DriverController(new DriverService(db, storageService));
  const clientController = new ClientController(new ClientService(db));
  const tripController = new TripController(new TripService(db, storageService, whatsappService));
  const locationController = new LocationController(new LocationService(db));
  const financeController = new FinanceController(new FinanceService(db));

  registerHealthRoutes(app, db);

  await app.register(
    async (api) => {
      await api.register(
        async (scoped) => registerAuthRoutes(scoped, authController, authenticate),
        { prefix: '/auth' }
      );
      await api.register(
        async (scoped) => registerAdminRoutes(scoped, adminController, authenticate),
        { prefix: '/admin' }
      );
      await api.register(
        async (scoped) => registerDriverRoutes(scoped, driverController, authenticate),
        { prefix: '/drivers' }
      );
      await api.register(
        async (scoped) => registerClientRoutes(scoped, clientController, authenticate),
        { prefix: '/clients' }
      );
      await api.register(
        async (scoped) => registerTripRoutes(scoped, tripController, authenticate),
        { prefix: '/trips' }
      );
      await api.register(
        async (scoped) => registerLocationRoutes(scoped, locationController),
        { prefix: '/loc' }
      );
      await api.register(
        async (scoped) => registerPaymentRoutes(scoped, financeController, authenticate),
        { prefix: '/payments' }
      );
      await api.register(
        async (scoped) => registerFinanceRoutes(scoped, financeController, authenticate),
        { prefix: '/finance' }
      );
      await api.register(
        async (scoped) => registerFileRoutes(scoped, storageService),
        { prefix: '/files' }
      );
    },
    { prefix: '/api/v1' }
  );

  return app;
}
