# Catatan untuk Tim Full-stack: Integrasi GEN-AI

Catatan ini menjelaskan apa yang perlu disiapkan tim Full-stack sebelum **testing** dan **deploy** setelah PR #8 (`feat/integrasi-genai-backend`) digabung.

## 1. Ringkasan perubahan

- Backend Express sekarang memanggil **dua layanan GEN-AI** (FastAPI) secara server-to-server:
  - **Model klasifikasi status kas** → `ML_API_URL`
  - **Asisten AI Arus Kas** → `ASSISTANT_API_URL`
- Kedua layanan sudah **online** di Hugging Face Spaces:
  - https://samudragalang300306-gaincircle-model-api.hf.space/docs
  - https://samudragalang300306-gaincircle-assistant.hf.space/docs
- Endpoint baru di backend (semuanya **khusus owner**):

| Method | Path | Fungsi |
|---|---|---|
| GET | `/api/v1/cashflow/summary` | Status kas (Sehat/Waspada/Kritis), rasio, keyakinan, faktor utama |
| GET | `/api/v1/cashflow/series` | Data grafik omzet vs pengeluaran |
| GET | `/api/v1/cashflow/categories` | Pengeluaran per kategori |
| GET | `/api/v1/cashflow/shap` | Kontribusi faktor (SHAP) |
| GET | `/api/v1/cashflow/history` | Riwayat penilaian status kas |
| GET | `/api/v1/notifications` | Peringatan dini status kas |
| GET | `/api/v1/assistant/history` | Riwayat chat asisten |
| POST | `/api/v1/assistant/messages` | Kirim pertanyaan ke Asisten AI |

- Bot Telegram owner (opsional): `/status` dan tanya asisten dari Telegram.
- Tabel baru: `cashflow_assessments` dan `assistant_messages` (migrasi `002_cashflow_ai.sql`).
- **Frontend tidak memanggil layanan GEN-AI secara langsung.** Halaman Arus Kas dan Asisten tetap memanggil backend.

Kontrak lengkap backend ↔ GEN-AI: [`docs/KONTRAK_FASTAPI.md`](KONTRAK_FASTAPI.md).

## 2. Yang perlu direview di PR #8

Checklist meminta kontrak API **disepakati bersama** tim Full-stack. Mohon cek `docs/KONTRAK_FASTAPI.md`:

- [ ] Nama field dan format respons `/cashflow/summary` dan `/assistant/messages` sesuai kebutuhan frontend
- [ ] Kode error (`VALIDATION` 422, `AI_UNAVAILABLE` 503 dengan `error.meta.fallback`) sudah ditangani di UI
- [ ] Batas pertanyaan asisten (maksimal 300 karakter) sesuai dengan input di halaman Asisten

Beri **Approve** atau tulis komentar di PR kalau ada yang perlu diubah.

## 3. Persiapan sebelum testing lokal

### a. Ambil kode dan pasang dependensi
```bash
git checkout main && git pull       # setelah PR #8 digabung
cd backend && npm install
cd ../frontend && npm install
```
Tidak ada paket npm baru. Backend memakai `fetch` bawaan Node.js 18+.

### b. Jalankan migrasi database
```bash
cd backend
npm run migrate     # membuat tabel cashflow_assessments dan assistant_messages
npm run seed        # bila database masih kosong
```

### c. Isi `backend/.env`
Salin baris baru dari `backend/.env.example`:

```env
ML_API_URL=https://samudragalang300306-gaincircle-model-api.hf.space
ASSISTANT_API_URL=https://samudragalang300306-gaincircle-assistant.hf.space
INTERNAL_API_KEY=<minta ke tim GEN-AI lewat chat pribadi>
AI_TIMEOUT_MS=15000

# Opsional: hanya bila ingin mencoba bot Telegram (lihat bagian 6)
TELEGRAM_BOT_TOKEN=
TELEGRAM_ALLOWED_CHAT_IDS=
```

