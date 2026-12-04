# Prediksi Status Kesehatan Keuangan Mingguan Usaha F&B

Model machine learning yang memprediksi **status kesehatan keuangan sebuah usaha minggu depan** (`SEHAT`, `WASPADA`, atau `KRITIS`) dari data keuangan minggu ini. Model ini disajikan melalui **REST API Flask** sehingga bisa dipanggil langsung oleh back-end aplikasi.

---

## 1. Permasalahan

Pelaku usaha kecil seperti kafe dan warung makan sering baru sadar keuangannya bermasalah ketika biaya sudah melebihi pendapatan. Saat itu, ruang untuk bertindak (menekan biaya, mengatur stok, menunda pengeluaran) sudah sempit.

**Pertanyaan yang dijawab model:**
> Berdasarkan pendapatan dan biaya minggu ini, bagaimana kondisi keuangan usaha **minggu depan**?

Model bekerja sebagai **sistem peringatan dini (early warning)**. Pemilik usaha mendapat sinyal satu minggu lebih awal sehingga punya waktu untuk mengambil tindakan sebelum kondisinya menjadi kritis.

**Jenis tugas:** klasifikasi multikelas (3 kelas).

| Kelas | Arti | Aturan label (rasio biaya ÷ pendapatan minggu depan) |
|---|---|---|
| `SEHAT` | Biaya terkendali, margin aman | < 0,70 |
| `WASPADA` | Margin menipis, perlu perhatian | 0,70 – 0,90 |
| `KRITIS` | Biaya mendekati atau melebihi pendapatan | > 0,90 |

Aturan ini tercatat di kolom `target_definition` (`NEXT_WEEK_PROVISIONAL_70_90`) dan sudah diverifikasi cocok 100% dengan data. Jadi, model sebenarnya **memperkirakan kategori rasio biaya minggu depan** dari kondisi minggu ini.

---

## 2. Data

### 2.1 Sumber data
| Item | Sumber |
|---|---|
| Dataset `data_model_sintetis.csv` | Disediakan oleh **tim Data Science** proyek |
| Pola pendapatan | Pola pendapatan kedai kopi (*coffee revenue pattern*) |
| Struktur biaya | Rasio biaya restoran dari sumber eksternal (*external restaurant cost ratio*) |
| Persentase bahan terbuang | Estimasi *inventory waste* |
| Pembentukan data mingguan | Simulasi bisnis dengan *seed* tetap (*seeded business simulation*) |

Keterangan sumber di atas diambil dari kolom `source_data_description` pada dataset.

> ⚠️ **Data ini sintetis.** Kolom `data_origin` bernilai `SIMULATED_DEMO_NOT_GAINCIRCLE`, `label_owner_approved` bernilai `NO`, dan kolom `caution` menyebutkan bahwa data dibuat untuk pengembangan pipeline, bukan kondisi keuangan pemilik usaha yang sudah diverifikasi. Hasil model menunjukkan kelayakan pendekatan, belum performa pada data usaha nyata.

### 2.2 Gambaran data
- **774 baris**: 18 skenario usaha × 43 minggu (5 Januari – 26 Oktober 2026).
- **3 profil skenario** dengan 6 usaha masing-masing: `STABLE_LOW_COST`, `BORDERLINE`, `STRESSED`.
- **23 kolom**: angka keuangan mingguan (pendapatan, COGS, gaji, biaya operasional, dan turunannya), status minggu ini, target status minggu depan, penanda pembagian data, serta kolom metadata.
- **Pembagian data bawaan** (`split_group`): TRAIN, VALIDATION, dan TEST. Pembagian ini dipakai apa adanya, bukan dibagi acak, karena data berbentuk deret waktu. Pembagian acak berisiko membocorkan informasi masa depan ke data latih.
- **Distribusi target awal:** SEHAT 274 (35,4%), WASPADA 222 (28,7%), KRITIS 278 (35,9%). Data cukup seimbang.

---

## 3. Tahapan Preprocessing

