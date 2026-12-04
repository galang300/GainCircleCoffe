# Kontrak Internal Express ↔ Layanan ML & Asisten AI (`GEN-AI`)

Dokumen ini mengunci batas arsitektur dan kontrak payload server-to-server antara backend **Express** (`backend/`) dengan dua layanan Python di folder `GEN-AI/`:
1. **Layanan Klasifikasi Arus Kas (`GEN-AI/model/api/app.py`, Flask)** — memprediksi status kesehatan kas **minggu depan** (`SEHAT | WASPADA | KRITIS`) dari agregat 7 hari (`PB-18`).
2. **Layanan Asisten RAG Arus Kas (`GEN-AI/assistant/app/main.py`, FastAPI)** — menjawab pertanyaan owner berbasis data kas aktual, hasil prediksi model, dan glosarium internal (`PB-05`, `PB-20`, `PB-29`).

## Batas Arsitektur

- **Browser → Express (`/api/v1/*`):** Express adalah satu-satunya gateway publik, penegak JWT & hak akses (`role`), serta satu-satunya penulis ke PostgreSQL (*single source of truth*).
- **Express → Layanan Python:** Layanan ML dan Asisten AI tidak diakses langsung oleh browser dan tidak menulis ke PostgreSQL. Express menggabungkan data PostgreSQL untuk memanggil kedua layanan tersebut.
- **Autentikasi internal (Asisten FastAPI, opsional):** Jika variabel lingkungan `INTERNAL_API_KEY` diset pada FastAPI, setiap request ke `/internal/v1/*` wajib menyertakan header `X-Internal-Service-Key: <kunci-internal>` (jika tidak cocok → `401 UNAUTHORIZED`).

## Kebijakan Timeout & Degradasi

- **Timeout di Express:** Gunakan batas waktu `5–10 detik` saat memanggil layanan ML maupun Asisten AI.
- **Jika layanan ML mati / timeout:** Express tidak boleh crash. Endpoint `/api/v1/cashflow/summary` tetap mengembalikan data mentah `inflow`, `outflow`, dan kategori dari PostgreSQL dengan `model_error: true` (atau HTTP `503 MODEL_UNAVAILABLE`).
- **Jika layanan LLM / RAG mati / kuota habis:** FastAPI mengembalikan HTTP `503` dengan `error.code = "AI_UNAVAILABLE"` dan `error.meta.fallback` berisi ringkasan kas deterministik tanpa LLM.

---

## Layanan 1 — Klasifikasi Arus Kas (`GEN-AI/model/api/app.py`, Flask)

Menggunakan model **Random Forest (Tuned)** dengan 4 input keuangan 7 hari dan 1 input status opsional (lihat detail lengkap di [`../GEN-AI/model/Penjelasan_model_klasifikasi.md`](../GEN-AI/model/Penjelasan_model_klasifikasi.md)).

### Pemetaan Kategori Express (6 Kategori) → Input Model (3 Biaya 7 Hari)

| Kategori Pengeluaran di Express / Frontend | Field Input Model (`POST /predict`) |
|---|---|
| `Bahan baku` | `cogs_7d_idr` |
| `Gaji & upah` | `payroll_7d_idr` |
| `Sewa & utilitas` + `Marketing & event` + `Peralatan & perawatan` + `Lainnya` | `operating_7d_idr` |
| Total omzet 7 hari terakhir | `revenue_7d_idr` (wajib `> 0`) |

### `GET /health` (Flask ML)

```json
{ "status": "ok", "model_loaded": true, "model": "Random Forest (Tuned)" }
```

### `POST /predict` (Flask ML)

Menerima satu objek JSON (atau array JSON maksimal 1000 item).

**Request Body (direkomendasikan tanpa `status_current_week` agar API menghitung dari rasio):**

```json
{
  "revenue_7d_idr": 11000000,
  "cogs_7d_idr": 2400000,
  "payroll_7d_idr": 1500000,
  "operating_7d_idr": 1300000
}
```

**Respons `200 OK`:**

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

**Error `400 Bad Request`:**

```json
{ "error": "'revenue_7d_idr' harus lebih dari 0" }
```

**Aturan Wajib di Express Saat Memanggil & Memetakan `POST /predict`:**
1. **No-Data Guard:** Jika `revenue_7d_idr <= 0` atau data belum cukup, Express **dilarang** memanggil `POST /predict` (karena Flask menolak `revenue_7d_idr <= 0` dengan HTTP `400`) dan wajib mengembalikan ke frontend: `status: "belum"`, `ratio: null`, `confidence: null`, `warning: null`, `model_error: false`.
2. **Normalisasi Huruf:** Nilai status dari Flask berhuruf kapital (`"SEHAT" | "WASPADA" | "KRITIS"`), sedangkan [`KONTRAK_API.md`](KONTRAK_API.md) ke frontend memakai huruf kecil (`"sehat" | "waspada" | "kritis"`).
3. **Beda Ambang Batas `0.70`:** Flask memakai `< 0.70` untuk `SEHAT` (`0.70–0.90` = `WASPADA`), sedangkan keterangan frontend saat ini memakai `<= 0.70`. Gunakan `status_current_week` dari model atau samakan aturan batas di satu tempat saat integrasi akhir.
4. **SHAP:** Model Flask saat ini belum menyertakan nilai SHAP per prediksi (`GET /cashflow/shap` di Express dapat dikembalikan `[]` sampai feature importance / SHAP ditambahkan).

