# LogiDesk — B2B Logistika İdarəetmə Platforması (v1.1 MVP)

**LogiDesk** — B2B-система для международных автоперевозчиков и брокеров (Азербайджан – Россия – Турция – СНГ): учёт водителей (`OWN` / `EXTERNAL`) и клиентов, галерея документов, генерация PDF Zayavka, контроль CMR, двухвалютная касса (`USD` / `AZN`) и автоматический GPS-трекинг.

## Структура монорепозитория

```text
logidesk/
├── backend/                 # REST API: Node.js 20, TypeScript, Fastify v5, Prisma ORM, Zod
│   ├── prisma/              # Schema v1.1 (11 ENUM, 10 таблиц), миграции, seed.ts
│   ├── src/                 # config, utils, middlewares, validators, services, controllers, routes
│   ├── tests/               # Интеграционные тесты Sprint 1 (node:test + fastify.inject)
│   └── Dockerfile           # Multi-stage сборка (dev + production на node:20-alpine)
├── frontend/                # SPA: React 18, Vite 6, Tailwind CSS, TanStack Query, Axios
│   ├── src/                 # UI/UX модули (Məhəmməd Qiyasov)
│   ├── nginx.conf           # SPA fallback + reverse proxy /api/v1/* -> BACKEND_INTERNAL_URL
│   └── Dockerfile           # Multi-stage сборка (Vite -> nginx:1.27-alpine)
├── docs/
│   ├── TECHNICAL_SPEC.md    # Полная техническая документация (v1.1)
│   └── API_CONTRACT.md      # Единый контракт REST API (v1.1)
├── docker-compose.yml       # Локальная разработка (postgres:16-alpine + backend hot-reload)
└── .env.example             # Шаблон переменных окружения (локально и для Northflank)
```

---

## Локальный запуск (Docker Compose)

1. **Создайте файл окружения:**
   ```bash
   cp .env.example .env
   ```
   *(В PowerShell: `Copy-Item .env.example .env`)*

2. **Запустите весь стек (PostgreSQL 16 + Backend + Frontend Nginx) одной командой:**
   ```bash
   docker compose up -d --build
   ```
   - **Frontend (SPA + Nginx Reverse Proxy):** `http://localhost:8080`
   - **Backend API:** `http://localhost:5000`
   - **Healthcheck:** `http://localhost:5000/health` и `http://localhost:8080/nginx-health`
   - **PostgreSQL:** `localhost:5432` (БД `logidesk`)

   При запуске автоматически применяются Prisma-миграции и (при `RUN_SEED_ON_BOOT=true`) создаются начальные аккаунты администраторов:
   - `Məhəmməd Qiyasov`: `+994501112233` / `Admin2026!`
   - `Cəlil`: `+994501112244` / `Admin2026!`

   При желании можно также запустить Frontend в режиме горячей перезагрузки Vite (порт `5173`):
   Создайте `frontend/.env` с `VITE_API_BASE_URL=http://localhost:5000/api/v1` и `VITE_USE_MOCK_API=false`, затем:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

### Локальный запуск Backend без Docker

Требуются Node.js `>= 20` и запущенный PostgreSQL 16:

```bash
cd backend
cp .env.example .env
# Укажите актуальный DATABASE_URL и JWT_ACCESS_SECRET в .env
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Проверка сборки и автотестов Sprint 1:
```bash
cd backend
npm run build
npm test
```

---

## Деплой на Northflank (Europe/Frankfurt, единый проект)

Для минимальной задержки (`< 1 мс` внутри приватной сети) и корректной работы `HttpOnly; Secure` cookies + Browser Geolocation API разместите все 3 компонента в **одном проекте Northflank** и **одном регионе (`Europe/Frankfurt`)**.

> **Важно по файловому хранилищу:** Контейнеры на Northflank имеют эфемерную файловую систему. При заполненных переменных `S3_*` загрузки (документы водителей, CMR, печати) сохраняются во внешнем S3-хранилище (**Cloudflare R2** / **Supabase Storage**); если `S3_*` не заданы, backend автоматически сохраняет файлы в PostgreSQL (`stored_files`) и раздаёт их через HMAC-подписанные same-origin ссылки `/api/v1/files`.

### 1. Addon: Managed PostgreSQL
- Создайте **PostgreSQL 16** Addon в том же регионе (`Europe/Frankfurt`).
- Передайте сгенерированный `DATABASE_URL` в переменные окружения сервиса `backend`.

### 2. Combined Service: `backend`
- **Repository & Branch:** `https://github.com/vi4i-b/logidesk.git` (`main`)
- **Build Context:** `/backend`
- **Dockerfile:** `/backend/Dockerfile` *(финальная стадия `production`)*
- **Port:** `5000` (`HTTP`, достаточно приватного сервиса без публичного домена, т.к. запросы проксируются через Nginx фронтенда)
- **Healthcheck / Liveness & Readiness Probes:**
  - **Liveness Probe:** `HTTP`, Port `5000`, Path `/health/live` *(мгновенная проверка без запроса в БД)*
  - **Readiness Probe:** `HTTP`, Port `5000`, Path `/health` *(проверяет Fastify и подключение к PostgreSQL)*
