import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { crmService } from '../../services/crm.service';
import { tripsService } from '../../services/trips.service';
import { extractApiError } from '../../lib/axios';
import type { CreateTripRequest, CurrencyCode, TrackSchedule, TripSummaryItem } from '../../types/api';
import {
  DRIVER_RELIABILITY_LABELS,
  DRIVER_RELIABILITY_META,
  DRIVER_TYPE_LABELS,
  formatCurrency,
  getDaysFromNowIsoDate,
  getDriverReliability,
} from '../../utils/formatters';

interface TripCreateModalProps {
  onClose: () => void;
  onCreated: (trip: TripSummaryItem) => void;
}

export function TripCreateModal({ onClose, onCreated }: TripCreateModalProps) {
  const clientsQuery = useQuery({
    queryKey: ['clients', ''],
    queryFn: () => crmService.getClients(),
  });

  const driversQuery = useQuery({
    queryKey: ['drivers', '', ''],
    queryFn: () => crmService.getDrivers(),
  });

  const clients = clientsQuery.data || [];
  const drivers = driversQuery.data || [];

  const [clientId, setClientId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [cargoDesc, setCargoDesc] = useState('');
  const [weightTons, setWeightTons] = useState('20');
  const [clientPrice, setClientPrice] = useState('');
  const [clientCurrency, setClientCurrency] = useState<CurrencyCode>('USD');
  const [driverPrice, setDriverPrice] = useState('');
  const [driverCurrency, setDriverCurrency] = useState<CurrencyCode>('USD');
  const [trackSchedule, setTrackSchedule] = useState<TrackSchedule>('ONCE_DAILY');
  const [paymentDueDate, setPaymentDueDate] = useState(() => getDaysFromNowIsoDate(10));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!clientId && clients.length > 0) {
      setClientId(clients[0].id);
    }
  }, [clientId, clients]);

  useEffect(() => {
    if (!driverId && drivers.length > 0) {
      setDriverId(drivers[0].id);
    }
  }, [driverId, drivers]);

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.id === driverId) || null,
    [drivers, driverId]
  );

  // Business Rule: OWN driver forces track_schedule = 'NONE'
  useEffect(() => {
    if (selectedDriver?.driver_type === 'OWN') {
      setTrackSchedule('NONE');
    } else if (selectedDriver?.driver_type === 'EXTERNAL' && trackSchedule === 'NONE') {
      setTrackSchedule('ONCE_DAILY');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDriver?.id, selectedDriver?.driver_type]);

  const liveMargin = useMemo(() => {
    const cp = Number(clientPrice) || 0;
    const dp = Number(driverPrice) || 0;
    if (cp <= 0 || dp <= 0) return null;
    if (clientCurrency !== driverCurrency) return 'MULTI';
    return cp - dp;
  }, [clientPrice, driverPrice, clientCurrency, driverCurrency]);

  const createMutation = useMutation({
    mutationFn: (payload: CreateTripRequest) => tripsService.createTrip(payload),
    onSuccess: (created) => onCreated(created),
    onError: (err) => setErrorMsg(extractApiError(err).message),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!clientId || !driverId) {
      setErrorMsg('Bazadan yük yiyəsi və sürücü seçilməlidir.');
      return;
    }
    if (!origin.trim() || !destination.trim()) {
      setErrorMsg('Yükləmə və boşaltma məntəqələrini daxil edin.');
      return;
    }

    const cp = Number(clientPrice);
    const dp = Number(driverPrice);
    if (!cp || cp <= 0 || !dp || dp <= 0) {
      setErrorMsg('Müştəri və sürücü qiymətlərini düzgün daxil edin.');
      return;
    }

    createMutation.mutate({
      client_id: clientId,
      driver_id: driverId,
      origin: origin.trim(),
      destination: destination.trim(),
      cargo_desc: cargoDesc.trim() || 'Standart yük',
      weight_tons: Number(weightTons) || 20,
      client_price: cp,
      client_currency: clientCurrency,
      driver_price: dp,
      driver_currency: driverCurrency,
      track_schedule: selectedDriver?.driver_type === 'OWN' ? 'NONE' : trackSchedule,
      payment_due_date: paymentDueDate,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="panel max-h-[92vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl sm:p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Yeni reys qeydiyyatı</h2>
            <p className="text-xs text-ink-muted">
              Marşrut, daşıyıcı, ikivalyutalı qiymət və avtomatik lokasiya qrafiki
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bağla"
            className="rounded p-1 text-ink-muted hover:bg-slate-100 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 rounded-md border border-status-danger-border bg-status-danger-bg px-3 py-2 text-xs text-status-danger">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Client & Driver */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Yük yiyəsi (Müştəri)</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="input-field"
                required
              >
                {clients.length === 0 && <option value="">Əvvəlcə Baza-dan müştəri yaradın</option>}
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-field">Sürücü və nəqliyyat</label>
              <select
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
                className="input-field"
                required
              >
                {drivers.length === 0 && <option value="">Əvvəlcə Baza-dan sürücü yaradın</option>}
                {drivers.map((d) => {
                  const relLabel = DRIVER_RELIABILITY_LABELS[getDriverReliability(d.reliability_tier)];
                  return (
                    <option key={d.id} value={d.id}>
                      {d.full_name} — {d.truck_plate} ({DRIVER_TYPE_LABELS[d.driver_type]} • {relLabel})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Selected Driver Reliability & Notes Preview */}
          {selectedDriver && (() => {
            const relKey = getDriverReliability(selectedDriver.reliability_tier);
            const relMeta = DRIVER_RELIABILITY_META[relKey];
            if (relKey !== 'LOW' && !selectedDriver.notes) {
              return (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-canvas px-3 py-2 text-xs">
                  <span className="text-ink-muted">Sürücü statusu:</span>
                  <span className={`status-pill !px-2 !py-0.5 !text-[11px] ${relMeta.pillClass}`}>
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                    />
                    <span>{relMeta.label}</span>
                  </span>
                  <span className="text-ink-muted">{relMeta.description}</span>
                </div>
              );
            }
            return (
              <div
                className={`rounded-md border px-3 py-2.5 text-xs ${
                  relKey === 'LOW'
                    ? 'border-status-danger-border bg-status-danger-bg/60'
                    : 'border-border bg-canvas'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`status-pill !px-2 !py-0.5 !text-[11px] ${relMeta.pillClass}`}>
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                    />
                    <span>{relMeta.label}</span>
                  </span>
                  <span className="text-ink-secondary">{relMeta.description}</span>
                </div>
                {selectedDriver.notes && (
                  <p className="mt-1.5 leading-relaxed text-ink-secondary">
                    <span className="font-medium text-ink">Haqqında:</span> {selectedDriver.notes}
                  </p>
                )}
              </div>
            );
          })()}

          {/* Origin & Destination */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Yükləmə ünvanı (Haradan)</label>
              <input
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="Bakı, Azərbaycan"
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="label-field">Boşaltma ünvanı (Haraya)</label>
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Moskva, Rusiya"
                className="input-field"
                required
              />
            </div>
          </div>

          {/* Cargo & Weight */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="label-field">Yükün təsviri və temperatur rejimi</label>
              <input
                type="text"
                value={cargoDesc}
                onChange={(e) => setCargoDesc(e.target.value)}
                placeholder="Təzə alma (Ref +4°C)"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-field">Çəki (ton)</label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                value={weightTons}
                onChange={(e) => setWeightTons(e.target.value)}
                className="input-field tabular"
              />
            </div>
          </div>

          {/* Dual-Currency Pricing & Live Margin */}
          <div className="rounded-md border border-border bg-slate-50/70 p-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="label-field">Müştəri qiyməti (Alacaq)</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={clientPrice}
                    onChange={(e) => setClientPrice(e.target.value)}
                    placeholder="3200"
                    className="input-field bg-white tabular"
                    required
                  />
                  <select
                    value={clientCurrency}
                    onChange={(e) => {
                      const val = e.target.value as CurrencyCode;
                      setClientCurrency(val);
                      setDriverCurrency(val);
                    }}
                    className="input-field !w-24 shrink-0 bg-white font-semibold"
                  >
                    <option value="USD">USD</option>
                    <option value="AZN">AZN</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label-field">Sürücü qiyməti (Verəcək)</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={driverPrice}
                    onChange={(e) => setDriverPrice(e.target.value)}
                    placeholder="2850"
                    className="input-field bg-white tabular"
                    required
                  />
                  <select
                    value={driverCurrency}
                    onChange={(e) => setDriverCurrency(e.target.value as CurrencyCode)}
                    className="input-field !w-24 shrink-0 bg-white font-semibold"
                  >
                    <option value="USD">USD</option>
                    <option value="AZN">AZN</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Live Margin Calculation */}
            <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs">
              <span className="text-ink-secondary">Hesablanan xalis marja:</span>
              {liveMargin === null ? (
                <span className="text-ink-muted">Qiymətləri daxil edin</span>
              ) : liveMargin === 'MULTI' ? (
                <span className="font-medium text-ink-secondary">
                  Fərqli valyutalar (Kassada ayrı uçota alınır)
                </span>
              ) : (
                <span
                  className={`font-semibold tabular ${
                    liveMargin >= 0 ? 'text-status-success' : 'text-status-danger'
                  }`}
                >
                  {liveMargin >= 0 ? '+' : ''}
                  {formatCurrency(liveMargin, clientCurrency)}
                </span>
              )}
            </div>
          </div>

          {/* WhatsApp Tracking Schedule & Payment Due Date */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Avtomatik WhatsApp məkan sorğusu</label>
              {selectedDriver?.driver_type === 'OWN' ? (
                <div className="flex min-h-[44px] items-center rounded-md border border-border bg-slate-100 px-3 text-xs text-ink-muted">
                  Şəxsi sürücü üçün deaktivdir (öz GPS sistemi var)
                </div>
              ) : (
                <select
                  value={trackSchedule}
                  onChange={(e) => setTrackSchedule(e.target.value as TrackSchedule)}
                  className="input-field"
                >
                  <option value="ONCE_DAILY">Gündə 1 dəfə (10:00)</option>
                  <option value="TWICE_DAILY">Gündə 2 dəfə (10:00 və 18:00)</option>
                  <option value="NONE">Avtomatik sorğu göndərmə</option>
                </select>
              )}
            </div>

            <div>
              <label className="label-field">Müştəri ödənişinin son tarixi</label>
              <input
                type="date"
                value={paymentDueDate}
                onChange={(e) => setPaymentDueDate(e.target.value)}
                className="input-field tabular"
                required
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="btn-secondary">
              İmtina
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || clients.length === 0 || drivers.length === 0}
              className="btn-primary"
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Reysi yarat</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
