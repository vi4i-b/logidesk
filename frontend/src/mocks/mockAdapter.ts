import {
  AxiosError,
  AxiosHeaders,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import type {
  AccountStatus,
  Broker,
  Client,
  CreateClientRequest,
  CreateDriverRequest,
  CreatePaymentRequest,
  CreateTripRequest,
  CurrencyBalanceSummary,
  CurrencyCode,
  Driver,
  DriverDocument,
  FallbackStatus,
  FinanceSummary,
  Payment,
  SubmitDriverLocationRequest,
  TripDetail,
  TripLocation,
  TripStatus,
  TripSummaryItem,
  UpdateClientRequest,
  UpdateDriverRequest,
  ZayavkaData,
} from '../types/api';
import { FALLBACK_STATUS_LABELS, getTodayIsoDate, normalizeAzPhone } from '../utils/formatters';
import { fileToDataUrl } from '../utils/imageCompression';

interface MockBrokerRecord extends Broker {
  password: string;
}

interface MockOtpRecord {
  phone: string;
  code: string;
  attempts: number;
  expires_at: number;
  is_used: boolean;
  created_at: number;
}

interface MockLocationTokenRecord {
  token: string;
  brokerId: string;
  tripId: string;
  expiresAt: number;
}

interface MockDatabase {
  brokers: MockBrokerRecord[];
  refreshTokens: Record<string, { brokerId: string; revoked: boolean; expiresAt: number }>;
  accessTokens: Record<string, { brokerId: string; expiresAt: number }>;
  otps: MockOtpRecord[];
  drivers: Record<string, Driver[]>;
  driverDocuments: Record<string, DriverDocument[]>; // keyed by driver_id
  clients: Record<string, Client[]>;
  trips: Record<string, TripSummaryItem[]>;
  tripLocations: Record<string, TripLocation[]>; // keyed by trip_id
  payments: Record<string, Payment[]>; // keyed by broker_id
  locationTokens: Record<string, MockLocationTokenRecord>; // keyed by token
  tripCounter: number;
}

const DB_KEY = 'logidesk_mock_db_v1_2';

function makeSampleDocSvgDataUrl(title: string, code: string, holder: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520">
    <rect width="800" height="520" fill="#F8FAFC"/>
    <rect x="24" y="24" width="752" height="472" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
    <rect x="24" y="24" width="752" height="72" rx="12" fill="#1B365D"/>
    <text x="56" y="68" fill="#FFFFFF" font-family="Arial, sans-serif" font-size="22" font-weight="bold">${title}</text>
    <text x="56" y="150" fill="#64748B" font-family="Arial, sans-serif" font-size="15">SƏNƏD NÖMRƏSİ</text>
    <text x="56" y="182" fill="#1E293B" font-family="Courier New, monospace" font-size="26" font-weight="bold">${code}</text>
    <text x="56" y="245" fill="#64748B" font-family="Arial, sans-serif" font-size="15">SAHİBİ / NƏQLİYYAT</text>
    <text x="56" y="278" fill="#1E293B" font-family="Arial, sans-serif" font-size="24" font-weight="bold">${holder}</text>
    <line x1="56" y1="340" x2="744" y2="340" stroke="#E2E8F0" stroke-width="2"/>
    <text x="56" y="385" fill="#475569" font-family="Arial, sans-serif" font-size="15">Beynəlxalq Avtomobil Daşımaları Sənəd Arxivi — LogiDesk</text>
    <rect x="560" y="385" width="170" height="64" rx="6" fill="#EDF7F6" stroke="#0F766E" stroke-width="1.5"/>
    <text x="645" y="423" text-anchor="middle" fill="#0F766E" font-family="Arial, sans-serif" font-size="16" font-weight="bold">TƏSDİQLƏNİB</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function createInitialDb(): MockDatabase {
  const adminId = 'brk_admin_01';
  const demoBrokerId = 'brk_pilot_01';

  const seedDrivers: Driver[] = [
    {
      id: 'drv_01',
      full_name: 'Xəyal Hüseynov',
      phone: '+994503334455',
      driver_type: 'EXTERNAL',
      reliability_tier: 'HIGH',
      truck_plate: '99-JX-450',
      trailer_plate: '99-ZA-120',
      truck_type: 'Refrijerator (20t)',
      passport_no: 'AA1849201',
      license_no: 'AZ984120',
      notes: 'Bakı – Moskva xətti üzrə daimi reyslərdədir.',
      docs_count: 3,
      created_at: '2026-12-01T09:00:00Z',
    },
    {
      id: 'drv_02',
      full_name: 'Vüsal Quliyev',
      phone: '+994557718899',
      driver_type: 'OWN',
      reliability_tier: 'HIGH',
      truck_plate: '90-TT-808',
      trailer_plate: '90-ZB-808',
      truck_type: 'Tentli TIR (22t)',
      passport_no: 'AA2093412',
      license_no: 'AZ512390',
      notes: 'Şəxsi parkda olan nəqliyyat (Wialon GPS).',
      docs_count: 2,
      created_at: '2026-12-02T11:20:00Z',
    },
    {
      id: 'drv_03',
      full_name: 'Namiq Əsədov',
      phone: '+994704125566',
      driver_type: 'EXTERNAL',
      reliability_tier: 'MEDIUM',
      truck_plate: '77-KM-310',
      trailer_plate: '77-ZC-115',
      truck_type: 'Refrijerator (21t)',
      passport_no: 'AA1550982',
      license_no: 'AZ701244',
      notes: 'Rusiya və Türkiyə gömrük keçidlərində təcrübəlidir.',
      docs_count: 2,
      created_at: '2026-12-04T14:15:00Z',
    },
  ];

  const seedClients: Client[] = [
    {
      id: 'cli_01',
      display_name: 'Xaçmaz Alma — Rəşad',
      phone: null,
      notes: 'Boşaltmadan 2 gün sonra USD nağd hesablaşır.',
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'cli_02',
      display_name: 'Göyçay Nar İxracat — Kamran',
      phone: '+994502109988',
      notes: 'Moskva Food City təhvili. Möhürlü CMR təqdim edildikdə köçürmə edir.',
      created_at: '2026-12-03T12:30:00Z',
    },
    {
      id: 'cli_03',
      display_name: 'Abşeron Tikinti Materialları MMC',
      phone: null,
      notes: 'Gürcüstan istiqaməti — AZN ilə rəsmi bank köçürməsi.',
      created_at: '2026-12-05T08:45:00Z',
    },
  ];

  const loc1: TripLocation = {
    id: 'loc_01',
    source: 'GPS',
    latitude: 51.6608,
    longitude: 39.2003,
    location_label: 'Voronej ətrafı, M-4 magistralı',
    fallback_status: null,
    is_problem: false,
    note: null,
    created_at: '2026-12-07T06:14:00Z',
  };

  const loc2: TripLocation = {
    id: 'loc_02',
    source: 'FALLBACK_BUTTON',
    latitude: null,
    longitude: null,
    location_label: 'Gömrükdəyəm',
    fallback_status: 'CUSTOMS',
    is_problem: false,
    note: 'Samur sərhəd keçid məntəqəsində növbə var',
    created_at: '2026-12-07T07:30:00Z',
  };

  const seedTrips: TripSummaryItem[] = [
    {
      id: 'trp_101',
      trip_code: 'LD-2026-0101',
      client_id: 'cli_01',
      client_name: 'Xaçmaz Alma — Rəşad',
      driver_id: 'drv_01',
      driver_name: 'Xəyal Hüseynov',
      driver_phone: '+994503334455',
      driver_type: 'EXTERNAL',
      driver_reliability: 'HIGH',
      truck_plate: '99-JX-450',
      trailer_plate: '99-ZA-120',
      origin: 'Xaçmaz, Azərbaycan',
      destination: 'Moskva, Rusiya',
      cargo_desc: 'Təzə alma (Ref +4°C)',
      weight_tons: 20.5,
      client_price: 3400,
      client_currency: 'USD',
      driver_price: 3000,
      driver_currency: 'USD',
      net_margin: 400,
      status: 'IN_TRANSIT',
      cmr_status: 'PENDING',
      cmr_url: null,
      track_schedule: 'TWICE_DAILY',
      payment_due_date: '2026-12-15',
      active_location_token: 'loc99jx450',
      latest_location: loc1,
      created_at: '2026-12-05T08:00:00Z',
    },
    {
      id: 'trp_102',
      trip_code: 'LD-2026-0102',
      client_id: 'cli_02',
      client_name: 'Göyçay Nar İxracat — Kamran',
      driver_id: 'drv_03',
      driver_name: 'Namiq Əsədov',
      driver_phone: '+994704125566',
      driver_type: 'EXTERNAL',
      driver_reliability: 'MEDIUM',
      truck_plate: '77-KM-310',
      trailer_plate: '77-ZC-115',
      origin: 'Göyçay, Azərbaycan',
      destination: 'Sankt-Peterburq, Rusiya',
      cargo_desc: 'Seçmə nar (Ref +5°C)',
      weight_tons: 19.8,
      client_price: 4100,
      client_currency: 'USD',
      driver_price: 3650,
      driver_currency: 'USD',
      net_margin: 450,
      status: 'CUSTOMS',
      cmr_status: 'PENDING',
      cmr_url: null,
      track_schedule: 'ONCE_DAILY',
      payment_due_date: '2026-12-04', // Overdue example!
      active_location_token: 'loc77km310',
      latest_location: loc2,
      created_at: '2026-12-02T09:15:00Z',
    },
    {
      id: 'trp_103',
      trip_code: 'LD-2026-0103',
      client_id: 'cli_03',
      client_name: 'Abşeron Tikinti Materialları MMC',
      driver_id: 'drv_02',
      driver_name: 'Vüsal Quliyev',
      driver_phone: '+994557718899',
      driver_type: 'OWN',
      driver_reliability: 'HIGH',
      truck_plate: '90-TT-808',
      trailer_plate: '90-ZB-808',
      origin: 'Bakı, Azərbaycan',
      destination: 'Tbilisi, Gürcüstan',
      cargo_desc: 'Quru inşaat qarışıqları (Palet)',
      weight_tons: 22,
      client_price: 2600,
      client_currency: 'AZN',
      driver_price: 1850,
      driver_currency: 'AZN',
      net_margin: 750,
      status: 'DELIVERED',
      cmr_status: 'RECEIVED',
      cmr_url: makeSampleDocSvgDataUrl('MÖHÜRLÜ CMR TƏHVİL SƏNƏDİ', 'CMR-2026-0103', 'Bakı → Tbilisi (90-TT-808)'),
      track_schedule: 'NONE',
      payment_due_date: '2026-12-10',
      active_location_token: null,
      latest_location: null,
      created_at: '2026-12-01T07:40:00Z',
    },
  ];

  const seedPayments: Payment[] = [
    {
      id: 'pay_01',
      trip_id: 'trp_101',
      trip_code: 'LD-2026-0101',
      trip_route: 'Xaçmaz → Moskva',
      counterparty_name: 'Xəyal Hüseynov',
      direction: 'OUTGOING_DRIVER',
      amount: 800,
      currency: 'USD',
      method: 'CASH',
      is_advance: true,
      paid_at: '2026-12-05',
      note: 'Yol və yanacaq avansı',
      created_at: '2026-12-05T09:10:00Z',
    },
    {
      id: 'pay_02',
      trip_id: 'trp_102',
      trip_code: 'LD-2026-0102',
      trip_route: 'Göyçay → Sankt-Peterburq',
      counterparty_name: 'Göyçay Nar İxracat — Kamran',
      direction: 'INCOMING_CLIENT',
      amount: 1500,
      currency: 'USD',
      method: 'TRANSFER',
      is_advance: true,
      paid_at: '2026-12-03',
      note: 'İlkin müştəri beh ödənişi',
      created_at: '2026-12-03T11:00:00Z',
    },
    {
      id: 'pay_03',
      trip_id: 'trp_103',
      trip_code: 'LD-2026-0103',
      trip_route: 'Bakı → Tbilisi',
      counterparty_name: 'Abşeron Tikinti Materialları MMC',
      direction: 'INCOMING_CLIENT',
      amount: 1200,
      currency: 'AZN',
      method: 'TRANSFER',
      is_advance: false,
      paid_at: '2026-12-06',
      note: 'Qismən hesablaşma',
      created_at: '2026-12-06T15:30:00Z',
    },
  ];

  const driverDocs: Record<string, DriverDocument[]> = {
    drv_01: [
      {
        id: 'doc_101',
        file_name: 'xarici_pasport_xeyal.jpg',
        file_size_kb: 194,
        url: makeSampleDocSvgDataUrl('XARİCİ PASPORT', 'AA1849201', 'Xəyal Hüseynov'),
        uploaded_at: '2026-12-01T09:05:00Z',
      },
      {
        id: 'doc_102',
        file_name: 'suruculuk_vesiqesi_CE.jpg',
        file_size_kb: 178,
        url: makeSampleDocSvgDataUrl('SÜRÜCÜLÜK VƏSİQƏSİ (CE)', 'AZ984120', 'Xəyal Hüseynov'),
        uploaded_at: '2026-12-01T09:06:00Z',
      },
      {
        id: 'doc_103',
        file_name: 'texpasport_99_JX_450.jpg',
        file_size_kb: 212,
        url: makeSampleDocSvgDataUrl('QEYDİYYAT ŞƏHADƏTNAMƏSİ', '99-JX-450 / 99-ZA-120', 'DAF XF 480 + Schmitz Ref'),
        uploaded_at: '2026-12-01T09:07:00Z',
      },
    ],
    drv_02: [
      {
        id: 'doc_201',
        file_name: 'pasport_vusal.jpg',
        file_size_kb: 185,
        url: makeSampleDocSvgDataUrl('XARİCİ PASPORT', 'AA2093412', 'Vüsal Quliyev'),
        uploaded_at: '2026-12-02T11:25:00Z',
      },
      {
        id: 'doc_202',
        file_name: 'texpasport_90_TT_808.jpg',
        file_size_kb: 204,
        url: makeSampleDocSvgDataUrl('QEYDİYYAT ŞƏHADƏTNAMƏSİ', '90-TT-808 / 90-ZB-808', 'Mercedes Actros + Krone Tent'),
        uploaded_at: '2026-12-02T11:26:00Z',
      },
    ],
    drv_03: [
      {
        id: 'doc_301',
        file_name: 'pasport_namiq.jpg',
        file_size_kb: 190,
        url: makeSampleDocSvgDataUrl('XARİCİ PASPORT', 'AA1550982', 'Namiq Əsədov'),
        uploaded_at: '2026-12-04T14:20:00Z',
      },
      {
        id: 'doc_302',
        file_name: 'texpasport_77_KM_310.jpg',
        file_size_kb: 220,
        url: makeSampleDocSvgDataUrl('QEYDİYYAT ŞƏHADƏTNAMƏSİ', '77-KM-310 / 77-ZC-115', 'Volvo FH 500 + Schmitz Ref'),
        uploaded_at: '2026-12-04T14:21:00Z',
      },
    ],
  };

  const fortyEightHoursFromNow = Date.now() + 48 * 60 * 60 * 1000;

  return {
    brokers: [
      {
        id: adminId,
        full_name: 'Məhəmməd Qiyasov',
        company_name: 'LogiDesk İdarəetmə',
        phone: '+994501112233',
        password: 'Admin2026!',
        role: 'ADMIN',
        status: 'ACTIVE',
        approved_at: '2026-12-01T08:00:00Z',
        stamp_image_url: null,
        created_at: '2026-12-01T08:00:00Z',
      },
      {
        id: demoBrokerId,
        full_name: 'Rəşad Məmmədov',
        company_name: 'Rəşad Trans Logistika',
        phone: '+994501234567',
        password: 'Makler2026!',
        role: 'BROKER',
        status: 'ACTIVE',
        approved_at: '2026-12-02T10:00:00Z',
        stamp_image_url: null,
        created_at: '2026-12-02T09:30:00Z',
      },
      {
        id: 'brk_pending_01',
        full_name: 'Elvin Əliyev',
        company_name: 'Qafqaz TIR Karqo',
        phone: '+994552223344',
        password: 'Pilot2026!',
        role: 'BROKER',
        status: 'PENDING_APPROVAL',
        approved_at: null,
        stamp_image_url: null,
        created_at: '2026-12-07T07:45:00Z',
      },
      {
        id: 'brk_pending_02',
        full_name: 'Orxan Həsənov',
        company_name: null,
        phone: '+994708889900',
        password: 'Pilot2026!',
        role: 'BROKER',
        status: 'PENDING_APPROVAL',
        approved_at: null,
        stamp_image_url: null,
        created_at: '2026-12-07T08:20:00Z',
      },
    ],
    refreshTokens: {},
    accessTokens: {},
    otps: [],
    drivers: {
      [adminId]: seedDrivers,
      [demoBrokerId]: seedDrivers.map((d) => ({ ...d })),
    },
    driverDocuments: driverDocs,
    clients: {
      [adminId]: seedClients,
      [demoBrokerId]: seedClients.map((c) => ({ ...c })),
    },
    trips: {
      [adminId]: seedTrips,
      [demoBrokerId]: seedTrips.map((t) => ({ ...t })),
    },
    tripLocations: {
      trp_101: [
        loc1,
        {
          id: 'loc_00',
          source: 'FALLBACK_BUTTON',
          latitude: null,
          longitude: null,
          location_label: 'Gömrükdəyəm',
          fallback_status: 'CUSTOMS',
          is_problem: false,
          note: 'Samur gömrük keçidi tamamlandı',
          created_at: '2026-12-05T19:40:00Z',
        },
      ],
      trp_102: [loc2],
      trp_103: [],
    },
    payments: {
      [adminId]: seedPayments,
      [demoBrokerId]: seedPayments.map((p) => ({ ...p })),
    },
    locationTokens: {
      loc99jx450: {
        token: 'loc99jx450',
        brokerId: adminId,
        tripId: 'trp_101',
        expiresAt: fortyEightHoursFromNow,
      },
      loc77km310: {
        token: 'loc77km310',
        brokerId: adminId,
        tripId: 'trp_102',
        expiresAt: fortyEightHoursFromNow,
      },
    },
    tripCounter: 104,
  };
}

function loadDb(): MockDatabase {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const initial = createInitialDb();
      localStorage.setItem(DB_KEY, JSON.stringify(initial));
      return initial;
    }
    return JSON.parse(raw) as MockDatabase;
  } catch {
    const initial = createInitialDb();
    localStorage.setItem(DB_KEY, JSON.stringify(initial));
    return initial;
  }
}

