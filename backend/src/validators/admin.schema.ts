import { z } from 'zod';
import {
  emptyToUndefined,
  optionalNullableText,
  paginationQuerySchema,
  phoneSchema,
  uuidParamSchema,
} from './common.schema';

export const listBrokersQuerySchema = paginationQuerySchema.extend({
  status: emptyToUndefined(z.enum(['PENDING_APPROVAL', 'ACTIVE', 'SUSPENDED'])),
  search: emptyToUndefined(z.string().trim().max(100)),
});

export const brokerIdParamsSchema = z.object({
  id: uuidParamSchema,
});

export const updateBrokerStatusSchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'SUSPENDED']),
});

export const testWhatsAppSchema = z.object({
  phone: phoneSchema,
  message: optionalNullableText(500),
});

export type ListBrokersQuery = z.infer<typeof listBrokersQuerySchema>;
export type UpdateBrokerStatusInput = z.infer<typeof updateBrokerStatusSchema>;
export type TestWhatsAppInput = z.infer<typeof testWhatsAppSchema>;