| No | Tahap | Detail |
|---|---|---|
| 1 | Cek tipe data & missing value | Kolom teks sudah bertipe `object`, tidak ada missing value. |
| 2 | Penanganan outlier | Metode IQR (di luar Q1 − 1,5·IQR atau Q3 + 1,5·IQR). Outlier ≤ 1,42% per kolom. Sebanyak **21 baris (2,71%)** dihapus, sehingga tersisa **753 baris**. Distribusi target setelahnya: SEHAT 35,86%, WASPADA 28,15%, KRITIS 35,99%. |
| 3 | Pembuangan kolom tidak informatif | `scenario_id` (ID), `week_start` (tanggal), `split_group` (penanda split), dan kolom metadata bernilai konstan (`currency`, `data_origin`, `target_definition`, `source_data_description`, `label_owner_approved`, `caution`). |
| 4 | Seleksi fitur | Korelasi Spearman terhadap target (di-*encode* SEHAT=0, WASPADA=1, KRITIS=2). Dipilih 4 fitur dengan \|r\| > 0,7 (lihat tabel di bawah). |
| 5 | Pembagian data | Mengikuti `split_group`: **501 train, 125 validation, 127 test**. |
| 6 | Imputasi | Median untuk fitur numerik, modus untuk fitur kategorikal (sebagai pengaman di produksi). |
| 7 | Scaling | `StandardScaler` untuk 3 fitur numerik, karena skalanya sangat berbeda (rasio 0–1,3 vs rupiah jutaan). |
| 8 | Encoding | `OneHotEncoder` untuk `status_current_week`, menghasilkan 3 kolom biner. Total input model: **6 kolom**. |
| 9 | Penyeimbangan kelas | `SMOTE` di dalam `imblearn.Pipeline`, sehingga hanya aktif pada data latih di setiap fold dan tidak bocor ke data validasi. |

Tahap 6–8 dibungkus dalam satu `ColumnTransformer`. *Fit* hanya dilakukan pada data train, lalu hasilnya dipakai untuk *transform* data validation dan test.

**Fitur terpilih:**

| Fitur | Korelasi Spearman | Makna |
|---|---|---|
| `expense_revenue_ratio` | 0,844 | Total biaya ÷ pendapatan minggu ini |
| `net_operating_margin_proxy_idr` | −0,825 | Pendapatan − total biaya (Rp) |
| `status_current_week` | 0,817 | Status minggu ini (SEHAT/WASPADA/KRITIS) |
| `operating_7d_idr` | 0,721 | Biaya operasional 7 hari (Rp) |

Fitur dengan korelasi lemah (|r| < 0,2) tidak dipakai, misalnya `revenue_7d_idr`, `payroll_7d_idr`, `cogs_7d_idr`, `week_of_year`, `payroll_due_within_7d`, `estimated_inventory_waste_pct`, dan `revenue_change_vs_previous_week`. Hasil ini menunjukkan bahwa **rasio dan selisih** antara biaya dan pendapatan lebih menentukan daripada nilai absolutnya.

---

## 4. Perbandingan Model

Tujuh algoritma dilatih dengan konfigurasi default (baseline). Tiga di antaranya kemudian di-*tuning* dengan `GridSearchCV` (10-fold, `scoring='f1_macro'`). Semua model dievaluasi dengan **metrik yang sama** pada **test set (127 data)**.

**Metrik utama: F1-score macro.** Metrik ini merata-ratakan F1 ketiga kelas dengan bobot setara, sehingga kelas WASPADA yang paling sedikit tetap dinilai adil. Metrik pendukung adalah **recall KRITIS**, karena melewatkan usaha yang akan kritis adalah kesalahan paling merugikan.

| Peringkat | Model | Konfigurasi | F1 macro | Akurasi | Recall KRITIS | Recall WASPADA |
|---|---|---|---|---|---|---|
| 1 | SVM | Baseline | **0,739** | **0,748** | 0,694 | 0,643 |
| 2 | Logistic Regression | Baseline | 0,735 | 0,740 | 0,694 | **0,667** |
| 3 | **Random Forest** | **Tuned** ✅ | 0,735 | 0,740 | **0,722** | 0,643 |
| 4 | KNN | Tuned | 0,732 | 0,740 | **0,722** | 0,619 |
| 5 | KNN | Baseline | 0,729 | 0,732 | 0,694 | **0,667** |
| 6 | Random Forest | Baseline | 0,720 | 0,724 | **0,722** | 0,619 |
| 7 | XGBoost | Tuned | 0,688 | 0,701 | **0,722** | 0,500 |
| 8 | XGBoost | Baseline | 0,672 | 0,685 | **0,722** | 0,476 |
| 9 | Naive Bayes | Baseline | 0,652 | 0,677 | 0,694 | 0,381 |
| 10 | Decision Tree | Baseline | 0,647 | 0,661 | **0,722** | 0,429 |

**Pengaruh tuning:** Random Forest naik +0,015 (0,720 → 0,735), XGBoost +0,016 (0,672 → 0,688), dan KNN +0,003 (0,729 → 0,732).

### Alasan pemilihan model: Random Forest (Tuned)