function saveDb(db: MockDatabase): void {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function sanitizeBroker(record: MockBrokerRecord): Broker {
  const { password: _removed, ...broker } = record;
  void _removed;
  return broker;
}

function randomId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function ok<T>(
  config: InternalAxiosRequestConfig,
  data: T,
  status = 200,
  meta?: { page: number; limit: number; total: number }
): AxiosResponse {
  return {
    data: meta ? { success: true, data, meta } : { success: true, data },
    status,
    statusText: status === 201 ? 'Created' : 'OK',
    headers: new AxiosHeaders({ 'content-type': 'application/json' }),
    config,
  };
}

function fail(
  config: InternalAxiosRequestConfig,
  status: number,
  code: string,
  message: string
): never {
  const response: AxiosResponse = {
    data: {
      success: false,
      error: { code, message },
    },
    status,
    statusText: code,
    headers: new AxiosHeaders({ 'content-type': 'application/json' }),
    config,
  };
  throw new AxiosError(message, code, config, null, response);
}

function parseBody<T>(config: InternalAxiosRequestConfig): T {
  if (!config.data) return {} as T;
  if (typeof config.data === 'string') {
    try {
      return JSON.parse(config.data) as T;
    } catch {
      return {} as T;
    }
  }
  return config.data as T;
}

function getAuthenticatedBroker(
  db: MockDatabase,
  config: InternalAxiosRequestConfig
): MockBrokerRecord {
  const authHeader =
    config.headers?.get?.('Authorization') ??
    (config.headers as Record<string, string | undefined>)?.Authorization ??
    (config.headers as Record<string, string | undefined>)?.authorization;

  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    fail(config, 401, 'TOKEN_EXPIRED', 'Giriş sessiyası tapılmadı.');
  }

  const token = authHeader.replace('Bearer ', '').trim();
  const tokenMeta = db.accessTokens[token];

  if (!tokenMeta || Date.now() > tokenMeta.expiresAt) {
    fail(config, 401, 'TOKEN_EXPIRED', 'Access token müddəti bitib.');
  }

  const broker = db.brokers.find((b) => b.id === tokenMeta.brokerId);
  if (!broker) {
    fail(config, 401, 'INVALID_CREDENTIALS', 'Hesab tapılmadı.');
  }

  if (broker.status === 'PENDING_APPROVAL') {
    fail(config, 403, 'ACCOUNT_PENDING_APPROVAL', 'Hesabınız hələ admin tərəfindən təsdiqlənməyib.');
  }

  if (broker.status === 'SUSPENDED') {
    fail(config, 403, 'ACCOUNT_SUSPENDED', 'Hesabınız müvəqqəti dayandırılıb.');
  }

  return broker;
}

