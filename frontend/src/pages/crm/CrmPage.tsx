import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { crmService } from '../../services/crm.service';
import { extractApiError } from '../../lib/axios';
import type {
  Client,
  CreateClientRequest,
  CreateDriverRequest,
  Driver,
  DriverReliability,
  DriverType,
} from '../../types/api';
import {
  DRIVER_RELIABILITY_META,
  DRIVER_TYPE_LABELS,
  formatAzPhoneInput,
  formatBakuDateOnly,
  getDriverReliability,
  isValidAzPhone,
  normalizeAzPhone,
} from '../../utils/formatters';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DriverGalleryModal } from '../../components/crm/DriverGalleryModal';

type CrmTab = 'DRIVERS' | 'CLIENTS';

const TRUCK_TYPES = [
  'Refrijerator (20t)',
  'Refrijerator (22t)',
  'Tentli TIR (22t)',
  'Meqa Tent (105 m³)',
  'Konteyner Daşıyıcı',
];

export function CrmPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<CrmTab>('DRIVERS');

  // Drivers state
  const [driverTypeFilter, setDriverTypeFilter] = useState<DriverType | ''>('');
  const [driverReliabilityFilter, setDriverReliabilityFilter] = useState<DriverReliability | ''>('');
  const [driverSearch, setDriverSearch] = useState('');
  const [isDriverModalOpen, setIsDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [galleryDriver, setGalleryDriver] = useState<Driver | null>(null);
  const [driverToDelete, setDriverToDelete] = useState<Driver | null>(null);

  // Clients state
  const [clientSearch, setClientSearch] = useState('');
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);

  const driversQuery = useQuery({
    queryKey: ['drivers', driverTypeFilter, driverReliabilityFilter, driverSearch],
    queryFn: () =>
      crmService.getDrivers({
        type: driverTypeFilter,
        reliability: driverReliabilityFilter,
        search: driverSearch.trim() || undefined,
      }),
  });

  const clientsQuery = useQuery({
    queryKey: ['clients', clientSearch],
    queryFn: () =>
      crmService.getClients({
        search: clientSearch.trim() || undefined,
      }),
  });

  const deleteDriverMutation = useMutation({
    mutationFn: (id: string) => crmService.deleteDriver(id),
    onSuccess: () => {
      setDriverToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['drivers'] });
      notify('Sürücü bazadan silindi.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const deleteClientMutation = useMutation({
    mutationFn: (id: string) => crmService.deleteClient(id),
    onSuccess: () => {
      setClientToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      notify('Yük yiyəsi bazadan silindi.');
    },
    onError: (err) => notify(extractApiError(err).message, 'error'),
  });

  const drivers = driversQuery.data || [];
  const clients = clientsQuery.data || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="page-title">Baza və Kontaktlar</h1>
          <p className="page-subtitle">
            Sürücü heyəti, sənəd qalereyası və yük yiyələrinin qeydiyyatı
          </p>
        </div>

        {activeTab === 'DRIVERS' ? (
          <button
            type="button"
            onClick={() => {
              setEditingDriver(null);
              setIsDriverModalOpen(true);
            }}
            className="btn-primary shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Yeni sürücü</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditingClient(null);
              setIsClientModalOpen(true);
            }}
            className="btn-primary shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Yeni yük yiyəsi</span>
          </button>
        )}
      </div>

      {/* Segmented Control: Sürücülər | Yük Yiyələri */}
      <div className="border-b border-border">
        <div className="-mb-px flex gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('DRIVERS')}
            className={`min-h-[44px] border-b-2 pb-2.5 text-sm font-medium transition-colors ${
              activeTab === 'DRIVERS'
                ? 'border-brand-navy text-brand-navy'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Sürücülər <span className="ml-1 text-xs text-ink-muted tabular">({drivers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('CLIENTS')}
            className={`min-h-[44px] border-b-2 pb-2.5 text-sm font-medium transition-colors ${
              activeTab === 'CLIENTS'
                ? 'border-brand-navy text-brand-navy'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            Yük yiyələri{' '}
            <span className="ml-1 text-xs text-ink-muted tabular">({clients.length})</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          DRIVERS VIEW
         ==================================================================== */}
      {activeTab === 'DRIVERS' && (
        <div className="space-y-4">
          {/* Unified Toolbar + Table Card */}
          <div className="panel overflow-hidden">
            <div className="table-toolbar">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder="Ad, nömrə, telefon və ya qeyd..."
                  className="input-field bg-white pl-9"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="hidden text-xs text-ink-muted tabular sm:inline">
                  {drivers.length} sürücü
                </span>

                <select
                  aria-label="Etibarlılıq dərəcəsinə görə filtr"
                  value={driverReliabilityFilter}
                  onChange={(e) =>
                    setDriverReliabilityFilter(e.target.value as DriverReliability | '')
                  }
                  className="h-[36px] rounded-md border border-border bg-white px-2.5 text-xs font-medium text-ink focus:border-brand-navy focus:outline-none"
                >
                  <option value="">Etibarlılıq: Hamısı</option>
                  <option value="HIGH">Etibarlı (Yaşıl)</option>
                  <option value="MEDIUM">Orta (Sarı)</option>
                  <option value="LOW">Riskli (Qırmızı)</option>
                </select>

                <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                  {(
                    [
                      { value: '', label: 'Hamısı' },
                      { value: 'EXTERNAL', label: 'Kənar' },
                      { value: 'OWN', label: 'Şəxsi' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => setDriverTypeFilter(item.value)}
                      className={`h-[32px] rounded px-3 text-xs font-medium transition-colors ${
                        driverTypeFilter === item.value
                          ? 'bg-rail text-white'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {(driverSearch || driverTypeFilter || driverReliabilityFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDriverSearch('');
                      setDriverTypeFilter('');
                      setDriverReliabilityFilter('');
                    }}
                    className="text-xs font-medium text-brand-navy hover:underline"
                  >
                    Sıfırla
                  </button>
                )}
              </div>
            </div>

            {driversQuery.isLoading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-xs text-ink-secondary">
                <Loader2 className="h-4 w-4 animate-spin text-brand-navy" />
                <span>Yüklənir...</span>
              </div>
            ) : drivers.length > 0 ? (
              <>
                {/* Desktop Data Table — Adaptive Natural Sizing */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th className="table-th">Sürücü / Əlaqə</th>
                      <th className="table-th">Dartıcı / Qoşqu</th>
                      <th className="table-th w-[1%]">Etibarlılıq / Növ</th>
                      <th className="table-th hidden lg:table-cell">Haqqında</th>
                      <th className="table-th hidden 2xl:table-cell">Pasport / Vəsiqə</th>
                      <th className="table-th w-[1%]">Sənədlər</th>
                      <th className="table-th w-[1%] text-right">Əməliyyat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {drivers.map((driver) => {
                      const isExternal = driver.driver_type === 'EXTERNAL';
                      const waDigits = driver.phone.replace(/\D/g, '');
                      const relKey = getDriverReliability(driver.reliability_tier);
                      const relMeta = DRIVER_RELIABILITY_META[relKey];

                      return (
                        <tr key={driver.id} className="transition-colors hover:bg-slate-50/80">
                          <td className="table-td">
                            <div className="truncate font-medium text-ink" title={driver.full_name}>
                              {driver.full_name}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-xs text-ink-muted tabular">
                              <span className="font-mono">{driver.phone}</span>
                              <a
                                href={`https://wa.me/${waDigits}`}
                                target="_blank"
                                rel="noreferrer"
                                title="WhatsApp-da yaz"
                                className="inline-flex shrink-0 items-center gap-0.5 font-medium text-brand-teal hover:underline"
                              >
                                WA <ExternalLink aria-hidden="true" className="h-3 w-3" />
                              </a>
                            </div>
                          </td>
                          <td className="table-td">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="plate-tag">{driver.truck_plate}</span>
                              {driver.trailer_plate && driver.trailer_plate !== '—' && (
                                <span className="plate-tag text-ink-secondary">
                                  {driver.trailer_plate}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 truncate text-xs text-ink-muted" title={driver.truck_type}>
                              {driver.truck_type}
                            </div>
                          </td>
                          <td className="table-td w-[1%] whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                title={relMeta.description}
                                className={`status-pill !px-2 !py-0.5 ${relMeta.pillClass}`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                                />
                                <span>{relMeta.label}</span>
                              </span>
                              <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  isExternal
                                    ? 'bg-teal-50 text-brand-teal ring-1 ring-inset ring-teal-200/70'
                                    : 'bg-slate-100 text-ink-secondary ring-1 ring-inset ring-border'
                                }`}
                              >
                                {isExternal ? 'Kənar' : 'Şəxsi'}
                              </span>
                            </div>
                          </td>
                          <td className="table-td hidden max-w-[230px] text-xs leading-relaxed text-ink-secondary lg:table-cell">
                            {driver.notes ? (
                              <p className="line-clamp-2 break-words" title={driver.notes}>
                                {driver.notes}
                              </p>
                            ) : (
                              <span className="text-ink-muted">—</span>
                            )}
                          </td>
                          <td className="table-td hidden whitespace-nowrap text-xs text-ink-secondary tabular 2xl:table-cell">
                            <div className="font-mono">{driver.passport_no || '—'}</div>
                            <div className="mt-0.5 font-mono text-ink-muted">
                              {driver.license_no || '—'}
                            </div>
                          </td>
                          <td className="table-td w-[1%] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setGalleryDriver(driver)}
                              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:border-slate-300 hover:bg-slate-50"
                            >
                              <FolderOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                              <span className="tabular">Qalereya ({driver.docs_count})</span>
                            </button>
                          </td>
                          <td className="table-td w-[1%] whitespace-nowrap text-right">
                            <div className="inline-flex shrink-0 items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDriver(driver);
                                  setIsDriverModalOpen(true);
                                }}
                                aria-label="Redaktə et"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-slate-100 hover:text-ink"
                              >
                                <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDriverToDelete(driver)}
                                aria-label="Sil"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-status-danger-bg hover:text-status-danger"
                              >
                                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

                {/* Mobile Compact Rows */}
                <div className="divide-y divide-border md:hidden">
                  {drivers.map((driver) => {
                    const isExternal = driver.driver_type === 'EXTERNAL';
                    const relMeta = DRIVER_RELIABILITY_META[getDriverReliability(driver.reliability_tier)];
                    return (
                      <div key={driver.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-ink">{driver.full_name}</div>
                          <div className="mt-0.5 truncate text-xs text-ink-muted tabular">
                            {driver.phone} • {driver.truck_type}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`status-pill !px-2 !py-0.5 !text-[11px] ${relMeta.pillClass}`}>
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${relMeta.dotClass}`}
                            />
                            <span>{relMeta.label}</span>
                          </span>
                          <span
                            className={`whitespace-nowrap rounded px-2 py-0.5 text-[10px] font-medium ${
                              isExternal
                                ? 'bg-brand-teal-soft text-brand-teal'
                                : 'bg-brand-navy-soft text-brand-navy'
                            }`}
                          >
                            {DRIVER_TYPE_LABELS[driver.driver_type]}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <span className="plate-tag">{driver.truck_plate}</span>
                        {driver.trailer_plate && driver.trailer_plate !== '—' && (
                          <span className="plate-tag text-ink-secondary">{driver.trailer_plate}</span>
                        )}
                      </div>

                      {driver.notes && (
                        <p className="mt-2.5 rounded-md border border-border bg-canvas px-2.5 py-2 text-xs leading-relaxed text-ink-secondary">
                          <span className="font-medium text-ink">Haqqında:</span> {driver.notes}
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                        <button
                          type="button"
                          onClick={() => setGalleryDriver(driver)}
                          className="btn-secondary !min-h-[40px] !px-3 !py-1.5 !text-xs"
                        >
                          <FolderOpen className="h-3.5 w-3.5 text-brand-navy" />
                          <span>Sənədlər ({driver.docs_count})</span>
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDriver(driver);
                              setIsDriverModalOpen(true);
                            }}
                            className="btn-secondary !min-h-[40px] !px-3 !py-1.5 !text-xs"
                          >
                            Redaktə
                          </button>
                          <button
                            type="button"
                            onClick={() => setDriverToDelete(driver)}
                            aria-label="Sil"
                            className="flex h-10 w-10 items-center justify-center rounded-md border border-border text-ink-muted hover:text-status-danger"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                </div>
              </>
            ) : (
              <div className="py-14 text-center">
                <p className="text-sm font-medium text-ink">Sürücü tapılmadı</p>
                <p className="mt-1 text-xs text-ink-muted">
                  Axtarış filtrini təmizləyin və ya bazaya yeni sürücü əlavə edin.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          CLIENTS VIEW
         ==================================================================== */}
      {activeTab === 'CLIENTS' && (
        <div className="panel overflow-hidden">
          <div className="table-toolbar">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Yük yiyəsinin adı və ya qeyd..."
                className="input-field bg-white pl-9"
              />
            </div>
            <span className="hidden text-xs text-ink-muted tabular sm:inline">
              {clients.length} yük yiyəsi
            </span>
          </div>

          {clientsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-ink-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-brand-navy" />
              <span>Yüklənir...</span>
            </div>
          ) : clients.length > 0 ? (
            <>
              {/* Desktop Table — Adaptive Natural Sizing */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse">
                  <thead>
                    <tr>
                      <th className="table-th">Tanınma adı</th>
                      <th className="table-th w-[1%]">Telefon</th>
                      <th className="table-th">Hesablaşma / Qeyd</th>
                      <th className="table-th hidden w-[1%] xl:table-cell">Tarix</th>
                      <th className="table-th w-[1%] text-right">Əməliyyat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {clients.map((client) => (
                      <tr key={client.id} className="transition-colors hover:bg-slate-50/80">
                        <td className="table-td font-medium text-ink">
                          <div className="break-words">{client.display_name}</div>
                        </td>
                        <td className="table-td w-[1%] whitespace-nowrap text-xs tabular">
                          {client.phone ? (
                            <span className="font-mono font-medium text-ink">{client.phone}</span>
                          ) : (
                            <span className="text-ink-muted">Qeyd edilməyib</span>
                          )}
                        </td>
                        <td className="table-td max-w-[340px] text-xs leading-relaxed text-ink-secondary">
                          <p className="line-clamp-2 break-words" title={client.notes || undefined}>
                            {client.notes || '—'}
                          </p>
                        </td>
                        <td className="table-td hidden w-[1%] whitespace-nowrap text-xs text-ink-muted tabular xl:table-cell">
                          {formatBakuDateOnly(client.created_at)}
                        </td>
                        <td className="table-td w-[1%] whitespace-nowrap text-right">
                          <div className="inline-flex shrink-0 items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClient(client);
                                setIsClientModalOpen(true);
                              }}
                              aria-label="Redaktə et"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-slate-100 hover:text-ink"
                            >
                              <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setClientToDelete(client)}
                              aria-label="Sil"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-status-danger-bg hover:text-status-danger"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Rows */}
              <div className="divide-y divide-border md:hidden">
                {clients.map((client) => (
                  <div key={client.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-ink">{client.display_name}</div>
                        <div className="mt-0.5 text-xs text-ink-muted tabular">
                          {client.phone || 'Nömrə qeyd edilməyib'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClient(client);
                            setIsClientModalOpen(true);
                          }}
                          className="btn-secondary !min-h-[38px] !px-2.5 !py-1 !text-xs"
                        >
                          Redaktə
                        </button>
                        <button
                          type="button"
                          onClick={() => setClientToDelete(client)}
                          aria-label="Sil"
                          className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-ink-muted hover:text-status-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    {client.notes && (
                      <p className="mt-2.5 border-t border-border pt-2 text-xs text-ink-secondary">
                        {client.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-14 text-center">
              <p className="text-sm font-medium text-ink">Yük yiyəsi tapılmadı</p>
              <p className="mt-1 text-xs text-ink-muted">
                Tanınma adı ilə (telefon nömrəsi olmadan belə) müştəri əlavə edə bilərsiniz.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {isDriverModalOpen && (
        <DriverFormModal
          driver={editingDriver}
          onClose={() => setIsDriverModalOpen(false)}
          onSaved={(isEdit) => {
            setIsDriverModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['drivers'] });
            notify(isEdit ? 'Sürücü məlumatı yeniləndi.' : 'Sürücü bazaya əlavə olundu.');
          }}
        />
      )}

      {isClientModalOpen && (
        <ClientFormModal
          client={editingClient}
          onClose={() => setIsClientModalOpen(false)}
          onSaved={(isEdit) => {
            setIsClientModalOpen(false);
            queryClient.invalidateQueries({ queryKey: ['clients'] });
            notify(isEdit ? 'Yük yiyəsi yeniləndi.' : 'Yük yiyəsi bazaya əlavə olundu.');
          }}
        />
      )}

      {galleryDriver && (
        <DriverGalleryModal driver={galleryDriver} onClose={() => setGalleryDriver(null)} />
      )}

      {driverToDelete && (
        <ConfirmDialog
          title="Sürücünü silmək istəyirsiniz?"
          description={`"${driverToDelete.full_name}" (${driverToDelete.truck_plate}) siyahıdan silinəcək.`}
          isLoading={deleteDriverMutation.isPending}
          onCancel={() => setDriverToDelete(null)}
          onConfirm={() => deleteDriverMutation.mutate(driverToDelete.id)}
        />
      )}

      {clientToDelete && (
        <ConfirmDialog
          title="Yük yiyəsini silmək istəyirsiniz?"
          description={`"${clientToDelete.display_name}" bazadan silinəcək.`}
          isLoading={deleteClientMutation.isPending}
          onCancel={() => setClientToDelete(null)}
          onConfirm={() => deleteClientMutation.mutate(clientToDelete.id)}
        />
      )}
    </div>
  );
}

// ============================================================================
// Driver Form Modal
// ============================================================================

function DriverFormModal({
  driver,
  onClose,
  onSaved,
}: {
  driver: Driver | null;
  onClose: () => void;
  onSaved: (isEdit: boolean) => void;
}) {
  const [driverType, setDriverType] = useState<DriverType>(driver?.driver_type ?? 'EXTERNAL');
  const [reliabilityTier, setReliabilityTier] = useState<DriverReliability>(
    getDriverReliability(driver?.reliability_tier)
  );
  const [fullName, setFullName] = useState(driver?.full_name ?? '');
  const [phone, setPhone] = useState(driver?.phone ? formatAzPhoneInput(driver.phone) : '+994 ');
  const [truckPlate, setTruckPlate] = useState(driver?.truck_plate ?? '');
  const [trailerPlate, setTrailerPlate] = useState(
    driver?.trailer_plate && driver.trailer_plate !== '—' ? driver.trailer_plate : ''
  );
  const [truckType, setTruckType] = useState(driver?.truck_type ?? TRUCK_TYPES[0]);
  const [passportNo, setPassportNo] = useState(driver?.passport_no ?? '');
  const [licenseNo, setLicenseNo] = useState(driver?.license_no ?? '');
  const [notes, setNotes] = useState(driver?.notes ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async (payload: CreateDriverRequest) => {
      if (driver) {
        return crmService.updateDriver(driver.id, payload);
      }
      return crmService.createDriver(payload);
    },
    onSuccess: () => onSaved(Boolean(driver)),
    onError: (err) => setErrorMsg(extractApiError(err).message),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!fullName.trim()) {
      setErrorMsg('Sürücünün ad və soyadını daxil edin.');
      return;
    }
    if (!isValidAzPhone(phone)) {
      setErrorMsg('Düzgün +994 mobil nömrə daxil edin.');
      return;
    }
    if (!truckPlate.trim()) {
      setErrorMsg('Dartıcı maşının nömrəsini daxil edin.');
      return;
    }

    saveMutation.mutate({
      full_name: fullName.trim(),
      phone: normalizeAzPhone(phone),
      driver_type: driverType,
      reliability_tier: reliabilityTier,
      truck_plate: truckPlate.trim().toUpperCase(),
      trailer_plate: trailerPlate.trim().toUpperCase() || '—',
      truck_type: truckType,
      passport_no: passportNo.trim() || undefined,
      license_no: licenseNo.trim() || undefined,
      notes: notes.trim() || undefined,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="panel max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 shadow-xl sm:p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-semibold text-ink">
            {driver ? 'Sürücünü redaktə et' : 'Yeni sürücü'}
          </h2>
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="label-field">Kateqoriya</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDriverType('EXTERNAL')}
                className={`min-h-[44px] rounded-md border px-3 py-2 text-left text-xs transition ${
                  driverType === 'EXTERNAL'
                    ? 'border-brand-navy bg-brand-navy-soft font-semibold text-brand-navy'
                    : 'border-border bg-surface text-ink-secondary hover:bg-slate-50'
                }`}
              >
                <div>Kənar sürücü</div>
                <div className="text-[11px] font-normal opacity-80">WhatsApp izləmə aktivdir</div>
              </button>

              <button
                type="button"
                onClick={() => setDriverType('OWN')}
                className={`min-h-[44px] rounded-md border px-3 py-2 text-left text-xs transition ${
                  driverType === 'OWN'
                    ? 'border-brand-navy bg-brand-navy-soft font-semibold text-brand-navy'
                    : 'border-border bg-surface text-ink-secondary hover:bg-slate-50'
                }`}
              >
                <div>Şəxsi sürücü</div>
                <div className="text-[11px] font-normal opacity-80">Öz GPS sistemi var</div>
              </button>
            </div>
          </div>

          <div>
            <label className="label-field">Etibarlılıq dərəcəsi</label>
            <div className="grid grid-cols-3 gap-2">
              {(['HIGH', 'MEDIUM', 'LOW'] as const).map((tier) => {
                const meta = DRIVER_RELIABILITY_META[tier];
                const isSelected = reliabilityTier === tier;
                return (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setReliabilityTier(tier)}
                    className={`min-h-[52px] rounded-md border px-2.5 py-2 text-left text-xs transition ${
                      isSelected
                        ? `${meta.activeBtnClass} font-semibold`
                        : 'border-border bg-surface text-ink-secondary hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`}
                      />
                      <span>{meta.label}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] font-normal leading-snug opacity-80">
                      {meta.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Ad və soyad</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Xəyal Hüseynov"
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="label-field">WhatsApp nömrəsi</label>
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(formatAzPhoneInput(e.target.value))}
                placeholder="+994 50 333 44 55"
                className="input-field tabular"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Dartıcı qeydiyyat nişanı</label>
              <input
                type="text"
                value={truckPlate}
                onChange={(e) => setTruckPlate(e.target.value.toUpperCase())}
                placeholder="99-JX-450"
                className="input-field font-mono uppercase"
                required
              />
            </div>

            <div>
              <label className="label-field">Qoşqu qeydiyyat nişanı</label>
              <input
                type="text"
                value={trailerPlate}
                onChange={(e) => setTrailerPlate(e.target.value.toUpperCase())}
                placeholder="99-ZA-120"
                className="input-field font-mono uppercase"
              />
            </div>
          </div>

          <div>
            <label className="label-field">Nəqliyyat növü</label>
            <select
              value={truckType}
              onChange={(e) => setTruckType(e.target.value)}
              className="input-field"
            >
              {TRUCK_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="label-field">Xarici pasport №</label>
              <input
                type="text"
                value={passportNo}
                onChange={(e) => setPassportNo(e.target.value.toUpperCase())}
                placeholder="AA1234567"
                className="input-field font-mono uppercase"
              />
            </div>

            <div>
              <label className="label-field">Sürücülük vəsiqəsi №</label>
              <input
                type="text"
                value={licenseNo}
                onChange={(e) => setLicenseNo(e.target.value.toUpperCase())}
                placeholder="AZ987654"
                className="input-field font-mono uppercase"
              />
            </div>
          </div>

          <div>
            <label htmlFor="driver-about-notes" className="label-field">
              Haqqında (qeyd və iş xüsusiyyətləri)
            </label>
            <textarea
              id="driver-about-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Məs: Rusiya marşrutunu yaxşı tanıyır, sənədləri vaxtında göndərir, vaxtında çatır..."
              className="input-field resize-none py-2"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="btn-secondary">
              İmtina
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="btn-primary">
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{driver ? 'Yadda saxla' : 'Əlavə et'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// Client Form Modal
// ============================================================================

function ClientFormModal({
  client,
  onClose,
  onSaved,
}: {
  client: Client | null;
  onClose: () => void;
  onSaved: (isEdit: boolean) => void;
}) {
  const [displayName, setDisplayName] = useState(client?.display_name ?? '');
  const [phoneInput, setPhoneInput] = useState(
    client?.phone ? formatAzPhoneInput(client.phone) : ''
  );
  const [notes, setNotes] = useState(client?.notes ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async (payload: CreateClientRequest) => {
      if (client) {
        return crmService.updateClient(client.id, payload);
      }
      return crmService.createClient(payload);
    },
    onSuccess: () => onSaved(Boolean(client)),
    onError: (err) => setErrorMsg(extractApiError(err).message),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!displayName.trim()) {
      setErrorMsg('Tanınma adını daxil edin.');
      return;
    }

    const digitsOnly = phoneInput.replace(/\D/g, '');
    let finalPhone: string | null = null;
    if (digitsOnly.length > 0 && digitsOnly !== '994') {
      if (!isValidAzPhone(phoneInput)) {
        setErrorMsg('Telefon nömrəsini tam yazın və ya sahəni boş buraxın.');
        return;
      }
      finalPhone = normalizeAzPhone(phoneInput);
    }

    saveMutation.mutate({
      display_name: displayName.trim(),
      phone: finalPhone,
      notes: notes.trim() || null,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="panel w-full max-w-md p-5 shadow-xl sm:p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-base font-semibold text-ink">
            {client ? 'Yük yiyəsini redaktə et' : 'Yeni yük yiyəsi'}
          </h2>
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

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="label-field">Tanınma adı</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Xaçmaz Alma — Rəşad"
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="label-field">Telefon nömrəsi (istəyə bağlı — boş qala bilər)</label>
            <input
              type="tel"
              inputMode="tel"
              value={phoneInput}
              onChange={(e) => {
                const val = e.target.value;
                setPhoneInput(val.trim() === '' ? '' : formatAzPhoneInput(val));
              }}
              placeholder="Qeyd edilməyə bilər"
              className="input-field tabular"
            />
          </div>

          <div>
            <label className="label-field">Hesablaşma və etibarlılıq qeydi</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Boşaltmadan 2 gün sonra nağd ödəyir..."
              className="input-field resize-none py-2"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="btn-secondary">
              İmtina
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="btn-primary">
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{client ? 'Yadda saxla' : 'Əlavə et'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
