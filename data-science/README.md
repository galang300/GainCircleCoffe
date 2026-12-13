# Data Science · Gain Circle Coffee (Capstone A26-CS264)

Dokumen ini merangkum seluruh proses pengolahan data (*data wrangling*), analisis eksploratif (EDA), penyusunan kamus data, pelabelan sementara, dan penyediaan dataset untuk modul **Pengendalian Pengeluaran Operasional & Kesehatan Arus Kas** pada sistem **Gain Circle Coffee** (Surabaya).

> [!IMPORTANT]
> **Status Data & Aturan Label:** Data pemodelan saat ini merupakan **data publik dan data simulasi/sintetis** (`SIMULATED_DEMO_NOT_GAINCIRCLE`), **bukan** catatan keuangan riil Gain Circle Coffee. Ambang rasio `≤ 70%` (**Sehat**), `70–90%` (**Waspada**), dan `> 90%` (**Kritis**) sudah disetujui owner Gain Circle Coffee (dicatat 11 Desember 2026). Kolom `label_owner_approved = NO` di dataset sintetis tetap apa adanya karena dataset dibuat sebelum persetujuan; kolom itu tidak dipakai sebagai fitur.

---

## 1. Masalah UMKM & Peran Data dalam Solusi

Gain Circle Coffee mencatat pengeluaran operasional secara manual sehingga pemilik kesulitan memantau kapan rasio pengeluaran mulai tidak sehat dibandingkan omzet serta kategori biaya mana yang menjadi pemicu utama.

**Peran Data Science dalam solusi tim:**
1. Mengaudit dan menormalisasi sumber data F&B agar bebas *double-counting* (mis. memisahkan transfer antar-rekening dan pelunasan kartu kredit dari beban operasional baru).
2. Merancang skema fitur mingguan (`revenue_7d_idr`, `cogs_7d_idr`, `payroll_7d_idr`, `operating_7d_idr`) serta kebijakan data tidak lengkap (`BELUM_ADA_DATA`).
3. Menyediakan dataset berlabel terstruktur (`data_model_sintetis.csv`) dengan pemisahan `TRAIN / VALIDATION / TEST` anti-kebocoran data (*anti-leakage*) untuk tim AI Engineer (`GEN-AI/model/`).
4. Memverifikasi ketepatan agregasi pengeluaran, pemasukan pembanding, dan faktor penyebab (SHAP/kontribusi fitur) pada dashboard owner (`backend/` + `frontend/`).

---

## 2. Rumusan Pertanyaan Bisnis

1. **Kesehatan Arus Kas:** Berdasarkan perbandingan total pengeluaran operasional terhadap omzet pada periode berjalan, apakah kondisi kas berada pada kategori **Sehat**, **Waspada**, atau **Kritis**?
2. **Faktor Pemicu Pengeluaran:** Kategori pengeluaran mana (`Bahan baku`, `Gaji & upah`, `Sewa & utilitas`, `Marketing & event`, `Peralatan & perawatan`, atau `Lainnya`) yang paling berpengaruh mendorong kondisi kas menuju **Waspada** atau **Kritis**?
3. **Kesiapan Data:** Kapan data transaksi belum layak dinilai (status `BELUM_ADA_DATA`) agar dashboard tidak mengeluarkan klasifikasi menyesatkan saat omzet atau pengeluaran belum tercatat?

---

## 3. Sumber Data, Asumsi Kurs & Data Wrangling

Seluruh proses wrangling yang dapat direproduksi tersimpan di `proses_data.py` (Python stdlib, tanpa ketergantungan eksternal) dan dirangkum dalam `catatan_pengolahan.txt` serta `hasil_pemeriksaan.csv`.

### Sumber Data Publik yang Digunakan