- **`INTERNAL_API_KEY` adalah rahasia.** Jangan di-commit, jangan ditaruh di variabel `VITE_*` frontend, dan jangan dikirim di grup publik. Tanpa kunci ini, backend akan menerima 401 dari layanan GEN-AI.
- Bila ingin menjalankan GEN-AI di laptop sendiri, pakai `http://localhost:8000` dan `http://localhost:8001`. Caranya ada di [`GEN-AI/README.md`](../GEN-AI/README.md#menjalankan-lokal).

### d. Cocokkan port frontend dan backend
`frontend/.env.example` masih memakai `VITE_API_BASE_URL=http://localhost:3000/api/v1`, padahal backend berjalan di `PORT=5000`. Di `frontend/.env`, isi:
```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_USE_MOCKS=false
```
Dengan `VITE_USE_MOCKS=true`, halaman Arus Kas memakai data tiruan dan **tidak** memanggil backend maupun AI.

### e. Siapkan data transaksi
Status kas hanya dihitung bila bulan berjalan punya **pemasukan dan pengeluaran**. Tanpa keduanya, status tampil `belum` (belum ada data), dan itu memang perilaku yang benar.

Masukkan data lewat halaman owner atau API:
- Penjualan harian: `POST /api/v1/sales/daily` (atau impor CSV: `/sales/import/preview` → `/sales/import/commit`)
- Pengeluaran: `POST /api/v1/expenses` dengan kategori bahan baku, gaji, sewa, marketing, peralatan, atau lainnya

## 4. Skenario testing

Login sebagai **owner** (`owner@gaincircle.id` di data seed), lalu cek:

| # | Skenario | Hasil yang diharapkan |
|---|---|---|
| 1 | Buka halaman Arus Kas dengan data bulan berjalan | Status, rasio, keyakinan model, faktor utama, dan F1 model tampil |
| 2 | Bulan tanpa pemasukan atau pengeluaran | Status `belum`, model tidak dipanggil |
| 3 | Login sebagai staff atau customer lalu akses `/cashflow/summary` | Ditolak 403 |
| 4 | Tanya Asisten: "Kenapa status kas bulan ini waspada?" | Jawaban berisi angka dari data kas |
| 5 | Tanya Asisten: "Siapa presiden Indonesia?" | Ditolak dengan sopan |
| 6 | Kirim pertanyaan kosong atau lebih dari 300 karakter | 422 `VALIDATION` |
| 7 | Isi `ML_API_URL` dengan alamat salah, restart backend | Dashboard tetap tampil dengan angka mentah dan `model_error: true`, tidak crash |
| 8 | Isi `ASSISTANT_API_URL` dengan alamat salah, restart backend | Chat mendapat 503 `AI_UNAVAILABLE` beserta ringkasan cadangan di `error.meta.fallback`; halaman Asisten menampilkannya sebagai "Ringkasan tanpa AI" |

Tes otomatis: `cd backend && npm test` (22 tes, layanan AI di-mock, tidak butuh internet).

**Catatan Hugging Face:** Space gratis "tidur" setelah lama tidak dipakai. Permintaan pertama setelahnya bisa butuh 20–60 detik dan mungkin memicu skenario 7/8 sekali. Buka `/health` kedua Space sebelum demo atau testing agar sudah "bangun".

## 5. Deploy (free tier) dan Docker

Checklist meminta aplikasi **di-deploy ke layanan gratis** dan bisa diakses publik, termasuk dari ponsel. Repo sekarang sudah punya `backend/Dockerfile`, `docker-compose.yml` (PostgreSQL + backend), dan blueprint Render `render.yaml`. Yang tersisa adalah membuat akun hosting dan menjalankan langkah di bawah.

### Arsitektur yang disarankan (semua gratis)

```
Browser / ponsel
      │ HTTPS
      ▼
Frontend (Vite build statis) ── Vercel / Netlify / Cloudflare Pages
      │ Axios → VITE_API_BASE_URL
      ▼
Backend Express (Docker) ────── Render (Free Web Service) / Koyeb
      │ DATABASE_URL                   │ ML_API_URL, ASSISTANT_API_URL
      ▼                                ▼
PostgreSQL ── Neon (free)       Layanan GEN-AI ── Hugging Face Spaces (sudah online)
```

| Bagian | Layanan gratis | Perlu Docker? |
|---|---|---|
| Frontend | Vercel (`frontend/vercel.json` sudah ada), Netlify, atau Cloudflare Pages | Tidak. Hasil `npm run build` berupa file statis di `dist/` |
| Backend | Render Free Web Service (Runtime: Docker) atau Koyeb | **Ya**, `backend/Dockerfile` sudah ada |
| Database | Neon (PostgreSQL serverless) | Tidak |
| GEN-AI | Hugging Face Spaces | Sudah online, tidak perlu dikerjakan tim Full-stack |

### a. `backend/Dockerfile` (sudah ada)

Versi di repo memakai `node:22-slim`, menjalankan migrasi otomatis sebelum server menyala, dan punya `HEALTHCHECK`. Contoh awal yang dulu diusulkan:

```dockerfile
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY migrations ./migrations
USER node
EXPOSE 5000
CMD ["node", "src/server.js"]
```

Dan `backend/.dockerignore`:

```
node_modules
.env
tests
coverage
```

- `bcrypt` adalah modul native. Kalau `npm ci` gagal di `alpine`, ganti base image ke `node:20-slim`.
- Port dibaca dari `PORT`. Render mengisi `PORT` otomatis, jadi jangan dikunci di kode.
- **Jangan** salin `.env` ke image. Semua rahasia diisi di dashboard hosting.
- Uji di laptop: `docker build -t gaincircle-backend backend` lalu `docker run --env-file backend/.env -p 5000:5000 gaincircle-backend`.

### b. `docker-compose.yml` untuk development lokal (sudah ada di root repo)

Supaya anggota tim cukup menjalankan satu perintah (`docker compose up`):

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: gain_circle_coffee
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]
  backend:
    build: ./backend
    env_file: ./backend/.env
    environment:
      PGHOST: db
    ports: ["5000:5000"]
    depends_on: [db]
