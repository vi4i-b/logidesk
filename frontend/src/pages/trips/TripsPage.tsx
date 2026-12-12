import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, Plus, Search, Upload } from 'lucide-react';
import { tripsService } from '../../services/trips.service';
import { extractApiError } from '../../lib/axios';
import type { CmrStatus, DriverType, TripStatus, TripSummaryItem } from '../../types/api';
import {
  CMR_SHORT_LABELS,
  DRIVER_RELIABILITY_META,
  DRIVER_TYPE_LABELS,
  TRIP_STATUS_LABELS,
  formatBakuTimeOnly,
  formatCurrency,
  getDriverReliability,
} from '../../utils/formatters';
import { compressDocumentImage } from '../../utils/imageCompression';
import { useToast } from '../../context/ToastContext';
import { TripCreateModal } from '../../components/trips/TripCreateModal';
import { TripDetailDrawer } from '../../components/trips/TripDetailDrawer';

const STATUS_OPTIONS: TripStatus[] = [
  'LOADING',
  'CUSTOMS',
  'IN_TRANSIT',
  'UNLOADING',
  'DELIVERED',
  'CANCELLED',
];

export function TripsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TripStatus | ''>('');
  const [cmrFilter, setCmrFilter] = useState<CmrStatus | ''>(
    (searchParams.get('cmr') as CmrStatus) || ''
  );
  const [driverTypeFilter, setDriverTypeFilter] = useState<DriverType | ''>('');
  const [isCreateOpen, setIsCreateOpen] = useState(searchParams.get('new') === '1');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(
    searchParams.get('select')
  );

  // Quick inline CMR upload target
  const cmrInputRef = useRef<HTMLInputElement | null>(null);
  const [cmrTargetTripId, setCmrTargetTripId] = useState<string | null>(null);

  useEffect(() => {
    const newFlag = searchParams.get('new');
    const selId = searchParams.get('select');
    const cmrParam = searchParams.get('cmr') as CmrStatus | null;

    if (newFlag === '1') setIsCreateOpen(true);
    if (selId) setSelectedTripId(selId);
    if (cmrParam === 'PENDING' || cmrParam === 'RECEIVED') setCmrFilter(cmrParam);
  }, [searchParams]);

  function clearUrlTriggers() {
    if (searchParams.has('new') || searchParams.has('select')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      next.delete('select');
      setSearchParams(next, { replace: true });
    }
  }

  const tripsQuery = useQuery({
    queryKey: ['trips', statusFilter, cmrFilter, driverTypeFilter, search],
    queryFn: () =>
      tripsService.getTrips({
        status: statusFilter,
        cmr_status: cmrFilter,
        driver_type: driverTypeFilter,
        search: search.trim() || undefined,
      }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TripStatus }) =>
      tripsService.updateTripStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
      notify('Reys statusu yeniləndi.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const cmrMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) =>
      tripsService.uploadTripCmr(id, file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
      notify('Möhürlü CMR əlavə olundu.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  async function handleQuickCmrFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const targetId = cmrTargetTripId;
    if (!file || !targetId) return;

    try {
      const compressed = await compressDocumentImage(file);
      cmrMutation.mutate({ id: targetId, file: compressed });
    } finally {
      setCmrTargetTripId(null);
      if (cmrInputRef.current) {
        cmrInputRef.current.value = '';
      }
    }
  }

  const trips = tripsQuery.data || [];

  return (
    <div className="space-y-5">
      {/* Hidden input for 1-click CMR upload directly from table row */}
      <input
        ref={cmrInputRef}
        type="file"
        accept="image/*,application/pdf"
        onChange={handleQuickCmrFile}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Reyslər və CMR Təqibi</h1>
          <p className="page-subtitle">
            Aktiv yükdaşımalar, 1-klik status yeniləməsi, möhürlü CMR və sürücü lokasiyaları
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="btn-primary shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Yeni reys</span>
        </button>
      </div>

      {/* Unified Filter Toolbar + Table Container */}
      <div className="panel overflow-hidden">
        <div className="border-b border-border bg-slate-50/60 p-3.5">
          <div className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Kod, marşrut, sürücü..."
                className="input-field bg-white pl-9"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as TripStatus | '')}
              className="input-field bg-white"
            >
              <option value="">Bütün statuslar</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {TRIP_STATUS_LABELS[st]}
                </option>
              ))}
            </select>

            <select
              value={cmrFilter}
              onChange={(e) => setCmrFilter(e.target.value as CmrStatus | '')}
              className="input-field bg-white"
            >
              <option value="">Bütün CMR-lər</option>
              <option value="PENDING">CMR gözlənilir</option>
              <option value="RECEIVED">CMR alındı</option>
            </select>

            <select
              value={driverTypeFilter}
              onChange={(e) => setDriverTypeFilter(e.target.value as DriverType | '')}
              className="input-field bg-white"
            >
              <option value="">Bütün sürücülər</option>
              <option value="EXTERNAL">Kənar sürücülər</option>
              <option value="OWN">Şəxsi sürücülər</option>
            </select>
          </div>

          {(search || statusFilter || cmrFilter || driverTypeFilter) && (
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-ink-muted tabular">{trips.length} reys tapıldı</span>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('');
                  setCmrFilter('');
                  setDriverTypeFilter('');
                }}
                className="font-medium text-brand-navy hover:underline"
              >
                Filtrləri sıfırla
              </button>
            </div>
          )}
        </div>

        {/* Trips Table / Mobile List */}
        {tripsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-brand-navy" />
            <span>Yüklənir...</span>
          </div>
        ) : trips.length > 0 ? (
          <>
            {/* Desktop Table — Adaptive Natural Widths, Zero Overflow at 1024px & 1440px */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="table-th">Reys / Marşrut</th>
                  <th className="table-th">Sürücü / TIR</th>
                  <th className="table-th hidden xl:table-cell">Müştəri / Marja</th>
                  <th className="table-th w-[1%]">Status</th>
                  <th className="table-th hidden xl:table-cell">CMR / Məkan</th>
                  <th className="table-th w-[1%] text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {trips.map((trip: TripSummaryItem) => {
                  const isExternal = trip.driver_type === 'EXTERNAL';
                  const isCmrDone = trip.cmr_status === 'RECEIVED';
                  const relMeta =
                    DRIVER_RELIABILITY_META[getDriverReliability(trip.driver_reliability)];

                  return (
                    <tr key={trip.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="table-td max-w-[240px]">
                        <div className="font-mono text-[11px] font-semibold text-ink-muted tabular">
                          {trip.trip_code}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedTripId(trip.id)}
                          className="mt-0.5 text-left font-semibold text-ink hover:text-brand-navy hover:underline"
                        >
                          {trip.origin.split(',')[0]} → {trip.destination.split(',')[0]}
                        </button>
                        <div className="mt-0.5 hidden truncate text-xs text-ink-muted xl:block" title={trip.cargo_desc}>
                          {trip.cargo_desc} ({trip.weight_tons} t)
                        </div>
                        {/* Compact client & net margin below xl */}
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted xl:hidden">
                          <span className="truncate">{trip.client_name}</span>
                          {trip.net_margin !== null && (
                            <span className="whitespace-nowrap font-semibold text-status-success tabular">
                              +{formatCurrency(trip.net_margin, trip.client_currency)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="table-td">
                        <div className="flex items-center gap-1.5 whitespace-nowrap font-medium text-ink">
                          <span
                            title={`Etibarlılıq: ${relMeta.label}`}
                            aria-label={`Etibarlılıq: ${relMeta.label}`}
                            className={`h-2 w-2 shrink-0 rounded-full ${relMeta.dotClass}`}
                          />
                          <span>{trip.driver_name}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
                          <span className="plate-tag">{trip.truck_plate}</span>
                          <span
                            className={`inline-flex shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              isExternal
                                ? 'bg-teal-50 text-brand-teal ring-1 ring-inset ring-teal-200/70'
                                : 'bg-slate-100 text-ink-secondary ring-1 ring-inset ring-border'
                            }`}
                          >
                            {isExternal ? 'Kənar' : 'Şəxsi'}
                          </span>
                        </div>
                      </td>

                      <td className="table-td hidden max-w-[200px] tabular xl:table-cell">
                        <div className="truncate text-xs font-medium text-ink" title={trip.client_name}>
                          {trip.client_name}
                        </div>
                        <div className="mt-0.5 whitespace-nowrap text-xs text-ink-secondary">
                          {formatCurrency(trip.client_price, trip.client_currency)} /{' '}
                          {formatCurrency(trip.driver_price, trip.driver_currency)}
                        </div>
                        {trip.net_margin !== null && (
                          <div className="mt-0.5 whitespace-nowrap text-xs font-semibold text-status-success">
                            +{formatCurrency(trip.net_margin, trip.client_currency)}
                          </div>
                        )}
                      </td>

                      <td className="table-td w-[1%] whitespace-nowrap">
                        <select
                          aria-label={`${trip.trip_code} statusu`}
                          value={trip.status}
                          onChange={(e) =>
                            statusMutation.mutate({
                              id: trip.id,
                              status: e.target.value as TripStatus,
                            })
                          }
                          className="h-[32px] w-[124px] rounded-md border border-slate-300/90 bg-white px-2 py-1 text-xs font-medium text-ink transition-colors hover:border-slate-400 focus:border-brand-navy focus:outline-none focus:ring-2 focus:ring-brand-navy/15"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {TRIP_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        {/* Compact CMR badge below xl */}
                        <div className="mt-1.5 flex items-center gap-1.5 xl:hidden">
                          <span
                            className={`status-pill !px-2 !py-0.5 !text-[10px] ${
                              isCmrDone
                                ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800'
                                : 'border-amber-200/90 bg-amber-50 text-amber-800'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                isCmrDone ? 'bg-emerald-600' : 'bg-amber-500'
                              }`}
                            />
                            <span>{CMR_SHORT_LABELS[trip.cmr_status]}</span>
                          </span>
                          {!isCmrDone && (
                            <button
                              type="button"
                              onClick={() => {
                                setCmrTargetTripId(trip.id);
                                cmrInputRef.current?.click();
                              }}
                              aria-label="Möhürlü CMR yüklə"
                              title="Möhürlü CMR yüklə"
                              className="inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded border border-border bg-surface text-ink-secondary hover:bg-slate-50 hover:text-ink"
                            >
                              <Upload aria-hidden="true" className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="table-td hidden max-w-[200px] xl:table-cell">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className={`status-pill !px-2 !py-0.5 !text-[11px] ${
                              isCmrDone
                                ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800'
                                : 'border-amber-200/90 bg-amber-50 text-amber-800'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                isCmrDone ? 'bg-emerald-600' : 'bg-amber-500'
                              }`}
                            />
                            <span>{CMR_SHORT_LABELS[trip.cmr_status]}</span>
                          </span>

                          {!isCmrDone && (
                            <button
                              type="button"
                              onClick={() => {
                                setCmrTargetTripId(trip.id);
                                cmrInputRef.current?.click();
                              }}
                              aria-label="Möhürlü CMR yüklə"
                              title="Möhürlü CMR yüklə"
                              className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded border border-border bg-surface text-ink-secondary transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
                            >
                              <Upload aria-hidden="true" className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        <div className="mt-1 text-xs">
                          {trip.latest_location ? (
                            <span
                              className={`block truncate ${
                                trip.latest_location.is_problem
                                  ? 'font-medium text-status-danger'
                                  : 'text-ink-secondary'
                              }`}
                              title={`${formatBakuTimeOnly(trip.latest_location.created_at)} — ${trip.latest_location.location_label}`}
                            >
                              {formatBakuTimeOnly(trip.latest_location.created_at)} —{' '}
                              {trip.latest_location.location_label}
                            </span>
                          ) : (
                            <span className="whitespace-nowrap text-ink-muted">
                              {isExternal ? 'Məkan gözlənilir' : 'Şəxsi GPS'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="table-td w-[1%] whitespace-nowrap text-right">
                        <div className="inline-flex shrink-0 items-center justify-end gap-1.5">
                          <Link
                            to={`/zayavka?trip=${trip.id}`}
                            aria-label={`${trip.trip_code} üçün Zayavka PDF yarat`}
                            title="Zayavka PDF yarat"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
                          >
                            <FileText aria-hidden="true" className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setSelectedTripId(trip.id)}
                            className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-slate-300 hover:bg-slate-50"
                          >
                            Detallar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile / Tablet Rows */}
          <div className="divide-y divide-border lg:hidden">
            {trips.map((trip) => {
              const isCmrDone = trip.cmr_status === 'RECEIVED';
              const relMeta =
                DRIVER_RELIABILITY_META[getDriverReliability(trip.driver_reliability)];

              return (
                <div key={trip.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold text-ink-muted tabular">
                        {trip.trip_code}
                      </span>
                      <h3 className="text-sm font-semibold text-ink">
                        {trip.origin.split(',')[0]} → {trip.destination.split(',')[0]}
                      </h3>
                    </div>

                    <select
                      value={trip.status}
                      onChange={(e) =>
                        statusMutation.mutate({
                          id: trip.id,
                          status: e.target.value as TripStatus,
                        })
                      }
                      className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-ink"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {TRIP_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                    <span className="font-medium text-ink">{trip.driver_name}</span>
                    <span className={`status-pill !px-1.5 !py-0.5 !text-[10px] ${relMeta.pillClass}`}>
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                      />
                      <span>{relMeta.label}</span>
                    </span>
                    <span className="plate-tag">{trip.truck_plate}</span>
                    <span>{DRIVER_TYPE_LABELS[trip.driver_type]}</span>
                  </div>

                  {trip.latest_location && (
                    <div
                      className={`mt-2 text-xs ${
                        trip.latest_location.is_problem
                          ? 'font-medium text-status-danger'
                          : 'text-brand-teal'
                      }`}
                    >
                      {formatBakuTimeOnly(trip.latest_location.created_at)} —{' '}
                      {trip.latest_location.location_label}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <span
                      className={`text-xs font-medium ${
                        isCmrDone ? 'text-status-success' : 'text-status-warning'
                      }`}
                    >
                      {CMR_SHORT_LABELS[trip.cmr_status]}
                    </span>

                    <div className="flex items-center gap-2">
                      {!isCmrDone && (
                        <button
                          type="button"
                          onClick={() => {
                            setCmrTargetTripId(trip.id);
                            cmrInputRef.current?.click();
                          }}
                          className="btn-secondary !min-h-[40px] !px-3 !py-1.5 !text-xs"
                        >
                          CMR yüklə
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedTripId(trip.id)}
                        className="btn-primary !min-h-[40px] !px-3.5 !py-1.5 !text-xs"
                      >
                        Detallar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="py-16 text-center">
          <p className="text-sm font-medium text-ink">Reys tapılmadı</p>
          <p className="mt-1 text-xs text-ink-muted">
            Filtrləri sıfırlayın və ya yeni yükdaşıma reysi əlavə edin.
          </p>
        </div>
      )}
      </div>

      {/* Create Modal */}
      {isCreateOpen && (
        <TripCreateModal
          onClose={() => {
            setIsCreateOpen(false);
            clearUrlTriggers();
          }}
          onCreated={(created) => {
            setIsCreateOpen(false);
            clearUrlTriggers();
            queryClient.invalidateQueries({ queryKey: ['trips'] });
            queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
            notify(`${created.trip_code} nömrəli reys yaradıldı.`);
          }}
        />
      )}

      {/* Detail Slide-over Drawer */}
      {selectedTripId && (
        <TripDetailDrawer
          tripId={selectedTripId}
          onClose={() => {
            setSelectedTripId(null);
            clearUrlTriggers();
          }}
        />
      )}
    </div>
  );
}
