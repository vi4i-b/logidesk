import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Loader2,
  PowerOff,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { authService } from '../../services/auth.service';
import { useAuth } from '../../context/AuthContext';
import { extractApiError } from '../../lib/axios';
import type { AccountStatus, Broker } from '../../types/api';
import {
  formatAzPhoneInput,
  formatBakuDateTime,
  isValidAzPhone,
  normalizeAzPhone,
} from '../../utils/formatters';
import { useToast } from '../../context/ToastContext';

const STATUS_META: Record<
  AccountStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  PENDING_APPROVAL: {
    label: 'Təsdiq gözləyir',
    dotClass: 'bg-amber-500',
    badgeClass: 'border-amber-200/90 bg-amber-50 text-amber-800',
  },
  ACTIVE: {
    label: 'Aktiv',
    dotClass: 'bg-emerald-600',
    badgeClass: 'border-emerald-200/90 bg-emerald-50 text-emerald-800',
  },
  SUSPENDED: {
    label: 'Dayandırılıb',
    dotClass: 'bg-red-600',
    badgeClass: 'border-red-200/90 bg-red-50 text-red-700',
  },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'L';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AdminBrokersPage() {
  const { broker: currentAdmin } = useAuth();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [statusFilter, setStatusFilter] = useState<AccountStatus | ''>('');
  const [search, setSearch] = useState('');

  const brokersQuery = useQuery({
    queryKey: ['admin-brokers', statusFilter],
    queryFn: () => authService.listBrokers(statusFilter),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AccountStatus }) =>
      authService.updateBrokerStatus(id, status),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['admin-brokers'] });
      notify(
        `${updated.full_name} hesabı "${STATUS_META[updated.status].label}" statusuna keçirildi.`
      );
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const allBrokers = brokersQuery.data || [];

  const brokers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allBrokers;
    return allBrokers.filter(
      (b) =>
        b.full_name.toLowerCase().includes(q) ||
        (b.company_name || '').toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q)
    );
  }, [allBrokers, search]);

  return (
    <div className="space-y-5">
      {/* Compact Page Header */}
      <div className="flex flex-col gap-1">
        <h1 className="page-title">Hesab Təsdiqi və Sistem İdarəetməsi</h1>
        <p className="page-subtitle">
          Avtomatik WhatsApp bağlantısı, pilot qeydiyyat müraciətləri və makler hesablarına nəzarət
        </p>
      </div>

      {/* Built-in WhatsApp QR Connection & Live Test Panel */}
      <WhatsAppConnectionPanel />

      {/* Unified Card: Filter Toolbar + Adaptive Non-Overlapping Table */}
      <div className="panel overflow-hidden">
        <div className="table-toolbar">
          <div className="relative w-full sm:max-w-xs">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="İstifadəçi, şirkət və ya telefon axtar"
              placeholder="Ad, şirkət və ya telefon..."
              className="input-field !h-[36px] bg-white pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              role="status"
              aria-atomic="true"
              className="hidden text-xs text-ink-muted tabular sm:inline"
            >
              {brokers.length} hesab
            </span>

            <div
              role="group"
              aria-label="Status filtri"
              className="inline-flex flex-wrap rounded-md border border-border bg-surface p-0.5"
            >
              {(
                [
                  { value: '', label: 'Hamısı' },
                  { value: 'PENDING_APPROVAL', label: 'Gözləyənlər' },
                  { value: 'ACTIVE', label: 'Aktiv' },
                  { value: 'SUSPENDED', label: 'Dayandırılan' },
                ] as const
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setStatusFilter(item.value)}
                  className={`h-[32px] whitespace-nowrap rounded px-2.5 text-xs font-medium transition-colors ${
                    statusFilter === item.value
                      ? 'bg-rail text-white shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {brokersQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-ink-secondary">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-navy" />
            <span>İstifadəçilər yüklənir...</span>
          </div>
        ) : brokers.length > 0 ? (
          <>
            {/* Desktop / Split-Screen Adaptive Table — Natural Sizing, Zero Overlap */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="table-th">İstifadəçi</th>
                    <th className="table-th">Əlaqə</th>
                    <th className="table-th hidden xl:table-cell">Müraciət tarixi</th>
                    <th className="table-th w-[1%]">Status</th>
                    <th className="table-th w-[1%] text-right">Əməliyyat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {brokers.map((item: Broker) => {
                    const meta = STATUS_META[item.status];
                    const isSelf = item.id === currentAdmin?.id;
                    const isBusy =
                      statusMutation.isPending && statusMutation.variables?.id === item.id;

                    return (
                      <tr key={item.id} className="transition-colors hover:bg-slate-50/80">
                        {/* Identity Cell: Avatar + Name + Role + Company */}
                        <td className="table-td">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              aria-hidden="true"
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                                item.role === 'ADMIN'
                                  ? 'bg-rail text-white'
                                  : 'border border-border bg-slate-100 text-ink-secondary'
                              }`}
                            >
                              {getInitials(item.full_name)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium text-ink">
                                  {item.full_name}
                                </span>
                                {item.role === 'ADMIN' && (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-secondary ring-1 ring-inset ring-border">
                                    <ShieldCheck aria-hidden="true" className="h-2.5 w-2.5" />
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate text-xs text-ink-muted">
                                {item.company_name || 'Şirkət qeyd edilməyib'}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Phone (+ compact date below xl) */}
                        <td className="table-td whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-ink tabular">
                            {item.phone}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-muted tabular xl:hidden">
                            {formatBakuDateTime(item.created_at)}
                          </div>
                        </td>

                        {/* Dedicated Date column on xl+ */}
                        <td className="table-td hidden whitespace-nowrap text-xs text-ink-muted tabular xl:table-cell">
                          {formatBakuDateTime(item.created_at)}
                        </td>

                        {/* Status Pill — guaranteed natural width */}
                        <td className="table-td w-[1%] whitespace-nowrap">
                          <span className={`status-pill ${meta.badgeClass}`}>
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
                            />
                            <span>{meta.label}</span>
                          </span>
                        </td>

                        {/* Row Actions — guaranteed natural width, never collides with Status */}
                        <td className="table-td w-[1%] whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {item.status !== 'ACTIVE' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  statusMutation.mutate({ id: item.id, status: 'ACTIVE' })
                                }
                                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-brand-teal px-3 text-xs font-medium text-white shadow-[0_1px_1px_rgba(15,118,110,0.18)] transition-colors hover:bg-brand-teal-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-55"
                              >
                                {isBusy ? (
                                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                                )}
                                <span>Aktiv et</span>
                              </button>
                            )}

                            {item.status !== 'SUSPENDED' && !isSelf && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  statusMutation.mutate({ id: item.id, status: 'SUSPENDED' })
                                }
                                className="btn-ghost-danger"
                              >
                                Dayandır
                              </button>
                            )}

                            {isSelf && (
                              <span className="text-[11px] font-medium text-ink-muted">
                                Cari hesab
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-border md:hidden">
              {brokers.map((item: Broker) => {
                const meta = STATUS_META[item.status];
                const isSelf = item.id === currentAdmin?.id;
                const isBusy = statusMutation.isPending && statusMutation.variables?.id === item.id;

                return (
                  <div key={item.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-ink">{item.full_name}</span>
                          {item.role === 'ADMIN' && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                              ADMIN
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-ink-muted">
                          {item.company_name || 'Şirkət qeyd edilməyib'}
                        </div>
                        <div className="mt-1 font-mono text-xs text-ink-secondary tabular">
                          {item.phone}
                        </div>
                      </div>
                      <span className={`status-pill ${meta.badgeClass}`}>
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`}
                        />
                        <span>{meta.label}</span>
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                      <span className="text-[11px] text-ink-muted tabular">
                        {formatBakuDateTime(item.created_at)}
                      </span>
                      <div className="flex items-center gap-2">
                        {item.status !== 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => statusMutation.mutate({ id: item.id, status: 'ACTIVE' })}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-brand-teal px-3 text-xs font-medium text-white hover:bg-brand-teal-hover disabled:opacity-55"
                          >
                            <Check aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>Aktiv et</span>
                          </button>
                        )}
                        {item.status !== 'SUSPENDED' && !isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              statusMutation.mutate({ id: item.id, status: 'SUSPENDED' })
                            }
                            className="btn-ghost-danger !min-h-[40px] !px-3"
                          >
                            Dayandır
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="py-16 text-center">
            <p className="text-sm font-medium text-ink">Qeydiyyat tapılmadı</p>
            <p className="mt-1 text-xs text-ink-muted">
              Seçilmiş status və ya axtarış sorğusu üzrə hesab mövcud deyil.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// Built-in WhatsApp QR Connection Panel (Admin Only)
// ============================================================================

function WhatsAppConnectionPanel() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [testPhone, setTestPhone] = useState('+994 ');
  const prevConnectedRef = useRef<boolean>(false);

  const waQuery = useQuery({
    queryKey: ['admin-whatsapp-status'],
    queryFn: () => authService.getWhatsAppStatus(),
    refetchInterval: (query) => {
      const st = query.state.data?.state;
      if (st === 'CONNECTING' || st === 'QR_READY') {
        return 2500;
      }
      return 15_000;
    },
  });

  useEffect(() => {
    const isNowConnected = Boolean(waQuery.data?.automated_ready);
    if (isNowConnected && !prevConnectedRef.current && waQuery.data?.state === 'CONNECTED') {
      notify(
        `WhatsApp uğurla qoşuldu${waQuery.data.phone_number ? ` (${waQuery.data.phone_number})` : ''}. Avtomatik göndəriş aktivdir.`
      );
      queryClient.invalidateQueries({ queryKey: ['trip-detail'] });
    }
    prevConnectedRef.current = isNowConnected;
  }, [waQuery.data?.automated_ready, waQuery.data?.state, waQuery.data?.phone_number, notify, queryClient]);

  const connectMutation = useMutation({
    mutationFn: () => authService.connectWhatsApp(),
    onSuccess: (data) => {
      queryClient.setQueryData(['admin-whatsapp-status'], data);
      if (data.state === 'QR_READY') {
        notify('QR kod hazırdır — WhatsApp tətbiqindən "Bağlı cihazlar" ilə oxudun.', 'info');
      } else if (data.connected) {
        notify('WhatsApp artıq qoşuludur.');
      }
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => authService.disconnectWhatsApp(),
    onSuccess: (data) => {
      queryClient.setQueryData(['admin-whatsapp-status'], data);
      queryClient.invalidateQueries({ queryKey: ['trip-detail'] });
      notify('WhatsApp bağlantısı kəsildi və sessiya təmizləndi.', 'info');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const testMutation = useMutation({
    mutationFn: (phone: string) => authService.sendTestWhatsApp(phone),
    onSuccess: (res) => {
      notify(`Test mesajı ${res.phone} nömrəsinə avtomatik göndərildi.`);
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  function handleTestSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValidAzPhone(testPhone)) {
      notify('Düzgün +994 WhatsApp nömrəsi daxil edin.', 'error');
      return;
    }
    testMutation.mutate(normalizeAzPhone(testPhone));
  }

  const wa = waQuery.data;
  const isReady = Boolean(wa?.automated_ready);
  const isBusy = connectMutation.isPending || disconnectMutation.isPending;

  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-slate-50/70 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-teal-soft text-brand-teal">
            <Smartphone aria-hidden="true" className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">Avtomatik WhatsApp Bağlantısı</h2>
            <p className="text-xs text-ink-muted">
              1 kliklə və 10:00 / 18:00 qrafiki ilə sürücülərə avtomatik lokasiya sorğusu göndərişi
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {waQuery.isLoading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              Yoxlanılır...
            </span>
          ) : isReady ? (
            <span className="status-pill border-emerald-200/90 bg-emerald-50 text-emerald-800">
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>
                Qoşuludur{wa?.phone_number ? ` • ${wa.phone_number}` : ''}
              </span>
            </span>
          ) : wa?.state === 'QR_READY' ? (
            <span className="status-pill border-amber-200/90 bg-amber-50 text-amber-800">
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
              <span>QR skan gözlənilir</span>
            </span>
          ) : wa?.state === 'CONNECTING' ? (
            <span className="status-pill border-border bg-slate-100 text-ink-secondary">
              <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
              <span>Bağlanır...</span>
            </span>
          ) : (
            <span className="status-pill border-border bg-slate-100 text-ink-secondary">
              <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>Qoşulmayıb</span>
            </span>
          )}
        </div>
      </div>

      <div className="p-5">
        {wa?.last_error && !isReady && (
          <div className="mb-4 rounded-md border border-status-warning-border bg-status-warning-bg px-3.5 py-2.5 text-xs text-status-warning">
            {wa.last_error}
          </div>
        )}

        {isReady ? (
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1 text-xs">
              <div className="font-medium text-ink">
                {wa?.external_provider_configured
                  ? `Xarici WhatsApp API (${wa.active_provider}) aktivdir`
                  : `Daxili WhatsApp sessiyası aktivdir${wa?.push_name ? ` (${wa.push_name})` : ''}`}
              </div>
              <p className="text-ink-secondary">
                Reyslər bölməsindəki <strong>WhatsApp sorğusu göndər</strong> düyməsi və saat 10:00 /
                18:00 avtomatik cədvəli artıq birbaşa sürücülərin nömrəsinə mesaj göndərir.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <form onSubmit={handleTestSubmit} className="flex items-end gap-2">
                <div>
                  <label htmlFor="wa-test-phone" className="label-field">
                    Test mesajı göndər
                  </label>
                  <input
                    id="wa-test-phone"
                    type="tel"
                    inputMode="tel"
                    value={testPhone}
                    onChange={(e) => setTestPhone(formatAzPhoneInput(e.target.value))}
                    placeholder="+994 50 123 45 67"
                    className="input-field !h-[38px] w-44 tabular"
                  />
                </div>
                <button
                  type="submit"
                  disabled={testMutation.isPending}
                  className="btn-accent !h-[38px] !px-3 !text-xs"
                >
                  {testMutation.isPending ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  <span>Test göndər</span>
                </button>
              </form>

              {!wa?.external_provider_configured && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => disconnectMutation.mutate()}
                  className="btn-ghost-danger !h-[38px] !px-3"
                >
                  {disconnectMutation.isPending ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PowerOff aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  <span>Bağlantını kəs</span>
                </button>
              )}
            </div>
          </div>
        ) : wa?.state === 'QR_READY' && wa.qr_data_url ? (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <div className="shrink-0 rounded-lg border border-border bg-white p-2.5 shadow-xs">
              <img
                src={wa.qr_data_url}
                alt="LogiDesk WhatsApp QR kodu"
                className="h-52 w-52 object-contain"
              />
            </div>
            <div className="flex-1 space-y-3 text-xs">
              <div className="text-sm font-semibold text-ink">
                Telefonunuzla QR kodu oxudun
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed text-ink-secondary">
                <li>İş WhatsApp nömrənizin olduğu telefonda <strong>WhatsApp</strong> tətbiqini açın.</li>
                <li>
                  <strong>Ayarlar → Bağlı cihazlar (Linked Devices) → Cihaz bağla</strong> seçin.
                </li>
                <li>Kameranı bu QR koda yönəldin — təsdiqlənən kimi ekran avtomatik yenilənəcək.</li>
              </ol>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
                  <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin text-brand-teal" />
                  Skan gözlənilir...
                </span>
                <button
                  type="button"
                  onClick={() => waQuery.refetch()}
                  className="btn-secondary !h-[34px] !px-2.5 !text-xs"
                >
                  <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  <span>Yenilə</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => disconnectMutation.mutate()}
                  className="btn-ghost-danger !h-[34px] !px-2.5"
                >
                  Ləğv et
                </button>
              </div>
            </div>
          </div>
        ) : wa?.state === 'CONNECTING' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-2.5 text-xs text-ink-secondary">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-navy" />
              <span>WhatsApp Web bağlantısı açılır və QR kod hazırlanır (bir neçə saniyə)...</span>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => disconnectMutation.mutate()}
              className="btn-secondary !h-[34px] !px-2.5 !text-xs"
            >
              Dayandır
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 text-xs">
              <div className="font-medium text-ink">
                Əlavə servisə ehtiyac olmadan LogiDesk içindən birbaşa qoşun
              </div>
              <p className="leading-relaxed text-ink-secondary">
                <strong>QR kod yarat</strong> düyməsini basıb iş WhatsApp nömrənizi skan edin.
                Sessiya PostgreSQL bazasında saxlanılır və server yenilənəndə də aktiv qalır.
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => connectMutation.mutate()}
              className="btn-accent shrink-0"
            >
              {connectMutation.isPending ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode aria-hidden="true" className="h-4 w-4" />
              )}
              <span>QR kod yarat</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
