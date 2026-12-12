import crypto from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { AppError } from '../utils/apiResponse';
import { generateLocationToken } from '../utils/crypto';
import { formatDateOnly, parseDateOnlyToUtc, roundMoney } from '../utils/date';
import { extensionFromMime, type UploadedFileData } from '../utils/multipart';
import { serializePayment, serializeTripLocation } from '../utils/serializers';
import type {
  CreateTripInput,
  ListTripsQuery,
  UpdateTripStatusInput,
} from '../validators/trip.schema';
import { DRIVER_SELECT, serializeDriver } from './driver.service';
import { StorageService } from './storage.service';
import { WhatsAppService } from './whatsapp.service';

const LOCATION_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

export class TripService {
  private readonly storageService: StorageService;
  private readonly whatsappService: WhatsAppService;

  constructor(
    private readonly db: PrismaClient,
    storageService?: StorageService,
    whatsappService?: WhatsAppService
  ) {
    this.storageService = storageService ?? new StorageService(db);
    this.whatsappService = whatsappService ?? new WhatsAppService();
  }

  private async serializeTripSummary(
    trip: any,
    payments: Array<{ direction: string; amount: Prisma.Decimal | number; currency: string }>,
    latestLocation: any | null,
    activeToken: string | null
  ) {
    const clientPrice = Number(trip.client_price);
    const driverPrice = Number(trip.driver_price);

    const clientPaid = roundMoney(
      payments
        .filter((p) => p.direction === 'INCOMING_CLIENT' && p.currency === trip.client_currency)
        .reduce((acc, p) => acc + Number(p.amount), 0)
    );
    const driverPaid = roundMoney(
      payments
        .filter((p) => p.direction === 'OUTGOING_DRIVER' && p.currency === trip.driver_currency)
        .reduce((acc, p) => acc + Number(p.amount), 0)
    );

    const netMargin =
      trip.client_currency === trip.driver_currency ? roundMoney(clientPrice - driverPrice) : null;

    const cmrUrl = trip.cmr_file_key
      ? await this.storageService.resolveMaybeStoredUrl(trip.cmr_file_key)
      : null;

    return {
      id: trip.id,
      trip_code: trip.trip_code,
      client_id: trip.client_id,
      client_name: trip.client.display_name,
      driver_id: trip.driver_id,
      driver_name: trip.driver.full_name,
      driver_phone: trip.driver.phone,
      driver_type: trip.driver.driver_type,
      driver_reliability: trip.driver.reliability_tier ?? 'MEDIUM',
      truck_plate: trip.driver.truck_plate,
      trailer_plate: trip.driver.trailer_plate,
      origin: trip.origin,
      destination: trip.destination,
      cargo_desc: trip.cargo_desc,
      weight_tons: Number(trip.weight_tons),
      client_price: clientPrice,
      client_currency: trip.client_currency,
      driver_price: driverPrice,
      driver_currency: trip.driver_currency,
      client_paid_amount: clientPaid,
      driver_paid_amount: driverPaid,
      net_margin: netMargin,
      status: trip.status,
      cmr_status: trip.cmr_status,
      cmr_url: cmrUrl,
      track_schedule: trip.track_schedule,
      payment_due_date: formatDateOnly(trip.payment_due_date),
      active_location_token: activeToken,
      latest_location: latestLocation ? serializeTripLocation(latestLocation) : null,
      created_at: trip.created_at,
    };
  }