1. **Performanya setara dengan model teratas.** Empat model teratas hanya berselisih maksimal 0,007 F1 macro, atau sekitar satu prediksi pada 127 data. Selisih sebesar ini tidak bermakna. Random Forest (Tuned) adalah model tuned dengan F1 tertinggi.
2. **Recall KRITIS paling tinggi di antara model teratas** (72,2%, dibanding 69,4% pada SVM dan Logistic Regression). Untuk sistem peringatan dini, mendeteksi usaha yang akan kritis lebih penting daripada selisih akurasi yang sangat kecil.
3. **Mudah dijelaskan.** Random Forest menyediakan *feature importance*, sehingga faktor yang paling memengaruhi prediksi bisa ditunjukkan kepada pengguna.
4. **Kesalahan berbahaya sangat jarang.** Hanya 1 dari 36 usaha KRITIS yang diprediksi SEHAT. Kesalahan yang paling sering adalah WASPADA ↔ KRITIS (kelas yang bersebelahan), dan kesalahan ke arah KRITIS bersifat konservatif.

**Confusion matrix Random Forest (Tuned), test set:**

| Aktual \ Prediksi | SEHAT | WASPADA | KRITIS |
|---|---|---|---|
| **SEHAT** (49) | **41** | 8 | 0 |
| **WASPADA** (42) | 4 | **27** | 11 |
| **KRITIS** (36) | 1 | 9 | **26** |

**Temuan lain:**
- Model sederhana (SVM, Logistic Regression, KNN) bekerja sebaik model *ensemble*. Ini menandakan hubungan antara fitur dan target cukup sederhana, sesuai dengan definisi label yang berbasis ambang rasio biaya.
- **WASPADA adalah kelas tersulit** di semua model, karena berada di antara SEHAT dan KRITIS.
- Decision Tree (tanpa batas kedalaman) cenderung overfitting. Naive Bayes lemah karena fitur rasio dan margin saling bergantung, sehingga melanggar asumsi independensinya.

---

## 5. REST API (Flask)

### 5.1 Struktur folder
```
model/
├── Penjelasan_model_klasifikasi.md   # dokumen ini
├── ILT_Supervised_Hands_on.ipynb     # notebook EDA, preprocessing, pelatihan & evaluasi
├── data/
│   └── data_model_sintetis.csv
└── api/
    ├── app.py                        # REST API Flask
    ├── best_model_optional.pkl       # model terbaik (Random Forest Tuned)
    ├── preprocessor_optional.pkl     # imputer + scaler + one-hot encoder
    ├── model_info_optional.pkl       # urutan fitur & arti label 0/1/2
    ├── requirements.txt              # daftar library
    └── Procfile                      # perintah start untuk deploy
```

Ketiga file `.pkl` dihasilkan oleh bagian "Simpan Model Terbaik" di notebook. Versi `scikit-learn` dan `imbalanced-learn` di `requirements.txt` harus **sama persis** dengan versi di Google Colab, karena file `.pkl` tidak dijamin bisa dimuat dengan versi lain.

### 5.2 Menjalankan secara lokal
```bash
cd model/api
pip install -r requirements.txt
python app.py
# API berjalan di http://localhost:5000
```

### 5.3 Endpoint

| Method | Endpoint | Fungsi |
|---|---|---|
| `GET` | `/` | Info API, daftar field wajib |
| `GET` | `/health` | Cek apakah model sudah termuat |
| `POST` | `/predict` | Prediksi untuk satu data (objek) atau banyak data (list, maksimal 1000) |

**Input** (`Content-Type: application/json`). Back-end cukup mengirim angka dasar. Rasio biaya dan margin dihitung otomatis oleh API dengan rumus yang sama seperti dataset.

| Field | Tipe | Keterangan |
|---|---|---|
| `revenue_7d_idr` | angka > 0 | Pendapatan 7 hari terakhir (Rp) |
| `cogs_7d_idr` | angka ≥ 0 | Biaya bahan baku / HPP 7 hari (Rp) |
| `payroll_7d_idr` | angka ≥ 0 | Biaya gaji 7 hari (Rp) |
| `operating_7d_idr` | angka ≥ 0 | Biaya operasional 7 hari (Rp) |
| `status_current_week` | teks, **opsional** | `SEHAT`, `WASPADA`, atau `KRITIS` (huruf besar/kecil bebas). Kalau tidak dikirim atau kosong, API menghitungnya dari rasio biaya ÷ pendapatan minggu ini: < 0,70 SEHAT, 0,70–0,90 WASPADA, > 0,90 KRITIS (aturan yang sama dengan dataset). |

Rumus yang dipakai API: `expense = cogs + payroll + operating`, `expense_revenue_ratio = expense ÷ revenue`, dan `net_operating_margin = revenue − expense`.

**Input vs output, secara singkat:**
- **Input** adalah kondisi keuangan **minggu ini**: 4 angka keuangan (wajib) dan `status_current_week` (opsional).
- **Output (hasil prediksi)** adalah **`predicted_status_next_week`**, yaitu status **minggu depan**. Nilai ini yang dicari model dan tidak pernah dikirim oleh client.
- `status_current_week` di response hanya **menampilkan kembali** status minggu ini yang dipakai model, baik yang dikirim client maupun yang dihitung API. Nilai ini bukan hasil prediksi.