| Kelompok Sumber | Deskripsi & Tautan / File Asal | Peran dalam Riset | Mata Uang Asumsi & Kurs Acuan (`2026-11-27`) |
|---|---|---|---|
| `COFFEE_FINANCE` | [Coffee Shop Financial Dataset Synthetic 2022–2023](https://www.kaggle.com/datasets/gabriellecharlton/coffee-shop-financial-dataset-synthetic-2022-2023) (5 CSV: rekening utama, rekening pendukung, kartu kredit, payroll, penjualan) | *Backbone* struktur arus kas & audit mingguan | USD → Rp18.300,00 *(asumsi, belum diverifikasi di CSV)* |
| `COFFEE_BC_ALTERNATE` | `gusto_payroll_bc.csv` (bagian dari arsip sumber) | **Dikaratina** (tidak digabung karena keterkaitan entitas/periode belum terverifikasi) | CAD → Rp12.917,40 *(asumsi dari field pajak/payroll)* |
| `SME_RISK` | `SME_Financial_Forecasting.csv` (2.500 baris, 30 entitas) | Eksperimen terpisah (label `Low/Medium/High` tidak dipetakan ke label owner) | USD → Rp18.300,00 *(asumsi)* |
| `RESTAURANT_SALES` | `restaurant_sales_data.csv` (10.000 baris, termasuk 1.374 baris *Cafe*) | Referensi variasi omzet & *unit economics* | MYR → Rp4.457,95 *(asumsi skala nilai)* |
| `RESTAURANT_INVENTORY` | [Restaurant Inventory Management Dataset 100 Days](https://www.kaggle.com/datasets/sujaldhanwani/restaurant-inventory-management-dataset-100-days) (1.000 baris) | Simulasi stok/pemakaian bahan (`stock_value_idr` bukan kas keluar) | INR → Rp197,71 *(asumsi skala nilai)* |

### Tahapan Data Wrangling (`proses_data.py`)
1. **Audit Kualitas Awal:** Pemeriksaan *missing values*, duplikasi baris penuh, dan anomali nilai (mis. 502 baris kuantitas `<= 0` pada dataset restoran ditandai untuk audit kualitas).
2. **Standardisasi Skema & Tanggal:** Penyeragaman seluruh sumber ke ISO date (`YYYY-MM-DD`) dan ID unik (`record_id`) tanpa menggabungkan bisnis berbeda hanya berdasarkan tanggal (`business_id` dipertahankan).
3. **Pencegahan Double-Counting:**
   - Transfer antar-rekening dan pembayaran tagihan kartu kredit dikeluarkan dari beban baru.
   - Nilai persediaan (`stock_value_idr`) dipisahkan dari pembayaran kas ke pemasok.
   - Data karyawan/nama pegawai dari payroll tidak diekspor demi privasi.
4. **Konversi IDR Konsisten:** Seluruh nominal dikalikan kurs referensi `2026-11-27` (`asumsi_kurs.csv`) sehingga kolom berakhiran `_idr` sudah dalam rupiah (tidak boleh dikalikan kurs ulang).
5. **Penyusunan Dataset Pemodelan (`data_model_sintetis.csv`):** Dihasilkan **774 baris** (18 kafe simulasi × 43 minggu, 3 profil: `STABLE_LOW_COST`, `BORDERLINE`, `STRESSED`) dengan kolom pembagian `split_group` terpisah per entitas kafe (`scenario_id`).

---

## 4. Temuan Analisis & Rekomendasi

### Ringkasan Hasil Pemeriksaan (`hasil_pemeriksaan.csv` & `GainCircle_PreMeeting_Technical_Notes.md`)
- **Total baris gabungan lintas sumber:** 14.916 baris (gabungan vertikal untuk audit ETL, **bukan** untuk dilatih langsung sebagai satu tabel).
- **Agregasi mingguan data coffee (`keuangan_mingguan.csv`):** 105 periode mingguan → dengan ambang 70%/90% diperoleh **81 Sehat, 0 Waspada, 23 Kritis, dan 1 minggu tidak lengkap**.
- **Temuan Kritis:** Seluruh 23 minggu berstatus Kritis terjadi pada minggu pembayaran gaji (*payroll*). Ketika diuji dengan *4-week rolling window* (102 window), seluruhnya menjadi Sehat. Hal ini membuktikan klasifikasi sangat sensitif terhadap jendela waktu agregasi dan ketiadaan kelas `Waspada` pada data publik mentah.

### Rekomendasi Solusi untuk Tim
1. **Gunakan `BELUM_ADA_DATA` sebagai Pengaman:** Jika omzet atau pengeluaran periode berjalan belum tercatat, sistem wajib menampilkan status `belum` (bukan memaksa klasifikasi Kritis).
2. **Gunakan Skenario Sintetis Seimbang untuk Pipeline ML:** Karena data publik mentah tidak memiliki kelas `Waspada`, tim menyepakati penggunaan `data_model_sintetis.csv` (774 baris dengan distribusi kelas seimbang) untuk melatih dan mengevaluasi pipeline klasifikasi 3 kelas serta penjelasan faktor penyebabnya, dan perlu di garis bawahi data_model_sintetis tersebut merupakan data dummy hasil referensi dari beberapa sumber data tersebut sehingga kita belum bisa mengakses data asli dari pemilik umkm karena masih belum ada.
3. **Pemisahan Fitur Anti-Leakage:** Kolom `expense_revenue_ratio` dan margin tidak boleh dipakai sebagai fitur jika ingin membaca kontribusi masing-masing kategori (`cogs`, `payroll`, `operating`).
4. **Ambang Disetujui Owner:** Ambang 70%/90% sudah disetujui owner Gain Circle Coffee (dicatat 11 Desember 2026). Validasi berikutnya cukup memastikan model tetap akurat saat data asli Gain Circle tersedia.

### Analisis Pertanyaan Bisnis pada Data Model (`reports/analisis_pertanyaan_bisnis.md`)
Skrip `scripts/analisis_pertanyaan_bisnis.py` memeriksa ketepatan data lebih dulu (total kategori = total pengeluaran, rasio, label vs ambang, nilai kosong, duplikat), lalu menjawab ketiga pertanyaan bisnis dengan angka:
- **P1:** 774 minggu → 275 Sehat, 220 Waspada, 279 Kritis; profil biaya menentukan sebagian besar status, tetapi tiap profil tetap punya minggu yang berpindah kelas.
- **P2:** **Operasional lain** (sewa, utilitas, marketing, peralatan, lainnya) adalah pemicu utama: porsinya +48,6 poin lebih tinggi pada minggu Kritis dibanding Sehat, dan menjadi kategori dengan lonjakan terbesar pada 79 dari 91 kejadian status memburuk. Bahan baku dan gaji relatif stabil.
- **P3:** aturan `BELUM_ADA_DATA` diterapkan di backend; minggu gajian perlu dibaca bersama tren beberapa minggu.

```bash
python data-science/scripts/analisis_pertanyaan_bisnis.py   # butuh pandas
```

---

## 5. Kamus Data (*Data Dictionary*)

Sumber lengkap: `kamus_fitur.csv` (23 kolom utama dari master ETL dan dataset pemodelan).

| Kolom | Tabel / Lingkup | Tipe | Keterangan | Catatan Penggunaan |
|---|---|---|---|---|
| `record_id` | master | string | ID unik baris sumber | - |
| `business_id` | master | string | ID entitas asal data | Jangan gabungkan bisnis berbeda |
| `source_group` | master | category | Kelompok asal dataset | Harus dipertahankan |
| `source_currency_assumed` | master | string | Mata uang asal yang diasumsikan | Belum terverifikasi |
| `fx_idr_per_unit` | master | float | Kurs referensi 27 November 2026 | Bukan kurs historis |
| `primary_amount_idr` | master | integer | Nominal utama dalam rupiah hasil asumsi kurs | Tidak selalu pendapatan atau pengeluaran |
| `revenue_idr` | master | integer/blank | Pendapatan atau estimasi pendapatan | Tidak langsung sebanding antar-sumber |
| `expense_incurred_idr` | master | integer/blank | Biaya yang tercatat | Pembelian kredit tidak selalu kas keluar |
| `stock_value_idr` | master | integer/blank | Estimasi nilai persediaan | Bukan pengeluaran kas |
| `sme_risk_label_original` | master | string | Label risiko dari dataset SME | Tidak langsung menjadi label owner |
| `week_start` | observed/scenario | ISO date | Awal minggu (Senin) | Tanggal sumber dan skenario berbeda |
| `revenue_7d_idr` | model | integer | Total pendapatan dalam satu minggu | Data hasil konversi atau simulasi |
| `expense_7d_idr` | model | integer | Total biaya mingguan | Tidak selalu sama dengan kas keluar |
| `cogs_7d_idr` | model | integer | Biaya bahan baku / harga pokok | Bukan nilai stok |
| `payroll_7d_idr` | model | integer | Biaya gaji mingguan | Bisa meningkat pada minggu pembayaran |
| `operating_7d_idr` | model | integer | Biaya operasional mingguan | Pembelian kartu dan kas keluar perlu dipisah |
| `expense_revenue_ratio` | model | float | Rasio biaya terhadap pendapatan | Bukan saldo kas |
| `revenue_change_vs_previous_week` | model | float | Pertumbuhan pendapatan dari minggu sebelumnya | Dapat kosong pada minggu pertama |
| `estimated_inventory_waste_pct` | demo | float | Asumsi persentase bahan terbuang | Bukan nilai aktual Gain Circle |
| `payroll_due_within_7d` | demo | binary | Indikator jadwal gaji dalam tujuh hari | Dibuat untuk simulasi |
| `status_current_week` | demo | category | Status minggu berjalan menurut ambang 70%/90% | Target klasifikasi periode berjalan |
| `target_next_week_status` | demo | category | Label status minggu berikutnya | Target sintetis yang belum divalidasi owner |
| `split_group` | demo | category | Pembagian `TRAIN`, `VALIDATION`, dan `TEST` | Jangan diacak kembali secara acak per baris |

---

## 6. Pembagian Data, Anti-Leakage & Panduan untuk Tim Lain

### Pembagian Data (`split_group` pada `data_model_sintetis.csv`)
Pemisahan dilakukan berdasarkan **entitas kafe (`scenario_id`)**, bukan acak per baris, sehingga model diuji pada kafe yang belum pernah dilihat saat pelatihan (*zero entity leakage*):
- **`TRAIN`:** 516 baris (12 kafe)
- **`VALIDATION`:** 129 baris (3 kafe)
- **`TEST`:** 129 baris (3 kafe)

### Aturan Penggunaan untuk Tim AI Engineer (`GEN-AI`) & Full-Stack (`backend`/`frontend`)
1. **Jangan masukkan kolom terlarang (`exclude_columns`):** `scenario_id`, `scenario_profile_metadata`, `source_data_description`, `data_origin`, `target_definition`, `label_owner_approved`, `caution`, `split_group`, `week_start`.
2. **Fit preprocessing hanya pada `TRAIN`:** Imputasi dan `StandardScaler` wajib di-fit hanya di data latih / di dalam *Pipeline* `GroupKFold`.
3. **Pemetaan 6 Kategori Aplikasi Express ke 3 Kategori Model FastAPI:**
   - `Bahan baku` → `cogs_7d_idr`
   - `Gaji & upah` → `payroll_7d_idr`
   - `Sewa & utilitas` + `Marketing & event` + `Peralatan & perawatan` + `Lainnya` → `operating_7d_idr`
   *(Detail kontrak antar-layanan tercantum di `docs/KONTRAK_FASTAPI.md`).*

---

## 6b. Model Regresi / Forecasting Rasio Minggu Depan (`reports/forecasting_rasio.md`)

Model klasifikasi di `GEN-AI/model` menilai minggu **berjalan**. Untuk peringatan dini, `scripts/model_forecasting_rasio.py` meramal **rasio pengeluaran ÷ omzet minggu depan** (regresi), lalu memetakannya ke Sehat/Waspada/Kritis.

- **Data & split:** `data_model_sintetis.csv`, target `expense_revenue_ratio` minggu berikutnya per kafe; memakai `split_group` per kafe (dicek otomatis tidak ada kafe di dua bagian). Tuning `GridSearchCV` + `GroupKFold` hanya di TRAIN, pemilihan model dari VALIDATION.
- **Model yang dibandingkan:** baseline naif (rasio minggu ini), baseline rata-rata 3 minggu, Ridge Regression, Random Forest Regressor, Gradient Boosting Regressor, masing-masing dengan 7 fitur dasar dan 12 fitur (tambahan lag, rata-rata bergulir, perubahan omzet 3 minggu).
- **Metrik:** MAE, RMSE (poin persen rasio), R², serta akurasi dan F1 macro status minggu depan.
- **Hasil singkat:** semua model hanya sedikit lebih baik dari baseline naif (kurang dari 1 poin MAE, ±8 poin). Model dengan MAE VALIDATION terkecil (Gradient Boosting) justru kalah dari baseline di TEST; model yang konsisten mengalahkan baseline di VALIDATION dan TEST tercantum di laporan. Kesimpulannya: pada data ini rasio minggu depan sebagian besar mengikuti rasio minggu ini, sehingga forecasting berguna sebagai peringatan, bukan kepastian.
- **Integrasi:** sudah dipasang. Aplikasi hanya mencatat omzet dan pengeluaran per kategori, jadi dipakai set fitur **Aplikasi (5)** (rasio, tiga proporsi kategori, perubahan omzet). Dengan aturan pemilihan yang sama, model yang dipakai adalah **Random Forest Regressor** (MAE TEST 8,2 poin vs baseline naif 8,43). Skrip menyimpannya ke `GEN-AI/model/api/models/forecast_bundle.joblib`; layanan model melayaninya di `POST /forecast`, backend di `GET /api/v1/cashflow/forecast`, dan halaman Arus Kas menampilkan kartu **Ramalan minggu depan** dengan rentang ± MAE.

```bash
GEN-AI/model/api/.venv/bin/python data-science/scripts/model_forecasting_rasio.py   # pakai venv layanan model agar versi scikit-learn sama (±30 detik)
```

---

## 7. Keterbatasan Data & Solusi

1. **Bukan Data Riil UMKM:** Dataset model (`data_model_sintetis.csv`) merupakan simulasi terstruktur karena catatan historis lengkap dari Gain Circle Coffee belum tersedia.
2. **Aturan Label:** Batas `70% / 90%` berasal dari acuan umum F&B dan sudah disetujui owner Gain Circle Coffee (dicatat 11 Desember 2026). Label pada dataset sintetis tetap hasil simulasi, bukan penilaian owner atas minggu tertentu.
3. **Variasi Kategori Terbatas:** Pada data sintetis, proporsi gaji berada pada rentang sempit (sekitar 12–17%). Karena itu pemilihan model di `GEN-AI/model/Penjelasan_model_klasifikasi.md` memprioritaskan model yang lolos uji skenario ekstrem (lonjakan bahan baku, lonjakan gaji, dan pengeluaran melebihi omzet).
4. **Kurs Asumsi:** Konversi mata uang pada 4 sumber publik menggunakan kurs referensi tanggal `2026-11-27` (`asumsi_kurs.csv`), bukan kurs historis transaksi.
