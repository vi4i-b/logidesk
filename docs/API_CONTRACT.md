# LogiDesk — REST API Contract (v1.1 MVP)

Bu sənəd **Frontend (Məhəmməd Qiyasov)** və **Backend (Cəlil)** komandalarının bir-birini gözləmədən paralel və konfliktsiz işləməsi üçün rəsmi API müqaviləsidir. Hər iki tərəf burada göstərilən URL, HTTP metodu, ENUM dəyərləri və JSON cavab strukturuna sadiq qalmalıdır.

---

## 1. Ümumi Qaydalar və Standart Cavab Formatı

### 1.1. Base URL

| Mühit | Base URL |
| :--- | :--- |
| **Production (HTTPS məcburidir)** | `https://api.logidesk.az/api/v1` |
| **Lokal İnkişaf (Development)** | `http://localhost:5000/api/v1` |

### 1.2. Autentifikasiya və Token Rotasiyası

- **İctimai (Public) Endpointlər:**
  - `POST /api/v1/auth/register`
  - `POST /api/v1/auth/login`
  - `POST /api/v1/auth/refresh`
  - `POST /api/v1/auth/forgot-password`
  - `POST /api/v1/auth/reset-password`
  - `GET /api/v1/loc/:token`
  - `POST /api/v1/loc/:token`
- **Qorunan (Protected) Endpointlər:** Yuxarıdakılar xaricində bütün sorğular HTTP Header-də JWT Access Token göndərməlidir:
  ```http
  Authorization: Bearer <access_token>
  ```
- **Sessiya Müddəti:**
  - `access_token`: **30 dəqiqə** (`expires_in: 1800` saniyə).
  - `refresh_token`: **30 gün** (`HttpOnly / Secure Cookie` və ya şifrəli saxlama).
  - Backend `401` və `error.code === "TOKEN_EXPIRED"` qaytardıqda, Frontend Axios interceptor-u istifadəçini sistemdən çıxarmadan arxa planda `POST /api/v1/auth/refresh` çağırıb yeni `access_token` və rotasiya olunmuş `refresh_token` alır.
- **Multi-Tenant İzolyasiya:** Bütün qorunan sorğularda Backend məlumatları avtomatik olaraq JWT daxilindəki `broker_id` üzrə filtr edir (`WHERE broker_id = req.user.id`). Yalnız `status = "ACTIVE"` olan hesablar qorunan endpointlərdən istifadə edə bilər.

### 1.3. Tarix və Saat Formatı

- Bütün tarix-saat sahələri **ISO-8601 UTC** formatında ötürülür (məs: `"2026-12-07T10:15:00Z"`).
- Yalnız təqvim günü olan sahələr (`payment_due_date`, `paid_at`) `YYYY-MM-DD` formatında ötürülür (məs: `"2026-12-20"`).
- Frontend tarixləri yerli Bakı vaxtına (`UTC+4`, `Asia/Baku`) çevirib göstərir.

### 1.4. Standart JSON Zərfi (Response Envelope)

**Uğurlu Cavab (`200 OK` / `201 Created`):**

```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 45
  }
}
```
> `meta` obyekti yalnız səhifələnən siyahı (list) cavablarında qaytarılır.

**Xəta Cavabı (`400` / `401` / `403` / `404` / `409` / `429` / `500`):**

```json
{
  "success": false,
  "error": {
    "code": "ACCOUNT_PENDING_APPROVAL",
    "message": "Hesabınız hələ admin tərəfindən təsdiqlənməyib."
  }
}
```

### 1.5. Standart Xəta Kodları (`error.code`)

