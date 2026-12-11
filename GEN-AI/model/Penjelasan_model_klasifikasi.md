# Model Klasifikasi Status Kas Gain Circle Coffee

Model machine learning yang mengklasifikasikan **status kas periode 7 hari** menjadi `SEHAT`, `WASPADA`, atau `KRITIS` dari omzet dan pengeluaran per kategori, lalu menunjukkan **kategori pengeluaran yang paling memengaruhi** status tersebut. Model disajikan melalui **REST API FastAPI** dengan dokumentasi Swagger.

> ⚠️ Data latih **sintetis** (`SIMULATED_DEMO_NOT_GAINCIRCLE`); ambang label 70/90 **sudah disetujui owner** (11 Desember 2026), sedangkan kolom `label_owner_approved = NO` di dataset tetap karena dataset dibuat sebelum persetujuan. Hasil di bawah menunjukkan kelayakan pipeline, belum akurasi pada keuangan Gain Circle Coffee.

---

## 1. Permasalahan

Pencatatan pengeluaran Gain Circle Coffee masih manual, sehingga owner sulit mengetahui kapan biaya operasional mulai tidak wajar dibanding omzet dan **kategori mana** yang menjadi penyebabnya.

**Pertanyaan yang dijawab model** (Project Plan bagian B, "Model Klasifikasi Kesehatan Kas"):
> Dari omzet dan pengeluaran per kategori dalam 7 hari, bagaimana status kas usaha, dan kategori pengeluaran apa yang paling memengaruhinya?

**Jenis tugas:** klasifikasi multikelas (3 kelas). **Metrik utama:** F1 macro, target ≥ 0,85 pada data uji.

| Kelas | Aturan label (rasio pengeluaran ÷ omzet, disetujui owner) |
|---|---|
| `SEHAT` | ≤ 0,70 |
| `WASPADA` | 0,70 – 0,90 |
| `KRITIS` | > 0,90 |

---

## 2. Data

| Item | Sumber |
|---|---|
| `data/data_model_sintetis.csv` | Disediakan tim Data Science proyek |
| Pola pendapatan, struktur biaya, *inventory waste* | Simulasi bisnis dengan *seed* tetap (lihat kolom `source_data_description`) |

- **774 baris**: 18 kafe simulasi × 43 minggu, 3 profil (`STABLE_LOW_COST`, `BORDERLINE`, `STRESSED`).
- **Split bawaan** (`split_group`) memisahkan data **per kafe**: 12 kafe train (516 baris), 3 kafe validation (129), 3 kafe test (129). Setiap split berisi satu kafe dari tiap profil.
- **Target:** `status_current_week`. Telah diverifikasi 100% sesuai aturan 70/90 dari komponen biaya minggu yang sama.

### Mengapa bukan target `target_next_week_status`?
Dataset juga menyediakan status **minggu depan**. Target ini sudah dieksperimenkan (lihat lampiran notebook):

| Pendekatan (status minggu depan) | F1 macro test |
|---|---|
| Baseline tanpa ML: "minggu depan = minggu ini" | 0,736 |
| Logistic Regression | 0,696 |

Tidak ada model yang mengalahkan baseline tanpa ML, karena perubahan rasio dari minggu ke minggu di data simulasi hampir acak. Karena Project Plan meminta klasifikasi status kas dari fitur pengeluaran beserta faktor penyebabnya, target status periode berjalan yang dipakai.

---

## 3. Preprocessing & Feature Engineering

