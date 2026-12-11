# Kontrak Internal Express ↔ Layanan GEN-AI (FastAPI)

Dokumen ini mengunci batas arsitektur dan payload server-ke-server antara backend **Express** (`backend/`) dan dua layanan FastAPI di `GEN-AI/`:

1. **Klasifikasi Status Kas** (`GEN-AI/model/api`, port 8000): menilai status kas periode berjalan (`SEHAT | WASPADA | KRITIS`) beserta faktor penyebab per kategori.
2. **Asisten AI Arus Kas** (`GEN-AI/assistant`, port 8001): menjawab pertanyaan owner memakai model klasifikasi intent, RAG (FAISS), dan LLM.

Implementasi sisi Express: `backend/src/modules/cashflow/` dan `backend/src/utils/aiClient.js`.

## Batas arsitektur

- **Browser / Telegram → Express (`/api/v1/*`)**: Express satu-satunya gateway publik, penegak JWT dan peran (`owner`), dan satu-satunya penulis ke PostgreSQL.
- **Express → layanan Python**: layanan Python tidak diakses browser dan tidak menulis ke PostgreSQL. Express mengagregasi data PostgreSQL lalu memanggil layanan.
- **Autentikasi internal (opsional)**: bila `INTERNAL_API_KEY` diisi di layanan Python, request wajib membawa header `X-Internal-Service-Key` dengan nilai yang sama (`backend/.env` → `INTERNAL_API_KEY`). Salah kunci → `401 UNAUTHORIZED`.
- **Amplop error seragam** di kedua layanan: `{ "success": false, "error": { "code", "message", "fields"?, "meta"? } }`.

## Kebijakan timeout & degradasi

| Kondisi | Perilaku |
|---|---|
| Timeout panggilan Express → Python | `AI_TIMEOUT_MS` (default 10000 ms) |
| Layanan model mati / timeout / non-200 | `GET /cashflow/summary` tetap 200 dengan angka PostgreSQL, `model_error: true`, status dari aturan rasio 70/90, `shap: []` |
| Omzet atau pengeluaran periode = 0 | Express **tidak memanggil** model. `status: "belum"`, `ratio/confidence/warning: null` |
| Layanan asisten mati / timeout | `POST /assistant/messages` → `503 AI_UNAVAILABLE`, `error.meta.fallback` = ringkasan kas dari Express |
| LLM tanpa kunci / timeout / kuota (429) / 5xx / jawaban tidak konsisten | Asisten → `503 AI_UNAVAILABLE` dengan `error.meta.fallback`; Express meneruskannya |
| Pertanyaan kosong / > 300 karakter | `422 VALIDATION` (divalidasi di Express dan di asisten) |

---

## Layanan 1: Klasifikasi Status Kas (`GEN-AI/model/api`)

Model **Logistic Regression** (`status-kas-20261206`, F1 macro uji 0,945). Detail: [`GEN-AI/model/Penjelasan_model_klasifikasi.md`](../GEN-AI/model/Penjelasan_model_klasifikasi.md). Swagger: `GET /docs`.

### Pemetaan 6 kategori → input model

| Kategori pengeluaran (Express/frontend) | Field `POST /predict` |
|---|---|
| `Bahan baku` | `cogs_7d_idr` |
| `Gaji & upah` | `payroll_7d_idr` |
| `Sewa & utilitas` + `Marketing & event` + `Peralatan & perawatan` + `Lainnya` | `operating_7d_idr` |
| Total omzet | `revenue_7d_idr` |

Model dilatih dengan agregat 7 hari. Express menjumlahkan **periode berjalan** (bulan atau minggu s.d. hari ini) lalu menskalakan ke 7 hari (`× 7 / jumlah hari`) sehingga besarnya sesuai data latih; rasio dan proporsi kategori tidak berubah.

### `GET /health`

```json
{ "status": "ok", "model_loaded": true, "model": "Logistic Regression", "model_version": "status-kas-20261206" }
```

### `GET /model/info`

Nama, versi, fitur, ambang, `metrics` (data uji: `f1_macro`, `accuracy`, `balanced_accuracy`, `f1_per_class`, `confusion_matrix`), dan versi library. Express memakai `metrics.f1_macro` untuk `f1` di dashboard.

### `POST /predict`

```json
{ "revenue_7d_idr": 10955000, "cogs_7d_idr": 5460000, "payroll_7d_idr": 1750000, "operating_7d_idr": 1820000 }
```

Respons `200`:

```json
{
  "status": "WASPADA",
  "confidence": 0.9939,
  "probabilities": { "SEHAT": 0.0021, "WASPADA": 0.9939, "KRITIS": 0.004 },
  "ratio": 0.8243,
  "rule_status": "WASPADA",
  "main_factor": "Bahan baku",
  "factors": [
    { "category": "Bahan baku", "value": 14.68 },
    { "category": "Gaji & upah", "value": 0.83 },
    { "category": "Omzet", "value": -1.71 },
    { "category": "Operasional", "value": -12.1 }
  ],
  "top_category": { "name": "Bahan baku", "share": 0.6047 },
  "model_version": "status-kas-20261206"
}
```

Data belum cukup → `200` dengan `{"status": "BELUM_ADA_DATA", "reason": "..."}`. Error: `422 VALIDATION`, `401 UNAUTHORIZED`, `503 MODEL_UNAVAILABLE`.

### Pemetaan ke frontend (dilakukan Express)