| HTTP Status | `error.code` | İzahı |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Göndərilən sahələr natamamdır və ya format yanlışdır |
| `400` | `INVALID_OTP` | OTP kodu yanlışdır, istifadə olunub və ya vaxtı bitib |
| `401` | `INVALID_CREDENTIALS` | Telefon nömrəsi və ya şifrə yanlışdır |
| `401` | `TOKEN_EXPIRED` | Access Token vaxtı bitib (Frontend `/auth/refresh` çağırmalıdır) |
| `401` | `INVALID_REFRESH_TOKEN` | Refresh Token etibarsızdır və ya ləğv edilib (Yenidən login tələb olunur) |
| `403` | `ACCOUNT_PENDING_APPROVAL` | Makler hesabı hələ Admin tərəfindən təsdiqlənməyib |
| `403` | `ACCOUNT_SUSPENDED` | Makler hesabı dayandırılıb |
| `403` | `FORBIDDEN` | Bu əməliyyat üçün icazə yoxdur (məs: `ADMIN` rolu tələb olunur) |
| `404` | `NOT_FOUND` | Sorğulanan resurs tapılmadı (və ya başqa maklerə aiddir) |
| `409` | `PHONE_ALREADY_EXISTS` | Bu telefon nömrəsi artıq qeydiyyatdan keçib |
| `410` | `LOCATION_TOKEN_EXPIRED` | Sürücü lokasiya linkinin 48 saatlıq müddəti bitib |
| `429` | `RATE_LIMITED` | Çox sayda sorğu göndərilib (məs: 15 dəqiqədə >3 OTP cəhdi) |
| `500` | `INTERNAL_ERROR` | Gözlənilməz server xətası |

---

## 2. Ortaq ENUM Tipləri

Frontend TypeScript tipləri və Backend Prisma sxemi aşağıdakı dəqiq dəyərləri paylaşır:

```ts
export type BrokerRole = 'BROKER' | 'ADMIN';
export type AccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'SUSPENDED';
export type OtpPurpose = 'PASSWORD_RESET' | 'PHONE_VERIFY';
export type DriverType = 'OWN' | 'EXTERNAL';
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
```

---

## 3. Autentifikasiya, Uzun Sessiya, WhatsApp OTP və Admin Təsdiqi

### Endpoint Xülasəsi

| Metod | Endpoint | Giriş | Təsvir |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | İctimai | Yeni makler müraciəti (`PENDING_APPROVAL` yaradır, token vermir) |
| `POST` | `/api/v1/auth/login` | İctimai | Sistemə giriş (yalnız `ACTIVE` hesablar; 30 dəq Access + 30 gün Refresh) |
| `POST` | `/api/v1/auth/refresh` | İctimai | Refresh Token ilə sessiyanı avtomatik uzat (Token Rotation) |
| `POST` | `/api/v1/auth/logout` | İctimai / JWT | Cari Refresh Token-i bazada ləğv et (`revoked_at`) |
| `POST` | `/api/v1/auth/forgot-password` | İctimai | `ACTIVE` maklerin nömrəsinə WhatsApp ilə 6 rəqəmli OTP göndər |
| `POST` | `/api/v1/auth/reset-password` | İctimai | OTP kodu ilə şifrəni yenilə və köhnə Refresh Token-ləri sıfırla |
| `GET` | `/api/v1/auth/me` | Makler (JWT) | Cari maklerin profil məlumatları |
| `POST` | `/api/v1/auth/stamp` | Makler (JWT) | Zayavka PDF üçün möhür/imza şəkli yüklə (`multipart/form-data`) |
| `GET` | `/api/v1/admin/brokers` | Admin (JWT) | Maklerlərin siyahısı (`?status=PENDING_APPROVAL\|ACTIVE\|SUSPENDED`) |
| `PATCH` | `/api/v1/admin/brokers/:id/status` | Admin (JWT) | Makler hesabını təsdiqlə (`ACTIVE`) və ya dayandır (`SUSPENDED`) |

### 3.1. `POST /api/v1/auth/register`

**Request Body:**
```json
{
  "full_name": "Rəşad Məmmədov",
  "phone": "+994501234567",
  "password": "GucluSifre2026!",
  "company_name": "Rəşad Trans MMC"
}
```

**Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "status": "PENDING_APPROVAL",
    "message": "Müraciətiniz qəbul edildi, hesabınız təsdiqləndikdən sonra WhatsApp-la məlumat veriləcək."
  }
}
```

### 3.2. `POST /api/v1/auth/login`

**Request Body:**
```json
{
  "phone": "+994501234567",
  "password": "GucluSifre2026!",
  "remember_me": true
}
```

**Response (`200 OK` — yalnız `status === 'ACTIVE'` olduqda):**
```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "refresh_token": "rt_9f8a7c6d5e4b...",
    "expires_in": 1800,
    "broker": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "full_name": "Rəşad Məmmədov",
      "company_name": "Rəşad Trans MMC",
      "phone": "+994501234567",
      "role": "BROKER",
      "status": "ACTIVE",
      "stamp_image_url": null
    }
  }
}
```
> Qeyd: Hesab `PENDING_APPROVAL` statusundadırsa `403 ACCOUNT_PENDING_APPROVAL` qaytarılır. Backend `refresh_token`-i həm JSON body-də, həm də `HttpOnly; Secure; SameSite=Lax` cookie-də qaytara bilər.

### 3.3. `POST /api/v1/auth/refresh`

**Request Body** (Cookie istifadə edilmədikdə):
```json
{
  "refresh_token": "rt_9f8a7c6d5e4b..."
}
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIsYeniToken...",
    "refresh_token": "rt_yeniRotasiyaOlunmusToken...",
    "expires_in": 1800
  }
}
```

### 3.4. `POST /api/v1/auth/logout`

**Request Body:**
```json
{
  "refresh_token": "rt_yeniRotasiyaOlunmusToken..."
}
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "logged_out": true
  }
}
```

### 3.5. `POST /api/v1/auth/forgot-password`

> Rate limit: Eyni nömrəyə **15 dəqiqə ərzində maksimum 3 sorğu**. OTP kodunun etibarlılıq müddəti **5 dəqiqə** (`300` saniyə), maksimum səhv cəhd sayı **5**.

**Request Body:**
```json
{
  "phone": "+994501234567"
}
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "otp_sent": true,
    "expires_in_sec": 300
  }
}
```

### 3.6. `POST /api/v1/auth/reset-password`

**Request Body:**
```json
{
  "phone": "+994501234567",
  "otp_code": "482910",
  "new_password": "YeniGucluSifre2026!"
}
```

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "password_reset": true
  }
}
```

### 3.7. `GET /api/v1/auth/me`

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "full_name": "Rəşad Məmmədov",
    "company_name": "Rəşad Trans MMC",
    "phone": "+994501234567",
    "role": "BROKER",
    "status": "ACTIVE",
    "stamp_image_url": "https://r2.logidesk.az/presigned/stamp_01.png?X-Amz-Expires=3600"
  }
}
```

### 3.8. `POST /api/v1/auth/stamp`

- **Content-Type:** `multipart/form-data`
- **Form Field:** `file` (PNG / WebP şəffaf fonlu möhür/imza şəkli)

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "stamp_image_url": "https://r2.logidesk.az/presigned/stamp_01.png?X-Amz-Expires=3600"
  }
}
```

### 3.9. Admin Pilot İdarəetməsi (`ADMIN` rolu tələb olunur)

- **`GET /api/v1/admin/brokers?status=PENDING_APPROVAL`**
  ```json
  {
    "success": true,
    "data": [
      {
        "id": "brk_02",
        "full_name": "Elvin Əliyev",
        "company_name": null,
        "phone": "+994552223344",
        "role": "BROKER",
        "status": "PENDING_APPROVAL",
        "approved_at": null,
        "created_at": "2026-12-07T08:30:00Z"
      }
    ]
  }
  ```

- **`PATCH /api/v1/admin/brokers/:id/status`**
  - **Request Body:**
    ```json
    {
      "status": "ACTIVE"
    }
    ```
  - **Response (`200 OK`):** Yenilənmiş broker obyekti (`approved_at` doldurulmuş halda). `ACTIVE` edildikdə maklerə WhatsApp təsdiq bildirişi göndərilə bilər.