**Contoh request 1: tanpa status minggu ini (direkomendasikan)**
```bash
# tambahan input nanti buat kontrak api ke fullstack
curl -X POST http://localhost:5000/predict \
  -H "Content-Type: application/json" \
  -d '{
        "revenue_7d_idr": 11000000,
        "cogs_7d_idr": 2400000,
        "payroll_7d_idr": 1500000,
        "operating_7d_idr": 1300000
      }'
```

**Contoh response (200):**
```json
{
  "predicted_status_next_week": "SEHAT",
  "confidence": 0.9874,
  "probabilities": { "SEHAT": 0.9874, "WASPADA": 0.0123, "KRITIS": 0.0004 },
  "status_current_week": "SEHAT",
  "status_current_week_source": "dihitung_dari_rasio",
  "derived_features": {
    "expense_7d_idr": 5200000.0,
    "expense_revenue_ratio": 0.4727,
    "net_operating_margin_proxy_idr": 5800000.0
  }
}
```

| Field response | Arti |
|---|---|
| `predicted_status_next_week` | **Hasil prediksi**: status minggu depan |
| `confidence` | Probabilitas kelas yang diprediksi (0–1) |
| `probabilities` | Probabilitas ketiga kelas untuk minggu depan |
| `status_current_week` | Status minggu ini yang dipakai sebagai input model |
| `status_current_week_source` | `input` (dikirim client) atau `dihitung_dari_rasio` (dihitung API) |
| `derived_features` | Total biaya, rasio biaya ÷ pendapatan, dan margin minggu ini yang dihitung API |

**Contoh request 2: dengan status minggu ini**

Kalau back-end sudah menyimpan status minggu ini, status itu boleh dikirim:
```json
{
  "revenue_7d_idr": 11000000,
  "cogs_7d_idr": 2400000,
  "payroll_7d_idr": 1500000,
  "operating_7d_idr": 1300000,
  "status_current_week": "SEHAT"
}
```
Response-nya sama, hanya `status_current_week_source` bernilai `input`.

**Banyak data sekaligus:** kirim list objek. Response-nya berbentuk `{"count": n, "predictions": [...]}` dengan urutan yang sama seperti input.

**Error (400)**, misalnya karena field kurang, nilai bukan angka, nilai negatif, atau status tidak dikenal:
```json
{ "error": "'status_current_week' harus salah satu dari SEHAT, WASPADA, KRITIS atau dikosongkan" }
```

### 5.4 Deploy online
API bisa di-deploy ke platform yang mendukung Python, misalnya Railway, Render, atau Hugging Face Spaces:
1. Upload proyek (termasuk folder `model/api/` beserta ketiga file `.pkl`) ke repository GitHub.
2. Hubungkan repository ke platform. Atur **root directory** ke `model/api`, **build command** ke `pip install -r requirements.txt`, dan **start command** ke `gunicorn app:app --bind 0.0.0.0:$PORT` (sudah tersedia di `Procfile`).
3. Samakan versi Python platform dengan versi Google Colab (cek dengan `!python --version`).
4. Bagikan URL publik ke tim back-end, misalnya `https://<nama-app>.up.railway.app/predict`.

---

## 6. Keterbatasan & Pengembangan

- **Data sintetis.** Performa perlu divalidasi ulang dengan data usaha nyata dan label yang disetujui pemilik usaha.
- **Recall WASPADA masih sedang (≈64%).** Model sering menukar WASPADA dan KRITIS. Pengembangan berikutnya bisa mencoba fitur tren beberapa minggu (*lag features*), `class_weight`, atau kalibrasi ambang probabilitas.
- **Rentang input.** Model dilatih pada usaha dengan pendapatan mingguan sekitar Rp4,5–15 juta. Prediksi untuk usaha di luar rentang ini kurang dapat diandalkan.

---

## 7. Library yang Digunakan

| Library | Kegunaan | Sumber |
|---|---|---|
| pandas | Manipulasi data | https://pandas.pydata.org |
| NumPy | Komputasi numerik | https://numpy.org |
| Matplotlib | Visualisasi | https://matplotlib.org |
| seaborn | Visualisasi statistik (heatmap, boxplot) | https://seaborn.pydata.org |
| scikit-learn | Preprocessing, model, tuning, evaluasi | https://scikit-learn.org |
| imbalanced-learn | SMOTE & pipeline anti-leakage | https://imbalanced-learn.org |
| XGBoost | Model gradient boosting | https://xgboost.readthedocs.io |
| joblib | Menyimpan dan memuat model | https://joblib.readthedocs.io |
| Flask | REST API | https://flask.palletsprojects.com |
| Gunicorn | Server WSGI untuk deploy | https://gunicorn.org |