- **Startup behavior:** при старте напрямую выполняются `./node_modules/.bin/prisma migrate deploy` (без задержек `npx`), опционально `node dist/seed.js` (если `RUN_SEED_ON_BOOT=true` и админы ещё не созданы) и запуск `node dist/server.js` с pre-warm подключением к PostgreSQL и graceful shutdown по `SIGTERM`/`SIGINT`.
- **Environment Variables (Secret Group / Service Env):**
  - `NODE_ENV=production`
  - `HOST=0.0.0.0`
  - `PORT=5000`
  - `DATABASE_URL=<из Managed PostgreSQL Addon>`
  - `JWT_ACCESS_SECRET=<случайный 64-символьный hex ключ>`
  - `JWT_REFRESH_SECRET=<второй случайный 64-символьный hex ключ (HMAC для refresh-токенов)>`
  - `JWT_ACCESS_EXPIRES_IN_SEC=1800`
  - `REFRESH_TOKEN_TTL_DAYS=30`
  - `COOKIE_SECURE=auto` *(Fastify работает с `trustProxy: true` и читает `X-Forwarded-Proto` от Nginx/Ingress)*
  - `CORS_ORIGIN=https://<ваш-публичный-домен-фронтенда>`
  - `PUBLIC_APP_URL=https://<ваш-публичный-домен-фронтенда>`
  - `ENABLE_TRACKING_CRON=true` *(авто-рассылка ссылок внешним sürücülər в `10:00`/`18:00` по Баку)*
  - `WHATSAPP_PROVIDER=log` *(или `greenapi` / `waha` / `cloud_api` с соответствующими токенами: `GREEN_API_URL`, `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN` или `WAHA_API_URL` / `WHATSAPP_CLOUD_*`; при `log` UI автоматически открывает прямой чат `wa.me` с готовым текстом и ссылкой)*
  - `RUN_SEED_ON_BOOT=true` *(только для первого запуска, чтобы создать админов `Cəlil` и `Məhəmməd Qiyasov`; после первого деплоя установите `false`)*
  - `SEED_ADMIN_MAHAMMAD_PHONE`, `SEED_ADMIN_MAHAMMAD_PASSWORD`, `SEED_ADMIN_JALIL_PHONE`, `SEED_ADMIN_JALIL_PASSWORD` *(задайте надёжные production-пароли перед первым seed)*
  - `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` *(опционально: Cloudflare R2 / Supabase Storage)*

### 3. Combined Service: `frontend`
- **Build Context:** `/frontend`
- **Dockerfile:** `/frontend/Dockerfile`
- **Build Arguments (обязательно указать на этапе сборки образа!):**
  - `VITE_API_BASE_URL=/api/v1`
  - `VITE_USE_MOCK_API=false` *(критично: без этого фронтенд соберётся с mockAdapter)*
- **Port:** `80` (`HTTP`, включить **Public HTTPS Ingress** и привязать домен, например `app.logidesk.az`)
- **Healthcheck / Probes:**
  - Protocol: `HTTP`, Port: `80`, Path: `/nginx-health`
- **Runtime Environment Variables:**
  - `BACKEND_INTERNAL_URL=http://<private-dns-backend-сервиса>:5000` *(по умолчанию `http://backend:5000`, **без** завершающего `/`)*
  - `NGINX_RESOLVER=auto` *(опционально: по умолчанию автоматически берёт Kubernetes DNS из `/etc/resolv.conf`, напр. `10.96.0.10`, с fallback на `10.96.0.10 1.1.1.1 8.8.8.8`)*

---

## Реализованный API (MVP v1.1)

