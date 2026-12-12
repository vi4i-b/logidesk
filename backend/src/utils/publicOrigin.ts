import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env';

const SYSTEM_SESSION_ID = '__system__';
const PUBLIC_URL_KEY = 'public_app_url';

function isNonLocalHttpOrigin(value?: string | null): value is string {
  if (!value) return false;
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+$/i.test(trimmed)) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1|backend|0\.0\.0\.0)(:\d+)?$/i.test(trimmed)) {
    return false;
  }
  return true;
}

export class PublicAppUrlStore {
  private detectedOrigin: string | null = null;
  private loadedFromDb = false;

  constructor(private readonly db: PrismaClient) {}

  recordObservedOrigin(origin?: string | null): void {
    if (env.isPublicAppUrlExplicit) return;
    if (!isNonLocalHttpOrigin(origin)) return;

    const normalized = origin.trim().replace(/\/+$/, '');
    if (this.detectedOrigin === normalized) return;
    this.detectedOrigin = normalized;
    this.loadedFromDb = true;

    if (this.db.whatsAppSessionEntry) {
      void this.db.whatsAppSessionEntry
        .upsert({
          where: {
            session_id_key: {
              session_id: SYSTEM_SESSION_ID,
              key: PUBLIC_URL_KEY,
            },
          },
          create: {
            session_id: SYSTEM_SESSION_ID,
            key: PUBLIC_URL_KEY,
            value: normalized,
          },
          update: {
            value: normalized,
          },
        })
        .catch(() => {});
    }
  }

  async resolve(requestOrigin?: string): Promise<string> {
    if (env.isPublicAppUrlExplicit) {
      return env.publicAppUrl;
    }

    if (isNonLocalHttpOrigin(requestOrigin)) {
      this.recordObservedOrigin(requestOrigin);
      return requestOrigin.trim().replace(/\/+$/, '');
    }

    if (this.detectedOrigin) {
      return this.detectedOrigin;
    }

    if (!this.loadedFromDb && this.db.whatsAppSessionEntry) {
      this.loadedFromDb = true;
      try {
        const saved = await this.db.whatsAppSessionEntry.findUnique({
          where: {
            session_id_key: {
              session_id: SYSTEM_SESSION_ID,
              key: PUBLIC_URL_KEY,
            },
          },
          select: { value: true },
        });
        if (saved && isNonLocalHttpOrigin(saved.value)) {
          this.detectedOrigin = saved.value;
          return saved.value;
        }
      } catch {
        // Ignore DB read issues
      }
    }

    return (requestOrigin || env.publicAppUrl).replace(/\/+$/, '');
  }
}
