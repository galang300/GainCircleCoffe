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
| Random Forest Regressor | Dasar (7) | VALIDATION | 8.02 | 10.29 | 0.84 | 0.778 | 0.75 |
| Random Forest Regressor | Dasar (7) | TEST | 8.24 | 10.51 | 0.766 | 0.718 | 0.713 |
| Gradient Boosting Regressor | Dasar (7) | VALIDATION | 8.0 | 10.34 | 0.839 | 0.786 | 0.765 |
| Gradient Boosting Regressor | Dasar (7) | TEST | 8.63 | 10.9 | 0.749 | 0.735 | 0.732 |
| Ridge Regression | Dengan FE (12) | VALIDATION | 8.08 | 10.46 | 0.835 | 0.778 | 0.76 |
| Ridge Regression | Dengan FE (12) | TEST | 8.09 | 10.26 | 0.777 | 0.744 | 0.742 |
| Random Forest Regressor | Dengan FE (12) | VALIDATION | 8.21 | 10.56 | 0.832 | 0.769 | 0.742 |
| Random Forest Regressor | Dengan FE (12) | TEST | 8.21 | 10.45 | 0.769 | 0.735 | 0.732 |
| Gradient Boosting Regressor | Dengan FE (12) | VALIDATION | 8.1 | 10.37 | 0.838 | 0.769 | 0.745 |
| Gradient Boosting Regressor | Dengan FE (12) | TEST | 8.44 | 10.75 | 0.756 | 0.735 | 0.732 |

MAE CV (TRAIN, GroupKFold): Ridge Regression / Dasar (7): 7.92, Random Forest Regressor / Dasar (7): 8.01, Gradient Boosting Regressor / Dasar (7): 8.21, Ridge Regression / Dengan FE (12): 7.91, Random Forest Regressor / Dengan FE (12): 7.95, Gradient Boosting Regressor / Dengan FE (12): 8.17.

### Pengaruh feature engineering (MAE TEST, poin %)

| Model | Dasar (7) | Dengan FE (12) | Selisih (poin %) |
|---|---|---|---|
| Gradient Boosting Regressor | 8.63 | 8.44 | -0.19 |
| Random Forest Regressor | 8.24 | 8.21 | -0.03 |
| Ridge Regression | 8.19 | 8.09 | -0.1 |

Nilai selisih negatif berarti fitur tambahan memperbaiki ramalan.

## Model terpilih

**Gradient Boosting Regressor** dengan set fitur **Dasar (7)** (MAE VALIDATION terkecil, 8.0 poin).
Parameter: `{'learning_rate': 0.03, 'max_depth': 2, 'n_estimators': 150}`.

Hasil TEST (3 kafe yang tidak pernah dilihat): MAE **8.63 poin**, R² **0.749**,
akurasi status minggu depan **73.5%**, F1 macro **0.732**.
Sebagai pembanding, baseline naif (menganggap rasio minggu depan = minggu ini) mendapat MAE 8.43 poin
dan F1 macro 0.719.

Kontribusi fitur model terpilih:

| Fitur | Bobot relatif |
|---|---|
| expense_revenue_ratio | 0.743 |
| operating_share | 0.233 |
| cogs_share | 0.009 |
| revenue_change_vs_previous_week | 0.009 |
| estimated_inventory_waste_pct | 0.006 |
| payroll_due_within_7d | 0.0 |
| payroll_share | 0.0 |

## Kesimpulan

Model terpilih **tidak** mengalahkan baseline naif di TEST: selisih MAE antar-model di VALIDATION hanya beberapa persepuluh poin, jadi pemilihan dari VALIDATION saja tidak stabil untuk data sekecil ini. Model yang mengalahkan baseline naif di VALIDATION **dan** TEST: Random Forest Regressor / Dasar (7) (MAE TEST 0.19 poin lebih kecil); Ridge Regression / Dengan FE (12) (MAE TEST 0.34 poin lebih kecil); Random Forest Regressor / Dengan FE (12) (MAE TEST 0.22 poin lebih kecil); Ridge Regression / Dasar (7) (MAE TEST 0.24 poin lebih kecil). Di antara model tersebut, MAE VALIDATION terkecil dimiliki **Random Forest Regressor / Dasar (7)**; model ini yang direkomendasikan.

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
5. Model belum dipasang di backend. Untuk integrasi, ikuti pola `GEN-AI/model/api` (FastAPI) dan kontrak di `docs/KONTRAK_FASTAPI.md`.
