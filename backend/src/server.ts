import { env } from './config/env';
import { prisma } from './config/prisma';
import { buildApp } from './app';
import { TrackingScheduler } from './jobs/tracking.scheduler';
import { WhatsAppService } from './services/whatsapp.service';

async function start() {
  const app = await buildApp({ prisma });
  const scheduler = new TrackingScheduler(prisma);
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

  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    await app.listen({ host: env.HOST, port: env.PORT });
    if (env.ENABLE_TRACKING_CRON === 'true') {
      scheduler.start();
      const waService = new WhatsAppService();
      if (waService.isAutomatedConfigured()) {
        app.log.info(
          `Automated external-driver tracking scheduler started (WhatsApp provider: ${env.WHATSAPP_PROVIDER})`
        );
      } else {
        app.log.warn(
          `Tracking scheduler started, but WHATSAPP_PROVIDER="${env.WHATSAPP_PROVIDER}" has no automated API credentials configured. Manual wa.me direct links remain available; configure greenapi, waha, or cloud_api for automatic background delivery.`
        );
      }
    }
    app.log.info(`LogiDesk backend listening on http://${env.HOST}:${env.PORT}`);
  } catch (err) {
    scheduler.stop();
    app.log.error({ err }, 'Failed to start server');
    await prisma.$disconnect();
    process.exit(1);
  }
}

void start();
