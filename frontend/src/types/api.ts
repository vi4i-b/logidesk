// ============================================================================
// LogiDesk v1.1 — Complete REST API Contract Types (docs/API_CONTRACT.md)
// ============================================================================

export type BrokerRole = 'BROKER' | 'ADMIN';
export type AccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'SUSPENDED';
export type OtpPurpose = 'PASSWORD_RESET' | 'PHONE_VERIFY';
export type DriverType = 'OWN' | 'EXTERNAL';
export type DriverReliability = 'HIGH' | 'MEDIUM' | 'LOW';
export type WhatsAppDeliveryMode = 'API_AUTOMATED' | 'MANUAL_WA_LINK' | 'API_FAILED';
export type CurrencyCode = 'USD' | 'AZN';

export type TripStatus =
  | 'LOADING'
  | 'CUSTOMS'
  | 'IN_TRANSIT'
  | 'UNLOADING'
  | 'DELIVERED'
  | 'CANCELLED';

export type CmrStatus = 'PENDING' | 'RECEIVED';
export type TrackSchedule = 'NONE' | 'ONCE_DAILY' | 'TWICE_DAILY';
export type LocationSource = 'GPS' | 'FALLBACK_BUTTON' | 'MANUAL_BROKER';
export type FallbackStatus = 'CUSTOMS' | 'IN_TRANSIT' | 'UNLOADING' | 'PROBLEM';
export type PaymentDirection = 'INCOMING_CLIENT' | 'OUTGOING_DRIVER';
export type PaymentMethod = 'CASH' | 'TRANSFER';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_OTP'
  | 'INVALID_CREDENTIALS'
  | 'TOKEN_EXPIRED'
  | 'INVALID_REFRESH_TOKEN'
  | 'ACCOUNT_PENDING_APPROVAL'
  | 'ACCOUNT_SUSPENDED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'PHONE_ALREADY_EXISTS'
  | 'LOCATION_TOKEN_EXPIRED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorDetail {
  code: ApiErrorCode | string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorDetail;
}

// ----------------------------------------------------------------------------
// Auth, Stamp & Admin Models
// ----------------------------------------------------------------------------

export interface Broker {
  id: string;
  full_name: string;
  company_name: string | null;
  phone: string;
  role: BrokerRole;
  status: AccountStatus;
  approved_at?: string | null;
  stamp_image_url?: string | null;
  created_at?: string;
}

export interface RegisterRequest {
  full_name: string;
  phone: string;
  password: string;
  company_name?: string;
}

export interface RegisterResponseData {
  status: AccountStatus;
  message: string;
}

export interface LoginRequest {
  phone: string;
  password: string;
  remember_me: boolean;
}

export interface LoginResponseData {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  broker: Broker;
}

