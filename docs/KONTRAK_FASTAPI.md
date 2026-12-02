# Kontrak Internal Express ↔ FastAPI

Dokumen ini mengunci batas arsitektur dan kontrak payload server-to-server antara backend **Express** (`backend/`) dan layanan **FastAPI** (`GEN-AI/`) untuk modul kesehatan arus kas (`PB-05`, `PB-18`, `PB-19`, `PB-20`, `PB-29`).

## Batas Arsitektur

- **Browser → Express (`/api/v1/*`):** Express adalah satu-satunya gateway publik, penegak JWT & hak akses (`role`), serta satu-satunya penulis ke PostgreSQL (*single source of truth*).
- **Express → FastAPI (`/internal/v1/*`):** FastAPI tidak diakses langsung oleh browser dan tidak menulis langsung ke PostgreSQL. FastAPI menerima ringkasan data teragregasi dari Express untuk menjalankan inferensi ML/SHAP dan asisten RAG.
- **Autentikasi internal (opsional):** Jika variabel lingkungan `INTERNAL_API_KEY` diset pada FastAPI, setiap request ke `/internal/v1/*` wajib menyertakan header:
  - `X-Internal-Service-Key: <kunci-internal>`
  - Jika tidak cocok atau kosong, FastAPI mengembalikan `401 UNAUTHORIZED`.

## Amplop Respons Seragam

Seluruh endpoint FastAPI menggunakan amplop respons yang sama dengan [`KONTRAK_API.md`](KONTRAK_API.md):

```json
{ "success": true, "data": {} }
```

```json
{
  "success": false,
  "error": {
    "code": "AI_UNAVAILABLE",
    "message": "Asisten sedang sibuk (kuota API). Coba lagi sebentar ya.",
    "fields": { "text": "…" },
    "meta": { "fallback": "…" }
  }
}
```

## Kebijakan Timeout & Degradasi

- **Timeout di Express:** Gunakan batas waktu `5–10 detik` saat memanggil FastAPI.
- **Jika layanan ML mati / timeout:** Express tidak boleh crash. Endpoint `/api/v1/cashflow/summary` tetap mengembalikan data mentah `inflow`, `outflow`, dan kategori dari PostgreSQL dengan `model_error: true` (atau HTTP `503 MODEL_UNAVAILABLE`).
- **Jika layanan LLM / RAG mati / kuota habis:** FastAPI mengembalikan HTTP `503` dengan `error.code = "AI_UNAVAILABLE"` dan `error.meta.fallback` berisi ringkasan kas deterministik tanpa LLM.

---

## Endpoint Internal

### 1. `GET /health`

Pemeriksaan kesiapan layanan FastAPI.

**Respons `200 OK`:**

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

---

### 2. `POST /internal/v1/cashflow/predict`

Menghitung klasifikasi status kas (`sehat | waspada | kritis | belum`), tingkat keyakinan, peringatan dini, dan kontribusi fitur (SHAP) dari agregat keuangan yang dikirim Express.

**Request Body:**

```json
{
  "period": "month",
  "period_label": "Desember 2026 (s.d. 3)",
  "inflow": 41500000,
  "outflow": 34000000,
  "categories": [
    { "category": "Bahan baku", "total": 15640000 },
    { "category": "Gaji & upah", "total": 7480000 }
  ],
  "previous_period": {
    "inflow": 88000000,
    "outflow": 70000000
  },
  "updated_at": "2026-12-03T00:00:00+07:00"
}
```

**Respons `200 OK`:**

```json
{
  "success": true,
  "data": {
    "status": "waspada",
    "ratio": 0.8193,
    "confidence": 0.87,
    "f1": 0.89,
    "main_factor": "Rasio & bahan baku",
    "shap": [
      { "label": "Rasio pengeluaran / omzet", "value": 0.41 },
      { "label": "Proporsi bahan baku", "value": 0.29 }
    ],
    "warning": {
      "title": "Rasio pengeluaran berada pada zona Waspada (82%).",
      "detail": "Pantau proporsi Bahan baku agar rasio tidak melewati 90%.",
      "ask": "Kenapa status kas bulan ini waspada?"
    },
    "model_error": false,
    "updated_at": "2026-12-03T00:00:00+07:00"
  }
}
```

**Aturan No-Data (Wajib):**
- Jika `inflow <= 0` atau data transaksi belum mencukupi, server **dilarang** melakukan pembagian nol dan **dilarang** mengeluarkan label `sehat` palsu.
- Respons wajib mengembalikan `status: "belum"`, `ratio: null`, `confidence: null`, `shap: []`, `warning: null`, dan `model_error: false`.

---

### 3. `POST /internal/v1/assistant/answer`

Menjawab pertanyaan owner seputar arus kas berdasarkan konteks kas aktual + glosarium internal (RAG) dengan guardrails anti-halusinasi dan penolakan topik di luar keuangan kafe.

**Request Body:**

```json
{
  "text": "Kenapa status kas bulan ini waspada?",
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
    "shap": [
      { "label": "Rasio pengeluaran / omzet", "value": 0.41 },
      { "label": "Proporsi bahan baku", "value": 0.29 }
    ],
    "series": [
      { "label": "Nov", "inflow": 88000000, "outflow": 70000000 },
      { "label": "Des", "inflow": 41500000, "outflow": 34000000 }
    ],
    "history": []
  }
}
```

**Respons `200 OK`:**

```json
{
  "success": true,
  "data": {
    "text": "Status kas bulan ini Waspada dengan rasio 82%...",
    "intent": "tanya_status_kas",
    "intent_score": 0.94,
    "sources": [
      "Data kas Desember 2026 (s.d. 3)",
      "Glosarium: status kas"
    ],
    "created_at": "2026-12-03T00:48:11+07:00"
  }
}
```

**Kode Error Khusus Assistant:**
- `422 VALIDATION`: `text` kosong atau melebihi 300 karakter, atau field `context` tidak valid.
- `401 UNAUTHORIZED`: Header `X-Internal-Service-Key` tidak valid (saat `INTERNAL_API_KEY` aktif).
- `503 AI_UNAVAILABLE`: Kunci LLM belum diset, API LLM timeout/error/limit, atau output LLM gagal lolos pemeriksaan konsistensi status. Menyertakan `error.meta.fallback`.

---

## Pemetaan Alur Express ↔ FastAPI untuk Asisten AI

| Endpoint Publik Express | Peran Express | Panggilan Internal ke FastAPI |
|---|---|---|
| `POST /api/v1/assistant/messages` | Validasi JWT owner, bangun `context` dari data PostgreSQL (`summary`, `categories`, `shap`, `series`), panggil FastAPI, simpan pasangan pesan `user` & `assistant` ke tabel riwayat bila sukses | `POST /internal/v1/assistant/answer` |
| `GET /api/v1/assistant/history` | Validasi JWT owner, ambil riwayat percakapan tersimpan dari PostgreSQL | Tidak memanggil FastAPI |
