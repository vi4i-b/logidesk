import { env } from '../config/env';
import type { BaileysWhatsAppManager, BuiltInWhatsAppStatus } from './whatsapp.baileys';

export interface LocationRequestMessageParams {
  phone: string;
  routeLabel: string;
  trackingUrl: string;
  brokerName: string;
}

export type WhatsAppDeliveryMode = 'API_AUTOMATED' | 'MANUAL_WA_LINK' | 'API_FAILED';

export interface WhatsAppDeliveryResult {
  sent: boolean;
  delivery_mode: WhatsAppDeliveryMode;
  provider: string;
  tracking_url: string;
  whatsapp_message: string;
  whatsapp_direct_url: string;
  error_reason?: string;
}

interface TextSendResult {
  sent: boolean;
  delivery_mode: WhatsAppDeliveryMode;
  provider: string;
  error_reason?: string;
}

export interface AdminWhatsAppStatusPayload extends BuiltInWhatsAppStatus {
  active_provider: string;
  automated_ready: boolean;
  external_provider_configured: boolean;
}

export function buildLocationRequestMessage(params: LocationRequestMessageParams): string {
  return `Salam! [${params.routeLabel}] yükü üzrə (${params.brokerName}) hazırda haradasınız? Zəhmət olmasa dayanacaqda bu linkə daxil olub yerinizi bildirin: ${params.trackingUrl}`;
}

