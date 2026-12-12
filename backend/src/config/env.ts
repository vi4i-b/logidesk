import 'dotenv/config';
import { z } from 'zod';

const isTestEnv = process.env.NODE_ENV === 'test';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    DATABASE_URL: z
      .string()
      .default(isTestEnv ? 'postgresql://test:test@localhost:5432/logidesk_test' : ''),
    JWT_ACCESS_SECRET: z
      .string()
      .default(isTestEnv ? 'test-access-secret-key-minimum-32-chars' : ''),
    JWT_REFRESH_SECRET: z
      .string()
      .optional()
      .default(isTestEnv ? 'test-refresh-secret-key-minimum-32-chars' : ''),
    JWT_ACCESS_EXPIRES_IN_SEC: z.coerce.number().int().min(60).default(1800),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(200),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(3).default(25),
    PUBLIC_APP_URL: z.string().trim().default('http://localhost:8080'),
    FILE_URL_TTL_SEC: z.coerce.number().int().min(60).max(86400).default(3600),
    ENABLE_TRACKING_CRON: z
      .enum(['true', 'false'])
      .default(isTestEnv ? 'false' : 'true'),
    WHATSAPP_PROVIDER: z.enum(['log', 'baileys', 'greenapi', 'cloud_api', 'waha']).default('log'),
    WHATSAPP_CLOUD_TOKEN: z.string().optional(),
    WHATSAPP_CLOUD_PHONE_NUMBER_ID: z.string().optional(),
    GREEN_API_URL: z.string().optional(),
    GREEN_API_INSTANCE_ID: z.string().optional(),
    GREEN_API_TOKEN: z.string().optional(),
    WAHA_API_URL: z.string().optional(),
    WAHA_API_KEY: z.string().optional(),
    WAHA_SESSION: z.string().default('default'),
    S3_ENDPOINT: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('auto'),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'test') {
      if (!data.DATABASE_URL.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'DATABASE_URL is required in development and production environments.',
        });
      }
      if (data.JWT_ACCESS_SECRET.trim().length < 16) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be at least 16 characters.',
        });
      }
      if (
        data.JWT_REFRESH_SECRET.trim().length > 0 &&
        data.JWT_REFRESH_SECRET.trim().length < 16
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_REFRESH_SECRET must be at least 16 characters when set.',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const env = {
  ...parsed.data,
  publicAppUrl: parsed.data.PUBLIC_APP_URL.replace(/\/+$/, ''),
  isPublicAppUrlExplicit:
    Boolean(process.env.PUBLIC_APP_URL?.trim()) &&
    !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(parsed.data.PUBLIC_APP_URL.trim()),
  isS3Configured: Boolean(
    parsed.data.S3_ENDPOINT?.trim() &&
      parsed.data.S3_BUCKET?.trim() &&
      parsed.data.S3_ACCESS_KEY_ID?.trim() &&
      parsed.data.S3_SECRET_ACCESS_KEY?.trim()
  ),
  corsOrigins: parsed.data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};
