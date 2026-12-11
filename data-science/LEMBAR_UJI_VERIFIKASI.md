# Lembar Uji Verifikasi Data & Aplikasi Terintegrasi (Data Science · Ridho)

Lembar kerja ini digunakan untuk menuntaskan tugas **Minggu 4 (11–18 Desember 2026)** pada kolom **Data Science**:
- Memeriksa ketepatan data dan hasil analisis sebelum digunakan dalam solusi akhir (*Main Quest*).
- Menguji dasbor Arus Kas terintegrasi dengan backend & database PostgreSQL asli (*Side Quest*).
- Menguji pembaruan data melalui unggahan file nyata `.csv` dan `.xlsx` (*Side Quest*).
- Memverifikasi kesesuaian klasifikasi model & faktor penyebab (SHAP / kontribusi fitur) terhadap perhitungan manual (*Bagian F Project Plan*).

> [!NOTE]
> Pastikan frontend terhubung ke backend asli: di `frontend/.env.local` set `VITE_USE_MOCKS=false` dan `VITE_API_BASE_URL=http://localhost:5000/api/v1` (atau URL Render/Vercel setelah deploy). Jangan menguji dalam mode mock (`VITE_USE_MOCKS=true`).

---

## 1. Persiapan Sebelum Pengujian

1. Bangunkan kedua layanan GEN-AI di Hugging Face Spaces agar tidak *cold-start* saat uji pertama:
   - Model API: `https://samudragalang300306-gaincircle-model-api.hf.space/health`
   - Assistant API: `https://samudragalang300306-gaincircle-assistant.hf.space/health`
2. Login di aplikasi sebagai **Owner** (`owner@gaincircle.id` untuk seed dev, atau akun produksi).
3. Catat angka awal sebelum memasukkan data uji (agar bisa membandingkan selisih secara akurat).

---

## 2. Uji Rekonsiliasi Pengeluaran, Omzet & Rasio Manual

Gunakan contoh transaksi uji berikut untuk tanggal pada bulan berjalan (mis. **2026-12-10** dan **2026-12-11**). Jika di database seed sudah ada transaksi bulan berjalan, jumlahkan dengan transaksi yang sudah ada terlebih dahulu.

### A. Skenario Input Uji (Kasus Bersih / Bulan Baru)

| Tanggal | Jenis | Kategori / Sumber | Nominal (Rp) |
|---|---|---|---|
| `2026-12-10` | Pemasukan (`daily_sales`) | Manual / Impor | `5.000.000` |
| `2026-12-11` | Pemasukan (`daily_sales`) | Manual / Impor | `6.000.000` |
| `2026-12-10` | Pengeluaran (`expenses`) | `Bahan baku` | `2.400.000` |
| `2026-12-10` | Pengeluaran (`expenses`) | `Gaji & upah` | `1.500.000` |
| `2026-12-11` | Pengeluaran (`expenses`) | `Sewa & utilitas` | `800.000` |
| `2026-12-11` | Pengeluaran (`expenses`) | `Lainnya` | `500.000` |

### B. Hitungan Manual Pembanding

- **Total Pemasukan (Omzet):** `5.000.000 + 6.000.000` = **`Rp11.000.000`**
- **Total Pengeluaran per Kategori:**
  - `Bahan baku` (`cogs`): `Rp2.400.000` (21,82% dari omzet)
  - `Gaji & upah` (`payroll`): `Rp1.500.000` (13,64% dari omzet)
  - `Sewa & utilitas` + `Lainnya` (`operating`): `800.000 + 500.000` = `Rp1.300.000` (11,82% dari omzet)
- **Total Pengeluaran:** `Rp5.200.000`
- **Rasio Pengeluaran / Omzet:** `5.200.000 / 11.000.000` = **`0,4727` (47,27%)**
- **Status Seharusnya:** **`SEHAT`** (karena ≤ 70%)

### C. Checklist Verifikasi di Dashboard Owner

- [x] Total omzet pada kartu ringkasan Arus Kas cocok dengan hitungan manual.
- [x] Total pengeluaran pada kartu ringkasan Arus Kas cocok dengan hitungan manual.
- [x] Rincian per kategori pada grafik/tabel pengeluaran cocok per kategorinya.
- [x] Rasio dan status (`Sehat`) sesuai dengan perhitungan manual.
- [x] Saat periode tanpa pemasukan/pengeluaran (mis. awal bulan kosong), status tampil `belum` (bukan `Kritis` dan tidak *crash*).

---

## 3. Uji Faktor Penyebab (SHAP / Kontribusi Fitur)

Uji perubahan status kas ketika salah satu kategori melonjak, lalu cocokkan kategori penyebab teratas yang tampil di **Dashboard Arus Kas** (`/cashflow/summary` & `/cashflow/shap`) serta jawaban **Asisten AI**:

| # | Aksi Uji (Tambahkan Pengeluaran di Bulan Berjalan) | Rasio Target | Status Diharapkan | Faktor Penyebab Teratas yang Diharapkan | Hasil Uji (Lulus / Gagal) |
|---|---|---|---|---|---|
| 1 | Tambah `Bahan baku` sehingga total `Bahan baku` = Rp6.000.000 (omzet tetap Rp11.000.000, total keluar Rp8.800.000) | `0,80` (80%) | `Waspada` | **Bahan baku** | `[x]` Lulus: 80%, Waspada (keyakinan 97,6%), faktor Bahan baku (SHAP +0,47) |
| 2 | Reset / uji periode lain dengan lonjakan `Gaji & upah` = Rp5.500.000 (omzet Rp11.000.000, total keluar Rp9.200.000) | `0,84` (84%) | `Waspada` | **Gaji & upah** | `[x]` Lulus: 83,6%, Waspada (keyakinan 94,3%), faktor Gaji & upah (SHAP +0,48), early warning aktif. Diuji 11 Desember 2026 di database lokal yang bersih (data demo produksi tidak disentuh) |
| 3 | Tambah pengeluaran hingga total keluar > omzet (mis. keluar Rp12.000.000, omzet Rp11.000.000) | `1,09` (109%) | `Kritis` | Kategori terbesar / pemicu utama + **Early Warning aktif** | `[x]` Lulus: 109%, Kritis (keyakinan 99,7%), faktor Bahan baku (SHAP +0,78), early warning + notifikasi aktif |
| 4 | Tanya Asisten AI: *"Kenapa status kas bulan ini waspada/kritis?"* | - | Konsisten dengan status & faktor penyebab | Menyebut angka/kategori yang sama dengan dashboard | `[x]` Lulus: jawaban menyebut rasio, nominal, dan kategori yang sama di ketiga tahap |

---

## 4. Uji Unggah File Nyata (`.csv` & `.xlsx`)

Berdasarkan `backend/src/modules/finance/finance.service.js`, parser impor penjualan menerima kolom `tanggal` (format `YYYY-MM-DD`) dan `total_omzet` (angka `> 0`, tanggal tidak boleh di masa depan, tidak boleh ada tanggal ganda dalam 1 file).

Gunakan file uji yang disediakan di paket `data-science/tests/`:
1. **Uji CSV Valid (`contoh_impor_sales_valid.csv`):**
   - Upload di menu **Impor Sales** → cek halaman *preview* menampilkan jumlah baris valid yang sesuai dan menandai baris *overwrite* jika tanggal sudah ada di database.
   - Klik **Simpan / Commit** → pastikan data tersimpan dan muncul di tabel riwayat pemasukan harian (`source = Impor`).
2. **Uji CSV Error (`contoh_impor_sales_error.csv`):**
   - Upload file yang berisi baris salah format tanggal (`10/12/2026`), tanggal masa depan (`2099-01-01`), nominal `0` atau negatif, dan tanggal ganda.
   - Pastikan pratinjau menolak baris bermasalah tersebut dengan alasan error yang jelas (sesuai pesan error di `finance.service.js`).
3. **Uji XLSX Nyata (`contoh_impor_sales_valid.xlsx`):**
   - Buat file `.xlsx` dengan menjalankan `python data-science/tests/buat_contoh_xlsx.py` (membutuhkan `openpyxl`) atau buat di Excel/Google Sheets dengan header `tanggal` dan `total_omzet`.
   - Upload file `.xlsx` melalui UI → pastikan *preview* dan *commit* berjalan sukses tanpa error baca file (`FILE_INVALID`).

---

## Hasil Uji 11 Desember 2026 (aplikasi online)

Diuji terhadap aplikasi produksi (frontend Vercel, backend Railway, database Neon, layanan GEN-AI Hugging Face) dengan akun owner. Database bulan berjalan kosong sebelum uji, jadi angka dapat dibandingkan langsung dengan hitungan manual.

| Tahap | Input | Omzet | Pengeluaran | Rasio | Status model (keyakinan) | Faktor utama (SHAP) | Peringatan dini | Hasil |
|---|---|---|---|---|---|---|---|---|
| 0 | Belum ada data | 0 | 0 | - | `belum` (model tidak dipanggil) | - | Tidak ada | Lulus |
| 1 | Skenario §2A | Rp11.000.000 | Rp5.200.000 | 47,27% | Sehat (99,9%) | Operasional (−0,80, menahan ke Sehat) | Tidak ada | Lulus |
| 2 | + Bahan baku Rp3.600.000 | Rp11.000.000 | Rp8.800.000 | 80,00% | Waspada (97,6%) | Bahan baku (+0,47) | Aktif | Lulus |
| 3 | + Lainnya Rp3.200.000 | Rp11.000.000 | Rp12.000.000 | 109,09% | Kritis (99,7%) | Bahan baku (+0,78) | Aktif | Lulus |

