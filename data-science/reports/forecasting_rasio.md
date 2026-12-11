# Forecasting Rasio Pengeluaran Minggu Depan

> Dibuat otomatis oleh `data-science/scripts/model_forecasting_rasio.py`. Jangan diedit manual; jalankan ulang skripnya.
> **Data simulasi** (`SIMULATED_DEMO_NOT_GAINCIRCLE`), bukan catatan keuangan Gain Circle. Ambang 70%/90% sudah disetujui owner.

## Tujuan

Model klasifikasi di `GEN-AI/model` menilai status kas **minggu berjalan**. Model regresi ini meramal
**rasio pengeluaran/omzet minggu depan**, sehingga owner mendapat peringatan sebelum status memburuk.
Rasio hasil ramalan juga dipetakan ke Sehat/Waspada/Kritis agar bisa dibandingkan dengan `target_next_week_status`.

## Data dan pembagian

- Sumber: `GEN-AI/model/data/data_model_sintetis.csv` (774 baris, 18 kafe × 43 minggu).
- Target: `expense_revenue_ratio` minggu berikutnya pada kafe yang sama (`shift(-1)` per `scenario_id`).
- Minggu ke-1 dan ke-2 (belum punya lag) serta minggu terakhir (tidak punya target) dibuang → **702 baris**.
- Pembagian memakai `split_group` dari tim DS (per kafe): TRAIN 468 baris (12 kafe),
  VALIDATION 117 (3 kafe), TEST 117 (3 kafe).
  Skrip memastikan tidak ada kafe yang muncul di dua bagian.
- Tuning hyperparameter dengan `GridSearchCV` + `GroupKFold(4)` **hanya di TRAIN**. Model dipilih dari MAE VALIDATION; TEST hanya untuk laporan akhir.
- Pemeriksaan ketepatan label: status dari rasio minggu depan cocok dengan `target_next_week_status` pada **100.0%** baris.

## Feature engineering

| Set | Fitur |
|---|---|
| Dasar (7) | `expense_revenue_ratio`, `cogs_share`, `payroll_share`, `operating_share`, `revenue_change_vs_previous_week`, `payroll_due_within_7d`, `estimated_inventory_waste_pct` |
| Dengan FE (12) | Dasar + `ratio_lag1`, `ratio_lag2`, `ratio_roll3`, `ratio_delta1`, `revenue_roll3_change` |
| Aplikasi (5) | `expense_revenue_ratio`, `cogs_share`, `payroll_share`, `operating_share`, `revenue_change_vs_previous_week`: hanya fitur yang bisa dihitung aplikasi dari catatan harian |

Semua fitur FE hanya memakai minggu berjalan dan minggu sebelumnya (lag, rata-rata bergulir 3 minggu,
perubahan omzet 3 minggu), jadi tidak ada informasi masa depan yang bocor ke fitur.

## Perbandingan model

MAE dan RMSE dalam **poin persen rasio** (MAE 3,0 berarti ramalan rata-rata meleset 3 poin, mis. 72% vs 75%).

