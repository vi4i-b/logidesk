import { Prisma, type PrismaClient } from '@prisma/client';
import pino from 'pino';
import QRCode from 'qrcode';

export type BuiltInWhatsAppState = 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED';

export interface BuiltInWhatsAppStatus {
  state: BuiltInWhatsAppState;
  connected: boolean;
  phone_number: string | null;
  push_name: string | null;
  qr_data_url: string | null;
  qr_updated_at: string | null;
  last_error: string | null;
  updated_at: string;
}

export interface BuiltInWhatsAppSendResult {
  sent: boolean;
  error_reason?: string;
}

// Preserve genuine Node.js runtime ESM import() even when TypeScript compiles to CommonJS.
const dynamicImport = new Function('specifier', 'return import(specifier)') as <T>(
  specifier: string
) => Promise<T>;

type BaileysModule = {
  default?: any;
  makeWASocket?: any;
  BufferJSON: {
    replacer: (key: string, value: any) => any;
    reviver: (key: string, value: any) => any;
  };
  initAuthCreds: () => any;
  DisconnectReason: Record<string, number>;
  fetchLatestBaileysVersion: () => Promise<{ version: [number, number, number]; isLatest: boolean }>;
  Browsers: {
    ubuntu: (browser: string) => [string, string, string];
  };
  proto: any;
  makeCacheableSignalKeyStore: (keys: any, logger?: any) => any;
};

let cachedBaileysModule: Promise<BaileysModule> | null = null;

function loadBaileys(): Promise<BaileysModule> {
  if (!cachedBaileysModule) {
    cachedBaileysModule = dynamicImport<BaileysModule>('@whiskeysockets/baileys');
  }
  return cachedBaileysModule;
}

function extractPhoneFromJid(jid?: string | null): string | null {
  if (!jid) return null;
  const userPart = jid.split('@')[0]?.split(':')[0] || '';
  const digits = userPart.replace(/\D/g, '');
  return digits ? `+${digits}` : null;
}

export class BaileysWhatsAppManager {
  private readonly sessionId: string;
  private readonly logger = pino({ level: process.env.NODE_ENV === 'test' ? 'silent' : 'warn' });

  private sock: any = null;
  private state: BuiltInWhatsAppState = 'DISCONNECTED';
  private phoneNumber: string | null = null;
  private pushName: string | null = null;
  private qrDataUrl: string | null = null;
  private qrUpdatedAt: string | null = null;
  private lastError: string | null = null;
  private updatedAt: string = new Date().toISOString();

