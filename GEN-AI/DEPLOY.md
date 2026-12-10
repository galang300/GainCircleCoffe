# Deploy layanan GEN-AI secara online

Dua layanan FastAPI dikemas sebagai image Docker sehingga bisa dijalankan di platform mana pun:

| Layanan | Folder | Port default | RAM terukur | Health check |
|---|---|---|---|---|
| Klasifikasi status kas | `GEN-AI/model/api` | 8000 | ±150 MB | `GET /health` |
| Asisten AI | `GEN-AI/assistant` | 8001 | ±800 MB (model embedding) | `GET /health` |

Port dibaca dari variabel `PORT`. Model embedding asisten diunduh **saat build**, jadi server tidak perlu internet ke Hugging Face saat menyala.

> Paket gratis Render/Railway (512 MB) cukup untuk layanan model, tetapi **tidak cukup untuk asisten**. Pilihan gratis yang muat: **Hugging Face Spaces SDK Gradio** (CPU basic, 16 GB RAM). Docker di Spaces kini berbayar.

## Opsi A (disarankan, gratis): Hugging Face Spaces SDK Gradio

Setiap layanan punya `space.py`, yang menjalankan API FastAPI yang sama (`/predict`, `/internal/v1/assistant/answer`, `/health`, `/docs`) di port Space dan menambahkan halaman demo Gradio di `/ui`. Backend tetap memanggil endpoint yang sama. Demo asisten tidak memanggil LLM, jadi tidak menghabiskan kuota.

1. Buat Space di https://huggingface.co/new-space → **SDK: Gradio → Blank** → Hardware **CPU basic**, atau **ZeroGPU** bila CPU basic terkunci di akun gratis (`space.py` sudah menyertakan penanda `@spaces.GPU` yang disyaratkan ZeroGPU) → visibility **Public**. Buat dua Space: `gaincircle-model-api` dan `gaincircle-assistant`.
2. Di **Settings → Variables and secrets** masing-masing Space, tambahkan secret `INTERNAL_API_KEY` (string acak panjang yang sama dengan backend). Space asisten juga butuh secret `LLM_API_KEY`, ditambah variable `LLM_BASE_URL`/`LLM_MODEL` bila tidak memakai default.
3. Unggah file berikut ke Space:
   - model: `app/`, `models/`, `requirements.txt`, `space.py` dari `GEN-AI/model/api`
   - asisten: `app/`, `knowledge/`, `models/`, `requirements.txt`, `space.py` dari `GEN-AI/assistant`
   - `README.md` berisi konfigurasi Space:
     ```yaml
     ---
     title: Gain Circle Assistant
     sdk: gradio
     sdk_version: 6.33.0
     python_version: "3.12"
     app_file: space.py
     ---
     ```
   Cara cepat: `hf upload <akun>/<space> <folder> . --repo-type space`.
4. Catatan teknis yang sudah ditangani `space.py`: paket `spaces` di-import sebelum `gradio` (syarat ZeroGPU), dan `ssr_mode=False` karena SSR Node.js Gradio memakai port 7860 yang sama dengan uvicorn.
5. Tunggu status **Running**, lalu cek `https://<akun>-<space>.hf.space/health` dan `/docs`. Asisten mengunduh model embedding (±470 MB) saat pertama menyala.

## Opsi B: Render / Railway / VPS (Docker)

- **Render**: New → Web Service → repo ini → Runtime Docker → Root Directory `GEN-AI/model/api` (atau `GEN-AI/assistant`) → Health Check Path `/health`. Asisten butuh instance ≥ 1 GB RAM (paket berbayar).
- **Railway**: New Service → GitHub repo → Root Directory sama seperti di atas; Railway otomatis memakai `Dockerfile`.
- **VPS / lokal**:
  ```bash
  docker build -t gaincircle-model-api GEN-AI/model/api
  docker build -t gaincircle-assistant GEN-AI/assistant
  docker run -d -p 8000:8000 -e INTERNAL_API_KEY=... gaincircle-model-api
  docker run -d -p 8001:8001 -e LLM_API_KEY=... -e INTERNAL_API_KEY=... gaincircle-assistant
  ```

## Menyambungkan backend Express

Di environment backend (`backend/.env` atau dashboard hosting backend):

```env
ML_API_URL=https://<akun>-gaincircle-model-api.hf.space
ASSISTANT_API_URL=https://<akun>-gaincircle-assistant.hf.space
INTERNAL_API_KEY=<nilai yang sama dengan kedua layanan>
AI_TIMEOUT_MS=15000
```

Naikkan `AI_TIMEOUT_MS` ke 15000 bila Space sering "tidur" (Space gratis berhenti setelah tidak dipakai dan butuh beberapa detik untuk bangun). Selama layanan bangun, dashboard tetap menampilkan angka mentah (`model_error`) dan chat menampilkan ringkasan tanpa AI.

## Bot Telegram

Bot berjalan di dalam backend (long polling, tidak butuh URL publik):

1. Chat **@BotFather** di Telegram → `/newbot` → salin token.
2. Isi `TELEGRAM_BOT_TOKEN=<token>` di environment backend lalu restart backend.
3. Kirim `/id` ke bot, lalu salin chat ID yang dibalas ke `TELEGRAM_ALLOWED_CHAT_IDS` (pisahkan dengan koma bila lebih dari satu) dan restart backend lagi.
4. Coba `/status` atau tanya langsung, misalnya "Kenapa status kas bulan ini waspada?".

Chat yang tidak terdaftar hanya mendapat balasan berisi chat ID-nya; data kas tidak pernah dikirim ke chat yang tidak terdaftar.
