# GEN-AI · Gain Circle Coffee

Komponen AI untuk sistem reservasi dan dashboard arus kas **Gain Circle Coffee** (Capstone A26-CS264): model klasifikasi kesehatan kas dan Asisten AI Arus Kas untuk owner.

## Permasalahan

Gain Circle Coffee adalah kedai kopi kecil di Surabaya yang mencatat pengeluaran secara manual. Owner sulit mengetahui **kapan biaya mulai tidak wajar dibanding omzet** dan **kategori mana penyebabnya** (bahan baku, gaji, operasional). Akibatnya masalah kas baru terasa setelah uang menipis.

Solusi GEN-AI:

1. **Model klasifikasi status kas** menilai status kas periode berjalan menjadi **Sehat / Waspada / Kritis** dari omzet dan pengeluaran per kategori, lengkap dengan kategori penyebab utamanya. Hasilnya tampil di dashboard owner dan memicu peringatan dini.
2. **Asisten AI Arus Kas** menjawab pertanyaan owner dalam bahasa sehari-hari ("Kenapa kas waspada?", "Apa yang perlu dihemat?") berdasarkan data kas aktual, lewat dashboard maupun **Telegram**.

## Layanan online

Kedua layanan berjalan di Hugging Face Spaces dan dipanggil backend Express lewat `ML_API_URL` / `ASSISTANT_API_URL`:

| Layanan | Swagger (coba API) | Demo | Health |
|---|---|---|---|
| Klasifikasi status kas | https://samudragalang300306-gaincircle-model-api.hf.space/docs | [`/ui`](https://samudragalang300306-gaincircle-model-api.hf.space/ui) | [`/health`](https://samudragalang300306-gaincircle-model-api.hf.space/health) |
| Asisten AI | https://samudragalang300306-gaincircle-assistant.hf.space/docs | [`/ui`](https://samudragalang300306-gaincircle-assistant.hf.space/ui) | [`/health`](https://samudragalang300306-gaincircle-assistant.hf.space/health) |

- `/predict` dan `/internal/v1/assistant/answer` dilindungi header `X-Internal-Service-Key`, sehingga mencobanya lewat Swagger akan mendapat 401 tanpa kunci. Demo `/ui` bisa dicoba bebas; demo asisten hanya menampilkan intent dan hasil RAG (tanpa LLM) agar kuota tidak terpakai publik.
- Space gratis "tidur" setelah lama tidak dipakai; permintaan pertama bisa butuh beberapa puluh detik.

## Struktur

```
GEN-AI/
├── README.md                          # dokumen ini
├── DEPLOY.md                          # deploy online (Hugging Face Spaces / Docker) + bot Telegram
├── model/                             # Layanan 1: klasifikasi status kas
│   ├── Penjelasan_model_klasifikasi.md   # data, preprocessing, perbandingan model, evaluasi, API
│   ├── data/data_model_sintetis.csv      # dataset dari tim Data Science
│   ├── notebooks/                         # EDA, preprocessing, pelatihan, evaluasi, ekspor
│   ├── scripts/tambah_metadata_model.py   # isi versi + metrik uji ke model_bundle.joblib
│   └── api/                               # FastAPI + Swagger, space.py (Hugging Face), Dockerfile, 19 tes
└── assistant/                         # Layanan 2: Asisten AI (intent + RAG + LLM)
    ├── README.md                          # arsitektur, hasil model intent, RAG, prompt, uji di luar konteks
    ├── data/intent_dataset.csv            # 303 pertanyaan berlabel 8 intent
    ├── knowledge/                         # basis pengetahuan RAG, few-shot, indeks FAISS
    ├── models/intent_model.joblib         # model klasifikasi intent
    ├── reports/                           # laporan pelatihan intent & uji di luar konteks
    ├── scripts/                           # pelatihan intent, uji di luar konteks
    ├── space.py                           # entry point Hugging Face Spaces
    └── app/                               # FastAPI + Swagger, Dockerfile, 57 tes
```

Integrasi ke aplikasi ada di backend Express (`backend/src/modules/cashflow/`, `backend/src/integrations/telegram.js`). Kontrak antar-layanan: [`docs/KONTRAK_FASTAPI.md`](../docs/KONTRAK_FASTAPI.md).

## Ringkasan hasil

| Komponen | Model | Hasil data uji |
|---|---|---|
| Klasifikasi status kas | Logistic Regression (dibanding XGBoost, Random Forest, versi tuned) | F1 macro **0,945**, akurasi 94,6% (3 kafe yang tidak dilihat saat latih) |
| Klasifikasi intent | Embedding multilingual + Logistic Regression (dibanding 3 varian TF-IDF + versi tuned) | F1 macro **0,870**, akurasi 86,9% |
| RAG | Embedding multilingual + FAISS, pencarian hybrid | 6/6 pertanyaan uji menemukan potongan yang tepat di peringkat 1 |
| Penolakan di luar konteks | Guardrails + model intent | **19/20** pertanyaan baru ditolak sebelum LLM; 5/5 pertanyaan keuangan tetap dijawab |

## Pemenuhan checklist

### Main Quest (wajib)

