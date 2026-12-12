import type { PrismaClient, track_schedule } from '@prisma/client';
import { env } from '../config/env';
import { WhatsAppService } from '../services/whatsapp.service';
import { generateLocationToken } from '../utils/crypto';
import { getBakuClock } from '../utils/date';
import { PublicAppUrlStore } from '../utils/publicOrigin';

const LOCATION_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

export class TrackingScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private hasLoggedUnconfiguredWarning = false;
  private readonly dispatchedKeys = new Set<string>();

  constructor(
    private readonly db: PrismaClient,
    private readonly whatsappService = new WhatsAppService(),
    private readonly publicOriginStore?: PublicAppUrlStore
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runTick();
    }, 60_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runTick(now = new Date()): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      const { dateIso, hour, minute } = getBakuClock(now);

      // Dispatch window: 10:00 (ONCE_DAILY & TWICE_DAILY) or 18:00 (TWICE_DAILY) Baku time
      let schedules: track_schedule[] | null = null;
      if (hour === 10 && minute < 15) {
        schedules = ['ONCE_DAILY', 'TWICE_DAILY'];
      } else if (hour === 18 && minute < 15) {
        schedules = ['TWICE_DAILY'];
      }

      if (!schedules) {
        return;
      }

      if (!this.whatsappService.isAutomatedConfigured()) {
        if (!this.hasLoggedUnconfiguredWarning) {
          this.hasLoggedUnconfiguredWarning = true;
          console.warn(
            `[TrackingScheduler] Avtomatik WhatsApp göndərişi dayandırılıb: WHATSAPP_PROVIDER="${env.WHATSAPP_PROVIDER}" üçün API açarları quraşdırılmayıb (greenapi, waha və ya cloud_api konfiqurasiya edin).`
          );
        }
        return;
      }

      // Prune previous-day keys from memory
      for (const key of this.dispatchedKeys) {
        if (!key.startsWith(`${dateIso}:`)) {
          this.dispatchedKeys.delete(key);
        }
      }

      const slotStart = new Date(`${dateIso}T${String(hour).padStart(2, '0')}:00:00+04:00`);

      const candidateTrips = await this.db.trip.findMany({
        where: {
          status: { in: ['LOADING', 'CUSTOMS', 'IN_TRANSIT', 'UNLOADING'] },
          track_schedule: { in: schedules },
          driver: { driver_type: 'EXTERNAL' },
          broker: { status: 'ACTIVE' },
        },
        select: {
          id: true,
          origin: true,
          destination: true,
          driver: {
            select: {
              phone: true,
            },
          },
          broker: {
            select: {
              full_name: true,
              company_name: true,
            },
          },
          location_tokens: {
            where: {
              created_at: { gte: slotStart },
            },
            take: 1,
            select: { id: true },
          },
        },
      });

      for (const trip of candidateTrips) {
        const dedupKey = `${dateIso}:${hour}:${trip.id}`;
        if (this.dispatchedKeys.has(dedupKey) || trip.location_tokens.length > 0) {
          this.dispatchedKeys.add(dedupKey);
          continue;
        }

        const token = generateLocationToken();
        const expiresAt = new Date(now.getTime() + LOCATION_TOKEN_TTL_MS);

        const createdToken = await this.db.locationToken.create({
          data: {
            trip_id: trip.id,
            token,
            expires_at: expiresAt,
            is_used: false,
          },
          select: { id: true },
        });

        const originShort = trip.origin.split(',')[0].trim();
        const destShort = trip.destination.split(',')[0].trim();
        const baseUrl = this.publicOriginStore
          ? await this.publicOriginStore.resolve()
          : env.publicAppUrl;
        const trackingUrl = `${baseUrl}/loc/${token}`;
        const brokerName = trip.broker.company_name || trip.broker.full_name;

        const sent = await this.whatsappService.sendLocationRequest({
          phone: trip.driver.phone,
          routeLabel: `${originShort} – ${destShort}`,
          trackingUrl,
          brokerName,
        });

        if (sent) {
          this.dispatchedKeys.add(dedupKey);
        } else {
          // Delete undelivered token so the scheduler can retry within the dispatch window
          await this.db.locationToken.delete({ where: { id: createdToken.id } }).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[TrackingScheduler] Tick error:', err);
    } finally {
      this.isRunning = false;
    }
  }
}
