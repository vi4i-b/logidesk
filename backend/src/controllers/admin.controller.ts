import type { FastifyReply, FastifyRequest } from 'fastify';
import { AdminService } from '../services/admin.service';
import { WhatsAppService } from '../services/whatsapp.service';
import { AppError, sendSuccess } from '../utils/apiResponse';
import {
  brokerIdParamsSchema,
  listBrokersQuerySchema,
  testWhatsAppSchema,
  updateBrokerStatusSchema,
} from '../validators/admin.schema';

export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly whatsappService: WhatsAppService
  ) {}

  listBrokers = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = listBrokersQuerySchema.parse(request.query);
    const result = await this.adminService.listBrokers(query);
    return sendSuccess(reply, result.items, 200, result.meta);
  };

  updateBrokerStatus = async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = brokerIdParamsSchema.parse(request.params);
    const { status } = updateBrokerStatusSchema.parse(request.body);
    const updated = await this.adminService.updateBrokerStatus(id, status, request.user!.id);
    return sendSuccess(reply, updated, 200);
  };

  getWhatsAppStatus = async (_request: FastifyRequest, reply: FastifyReply) => {
    return sendSuccess(reply, this.whatsappService.getAdminStatus(), 200);
  };

  connectWhatsApp = async (_request: FastifyRequest, reply: FastifyReply) => {
    const status = await this.whatsappService.connectBuiltIn();
    return sendSuccess(reply, status, 200);
  };

  disconnectWhatsApp = async (_request: FastifyRequest, reply: FastifyReply) => {
    const status = await this.whatsappService.disconnectBuiltIn();
    return sendSuccess(reply, status, 200);
  };

  sendTestWhatsApp = async (request: FastifyRequest, reply: FastifyReply) => {
    const input = testWhatsAppSchema.parse(request.body);
    const result = await this.whatsappService.sendTestMessage(
      input.phone,
      input.message ?? undefined
    );
    if (!result.sent) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        result.error_reason || 'Test WhatsApp mesajı göndərilə bilmədi.'
      );
    }
    return sendSuccess(
      reply,
      {
        sent: true,
        provider: result.provider,
        phone: input.phone,
      },
      200
    );
  };
}