  private async generateNextTripCode(brokerId: string): Promise<string> {
    const year = new Date().getUTCFullYear();
    const prefix = `LD-${year}-`;

    const existingCodes = await this.db.trip.findMany({
      where: {
        broker_id: brokerId,
        trip_code: { startsWith: prefix },
      },
      select: { trip_code: true },
    });

    let maxSeq = 100;
    for (const row of existingCodes) {
      const suffix = row.trip_code.slice(prefix.length);
      const parsed = Number.parseInt(suffix, 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }

    const nextSeq = maxSeq + 1;
    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }

  async listTrips(brokerId: string, query: ListTripsQuery) {
    const { page, limit, status, cmr_status, driver_type, search } = query;
    const skip = (page - 1) * limit;
    const now = new Date();

    const where: Prisma.TripWhereInput = {
      broker_id: brokerId,
      ...(status ? { status } : {}),
      ...(cmr_status ? { cmr_status } : {}),
      ...(driver_type ? { driver: { driver_type } } : {}),
      ...(search
        ? {
            OR: [
              { trip_code: { contains: search, mode: 'insensitive' } },
              { origin: { contains: search, mode: 'insensitive' } },
              { destination: { contains: search, mode: 'insensitive' } },
              { cargo_desc: { contains: search, mode: 'insensitive' } },
              { client: { display_name: { contains: search, mode: 'insensitive' } } },
              { driver: { full_name: { contains: search, mode: 'insensitive' } } },
              { driver: { truck_plate: { contains: search, mode: 'insensitive' } } },
              { driver: { trailer_plate: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [trips, total] = await this.db.$transaction([
      this.db.trip.findMany({
        where,
        include: {
          client: { select: { id: true, display_name: true } },
          driver: {
            select: {
              id: true,
              full_name: true,
              phone: true,
              driver_type: true,
              reliability_tier: true,
              truck_plate: true,
              trailer_plate: true,
            },
          },
          payments: {
            select: {
              direction: true,
              amount: true,
              currency: true,
            },
          },
          locations: {
            orderBy: { created_at: 'desc' },
            take: 1,
          },
          location_tokens: {
            where: { expires_at: { gt: now } },
            orderBy: { created_at: 'desc' },
            take: 1,
            select: { token: true },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.db.trip.count({ where }),
    ]);

    const items = await Promise.all(
      trips.map((t) =>
        this.serializeTripSummary(
          t,
          t.payments,
          t.locations[0] ?? null,
          t.location_tokens[0]?.token ?? null
        )
      )
    );

    return {
      items,
      meta: {
        page,
        limit,
        total,
      },
    };
  }

  async createTrip(brokerId: string, input: CreateTripInput) {
    const [client, driver] = await Promise.all([
      this.db.client.findFirst({
        where: { id: input.client_id, broker_id: brokerId },
        select: { id: true, display_name: true },
      }),
      this.db.driver.findFirst({
        where: { id: input.driver_id, broker_id: brokerId },
        select: {
          id: true,
          full_name: true,
          phone: true,
          driver_type: true,
          reliability_tier: true,
          truck_plate: true,
          trailer_plate: true,
        },
      }),
    ]);

    if (!client || !driver) {
      throw new AppError(404, 'NOT_FOUND', 'Seçilmiş yük yiyəsi və ya sürücü tapılmadı.');
    }

    // Core Business Rule (§1.2 & §5.1): OWN driver always forces track_schedule = 'NONE'
    const effectiveSchedule = driver.driver_type === 'OWN' ? 'NONE' : input.track_schedule;
    const dueDate = parseDateOnlyToUtc(input.payment_due_date);

    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const tripCode = await this.generateNextTripCode(brokerId);
      const shouldIssueToken = driver.driver_type === 'EXTERNAL';
      const initialToken = shouldIssueToken ? generateLocationToken() : null;
      const tokenExpiresAt = new Date(Date.now() + LOCATION_TOKEN_TTL_MS);

      try {
        const created = await this.db.$transaction(async (tx) => {
          const trip = await tx.trip.create({
            data: {
              broker_id: brokerId,
              trip_code: tripCode,
              client_id: client.id,
              driver_id: driver.id,
              origin: input.origin,
              destination: input.destination,
              cargo_desc: input.cargo_desc,
              weight_tons: input.weight_tons,
              client_price: input.client_price,
              client_currency: input.client_currency,
              driver_price: input.driver_price,
              driver_currency: input.driver_currency,
              status: 'LOADING',
              cmr_status: 'PENDING',
              track_schedule: effectiveSchedule,
              payment_due_date: dueDate,
            },
            include: {
              client: { select: { id: true, display_name: true } },
              driver: {
                select: {
                  id: true,
                  full_name: true,
                  phone: true,
                  driver_type: true,
                  reliability_tier: true,
                  truck_plate: true,
                  trailer_plate: true,
                },
              },
            },
          });

          if (initialToken) {
            await tx.locationToken.create({
              data: {
                trip_id: trip.id,
                token: initialToken,
                expires_at: tokenExpiresAt,
                is_used: false,
              },
            });
          }

          return trip;
        });

        return this.serializeTripSummary(created, [], null, initialToken);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          lastErr = err;
          continue;
        }
        throw err;
      }
    }

    throw lastErr;
  }

  async getTripById(brokerId: string, tripId: string) {
    const now = new Date();
    const trip = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      include: {
        client: {
          select: {
            id: true,
            display_name: true,
            phone: true,
            notes: true,
            created_at: true,
          },
        },
        driver: {
          select: DRIVER_SELECT,
        },
        payments: {
          orderBy: [{ paid_at: 'desc' }, { created_at: 'desc' }],
        },
        locations: {
          orderBy: { created_at: 'desc' },
        },
        location_tokens: {
          where: { expires_at: { gt: now } },
          orderBy: { created_at: 'desc' },
          take: 1,
          select: { token: true },
        },
      },
    });

    if (!trip) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const summary = await this.serializeTripSummary(
      trip,
      trip.payments,
      trip.locations[0] ?? null,
      trip.location_tokens[0]?.token ?? null
    );

    const tripMeta = {
      trip_code: trip.trip_code,
      origin: trip.origin,
      destination: trip.destination,
      client_name: trip.client.display_name,
      driver_name: trip.driver.full_name,
    };

    return {
      ...summary,
      driver: serializeDriver(trip.driver),
      client: trip.client,
      payments: trip.payments.map((p) => serializePayment(p, tripMeta)),
      locations: trip.locations.map(serializeTripLocation),
      whatsapp_automated: this.whatsappService.isAutomatedConfigured(),
      whatsapp_provider: this.whatsappService.getActiveProviderName(),
    };
  }

  async updateTripStatus(brokerId: string, tripId: string, input: UpdateTripStatusInput) {
    const now = new Date();
    const existing = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const updated = await this.db.trip.update({
      where: { id: existing.id },
      data: { status: input.status },
      include: {
        client: { select: { id: true, display_name: true } },
        driver: {
          select: {
            id: true,
            full_name: true,
            phone: true,
            driver_type: true,
            reliability_tier: true,
            truck_plate: true,
            trailer_plate: true,
          },
        },
        payments: {
          select: {
            direction: true,
            amount: true,
            currency: true,
          },
        },
        locations: {
          orderBy: { created_at: 'desc' },
          take: 1,
        },
        location_tokens: {
          where: { expires_at: { gt: now } },
          orderBy: { created_at: 'desc' },
          take: 1,
          select: { token: true },
        },
      },
    });

    return this.serializeTripSummary(
      updated,
      updated.payments,
      updated.locations[0] ?? null,
      updated.location_tokens[0]?.token ?? null
    );
  }

  async uploadCmr(brokerId: string, tripId: string, file: UploadedFileData) {
    const existing = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      select: { id: true, cmr_file_key: true },
    });

    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const ext = extensionFromMime(file.mimeType, file.filename);
    const key = `cmr/${brokerId}/${tripId}/${crypto.randomUUID()}.${ext}`;

    await this.storageService.uploadFile({
      key,
      buffer: file.buffer,
      contentType: file.mimeType,
    });

    try {
      await this.db.trip.update({
        where: { id: existing.id },
        data: {
          cmr_status: 'RECEIVED',
          cmr_file_key: key,
        },
      });
    } catch (err) {
      await this.storageService.deleteFile(key);
      throw err;
    }

    if (existing.cmr_file_key && existing.cmr_file_key !== key) {
      await this.storageService.deleteFile(existing.cmr_file_key);
    }

    const cmrUrl = await this.storageService.getSignedReadUrl(key);
    return {
      trip_id: existing.id,
      cmr_status: 'RECEIVED' as const,
      cmr_url: cmrUrl,
    };
  }

  async getZayavkaData(brokerId: string, tripId: string) {
    const trip = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      select: {
        trip_code: true,
        origin: true,
        destination: true,
        cargo_desc: true,
        weight_tons: true,
        driver_price: true,
        driver_currency: true,
        created_at: true,
        broker: {
          select: {
            full_name: true,
            company_name: true,
            phone: true,
            stamp_image_url: true,
          },
        },
        driver: {
          select: {
            full_name: true,
            phone: true,
            truck_plate: true,
            trailer_plate: true,
            truck_type: true,
            passport_no: true,
            license_no: true,
          },
        },
      },
    });

    if (!trip) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const stampImageUrl = await this.storageService.resolveMaybeStoredUrl(
      trip.broker.stamp_image_url
    );

    // Privacy Rule (§5.4): Strictly NO client details, client_price, or net_margin
    return {
      trip_code: trip.trip_code,
      date: formatDateOnly(trip.created_at),
      origin: trip.origin,
      destination: trip.destination,
      cargo_desc: trip.cargo_desc,
      weight_tons: Number(trip.weight_tons),
      driver_price: Number(trip.driver_price),
      driver_currency: trip.driver_currency,
      broker: {
        full_name: trip.broker.full_name,
        company_name: trip.broker.company_name,
        phone: trip.broker.phone,
        stamp_image_url: stampImageUrl,
      },
      driver: {
        full_name: trip.driver.full_name,
        phone: trip.driver.phone,
        truck_plate: trip.driver.truck_plate,
        trailer_plate: trip.driver.trailer_plate,
        truck_type: trip.driver.truck_type,
        passport_no: trip.driver.passport_no,
        license_no: trip.driver.license_no,
      },
    };
  }

  async requestLocation(brokerId: string, tripId: string, requestOrigin?: string) {
    const trip = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      select: {
        id: true,
        origin: true,
        destination: true,
        driver: {
          select: {
            phone: true,
            driver_type: true,
          },
        },
        broker: {
          select: {
            full_name: true,
            company_name: true,
          },
        },
      },
    });

    if (!trip) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    if (trip.driver.driver_type === 'OWN') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Şəxsi sürücülərə avtomatik WhatsApp lokasiya sorğusu göndərilmir.'
      );
    }

