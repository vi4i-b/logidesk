import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Send,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { tripsService } from '../../services/trips.service';
import { extractApiError } from '../../lib/axios';
import type { TripStatus } from '../../types/api';
import {
  CMR_STATUS_LABELS,
  DRIVER_RELIABILITY_META,
  DRIVER_TYPE_LABELS,
  PAYMENT_DIRECTION_LABELS,
  PAYMENT_METHOD_LABELS,
  TRACK_SCHEDULE_LABELS,
  TRIP_STATUS_LABELS,
  buildDriverLocationWhatsAppUrl,
  formatBakuDateOnly,
  formatBakuDateTime,
  formatCurrency,
  getDriverReliability,
} from '../../utils/formatters';
import { compressDocumentImage } from '../../utils/imageCompression';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';

interface TripDetailDrawerProps {
  tripId: string;
  onClose: () => void;
}

const ALL_STATUSES: TripStatus[] = [
  'LOADING',
  'CUSTOMS',
  'IN_TRANSIT',
  'UNLOADING',
  'DELIVERED',
  'CANCELLED',
];

export function TripDetailDrawer({ tripId, onClose }: TripDetailDrawerProps) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { broker } = useAuth();
  const cmrFileRef = useRef<HTMLInputElement | null>(null);
  const pendingWaWindowRef = useRef<Window | null>(null);
  const [isCompressingCmr, setIsCompressingCmr] = useState(false);
  const [cmrPreviewError, setCmrPreviewError] = useState(false);
  const [waFallbackBanner, setWaFallbackBanner] = useState<{
    url: string;
    reason: string;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: ['trip-detail', tripId],
    queryFn: () => tripsService.getTripById(tripId),
  });

  useEffect(() => {
    setCmrPreviewError(false);
    setWaFallbackBanner(null);
  }, [tripId, detailQuery.data?.cmr_url]);

  const statusMutation = useMutation({
    mutationFn: (status: TripStatus) => tripsService.updateTripStatus(tripId, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip-detail', tripId] });
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
      notify('Reys statusu yeniləndi.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const cmrMutation = useMutation({
    mutationFn: (file: File) => tripsService.uploadTripCmr(tripId, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trip-detail', tripId] });
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
      notify('Möhürlü CMR yükləndi. Status: Təhvil sənədi (CMR) alındı.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const requestLocMutation = useMutation({
    mutationFn: () => tripsService.requestDriverLocation(tripId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['trip-detail', tripId] });
      const popup = pendingWaWindowRef.current;
      pendingWaWindowRef.current = null;

      if (data.whatsapp_sent) {
        if (popup && !popup.closed) {
          popup.close();
        }
        setWaFallbackBanner(null);
        notify('Kənar sürücüyə WhatsApp lokasiya sorğusu avtomatik göndərildi.');
        return;
      }

      // Build guaranteed browser-origin WhatsApp direct URL (never localhost if deployed)
      const currentTrip = detailQuery.data;
      const freshToken = data.token || currentTrip?.active_location_token || '';
      const safeTrackingUrl =
        data.tracking_url && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(data.tracking_url)
          ? data.tracking_url
          : freshToken
            ? `${window.location.origin}/loc/${freshToken}`
            : window.location.origin;

      const directUrl =
        currentTrip && freshToken
          ? buildDriverLocationWhatsAppUrl({
              phone: currentTrip.driver.phone,
              origin: currentTrip.origin,
              destination: currentTrip.destination,
              trackingUrl: safeTrackingUrl,
              brokerName: broker?.company_name || broker?.full_name,
            })
          : data.whatsapp_direct_url || '';

      const reason =
        data.delivery_mode === 'API_FAILED'
          ? data.error_reason ||
            'Avtomatik WhatsApp API cavab vermədi. Hazır mesajı birbaşa WhatsApp-dan göndərin.'
          : 'Serverdə avtomatik WhatsApp API açarları qoşulmayıb — hazır mesaj sürücünün WhatsApp çatında açıldı.';

      if (directUrl) {
        setWaFallbackBanner({ url: directUrl, reason });
        if (popup && !popup.closed) {
          popup.location.href = directUrl;
          notify('Hazır mesaj sürücünün WhatsApp çatında açıldı — Göndər düyməsini basın.', 'info');
        } else {
          const opened = window.open(directUrl, '_blank', 'noopener,noreferrer');
          if (opened) {
            notify(
              'Hazır mesaj sürücünün WhatsApp çatında açıldı — Göndər düyməsini basın.',
              'info'
            );
          } else {
            notify('Yeni lokasiya linki hazırdır — aşağıdakı "WhatsApp-da aç" düyməsinə klikləyin.', 'info');
          }
        }
      } else {
        if (popup && !popup.closed) popup.close();
        notify(reason, 'info');
      }
    },
    onError: (err) => {
      const popup = pendingWaWindowRef.current;
      pendingWaWindowRef.current = null;
      if (popup && !popup.closed) {
        popup.close();
      }
      notify(extractApiError(err).message, 'error');
    },
  });

  function handleRequestWhatsAppLocation() {
    setWaFallbackBanner(null);
    // Pre-open window synchronously on user click when automated API is not active so browser popup blocker never blocks wa.me
    if (trip && !trip.whatsapp_automated) {
      pendingWaWindowRef.current = window.open('about:blank', '_blank');
    } else {
      pendingWaWindowRef.current = null;
    }
    requestLocMutation.mutate();
  }

  async function handleCmrSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressingCmr(true);
    try {
      const compressed = await compressDocumentImage(file);
      cmrMutation.mutate(compressed);
    } finally {
      setIsCompressingCmr(false);
      if (cmrFileRef.current) {
        cmrFileRef.current.value = '';
      }
    }
  }

  function copyTrackingLink(token: string) {
    const fullUrl = `${window.location.origin}/loc/${token}`;
    navigator.clipboard?.writeText(fullUrl);
    notify('Sürücü lokasiya linki kopyalandı.');
  }

  const trip = detailQuery.data;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-border bg-surface shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <span className="font-mono text-xs font-semibold text-ink-muted tabular">
              {trip?.trip_code || 'Yüklənir...'}
            </span>
            <h2 className="text-base font-semibold text-ink">
              {trip ? `${trip.origin} → ${trip.destination}` : 'Reys məlumatları'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Bağla"
            className="flex h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:bg-slate-100 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {detailQuery.isLoading || !trip ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-ink-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-brand-navy" />
              <span>Yüklənir...</span>
            </div>
          ) : (
            <>
              {/* Quick Toolbar: Status + Zayavka + Finance */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-canvas p-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-ink-secondary">Status:</span>
                  <select
                    value={trip.status}
                    disabled={statusMutation.isPending}
                    onChange={(e) => statusMutation.mutate(e.target.value as TripStatus)}
                    className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-ink focus:border-brand-navy focus:outline-none"
                  >
                    {ALL_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {TRIP_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    to={`/zayavka?trip=${trip.id}`}
                    className="btn-secondary !min-h-[38px] !px-3 !py-1.5 !text-xs"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Zayavka PDF</span>
                  </Link>
                  <Link
                    to={`/finance?trip=${trip.id}`}
                    className="btn-secondary !min-h-[38px] !px-3 !py-1.5 !text-xs"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Ödəniş yaz</span>
                  </Link>
                </div>
              </div>

              {/* Section 1: Route, Driver & Client Summary */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(() => {
                  const relMeta =
                    DRIVER_RELIABILITY_META[getDriverReliability(trip.driver.reliability_tier)];
                  return (
                    <div className="rounded-md border border-border p-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink-muted">Sürücü və nəqliyyat</span>
                        <span
                          title={relMeta.description}
                          className={`status-pill !px-2 !py-0.5 !text-[10px] ${relMeta.pillClass}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                          />
                          <span>{relMeta.label}</span>
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-semibold text-ink">
                        {trip.driver.full_name}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="plate-tag">{trip.driver.truck_plate}</span>
                        {trip.driver.trailer_plate && trip.driver.trailer_plate !== '—' && (
                          <span className="plate-tag text-ink-secondary">
                            {trip.driver.trailer_plate}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 text-ink-secondary tabular">
                        {trip.driver.phone} • {DRIVER_TYPE_LABELS[trip.driver_type]}
                      </div>
                      {trip.driver.notes && (
                        <div className="mt-2 border-t border-border pt-2 leading-relaxed text-ink-secondary">
                          <span className="font-medium text-ink">Haqqında:</span>{' '}
                          {trip.driver.notes}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="rounded-md border border-border p-3.5 text-xs">
                  <div className="font-medium text-ink-muted">Yük yiyəsi və yük</div>
                  <div className="mt-1 text-sm font-semibold text-ink">
                    {trip.client.display_name}
                  </div>
                  <div className="mt-1 text-ink-secondary">
                    {trip.cargo_desc} ({trip.weight_tons} ton)
                  </div>
                  <div className="mt-1.5 text-ink-muted tabular">
                    Ödəniş vaxtı: {formatBakuDateOnly(trip.payment_due_date)}
                  </div>
                </div>
              </div>

              {/* Section 2: Financial Snapshot */}
              <div className="rounded-md border border-border p-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Maliyyə balansı
                </h3>
                <div className="mt-2.5 grid grid-cols-3 gap-3 text-xs tabular">
                  <div>
                    <div className="text-ink-muted">Müştəri (Qalıq)</div>
                    <div className="mt-0.5 text-sm font-semibold text-ink">
                      {formatCurrency(
                        Math.max(0, trip.client_price - (trip.client_paid_amount || 0)),
                        trip.client_currency
                      )}
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      Cəmi: {formatCurrency(trip.client_price, trip.client_currency)}
                    </div>
                  </div>

                  <div>
                    <div className="text-ink-muted">Sürücü (Qalıq)</div>
                    <div className="mt-0.5 text-sm font-semibold text-ink">
                      {formatCurrency(
                        Math.max(0, trip.driver_price - (trip.driver_paid_amount || 0)),
                        trip.driver_currency
                      )}
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      Cəmi: {formatCurrency(trip.driver_price, trip.driver_currency)}
                    </div>
                  </div>

                  <div>
                    <div className="text-ink-muted">Xalis marja</div>
                    <div className="mt-0.5 text-sm font-semibold text-status-success">
                      {trip.net_margin !== null
                        ? `+${formatCurrency(trip.net_margin, trip.client_currency)}`
                        : 'Ayrı valyuta'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 3: Stamped CMR Document (§3.3) */}
              <div className="rounded-md border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Təhvil sənədi (CMR)
                    </h3>
                    <p
                      className={`mt-1 text-xs font-medium ${
                        trip.cmr_status === 'RECEIVED'
                          ? 'text-status-success'
                          : 'text-status-warning'
                      }`}
                    >
                      {CMR_STATUS_LABELS[trip.cmr_status]}
                    </p>
                  </div>

                  <div>
                    <input
                      ref={cmrFileRef}
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleCmrSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isCompressingCmr || cmrMutation.isPending}
                      onClick={() => cmrFileRef.current?.click()}
                      className="btn-primary !min-h-[38px] !px-3 !py-1.5 !text-xs"
                    >
                      {isCompressingCmr || cmrMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{trip.cmr_url ? 'CMR yenilə' : 'Möhürlü CMR yüklə'}</span>
                    </button>
                  </div>
                </div>

                {trip.cmr_url && (
                  <div className="mt-3 space-y-2">
                    <div className="overflow-hidden rounded border border-border bg-slate-50">
                      {!cmrPreviewError ? (
                        <img
                          src={trip.cmr_url}
                          alt="Möhürlü CMR"
                          onError={() => setCmrPreviewError(true)}
                          className="max-h-52 w-full object-contain"
                        />
                      ) : (
                        <div className="flex items-center justify-between gap-3 px-4 py-5 text-xs text-ink-secondary">
                          <div className="flex items-center gap-2">
                            <FileText className="h-5 w-5 text-brand-navy" />
                            <span>CMR sənədi yüklənib (PDF / fayl önizləməsi üçün açın)</span>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex justify-end">
                      <a
                        href={trip.cmr_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-brand-teal hover:underline"
                      >
                        <span>Aç / Endir</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Section 4: Automated WhatsApp Location Tracking & Timeline (§3.1) */}
              <div className="rounded-md border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Lokasiya izləmə tarixçəsi
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      Qrafik: {TRACK_SCHEDULE_LABELS[trip.track_schedule]}
                    </p>
                  </div>

                  {trip.driver_type === 'EXTERNAL' && (
                    <button
                      type="button"
                      disabled={requestLocMutation.isPending}
                      onClick={handleRequestWhatsAppLocation}
                      className="btn-accent !min-h-[38px] !px-3 !py-1.5 !text-xs"
                    >
                      {requestLocMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {trip.whatsapp_automated
                          ? 'WhatsApp sorğusu göndər'
                          : 'WhatsApp ilə göndər'}
                      </span>
                    </button>
                  )}
                </div>

                {/* WhatsApp Gateway Status Indicator for External Drivers */}
                {trip.driver_type === 'EXTERNAL' && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        trip.whatsapp_automated ? 'bg-status-success' : 'bg-status-warning'
                      }`}
                    />
                    <span>
                      {trip.whatsapp_automated
                        ? 'Avtomatik WhatsApp aktivdir (düymə və 10:00 / 18:00 qrafiki birbaşa göndərir).'
                        : 'Avtomatik WhatsApp qoşulmayıb — düymə hazır mesajla sürücünün WhatsApp çatını açır.'}
                    </span>
                    {!trip.whatsapp_automated && broker?.role === 'ADMIN' && (
                      <Link
                        to="/admin/brokers"
                        onClick={onClose}
                        className="font-semibold text-brand-teal hover:underline"
                      >
                        QR ilə qoş →
                      </Link>
                    )}
                  </div>
                )}

                {waFallbackBanner && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-xs">
                    <span className="text-status-warning">{waFallbackBanner.reason}</span>
                    <a
                      href={waFallbackBanner.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-teal hover:underline"
                    >
                      <MessageCircle aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>WhatsApp-da aç</span>
                    </a>
                  </div>
                )}

                {/* Public Driver Tracking Link Box (1-click WhatsApp, Copy, or Open Screen) */}
                {trip.driver_type === 'EXTERNAL' && trip.active_location_token && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-canvas px-3 py-2 text-xs">
                    <span className="truncate font-mono text-ink-secondary">
                      /loc/{trip.active_location_token}
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <a
                        href={buildDriverLocationWhatsAppUrl({
                          phone: trip.driver.phone,
                          origin: trip.origin,
                          destination: trip.destination,
                          trackingUrl: `${window.location.origin}/loc/${trip.active_location_token}`,
                          brokerName: broker?.company_name || broker?.full_name,
                        })}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-status-success hover:underline"
                      >
                        <MessageCircle aria-hidden="true" className="h-3 w-3" /> WhatsApp-da aç
                      </a>
                      <button
                        type="button"
                        onClick={() => copyTrackingLink(trip.active_location_token!)}
                        className="inline-flex items-center gap-1 font-medium text-ink hover:underline"
                      >
                        <Copy aria-hidden="true" className="h-3 w-3" /> Kopyala
                      </button>
                      <Link
                        to={`/loc/${trip.active_location_token}`}
                        target="_blank"
                        className="inline-flex items-center gap-1 font-medium text-brand-teal hover:underline"
                      >
                        Sürücü ekranı <ExternalLink aria-hidden="true" className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                )}

                {/* Chronological Locations */}
                {trip.locations.length > 0 ? (
                  <ol className="mt-4 space-y-3 border-l-2 border-slate-200 pl-4">
                    {trip.locations.map((loc) => (
                      <li key={loc.id} className="relative text-xs">
                        <span
                          className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white ${
                            loc.is_problem ? 'bg-status-danger' : 'bg-brand-teal'
                          }`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span
                            className={`font-semibold ${
                              loc.is_problem ? 'text-status-danger' : 'text-ink'
                            }`}
                          >
                            {loc.location_label}
                          </span>
                          <span className="text-[11px] text-ink-muted tabular">
                            {formatBakuDateTime(loc.created_at)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-secondary">
                          Mənbə: {loc.source === 'GPS' ? 'Avtomatik GPS' : 'Ehtiyat düymə ("B Planı")'}
                          {loc.note ? ` — "${loc.note}"` : ''}
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-3 text-xs text-ink-muted">
                    {trip.driver_type === 'OWN'
                      ? 'Şəxsi nəqliyyat öz daxili GPS sistemi üzərindən izlənilir.'
                      : 'Bu reys üzrə hələ sürücüdən məkan məlumatı daxil olmayıb.'}
                  </p>
                )}
              </div>

              {/* Section 5: Trip Payments */}
              {trip.payments.length > 0 && (
                <div className="rounded-md border border-border p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                    Reys üzrə ödənişlər ({trip.payments.length})
                  </h3>
                  <div className="mt-2.5 divide-y divide-border text-xs">
                    {trip.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between py-2">
                        <div>
                          <span className="font-medium text-ink">
                            {PAYMENT_DIRECTION_LABELS[p.direction]}
                          </span>
                          {p.is_advance && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
                              Avans
                            </span>
                          )}
                          <div className="text-[11px] text-ink-muted">
                            {formatBakuDateOnly(p.paid_at)} • {PAYMENT_METHOD_LABELS[p.method]}
                            {p.note ? ` • ${p.note}` : ''}
                          </div>
                        </div>
                        <span
                          className={`font-semibold tabular ${
                            p.direction === 'INCOMING_CLIENT'
                              ? 'text-status-success'
                              : 'text-ink'
                          }`}
                        >
                          {p.direction === 'INCOMING_CLIENT' ? '+' : '-'}
                          {formatCurrency(p.amount, p.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