---

## Layanan 2 — Asisten RAG Arus Kas (`GEN-AI/assistant/app/main.py`, FastAPI)

Seluruh endpoint FastAPI menggunakan amplop respons seragam dari [`KONTRAK_API.md`](KONTRAK_API.md):
- Sukses: `{ "success": true, "data": {} }`
- Gagal: `{ "success": false, "error": { "code": "...", "message": "...", "fields": {...}, "meta": {...} } }`

### `GET /health` (FastAPI Assistant)

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "llm_configured": true,
    "version": "0.1.0"
  }
}
```

### `POST /internal/v1/assistant/answer`

Menjawab pertanyaan owner seputar arus kas berdasarkan konteks kas aktual, output `POST /predict` (opsional di `context.model_prediction`), dan glosarium internal (RAG), dilengkapi guardrails penolakan topik di luar keuangan kafe.

**Request Body:**

```json
{
  "text": "Bagaimana prediksi status kas minggu depan dan apa penyebabnya?",
  "context": {
    "summary": {
      "status": "waspada",
      "ratio": 0.82,
      "confidence": 0.87,
      "inflow": 41500000,
      "outflow": 34000000,
      "top_category": { "name": "Bahan baku", "share": 0.46 },
      "main_factor": "Rasio & bahan baku",
      "period_label": "Desember 2026 (s.d. 3)",
      "updated_at": "2026-12-03T00:00:00+07:00"
    },
    "categories": [
      { "category": "Bahan baku", "total": 15640000 },
      { "category": "Gaji & upah", "total": 7480000 }
    ],
    "shap": [],
    "series": [
      { "label": "Nov", "inflow": 88000000, "outflow": 70000000 },
      { "label": "Des", "inflow": 41500000, "outflow": 34000000 }
    ],
    "history": [],
    "model_prediction": {
      "predicted_status_next_week": "KRITIS",
      "confidence": 0.78,
      "probabilities": { "SEHAT": 0.04, "WASPADA": 0.18, "KRITIS": 0.78 },
      "status_current_week": "WASPADA",
      "status_current_week_source": "dihitung_dari_rasio",
      "derived_features": {
        "expense_7d_idr": 9100000.0,
        "expense_revenue_ratio": 0.8273,
        "net_operating_margin_proxy_idr": 1900000.0
      }
    }
  }
}
```

> Catatan: `context.model_prediction` bersifat **opsional** dan menerima langsung JSON respons `POST /predict` dari Flask (mendukung status huruf besar maupun huruf kecil).

**Respons `200 OK`:**

```json
{
  "success": true,
  "data": {
    "text": "Status kas periode ini Waspada dengan rasio 82%...",
    "intent": "prediksi_status",
    "intent_score": 0.84,
    "sources": [
      "Data kas Desember 2026 (s.d. 3)",
      "Prediksi model mingguan (Random Forest)",
      "Glosarium: model prediksi kas",
      "Glosarium: status kas"
    ],
    "created_at": "2026-12-04T19:45:00+07:00"
  }
}
```

**Kode Error Khusus Assistant:**
- `422 VALIDATION`: `text` kosong / > 300 karakter, atau field numerik/status pada `context` tidak valid.
- `401 UNAUTHORIZED`: Header `X-Internal-Service-Key` tidak valid (saat `INTERNAL_API_KEY` aktif).
- `503 AI_UNAVAILABLE`: Kunci LLM belum diset, API LLM timeout/error/limit, atau output LLM gagal lolos pemeriksaan konsistensi status. Menyertakan `error.meta.fallback`.

---

## Pemetaan Alur Express ↔ Layanan Python

| Endpoint Publik Express | Peran Express | Panggilan Internal |
|---|---|---|
| `GET /api/v1/cashflow/summary` | Validasi JWT owner, agregasi 7 hari dari PostgreSQL (`revenue_7d_idr`, `cogs_7d_idr`, `payroll_7d_idr`, `operating_7d_idr`); tangani `revenue <= 0` sebagai `belum` | `POST /predict` (Flask ML) |
| `POST /api/v1/assistant/messages` | Validasi JWT owner, bangun `context` (`summary`, `categories`, `series`, `model_prediction` bila tersedia), panggil FastAPI, simpan pasangan pesan `user` & `assistant` ke PostgreSQL bila sukses | `POST /internal/v1/assistant/answer` (FastAPI) |
| `GET /api/v1/assistant/history` | Validasi JWT owner, ambil riwayat percakapan tersimpan dari PostgreSQL | Tidak memanggil layanan Python |