export function buildDirectWhatsAppUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export class WhatsAppService {
  constructor(private readonly baileysManager?: BaileysWhatsAppManager) {}

  isExternalProviderConfigured(): boolean {
    if (env.WHATSAPP_PROVIDER === 'greenapi') {
      return Boolean(env.GREEN_API_INSTANCE_ID?.trim() && env.GREEN_API_TOKEN?.trim());
    }
    if (env.WHATSAPP_PROVIDER === 'cloud_api') {
      return Boolean(
        env.WHATSAPP_CLOUD_TOKEN?.trim() && env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim()
      );
    }
    if (env.WHATSAPP_PROVIDER === 'waha') {
      return Boolean(env.WAHA_API_URL?.trim());
    }
    return false;
  }

  isAutomatedConfigured(): boolean {
    if (this.isExternalProviderConfigured()) {
      return true;
    }
    return Boolean(this.baileysManager?.isConnected());
  }

  getActiveProviderName(): string {
    if (this.isExternalProviderConfigured()) {
      return env.WHATSAPP_PROVIDER;
    }
    if (this.baileysManager?.isConnected()) {
      return 'baileys';
    }
    return env.WHATSAPP_PROVIDER;
  }

  getAdminStatus(): AdminWhatsAppStatusPayload {
    const builtIn: BuiltInWhatsAppStatus = this.baileysManager
      ? this.baileysManager.getStatus()
      : {
          state: 'DISCONNECTED',
          connected: false,
          phone_number: null,
          push_name: null,
          qr_data_url: null,
          qr_updated_at: null,
          last_error: null,
          updated_at: new Date().toISOString(),
        };

    return {
      ...builtIn,
      active_provider: this.getActiveProviderName(),
      automated_ready: this.isAutomatedConfigured(),
      external_provider_configured: this.isExternalProviderConfigured(),
    };
  }

  async connectBuiltIn(): Promise<AdminWhatsAppStatusPayload> {
    if (this.baileysManager) {
      await this.baileysManager.connect();
    }
    return this.getAdminStatus();
  }

  async disconnectBuiltIn(): Promise<AdminWhatsAppStatusPayload> {
    if (this.baileysManager) {
      await this.baileysManager.disconnect(true);
    }
    return this.getAdminStatus();
  }

  private async sendTextDetailed(
    phone: string,
    message: string,
    options?: { allowLogAsSent?: boolean }
  ): Promise<TextSendResult> {
    // 1. If built-in Baileys WhatsApp session is connected (and no external API provider overrides it), send directly!
    if (!this.isExternalProviderConfigured() && this.baileysManager?.isConnected()) {
      const res = await this.baileysManager.sendText(phone, message);
      if (res.sent) {
        return {
          sent: true,
          delivery_mode: 'API_AUTOMATED',
          provider: 'baileys',
        };
      }
      return {
        sent: false,
        delivery_mode: 'API_FAILED',
        provider: 'baileys',
        error_reason: res.error_reason || 'Daxili WhatsApp sessiyası ilə göndəriş alınmadı.',
      };
    }

    // 2. Fallback when no external provider and built-in QR session is not connected yet
    if (env.WHATSAPP_PROVIDER === 'log' || env.WHATSAPP_PROVIDER === 'baileys') {
      if (env.NODE_ENV !== 'test') {
        console.info(`[LogiDesk WhatsApp:${env.WHATSAPP_PROVIDER}] To ${phone}: ${message}`);
      }
      if (options?.allowLogAsSent) {
        return { sent: true, delivery_mode: 'API_AUTOMATED', provider: env.WHATSAPP_PROVIDER };
      }
      return {
        sent: false,
        delivery_mode: 'MANUAL_WA_LINK',
        provider: env.WHATSAPP_PROVIDER,
        error_reason:
          'Avtomatik WhatsApp qoşulmayıb — Admin paneldən QR kodu skan edin və ya hazır WhatsApp linki ilə göndərin.',
      };
    }

    const digits = phone.replace(/\D/g, '');
    if (!digits) {
      return {
        sent: false,
        delivery_mode: 'API_FAILED',
        provider: env.WHATSAPP_PROVIDER,
        error_reason: 'Sürücünün telefon nömrəsi düzgün formatda deyil.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      if (env.WHATSAPP_PROVIDER === 'greenapi') {
        const instanceId = env.GREEN_API_INSTANCE_ID?.trim();
        const token = env.GREEN_API_TOKEN?.trim();
        if (!instanceId || !token) {
          console.warn('[WhatsApp] GREEN_API credentials missing; skipping external send.');
          return {
            sent: false,
            delivery_mode: 'MANUAL_WA_LINK',
            provider: 'greenapi',
            error_reason: 'GREEN_API_INSTANCE_ID və ya GREEN_API_TOKEN təyin edilməyib.',
          };
        }
        const baseUrl = (env.GREEN_API_URL?.trim() || 'https://api.green-api.com').replace(
          /\/+$/,
          ''
        );
        const res = await fetch(
          `${baseUrl}/waInstance${encodeURIComponent(instanceId)}/sendMessage/${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chatId: `${digits}@c.us`,
              message,
            }),
            signal: controller.signal,
          }
        );
        if (!res.ok) {
          const bodyText = (await res.text().catch(() => '')).slice(0, 240);
          console.warn(`[WhatsApp] Green-API responded with ${res.status}: ${bodyText}`);
          return {
            sent: false,
            delivery_mode: 'API_FAILED',
            provider: 'greenapi',
            error_reason: `Green-API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED', provider: 'greenapi' };
      }

      if (env.WHATSAPP_PROVIDER === 'waha') {
        const baseUrl = env.WAHA_API_URL?.trim().replace(/\/+$/, '');
        if (!baseUrl) {
          console.warn('[WhatsApp] WAHA_API_URL missing; skipping external send.');
          return {
            sent: false,
            delivery_mode: 'MANUAL_WA_LINK',
            provider: 'waha',
            error_reason: 'WAHA_API_URL təyin edilməyib.',
          };
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (env.WAHA_API_KEY?.trim()) {
          headers['X-Api-Key'] = env.WAHA_API_KEY.trim();
        }
        const res = await fetch(`${baseUrl}/api/sendText`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            session: env.WAHA_SESSION?.trim() || 'default',
            chatId: `${digits}@c.us`,
            text: message,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const bodyText = (await res.text().catch(() => '')).slice(0, 240);
          console.warn(`[WhatsApp] WAHA responded with ${res.status}: ${bodyText}`);
          return {
            sent: false,
            delivery_mode: 'API_FAILED',
            provider: 'waha',
            error_reason: `WAHA API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED', provider: 'waha' };
      }

      if (env.WHATSAPP_PROVIDER === 'cloud_api') {
        const token = env.WHATSAPP_CLOUD_TOKEN?.trim();
        const phoneNumberId = env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim();
        if (!token || !phoneNumberId) {
          console.warn('[WhatsApp] Cloud API credentials missing; skipping external send.');
          return {
            sent: false,
            delivery_mode: 'MANUAL_WA_LINK',
            provider: 'cloud_api',
            error_reason: 'WHATSAPP_CLOUD_TOKEN və ya WHATSAPP_CLOUD_PHONE_NUMBER_ID təyin edilməyib.',
          };
        }
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: digits,
              type: 'text',
              text: { body: message },
            }),
            signal: controller.signal,
          }
        );
        if (!res.ok) {
          const bodyText = (await res.text().catch(() => '')).slice(0, 240);
          console.warn(`[WhatsApp] Cloud API responded with ${res.status}: ${bodyText}`);
          return {
            sent: false,
            delivery_mode: 'API_FAILED',
            provider: 'cloud_api',
            error_reason: `WhatsApp Cloud API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED', provider: 'cloud_api' };
      }

      return {
        sent: false,
        delivery_mode: 'MANUAL_WA_LINK',
        provider: env.WHATSAPP_PROVIDER,
        error_reason: 'WhatsApp provayderi aktiv deyil.',
      };
    } catch (err) {
      console.warn('[WhatsApp] Delivery error (non-fatal):', err);
      return {
        sent: false,
        delivery_mode: 'API_FAILED',
        provider: env.WHATSAPP_PROVIDER,
        error_reason: 'WhatsApp serveri ilə əlaqə alınmadı.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async sendOtp(phone: string, code: string): Promise<boolean> {
    const message = `LogiDesk şifrə bərpa kodu: ${code}. Kod 5 dəqiqə ərzində etibarlıdır. Bu kodu heç kimlə paylaşmayın.`;
    const res = await this.sendTextDetailed(phone, message, { allowLogAsSent: true });
    return res.sent;
  }

  async sendLocationRequestDetailed(
    params: LocationRequestMessageParams
  ): Promise<WhatsAppDeliveryResult> {
    const message = buildLocationRequestMessage(params);
    const directUrl = buildDirectWhatsAppUrl(params.phone, message);
    const result = await this.sendTextDetailed(params.phone, message, { allowLogAsSent: false });

    return {
      sent: result.sent,
      delivery_mode: result.delivery_mode,
      provider: result.provider,
      tracking_url: params.trackingUrl,
      whatsapp_message: message,
      whatsapp_direct_url: directUrl,
      ...(result.error_reason ? { error_reason: result.error_reason } : {}),
    };
  }

  async sendLocationRequest(params: LocationRequestMessageParams): Promise<boolean> {
    const res = await this.sendLocationRequestDetailed(params);
    return res.sent;
  }

  async sendAccountApproved(phone: string, fullName: string): Promise<boolean> {
    const message = `Salam, ${fullName}! LogiDesk hesabınız təsdiqləndi və aktivləşdirildi. Sistemə daxil ola bilərsiniz: ${env.publicAppUrl}`;
    const res = await this.sendTextDetailed(phone, message, { allowLogAsSent: true });
    return res.sent;
  }

  async sendTestMessage(phone: string, customMessage?: string): Promise<TextSendResult> {
    const message =
      customMessage?.trim() ||
      'LogiDesk test mesajı: Avtomatik WhatsApp bağlantısı uğurla aktivləşdirildi!';
    return this.sendTextDetailed(phone, message, { allowLogAsSent: false });
  }
}