- **Daxili WhatsApp QR Bağlantısı (`ADMIN` only):**
  - `GET /api/v1/admin/whatsapp/status` — Daxili WhatsApp sessiyasının canlı statusu (`DISCONNECTED` / `CONNECTING` / `QR_READY` / `CONNECTED`), `qr_data_url`, `phone_number` və `automated_ready`.
  - `POST /api/v1/admin/whatsapp/connect` — Daxili Baileys (PostgreSQL sessiyalı) bağlantısını başladır və QR kod yaradır.
  - `POST /api/v1/admin/whatsapp/disconnect` — Sessiyanı bağlayır və PostgreSQL auth açarlarını təmizləyir.
  - `POST /api/v1/admin/whatsapp/test` — `{ "phone": "+994501234567", "message"?: "..." }` — Real test mesajı göndərir.

---

## 4. Baza (CRM) — Sürücülər, Sənəd Qalereyası və Yük Yiyələri

### Endpoint Xülasəsi

| Metod | Endpoint | Təsvir |
| :--- | :--- | :--- |
| `GET` | `/api/v1/drivers` | Sürücülər siyahısı (`?type=OWN\|EXTERNAL&reliability=HIGH\|MEDIUM\|LOW&search=...&page=1&limit=20`) |
| `POST` | `/api/v1/drivers` | Yeni sürücü əlavə et |
| `PATCH` | `/api/v1/drivers/:id` | Sürücü məlumatlarını redaktə et |
| `DELETE` | `/api/v1/drivers/:id` | Sürücünü sil / arxivlə |
| `POST` | `/api/v1/drivers/:id/documents` | Sürücü Qalereyasına toplu sənəd yüklə (`files[]`, kateqoriyasız) |
| `GET` | `/api/v1/drivers/:id/documents` | Sürücü sənədlərini gətir (1 saatlıq Presigned URL-lərlə) |
| `DELETE` | `/api/v1/drivers/:id/documents/:docId` | Sənədi həm Storage-dan, həm DB-dən sil |
| `GET` | `/api/v1/clients` | Yük yiyələri siyahısı (`?search=...&page=1&limit=20`) |
| `POST` | `/api/v1/clients` | Yeni yük yiyəsi əlavə et (`phone` məcburi deyil!) |
| `PATCH` | `/api/v1/clients/:id` | Yük yiyəsi məlumatlarını redaktə et |
| `DELETE` | `/api/v1/clients/:id` | Yük yiyəsini sil / arxivlə |

### 4.1. Sürücülər (`/api/v1/drivers`)

**`POST /api/v1/drivers` — Request Body:**
```json
{
  "full_name": "Xəyal Hüseynov",
  "phone": "+994503334455",
  "driver_type": "EXTERNAL",
  "reliability_tier": "HIGH",
  "truck_plate": "99-JX-450",
  "trailer_plate": "99-ZA-120",
  "truck_type": "Refrijerator (20t)",
  "passport_no": "AA1234567",
  "license_no": "AZ987654",
  "notes": "Moskva xəttini yaxşı tanıyır"
}
```
> `reliability_tier` dəyərləri: `'HIGH'` (*Etibarlı — yaşıl*), `'MEDIUM'` (*Orta — sarı, defolt*), `'LOW'` (*Riskli — qırmızı*).

**`GET /api/v1/drivers` — Nümunə Element:**
```json
{
  "id": "drv_99b04",
  "full_name": "Xəyal Hüseynov",
  "phone": "+994503334455",
  "driver_type": "EXTERNAL",
  "reliability_tier": "HIGH",
  "truck_plate": "99-JX-450",
  "trailer_plate": "99-ZA-120",
  "truck_type": "Refrijerator (20t)",
  "passport_no": "AA1234567",
  "license_no": "AZ987654",
  "notes": "Moskva xəttini yaxşı tanıyır",
  "docs_count": 4,
  "created_at": "2026-12-07T09:00:00Z"
}
```

### 4.2. Sürücü Sənəd Qalereyası (`/api/v1/drivers/:id/documents`)

- **`POST /api/v1/drivers/:id/documents`**
  - **Content-Type:** `multipart/form-data`
  - **Form Field:** `files` (çoxlu fayl — Frontend tərəfindən `max 1200px`, `~200–300 KB` sıxılmış şəkillər; `doc_type` yoxdur).
  - **Response (`201 Created`):**
    ```json
    {
      "success": true,
      "data": [
        {
          "id": "doc_01",
          "url": "https://r2.logidesk.az/presigned/doc_01.jpg?X-Amz-Expires=3600",
          "file_name": "pasport_on.jpg",
          "file_size_kb": 215,
          "uploaded_at": "2026-12-07T09:05:00Z"
        }
      ]
    }
    ```