  private isConnecting = false;
  private isShuttingDown = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private qrAttempts = 0;
  private credsSaveChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: PrismaClient,
    sessionId = 'default'
  ) {
    this.sessionId = sessionId;
  }

  private touch() {
    this.updatedAt = new Date().toISOString();
  }

  isConnected(): boolean {
    return this.state === 'CONNECTED' && Boolean(this.sock);
  }

  getStatus(): BuiltInWhatsAppStatus {
    return {
      state: this.state,
      connected: this.isConnected(),
      phone_number: this.phoneNumber,
      push_name: this.pushName,
      qr_data_url: this.state === 'QR_READY' ? this.qrDataUrl : null,
      qr_updated_at: this.state === 'QR_READY' ? this.qrUpdatedAt : null,
      last_error: this.lastError,
      updated_at: this.updatedAt,
    };
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private async hasSavedCreds(): Promise<boolean> {
    if (!this.db.whatsAppSessionEntry) return false;
    try {
      const record = await this.db.whatsAppSessionEntry.findUnique({
        where: {
          session_id_key: {
            session_id: this.sessionId,
            key: 'creds',
          },
        },
        select: { key: true },
      });
      return Boolean(record);
    } catch {
      return false;
    }
  }

  private async clearSavedSession(): Promise<void> {
    if (!this.db.whatsAppSessionEntry) return;
    try {
      await this.db.whatsAppSessionEntry.deleteMany({
        where: { session_id: this.sessionId },
      });
    } catch (err) {
      console.warn('[WhatsApp:Baileys] Failed to clear saved session:', err);
    }
  }

  private async bulkUpsertEntries(entries: Array<{ key: string; value: string }>): Promise<void> {
    if (!entries.length || !this.db.whatsAppSessionEntry) return;

    // Deduplicate by key (last write wins) so PostgreSQL ON CONFLICT never hits duplicate keys in one statement
    const dedupMap = new Map<string, string>();
    for (const entry of entries) {
      dedupMap.set(entry.key, entry.value);
    }
    const uniqueEntries = Array.from(dedupMap.entries()).map(([key, value]) => ({ key, value }));

    // Use a single parameterized bulk UPSERT per chunk (1 DB connection instead of N concurrent pool queries!)
    if (typeof this.db.$executeRaw === 'function') {
      const CHUNK_SIZE = 50;
      for (let i = 0; i < uniqueEntries.length; i += CHUNK_SIZE) {
        const chunk = uniqueEntries.slice(i, i + CHUNK_SIZE);
        const rowsSql = chunk.map(
          (row) => Prisma.sql`(${this.sessionId}, ${row.key}, ${row.value}, NOW())`
        );
        await this.db.$executeRaw(
          Prisma.sql`
            INSERT INTO "whatsapp_session_entries" ("session_id", "key", "value", "updated_at")
            VALUES ${Prisma.join(rowsSql)}
            ON CONFLICT ("session_id", "key")
            DO UPDATE SET "value" = EXCLUDED."value", "updated_at" = NOW()
          `
        );
      }
      return;
    }

    // Fallback for in-memory mock DB in unit tests
    for (const entry of uniqueEntries) {
      await this.db.whatsAppSessionEntry.upsert({
        where: {
          session_id_key: {
            session_id: this.sessionId,
            key: entry.key,
          },
        },
        create: {
          session_id: this.sessionId,
          key: entry.key,
          value: entry.value,
        },
        update: {
          value: entry.value,
        },
      });
    }
  }

  private async createPrismaAuthState(baileys: BaileysModule) {
    const { BufferJSON, initAuthCreds, proto, makeCacheableSignalKeyStore } = baileys;

    const writeCreds = async (data: any): Promise<void> => {
      if (!this.db.whatsAppSessionEntry) return;
      const serialized = JSON.stringify(data, BufferJSON.replacer);
      await this.bulkUpsertEntries([{ key: 'creds', value: serialized }]);
    };

    const readData = async (key: string): Promise<any | null> => {
      if (!this.db.whatsAppSessionEntry) return null;
      const record = await this.db.whatsAppSessionEntry.findUnique({
        where: {
          session_id_key: {
            session_id: this.sessionId,
            key,
          },
        },
        select: { value: true },
      });
      if (!record) return null;
      return JSON.parse(record.value, BufferJSON.reviver);
    };

    const creds = (await readData('creds')) || initAuthCreds();

    const baseKeys = {
      get: async (type: string, ids: string[]) => {
        const result: Record<string, any> = {};
        if (!ids.length) return result;

        const lookupKeys = ids.map((id) => `${type}-${id}`);
        if (this.db.whatsAppSessionEntry) {
          const rows = await this.db.whatsAppSessionEntry.findMany({
            where: {
              session_id: this.sessionId,
              key: { in: lookupKeys },
            },
            select: { key: true, value: true },
          });
          const byKey = new Map(rows.map((r) => [r.key, r.value]));
          for (const id of ids) {
            const raw = byKey.get(`${type}-${id}`);
            if (!raw) {
              // Omit absent keys per Baileys v7 SignalKeyStore contract (do not assign null)
              continue;
            }
            let parsed = JSON.parse(raw, BufferJSON.reviver);
            if (type === 'app-state-sync-key' && parsed && proto?.Message?.AppStateSyncKeyData) {
              parsed = proto.Message.AppStateSyncKeyData.fromObject(parsed);
            }
            if (parsed !== null && parsed !== undefined) {
              result[id] = parsed;
            }
          }
        }
        return result;
      },
      set: async (data: Record<string, Record<string, any>>) => {
        if (!this.db.whatsAppSessionEntry) return;

        const upserts: Array<{ key: string; value: string }> = [];
        const keysToDelete: string[] = [];

        for (const category of Object.keys(data)) {
          const bucket = data[category];
          if (!bucket) continue;
          for (const id of Object.keys(bucket)) {
            const val = bucket[id];
            const compositeKey = `${category}-${id}`;
            if (val !== null && val !== undefined) {
              upserts.push({
                key: compositeKey,
                value: JSON.stringify(val, BufferJSON.replacer),
              });
            } else {
              keysToDelete.push(compositeKey);
            }
          }
        }

        if (upserts.length > 0) {
          await this.bulkUpsertEntries(upserts);
        }

        if (keysToDelete.length > 0) {
          await this.db.whatsAppSessionEntry.deleteMany({
            where: {
              session_id: this.sessionId,
              key: { in: keysToDelete },
            },
          });
        }
      },
    };

    return {
      state: {
        creds,
        keys: makeCacheableSignalKeyStore(baseKeys, this.logger),
      },
      saveCreds: async () => {
        // Serialize creds writes to prevent row-lock contention on burst creds.update events
        const next = this.credsSaveChain
          .catch(() => {})
          .then(() => writeCreds(creds));
        this.credsSaveChain = next;
        await next;
      },
    };
  }

  /**
   * Called once on server boot: resumes WhatsApp automatically if an Admin previously scanned QR.
   */
  async autoResumeIfSessionExists(): Promise<void> {
    if (this.isShuttingDown) return;
    const hasSession = await this.hasSavedCreds();
    if (!hasSession) return;

    console.info('[WhatsApp:Baileys] Found saved PostgreSQL session; resuming connection...');
    await this.connect();
  }

  /**
   * Starts (or returns existing) built-in WhatsApp connection and waits briefly for QR / Open state.
   */
  async connect(): Promise<BuiltInWhatsAppStatus> {
    if (this.isShuttingDown) return this.getStatus();
    if (this.isConnected()) return this.getStatus();

    if (this.isConnecting || this.state === 'QR_READY') {
      return this.getStatus();
    }

    this.clearReconnectTimer();
    this.isConnecting = true;
    this.qrAttempts = 0;
    this.lastError = null;
    this.state = 'CONNECTING';
    this.touch();

    try {
      await this.openSocket();
      const deadline = Date.now() + 4500;
      while (
        Date.now() < deadline &&
        this.state === 'CONNECTING' &&
        !this.qrDataUrl &&
        !this.isShuttingDown
      ) {
        await new Promise((r) => setTimeout(r, 200));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WhatsApp bağlantısı başlamadı.';
      console.error('[WhatsApp:Baileys] Connect error:', err);
      this.state = 'DISCONNECTED';
      this.lastError = msg;
      this.touch();
    } finally {
      this.isConnecting = false;
    }

    return this.getStatus();
  }

  private async openSocket(): Promise<void> {
    if (this.isShuttingDown) return;

    if (this.sock) {
      try {
        this.sock.ev?.removeAllListeners?.();
        this.sock.end?.(undefined);
      } catch {
        // ignore stale socket cleanup errors
      }
      this.sock = null;
    }

    const baileys = await loadBaileys();
    const makeWASocket = baileys.makeWASocket || baileys.default;
    if (typeof makeWASocket !== 'function') {
      throw new Error('Baileys makeWASocket yüklənə bilmədi.');
    }

    const { state, saveCreds } = await this.createPrismaAuthState(baileys);

    let version: [number, number, number] | undefined;
    try {
      const versionPromise = baileys.fetchLatestBaileysVersion();
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000));
      const fetched = await Promise.race([versionPromise, timeoutPromise]);
      if (fetched?.version) {
        version = fetched.version;
      }
    } catch {
      // Fallback cleanly to Baileys default bundled version
    }

    const socket = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: this.logger,
      browser: baileys.Browsers.ubuntu('LogiDesk'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 25_000,
      defaultQueryTimeoutMs: 18_000,
      keepAliveIntervalMs: 25_000,
      transactionOpts: {
        maxCommitRetries: 3,
        delayBetweenTriesMs: 500,
      },
    });

    this.sock = socket;

    socket.ev.on('creds.update', () => {
      void saveCreds().catch((err: unknown) => {
        console.warn('[WhatsApp:Baileys] Failed saving creds:', err);
      });
    });

    socket.ev.on('connection.update', (update: any) => {
      void this.handleConnectionUpdate(socket, update, baileys).catch((err: unknown) => {
        console.error('[WhatsApp:Baileys] connection.update error:', err);
      });
    });
  }

  private async handleConnectionUpdate(
    socket: any,
    update: { connection?: string; lastDisconnect?: any; qr?: string },
    baileys: BaileysModule
  ): Promise<void> {
    if (this.sock !== socket || this.isShuttingDown) return;

    if (update.qr) {
      this.qrAttempts += 1;
      try {
        this.qrDataUrl = await QRCode.toDataURL(update.qr, {
          width: 280,
          margin: 2,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        this.qrUpdatedAt = new Date().toISOString();
        this.state = 'QR_READY';
        this.lastError = null;
        this.touch();
      } catch (err) {
        console.warn('[WhatsApp:Baileys] QR render error:', err);
      }
    }

    if (update.connection === 'open') {
      this.reconnectAttempts = 0;
      this.qrAttempts = 0;
      this.qrDataUrl = null;
      this.qrUpdatedAt = null;
      this.lastError = null;
      this.state = 'CONNECTED';
      this.phoneNumber = extractPhoneFromJid(socket.user?.id);
      this.pushName = socket.user?.name || null;
      this.touch();
      console.info(
        `[WhatsApp:Baileys] Connected successfully as ${this.phoneNumber || 'WhatsApp account'}`
      );
      return;
    }

    if (update.connection === 'close') {
      const statusCode: number | undefined =
        update.lastDisconnect?.error?.output?.statusCode ??
        update.lastDisconnect?.error?.statusCode;
      const { DisconnectReason } = baileys;

      this.sock = null;
      this.qrDataUrl = null;
      this.qrUpdatedAt = null;

      const isLoggedOut =
        statusCode === DisconnectReason.loggedOut ||
        statusCode === 401 ||
        statusCode === DisconnectReason.forbidden;

      if (isLoggedOut) {
        console.warn('[WhatsApp:Baileys] Session logged out (401). Clearing stored session.');
        await this.clearSavedSession();
        this.state = 'DISCONNECTED';
        this.phoneNumber = null;
        this.pushName = null;
        this.lastError = 'WhatsApp sessiyası telefondan çıxarılıb. Yenidən QR kod oxudun.';
        this.touch();
        return;
      }

      const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;
      if (isRestartRequired) {
        this.state = 'CONNECTING';
        this.lastError = null;
        this.touch();
        this.scheduleReconnect(600);
        return;
      }

      const hasSession = await this.hasSavedCreds();
      const canRetryUnpaired = !hasSession && this.qrAttempts < 2 && this.reconnectAttempts < 1;

      if ((hasSession && this.reconnectAttempts < 8) || canRetryUnpaired) {
        this.reconnectAttempts += 1;
        this.state = 'CONNECTING';
        const delayMs = Math.min(2000 * this.reconnectAttempts, 20_000);
        console.info(
          `[WhatsApp:Baileys] Connection closed (code=${statusCode ?? 'unknown'}). Reconnecting in ${delayMs}ms...`
        );
        this.touch();
        this.scheduleReconnect(delayMs);
        return;
      }

      this.state = 'DISCONNECTED';
      this.lastError = hasSession
        ? 'WhatsApp bağlantısı kəsildi. Yenidən qoşulmaq üçün "QR kod yarat" düyməsini basın.'
        : 'QR kodun vaxtı bitdi. Yenidən QR kod yaratmaq üçün düyməyə klikləyin.';
      this.touch();
    }
  }

  private scheduleReconnect(delayMs: number) {
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.isShuttingDown) return;
      void this.openSocket().catch((err) => {
        console.warn('[WhatsApp:Baileys] Reconnect failed:', err);
        this.state = 'DISCONNECTED';
        this.lastError = 'WhatsApp bağlantısı bərpa olunmadı. Yenidən cəhd edin.';
        this.touch();
      });
    }, delayMs);
    this.reconnectTimer.unref();
  }

  async disconnect(clearSession = true): Promise<BuiltInWhatsAppStatus> {
    this.clearReconnectTimer();
    const currentSock = this.sock;
    this.sock = null;

    if (currentSock) {
      try {
        currentSock.ev?.removeAllListeners?.();
        if (clearSession && this.state === 'CONNECTED') {
          await Promise.race([
            currentSock.logout?.(),
            new Promise((resolve) => setTimeout(resolve, 3000)),
          ]).catch(() => {});
        }
        currentSock.end?.(undefined);
      } catch {
        // ignore close errors
      }
    }

    if (clearSession) {
      await this.clearSavedSession();
    }

    this.state = 'DISCONNECTED';
    this.phoneNumber = null;
    this.pushName = null;
    this.qrDataUrl = null;
    this.qrUpdatedAt = null;
    this.lastError = null;
    this.reconnectAttempts = 0;
    this.qrAttempts = 0;
    this.touch();

    return this.getStatus();
  }

  async shutdown(): Promise<void> {
    this.isShuttingDown = true;
    await this.disconnect(false);
  }

  async sendText(phone: string, message: string): Promise<BuiltInWhatsAppSendResult> {
    if (!this.isConnected() || !this.sock) {
      return {
        sent: false,
        error_reason: 'Daxili WhatsApp sessiyası qoşulu deyil.',
      };
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      return {
        sent: false,
        error_reason: 'Telefon nömrəsi düzgün formatda deyil.',
      };
    }

    const targetJid = `${digits}@s.whatsapp.net`;
    let timeoutHandle: NodeJS.Timeout | null = null;

    try {
      const sendPromise = this.sock.sendMessage(targetJid, { text: message });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error('WhatsApp göndəriş vaxtı bitdi (timeout). Zəhmət olmasa yenidən cəhd edin.')),
          20_000
        );
      });

      await Promise.race([sendPromise, timeoutPromise]);
      return { sent: true };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'WhatsApp mesajı göndərilərkən xəta baş verdi.';
      console.error('[WhatsApp:Baileys] sendText error:', err);
      return {
        sent: false,
        error_reason: reason,
      };
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }
}
