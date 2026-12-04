# Asisten AI Arus Kas (LLM + RAG & Guardrails)

Layanan FastAPI mandiri untuk **Asisten AI Arus Kas Gain Circle Coffee** (`PB-20` & `PB-29`), selaras dengan kontrak internal pada [`docs/KONTRAK_FASTAPI.md`](../../docs/KONTRAK_FASTAPI.md) dan kontrak frontend [`docs/KONTRAK_API.md`](../../docs/KONTRAK_API.md).

## Fitur Utama

- **RAG Ringan Deterministik (`app/retriever.py`):** Mengambil potongan pengetahuan dari `knowledge/glossary.json` (ambang 70%/90%, 6 kategori pengeluaran, model klasifikasi Random Forest `GEN-AI/model/api/app.py`, interpretasi SHAP, strategi efisiensi, batasan asisten) dan menggabungkannya dengan konteks kas aktual + opsional `context.model_prediction` langsung dari respons `POST /predict` Flask.
- **Guardrails Berlapis (`app/guardrails.py`):**
  - Menolak *prompt injection* dan pertanyaan di luar keuangan kafe (reservasi/e-ticket, menu, jadwal/PII karyawan, politik, coding, resep, dll.) tanpa memanggil LLM (`intent: "di_luar_konteks"`).
  - Menahan klaim angka saat status `belum` / `inflow <= 0`.
  - Mendeteksi kontradiksi status pada output LLM terhadap status kas aktual.
- **Degradasi Anggun `503 AI_UNAVAILABLE`:** Jika `LLM_API_KEY` kosong, API LLM timeout, atau limit kuota (429/5xx), endpoint mengembalikan HTTP `503` dengan `error.meta.fallback` berisi ringkasan kas deterministik tanpa AI.
- **Provider Agnostik (OpenAI-Compatible):** Mendukung OpenAI, Gemini OpenAI-compatible, Groq, OpenRouter, atau Ollama lokal via `LLM_BASE_URL`.

## Setup & Pengujian Lokal

```powershell
cd GEN-AI/assistant
uv venv .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
copy .env.example .env
```

Jalankan seluruh unit & contract test (`guardrails`, RAG, validasi, fallback `503`, internal auth):

```powershell
.venv\Scripts\python.exe -m pytest -v
```

Jalankan server lokal FastAPI:

```powershell
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

## Contoh Pemanggilan

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/internal/v1/assistant/answer `
  -ContentType "application/json" `
  -Body '{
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
        "period_label": "Desember 2026 (s.d. 3)"
      }
    }
  }'
```