- **`GET /api/v1/drivers/:id/documents`** — Eyni massiv strukturunu 1 saatlıq yenilənmiş Presigned URL-lərlə qaytarır.
- **`DELETE /api/v1/drivers/:id/documents/:docId`** → `{ "success": true, "data": { "deleted": true } }`

### 4.3. Yük Yiyələri (`/api/v1/clients`)

> **Biznes Qaydası:** Müştəri məxfiliyi üçün `phone` sahəsi tamamilə `optional / nullable`-dır.

**`POST /api/v1/clients` — Request Body:**
```json
{
  "display_name": "Xaçmaz Alma — Rəşad",
  "phone": null,
  "notes": "Boşaltmadan 3 gün sonra nağd ödəyir"
}
```

**Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "id": "cli_84a12",
    "display_name": "Xaçmaz Alma — Rəşad",
    "phone": null,
    "notes": "Boşaltmadan 3 gün sonra nağd ödəyir",
    "created_at": "2026-12-07T09:10:00Z"
  }
}
```

---

## 5. Reyslər (Trips), CMR və PDF Zayavka

### Endpoint Xülasəsi

| Metod | Endpoint | Təsvir |
| :--- | :--- | :--- |
| `GET` | `/api/v1/trips` | Reyslərin siyahısı (`?status=...&cmr_status=...&driver_type=...&search=...`) |
| `POST` | `/api/v1/trips` | Yeni reys yarat |
| `GET` | `/api/v1/trips/:id` | Reys detalları (sürücü + müştəri + `payments[]` + `locations[]` + `cmr_url`) |
| `PATCH` | `/api/v1/trips/:id/status` | Reysin statusunu yenilə (`LOADING`, `CUSTOMS`, `IN_TRANSIT`, `UNLOADING`, `DELIVERED`, `CANCELLED`) |
| `POST` | `/api/v1/trips/:id/cmr` | Möhürlü CMR şəkli yüklə (`cmr_status` avtomatik `'RECEIVED'` olur) |
| `GET` | `/api/v1/trips/:id/zayavka-data` | 10 saniyəlik PDF Zayavka renderi üçün tam məlumat paketi |

### 5.1. `POST /api/v1/trips` — Yeni Reys Yaratma

> **Biznes Qaydası:** Seçilən sürücünün `driver_type === 'OWN'` (Şəxsi sürücü) olduğu halda Backend göndərilən dəyərdən asılı olmayaraq `track_schedule = 'NONE'` təyin edir.

**Request Body:**
```json
{
  "client_id": "cli_84a12",
  "driver_id": "drv_99b04",
  "origin": "Bakı, Azərbaycan",
  "destination": "Moskva, Rusiya",
  "cargo_desc": "Təzə alma (Ref +4°C)",
  "weight_tons": 20.5,
  "client_price": 3200,
  "client_currency": "USD",
  "driver_price": 2850,
  "driver_currency": "USD",
  "track_schedule": "ONCE_DAILY",
  "payment_due_date": "2026-12-20"
}
```

**Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "id": "trp_101",
    "trip_code": "LD-2026-0101",
    "client_id": "cli_84a12",
    "driver_id": "drv_99b04",
    "origin": "Bakı, Azərbaycan",
    "destination": "Moskva, Rusiya",
    "cargo_desc": "Təzə alma (Ref +4°C)",
    "weight_tons": 20.5,
    "client_price": 3200,
    "client_currency": "USD",
    "driver_price": 2850,
    "driver_currency": "USD",
    "net_margin": 350,
    "status": "LOADING",
    "cmr_status": "PENDING",
    "cmr_url": null,
    "track_schedule": "ONCE_DAILY",
    "payment_due_date": "2026-12-20",
    "created_at": "2026-12-07T09:30:00Z"
  }
}
```
> Qeyd: `net_margin` yalnız `client_currency === driver_currency` olduqda birbaşa ədəd kimi (`client_price - driver_price`), fərqli valyutalar olduqda isə `null` qaytarılır (Kassa hər valyutanı öz blokunda ayrıca hesablayır).