| No | Tahap | Detail |
|---|---|---|
| 1 | Cek kualitas data | 0 missing value, 0 duplikat. `expense = cogs + payroll + operating` cocok 100%. |
| 2 | Outlier | **Tidak dihapus.** Nilai ekstrem (mis. minggu gajian) adalah kejadian bisnis yang nyata, dan penghapusan akan mengubah ukuran split bawaan. |
| 3 | Feature engineering | Proporsi tiap kategori terhadap omzet: `cogs_share` (bahan baku), `payroll_share` (gaji), `operating_share` (operasional), ditambah nominal 7 hari per kategori dan omzet. Total 7 fitur, semuanya dapat dihitung dari 4 angka input aplikasi. |
| 4 | Fitur yang tidak dipakai | `expense_revenue_ratio` & margin (rumus label itu sendiri, sehingga faktor per kategori tidak terbaca), `status_current_week` (target), ID, tanggal, metadata. |
| 5 | Imputasi & scaling | `SimpleImputer(median)` + `StandardScaler` di dalam `Pipeline`, sehingga di-fit ulang di setiap fold CV hanya dari data latih. |
| 6 | Cross-validation | `GroupKFold(4)` per `scenario_id`: fold validasi selalu berisi kafe yang tidak dilihat saat latih, sama seperti split test. |

### Pengaruh Feature Engineering (`*_share`)

Eksperimen ablasi (`data-science/scripts/evaluasi_feature_engineering.py`) membandingkan performa model dengan **4 fitur nominal mentah** (`revenue_7d_idr`, `cogs_7d_idr`, `payroll_7d_idr`, `operating_7d_idr`) melawan **7 fitur setelah penambahan proporsi kategori terhadap omzet** (`cogs_share`, `payroll_share`, `operating_share`) pada split kafe dan `GroupKFold(4)` yang sama:

| Set Fitur | Model | CV F1 (mean ± std) | Val F1 macro | Test F1 macro | Test Accuracy |
|---|---|---:|---:|---:|---:|
| Tanpa FE (4 fitur nominal) | Logistic Regression | 0,9295 ± 0,0211 | 0,9282 | 0,9205 | 0,9225 |
| Tanpa FE (4 fitur nominal) | Random Forest | 0,8296 ± 0,0486 | 0,8359 | 0,8480 | 0,8527 |
| Tanpa FE (4 fitur nominal) | XGBoost | 0,8456 ± 0,0396 | 0,8599 | 0,8715 | 0,8760 |
| **Dengan FE (7 fitur: + `*_share`)** | **Logistic Regression** | **0,9653 ± 0,0165** | **0,9654** | **0,9446** | **0,9457** |
| Dengan FE (7 fitur: + `*_share`) | Random Forest | 0,9064 ± 0,0229 | 0,8631 | 0,8801 | 0,8837 |
| Dengan FE (7 fitur: + `*_share`) | XGBoost | 0,9610 ± 0,0190 | 0,9129 | 0,9374 | 0,9380 |

**Pengaruh feature engineering:** Penambahan fitur proporsi (`cogs_share`, `payroll_share`, `operating_share`) meningkatkan kinerja seluruh model pada *validation* dan *unseen test* (**+0,0241** Test F1 pada Logistic Regression, **+0,0321** pada Random Forest, dan **+0,0659** pada XGBoost) serta menurunkan standar deviasi CV, karena fitur rasio menormalkan perbedaan skala omzet antarkafe.

---

## 4. Keseimbangan Kelas

| Kelas | Train | Validation | Test |
|---|---|---|---|
| SEHAT | 177 | 50 | 48 |
| WASPADA | 146 | 31 | 43 |
| KRITIS | 193 | 48 | 38 |

Rasio kelas terbanyak : tersedikit di train = **1,32** (ketimpangan ringan). Ditangani dengan **class weight** (`class_weight='balanced'`, atau `sample_weight` untuk XGBoost) tanpa membuat data sintetis baru. Oversampling/undersampling sempat dicoba pada eksperimen awal dan tidak memberi perbedaan berarti.

---

## 5. Perbandingan Model

Semua model memakai fitur, preprocessing, dan metrik yang sama. Pemilihan model berdasarkan **F1 macro validation** (bukan test).

