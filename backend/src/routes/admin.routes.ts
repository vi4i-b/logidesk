import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AdminController } from '../controllers/admin.controller';
import { requireAdmin } from '../middlewares/role.middleware';

export function registerAdminRoutes(
  app: FastifyInstance,
  controller: AdminController,
  authenticate: preHandlerHookHandler
) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireAdmin);

  app.get('/brokers', controller.listBrokers);
  app.patch('/brokers/:id/status', controller.updateBrokerStatus);

  // Built-in WhatsApp QR Connection & Test Controls
  app.get('/whatsapp/status', controller.getWhatsAppStatus);
  app.post('/whatsapp/connect', controller.connectWhatsApp);
  app.post('/whatsapp/disconnect', controller.disconnectWhatsApp);
  app.post('/whatsapp/test', controller.sendTestWhatsApp);
}