function enrichTripWithPaymentTotals(trip: TripSummaryItem, payments: Payment[]): TripSummaryItem {
  const tripPayments = payments.filter((p) => p.trip_id === trip.id);
  const clientPaid = tripPayments
    .filter((p) => p.direction === 'INCOMING_CLIENT' && p.currency === trip.client_currency)
    .reduce((acc, p) => acc + p.amount, 0);
  const driverPaid = tripPayments
    .filter((p) => p.direction === 'OUTGOING_DRIVER' && p.currency === trip.driver_currency)
    .reduce((acc, p) => acc + p.amount, 0);

  return {
    ...trip,
    client_paid_amount: clientPaid,
    driver_paid_amount: driverPaid,
  };
}

function computeCurrencySummary(
  currency: CurrencyCode,
  trips: TripSummaryItem[],
  payments: Payment[]
): CurrencyBalanceSummary {
  const today = getTodayIsoDate();
  let totalReceivable = 0;
  let totalPayable = 0;
  let overdueReceivable = 0;
  let totalClientRevenue = 0;
  let totalDriverCost = 0;

  for (const trip of trips) {
    if (trip.status === 'CANCELLED') continue;

    if (trip.client_currency === currency) {
      totalClientRevenue += trip.client_price;
      const paidByClient = payments
        .filter(
          (p) =>
            p.trip_id === trip.id &&
            p.direction === 'INCOMING_CLIENT' &&
            p.currency === currency
        )
        .reduce((sum, p) => sum + p.amount, 0);

      const remainingClient = Math.max(0, trip.client_price - paidByClient);
      totalReceivable += remainingClient;

      if (remainingClient > 0 && trip.payment_due_date && trip.payment_due_date < today) {
        overdueReceivable += remainingClient;
      }
    }

    if (trip.driver_currency === currency) {
      totalDriverCost += trip.driver_price;
      const paidToDriver = payments
        .filter(
          (p) =>
            p.trip_id === trip.id &&
            p.direction === 'OUTGOING_DRIVER' &&
            p.currency === currency
        )
        .reduce((sum, p) => sum + p.amount, 0);

      const remainingDriver = Math.max(0, trip.driver_price - paidToDriver);
      totalPayable += remainingDriver;
    }
  }

  return {
    total_receivable: totalReceivable,
    total_payable: totalPayable,
    net_profit: totalClientRevenue - totalDriverCost,
    overdue_receivable: overdueReceivable,
  };
}

async function resolveReverseGeocodeLabel(lat: number, lng: number): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3200);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lng)}&accept-language=az`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        address?: {
          city?: string;
          town?: string;
          village?: string;
          state?: string;
          road?: string;
          country?: string;
        };
      };
      const addr = json.address;
      const locality = addr?.city || addr?.town || addr?.village || addr?.state;
      if (locality) {
        return addr?.road ? `${locality}, ${addr.road}` : `${locality} ətrafı`;
      }
    }
  } catch {
    // Fallback to clean coordinate label when offline
  }
  return `GPS koordinatı (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
}