| Model | CV F1 (mean ± std) | Val F1 macro | Val F1 kelas terendah |
|---|---|---|---|
| **Logistic Regression** ✅ | **0,965 ± 0,017** | **0,965** | **0,938** |
| XGBoost | 0,961 ± 0,019 | 0,913 | 0,844 |
| XGBoost (Tuned) | 0,961 ± 0,020 | 0,913 | 0,844 |
| Random Forest (Tuned) | 0,909 ± 0,020 | 0,889 | 0,812 |
| Random Forest | 0,906 ± 0,023 | 0,863 | 0,765 |

**Pengaruh tuning (GridSearchCV + GroupKFold):** Random Forest naik +0,002 CV / +0,026 Val; XGBoost tidak berubah. Pola datanya sederhana (status ditentukan oleh jumlah proporsi biaya), sehingga model default sudah menangkapnya.

### Hasil data uji (129 baris, 3 kafe yang belum pernah dilihat)

| Model | Accuracy | Balanced Acc | F1 macro | F1 SEHAT | F1 WASPADA | F1 KRITIS |
|---|---|---|---|---|---|---|
| **Logistic Regression** | 0,946 | 0,942 | **0,945** | 0,970 | 0,920 | 0,944 |
| XGBoost (Tuned) | 0,946 | 0,945 | 0,946 | 0,968 | 0,923 | 0,946 |
| Random Forest (Tuned) | 0,891 | 0,888 | 0,889 | 0,949 | 0,837 | 0,880 |

**Confusion matrix Logistic Regression (test):**

| Aktual \ Prediksi | SEHAT | WASPADA | KRITIS |
|---|---|---|---|
| SEHAT (48) | **48** | 0 | 0 |
| WASPADA (43) | 3 | **40** | 0 |
| KRITIS (38) | 0 | 4 | **34** |

Ketujuh kesalahan memiliki rasio yang hanya berjarak 0,003–0,032 dari ambang 0,70/0,90. Tidak ada kesalahan SEHAT ↔ KRITIS. Akurasi per kafe: 1,000 / 0,930 / 0,907.

### Uji skenario (Project Plan bagian F)

| Skenario | Rasio | Seharusnya | LogReg | XGBoost | Random Forest | Faktor utama (LogReg) |
|---|---|---|---|---|---|---|
| Pengeluaran normal | 0,47 | SEHAT | ✅ | ✅ | ✅ | Operasional (rendah) |
| Lonjakan bahan baku | 0,80 | WASPADA | ✅ | ✅ | ❌ | Bahan baku |
| Lonjakan gaji | 0,84 | WASPADA | ✅ | ❌ | ❌ | Gaji & upah |
| Pengeluaran > pemasukan | 1,13 | KRITIS | ✅ | ❌ | ❌ | Gaji & upah |

### Alasan pemilihan: Logistic Regression
1. F1 validation tertinggi (0,965), F1 kelas terendah tertinggi (0,938), dan CV paling stabil (std 0,017).
2. **Satu-satunya model yang lolos keempat skenario uji.** Model pohon tidak bisa menebak di luar rentang data latih: di data sintetis, proporsi gaji hanya 12–17% dan rasio jarang di atas 1, sehingga lonjakan gaji tidak dikenali.
3. Faktor penyebab mudah dijelaskan: kontribusi = (koef KRITIS − koef SEHAT) × nilai terstandardisasi, setara SHAP untuk model linear. Logistic Regression tercantum di Project Plan (bagian D) sebagai pengganti XGBoost/Random Forest.

---

## 6. Keterbatasan

