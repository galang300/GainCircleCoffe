# Keputusan tim dan pertanyaan terbuka

## Keputusan yang sudah diambil

| Hal | Keputusan |
|---|---|
| Struktur repo | Satu repo (monorepo): `frontend/`, `backend/`, `GEN-AI/`, `docs/`. Folder `GEN-AI/` dipertahankan sesuai yang sudah dipush tim |
| Visibilitas repo | Publik. Konsekuensinya: tidak ada rahasia, data pribadi, atau dokumen internal di repo (lihat `README.md`) |
| Lisensi | Belum memakai lisensi |
| Alur git | `main` dilindungi. Perubahan lewat cabang dan Pull Request. Format commit ada di `CONTRIBUTING.md` |
| Stack frontend | React 18, Vite 8, Tailwind, React Router 7, react-hook-form + zod 4, Axios, MSW untuk data contoh, Vitest 5, Playwright |
| Grafik | SVG buatan sendiri (bukan pustaka grafik), agar sesuai desain dan ringan |
| Versi Node | 22 (`.nvmrc`), minimal 20.19 |

## Pertanyaan untuk tim backend

| # | Pertanyaan | Dampak |
|---|---|---|
| 1 | Setujukah dengan endpoint bertanda **[tambahan]** di `KONTRAK_API.md`? (`availability?date=`, `expenses/summary`, `staff/tables/log`, `kpi` pada daftar reservasi) | Bila tidak, frontend disesuaikan |
| 2 | Penyimpanan token: tetap di `sessionStorage` atau memakai refresh cookie `httpOnly`? | Keamanan sesi |
| 3 | Siapa yang membuat akun staf dan owner? (seed database atau halaman admin) | Tidak ada layar untuk ini di desain |
| 4 | Format kode error dan aturan OTP sudah sama dengan `KONTRAK_API.md`? | Pesan galat di frontend |

## Pertanyaan untuk tim GEN-AI

| # | Pertanyaan | Dampak |
|---|---|---|
| 1 | Aturan label di notebook (Sehat / Waspada / Kritis) sama dengan yang dipakai frontend: rasio pengeluaran ÷ omzet, Sehat ≤ 70%, Waspada 70–90%, Kritis > 90%? | Status di layar harus konsisten dengan model |
| 2 | Bagaimana model disajikan ke backend? (layanan Python terpisah, atau dimuat langsung oleh backend) | Menentukan siapa yang menyediakan endpoint `/cashflow/*` |
| 3 | Bisakah keluaran model mencakup status, rasio, tingkat keyakinan, dan faktor utama (nilai SHAP)? | Itu yang ditampilkan di halaman Arus Kas, lihat `KONTRAK_API.md` |
| 4 | Asisten AI: model bahasa apa dan bagaimana sumber jawabannya ditampilkan? | Frontend menampilkan intent dan sumber di setiap jawaban |

Data di repo publik ini harus tetap sintetis. Jangan commit data keuangan asli kafe.

## Pertanyaan untuk owner

Semua nilai ini sudah dipakai sebagai asumsi di kode (`frontend/src/lib/constants.js` dan `frontend/src/lib/slots.js`).

