import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../utils/apiResponse';
import { extensionFromMime, type UploadedFileData } from '../utils/multipart';
import type {
  CreateDriverInput,
  ListDriversQuery,
  UpdateDriverInput,
} from '../validators/driver.schema';
import { StorageService } from './storage.service';

export const DRIVER_SELECT = {
  id: true,
  full_name: true,
  phone: true,
  driver_type: true,
  reliability_tier: true,
  truck_plate: true,
  trailer_plate: true,
  truck_type: true,
  passport_no: true,
  license_no: true,
  notes: true,
  created_at: true,
  _count: {
    select: {
      documents: true,
    },
  },
} as const;

export type DriverWithDocCount = Prisma.DriverGetPayload<{ select: typeof DRIVER_SELECT }>;

export function serializeDriver(driver: DriverWithDocCount) {
  const { _count, ...rest } = driver;
  return {
    ...rest,
    docs_count: _count.documents,
  };
}

export class DriverService {
  private readonly storageService: StorageService;

  constructor(
    private readonly db: PrismaClient,
    storageService?: StorageService
  ) {
    this.storageService = storageService ?? new StorageService(db);
  }

  async listDrivers(brokerId: string, query: ListDriversQuery) {
    const { page, limit, type, reliability, search } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.DriverWhereInput = {
      broker_id: brokerId,
      ...(type ? { driver_type: type } : {}),
      ...(reliability ? { reliability_tier: reliability } : {}),
      ...(search
        ? {
            OR: [
              { full_name: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
              { truck_plate: { contains: search, mode: 'insensitive' } },
              { trailer_plate: { contains: search, mode: 'insensitive' } },
              { truck_type: { contains: search, mode: 'insensitive' } },
              { passport_no: { contains: search, mode: 'insensitive' } },
              { license_no: { contains: search, mode: 'insensitive' } },
              { notes: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.db.$transaction([
      this.db.driver.findMany({
        where,
        select: DRIVER_SELECT,
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.db.driver.count({ where }),
    ]);

    return {
      items: items.map(serializeDriver),
      meta: {
        page,
        limit,
        total,
      },
    };
  }

  async getDriverById(brokerId: string, driverId: string) {
    const driver = await this.db.driver.findFirst({
      where: { id: driverId, broker_id: brokerId },
      select: DRIVER_SELECT,
    });

    if (!driver) {
      throw new AppError(404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }

    return serializeDriver(driver);
  }

  async createDriver(brokerId: string, input: CreateDriverInput) {
    const created = await this.db.driver.create({
      data: {
        broker_id: brokerId,
        full_name: input.full_name,
        phone: input.phone,
        driver_type: input.driver_type,
        reliability_tier: input.reliability_tier ?? 'MEDIUM',
        truck_plate: input.truck_plate,
        trailer_plate: input.trailer_plate,
        truck_type: input.truck_type,
        passport_no: input.passport_no ?? null,
        license_no: input.license_no ?? null,
        notes: input.notes ?? null,
      },
      select: DRIVER_SELECT,
    });

    return serializeDriver(created);
  }

  async updateDriver(brokerId: string, driverId: string, input: UpdateDriverInput) {
    const updated = await this.db.$transaction(async (tx) => {
      const existing = await tx.driver.findFirst({
        where: { id: driverId, broker_id: brokerId },
        select: { id: true },
      });

      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', 'Sürücü tapılmadı.');
      }

      return tx.driver.update({
        where: { id: existing.id },
        data: {
          ...(input.full_name !== undefined ? { full_name: input.full_name } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.driver_type !== undefined ? { driver_type: input.driver_type } : {}),
          ...(input.reliability_tier !== undefined
            ? { reliability_tier: input.reliability_tier }
            : {}),
          ...(input.truck_plate !== undefined ? { truck_plate: input.truck_plate } : {}),
          ...(input.trailer_plate !== undefined ? { trailer_plate: input.trailer_plate } : {}),
          ...(input.truck_type !== undefined ? { truck_type: input.truck_type } : {}),
          ...(input.passport_no !== undefined ? { passport_no: input.passport_no } : {}),
          ...(input.license_no !== undefined ? { license_no: input.license_no } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
        select: DRIVER_SELECT,
      });
    });

    return serializeDriver(updated);
  }

  async deleteDriver(brokerId: string, driverId: string) {
    const docs = await this.db.driverDocument.findMany({
      where: { driver_id: driverId, broker_id: brokerId },
      select: { file_key: true },
    });

    const result = await this.db.driver.deleteMany({
      where: { id: driverId, broker_id: brokerId },
    });

    if (result.count === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }

    await Promise.all(docs.map((doc) => this.storageService.deleteFile(doc.file_key)));

    return { deleted: true };
  }

  private async assertDriverOwnership(brokerId: string, driverId: string) {
    const driver = await this.db.driver.findFirst({
      where: { id: driverId, broker_id: brokerId },
      select: { id: true },
    });
    if (!driver) {
      throw new AppError(404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }
    return driver;
  }

  async listDocuments(brokerId: string, driverId: string) {
    await this.assertDriverOwnership(brokerId, driverId);

    const docs = await this.db.driverDocument.findMany({
      where: { driver_id: driverId, broker_id: brokerId },
      orderBy: { uploaded_at: 'desc' },
    });

    return Promise.all(
      docs.map(async (doc) => ({
        id: doc.id,
        url: await this.storageService.getSignedReadUrl(doc.file_key),
        file_name: doc.file_name,
        mime_type: doc.mime_type,
        file_size_kb: doc.file_size_kb,
        uploaded_at: doc.uploaded_at,
      }))
    );
  }

  async uploadDocuments(brokerId: string, driverId: string, files: UploadedFileData[]) {
    await this.assertDriverOwnership(brokerId, driverId);

    const uploadedKeys: string[] = [];
    const payloads: Array<{
      key: string;
      fileName: string;
      mimeType: string;
      fileSizeKb: number;
    }> = [];

    try {
      for (const file of files) {
        const ext = extensionFromMime(file.mimeType, file.filename);
        const key = `drivers/${brokerId}/${driverId}/${crypto.randomUUID()}.${ext}`;
        await this.storageService.uploadFile({
          key,
          buffer: file.buffer,
          contentType: file.mimeType,
        });
        uploadedKeys.push(key);
        payloads.push({
          key,
          fileName: file.filename,
          mimeType: file.mimeType,
          fileSizeKb: Math.max(1, Math.round(file.sizeBytes / 1024)),
        });
      }

      const createdRecords = await this.db.$transaction(
        payloads.map((item) =>
          this.db.driverDocument.create({
            data: {
              broker_id: brokerId,
              driver_id: driverId,
              file_key: item.key,
              file_name: item.fileName,
              mime_type: item.mimeType,
              file_size_kb: item.fileSizeKb,
            },
          })
        )
      );

      return Promise.all(
        createdRecords.map(async (doc) => ({
          id: doc.id,
          url: await this.storageService.getSignedReadUrl(doc.file_key),
          file_name: doc.file_name,
          mime_type: doc.mime_type,
          file_size_kb: doc.file_size_kb,
          uploaded_at: doc.uploaded_at,
        }))
      );
    } catch (err) {
      await Promise.all(uploadedKeys.map((k) => this.storageService.deleteFile(k)));
      throw err;
    }
  }

  async deleteDocument(brokerId: string, driverId: string, docId: string) {
    const doc = await this.db.driverDocument.findFirst({
      where: {
        id: docId,
        driver_id: driverId,
        broker_id: brokerId,
      },
      select: { id: true, file_key: true },
    });

    if (!doc) {
      throw new AppError(404, 'NOT_FOUND', 'Sənəd tapılmadı.');
    }

    await this.db.driverDocument.deleteMany({
      where: {
        id: doc.id,
        driver_id: driverId,
        broker_id: brokerId,
      },
    });

    await this.storageService.deleteFile(doc.file_key);

    return { deleted: true };
  }
}