volumes:
  pgdata:
```

Layanan GEN-AI bisa ditambahkan dari image `GEN-AI/model/api` dan `GEN-AI/assistant` (lihat [`GEN-AI/DEPLOY.md`](../GEN-AI/DEPLOY.md#opsi-b-render--railway--vps-docker)), atau cukup arahkan ke alamat Hugging Face.

### c. Langkah deploy

1. **Database (Neon):** buat project, lalu salin connection string. Tambahkan `?sslmode=require` di akhirnya. Dari laptop, jalankan sekali:
   ```bash
   cd backend
   DATABASE_URL="postgresql://...neon.tech/...?sslmode=require" npm run migrate
   DATABASE_URL="postgresql://...neon.tech/...?sslmode=require" npm run seed
   ```
2. **Backend (Render):** cara cepat: New → **Blueprint** → repo ini (membaca `render.yaml`, `JWT_SECRET` dibuat otomatis), lalu isi nilai rahasia yang diminta. Cara manual: New → Web Service → repo ini → Root Directory `backend` → Runtime **Docker** → Instance **Free** → Health Check Path `/api/v1/health`. Isi environment:
   - `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (string acak panjang, **wajib**)
   - `CORS_ORIGIN=https://<alamat-frontend>` (boleh beberapa, pisahkan dengan koma)
   - `SMTP_*` (**wajib** di produksi, lihat bagian 8)
   - `ML_API_URL`, `ASSISTANT_API_URL`, `INTERNAL_API_KEY`, `AI_TIMEOUT_MS=15000`
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_IDS` (opsional)
3. **Frontend (Vercel):** Import project → Root Directory `frontend` → Framework Vite. Isi environment **sebelum build**, karena nilai `VITE_*` ditanam saat build:
   - `VITE_API_BASE_URL=https://<alamat-backend>/api/v1`
   - `VITE_USE_MOCKS=false`
4. Kembali ke Render: pastikan `CORS_ORIGIN` sudah berisi alamat Vercel, lalu redeploy.
5. Uji dari **ponsel**: login owner, buka Arus Kas dan Asisten. Ambil screenshot sebagai bukti untuk checklist.

### d. Hal yang perlu diwaspadai di free tier

