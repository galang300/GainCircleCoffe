# Gain Circle · Core Backend API

Backend Core Service untuk sistem reservasi meja dan manajemen operasional **Gain Circle Coffee** (Jl. Bratang Wetan No. 12, Surabaya).

## Tech Stack

- **Runtime & Framework:** Node.js + Express.js (prefix `/api/v1`)
- **Database:** PostgreSQL (`pg` / `node-postgres` + SQL migration manual)
- **Auth & Security:**
  - Customer Registration: Email Verification via OTP 6 digit
  - Staff & Owner Login: Two-Factor Authentication (2FA) via OTP 6 digit
  - JWT (`jsonwebtoken`), password hashing (`bcrypt`), CORS & Helmet
- **Validation:** `Joi`
- **Email:** `nodemailer` (SMTP; otomatis fallback ke log console saat `SMTP_HOST` kosong di mode dev)

## Struktur Folder

```text
backend/
  migrations/
    001_init.sql       # Skema PostgreSQL (users, otp_codes, tables, reservations, finance)
    002_cashflow_ai.sql # Riwayat penilaian kas dan percakapan asisten
    003_otp_hardening.sql # Kolom verified_at untuk OTP (kirim ulang hanya pada tantangan aktif)
  src/
    config/            # Env dan konstanta domain (slot, denah meja, kategori)
    db/                # Pool PostgreSQL, runner migrasi, dan seeder
    middleware/        # Auth JWT + role guard, validasi Joi, error handler
    modules/
      auth/            # Register + OTP verifikasi email, login customer, 2FA staff/owner
      reservations/    # Denah meja, availability, booking idempotent, cek tiket, tiket saya
      staff/           # Daftar reservasi + KPI, check-in/no-show/cancel, status meja & log
      finance/         # Pengeluaran, omzet harian, impor CSV/XLSX preview & commit
    utils/             # Formatter, helper waktu WIB, email OTP, AppError
  tests/               # Tes otomatis Vitest + Supertest
```

## Cara Menjalankan

1. Pastikan PostgreSQL berjalan dan buat database baru, misalnya `gain_circle_coffee`.
2. Instal dependensi & konfigurasi environment:
   ```bash
   cd backend
   npm install
   cp .env.example .env
   ```
   Sesuaikan `DATABASE_URL` (atau `PG*`) dan `JWT_SECRET` di `.env`.
3. Jalankan migrasi & seeder data awal (10 meja `T01`–`T10` + akun awal):
   ```bash
   npm run migrate
   npm run seed
   ```
4. Jalankan server:
   ```bash
   npm run dev          # http://localhost:5000/api/v1
   ```

### Arus Kas & Asisten AI (layanan GEN-AI)

Endpoint owner `/cashflow/*`, `/notifications`, dan `/assistant/*` memanggil dua layanan Python
secara server-ke-server (browser tidak pernah mengaksesnya langsung):

| Layanan | Folder | Variabel `.env` | Default |
|---|---|---|---|
| Klasifikasi status kas | `GEN-AI/model/api` | `ML_API_URL` | `http://localhost:8000` |
| Asisten AI (LLM + RAG) | `GEN-AI/assistant` | `ASSISTANT_API_URL` | `http://localhost:8001` |

```bash
# terminal terpisah, dari root repo
cd GEN-AI/model/api && uvicorn app.main:app --port 8000
cd GEN-AI/assistant && uvicorn app.main:app --port 8001   # isi LLM_API_KEY di GEN-AI/assistant/.env
```

- Status kas dihitung model dari total omzet dan pengeluaran periode berjalan (bulan/minggu), diskalakan ke 7 hari sesuai data latih model.
- Model mati atau timeout: `/cashflow/summary` tetap mengembalikan angka dari PostgreSQL dengan `model_error: true`.
- Asisten mati atau LLM tidak tersedia: `/assistant/messages` mengembalikan `503 AI_UNAVAILABLE` dengan `error.meta.fallback`.
- Bila `INTERNAL_API_KEY` diaktifkan di layanan GEN-AI, isi nilai yang sama di `backend/.env`.
- Kontrak lengkap: [`docs/KONTRAK_FASTAPI.md`](../docs/KONTRAK_FASTAPI.md). Deploy online: [`GEN-AI/DEPLOY.md`](../GEN-AI/DEPLOY.md).

### Bot Telegram owner (opsional)

Isi `TELEGRAM_BOT_TOKEN` (dari @BotFather) dan `TELEGRAM_ALLOWED_CHAT_IDS` di `.env`, lalu restart backend.
Owner dapat mengirim `/status` (ringkasan status kas) atau bertanya langsung ke Asisten AI dari Telegram.
Kirim `/id` ke bot untuk mengetahui chat ID. Kode: `src/integrations/telegram.js`.

### Akun Seed Awal (Development)

- **Customer:** `raka@email.com` / `password123`
- **Staff:** `staf@gaincircle.id` / `staf12345`
- **Owner:** `owner@gaincircle.id` / `owner12345`

> Kata sandi ini **tertulis di repo publik**. Di `NODE_ENV=production`, seed **tidak** membuat akun demo kecuali `SEED_DEMO_USERS=true`.
> Untuk akun yang sudah terlanjur ada di database online (mis. Neon), ganti kata sandinya:
> `DATABASE_URL=... npm run user:set-password -- owner@gaincircle.id` (kata sandi ditanyakan di terminal, min. 12 karakter).

### Variabel lingkungan penting di production

| Variabel | Aturan |
|---|---|
| `JWT_SECRET` | Wajib acak ≥ 32 karakter dan bukan nilai contoh; server menolak start bila tidak. Buat: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `CORS_ORIGIN` | Alamat frontend (boleh dipisah koma). `*` ditolak di production |
| `DATABASE_URL` | Wajib. Neon: tambahkan `?sslmode=require` |
| `OTP_DISABLED` | `true` hanya untuk demo (kata sandi saja cukup untuk masuk). Server mencetak peringatan keras saat ini aktif |
| `MAX_ACTIVE_RESERVATIONS` / `MAX_RESERVATIONS_PER_SLOT` | Batas per akun (default 5 / 2) |
| `RATE_LIMIT_ENABLED` | Default aktif (kecuali `NODE_ENV=test`) |

Health check: `/api/v1/health` (proses hidup) dan `/api/v1/health/ready` (termasuk cek database).

## Menjalankan Tes

```bash
npm test                    # tes cepat dengan database tiruan (28 tes)
# tes integrasi dengan PostgreSQL ASLI (database di-reset: pakai database khusus uji!)
createdb gc_test
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/gc_test npm run test:integration   # 27 tes
```

Tes integrasi membuktikan hal yang tidak bisa dibuktikan mock: anti double-booking di bawah 20 permintaan paralel,
OTP tidak bisa ditembus dengan permintaan serentak, batas reservasi per akun, SSE tanpa kode tiket, parsing CSV, dan konfigurasi production yang menolak secret lemah.
CI (`.github/workflows/backend.yml`) menjalankan keduanya + `npm audit`.

## Menyambungkan ke Frontend

Di `frontend/.env.local`, atur:
```env
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://localhost:5000/api/v1
```