| Frontend (`KONTRAK_API.md`) | Sumber |
|---|---|
| `status` | `status` model, huruf kecil (`sehat/waspada/kritis`); `belum` bila data kosong |
| `confidence`, `main_factor` | dari model |
| `ratio`, `inflow`, `outflow`, `top_category` | dari PostgreSQL (periode berjalan) |
| `GET /cashflow/shap` | `factors` model, dinormalkan menjadi porsi pengaruh (`value / Σ|value|`) |
| `warning` | dibuat Express bila status `waspada`/`kritis` |
| `GET /cashflow/history` | tabel `cashflow_assessments` (satu penilaian per hari) |

---

### `POST /forecast`

Ramalan rasio pengeluaran/omzet 7 hari ke depan (model regresi dari `data-science/scripts/model_forecasting_rasio.py`).
Dilindungi `X-Internal-Service-Key` seperti `/predict`.

Request: `revenue_7d_idr` (> 0), `cogs_7d_idr`, `payroll_7d_idr`, `operating_7d_idr` (pemetaan kategori sama dengan `/predict`),
`revenue_prev_7d_idr` opsional (omzet 7 hari sebelumnya; kosong/0 → perubahan omzet dianggap 0).

Response `200`: `predicted_ratio`, `predicted_status`, `range_low`, `range_high` (± MAE uji), `current_ratio`, `current_status`,
`trend` (`naik | turun | stabil`, ambang 2 poin), `model_name`, `model_version`, `mae_test`, `beats_baseline`, `warnings[]`.
`422 VALIDATION` untuk input tidak valid, `503 MODEL_UNAVAILABLE` bila file model forecasting tidak ada (`/predict` tetap jalan).

## Layanan 2: Asisten AI Arus Kas (`GEN-AI/assistant`)

Detail: [`GEN-AI/assistant/README.md`](../GEN-AI/assistant/README.md). Swagger: `GET /docs`.

### `GET /health`

```json
{ "success": true, "data": { "status": "ok", "llm_configured": true, "version": "0.2.0", "intent": "model", "retrieval": "vector" } }
```

`intent`: `model` (klasifikasi intent ML) atau `rules` (cadangan regex). `retrieval`: `vector` (FAISS) atau `keyword` (cadangan).

### `POST /internal/v1/assistant/answer`

```json
{
  "text": "Kenapa status kas bulan ini waspada?",
  "context": {
    "summary": {
      "status": "waspada", "ratio": 0.8243, "confidence": 0.9939,
      "inflow": 15650000, "outflow": 12900000,
      "top_category": { "name": "Bahan baku", "share": 0.6047 },
      "main_factor": "Bahan baku", "period_label": "Desember 2026 (s.d. 10)",
      "updated_at": "2026-12-10T13:58:08.541Z"
    },
    "categories": [{ "category": "Bahan baku", "total": 7800000 }],
    "shap": [{ "label": "Bahan baku", "value": 0.5 }],
    "series": [{ "label": "Des", "inflow": 15650000, "outflow": 12900000 }],
    "history": [{ "at": "2026-12-10T13:58:08.652Z", "status": "waspada", "ratio": 0.8243, "confidence": 0.9939, "factor": "Bahan baku" }],
    "model_prediction": {
      "status": "WASPADA", "confidence": 0.9939,
      "probabilities": { "SEHAT": 0.0021, "WASPADA": 0.9939, "KRITIS": 0.004 },
      "main_factor": "Bahan baku",
      "factors": [{ "category": "Bahan baku", "value": 14.68 }],
      "model_version": "status-kas-20261206"
    }
  }
}
```

`context.model_prediction` opsional dan menerima respons `POST /predict` apa adanya (field lain diabaikan, status huruf besar/kecil diterima).

Respons `200`:

```json
{
  "success": true,
  "data": {
    "text": "Status kas Waspada karena pengeluaran 82% dari omzet...",
    "intent": "tanya_status_kas",
    "intent_score": 0.8991,
    "sources": ["Data kas Desember 2026 (s.d. 10)", "Klasifikasi model status kas (Logistic Regression)", "Glosarium: status kas"],
    "created_at": "2026-12-10T20:58:16+07:00"
  }
}
```

`intent` ∈ `tanya_status_kas | tanya_kategori | tanya_shap | prediksi_status | bandingkan_periode | minta_saran | sapaan | di_luar_konteks`. `intent_score` = probabilitas model intent (atau skor aturan bila memakai cadangan).

Error: `422 VALIDATION`, `401 UNAUTHORIZED`, `503 AI_UNAVAILABLE` (selalu dengan `error.meta.fallback` berupa teks).

---

## Pemetaan endpoint Express ↔ layanan Python

| Endpoint Express (owner) | Peran Express | Panggilan internal |
|---|---|---|
| `GET /api/v1/cashflow/summary?period=&category=` | Agregasi periode dari PostgreSQL, guard data kosong, simpan riwayat harian | `POST /predict` (+ `GET /model/info`, cache 5 menit) |
| `GET /api/v1/cashflow/series`, `/categories` | Agregasi PostgreSQL | - |
| `GET /api/v1/cashflow/shap` | Normalisasi `factors` | `POST /predict` (cache 30 detik per input) |
| `GET /api/v1/cashflow/forecast` | 7 hari terakhir + omzet 7 hari sebelumnya, guard data kosong; status ramalan memakai ambang 70/90 | `POST /forecast` |
| `GET /api/v1/cashflow/history`, `/notifications` | Baca riwayat / buat peringatan | (`/notifications` memakai summary) |
| `POST /api/v1/assistant/messages` | Bangun `context`, panggil asisten, simpan pasangan pesan ke `assistant_messages` bila sukses | `POST /internal/v1/assistant/answer` |
| `GET /api/v1/assistant/history` | Riwayat percakapan owner | - |
| Bot Telegram (`backend/src/integrations/telegram.js`) | `/status` dan pertanyaan bebas dari chat ID terdaftar | sama seperti dua baris di atas |