export interface RefreshResponseData {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface ForgotPasswordRequest {
  phone: string;
}

export interface ForgotPasswordResponseData {
  otp_sent: boolean;
  expires_in_sec: number;
}

export interface ResetPasswordRequest {
  phone: string;
  otp_code: string;
  new_password: string;
}

export interface ResetPasswordResponseData {
  password_reset: boolean;
}

export interface StampUploadResponseData {
  stamp_image_url: string;
}

export type BuiltInWhatsAppState = 'DISCONNECTED' | 'CONNECTING' | 'QR_READY' | 'CONNECTED';

export interface AdminWhatsAppStatus {
  state: BuiltInWhatsAppState;
  connected: boolean;
  phone_number: string | null;
  push_name: string | null;
  qr_data_url: string | null;
  qr_updated_at: string | null;
  last_error: string | null;
  updated_at: string;
  active_provider: string;
  automated_ready: boolean;
  external_provider_configured: boolean;
}

export interface AdminWhatsAppTestResponse {
  sent: boolean;
  provider: string;
  phone: string;
}

// ----------------------------------------------------------------------------
// CRM — Drivers, Document Gallery & Clients
// ----------------------------------------------------------------------------

export interface Driver {
  id: string;
  full_name: string;
  phone: string;
  driver_type: DriverType;
  reliability_tier?: DriverReliability;
  truck_plate: string;
  trailer_plate: string;
  truck_type: string;
  passport_no?: string | null;
  license_no?: string | null;
  notes?: string | null;
  docs_count: number;
  created_at: string;
}

export interface CreateDriverRequest {
  full_name: string;
  phone: string;
  driver_type: DriverType;
  reliability_tier?: DriverReliability;
  truck_plate: string;
  trailer_plate: string;
  truck_type: string;
  passport_no?: string;
  license_no?: string;
  notes?: string;
}

export type UpdateDriverRequest = Partial<CreateDriverRequest>;

export interface DriverDocument {
  id: string;
  url: string;
  file_name: string;
  mime_type?: string;
  file_size_kb?: number;
  uploaded_at: string;
}

export interface Client {
  id: string;
  display_name: string;
  phone: string | null;
  notes: string | null;
  created_at: string;
}

export interface CreateClientRequest {
  display_name: string;
  phone?: string | null;
  notes?: string | null;
}

export type UpdateClientRequest = Partial<CreateClientRequest>;

// ----------------------------------------------------------------------------
// Trips, CMR, Zayavka & Automated Location Tracking
// ----------------------------------------------------------------------------

export interface TripLocation {
  id: string;
  source: LocationSource;
  latitude: number | null;
  longitude: number | null;
  location_label: string;
  fallback_status: FallbackStatus | null;
  is_problem: boolean;
  note: string | null;
  created_at: string;
}

export interface TripSummaryItem {
  id: string;
  trip_code: string;
  client_id: string;
  client_name: string;
  driver_id: string;
  driver_name: string;
  driver_phone?: string;
  driver_type: DriverType;
  driver_reliability?: DriverReliability;
  truck_plate: string;
  trailer_plate?: string;
  origin: string;
  destination: string;
  cargo_desc: string;
  weight_tons: number;
  client_price: number;
  client_currency: CurrencyCode;
  driver_price: number;
  driver_currency: CurrencyCode;
  client_paid_amount?: number;
  driver_paid_amount?: number;
  net_margin: number | null;
  status: TripStatus;
  cmr_status: CmrStatus;
  cmr_url?: string | null;
  track_schedule: TrackSchedule;
  payment_due_date: string;
  active_location_token?: string | null;
  latest_location?: TripLocation | null;
  created_at: string;
}

export interface CreateTripRequest {
  client_id: string;
  driver_id: string;
  origin: string;
  destination: string;
  cargo_desc: string;
  weight_tons: number;
  client_price: number;
  client_currency: CurrencyCode;
  driver_price: number;
  driver_currency: CurrencyCode;
  track_schedule: TrackSchedule;
  payment_due_date: string;
}

export interface TripDetail extends TripSummaryItem {
  driver: Driver;
  client: Client;
  payments: Payment[];
  locations: TripLocation[];
  whatsapp_automated?: boolean;
  whatsapp_provider?: string;
}

export interface CmrUploadResponseData {
  trip_id: string;
  cmr_status: CmrStatus;
  cmr_url: string;
}

export interface ZayavkaData {
  trip_code: string;
  date: string;
  origin: string;
  destination: string;
  cargo_desc: string;
  weight_tons: number;
  driver_price: number;
  driver_currency: CurrencyCode;
  broker: {
    full_name: string;
    company_name: string | null;
    phone: string;
    stamp_image_url: string | null;
  };
  driver: {
    full_name: string;
    phone: string;
    truck_plate: string;
    trailer_plate: string;
    truck_type: string;
    passport_no: string | null;
    license_no: string | null;
  };
}

export interface PublicLocationInfo {
  trip_code: string;
  route_label: string;
  driver_first_name: string;
  broker_name: string;
}

export type SubmitDriverLocationRequest =
  | {
      source: 'GPS';
      latitude: number;
      longitude: number;
    }
  | {
      source: 'FALLBACK_BUTTON';
      fallback_status: FallbackStatus;
      is_problem?: boolean;
      note?: string;
    };

export interface SubmitDriverLocationResponseData {
  saved_label: string;
  timestamp: string;
  message: string;
}

export interface RequestLocationResponseData {
  whatsapp_sent: boolean;
  delivery_mode?: WhatsAppDeliveryMode;
  provider?: string;
  expires_at: string;
  token?: string;
  tracking_url?: string;
  whatsapp_message?: string;
  whatsapp_direct_url?: string;
  error_reason?: string;
}

// ----------------------------------------------------------------------------
// Dual-Currency Cash Desk / Finance (USD & AZN)
// ----------------------------------------------------------------------------

export interface Payment {
  id: string;
  trip_id: string;
  trip_code?: string;
  trip_route?: string;
  counterparty_name?: string;
  direction: PaymentDirection;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  is_advance: boolean;
  paid_at: string;
  note: string | null;
  created_at: string;
}

export interface CreatePaymentRequest {
  trip_id: string;
  direction: PaymentDirection;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  is_advance: boolean;
  paid_at: string;
  note?: string;
}

export interface CurrencyBalanceSummary {
  total_receivable: number;
  total_payable: number;
  net_profit: number;
  overdue_receivable: number;
}

export interface FinanceSummary {
  period: string;
  balances: {
    USD: CurrencyBalanceSummary;
    AZN: CurrencyBalanceSummary;
  };
  pending_cmr_count: number;
  active_trips_count: number;
}