- **Render Free "tidur"** setelah ±15 menit tanpa trafik. Permintaan pertama butuh ±50 detik, dan **bot Telegram ikut berhenti** selama backend tidur. Untuk demo, buka aplikasi beberapa menit sebelumnya.
- Space Hugging Face juga bisa tidur, sehingga permintaan AI pertama lebih lambat.
- File impor penjualan diproses di memori (`multer.memoryStorage`) dan disimpan ke database. Jadi disk Render yang tidak persisten tidak menjadi masalah.
- Zona waktu sudah aman: backend memakai `Asia/Jakarta` secara eksplisit, walau server berjalan di UTC.

## 6. Bot Telegram (opsional)

- Bot berjalan **di dalam proses backend** memakai long polling, jadi tidak butuh URL publik atau webhook.
- Kosongkan `TELEGRAM_BOT_TOKEN` saat testing lokal. Bot hanya diaktifkan di **satu** backend (misalnya produksi).
- **Satu token hanya boleh dipakai satu backend yang menyala.** Bila laptop dan server memakai token yang sama, Telegram menolak salah satunya (error 409 Conflict) dan bot tidak membalas.
- `TELEGRAM_ALLOWED_CHAT_IDS` berisi chat ID owner, dipisah koma. Kirim `/id` ke bot untuk mengetahuinya. Chat lain tidak pernah menerima data kas.
- Token bot dan chat ID didapat dari tim GEN-AI lewat chat pribadi. Panduan lengkap: [`GEN-AI/DEPLOY.md`](../GEN-AI/DEPLOY.md#bot-telegram).

## 7. Batasan yang perlu diketahui

- Model dilatih dengan **data sintetis**. Ambang Sehat ≤ 70% < Waspada ≤ 90% < Kritis sudah disetujui owner (11 Desember 2026). Status adalah alat bantu, bukan keputusan final.
- Model menilai **periode berjalan**, bukan meramal minggu depan.
- Kuota LLM berbayar: hindari tes beban atau spam ke `/assistant/messages`.

## 8. Daftar kekurangan Full-stack berdasarkan checklist

Status di bawah berasal dari pemeriksaan kode di cabang `feat/integrasi-genai-backend` (sudah termasuk PR #8). **Kode tidak diubah**, ini hanya petunjuk untuk dikerjakan tim Full-stack.

### Status checklist

| Checklist | Status di kode | Yang perlu dilakukan |
|---|---|---|
| Front-end dan back-end terpisah, terhubung lewat networking call | ✅ `frontend/` dan `backend/` terpisah, frontend memanggil REST API | Centang dan tulis buktinya di README |
| Front-end memakai module bundler | ✅ Vite | - |
| Back-end Express dengan URL `/api/v1/...` | ✅ | - |
| CSS framework dan UI component modern | ✅ Tailwind CSS + komponen sendiri di `frontend/src/components` | Centang dan sebutkan di README |
| Networking calls memakai Axios | ✅ `frontend/src/lib/apiClient.js` (`axios.create`) | Centang |
| Data tersimpan persisten | ✅ PostgreSQL | Di produksi wajib memakai database terkelola (Neon), lihat bagian 5 |
| Layanan Gen AI diakses lewat backend | ✅ Setelah PR #8 (`backend/src/utils/aiClient.js`) | Merge PR #8 |
| Hasil Data Science tampil di fitur yang relevan | ✅ Setelah PR #8: halaman Arus Kas (status, keyakinan, SHAP, grafik) dan Asisten | Merge PR #8, jalankan migrasi 002 |
| Riwayat hasil Gen AI tersimpan di database | ✅ Setelah PR #8: tabel `assistant_messages` dan `cashflow_assessments` | Jalankan `npm run migrate` |
| Backend memvalidasi data dengan Joi | ⚠️ Sebagian besar sudah | Lihat kekurangan `backend/` no. 4 |
| Menangani kegagalan aplikasi, Gen AI, dan Data Science dengan pesan jelas | ✅ `AppError` di backend, `lib/errors.js` di frontend, banner `model_error` di Arus Kas, "Ringkasan tanpa AI" di Asisten | Uji skenario 7–8 di bagian 4 |
| Mockup dibuat sebelum pengembangan | ⚠️ Ada desain Figma (disebut di `frontend/docs/CATATAN_DESAIN.md`), tapi **link atau gambar mockup tidak ada di repo** | Tambahkan link Figma dan/atau gambar mockup ke README sebagai bukti |
| Antarmuka responsif dengan keputusan desain yang jelas | ✅ Breakpoint Tailwind dipakai di banyak halaman; ada `frontend/docs/CATATAN_DESAIN.md` dan screenshot ponsel | Tambahkan screenshot ponsel dari versi online |
| Riwayat kode di Git dan GitHub | ✅ | - |
| Kontrak API disepakati dengan tim Gen AI dan Data Science | ⚠️ `docs/KONTRAK_API.md` dan `docs/KONTRAK_FASTAPI.md` sudah ada | Review dan setujui di PR #8 (bagian 2) |
| Di-deploy ke layanan gratis | ❌ **Belum.** Belum ada Dockerfile backend, konfigurasi Render, atau database online | Ikuti bagian 5 |
| Dapat diakses publik online, termasuk di ponsel | ❌ Tergantung deploy | Setelah deploy, uji dari ponsel dan cantumkan link di README |

### Kekurangan per folder

**Root repo**
1. `README.md` masih menulis status backend "Menunggu pengerjaan", padahal backend sudah berjalan. Perbarui tabel status dan tambahkan **link aplikasi online** setelah deploy.
2. Belum ada `docker-compose.yml` untuk menjalankan database dan backend sekaligus (bagian 5b).
3. `.github/workflows/` hanya berisi `frontend.yml`. **Tes backend (`npm test`, 22 tes) belum dijalankan di CI.** Tambahkan workflow `backend.yml` yang menjalankan `npm ci` dan `npm test` di folder `backend`.

**`backend/`**
1. Belum ada `Dockerfile` dan `.dockerignore` (bagian 5a).
2. `JWT_SECRET` punya nilai cadangan bawaan (`src/config/env.js`). Di produksi **wajib** diisi string acak panjang, kalau tidak token login bisa dipalsukan. Sebaiknya server menolak menyala bila `NODE_ENV=production` dan `JWT_SECRET` masih bawaan.
3. **Tanpa SMTP, kode OTP hanya dicetak ke log server** (`src/utils/email.js`). Di produksi, staff dan owner tidak akan menerima OTP dan tidak bisa login. Isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, dan `SMTP_FROM` (misalnya Gmail App Password atau Brevo gratis). Untuk demo, OTP bisa dimatikan sementara dengan `OTP_DISABLED=true` (lihat bagian 9).
4. Validasi Joi belum menyeluruh. Parameter `:code` di `GET /reservations/:code` dan `GET /staff/reservations/:code` belum divalidasi skema. Tambahkan skema params (format kode reservasi) agar checklist "schema validation" terpenuhi penuh.
5. Status meja hanya menjadi "terisi" bila check-in dilakukan **di slot yang sedang berjalan** (`src/modules/staff/staff.service.js`). Akibatnya, setelah check-in, kartu "Meja terisi" bisa tetap 0/10 dan membingungkan staf. Putuskan aturannya bersama (misalnya tetap tandai terisi bila check-in dilakukan menjelang slot), lalu tampilkan penjelasan di UI.
6. Connection string Neon perlu `?sslmode=require`. Kode sudah mendukung `DATABASE_URL`, jadi cukup diisi dengan benar.

**`frontend/`**
1. `frontend/.env.example` masih `VITE_API_BASE_URL=http://localhost:3000/api/v1`, padahal backend memakai port **5000**. Samakan supaya anggota tim baru tidak langsung gagal terhubung.
2. Pastikan `VITE_USE_MOCKS=false` di Vercel. Kalau `true`, aplikasi online hanya menampilkan data contoh dan tidak memakai backend.
3. Setelah deploy, perbarui screenshot di `frontend/docs/screenshots/` dengan versi online, terutama tampilan ponsel, sebagai bukti checklist.

**`docs/`**
1. Tambahkan bukti mockup (link Figma atau gambar) dan link aplikasi online.
2. Catat hasil review kontrak API (siapa yang menyetujui, kapan), misalnya di `docs/KEPUTUSAN.md`.

### Pembaruan (11 Desember 2026)

Sudah dikerjakan di cabang `feat/integrasi-genai-backend`:

- Root: README diperbarui (status, tabel pemenuhan checklist, bagian **Aplikasi online**), `docker-compose.yml`, `render.yaml`, workflow CI `backend.yml` (tes + build Docker).
- Backend no. 1: `backend/Dockerfile` dan `.dockerignore` (diuji: `docker compose up`, migrasi, seed, login).
- Backend no. 2: server menolak menyala bila `NODE_ENV=production` dan `JWT_SECRET` masih bawaan/pendek atau `DATABASE_URL` kosong; peringatan bila SMTP kosong. `trust proxy` aktif di produksi agar rate limit cek tiket memakai IP pengguna.
- Backend no. 4: validasi Joi untuk `:code` (format `GC-YYMM-NNNN`), `:id` meja (`T01`…), dan `:id` pengeluaran, beserta tes.
- Frontend no. 1: `frontend/.env.example` memakai port 5000.

Deploy selesai (11 Desember 2026): frontend https://gain-circle-coffe.vercel.app, backend https://gaincircle-backend-production.up.railway.app (Railway, karena Render Free meminta kartu kredit), database Neon. Mode demo `OTP_DISABLED=true` aktif.

Link Figma dan screenshot versi online sudah ditambahkan ke README (bagian **Pemenuhan checklist** dan **Uji aplikasi online**).

Masih terbuka: backend no. 5 (aturan status meja).

### Urutan pengerjaan yang disarankan

1. Review dan merge PR #8, lalu `npm run migrate`.
2. Perbaiki `frontend/.env.example` (port 5000).
3. Buat `backend/Dockerfile`, uji `docker build` dan `docker run` di laptop.
4. Buat database Neon, jalankan migrasi dan seed.
5. Deploy backend ke Render dengan environment lengkap (termasuk `JWT_SECRET` dan SMTP).
6. Deploy frontend ke Vercel, lalu perbarui `CORS_ORIGIN` di Render.
7. Uji dari ponsel, ambil screenshot, perbarui README (link online, mockup, status).
8. Tambahkan CI backend dan validasi params Joi bila waktu masih ada.

## 9. Mode demo tanpa OTP (sementara)

Supaya demo ke client tidak terhambat kode OTP email, backend sekarang punya saklar `OTP_DISABLED` di `backend/.env`.

```env
# true = matikan OTP sementara (demo): login/daftar langsung masuk
OTP_DISABLED=true
```

Bila `OTP_DISABLED=true`:
- Login staff/owner langsung masuk ke dashboard tanpa 2FA.
- Daftar customer langsung aktif (`is_verified = TRUE`) dan langsung masuk.
- Customer lama yang belum verifikasi email ditandai terverifikasi saat login.
- Saat backend menyala muncul peringatan `PERINGATAN: OTP_DISABLED=true` di log.

Bila `false` atau tidak diisi, alur OTP berjalan seperti biasa. Nilai di `backend/.env.example` adalah `false`.

Yang perlu diperhatikan:
- Setelah mengubah `.env`, **restart backend**. `node --watch` tidak memantau perubahan `.env`.
- Bila demo memakai aplikasi yang sudah di-deploy, isi `OTP_DISABLED=true` di environment Render, lalu kembalikan ke `false` setelah demo.
- Selama OTP mati, siapa pun yang tahu email dan kata sandi bisa langsung masuk. Akun demo tercantum di README, jadi **jangan biarkan mode ini menyala lama di server publik**.
- Frontend (`StafMasuk.jsx`, `Daftar.jsx`) langsung mengarahkan ke dashboard bila backend tidak meminta OTP. Bila OTP menyala, halaman verifikasi tetap dipakai seperti biasa.
- Tes backend selalu memakai alur OTP penuh (`backend/vitest.config.js` memaksa `OTP_DISABLED=false`), jadi `npm test` tidak terpengaruh `.env` lokal.

Pertanyaan tentang layanan GEN-AI dapat ditanyakan ke tim GEN-AI.