Все ответы строго соответствуют [docs/API_CONTRACT.md](./docs/API_CONTRACT.md):
- Успех: `{ "success": true, "data": ..., "meta"?: { "page", "limit", "total" } }`
- Ошибка: `{ "success": false, "error": { "code": "...", "message": "..." } }`

| Метод | Endpoint | Доступ | Описание |
| :--- | :--- | :--- | :--- |
| `GET` | `/health`, `/health/live` | Public | Kubernetes liveness/readiness пробы |
| `POST` | `/api/v1/auth/register` | Public | Регистрация брокера (`PENDING_APPROVAL`, без выдачи токенов) |
| `POST` | `/api/v1/auth/login` | Public | Вход только для `ACTIVE`; Access (30m) + Refresh (30d) в Cookie и JSON |
| `POST` | `/api/v1/auth/refresh` | Public | Token Rotation (отзыв старого, защита от повторного использования) |
| `POST` | `/api/v1/auth/logout` | Public | Отзыв Refresh-токена и очистка cookie |
| `POST` | `/api/v1/auth/forgot-password` | Public | Отправка 6-значного OTP на WhatsApp (rate-limit 3/15мин) |
| `POST` | `/api/v1/auth/reset-password` | Public | Сброс пароля по OTP и отзыв старых Refresh-токенов |
| `GET` | `/api/v1/auth/me` | JWT (`ACTIVE`) | Профиль текущего брокера (с подписанным `stamp_image_url`) |
| `POST` | `/api/v1/auth/stamp` | JWT (`ACTIVE`) | Загрузка печати/подписи (`multipart/form-data`, `file`) |
| `GET` | `/api/v1/admin/brokers` | JWT (`ADMIN`) | Список брокеров (`?status=`, `?search=`, пагинация) |
| `PATCH` | `/api/v1/admin/brokers/:id/status` | JWT (`ADMIN`) | Подтверждение (`ACTIVE`) или блокировка (`SUSPENDED`) |
| `GET/POST/PATCH/DELETE` | `/api/v1/drivers` | JWT (`ACTIVE`) | CRUD водителей (`?type=OWN\|EXTERNAL`, `?search=`, изоляция по `broker_id`) |
| `GET/POST/DELETE` | `/api/v1/drivers/:id/documents` | JWT (`ACTIVE`) | Галерея документов водителя (массовая загрузка, signed URL) |
| `GET/POST/PATCH/DELETE` | `/api/v1/clients` | JWT (`ACTIVE`) | CRUD клиентов (nullable `phone`, `?search=`, изоляция по `broker_id`) |
| `GET/POST` | `/api/v1/trips` | JWT (`ACTIVE`) | Список и создание рейсов (авто-правило `OWN -> NONE`, `net_margin`) |
| `GET` | `/api/v1/trips/:id` | JWT (`ACTIVE`) | Детали рейса (`driver`, `client`, `payments[]`, `locations[]`) |
| `PATCH` | `/api/v1/trips/:id/status` | JWT (`ACTIVE`) | Обновление статуса рейса |
| `POST` | `/api/v1/trips/:id/cmr` | JWT (`ACTIVE`) | Загрузка CMR (`cmr_status -> RECEIVED`) |
| `GET` | `/api/v1/trips/:id/zayavka-data` | JWT (`ACTIVE`) | Данные для PDF Zayavka (без `client` и `net_margin`) |
| `POST` | `/api/v1/trips/:id/request-location` | JWT (`ACTIVE`) | Отправка WhatsApp-запроса локации внешнему водителю |
| `GET` | `/api/v1/trips/:id/locations` | JWT (`ACTIVE`) | История геолокаций и статусов по рейсу |
| `GET/POST` | `/api/v1/loc/:token` | Public | Публичная страница водителя (GPS + Plan B fallback кнопки) |
| `GET/POST/DELETE` | `/api/v1/payments` | JWT (`ACTIVE`) | Журнал платежей и авансов (`?currency=`, `?direction=`, `?trip_id=`, `?from=`, `?to=`) |
| `GET` | `/api/v1/finance/summary` | JWT (`ACTIVE`) | Двухвалютная сводка кассы (`USD` / `AZN`, просрочки, активные рейсы) |
| `GET` | `/api/v1/files` | Signed URL | Выдача файлов из `stored_files` по HMAC-подписи (`key`, `exp`, `sig`) |

## Документация

- [Texniki Sənədləşmə (v1.1)](./docs/TECHNICAL_SPEC.md)
- [API Contract (v1.1)](./docs/API_CONTRACT.md)