- Label adalah rumus dari komponen biaya, sehingga model pada dasarnya **mempelajari kembali aturan 70/90**. Nilai tambahnya ada pada penjelasan kategori penyebab dan konsistensi status, bukan peramalan.
- Data sintetis dengan variasi kategori terbatas (proporsi gaji hampir konstan 12–17%). Perlu divalidasi ulang dengan data agregat owner.
- Kesalahan cenderung ke status yang lebih ringan saat rasio tepat di dekat ambang. API memberi peringatan jika rasio berjarak ≤ 3 poin dari ambang.
- Prediksi status **minggu depan** belum layak dengan data ini (lihat bagian 2). Sebagai gantinya, rasio minggu depan diramal dengan model regresi terpisah (`POST /forecast`, lihat bagian 7).
- **Temuan uji demo (11 Desember 2026):** pada rasio 93% (omzet Rp30 jt, pengeluaran Rp28 jt) model menilai **WASPADA** dengan keyakinan hampir 100%, padahal aturan menyatakan KRITIS. Dicek dengan tiga komposisi kategori (lonjakan ke gaji, bahan baku, atau operasional), hasilnya sama. Data latih sintetis jarang berisi rasio 90–100% dengan omzet sebesar ini, sehingga batas keputusan model bergeser ke atas. API sudah memberi `rule_status` dan peringatan selisih; sejak PR #18 backend memakai **ambang owner sebagai batas bawah**: model boleh menilai lebih parah, tidak boleh lebih ringan. Saat ambang yang menentukan, aplikasi menulis "Status mengikuti ambang yang disetujui owner; model menilai Waspada" dan keyakinan model tidak ditampilkan sebagai keyakinan status. Model dilatih ulang setelah data riil owner tersedia.

---

## 7. REST API (FastAPI)

### Struktur folder
```
GEN-AI/model/
├── Penjelasan_model_klasifikasi.md     # dokumen ini
├── data/data_model_sintetis.csv
├── notebooks/
│   └── Model_Status_Kas_Sesuai_Project_Plan.ipynb   # EDA, preprocessing, pelatihan, evaluasi, ekspor model
├── scripts/tambah_metadata_model.py   # isi model_version + metrik data uji + versi library ke bundle
└── api/
    ├── app/
    │   ├── main.py        # endpoint, error handler, Swagger
    │   ├── schemas.py     # skema request/response (validasi + dokumentasi)
    │   └── service.py     # muat model, hitung fitur, prediksi, faktor penyebab
    ├── models/model_bundle.joblib   # pipeline (preprocessing + model) hasil notebook
    ├── tests/test_api.py  # 19 uji: skenario Project Plan, BELUM_ADA_DATA, input salah, batch
    ├── requirements.txt   # scikit-learn & numpy dikunci ke versi saat model disimpan
    ├── Dockerfile
    ├── Procfile
    ├── pytest.ini
    └── .env.example
```

### Menjalankan
```bash
cd GEN-AI/model/api
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000   # Swagger: http://localhost:8000/docs
pytest                                      # jalankan pengujian
```

### Endpoint
| Method | Endpoint | Fungsi |
|---|---|---|
| GET | `/health` | Cek model termuat |
| GET | `/model/info` | Nama & versi model, fitur, ambang, metrik test, versi library |
| POST | `/predict` | Klasifikasi satu periode |
| POST | `/predict/batch` | Klasifikasi banyak periode (maks. 1000) |
| POST | `/forecast` | Ramalan rasio pengeluaran/omzet minggu depan (Random Forest Regressor, `models/forecast_bundle.joblib`; detail di `data-science/reports/forecasting_rasio.md`) |
| GET | `/docs` | Swagger UI (OpenAPI) |

### Request `POST /predict`
```json
{
  "period_start": "2026-11-16",
  "period_end": "2026-11-22",
  "is_period_complete": true,
  "source_type": "synthetic_demo",
  "revenue_7d_idr": 11000000,
  "cogs_7d_idr": 6000000,
  "payroll_7d_idr": 1500000,
  "operating_7d_idr": 1300000
}
```
Pemetaan 6 kategori aplikasi: `Bahan baku` → `cogs_7d_idr`; `Gaji & upah` → `payroll_7d_idr`; `Sewa & utilitas` + `Marketing & event` + `Peralatan & perawatan` + `Lainnya` → `operating_7d_idr`.