export async function mockApiAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  await new Promise((resolve) => setTimeout(resolve, 140));

  const db = loadDb();
  const method = (config.method || 'get').toUpperCase();

  const rawUrl = config.url || '';
  const fullUrl = new URL(rawUrl, 'http://localhost:5000/api/v1');
  const path = fullUrl.pathname.replace(/^\/api\/v1/, '') || '/';
  const searchParams = fullUrl.searchParams;
  if (config.params && typeof config.params === 'object') {
    Object.entries(config.params as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        searchParams.set(k, String(v));
      }
    });
  }

  // ==========================================================================
  // 1. AUTH & STAMP ENDPOINTS
  // ==========================================================================

  if (method === 'POST' && path === '/auth/register') {
    const body = parseBody<{
      full_name?: string;
      phone?: string;
      password?: string;
      company_name?: string;
    }>(config);

    const phone = normalizeAzPhone(body.phone || '');
    if (!body.full_name?.trim() || !/^\+994\d{9}$/.test(phone) || !body.password || body.password.length < 6) {
      fail(config, 400, 'VALIDATION_ERROR', 'Ad, düzgün +994 nömrə və ən azı 6 simvollu şifrə daxil edin.');
    }

    if (db.brokers.some((b) => b.phone === phone)) {
      fail(config, 409, 'PHONE_ALREADY_EXISTS', 'Bu telefon nömrəsi ilə artıq müraciət və ya hesab mövcuddur.');
    }

    const newBroker: MockBrokerRecord = {
      id: randomId('brk'),
      full_name: body.full_name.trim(),
      company_name: body.company_name?.trim() || null,
      phone,
      password: body.password,
      role: 'BROKER',
      status: 'PENDING_APPROVAL',
      approved_at: null,
      stamp_image_url: null,
      created_at: new Date().toISOString(),
    };

    db.brokers.unshift(newBroker);
    db.drivers[newBroker.id] = [];
    db.clients[newBroker.id] = [];
    db.trips[newBroker.id] = [];
    db.payments[newBroker.id] = [];
    saveDb(db);

    return ok(
      config,
      {
        status: 'PENDING_APPROVAL' as AccountStatus,
        message:
          'Müraciətiniz qəbul edildi, hesabınız təsdiqləndikdən sonra WhatsApp-la məlumat veriləcək.',
      },
      201
    );
  }

  if (method === 'POST' && path === '/auth/login') {
    const body = parseBody<{ phone?: string; password?: string; remember_me?: boolean }>(config);
    const phone = normalizeAzPhone(body.phone || '');
    const broker = db.brokers.find((b) => b.phone === phone);

    if (!broker || broker.password !== body.password) {
      fail(config, 401, 'INVALID_CREDENTIALS', 'Telefon nömrəsi və ya şifrə yanlışdır.');
    }

    if (broker.status === 'PENDING_APPROVAL') {
      fail(
        config,
        403,
        'ACCOUNT_PENDING_APPROVAL',
        'Hesabınız hələ admin tərəfindən təsdiqlənməyib.'
      );
    }

    if (broker.status === 'SUSPENDED') {
      fail(
        config,
        403,
        'ACCOUNT_SUSPENDED',
        'Hesabınız dayandırılıb. Zəhmət olmasa sistem rəhbəri ilə əlaqə saxlayın.'
      );
    }

    const accessToken = randomId('at_jwt');
    const refreshToken = randomId('rt_30d');
    const now = Date.now();

    db.accessTokens[accessToken] = {
      brokerId: broker.id,
      expiresAt: now + 30 * 60 * 1000,
    };
    db.refreshTokens[refreshToken] = {
      brokerId: broker.id,
      revoked: false,
      expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    };
    saveDb(db);

    return ok(config, {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: 1800,
      broker: sanitizeBroker(broker),
    });
  }

  if (method === 'POST' && path === '/auth/refresh') {
    const body = parseBody<{ refresh_token?: string }>(config);
    const oldToken = body.refresh_token || '';
    const record = db.refreshTokens[oldToken];

    if (!record || record.revoked || Date.now() > record.expiresAt) {
      fail(config, 401, 'INVALID_REFRESH_TOKEN', '30 günlük sessiya vaxtı bitib. Yenidən daxil olun.');
    }

    const broker = db.brokers.find((b) => b.id === record.brokerId);
    if (!broker || broker.status !== 'ACTIVE') {
      fail(config, 403, 'ACCOUNT_SUSPENDED', 'Hesab aktiv deyil.');
    }

    record.revoked = true;
    const newAccessToken = randomId('at_jwt');
    const newRefreshToken = randomId('rt_30d');
    const now = Date.now();

    db.accessTokens[newAccessToken] = {
      brokerId: broker.id,
      expiresAt: now + 30 * 60 * 1000,
    };
    db.refreshTokens[newRefreshToken] = {
      brokerId: broker.id,
      revoked: false,
      expiresAt: now + 30 * 24 * 60 * 60 * 1000,
    };
    saveDb(db);

    return ok(config, {
      access_token: newAccessToken,
      refresh_token: newRefreshToken,
      expires_in: 1800,
    });
  }

  if (method === 'POST' && path === '/auth/logout') {
    const body = parseBody<{ refresh_token?: string }>(config);
    if (body.refresh_token && db.refreshTokens[body.refresh_token]) {
      db.refreshTokens[body.refresh_token].revoked = true;
      saveDb(db);
    }
    return ok(config, { logged_out: true });
  }

  if (method === 'POST' && path === '/auth/forgot-password') {
    const body = parseBody<{ phone?: string }>(config);
    const phone = normalizeAzPhone(body.phone || '');

    if (!/^\+994\d{9}$/.test(phone)) {
      fail(config, 400, 'VALIDATION_ERROR', 'Düzgün +994 telefon nömrəsi daxil edin.');
    }

    const fifteenMinAgo = Date.now() - 15 * 60 * 1000;
    const recentCount = db.otps.filter(
      (o) => o.phone === phone && o.created_at >= fifteenMinAgo
    ).length;
    if (recentCount >= 3) {
      fail(
        config,
        429,
        'RATE_LIMITED',
        '15 dəqiqə ərzində maksimum 3 OTP kodu göndərilə bilər.'
      );
    }

    const broker = db.brokers.find((b) => b.phone === phone && b.status === 'ACTIVE');
    if (!broker) {
      fail(config, 404, 'NOT_FOUND', 'Bu nömrə ilə təsdiqlənmiş aktiv hesab tapılmadı.');
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    console.info(`[LogiDesk WhatsApp OTP Simulator] ${phone} -> Kod: ${code} (və ya 123456)`);

    db.otps.push({
      phone,
      code,
      attempts: 0,
      expires_at: Date.now() + 5 * 60 * 1000,
      is_used: false,
      created_at: Date.now(),
    });
    saveDb(db);

    return ok(config, {
      otp_sent: true,
      expires_in_sec: 300,
    });
  }

  if (method === 'POST' && path === '/auth/reset-password') {
    const body = parseBody<{ phone?: string; otp_code?: string; new_password?: string }>(config);
    const phone = normalizeAzPhone(body.phone || '');

    if (!body.new_password || body.new_password.length < 6) {
      fail(config, 400, 'VALIDATION_ERROR', 'Yeni şifrə ən azı 6 simvoldan ibarət olmalıdır.');
    }

    const latestOtp = [...db.otps].reverse().find((o) => o.phone === phone && !o.is_used);
    if (!latestOtp || Date.now() > latestOtp.expires_at || latestOtp.attempts >= 5) {
      fail(config, 400, 'INVALID_OTP', 'OTP kodunun vaxtı bitib və ya bloklanıb. Yeni kod istəyin.');
    }

    const submitted = (body.otp_code || '').trim();
    if (submitted !== latestOtp.code && submitted !== '123456') {
      latestOtp.attempts += 1;
      saveDb(db);
      fail(
        config,
        400,
        'INVALID_OTP',
        `Təsdiq kodu yanlışdır (qalan cəhd: ${Math.max(0, 5 - latestOtp.attempts)}).`
      );
    }

    const broker = db.brokers.find((b) => b.phone === phone && b.status === 'ACTIVE');
    if (!broker) {
      fail(config, 404, 'NOT_FOUND', 'Aktiv makler hesabı tapılmadı.');
    }

    latestOtp.is_used = true;
    broker.password = body.new_password;

    Object.values(db.refreshTokens).forEach((rt) => {
      if (rt.brokerId === broker.id) {
        rt.revoked = true;
      }
    });
    saveDb(db);

    return ok(config, { password_reset: true });
  }

  if (method === 'GET' && path === '/auth/me') {
    const broker = getAuthenticatedBroker(db, config);
    return ok(config, sanitizeBroker(broker));
  }

  if (method === 'POST' && path === '/auth/stamp') {
    const broker = getAuthenticatedBroker(db, config);
    const formData = config.data as FormData;
    const file = formData instanceof FormData ? (formData.get('file') as File | null) : null;

    if (!file) {
      fail(config, 400, 'VALIDATION_ERROR', 'Möhür və ya imza şəkli seçilməyib.');
    }

    const dataUrl = await fileToDataUrl(file);
    broker.stamp_image_url = dataUrl;
    saveDb(db);

    return ok(config, { stamp_image_url: dataUrl });
  }

  // ==========================================================================
  // 2. ADMIN PILOT ENDPOINTS
  // ==========================================================================

  if (method === 'GET' && path === '/admin/brokers') {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu bölməyə yalnız Admin giriş edə bilər.');
    }

    const statusFilter = searchParams.get('status');
    const list = db.brokers
      .filter((b) => (!statusFilter ? true : b.status === statusFilter))
      .map(sanitizeBroker);

    return ok(config, list);
  }

  const adminStatusMatch = path.match(/^\/admin\/brokers\/([^/]+)\/status$/);
  if (method === 'PATCH' && adminStatusMatch) {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu əməliyyat yalnız Admin üçün açıqdır.');
    }

    const targetId = adminStatusMatch[1];
    const body = parseBody<{ status?: AccountStatus }>(config);
    if (!body.status || !['ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL'].includes(body.status)) {
      fail(config, 400, 'VALIDATION_ERROR', 'Yanlış hesab statusu göndərildi.');
    }

    const target = db.brokers.find((b) => b.id === targetId);
    if (!target) {
      fail(config, 404, 'NOT_FOUND', 'Makler hesabı tapılmadı.');
    }

    if (target.id === admin.id && body.status !== 'ACTIVE') {
      fail(config, 400, 'VALIDATION_ERROR', 'Öz Admin hesabınızı dayandıra bilməzsiniz.');
    }

    target.status = body.status;
    if (body.status === 'ACTIVE' && !target.approved_at) {
      target.approved_at = new Date().toISOString();
    }
    saveDb(db);

    return ok(config, sanitizeBroker(target));
  }

  if (path === '/admin/whatsapp/status' && method === 'GET') {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu bölməyə yalnız Admin giriş edə bilər.');
    }
    return ok(config, {
      state: 'DISCONNECTED',
      connected: false,
      phone_number: null,
      push_name: null,
      qr_data_url: null,
      qr_updated_at: null,
      last_error: null,
      updated_at: new Date().toISOString(),
      active_provider: 'log',
      automated_ready: false,
      external_provider_configured: false,
    });
  }

  if (path === '/admin/whatsapp/connect' && method === 'POST') {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu əməliyyat yalnız Admin üçün açıqdır.');
    }
    return ok(config, {
      state: 'DISCONNECTED',
      connected: false,
      phone_number: null,
      push_name: null,
      qr_data_url: null,
      qr_updated_at: null,
      last_error: 'Mock rejimdə real WhatsApp QR generasiyası deaktivdir (canlı backend tələb olunur).',
      updated_at: new Date().toISOString(),
      active_provider: 'log',
      automated_ready: false,
      external_provider_configured: false,
    });
  }

  if (path === '/admin/whatsapp/disconnect' && method === 'POST') {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu əməliyyat yalnız Admin üçün açıqdır.');
    }
    return ok(config, {
      state: 'DISCONNECTED',
      connected: false,
      phone_number: null,
      push_name: null,
      qr_data_url: null,
      qr_updated_at: null,
      last_error: null,
      updated_at: new Date().toISOString(),
      active_provider: 'log',
      automated_ready: false,
      external_provider_configured: false,
    });
  }

  if (path === '/admin/whatsapp/test' && method === 'POST') {
    const admin = getAuthenticatedBroker(db, config);
    if (admin.role !== 'ADMIN') {
      fail(config, 403, 'FORBIDDEN', 'Bu əməliyyat yalnız Admin üçün açıqdır.');
    }
    fail(config, 400, 'VALIDATION_ERROR', 'Mock rejimdə test WhatsApp mesajı göndərilmir.');
  }

  // ==========================================================================
  // 3. CRM — DRIVERS & DRIVER DOCUMENT GALLERY
  // ==========================================================================

  if (method === 'GET' && path === '/drivers') {
    const broker = getAuthenticatedBroker(db, config);
    const typeFilter = searchParams.get('type');
    const reliabilityFilter = searchParams.get('reliability');
    const search = (searchParams.get('search') || '').toLowerCase().trim();

    let list = (db.drivers[broker.id] || []).map((d) => ({
      ...d,
      reliability_tier: d.reliability_tier || 'MEDIUM',
      docs_count: (db.driverDocuments[d.id] || []).length,
    }));

    if (typeFilter === 'OWN' || typeFilter === 'EXTERNAL') {
      list = list.filter((d) => d.driver_type === typeFilter);
    }
    if (
      reliabilityFilter === 'HIGH' ||
      reliabilityFilter === 'MEDIUM' ||
      reliabilityFilter === 'LOW'
    ) {
      list = list.filter((d) => d.reliability_tier === reliabilityFilter);
    }
    if (search) {
      list = list.filter(
        (d) =>
          d.full_name.toLowerCase().includes(search) ||
          d.truck_plate.toLowerCase().includes(search) ||
          d.trailer_plate.toLowerCase().includes(search) ||
          d.phone.toLowerCase().includes(search) ||
          (d.notes || '').toLowerCase().includes(search)
      );
    }

    return ok(config, list, 200, { page: 1, limit: 50, total: list.length });
  }

  if (method === 'POST' && path === '/drivers') {
    const broker = getAuthenticatedBroker(db, config);
    const body = parseBody<CreateDriverRequest>(config);
    const phone = normalizeAzPhone(body.phone || '');

    if (!body.full_name?.trim() || !phone || !body.truck_plate?.trim()) {
      fail(config, 400, 'VALIDATION_ERROR', 'Sürücünün adı, telefon nömrəsi və maşın nömrəsi məcburidir.');
    }

    const newDriver: Driver = {
      id: randomId('drv'),
      full_name: body.full_name.trim(),
      phone,
      driver_type: body.driver_type === 'OWN' ? 'OWN' : 'EXTERNAL',
      reliability_tier:
        body.reliability_tier === 'HIGH' || body.reliability_tier === 'LOW'
          ? body.reliability_tier
          : 'MEDIUM',
      truck_plate: body.truck_plate.trim().toUpperCase(),
      trailer_plate: body.trailer_plate?.trim().toUpperCase() || '—',
      truck_type: body.truck_type?.trim() || 'Refrijerator (20t)',
      passport_no: body.passport_no?.trim() || null,
      license_no: body.license_no?.trim() || null,
      notes: body.notes?.trim() || null,
      docs_count: 0,
      created_at: new Date().toISOString(),
    };

    db.drivers[broker.id] = [newDriver, ...(db.drivers[broker.id] || [])];
    db.driverDocuments[newDriver.id] = [];
    saveDb(db);
    return ok(config, newDriver, 201);
  }

  const driverDocsMatch = path.match(/^\/drivers\/([^/]+)\/documents$/);
  if (driverDocsMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const driverId = driverDocsMatch[1];
    const driver = (db.drivers[broker.id] || []).find((d) => d.id === driverId);
    if (!driver) {
      fail(config, 404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }

    if (method === 'GET') {
      const docs = db.driverDocuments[driverId] || [];
      return ok(config, docs);
    }

    if (method === 'POST') {
      const formData = config.data as FormData;
      const files =
        formData instanceof FormData
          ? (formData.getAll('files').filter((f): f is File => f instanceof File))
          : [];

      if (files.length === 0) {
        fail(config, 400, 'VALIDATION_ERROR', 'Yükləmək üçün ən azı 1 sənəd şəkli seçin.');
      }

      const createdDocs: DriverDocument[] = [];
      for (const file of files) {
        const dataUrl = await fileToDataUrl(file);
        createdDocs.push({
          id: randomId('doc'),
          url: dataUrl,
          file_name: file.name,
          mime_type: file.type,
          file_size_kb: Math.max(1, Math.round(file.size / 1024)),
          uploaded_at: new Date().toISOString(),
        });
      }

      const existing = db.driverDocuments[driverId] || [];
      db.driverDocuments[driverId] = [...createdDocs, ...existing];
      driver.docs_count = db.driverDocuments[driverId].length;
      saveDb(db);
      return ok(config, createdDocs, 201);
    }
  }

  const driverDocDeleteMatch = path.match(/^\/drivers\/([^/]+)\/documents\/([^/]+)$/);
  if (method === 'DELETE' && driverDocDeleteMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const [, driverId, docId] = driverDocDeleteMatch;
    const driver = (db.drivers[broker.id] || []).find((d) => d.id === driverId);
    if (!driver) {
      fail(config, 404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }

    const existing = db.driverDocuments[driverId] || [];
    db.driverDocuments[driverId] = existing.filter((doc) => doc.id !== docId);
    driver.docs_count = db.driverDocuments[driverId].length;
    saveDb(db);
    return ok(config, { deleted: true });
  }

  const driverIdMatch = path.match(/^\/drivers\/([^/]+)$/);
  if (driverIdMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const driverId = driverIdMatch[1];
    const list = db.drivers[broker.id] || [];
    const index = list.findIndex((d) => d.id === driverId);

    if (index === -1) {
      fail(config, 404, 'NOT_FOUND', 'Sürücü tapılmadı.');
    }

    if (method === 'PATCH') {
      const body = parseBody<UpdateDriverRequest>(config);
      const existing = list[index];
      const updated: Driver = {
        ...existing,
        ...(body.full_name !== undefined ? { full_name: body.full_name.trim() } : {}),
        ...(body.phone !== undefined ? { phone: normalizeAzPhone(body.phone) } : {}),
        ...(body.driver_type !== undefined ? { driver_type: body.driver_type } : {}),
        ...(body.reliability_tier !== undefined
          ? { reliability_tier: body.reliability_tier }
          : {}),
        ...(body.truck_plate !== undefined
          ? { truck_plate: body.truck_plate.trim().toUpperCase() }
          : {}),
        ...(body.trailer_plate !== undefined
          ? { trailer_plate: body.trailer_plate.trim().toUpperCase() }
          : {}),
        ...(body.truck_type !== undefined ? { truck_type: body.truck_type.trim() } : {}),
        ...(body.passport_no !== undefined ? { passport_no: body.passport_no?.trim() || null } : {}),
        ...(body.license_no !== undefined ? { license_no: body.license_no?.trim() || null } : {}),
        ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
        docs_count: (db.driverDocuments[driverId] || []).length,
      };
      list[index] = updated;
      db.drivers[broker.id] = list;
      saveDb(db);
      return ok(config, updated);
    }

    if (method === 'DELETE') {
      list.splice(index, 1);
      db.drivers[broker.id] = list;
      saveDb(db);
      return ok(config, { deleted: true });
    }
  }

  // ==========================================================================
  // 4. CRM — CLIENTS
  // ==========================================================================

  if (method === 'GET' && path === '/clients') {
    const broker = getAuthenticatedBroker(db, config);
    const search = (searchParams.get('search') || '').toLowerCase().trim();

    let list = [...(db.clients[broker.id] || [])];
    if (search) {
      list = list.filter(
        (c) =>
          c.display_name.toLowerCase().includes(search) ||
          (c.phone && c.phone.toLowerCase().includes(search)) ||
          (c.notes && c.notes.toLowerCase().includes(search))
      );
    }

    return ok(config, list, 200, { page: 1, limit: 50, total: list.length });
  }

  if (method === 'POST' && path === '/clients') {
    const broker = getAuthenticatedBroker(db, config);
    const body = parseBody<CreateClientRequest>(config);

    if (!body.display_name?.trim()) {
      fail(config, 400, 'VALIDATION_ERROR', 'Yük yiyəsinin tanınma adı məcburidir.');
    }

    const rawPhone = body.phone?.trim() || '';
    const normalizedPhone = rawPhone && rawPhone !== '+994' ? normalizeAzPhone(rawPhone) : null;

    const newClient: Client = {
      id: randomId('cli'),
      display_name: body.display_name.trim(),
      phone: normalizedPhone && normalizedPhone.length > 4 ? normalizedPhone : null,
      notes: body.notes?.trim() || null,
      created_at: new Date().toISOString(),
    };

    db.clients[broker.id] = [newClient, ...(db.clients[broker.id] || [])];
    saveDb(db);
    return ok(config, newClient, 201);
  }

  const clientIdMatch = path.match(/^\/clients\/([^/]+)$/);
  if (clientIdMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const clientId = clientIdMatch[1];
    const list = db.clients[broker.id] || [];
    const index = list.findIndex((c) => c.id === clientId);

    if (index === -1) {
      fail(config, 404, 'NOT_FOUND', 'Yük yiyəsi tapılmadı.');
    }

    if (method === 'PATCH') {
      const body = parseBody<UpdateClientRequest>(config);
      const existing = list[index];
      const rawPhone = body.phone !== undefined ? body.phone?.trim() || '' : undefined;
      const normalizedPhone =
        rawPhone === undefined
          ? existing.phone
          : rawPhone && rawPhone !== '+994'
            ? normalizeAzPhone(rawPhone)
            : null;

      const updated: Client = {
        ...existing,
        ...(body.display_name !== undefined ? { display_name: body.display_name.trim() } : {}),
        phone: normalizedPhone && normalizedPhone.length > 4 ? normalizedPhone : null,
        ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      };
      list[index] = updated;
      db.clients[broker.id] = list;
      saveDb(db);
      return ok(config, updated);
    }

    if (method === 'DELETE') {
      list.splice(index, 1);
      db.clients[broker.id] = list;
      saveDb(db);
      return ok(config, { deleted: true });
    }
  }

  // ==========================================================================
  // 5. TRIPS, CMR, ZAYAVKA DATA & BROKER LOCATION REQUESTS
  // ==========================================================================

  if (method === 'GET' && path === '/trips') {
    const broker = getAuthenticatedBroker(db, config);
    const statusFilter = searchParams.get('status');
    const cmrFilter = searchParams.get('cmr_status');
    const driverTypeFilter = searchParams.get('driver_type');
    const search = (searchParams.get('search') || '').toLowerCase().trim();

    const payments = db.payments[broker.id] || [];
    let list = (db.trips[broker.id] || []).map((t) => {
      const locs = db.tripLocations[t.id] || [];
      return enrichTripWithPaymentTotals(
        {
          ...t,
          latest_location: locs.length > 0 ? locs[0] : t.latest_location ?? null,
        },
        payments
      );
    });

    if (statusFilter) {
      list = list.filter((t) => t.status === statusFilter);
    }
    if (cmrFilter) {
      list = list.filter((t) => t.cmr_status === cmrFilter);
    }
    if (driverTypeFilter) {
      list = list.filter((t) => t.driver_type === driverTypeFilter);
    }
    if (search) {
      list = list.filter(
        (t) =>
          t.trip_code.toLowerCase().includes(search) ||
          t.origin.toLowerCase().includes(search) ||
          t.destination.toLowerCase().includes(search) ||
          t.driver_name.toLowerCase().includes(search) ||
          t.truck_plate.toLowerCase().includes(search) ||
          t.client_name.toLowerCase().includes(search)
      );
    }

    return ok(config, list, 200, { page: 1, limit: 50, total: list.length });
  }

  if (method === 'POST' && path === '/trips') {
    const broker = getAuthenticatedBroker(db, config);
    const body = parseBody<CreateTripRequest>(config);

    const client = (db.clients[broker.id] || []).find((c) => c.id === body.client_id);
    const driver = (db.drivers[broker.id] || []).find((d) => d.id === body.driver_id);

    if (!client || !driver) {
      fail(config, 400, 'VALIDATION_ERROR', 'Sürücü və yük yiyəsini bazadan seçin.');
    }

    if (!body.origin?.trim() || !body.destination?.trim()) {
      fail(config, 400, 'VALIDATION_ERROR', 'Yükləmə və boşaltma ünvanlarını daxil edin.');
    }

    const clientPrice = Number(body.client_price) || 0;
    const driverPrice = Number(body.driver_price) || 0;
    if (clientPrice <= 0 || driverPrice <= 0) {
      fail(config, 400, 'VALIDATION_ERROR', 'Müştəri və sürücü qiymətləri 0-dan böyük olmalıdır.');
    }

    // Core Business Rule (§1.2 & §5.1): OWN driver automatically forces track_schedule = 'NONE'
    const effectiveSchedule = driver.driver_type === 'OWN' ? 'NONE' : body.track_schedule || 'ONCE_DAILY';

    const tripNumber = db.tripCounter || 104;
    db.tripCounter = tripNumber + 1;
    const tripId = randomId('trp');
    const locToken =
      driver.driver_type === 'EXTERNAL'
        ? Math.random().toString(36).slice(2, 10)
        : null;

    if (locToken) {
      db.locationTokens[locToken] = {
        token: locToken,
        brokerId: broker.id,
        tripId,
        expiresAt: Date.now() + 48 * 60 * 60 * 1000,
      };
    }

    const newTrip: TripSummaryItem = {
      id: tripId,
      trip_code: `LD-2026-0${tripNumber}`,
      client_id: client.id,
      client_name: client.display_name,
      driver_id: driver.id,
      driver_name: driver.full_name,
      driver_phone: driver.phone,
      driver_type: driver.driver_type,
      driver_reliability: driver.reliability_tier || 'MEDIUM',
      truck_plate: driver.truck_plate,
      trailer_plate: driver.trailer_plate,
      origin: body.origin.trim(),
      destination: body.destination.trim(),
      cargo_desc: body.cargo_desc?.trim() || 'Ümumi yük',
      weight_tons: Number(body.weight_tons) || 20,
      client_price: clientPrice,
      client_currency: body.client_currency || 'USD',
      driver_price: driverPrice,
      driver_currency: body.driver_currency || 'USD',
      client_paid_amount: 0,
      driver_paid_amount: 0,
      net_margin:
        body.client_currency === body.driver_currency ? clientPrice - driverPrice : null,
      status: 'LOADING',
      cmr_status: 'PENDING',
      cmr_url: null,
      track_schedule: effectiveSchedule,
      payment_due_date: body.payment_due_date,
      active_location_token: locToken,
      latest_location: null,
      created_at: new Date().toISOString(),
    };

    db.trips[broker.id] = [newTrip, ...(db.trips[broker.id] || [])];
    db.tripLocations[tripId] = [];
    saveDb(db);
    return ok(config, newTrip, 201);
  }

  const tripStatusMatch = path.match(/^\/trips\/([^/]+)\/status$/);
  if (method === 'PATCH' && tripStatusMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripStatusMatch[1];
    const body = parseBody<{ status?: TripStatus }>(config);
    const list = db.trips[broker.id] || [];
    const trip = list.find((t) => t.id === tripId);

    if (!trip || !body.status) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    trip.status = body.status;
    saveDb(db);
    return ok(config, enrichTripWithPaymentTotals(trip, db.payments[broker.id] || []));
  }

  const tripCmrMatch = path.match(/^\/trips\/([^/]+)\/cmr$/);
  if (method === 'POST' && tripCmrMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripCmrMatch[1];
    const trip = (db.trips[broker.id] || []).find((t) => t.id === tripId);

    if (!trip) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const formData = config.data as FormData;
    const file = formData instanceof FormData ? (formData.get('file') as File | null) : null;
    if (!file) {
      fail(config, 400, 'VALIDATION_ERROR', 'CMR şəkli seçilməyib.');
    }

    const cmrUrl = await fileToDataUrl(file);
    trip.cmr_status = 'RECEIVED';
    trip.cmr_url = cmrUrl;
    saveDb(db);

    return ok(config, {
      trip_id: trip.id,
      cmr_status: 'RECEIVED',
      cmr_url: cmrUrl,
    });
  }

  const tripZayavkaMatch = path.match(/^\/trips\/([^/]+)\/zayavka-data$/);
  if (method === 'GET' && tripZayavkaMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripZayavkaMatch[1];
    const trip = (db.trips[broker.id] || []).find((t) => t.id === tripId);
    if (!trip) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const driver = (db.drivers[broker.id] || []).find((d) => d.id === trip.driver_id);

    const zayavka: ZayavkaData = {
      trip_code: trip.trip_code,
      date: trip.created_at.slice(0, 10),
      origin: trip.origin,
      destination: trip.destination,
      cargo_desc: trip.cargo_desc,
      weight_tons: trip.weight_tons,
      driver_price: trip.driver_price,
      driver_currency: trip.driver_currency,
      broker: {
        full_name: broker.full_name,
        company_name: broker.company_name,
        phone: broker.phone,
        stamp_image_url: broker.stamp_image_url || null,
      },
      driver: {
        full_name: driver?.full_name || trip.driver_name,
        phone: driver?.phone || trip.driver_phone || '—',
        truck_plate: driver?.truck_plate || trip.truck_plate,
        trailer_plate: driver?.trailer_plate || trip.trailer_plate || '—',
        truck_type: driver?.truck_type || 'Refrijerator (20t)',
        passport_no: driver?.passport_no || null,
        license_no: driver?.license_no || null,
      },
    };

    return ok(config, zayavka);
  }

  const tripReqLocMatch = path.match(/^\/trips\/([^/]+)\/request-location$/);
  if (method === 'POST' && tripReqLocMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripReqLocMatch[1];
    const trip = (db.trips[broker.id] || []).find((t) => t.id === tripId);

    if (!trip) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    if (trip.driver_type === 'OWN') {
      fail(
        config,
        400,
        'VALIDATION_ERROR',
        'Şəxsi sürücülərə avtomatik WhatsApp lokasiya sorğusu göndərilmir.'
      );
    }

    const token = trip.active_location_token || Math.random().toString(36).slice(2, 10);
    const expiresAt = Date.now() + 48 * 60 * 60 * 1000;
    trip.active_location_token = token;
    db.locationTokens[token] = {
      token,
      brokerId: broker.id,
      tripId: trip.id,
      expiresAt,
    };
    saveDb(db);

    const originShort = trip.origin.split(',')[0].trim();
    const destShort = trip.destination.split(',')[0].trim();
    const trackingUrl = `${window.location.origin}/loc/${token}`;
    const brokerName = broker.company_name || broker.full_name;
    const message = `Salam! [${originShort} – ${destShort}] yükü üzrə (${brokerName}) hazırda haradasınız? Zəhmət olmasa dayanacaqda bu linkə daxil olub yerinizi bildirin: ${trackingUrl}`;
    const digits = (trip.driver_phone || '').replace(/\D/g, '');

    return ok(config, {
      whatsapp_sent: false,
      delivery_mode: 'MANUAL_WA_LINK',
      provider: 'log',
      expires_at: new Date(expiresAt).toISOString(),
      token,
      tracking_url: trackingUrl,
      whatsapp_message: message,
      whatsapp_direct_url: `https://wa.me/${digits}?text=${encodeURIComponent(message)}`,
    });
  }

  const tripLocationsMatch = path.match(/^\/trips\/([^/]+)\/locations$/);
  if (method === 'GET' && tripLocationsMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripLocationsMatch[1];
    const trip = (db.trips[broker.id] || []).find((t) => t.id === tripId);
    if (!trip) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    return ok(config, db.tripLocations[tripId] || []);
  }

  const tripDetailMatch = path.match(/^\/trips\/([^/]+)$/);
  if (method === 'GET' && tripDetailMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const tripId = tripDetailMatch[1];
    const trip = (db.trips[broker.id] || []).find((t) => t.id === tripId);
    if (!trip) {
      fail(config, 404, 'NOT_FOUND', 'Reys tapılmadı.');
    }

    const driver = (db.drivers[broker.id] || []).find((d) => d.id === trip.driver_id) || {
      id: trip.driver_id,
      full_name: trip.driver_name,
      phone: trip.driver_phone || '',
      driver_type: trip.driver_type,
      truck_plate: trip.truck_plate,
      trailer_plate: trip.trailer_plate || '—',
      truck_type: 'TIR',
      docs_count: 0,
      created_at: trip.created_at,
    };

    const client = (db.clients[broker.id] || []).find((c) => c.id === trip.client_id) || {
      id: trip.client_id,
      display_name: trip.client_name,
      phone: null,
      notes: null,
      created_at: trip.created_at,
    };

    const allPayments = db.payments[broker.id] || [];
    const tripPayments = allPayments.filter((p) => p.trip_id === trip.id);
    const locations = db.tripLocations[trip.id] || [];
    const enriched = enrichTripWithPaymentTotals(
      {
        ...trip,
        latest_location: locations[0] || trip.latest_location || null,
      },
      allPayments
    );

    const detail: TripDetail = {
      ...enriched,
      driver,
      client,
      payments: tripPayments,
      locations,
      whatsapp_automated: false,
      whatsapp_provider: 'log',
    };

    return ok(config, detail);
  }

  // ==========================================================================
  // 6. PUBLIC DRIVER LOCATION TRACKING (/loc/:token — NO JWT REQUIRED!)
  // ==========================================================================

  const publicLocMatch = path.match(/^\/loc\/([^/]+)$/);
  if (publicLocMatch) {
    const token = publicLocMatch[1];
    let tokenMeta = db.locationTokens[token];

    // Also locate across brokers if token matches active_location_token on any seeded trip
    if (!tokenMeta) {
      for (const [bId, brokerTrips] of Object.entries(db.trips)) {
        const found = brokerTrips.find((t) => t.active_location_token === token);
        if (found) {
          tokenMeta = {
            token,
            brokerId: bId,
            tripId: found.id,
            expiresAt: Date.now() + 48 * 60 * 60 * 1000,
          };
          db.locationTokens[token] = tokenMeta;
          saveDb(db);
          break;
        }
      }
    }

    if (!tokenMeta || Date.now() > tokenMeta.expiresAt) {
      fail(
        config,
        410,
        'LOCATION_TOKEN_EXPIRED',
        'Bu keçidin 48 saatlıq istifadə müddəti başa çatıb.'
      );
    }

    const broker = db.brokers.find((b) => b.id === tokenMeta.brokerId);
    const trip = (db.trips[tokenMeta.brokerId] || []).find((t) => t.id === tokenMeta.tripId);

    if (!trip || !broker) {
      fail(config, 404, 'NOT_FOUND', 'Reys məlumatı tapılmadı.');
    }

    if (method === 'GET') {
      const originShort = trip.origin.split(',')[0].trim();
      const destShort = trip.destination.split(',')[0].trim();

      // Privacy Rule (§6.5): Strictly NO client name, NO client phone, NO freight prices!
      return ok(config, {
        trip_code: trip.trip_code,
        route_label: `${originShort} – ${destShort}`,
        driver_first_name: trip.driver_name.split(' ')[0],
        broker_name: broker.company_name || broker.full_name,
      });
    }

    if (method === 'POST') {
      const body = parseBody<SubmitDriverLocationRequest>(config);
      let savedLabel = '';
      let newLoc: TripLocation;

      if (body.source === 'GPS') {
        const lat = Number(body.latitude);
        const lng = Number(body.longitude);
        if (Number.isNaN(lat) || Number.isNaN(lng)) {
          fail(config, 400, 'VALIDATION_ERROR', 'GPS koordinatları oxuna bilmədi.');
        }

        savedLabel = await resolveReverseGeocodeLabel(lat, lng);
        newLoc = {
          id: randomId('loc'),
          source: 'GPS',
          latitude: lat,
          longitude: lng,
          location_label: savedLabel,
          fallback_status: null,
          is_problem: false,
          note: null,
          created_at: new Date().toISOString(),
        };
      } else if (body.source === 'FALLBACK_BUTTON') {
        const fb: FallbackStatus = body.fallback_status || 'IN_TRANSIT';
        savedLabel = FALLBACK_STATUS_LABELS[fb] || 'Yoldayam';
        const isProblem = Boolean(body.is_problem || fb === 'PROBLEM');

        newLoc = {
          id: randomId('loc'),
          source: 'FALLBACK_BUTTON',
          latitude: null,
          longitude: null,
          location_label: savedLabel,
          fallback_status: fb,
          is_problem: isProblem,
          note: body.note?.trim() || null,
          created_at: new Date().toISOString(),
        };

        // Sync trip status across matching broker copies if non-problem movement button pressed
        if (fb === 'CUSTOMS' || fb === 'IN_TRANSIT' || fb === 'UNLOADING') {
          Object.values(db.trips).forEach((tList) => {
            const matching = tList.find((item) => item.id === trip.id);
            if (matching && matching.status !== 'DELIVERED' && matching.status !== 'CANCELLED') {
              matching.status = fb;
            }
          });
        }
      } else {
        fail(config, 400, 'VALIDATION_ERROR', 'Yanlış məkan mənbəyi.');
      }

      db.tripLocations[trip.id] = [newLoc, ...(db.tripLocations[trip.id] || [])];
      Object.values(db.trips).forEach((tList) => {
        const matching = tList.find((item) => item.id === trip.id);
        if (matching) {
          matching.latest_location = newLoc;
        }
      });
      saveDb(db);

      return ok(config, {
        saved_label: savedLabel,
        timestamp: newLoc.created_at,
        message: 'Təşəkkür edirik! Məlumat dispetçerə ötürüldü.',
      });
    }
  }

  // ==========================================================================
  // 7. DUAL-CURRENCY CASH DESK & FINANCE (USD & AZN)
  // ==========================================================================

  if (method === 'GET' && path === '/payments') {
    const broker = getAuthenticatedBroker(db, config);
    const currency = searchParams.get('currency');
    const direction = searchParams.get('direction');
    const tripId = searchParams.get('trip_id');
    const from = searchParams.get('from');
    const to = searchParams.get('to');

    const trips = db.trips[broker.id] || [];
    let list = (db.payments[broker.id] || []).map((p) => {
      const trip = trips.find((t) => t.id === p.trip_id);
      const originShort = trip?.origin.split(',')[0] || '';
      const destShort = trip?.destination.split(',')[0] || '';
      return {
        ...p,
        trip_code: p.trip_code || trip?.trip_code || '—',
        trip_route: p.trip_route || (trip ? `${originShort} → ${destShort}` : '—'),
        counterparty_name:
          p.counterparty_name ||
          (p.direction === 'INCOMING_CLIENT' ? trip?.client_name : trip?.driver_name) ||
          '—',
      };
    });

    if (currency === 'USD' || currency === 'AZN') {
      list = list.filter((p) => p.currency === currency);
    }
    if (direction === 'INCOMING_CLIENT' || direction === 'OUTGOING_DRIVER') {
      list = list.filter((p) => p.direction === direction);
    }
    if (tripId) {
      list = list.filter((p) => p.trip_id === tripId);
    }
    if (from) {
      list = list.filter((p) => p.paid_at >= from);
    }
    if (to) {
      list = list.filter((p) => p.paid_at <= to);
    }

    return ok(config, list);
  }

  if (method === 'POST' && path === '/payments') {
    const broker = getAuthenticatedBroker(db, config);
    const body = parseBody<CreatePaymentRequest>(config);

    const trip = (db.trips[broker.id] || []).find((t) => t.id === body.trip_id);
    if (!trip) {
      fail(config, 400, 'VALIDATION_ERROR', 'Ödənişin aid olduğu reysi seçin.');
    }

    const amount = Number(body.amount) || 0;
    if (amount <= 0) {
      fail(config, 400, 'VALIDATION_ERROR', 'Ödəniş məbləği 0-dan böyük olmalıdır.');
    }

    const originShort = trip.origin.split(',')[0].trim();
    const destShort = trip.destination.split(',')[0].trim();

    const newPayment: Payment = {
      id: randomId('pay'),
      trip_id: trip.id,
      trip_code: trip.trip_code,
      trip_route: `${originShort} → ${destShort}`,
      counterparty_name:
        body.direction === 'INCOMING_CLIENT' ? trip.client_name : trip.driver_name,
      direction: body.direction,
      amount,
      currency: body.currency,
      method: body.method,
      is_advance: Boolean(body.is_advance),
      paid_at: body.paid_at || getTodayIsoDate(),
      note: body.note?.trim() || null,
      created_at: new Date().toISOString(),
    };

    db.payments[broker.id] = [newPayment, ...(db.payments[broker.id] || [])];
    saveDb(db);
    return ok(config, newPayment, 201);
  }

  const paymentDeleteMatch = path.match(/^\/payments\/([^/]+)$/);
  if (method === 'DELETE' && paymentDeleteMatch) {
    const broker = getAuthenticatedBroker(db, config);
    const paymentId = paymentDeleteMatch[1];
    db.payments[broker.id] = (db.payments[broker.id] || []).filter((p) => p.id !== paymentId);
    saveDb(db);
    return ok(config, { deleted: true });
  }

  if (method === 'GET' && path === '/finance/summary') {
    const broker = getAuthenticatedBroker(db, config);
    const monthFilter = searchParams.get('month') || '';
    let trips = db.trips[broker.id] || [];
    let payments = db.payments[broker.id] || [];

    if (monthFilter && /^\d{4}-\d{2}$/.test(monthFilter)) {
      const filteredTrips = trips.filter((t) => t.created_at.startsWith(monthFilter));
      if (filteredTrips.length > 0) {
        const allowedTripIds = new Set(filteredTrips.map((t) => t.id));
        trips = filteredTrips;
        payments = payments.filter((p) => allowedTripIds.has(p.trip_id));
      }
    }

    const allTrips = db.trips[broker.id] || [];
    const activeTrips = allTrips.filter(
      (t) => t.status !== 'DELIVERED' && t.status !== 'CANCELLED'
    );
    const pendingCmr = allTrips.filter(
      (t) => t.cmr_status === 'PENDING' && t.status !== 'CANCELLED'
    );

    const summary: FinanceSummary = {
      period: monthFilter || getTodayIsoDate().slice(0, 7),
      balances: {
        USD: computeCurrencySummary('USD', trips, payments),
        AZN: computeCurrencySummary('AZN', trips, payments),
      },
      pending_cmr_count: pendingCmr.length,
      active_trips_count: activeTrips.length,
    };

    return ok(config, summary);
  }

  fail(config, 404, 'NOT_FOUND', `Endpoint tapılmadı: ${method} ${path}`);
}
