import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, Navigation } from 'lucide-react';
import { tripsService } from '../../services/trips.service';
import { extractApiError } from '../../lib/axios';
import type {
  FallbackStatus,
  SubmitDriverLocationRequest,
  SubmitDriverLocationResponseData,
} from '../../types/api';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { formatBakuTimeOnly } from '../../utils/formatters';

function isValidCoordinatePair(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (Math.abs(lat) < 1e-6 && Math.abs(lng) < 1e-6) return false;
  return true;
}

function requestSinglePosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: number }).code;
  return code === 1;
}

function shouldRetryNetworkError(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  const status = (error as { response?: { status?: number } })?.response?.status;
  // Never retry 4xx client/token errors (e.g. 410 expired, 404 invalid, 400 validation)
  if (status && status >= 400 && status < 500) return false;
  return true;
}

export function DriverLocationPage() {
  const { token = '' } = useParams<{ token: string }>();

  const [locatingStage, setLocatingStage] = useState<'idle' | 'fast' | 'precise'>('idle');
  const [gpsFallbackNotice, setGpsFallbackNotice] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [showProblemForm, setShowProblemForm] = useState(false);
  const [submittedResult, setSubmittedResult] =
    useState<SubmitDriverLocationResponseData | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const warmedPositionRef = useRef<{
    latitude: number;
    longitude: number;
    capturedAt: number;
  } | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Silent geolocation cache warm-up ONLY if permission is already granted (never triggers a prompt)
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions?.query) return;
    let active = true;

    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (!active || status.state !== 'granted') return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!active) return;
            const { latitude, longitude } = pos.coords;
            if (isValidCoordinatePair(latitude, longitude)) {
              warmedPositionRef.current = {
                latitude,
                longitude,
                capturedAt: Date.now(),
              };
            }
          },
          () => {
            // Silent warm-up errors are ignored
          },
          {
            enableHighAccuracy: false,
            timeout: 5000,
            maximumAge: 120_000,
          }
        );
      })
      .catch(() => {
        // Permissions API unsupported in this browser — safe to skip
      });

    return () => {
      active = false;
    };
  }, []);

  const infoQuery = useQuery({
    queryKey: ['public-location-info', token],
    queryFn: () => tripsService.getPublicLocationInfo(token),
    enabled: Boolean(token),
    retry: shouldRetryNetworkError,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
  });

  const submitMutation = useMutation({
    mutationFn: (payload: SubmitDriverLocationRequest) =>
      tripsService.submitPublicDriverLocation(token, payload),
    retry: shouldRetryNetworkError,
    retryDelay: 1500,
    onSuccess: (data) => {
      setSubmitError(null);
      setSubmittedResult(data);
    },
    onError: (err) => {
      setSubmitError(extractApiError(err).message);
    },
  });

  async function handleSendGps() {
    setSubmitError(null);
    setGpsFallbackNotice(null);

    if (!window.isSecureContext) {
      setGpsFallbackNotice(
        'Təhlükəsiz HTTPS bağlantısı olmadığı üçün GPS aktivləşmir. Aşağıdakı hazır düymələrdən birini seçin.'
      );
      return;
    }

    if (!navigator.geolocation) {
      setGpsFallbackNotice(
        'Telefonunuzda GPS dəstəklənmir. Aşağıdakı düymələrdən birini seçərək vəziyyəti bildirin.'
      );
      return;
    }

    // Use fresh silently pre-warmed position (< 60s old) for instant 1-click response
    const warmed = warmedPositionRef.current;
    if (warmed && Date.now() - warmed.capturedAt < 60_000) {
      warmedPositionRef.current = null;
      submitMutation.mutate({
        source: 'GPS',
        latitude: warmed.latitude,
        longitude: warmed.longitude,
      });
      return;
    }

    // Pre-check explicit 'denied' permission state to avoid pointless waiting
    if (navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' });
        if (perm.state === 'denied') {
          setGpsFallbackNotice(
            'Brauzerdə məkan (GPS) icazəsi bloklanıb. İcazəni aktiv edin və ya aşağıdakı hazır düymələrdən birinə toxunun.'
          );
          return;
        }
      } catch {
        // Ignore Permissions API errors
      }
    }

    // Stage 1: Fast fused/network/cached OS location (resolves in 0.5-2s on 1st click, avoids cold-start GNSS 8s timeout)
    setLocatingStage('fast');
    try {
      const fastPos = await requestSinglePosition({
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 120_000,
      });

      if (!mountedRef.current) return;
      const { latitude, longitude } = fastPos.coords;
      if (isValidCoordinatePair(latitude, longitude)) {
        setLocatingStage('idle');
        submitMutation.mutate({
          source: 'GPS',
          latitude,
          longitude,
        });
        return;
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (isPermissionDeniedError(err)) {
        setLocatingStage('idle');
        setGpsFallbackNotice(
          'Məkan (GPS) icazəsi rədd edildi. Zəhmət olmasa aşağıdakı hazır düymələrdən birinə toxunun.'
        );
        return;
      }
    }

    // Stage 2: Automatic seamless fallback to direct high-accuracy GNSS satellite lock (no 2nd click required!)
    setLocatingStage('precise');
    try {
      const precisePos = await requestSinglePosition({
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 300_000,
      });

      if (!mountedRef.current) return;
      const { latitude, longitude } = precisePos.coords;
      if (isValidCoordinatePair(latitude, longitude)) {
        setLocatingStage('idle');
        submitMutation.mutate({
          source: 'GPS',
          latitude,
          longitude,
        });
        return;
      }
    } catch (err) {
      if (!mountedRef.current) return;
      if (isPermissionDeniedError(err)) {
        setLocatingStage('idle');
        setGpsFallbackNotice(
          'Məkan (GPS) icazəsi rədd edildi. Zəhmət olmasa aşağıdakı hazır düymələrdən birinə toxunun.'
        );
        return;
      }
    }

    // Both stages unavailable -> guide driver directly to Plan B buttons
    if (!mountedRef.current) return;
    setLocatingStage('idle');
    setGpsFallbackNotice(
      'GPS siqnalı alına bilmədi. Zəhmət olmasa aşağıdakı hazır düymələrdən birinə toxunun.'
    );
  }

  function handleFallbackButton(status: FallbackStatus, isProblem = false) {
    setSubmitError(null);
    submitMutation.mutate({
      source: 'FALLBACK_BUTTON',
      fallback_status: status,
      is_problem: isProblem,
      note: note.trim() || undefined,
    });
  }

  const info = infoQuery.data;
  const isLocatingGps = locatingStage !== 'idle';
  const isBusy = isLocatingGps || submitMutation.isPending;

  return (
    <div className="min-h-screen bg-canvas px-4 py-6 text-ink">
      <div className="mx-auto w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <BrandLogo size="sm" />
          {info && (
            <span className="font-mono text-xs font-semibold text-ink-muted tabular">
              {info.trip_code}
            </span>
          )}
        </div>

        {infoQuery.isLoading ? (
          <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-ink-secondary">
            <Loader2 className="h-5 w-5 animate-spin text-brand-navy" />
            <span>Məlumat yoxlanılır...</span>
          </div>
        ) : infoQuery.isError || !info ? (
          <div className="panel p-6">
            <h1 className="text-base font-semibold text-status-danger">Keçid aktiv deyil</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
              {extractApiError(infoQuery.error).message}
            </p>
          </div>
        ) : submittedResult ? (
          <div className="panel p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-status-success" />
            <h1 className="mt-3 text-lg font-semibold text-ink">Məlumat göndərildi</h1>
            <p className="mt-1 text-sm text-ink-secondary">{submittedResult.message}</p>

            <div className="mt-4 rounded-md border border-border bg-canvas p-3 text-xs">
              <div className="text-ink-muted">Qeydə alınan status / məkan:</div>
              <div className="mt-0.5 text-sm font-semibold text-ink">
                {submittedResult.saved_label}
              </div>
              <div className="mt-0.5 text-ink-muted tabular">
                Saat: {formatBakuTimeOnly(submittedResult.timestamp)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSubmittedResult(null)}
              className="btn-secondary mt-5 w-full"
            >
              Yenidən məlumat göndər
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Route Banner (Strictly Zero Client / Price Info per §6.5) */}
            <div className="panel p-5">
              <div className="text-xs font-medium text-ink-muted">
                Salam, {info.driver_first_name} • Dispetçer: {info.broker_name}
              </div>
              <h1 className="mt-1 text-lg font-bold text-ink">{info.route_label}</h1>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                Dayanacaqda olduğunuz zaman cari mövqeyinizi və ya reys vəziyyətini aşağıdakı düymə ilə bildirin.
              </p>

              {submitError && (
                <div className="mt-3 rounded-md border border-status-danger-border bg-status-danger-bg p-3 text-xs font-medium text-status-danger">
                  {submitError}
                </div>
              )}

              {/* Primary Action: 1-Click GPS (>= 56px height per §2.2) */}
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSendGps}
                className="mt-4 flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-md bg-brand-navy px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-navy-hover disabled:opacity-60"
              >
                {locatingStage === 'fast' ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Məkan təyin edilir...</span>
                  </>
                ) : locatingStage === 'precise' ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Peyk GPS siqnalı dəqiqləşdirilir...</span>
                  </>
                ) : submitMutation.isPending ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Məkan maklerə göndərilir...</span>
                  </>
                ) : (
                  <>
                    <Navigation className="h-5 w-5" />
                    <span>Məkanı avtomatik göndər (GPS)</span>
                  </>
                )}
              </button>
            </div>

            {/* Plan B Fallback Status Buttons (§3.1 Step 4 — >= 56px height, high contrast) */}
            <div
              className={`panel p-5 ${
                gpsFallbackNotice ? 'border-status-warning ring-1 ring-status-warning/40' : ''
              }`}
            >
              {gpsFallbackNotice ? (
                <p className="mb-3 rounded border border-status-warning-border bg-status-warning-bg p-2.5 text-xs font-medium text-status-warning">
                  {gpsFallbackNotice}
                </p>
              ) : (
                <p className="mb-3 text-xs font-medium text-ink-secondary">
                  GPS işləmirsə və ya icazə yoxdursa, hazır vəziyyəti seçin:
                </p>
              )}

              <div className="mb-3">
                <label htmlFor="driver-location-note" className="label-field">
                  Qısa qeyd (istəyə bağlı)
                </label>
                <input
                  id="driver-location-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Məs: Samur sərhədində növbə var"
                  className="input-field !min-h-[44px]"
                />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleFallbackButton('CUSTOMS', false)}
                  className="flex min-h-[56px] w-full items-center justify-center rounded-md border-2 border-slate-300 bg-surface px-4 text-base font-semibold text-ink transition hover:border-brand-navy hover:bg-slate-50 disabled:opacity-60"
                >
                  Gömrükdəyəm
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleFallbackButton('IN_TRANSIT', false)}
                  className="flex min-h-[56px] w-full items-center justify-center rounded-md border-2 border-slate-300 bg-surface px-4 text-base font-semibold text-ink transition hover:border-brand-navy hover:bg-slate-50 disabled:opacity-60"
                >
                  Yoldayam
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleFallbackButton('UNLOADING', false)}
                  className="flex min-h-[56px] w-full items-center justify-center rounded-md border-2 border-slate-300 bg-surface px-4 text-base font-semibold text-ink transition hover:border-brand-navy hover:bg-slate-50 disabled:opacity-60"
                >
                  Boşaltmadayam
                </button>
              </div>

              <div className="mt-4 border-t border-border pt-3.5">
                {!showProblemForm ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setShowProblemForm(true)}
                    className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-md border border-status-danger-border bg-status-danger-bg px-4 text-sm font-semibold text-status-danger transition hover:bg-red-100"
                  >
                    <AlertTriangle className="h-4 w-4" />
                    <span>Problem / Gecikmə var</span>
                  </button>
                ) : (
                  <div className="space-y-2.5 rounded-md border border-status-danger-border bg-status-danger-bg/60 p-3">
                    <p className="text-xs font-medium text-status-danger">
                      Problemin səbəbini yuxarıdakı qeyd xanasına yazıb təsdiqləyin:
                    </p>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleFallbackButton('PROBLEM', true)}
                      className="flex min-h-[56px] w-full items-center justify-center rounded-md bg-status-danger px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      Dispetçerə problem siqnalı göndər
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