| # | Hal | Dipakai sekarang |
|---|---|---|
| 1 | Ambang status kas | Sehat ≤ 70%, Waspada 70–90%, Kritis > 90% (**disetujui owner**, 11 Desember 2026) |
| 2 | Durasi sesi dan jam buka | 2 jam; 07.00–00.00 WIB |
| 3 | Slot yang sudah dimulai | Tidak bisa dipesan |
| 4 | Pembatalan oleh pelanggan | Tidak ada. Pelanggan diarahkan ke Instagram |
| 5 | Kebijakan no-show | Aktif 15 menit setelah jam mulai, meja dilepas, tanpa sanksi |
| 6 | Pelanggan walk-in | Tidak tercatat otomatis di sistem |
| 7 | Hak akses staf | Staf tidak melihat rasio/status kas. Owner melihat semuanya |
| 8 | Batas reservasi aktif per akun | **5 reservasi aktif** dan **2 meja untuk jam yang sama** per akun (anti borong meja; bisa diubah lewat `MAX_ACTIVE_RESERVATIONS` / `MAX_RESERVATIONS_PER_SLOT`). *Usulan QA, perlu konfirmasi owner* |
| 9 | Reset kata sandi | Tidak ada. Diarahkan ke owner |
| 10 | Omzet `Rp0` / kafe tutup | Tidak dinilai (status `belum`), bukan Kritis (**dikonfirmasi owner** saat UAT, 11 Desember 2026) |
| 11 | Data keuangan riil untuk validasi | **Ada** (konfirmasi owner, 11 Desember 2026). Diserahkan lewat penyimpanan tim, tidak masuk repo publik; model dilatih ulang setelah data diterima |
| 12 | Enam kategori pengeluaran | **Sesuai** kebutuhan pencatatan harian (konfirmasi owner, 11 Desember 2026) |
| 13 | Ambang sebagai batas bawah status | Model boleh menilai lebih parah, tidak boleh lebih ringan dari ambang 70%/90% (PR #18, 11 Desember 2026) |

## Yang masih perlu disiapkan

- Logo resmi (frontend memakai hasil penelusuran dari Figma) dan ilustrasi stiker.
- Teks resmi aturan reservasi dan kebijakan privasi (aplikasi mengumpulkan nama, email, dan nomor WhatsApp).
- Domain dan variabel lingkungan produksi untuk deploy.
- Pengujian di Safari/iOS dan Firefox. (Uji dengan backend asli dan UAT owner no. 1–4 sudah selesai, 11 Desember 2026.)
- Data keuangan riil dari owner untuk melatih ulang model.
## Kesepakatan Kontrak Data & API (DS, GEN-AI, Full-Stack)

| Item | Status | Rujukan | Tanggal & Persetujuan |
|---|---|---|---|
| Format data pelatihan & split anti-leakage (`516/129/129`) | Disepakati | `data-science/kamus_fitur.csv`, `GEN-AI/model/data/data_model_sintetis.csv` | Disepakati DS & AE (27 Nov 2026) |
| Aturan label sementara (`<=70%` Sehat, `70–90%` Waspada, `>90%` Kritis, `BELUM_ADA_DATA`) | Disepakati (disetujui owner) | `data-science/README.md`, `GEN-AI/model/Penjelasan_model_klasifikasi.md` | Ambang 70%/90% disetujui owner Gain Circle Coffee, dicatat 11 Desember 2026 |
| Kontrak Backend Express ↔ FastAPI (`/predict`, `/internal/v1/assistant/answer`) | Disepakati | `docs/KONTRAK_FASTAPI.md`, `docs/CATATAN_FULLSTACK.md` | Disetujui tim Full-stack (Razan Muhammad Rizqi), 11 Desember 2026. Digabung lewat PR #8 dan #12 |
| Kontrak Frontend ↔ Backend (`/api/v1/*`) | Disepakati | `docs/KONTRAK_API.md` | Selaras di cabang `feat/integrasi-genai-backend` |

## Keputusan teknis tambahan (QA akhir, 15 Desember 2026)

| # | Hal | Keputusan | Alasan |
|---|---|---|---|
| 14 | Check-in | Hanya pada hari reservasi dan sebelum slot berakhir (datang lebih awal di hari yang sama boleh) | Mencegah tiket tanggal lain ditandai hadir; tidak menghalangi tamu yang datang lebih awal |
| 15 | OTP | Percobaan dikurangi atomik di database, kode sekali pakai, hash HMAC berkunci `JWT_SECRET`; kirim ulang hanya bila ada tantangan aktif | Permintaan paralel sebelumnya bisa menembus batas 3 percobaan |
| 16 | `OTP_DISABLED` | Tetap boleh untuk demo, tetapi server mencetak peringatan keras di production | Demo langsung tidak boleh terblokir; risikonya dicatat |
| 17 | Akun seed | Di production tidak dibuat kecuali `SEED_DEMO_USERS=true`; skrip `user:set-password` untuk mengganti kata sandi akun yang sudah ada | Kata sandi seed tertulis di repo publik |
| 18 | Rate limit | Dalam memori per proses (cukup untuk 1 instance Railway); lookup tiket dibatasi per IP dan per kode | Menjaga demo tetap sederhana tanpa Redis; bila skala naik, pindah ke penyimpanan bersama |
| 19 | Edit profil | Nama dan nomor WhatsApp bisa diubah; email tidak (perlu OTP ulang). Ganti kata sandi tersedia. Lupa kata sandi tetap lewat owner (keputusan #9) | Permintaan desain; tidak menambah risiko verifikasi email |
| 20 | Lupa kode tiket untuk tamu | Tidak diimplementasikan | Menampilkan tiket hanya dari nomor HP membuka kebocoran data; tamu cukup masuk ke akun atau memakai kode + 4 digit HP |
| 21 | Impor omzet | Maks. 3.700 baris, tanggal ≥ 2020-01-01, omzet ≤ Rp100 miliar, angka dibaca ketat | Menolak data yang diam-diam salah (mis. `1e3` → 13 pada versi sebelumnya) |
| 22 | Stack frontend | React Router **v7** (bukan v6) dan JavaScript (bukan TypeScript); validasi form memakai react-hook-form + zod | Dipilih saat implementasi; seluruh kode dan tes konsisten dengan pilihan ini |