### Response `200`
```json
{
  "status": "WASPADA",
  "status_basis": "MODEL_CLASSIFIER_PROVISIONAL_70_90",
  "confidence": 0.9952,
  "probabilities": {"SEHAT": 0.0034, "WASPADA": 0.9952, "KRITIS": 0.0014},
  "ratio": 0.8,
  "rule_status": "WASPADA",
  "main_factor": "Bahan baku",
  "factors": [
    {"category": "Bahan baku", "value": 22.7721},
    {"category": "Gaji & upah", "value": -0.1242},
    {"category": "Omzet", "value": -2.4555},
    {"category": "Operasional", "value": -19.6438}
  ],
  "top_category": {"name": "Bahan baku", "share": 0.6818},
  "expense_breakdown": [
    {"category": "Bahan baku", "amount_idr": 6000000.0, "share_of_revenue": 0.5455},
    {"category": "Gaji & upah", "amount_idr": 1500000.0, "share_of_revenue": 0.1364},
    {"category": "Operasional", "amount_idr": 1300000.0, "share_of_revenue": 0.1182}
  ],
  "derived_features": {"expense_7d_idr": 8800000.0, "expense_revenue_ratio": 0.8, "net_operating_margin_proxy_idr": 2200000.0},
  "assessment_period": "2026-11-16/2026-11-22",
  "source_type": "synthetic_demo",
  "model_version": "status-kas-20261206",
  "is_production_validated": false,
  "warnings": []
}
```
`factors`: positif = mendorong ke arah KRITIS, negatif = ke arah SEHAT. Dipakai untuk `GET /cashflow/shap` di Express.

### Data belum cukup (`200`, sesuai kontrak data tim DS)
```json
{"status": "BELUM_ADA_DATA", "reason": "revenue_zero_needs_owner_rule", "assessment_period": null, "model_version": "status-kas-20261206"}
```
| `reason` | Kondisi |
|---|---|
| `missing_revenue_or_expense` | Omzet tidak dikirim, atau semua pengeluaran 0 |
| `revenue_zero_needs_owner_rule` | Omzet = 0 / hari tutup (perlu aturan owner, tidak otomatis KRITIS) |
| `period_incomplete` | `is_period_complete = false` |

### Error
| HTTP | `error.code` | Kondisi |
|---|---|---|
| 422 | `VALIDATION` | Field wajib hilang, angka negatif, string, atau boolean |
| 401 | `UNAUTHORIZED` | `INTERNAL_API_KEY` diset dan header `X-Internal-Service-Key` salah |
| 503 | `MODEL_UNAVAILABLE` | File model tidak termuat |

Format: `{"success": false, "error": {"code": "...", "message": "...", "fields": {...}}}`, sama dengan layanan asisten.

### Metadata model
`model_bundle.joblib` menyimpan `model_version`, `metrics` (data uji: F1 macro 0,945, akurasi, F1 per kelas, confusion matrix), dan `versions`. Semuanya tampil di `GET /model/info`, dan F1 ditampilkan di dashboard owner. Bila model diekspor ulang dari notebook, sel ekspor sudah menyertakan metadata ini. Untuk bundle lama, jalankan `api/.venv/bin/python scripts/tambah_metadata_model.py` (pipeline tidak dilatih ulang).

### Deploy
Image Docker (`api/Dockerfile`) dan langkah deploy online ada di [`../DEPLOY.md`](../DEPLOY.md). Tanpa Docker: root directory `GEN-AI/model/api`, build `pip install -r requirements.txt`, start sesuai `Procfile`.

---

## 8. Library

| Library | Kegunaan | Sumber |
|---|---|---|
| pandas, NumPy | Manipulasi data | https://pandas.pydata.org, https://numpy.org |
| scikit-learn | Preprocessing, model, CV, tuning, evaluasi | https://scikit-learn.org |
| XGBoost | Model pembanding + TreeSHAP bawaan | https://xgboost.readthedocs.io |
| Matplotlib, seaborn | Visualisasi | https://matplotlib.org, https://seaborn.pydata.org |
| joblib | Simpan/muat model | https://joblib.readthedocs.io |
| FastAPI, Pydantic, Uvicorn | REST API + Swagger | https://fastapi.tiangolo.com |
| pytest, httpx | Pengujian API | https://pytest.org |