- Rincian per kategori di `/cashflow/categories` dan grafik donat sama persis dengan input di setiap tahap.
- Asisten AI (intent `tanya_status_kas`) menyebut rasio, nominal, dan kategori yang sama dengan dashboard di ketiga tahap; pada tahap 3 juga memberi saran penghematan.
- Riwayat analisis tersimpan di tabel `cashflow_assessments` (satu baris per hari, ditimpa saat dihitung ulang).
- Uji unggah file (§4), **pratinjau saja**, tidak disimpan agar skenario di atas tidak berubah:
  - `contoh_impor_sales_valid.csv` dan `.xlsx`: 4 baris valid, 2 ditandai *overwrite* (10 dan 11 Desember sudah ada).
  - `contoh_impor_sales_error.csv`: 1 valid, 4 ditolak dengan alasan jelas (format tanggal, tanggal masa depan, tanggal ganda, nilai 0).

Screenshot dashboard: [tahap 1 Sehat](reports/uji-arus-kas/kas-1-sehat.jpg), [tahap 2 Waspada](reports/uji-arus-kas/kas-2-waspada.jpg), [tahap 3 Kritis](reports/uji-arus-kas/kas-3-kritis.jpg).

Temuan saat uji:
1. Kartu **Aturan Label** di halaman Arus Kas menulis "Disepakati bersama owner". Ini **sudah sesuai**: ambang 70%/90% disetujui owner (lihat §5 no. 1).
2. Grafik **Net Cashflow** tidak menggambar batang untuk nilai negatif (Desember −1,0 jt hanya tampil sebagai angka). **Diperbaiki** di PR #17.

Uji tambahan 11 Desember 2026:
- **Rasio 93% saat demo** (omzet Rp30 jt, pengeluaran Rp28 jt): model menilai **Waspada** (keyakinan ±100%), padahal ambang owner menyatakan Kritis. Model memang lemah di rasio 90–100% karena data latih sintetis. **Diperbaiki** di PR #18: ambang owner menjadi batas bawah status, jadi tampil **Kritis** dengan keterangan penilaian model.
- **Lonjakan Gaji & upah** (§3 no. 2): lulus, lihat tabel §3.
- **Bot Telegram** (backend Railway, chat ID owner terdaftar): `/status` membalas KRITIS 93%, omzet Rp30,0 jt, pengeluaran Rp28,0 jt, keterangan ambang owner, faktor Bahan baku, dan peringatan, sama dengan dashboard.
- **Ramalan minggu depan** (model regresi Random Forest, `GET /cashflow/forecast`): dengan data skenario Gaji & upah, rasio 7 hari terakhir 84% diramal menjadi 81% (rentang 73–89%, Waspada). [Screenshot kartu ramalan](reports/uji-arus-kas/kas-4-ramalan.jpg).

Setelah uji, data tahap 1–3, riwayat penilaian kas 11 Desember, dan percakapan uji dengan Asisten AI **dihapus** dari database produksi, sehingga dashboard kembali berstatus `belum`. Reservasi uji `GC-2612-0200` tetap tercatat dengan status `dibatalkan`.

---

## 5. Checklist Validasi ke Owner Gain Circle Coffee (Saat Demo/UAT)

Catat jawaban owner pada pertemuan demo Minggu 4 untuk dimasukkan ke `docs/KEPUTUSAN.md`:

| # | Pertanyaan untuk Owner | Jawaban Owner | Tindak Lanjut |
|---|---|---|---|
| 1 | Apakah ambang **Sehat ≤ 70%**, **Waspada 70–90%**, **Kritis > 90%** sudah sesuai dengan kondisi operasional Gain Circle Coffee? | `[x] Setuju` (dicatat 11 Desember 2026) | Tidak ada perubahan konstanta |
| 2 | Jika kafe tutup atau omzet harian `Rp0`, apakah tetap dicatat libur/tidak dinilai, bukan dianggap Kritis? | `[x] Ya  [ ] Tidak` (dicatat 11 Desember 2026) | Sudah sesuai: omzet `Rp0` atau data kosong berstatus `belum` / `BELUM_ADA_DATA`, tidak dinilai Kritis |
| 3 | Apakah tersedia data catatan pengeluaran/omzet riil (tanpa identitas pelanggan) untuk validasi tambahan? | `[x] Ada  [ ] Belum ada` (dicatat 11 Desember 2026) | Data riil (tanpa identitas pelanggan) diserahkan owner ke tim DS lewat penyimpanan tim, **bukan** ke repo publik, lalu model dilatih ulang dan dibandingkan dengan hasil sintetis. Sampai itu selesai, label `sintetis` tetap dipakai |
| 4 | Apakah 6 kategori pengeluaran (`Bahan baku`, `Gaji & upah`, `Sewa & utilitas`, `Marketing & event`, `Peralatan & perawatan`, `Lainnya`) sudah sesuai kebutuhan pencatatan harian? | `[x] Sesuai  [ ] Tambah/Ubah: ___` (dicatat 11 Desember 2026) | Tidak ada perubahan kategori |
