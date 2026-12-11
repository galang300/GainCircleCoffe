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

- [ ] Total omzet pada kartu ringkasan Arus Kas cocok dengan hitungan manual.
- [ ] Total pengeluaran pada kartu ringkasan Arus Kas cocok dengan hitungan manual.
- [ ] Rincian per kategori pada grafik/tabel pengeluaran cocok per kategorinya.
- [ ] Rasio dan status (`Sehat`) sesuai dengan perhitungan manual.
- [ ] Saat periode tanpa pemasukan/pengeluaran (mis. awal bulan kosong), status tampil `belum` (bukan `Kritis` dan tidak *crash*).

---

## 3. Uji Faktor Penyebab (SHAP / Kontribusi Fitur)

Uji perubahan status kas ketika salah satu kategori melonjak, lalu cocokkan kategori penyebab teratas yang tampil di **Dashboard Arus Kas** (`/cashflow/summary` & `/cashflow/shap`) serta jawaban **Asisten AI**:

| # | Aksi Uji (Tambahkan Pengeluaran di Bulan Berjalan) | Rasio Target | Status Diharapkan | Faktor Penyebab Teratas yang Diharapkan | Hasil Uji (Lulus / Gagal) |
|---|---|---|---|---|---|
| 1 | Tambah `Bahan baku` sehingga total `Bahan baku` = Rp6.000.000 (omzet tetap Rp11.000.000, total keluar Rp8.800.000) | `0,80` (80%) | `Waspada` | **Bahan baku** | `[ ]` |
| 2 | Reset / uji periode lain dengan lonjakan `Gaji & upah` = Rp5.500.000 (omzet Rp11.000.000, total keluar Rp9.200.000) | `0,84` (84%) | `Waspada` | **Gaji & upah** | `[ ]` |
| 3 | Tambah pengeluaran hingga total keluar > omzet (mis. keluar Rp12.000.000, omzet Rp11.000.000) | `1,09` (109%) | `Kritis` | Kategori terbesar / pemicu utama + **Early Warning aktif** | `[ ]` |
| 4 | Tanya Asisten AI: *"Kenapa status kas bulan ini waspada/kritis?"* | - | Konsisten dengan status & faktor penyebab | Menyebut angka/kategori yang sama dengan dashboard | `[ ]` |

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

## 5. Checklist Validasi ke Owner Gain Circle Coffee (Saat Demo/UAT)

Catat jawaban owner pada pertemuan demo Minggu 4 untuk dimasukkan ke `docs/KEPUTUSAN.md`:

| # | Pertanyaan untuk Owner | Jawaban Owner | Tindak Lanjut |
|---|---|---|---|
| 1 | Apakah ambang **Sehat ≤ 70%**, **Waspada 70–90%**, **Kritis > 90%** sudah sesuai dengan kondisi operasional Gain Circle Coffee? | `[ ] Setuju  [ ] Ubah ke: ___` | Perbarui konstanta jika diubah |
| 2 | Jika kafe tutup atau omzet harian `Rp0`, apakah tetap dicatat libur/tidak dinilai, bukan dianggap Kritis? | `[ ] Ya  [ ] Tidak` | Konfirmasi ke tim Full-Stack |
| 3 | Apakah tersedia data catatan pengeluaran/omzet riil (tanpa identitas pelanggan) untuk validasi tambahan? | `[ ] Ada  [ ] Belum ada` | Jika belum ada, pertahankan label `provisional / sintetis` |
| 4 | Apakah 6 kategori pengeluaran (`Bahan baku`, `Gaji & upah`, `Sewa & utilitas`, `Marketing & event`, `Peralatan & perawatan`, `Lainnya`) sudah sesuai kebutuhan pencatatan harian? | `[ ] Sesuai  [ ] Tambah/Ubah: ___` | Sesuaikan jika ada perubahan |
