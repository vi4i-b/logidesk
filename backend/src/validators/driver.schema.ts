import { z } from 'zod';
import {
  emptyToUndefined,
  optionalNullableText,
  paginationQuerySchema,
  phoneSchema,
  uuidParamSchema,
} from './common.schema';

export const listDriversQuerySchema = paginationQuerySchema.extend({
  type: emptyToUndefined(z.enum(['OWN', 'EXTERNAL'])),
  reliability: emptyToUndefined(z.enum(['HIGH', 'MEDIUM', 'LOW'])),
  search: emptyToUndefined(z.string().trim().max(100)),
});

export const driverIdParamsSchema = z.object({
  id: uuidParamSchema,
});

export const driverDocParamsSchema = z.object({
  id: uuidParamSchema,
  docId: uuidParamSchema,
});

export const createDriverSchema = z.object({
  full_name: z.string().trim().min(2, 'Sürücü adı minimum 2 simvol olmalıdır.').max(150),
  phone: phoneSchema,
  driver_type: z.enum(['OWN', 'EXTERNAL']),
  reliability_tier: z.enum(['HIGH', 'MEDIUM', 'LOW']).optional().default('MEDIUM'),
  truck_plate: z.string().trim().min(2, 'Dartıcı nömrəsi tələb olunur.').max(32),
  trailer_plate: z
    .preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? '—' : val),
      z.string().trim().min(1, 'Qoşqu nömrəsi tələb olunur.').max(32)
    )
    .optional()
    .default('—'),
  truck_type: z.string().trim().min(2, 'Nəqliyyat növü tələb olunur.').max(100),
  passport_no: optionalNullableText(64),
  license_no: optionalNullableText(64),
  notes: optionalNullableText(2000),
});

export const updateDriverSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Sürücü adı minimum 2 simvol olmalıdır.').max(150).optional(),
    phone: phoneSchema.optional(),
    driver_type: z.enum(['OWN', 'EXTERNAL']).optional(),
    reliability_tier: z.enum(['HIGH', 'MEDIUM', 'LOW']).optional(),
    truck_plate: z.string().trim().min(2, 'Dartıcı nömrəsi tələb olunur.').max(32).optional(),
    trailer_plate: z
      .preprocess(
        (val) => (typeof val === 'string' && val.trim() === '' ? '—' : val),
        z.string().trim().min(1, 'Qoşqu nömrəsi tələb olunur.').max(32)
      )
      .optional(),
    truck_type: z.string().trim().min(2, 'Nəqliyyat növü tələb olunur.').max(100).optional(),
    passport_no: optionalNullableText(64),
    license_no: optionalNullableText(64),
    notes: optionalNullableText(2000),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Yeniləmək üçün ən azı bir sahə göndərin.',
  });

export type ListDriversQuery = z.infer<typeof listDriversQuerySchema>;
export type CreateDriverInput = z.infer<typeof createDriverSchema>;
export type UpdateDriverInput = z.infer<typeof updateDriverSchema>;
