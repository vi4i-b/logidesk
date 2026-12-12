import { z } from 'zod';
import { optionalNullableText } from './common.schema';

export const tokenParamsSchema = z.object({
  token: z
    .string()
    .trim()
    .min(4, 'Keçid tokeni etibarsızdır.')
    .max(64, 'Keçid tokeni etibarsızdır.'),
});

export const submitLocationSchema = z
  .discriminatedUnion('source', [
    z.object({
      source: z.literal('GPS'),
      latitude: z.coerce.number().min(-90).max(90),
      longitude: z.coerce.number().min(-180).max(180),
    }),
    z.object({
      source: z.literal('FALLBACK_BUTTON'),
      fallback_status: z.enum(['CUSTOMS', 'IN_TRANSIT', 'UNLOADING', 'PROBLEM']),
      is_problem: z.boolean().optional(),
      note: optionalNullableText(500),
    }),
  ])
  .superRefine((data, ctx) => {
    if (data.source === 'GPS' && Math.abs(data.latitude) < 1e-6 && Math.abs(data.longitude) < 1e-6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['latitude'],
        message: 'Etibarlı GPS koordinatı alınmadı.',
      });
    }
  });

export type SubmitLocationInput = z.infer<typeof submitLocationSchema>;
