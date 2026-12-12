import { env } from '../config/env';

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
  error_reason?: string;
}

export function buildLocationRequestMessage(params: LocationRequestMessageParams): string {
  return `Salam! [${params.routeLabel}] yükü üzrə (${params.brokerName}) hazırda haradasınız? Zəhmət olmasa dayanacaqda bu linkə daxil olub yerinizi bildirin: ${params.trackingUrl}`;
}

export function buildDirectWhatsAppUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export class WhatsAppService {
  isAutomatedConfigured(): boolean {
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

  private async sendTextDetailed(
    phone: string,
    message: string,
    options?: { allowLogAsSent?: boolean }
  ): Promise<TextSendResult> {
    if (env.WHATSAPP_PROVIDER === 'log') {
      if (env.NODE_ENV !== 'test') {
        console.info(`[LogiDesk WhatsApp:log] To ${phone}: ${message}`);
      }
      if (options?.allowLogAsSent) {
        return { sent: true, delivery_mode: 'API_AUTOMATED' };
      }
      return {
        sent: false,
        delivery_mode: 'MANUAL_WA_LINK',
        error_reason:
          'Serverdə avtomatik WhatsApp API (Green-API / WAHA / Cloud API) qoşulmayıb.',
      };
    }

    const digits = phone.replace(/\D/g, '');
    if (!digits) {
      return {
        sent: false,
        delivery_mode: 'API_FAILED',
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
            error_reason: `Green-API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED' };
      }

      if (env.WHATSAPP_PROVIDER === 'waha') {
        const baseUrl = env.WAHA_API_URL?.trim().replace(/\/+$/, '');
        if (!baseUrl) {
          console.warn('[WhatsApp] WAHA_API_URL missing; skipping external send.');
          return {
            sent: false,
            delivery_mode: 'MANUAL_WA_LINK',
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
            error_reason: `WAHA API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED' };
      }

      if (env.WHATSAPP_PROVIDER === 'cloud_api') {
        const token = env.WHATSAPP_CLOUD_TOKEN?.trim();
        const phoneNumberId = env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim();
        if (!token || !phoneNumberId) {
          console.warn('[WhatsApp] Cloud API credentials missing; skipping external send.');
          return {
            sent: false,
            delivery_mode: 'MANUAL_WA_LINK',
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
            error_reason: `WhatsApp Cloud API xətası (HTTP ${res.status}).`,
          };
        }
        return { sent: true, delivery_mode: 'API_AUTOMATED' };
      }

      return {
        sent: false,
        delivery_mode: 'MANUAL_WA_LINK',
        error_reason: 'WhatsApp provayderi aktiv deyil.',
      };
    } catch (err) {
      console.warn('[WhatsApp] Delivery error (non-fatal):', err);
      return {
        sent: false,
        delivery_mode: 'API_FAILED',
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
      provider: env.WHATSAPP_PROVIDER,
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
}
