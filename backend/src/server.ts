import { env } from './config/env';
import { prisma } from './config/prisma';
import { buildApp } from './app';
import { TrackingScheduler } from './jobs/tracking.scheduler';
import { BaileysWhatsAppManager } from './services/whatsapp.baileys';
import { WhatsAppService } from './services/whatsapp.service';
import { PublicAppUrlStore } from './utils/publicOrigin';

async function start() {
  const baileysManager = new BaileysWhatsAppManager(prisma);
  const whatsappService = new WhatsAppService(baileysManager);
  const publicOriginStore = new PublicAppUrlStore(prisma);

  const app = await buildApp({
    prisma,
    baileysManager,
    whatsappService,
    publicOriginStore,
  });
  const scheduler = new TrackingScheduler(prisma, whatsappService, publicOriginStore);
  let isShuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    app.log.info({ signal }, 'Graceful shutdown initiated');
    scheduler.stop();

    const forceTimer = setTimeout(() => {
      app.log.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    try {
      await baileysManager.shutdown();
      await app.close();
      await prisma.$disconnect();
      clearTimeout(forceTimer);
      app.log.info('Server and database connections closed cleanly');
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'Unhandled promise rejection (kept alive)');
  });

  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    await app.listen({ host: env.HOST, port: env.PORT });

    // Resume saved PostgreSQL WhatsApp QR session automatically if no external API overrides it
    if (!whatsappService.isExternalProviderConfigured()) {
      void baileysManager.autoResumeIfSessionExists().catch((err) => {
        app.log.warn({ err }, 'Failed to auto-resume saved WhatsApp session on boot');
      });
    }

    if (env.ENABLE_TRACKING_CRON === 'true') {
      scheduler.start();
      if (whatsappService.isExternalProviderConfigured()) {
        app.log.info(
          `Automated external-driver tracking scheduler started (WhatsApp provider: ${env.WHATSAPP_PROVIDER})`
        );
      } else {
        app.log.info(
          'Automated external-driver tracking scheduler started (built-in PostgreSQL WhatsApp QR mode ready in Admin Panel)'
        );
      }
    }
    app.log.info(`LogiDesk backend listening on http://${env.HOST}:${env.PORT}`);
  } catch (err) {
    scheduler.stop();
    await baileysManager.shutdown().catch(() => {});
    app.log.error({ err }, 'Failed to start server');
    await prisma.$disconnect();
    process.exit(1);
  }
}

void start();