### 5.2. `PATCH /api/v1/trips/:id/status`

**Request Body:**
```json
{
  "status": "IN_TRANSIT"
}
```

### 5.3. `POST /api/v1/trips/:id/cmr`

- **Content-Type:** `multipart/form-data`
- **Form Field:** `file` (sıxılmış CMR şəkli və ya PDF)
- **Davranış:** Fayl private storage-a yazılır, reysin `cmr_status` sahəsi avtomatik `'RECEIVED'` olur.

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "trip_id": "trp_101",
    "cmr_status": "RECEIVED",
    "cmr_url": "https://r2.logidesk.az/presigned/cmr_trp_101.jpg?X-Amz-Expires=3600"
  }
}
```

### 5.4. `GET /api/v1/trips/:id/zayavka-data`

> **Məxfilik Qaydası:** Zayavka sənədi sürücüyə və ya yük tərəfinə göndərilə biləcəyi üçün burada maklerin daxili marjası heç vaxt göstərilmir; Frontend Zayavka PDF-də hansı qiymətin (və ya razılaşdırılmış daşıma haqqının) çap olunacağını seçə bilir.

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "trip_code": "LD-2026-0101",
    "date": "2026-12-07",
    "origin": "Bakı, Azərbaycan",
    "destination": "Moskva, Rusiya",
    "cargo_desc": "Təzə alma (Ref +4°C)",
    "weight_tons": 20.5,
    "driver_price": 2850,
    "driver_currency": "USD",
    "broker": {
      "full_name": "Rəşad Məmmədov",
      "company_name": "Rəşad Trans MMC",
      "phone": "+994501234567",
      "stamp_image_url": "https://r2.logidesk.az/presigned/stamp_01.png?X-Amz-Expires=3600"
    },
    "driver": {
      "full_name": "Xəyal Hüseynov",
      "phone": "+994503334455",
      "truck_plate": "99-JX-450",
      "trailer_plate": "99-ZA-120",
      "truck_type": "Refrijerator (20t)",
      "passport_no": "AA1234567",
      "license_no": "AZ987654"
    }
  }
}
```

---

## 6. Avtomatik Lokasiya İzləmə və GPS "B Planı" (Public + Broker)

### Endpoint Xülasəsi

| Metod | Endpoint | Giriş | Təsvir |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/loc/:token` | İctimai (Sürücü) | WhatsApp linki açılanda yalnız marşrutu və sürücü adını qaytarır |
| `POST` | `/api/v1/loc/:token` | İctimai (Sürücü) | GPS koordinatını VƏ YA "B Planı" düymə statusunu qeydə alır |
| `POST` | `/api/v1/trips/:id/request-location` | Makler (JWT) | Planlı saatı gözləmədən kənar sürücüyə dərhal WhatsApp lokasiya sorğusu göndərir |
| `GET` | `/api/v1/trips/:id/locations` | Makler (JWT) | Reys üzrə bütün lokasiya və status yeniləmələrinin xronoloji tarixçəsi |

### 6.1. `GET /api/v1/loc/:token` (İctimai Sürücü Səhifəsi)

> **Məxfilik Qaydası:** Bu cavabda **HEÇ VAXT** müştəri adı, müştəri telefonu və ya qiymət qaytarılmır! Token 48 saat etibarlıdır.

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "trip_code": "LD-2026-0101",
    "route_label": "Bakı – Moskva",
    "driver_first_name": "Xəyal",
    "broker_name": "Rəşad Trans MMC"
  }
}
```

### 6.2. `POST /api/v1/loc/:token` (Sürücü Məkan / "B Planı" Göndərişi)

**Variant A — GPS Uğurlu Olduqda:**
```json
{
  "source": "GPS",
  "latitude": 47.2357,
  "longitude": 39.7015
}
```

