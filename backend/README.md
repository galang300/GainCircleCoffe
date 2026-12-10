# Gain Circle · Core Backend API

Backend Core Service untuk sistem reservasi meja dan manajemen operasional **Gain Circle Coffee** (Jl. Pacar No. 2, Surabaya).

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
   npm run seed:finance   # opsional: isi data contoh penjualan & pengeluaran 30 hari untuk Arus Kas / Asisten AI
   ```
4. Jalankan layanan GEN-AI (diperlukan untuk fitur Owner Arus Kas & Asisten AI):
   - **Cara 1 (Docker Desktop):**
     ```bash
     # Pastikan GEN-AI/assistant/.env sudah diisi LLM_API_KEY & LLM_BASE_URL
     docker compose -f ../GEN-AI/docker-compose.yml up --build
     ```
   - **Cara 2 (Python lokal):** jalankan `GEN-AI/model/api` pada port `8001` dan `GEN-AI/assistant` pada port `8002`.
5. Jalankan server backend:
   ```bash
   npm run dev          # http://localhost:5000/api/v1
   ```

### Akun Seed Awal (Development)

- **Customer:** `raka@email.com` / `password123`
- **Staff:** `staf@gaincircle.id` / `staf12345`
- **Owner:** `owner@gaincircle.id` / `owner12345`

## Menjalankan Tes

```bash
npm test
```

## Menyambungkan ke Frontend

Di `frontend/.env.local`, atur:
```env
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://localhost:5000/api/v1
```
