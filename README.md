# Gain Circle Coffee

Sistem reservasi meja online dan dashboard kesehatan arus kas untuk **Gain Circle Coffee** (Jl. Bratang Wetan No. 12, Surabaya; buka 07.00 sampai 00.00 WIB).
Proyek Capstone A26-CS264.

[![Frontend CI](https://github.com/galang300/GainCircleCoffe/actions/workflows/frontend.yml/badge.svg)](https://github.com/galang300/GainCircleCoffe/actions/workflows/frontend.yml) [![Backend CI](https://github.com/galang300/GainCircleCoffe/actions/workflows/backend.yml/badge.svg)](https://github.com/galang300/GainCircleCoffe/actions/workflows/backend.yml)

Pelanggan memilih tanggal, jam, dan meja di denah lalu mendapat e-ticket. Staf mengelola reservasi dan status meja.
Owner memantau kesehatan arus kas (Sehat / Waspada / Kritis) dan bertanya ke asisten AI.

## Isi repo

| Folder | Isi | Status |
|---|---|---|
| [`frontend/`](frontend/) | Aplikasi web React + Vite + Tailwind: sisi pelanggan, staf, dan owner (31 layar) | Terhubung ke backend lewat Axios; mode data contoh tetap tersedia |
| [`backend/`](backend/) | REST API Express (`/api/v1`), PostgreSQL, JWT + OTP, validasi Joi | Berjalan; Dockerfile dan blueprint Render tersedia |
| [`GEN-AI/`](GEN-AI/) | Model klasifikasi status kas (FastAPI) dan Asisten AI Arus Kas (intent + RAG + LLM) | Online di Hugging Face, dipanggil backend. Lihat [`GEN-AI/README.md`](GEN-AI/README.md) |
| [`data-science/`](data-science/) | Data wrangling, kamus data, analisis pertanyaan bisnis, model forecasting rasio | Lihat [`data-science/README.md`](data-science/README.md) |
| [`docs/`](docs/) | Kontrak API antar-tim dan catatan keputusan | Aktif |

## Aplikasi online

| Bagian | Alamat |
|---|---|
| Aplikasi web (frontend, Vercel) | https://gain-circle-coffe.vercel.app |
| Backend API (Railway, Singapura) | https://gaincircle-backend-production.up.railway.app/api/v1/health |
| Model status kas | https://samudragalang300306-gaincircle-model-api.hf.space/docs |
| Asisten AI | https://samudragalang300306-gaincircle-assistant.hf.space/docs |

Database: Neon PostgreSQL (free, Singapura). Backend memakai Railway Hobby ($5/bulan) karena Render Free meminta kartu kredit; `backend/Dockerfile` yang sama juga siap untuk Render (`render.yaml`).
Langkah deploy: [`docs/CATATAN_FULLSTACK.md` §5](docs/CATATAN_FULLSTACK.md#5-deploy-free-tier-dan-docker).

### Uji aplikasi online (11 Desember 2026)

Diuji otomatis dengan Playwright terhadap https://gain-circle-coffe.vercel.app (ponsel 390 px dan desktop 1440 px):

| Alur | Hasil |
|---|---|
| Beranda dan halaman dashboard di ponsel | Tampil tanpa geser horizontal |
| Pelanggan login → pilih tanggal, jam, meja → konfirmasi → e-ticket → Tiket saya | Berhasil (reservasi uji dibatalkan setelahnya) |
| Staf login → daftar reservasi, detail tiket, status meja | Berhasil |
| Staf membuka halaman Arus Kas | Ditolak (akses khusus owner) |
| Owner membuka Arus Kas tanpa data bulan berjalan | Menampilkan "Belum cukup data", model tidak dipanggil |
| Owner bertanya ke Asisten AI | Dijawab lewat layanan GEN-AI (intent `tanya_status_kas`, 0,93) |

| Ponsel | | |
|---|---|---|
| ![Beranda](frontend/docs/screenshots/online/online-ponsel-beranda.jpg) | ![Pilih meja](frontend/docs/screenshots/online/online-ponsel-pilih-meja.jpg) | ![E-ticket](frontend/docs/screenshots/online/online-ponsel-eticket.jpg) |

| Desktop | |
|---|---|
| ![Detail reservasi staf](frontend/docs/screenshots/online/online-desktop-staf-detail.jpg) | ![Asisten AI owner](frontend/docs/screenshots/online/online-desktop-owner-asisten.jpg) |

## Mulai cepat dengan Docker (database + backend)

```bash
cp backend/.env.example backend/.env        # opsional: isi INTERNAL_API_KEY untuk fitur AI
docker compose up --build                   # PostgreSQL + backend di http://localhost:5000/api/v1
docker compose exec backend node src/db/seed.js   # sekali: 10 meja + akun awal
```

## Mulai cepat (frontend)

```bash
nvm use                      # Node 22, lihat .nvmrc
cd frontend
npm install
cp .env.example .env.local   # untuk demo tanpa backend: set VITE_USE_MOCKS=true
npm run dev                  # http://localhost:5173
```

Akun demo dan penjelasan lengkap ada di [`frontend/README.md`](frontend/README.md).

## Pemenuhan checklist

Semua butir sudah punya bukti di repo atau di aplikasi online.

### Data Science

| Checklist | Bukti |
|---|---|
| Masalah UMKM dan peran data | [`data-science/README.md` §1](data-science/README.md#1-masalah-umkm--peran-data-dalam-solusi) |
| Pertanyaan bisnis | [`data-science/README.md` §2](data-science/README.md#2-rumusan-pertanyaan-bisnis) |
| Seluruh tahapan data wrangling | [`data-science/proses_data.py`](data-science/proses_data.py), [`catatan_pengolahan.txt`](data-science/catatan_pengolahan.txt), README §3 |
| Analisis untuk menjawab pertanyaan bisnis + proses dan hasil | [`data-science/reports/analisis_pertanyaan_bisnis.md`](data-science/reports/analisis_pertanyaan_bisnis.md) (skrip `scripts/analisis_pertanyaan_bisnis.py`), README §4 |
| Temuan dan rekomendasi | README §4, bagian rekomendasi di laporan analisis |
| Data/hasil analisis siap dipakai tim lain + cara pakai | README §6, [`kontrak_api.json`](data-science/kontrak_api.json), [`docs/KONTRAK_FASTAPI.md`](docs/KONTRAK_FASTAPI.md) |
| Pemeriksaan ketepatan data dan hasil | Pemeriksaan otomatis di laporan analisis dan forecasting, [`LEMBAR_UJI_VERIFIKASI.md`](data-science/LEMBAR_UJI_VERIFIKASI.md) |
| Dasbor interaktif | Halaman owner **Arus Kas** (`frontend/src/pages/dashboard/ArusKas.jsx`), grafik SVG React |
| Indikator bisnis dan filter | Status kas, rasio, omzet vs pengeluaran, kategori, SHAP; filter periode (bulan/minggu) dan kategori |
| Pembaruan data lewat unggah file | **Impor Sales** CSV/XLSX (`ImporSales.jsx` → `POST /sales/import/preview` & `/commit`), input pengeluaran |
| Data primer / dummy berlabel | Data publik + sintetis berlabel `SIMULATED_DEMO_NOT_GAINCIRCLE`, sumber dan keterbatasan di README §3 dan §7 |
| Dasbor terintegrasi dengan aplikasi web | Dasbor adalah bagian aplikasi web (owner), data dari `/api/v1/cashflow/*` |
| Kebutuhan dan format data disepakati dengan Gen AI | [`docs/KEPUTUSAN.md`](docs/KEPUTUSAN.md) (kesepakatan kontrak data), `kamus_fitur.csv` |
| Pelabelan, transformasi, feature engineering | README §3 & §6, [`scripts/evaluasi_feature_engineering.py`](data-science/scripts/evaluasi_feature_engineering.py) |
| Kamus data | [`kamus_fitur.csv`](data-science/kamus_fitur.csv), README §5 |
| Pembagian train/test tanpa kebocoran | `split_group` per kafe (516/129/129), README §6 |
| Model classification, regression, forecasting | Klasifikasi status kas: [`GEN-AI/model`](GEN-AI/model/Penjelasan_model_klasifikasi.md). Regresi/forecasting rasio minggu depan: [`data-science/reports/forecasting_rasio.md`](data-science/reports/forecasting_rasio.md) |
| Feature engineering + pengaruhnya pada kinerja | `evaluasi_feature_engineering.py` (klasifikasi), tabel "Pengaruh feature engineering" di laporan forecasting |
| Uji pada data yang tidak dipakai training | Split per kafe; metrik F1 (klasifikasi), MAE/RMSE/R² (regresi) pada TEST |
| Perbandingan model + keterbatasan | 5 model klasifikasi (GEN-AI) dan 3 regresor + 2 baseline (forecasting), masing-masing dengan keterbatasan |
| Hasil prediksi di aplikasi web | Status kas, keyakinan, dan SHAP (klasifikasi), serta kartu **Ramalan minggu depan** (regresi, `GET /api/v1/cashflow/forecast`) di halaman Arus Kas |

### Full-stack

| Checklist | Bukti |
|---|---|
| Front-end dan back-end terpisah | `frontend/` dan `backend/` terpisah, berkomunikasi lewat REST |
| Module bundler | Vite (`frontend/vite.config.js`) |
| Express + URL `/api/v1/...` | `backend/src/app.js` |
| CSS framework + UI component modern | Tailwind CSS + komponen `frontend/src/components/ui` |
| Axios | `frontend/src/lib/apiClient.js` |
| Data persisten | PostgreSQL (`backend/migrations`), Neon di produksi |
| Gen AI lewat backend | `backend/src/utils/aiClient.js`; frontend tidak memanggil GEN-AI langsung |
| Hasil Data Science tampil di fitur relevan | Halaman Arus Kas dan Asisten (owner) |
| Riwayat hasil Gen AI di database | Tabel `assistant_messages` dan `cashflow_assessments` (`002_cashflow_ai.sql`) |
| Validasi schema (Joi) | Body, query, dan parameter URL (`*.schema.js`, `middleware/validate.js`) |
| Penanganan kegagalan dengan pesan jelas | `AppError` + `errorHandler`, `model_error` di Arus Kas, `AI_UNAVAILABLE` + ringkasan tanpa AI di Asisten |
| Mockup sebelum pengembangan | ✅ [Mockup Figma Gain Coffe](https://www.figma.com/design/NyrDeK2NMJAHUlRjJuxwgE/Gain-Coffe-Mockup?node-id=0-1&p=f); perbedaan implementasi dari mockup di [`frontend/docs/CATATAN_DESAIN.md`](frontend/docs/CATATAN_DESAIN.md) |
| Antarmuka responsif dengan keputusan desain | [`frontend/docs/CATATAN_DESAIN.md`](frontend/docs/CATATAN_DESAIN.md); screenshot versi online di ponsel dan desktop: [`frontend/docs/screenshots/online/`](frontend/docs/screenshots/online/) (lihat **Uji aplikasi online**) |
| Git dan GitHub | Repo ini, alur PR di [`CONTRIBUTING.md`](CONTRIBUTING.md), CI frontend dan backend di `.github/workflows/` |
| Kontrak API disepakati | [`docs/KONTRAK_API.md`](docs/KONTRAK_API.md), [`docs/KONTRAK_FASTAPI.md`](docs/KONTRAK_FASTAPI.md), [`docs/KEPUTUSAN.md`](docs/KEPUTUSAN.md) |
| Deploy ke free tier | ✅ Frontend di Vercel (free), database di Neon (free), GEN-AI di Hugging Face (free); backend di Railway Hobby. Link di bagian **Aplikasi online** |

### GEN-AI

Lihat [`GEN-AI/README.md` → Pemenuhan checklist](GEN-AI/README.md#pemenuhan-checklist).

## Dokumen penting

- [`docs/KONTRAK_API.md`](docs/KONTRAK_API.md): endpoint yang diharapkan frontend. **Backend dan GEN-AI mulai dari sini.**
- [`docs/KEPUTUSAN.md`](docs/KEPUTUSAN.md): keputusan tim dan pertanyaan yang masih terbuka.
- [`frontend/docs/CATATAN_DESAIN.md`](frontend/docs/CATATAN_DESAIN.md): perbedaan dari desain Figma dan alasannya.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): alur kerja cabang, commit, dan Pull Request.

## Aturan penting

Repo ini **publik**. Jangan pernah commit:

- berkas `.env`, kata sandi, token, atau kunci API (gunakan `.env.example` tanpa nilai rahasia),
- data pribadi (nomor HP, email, nama asli pelanggan atau narasumber),
- dokumen internal seperti hasil wawancara. Simpan itu di penyimpanan tim.