**Variant B — GPS Alınmadıqda ("B Planı" Ehtiyat Düyməsi):**
```json
{
  "source": "FALLBACK_BUTTON",
  "fallback_status": "CUSTOMS",
  "is_problem": false,
  "note": "Samur sərhədində növbə var"
}
```
> `fallback_status` dəyərləri: `'CUSTOMS'` (*Gömrükdəyəm*), `'IN_TRANSIT'` (*Yoldayam*), `'UNLOADING'` (*Boşaltmadayam*), `'PROBLEM'` (*Problem / Gecikmə var* — bu halda `is_problem: true` göndərilir).

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "saved_label": "Rostov-na-Donu ətrafı",
    "timestamp": "2026-12-07T06:15:00Z",
    "message": "Təşəkkür edirik! Məlumat maklerə ötürüldü."
  }
}
```

### 6.3. `POST /api/v1/trips/:id/request-location`

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "whatsapp_sent": true,
    "delivery_mode": "API_AUTOMATED",
    "provider": "greenapi",
    "expires_at": "2026-12-09T10:00:00Z",
    "token": "6R6IoS4pTg5a",
    "tracking_url": "https://app.logidesk.az/loc/6R6IoS4pTg5a",
    "whatsapp_message": "Salam! [Bakı – Moskva] yükü üzrə ...",
    "whatsapp_direct_url": "https://wa.me/994503334455?text=..."
  }
}
```
> Qeyd: Serverdə `WHATSAPP_PROVIDER` (`greenapi` / `waha` / `cloud_api`) quraşdırılmayıbsa, `whatsapp_sent: false` və `delivery_mode: "MANUAL_WA_LINK"` qaytarılır; Frontend `whatsapp_direct_url` vasitəsilə sürücünün WhatsApp çatını hazır mətn və aktiv linklə birbaşa açır.

### 6.4. `GET /api/v1/trips/:id/locations`

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": [
    {
      "id": "loc_02",
      "source": "GPS",
      "latitude": 47.2357,
      "longitude": 39.7015,
      "location_label": "Rostov-na-Donu ətrafı",
      "fallback_status": null,
      "is_problem": false,
      "note": null,
      "created_at": "2026-12-07T06:15:00Z"
    }
  ]
}
```

---

## 7. İkivalyutalı Kassa və Maliyyə (`USD $` & `AZN ₼`)

### Endpoint Xülasəsi

| Metod | Endpoint | Təsvir |
| :--- | :--- | :--- |
| `POST` | `/api/v1/payments` | Yeni ödəniş və ya avans qeyd et |
| `GET` | `/api/v1/payments` | Ödənişlər jurnalı (`?currency=USD\|AZN&direction=...&trip_id=...&from=...&to=...`) |
| `DELETE` | `/api/v1/payments/:id` | Səhv daxil edilmiş ödəniş qeydini sil |
| `GET` | `/api/v1/finance/summary` | Kassa və Panel (Dashboard) üçün ikivalyutalı maliyyə və əməliyyat xülasəsi (`?month=YYYY-MM`) |

### 7.1. `POST /api/v1/payments`

**Request Body:**
```json
{
  "trip_id": "trp_101",
  "direction": "OUTGOING_DRIVER",
  "amount": 500,
  "currency": "USD",
  "method": "CASH",
  "is_advance": true,
  "paid_at": "2026-12-07",
  "note": "Yol üçün dizel avansı"
}
```

**Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "id": "pay_501",
    "trip_id": "trp_101",
    "direction": "OUTGOING_DRIVER",
    "amount": 500,
    "currency": "USD",
    "method": "CASH",
    "is_advance": true,
    "paid_at": "2026-12-07",
    "note": "Yol üçün dizel avansı",
    "created_at": "2026-12-07T09:45:00Z"
  }
}
```

### 7.2. `GET /api/v1/finance/summary?month=2026-12`

**Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "period": "2026-12",
    "balances": {
      "USD": {
        "total_receivable": 18400,
        "total_payable": 15900,
        "net_profit": 2500,
        "overdue_receivable": 3200
      },
      "AZN": {
        "total_receivable": 8500,
        "total_payable": 7100,
        "net_profit": 1400,
        "overdue_receivable": 0
      }
    },
    "pending_cmr_count": 4,
    "active_trips_count": 7
  }
}
```
