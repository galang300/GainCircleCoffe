# Hasil pelatihan model klasifikasi intent

Dibuat otomatis oleh `scripts/train_intent.py` (intent-20261210).

## Data

303 pertanyaan berlabel di `data/intent_dataset.csv`, dibagi stratified 80/20
(242 latih, 61 uji). Rasio kelas terbanyak : tersedikit = 1.45.

| Intent | Jumlah |
|---|---|
| `bandingkan_periode` | 40 |
| `di_luar_konteks` | 38 |
| `minta_saran` | 34 |
| `prediksi_status` | 40 |
| `sapaan` | 33 |
| `tanya_kategori` | 36 |
| `tanya_shap` | 34 |
| `tanya_status_kas` | 48 |

## Perbandingan model

Seleksi berdasarkan F1 macro 5-fold CV pada data latih. Data uji hanya untuk pelaporan.

| Model | CV F1 macro | Test F1 macro | Test akurasi |
|---|---|---|---|
| **Embedding multilingual + Logistic Regression** ✅ | 0.823 ± 0.036 | 0.870 | 0.869 |
| Embedding multilingual + Logistic Regression (Tuned) | 0.822 ± 0.058 | 0.869 | 0.869 |
| TF-IDF karakter + Logistic Regression | 0.793 ± 0.037 | 0.839 | 0.836 |
| TF-IDF kata+karakter + Linear SVM (terkalibrasi) | 0.781 ± 0.061 | 0.856 | 0.852 |
| TF-IDF kata + Logistic Regression | 0.729 ± 0.026 | 0.794 | 0.787 |

## Model terpilih: Embedding multilingual + Logistic Regression

Hyperparameter model terpilih: `default (C=10)`

## Pengaruh penyetelan hyperparameter

GridSearchCV mencari `C` (kekuatan regularisasi Logistic Regression) pada model embedding.
C terbaik: `{'clf__C': 30}`. F1 macro CV per nilai C (4-fold, di dalam data latih):

| C | F1 macro |
|---|---|
| 1 | 0.766 |
| 3 | 0.798 |
| 10 | 0.822 |
| 30 | 0.823 |
| 100 | 0.799 |
| 300 | 0.804 |

Versi tuned tidak lebih baik dari default (C=10) pada CV 5-fold, sehingga model default yang dipilih. Peningkatan terbesar justru datang dari representasi fitur (embedding vs TF-IDF) dan penambahan data latih.

```
                    precision    recall  f1-score   support

bandingkan_periode      0.857     0.750     0.800         8
   di_luar_konteks      1.000     0.875     0.933         8
       minta_saran      0.875     1.000     0.933         7
   prediksi_status      0.778     0.875     0.824         8
            sapaan      0.857     1.000     0.923         6
    tanya_kategori      0.750     0.857     0.800         7
        tanya_shap      0.857     0.857     0.857         7
  tanya_status_kas      1.000     0.800     0.889        10

          accuracy                          0.869        61
         macro avg      0.872     0.877     0.870        61
      weighted avg      0.879     0.869     0.869        61
```

| Aktual \ Prediksi | bandingkan_periode | di_luar_konteks | minta_saran | prediksi_status | sapaan | tanya_kategori | tanya_shap | tanya_status_kas |
|---|---|---|---|---|---|---|---|---|
| bandingkan_periode | 6 | 0 | 0 | 1 | 0 | 1 | 0 | 0 |
| di_luar_konteks | 0 | 7 | 0 | 0 | 1 | 0 | 0 | 0 |
| minta_saran | 0 | 0 | 7 | 0 | 0 | 0 | 0 | 0 |
| prediksi_status | 1 | 0 | 0 | 7 | 0 | 0 | 0 | 0 |
| sapaan | 0 | 0 | 0 | 0 | 6 | 0 | 0 | 0 |
| tanya_kategori | 0 | 0 | 1 | 0 | 0 | 6 | 0 | 0 |
| tanya_shap | 0 | 0 | 0 | 0 | 0 | 1 | 6 | 0 |
| tanya_status_kas | 0 | 0 | 0 | 1 | 0 | 0 | 1 | 8 |