| Checklist | Bukti |
|---|---|
| Permasalahan dijelaskan di README | Bagian **Permasalahan** di atas; detail di [`model/Penjelasan_model_klasifikasi.md` §1](model/Penjelasan_model_klasifikasi.md#1-permasalahan) |
| Model sesuai data tim Data Science | `model/data/data_model_sintetis.csv` (774 baris, split per kafe) → [§2 Data](model/Penjelasan_model_klasifikasi.md#2-data) |
| Preprocessing | Cek kualitas, feature engineering proporsi kategori, imputasi + scaling di Pipeline, GroupKFold → [§3](model/Penjelasan_model_klasifikasi.md#3-preprocessing--feature-engineering) |
| Sumber data & library dicantumkan | [Model §8](model/Penjelasan_model_klasifikasi.md#8-library), [Asisten: Sumber](assistant/README.md#sumber-data-model-dan-library) |
| Fitur generatif AI dengan API proprietary | Asisten AI memakai OpenAI `gpt-4o-mini` (OpenAI-compatible) → [`assistant/README.md`](assistant/README.md) |
| Bandingkan ≥ 2 model + alasan | 5 konfigurasi model status kas → [§5](model/Penjelasan_model_klasifikasi.md#5-perbandingan-model); 5 konfigurasi model intent → [`assistant/reports/intent_model.md`](assistant/reports/intent_model.md) |
| REST API FastAPI yang diakses online oleh back-end | `model/api` & `assistant` (FastAPI) dipanggil backend Express (`ML_API_URL`, `ASSISTANT_API_URL`); online di Hugging Face Spaces (lihat **Layanan online**) → [`DEPLOY.md`](DEPLOY.md) |

### Side Quest: Pengembangan Model AI

| Checklist | Bukti |
|---|---|
| Keseimbangan kelas | Status kas: rasio 1,32, class weight → [§4](model/Penjelasan_model_klasifikasi.md#4-keseimbangan-kelas). Intent: rasio 1,45 → [laporan intent](assistant/reports/intent_model.md) |
| Tuning hyperparameter + pengaruhnya | GridSearchCV RF/XGBoost → [§5](model/Penjelasan_model_klasifikasi.md#5-perbandingan-model); GridSearch `C` model intent → [laporan intent](assistant/reports/intent_model.md#pengaruh-penyetelan-hyperparameter) |
| Uji dengan data uji + F1 | Status kas F1 0,945 + confusion matrix; intent F1 0,870 + confusion matrix |

### Side Quest: Fitur AI Generatif

| Checklist | Bukti |
|---|---|
| RAG: generation + embedding + vector DB | LLM + `paraphrase-multilingual-MiniLM-L12-v2` + FAISS → [Asisten §2](assistant/README.md#2-rag-embedding--vector-database) |
| Model terlatih untuk klasifikasi intent (≥ 4 intent) yang mengarahkan alur | 8 intent, routing per intent (`ROUTES`) → [Asisten §1](assistant/README.md#1-model-klasifikasi-intent) |
| Prompt terstruktur (template, few-shot) | System prompt 10 aturan + template + 3 contoh few-shot → [Asisten §3](assistant/README.md#3-prompt-terstruktur) |
| Menolak pertanyaan di luar konteks, uji ≥ 10, hasil di README | 20 pertanyaan, 19 ditolak → [Asisten §4](assistant/README.md#4-menolak-pertanyaan-di-luar-konteks) |

### Side Quest: Penyajian & Integrasi

| Checklist | Bukti |
|---|---|
| Kontrak API bersama tim Full-stack | [`docs/KONTRAK_API.md`](../docs/KONTRAK_API.md) (frontend ↔ backend), [`docs/KONTRAK_FASTAPI.md`](../docs/KONTRAK_FASTAPI.md) (backend ↔ GEN-AI) |
| Input tidak valid & kegagalan layanan AI | 422 VALIDATION, 503 + ringkasan tanpa AI saat LLM lambat/kuota habis, `model_error` saat model mati → [Asisten §5](assistant/README.md#5-penanganan-input-tidak-valid-dan-kegagalan-ai) |
| Integrasi ke kanal UMKM (Telegram/WhatsApp) | Bot Telegram owner: `/status` dan tanya asisten → `backend/src/integrations/telegram.js`, setup di [`DEPLOY.md`](DEPLOY.md#bot-telegram). Diuji online 11 Desember 2026: `/status` membalas status, rasio, omzet/pengeluaran, faktor utama, dan peringatan yang sama dengan dashboard |
| Dokumentasi API yang bisa dicoba (Swagger) | `GET /docs` di kedua layanan, online (lihat **Layanan online**) |

## Menjalankan lokal

```bash
# Layanan 1
cd GEN-AI/model/api && uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --port 8000        # http://localhost:8000/docs

# Layanan 2 (isi LLM_API_KEY di .env)
cd GEN-AI/assistant && uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
cp .env.example .env
.venv/bin/python -m uvicorn app.main:app --port 8001        # http://localhost:8001/docs
```

Lalu jalankan backend dan frontend sesuai README masing-masing. Backend memanggil kedua layanan lewat `ML_API_URL` dan `ASSISTANT_API_URL`.

## Keterbatasan

- Data latih model status kas **sintetis**; perlu divalidasi dengan data asli. Ambang 70/90 sudah disetujui owner (11 Desember 2026).
- Model status kas menilai periode berjalan, bukan meramal minggu depan (eksperimen prediksi minggu depan tidak mengalahkan baseline; lihat §2 penjelasan model).
- Data intent ditulis tim (303 contoh). Kinerja akan naik bila ditambah pertanyaan nyata owner.