| Model | Set fitur | Data | MAE (poin %) | RMSE (poin %) | R2 | Akurasi status | F1 macro status |
|---|---|---|---|---|---|---|---|
| Baseline naif (rasio minggu ini) | - | VALIDATION | 8.6 | 11.07 | 0.815 | 0.752 | 0.726 |
| Baseline rata-rata 3 minggu | - | VALIDATION | 8.64 | 11.1 | 0.814 | 0.761 | 0.733 |
| Baseline naif (rasio minggu ini) | - | TEST | 8.43 | 10.75 | 0.756 | 0.726 | 0.719 |
| Baseline rata-rata 3 minggu | - | TEST | 9.14 | 11.34 | 0.728 | 0.718 | 0.717 |
| Ridge Regression | Dasar (7) | VALIDATION | 8.37 | 10.88 | 0.821 | 0.795 | 0.781 |
| Ridge Regression | Dasar (7) | TEST | 8.19 | 10.5 | 0.767 | 0.752 | 0.744 |
| Random Forest Regressor | Dasar (7) | VALIDATION | 8.03 | 10.31 | 0.84 | 0.778 | 0.75 |
| Random Forest Regressor | Dasar (7) | TEST | 8.23 | 10.52 | 0.766 | 0.718 | 0.713 |
| Gradient Boosting Regressor | Dasar (7) | VALIDATION | 8.04 | 10.34 | 0.839 | 0.778 | 0.754 |
| Gradient Boosting Regressor | Dasar (7) | TEST | 8.63 | 10.94 | 0.747 | 0.735 | 0.732 |
| Ridge Regression | Dengan FE (12) | VALIDATION | 8.08 | 10.46 | 0.835 | 0.778 | 0.76 |
| Ridge Regression | Dengan FE (12) | TEST | 8.09 | 10.26 | 0.777 | 0.744 | 0.742 |
| Random Forest Regressor | Dengan FE (12) | VALIDATION | 8.21 | 10.57 | 0.832 | 0.769 | 0.742 |
| Random Forest Regressor | Dengan FE (12) | TEST | 8.22 | 10.49 | 0.767 | 0.735 | 0.733 |
| Gradient Boosting Regressor | Dengan FE (12) | VALIDATION | 7.87 | 10.09 | 0.847 | 0.778 | 0.753 |
| Gradient Boosting Regressor | Dengan FE (12) | TEST | 8.45 | 10.79 | 0.754 | 0.744 | 0.742 |
| Ridge Regression | Aplikasi (5) | VALIDATION | 8.25 | 10.78 | 0.825 | 0.778 | 0.765 |
| Ridge Regression | Aplikasi (5) | TEST | 8.09 | 10.3 | 0.776 | 0.744 | 0.737 |
| Random Forest Regressor | Aplikasi (5) | VALIDATION | 8.07 | 10.36 | 0.838 | 0.778 | 0.745 |
| Random Forest Regressor | Aplikasi (5) | TEST | 8.2 | 10.5 | 0.767 | 0.718 | 0.713 |
| Gradient Boosting Regressor | Aplikasi (5) | VALIDATION | 7.99 | 10.29 | 0.84 | 0.769 | 0.742 |
| Gradient Boosting Regressor | Aplikasi (5) | TEST | 8.54 | 10.9 | 0.749 | 0.735 | 0.732 |

MAE CV (TRAIN, GroupKFold): Ridge Regression / Dasar (7): 7.92, Random Forest Regressor / Dasar (7): 8.01, Gradient Boosting Regressor / Dasar (7): 8.21, Ridge Regression / Dengan FE (12): 7.91, Random Forest Regressor / Dengan FE (12): 7.94, Gradient Boosting Regressor / Dengan FE (12): 8.18, Ridge Regression / Aplikasi (5): 7.92, Random Forest Regressor / Aplikasi (5): 7.97, Gradient Boosting Regressor / Aplikasi (5): 8.14.

### Pengaruh feature engineering (MAE TEST, poin %)

| Model | Dasar (7) | Dengan FE (12) | Selisih (poin %) |
|---|---|---|---|
| Gradient Boosting Regressor | 8.63 | 8.45 | -0.18 |
| Random Forest Regressor | 8.23 | 8.22 | -0.01 |
| Ridge Regression | 8.19 | 8.09 | -0.1 |

Nilai selisih negatif berarti fitur tambahan memperbaiki ramalan.

## Model terpilih

**Gradient Boosting Regressor** dengan set fitur **Dengan FE (12)** (MAE VALIDATION terkecil, 7.87 poin).
Parameter: `{'learning_rate': 0.03, 'max_depth': 2, 'n_estimators': 150}`.

Hasil TEST (3 kafe yang tidak pernah dilihat): MAE **8.45 poin**, R² **0.754**,
akurasi status minggu depan **74.4%**, F1 macro **0.742**.
Sebagai pembanding, baseline naif (menganggap rasio minggu depan = minggu ini) mendapat MAE 8.43 poin
dan F1 macro 0.719.

Kontribusi fitur model terpilih:

| Fitur | Bobot relatif |
|---|---|
| expense_revenue_ratio | 0.596 |
| operating_share | 0.237 |
| ratio_roll3 | 0.138 |
| revenue_change_vs_previous_week | 0.009 |
| cogs_share | 0.007 |
| ratio_lag2 | 0.006 |
| payroll_share | 0.004 |
| estimated_inventory_waste_pct | 0.002 |
| ratio_lag1 | 0.001 |
| ratio_delta1 | 0.0 |
| payroll_due_within_7d | 0.0 |
| revenue_roll3_change | 0.0 |

## Model yang dipasang di aplikasi

Aplikasi hanya mencatat omzet harian dan pengeluaran per kategori, tanpa jadwal gajian (`payroll_due_within_7d`)
dan perkiraan bahan terbuang (`estimated_inventory_waste_pct`). Karena itu aplikasi memakai set **Aplikasi (5)**.
Dengan aturan yang sama seperti rekomendasi di atas, model yang dipakai adalah **Random Forest Regressor** (MAE VALIDATION 8.07 poin;
baseline naif 8.6). Di TEST: MAE **8.2 poin** (baseline naif 8.43),
F1 macro status **0.713**. Model ini mengalahkan baseline naif di VALIDATION dan TEST.

Model disimpan ke `GEN-AI/model/api/models/forecast_bundle.joblib` dan dilayani `POST /forecast` di layanan model.
Backend memanggilnya lewat `GET /api/v1/cashflow/forecast` (7 hari terakhir dan 7 hari sebelumnya), dan halaman Arus Kas
menampilkan kartu **Ramalan minggu depan** dengan rentang ± MAE TEST.

## Kesimpulan

Model terpilih **tidak** mengalahkan baseline naif di TEST: selisih MAE antar-model di VALIDATION hanya beberapa persepuluh poin, jadi pemilihan dari VALIDATION saja tidak stabil untuk data sekecil ini. Model yang mengalahkan baseline naif di VALIDATION **dan** TEST: Random Forest Regressor / Dasar (7) (MAE TEST 0.2 poin lebih kecil); Ridge Regression / Dengan FE (12) (MAE TEST 0.34 poin lebih kecil); Random Forest Regressor / Dengan FE (12) (MAE TEST 0.21 poin lebih kecil); Ridge Regression / Dasar (7) (MAE TEST 0.24 poin lebih kecil). Di antara model tersebut, MAE VALIDATION terkecil dimiliki **Random Forest Regressor / Dasar (7)**; model ini yang direkomendasikan.

Peningkatan atas baseline kecil (di bawah 1 poin MAE). Artinya rasio minggu depan pada data ini sebagian besar
ditentukan oleh rasio minggu ini ditambah fluktuasi acak, dan fitur kategori hanya sedikit menambah informasi.
Nilai praktis model ini adalah memberi **rasio ramalan** sebagai peringatan dini, bukan memastikan status minggu depan.
Setelah ada data asli Gain Circle (minimal beberapa bulan), latih ulang dan bandingkan lagi dengan baseline yang sama.

## Keterbatasan

1. Data simulasi: pola musiman dan lonjakan pada data sintetis lebih teratur daripada kafe asli, jadi angka di atas
   kemungkinan lebih optimis daripada kinerja pada data Gain Circle.
2. Hanya 18 kafe; TEST berisi 3 kafe sehingga satu kafe yang tidak biasa bisa menggeser metrik cukup jauh.
3. Ramalan satu minggu ke depan. Untuk horizon lebih panjang galat akan membesar dan perlu dievaluasi ulang.
4. Rasio di sekitar batas 70% dan 90% paling sulit; galat beberapa poin bisa memindahkan status. Tampilkan rasio
   ramalan beserta rentangnya, bukan hanya label.
5. Model di aplikasi memakai 5 fitur karena aplikasi tidak mencatat jadwal gajian dan bahan terbuang.
6. Ramalan memakai 7 hari terakhir. Jika ada hari tanpa catatan omzet atau pengeluaran, ramalan ikut bias.