    const token = generateLocationToken();
    const expiresAt = new Date(Date.now() + LOCATION_TOKEN_TTL_MS);

    await this.db.locationToken.create({
      data: {
        trip_id: trip.id,
        token,
        expires_at: expiresAt,
        is_used: false,
      },
    });

    const originShort = trip.origin.split(',')[0].trim();
    const destShort = trip.destination.split(',')[0].trim();
    const baseAppUrl = env.isPublicAppUrlExplicit
      ? env.publicAppUrl
      : (requestOrigin || env.publicAppUrl).replace(/\/+$/, '');
    const trackingUrl = `${baseAppUrl}/loc/${token}`;
    const brokerName = trip.broker.company_name || trip.broker.full_name;

    const delivery = await this.whatsappService.sendLocationRequestDetailed({
      phone: trip.driver.phone,
      routeLabel: `${originShort} – ${destShort}`,
      trackingUrl,
      brokerName,
    });

    return {
      whatsapp_sent: delivery.sent,
      delivery_mode: delivery.delivery_mode,
      provider: delivery.provider,
      expires_at: expiresAt.toISOString(),
      token,
      tracking_url: delivery.tracking_url,
      whatsapp_message: delivery.whatsapp_message,
      whatsapp_direct_url: delivery.whatsapp_direct_url,
      ...(delivery.error_reason ? { error_reason: delivery.error_reason } : {}),
    };
  }

  async listLocations(brokerId: string, tripId: string) {
    const trip = await this.db.trip.findFirst({
      where: { id: tripId, broker_id: brokerId },
      select: { id: true },
    });

    if (!trip) {
      throw new AppError(404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const locations = await this.db.tripLocation.findMany({
      where: { trip_id: trip.id },
      orderBy: { created_at: 'desc' },
    });

    return locations.map(serializeTripLocation);
  }
}
