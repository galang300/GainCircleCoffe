"""Entry point Hugging Face Spaces (SDK Gradio).

Menjalankan API FastAPI yang sama (app.main:app, endpoint /internal/v1/assistant/answer, /health,
/docs) di port Space, ditambah halaman demo Gradio di /ui. Demo hanya menampilkan klasifikasi
intent dan hasil RAG, TIDAK memanggil LLM, agar halaman publik tidak menghabiskan kuota LLM.
"""

import os

# Hardware ZeroGPU: paket `spaces` HARUS di-import sebelum gradio, karena ia memasang middleware
# pada gr.mount_gradio_app yang melapor ke ZeroGPU saat startup, dan ZeroGPU mensyaratkan minimal
# satu fungsi @spaces.GPU. Layanan ini cukup CPU, jadi fungsi di bawah hanya penanda dan tidak
# pernah dipanggil. Di luar Spaces paket `spaces` tidak ada dan blok ini dilewati.
try:
    import spaces

    @spaces.GPU
    def _zerogpu_placeholder() -> None:
        return None
except ImportError:
    pass


import gradio as gr
import uvicorn
from fastapi.responses import RedirectResponse

from app.guardrails import classify_intent
from app.main import app
from app.retriever import retrieval_backend, retrieve
from app.service import ROUTES


def inspect(question: str) -> str:
    question = (question or "").strip()[:300]
    if not question:
        return "Tulis pertanyaan terlebih dahulu."
    intent, score = classify_intent(question)
    route = ROUTES.get(intent)
    if route is None:
        flow = "Template sapaan, tanpa LLM" if intent == "sapaan" else "Ditolak dengan sopan, tanpa LLM"
        return f"**Intent:** `{intent}` (skor {score:.2f})\n\n**Alur:** {flow}"
    chunks = retrieve(question, intent, top_k=route.rag_top_k)
    refs = "\n".join(f"{i}. **{c.title}**: {c.content[:220]}…" for i, c in enumerate(chunks, 1))
    return (
        f"**Intent:** `{intent}` (skor {score:.2f})\n\n"
        f"**Alur:** `{route.name}`: {route.instruction}\n\n"
        f"**Referensi RAG** ({retrieval_backend()}, top-{route.rag_top_k}):\n\n{refs or '_tidak ada_'}"
    )


with gr.Blocks(title="Gain Circle · Asisten AI Arus Kas") as demo:
    gr.Markdown(
        "# Asisten AI Arus Kas Gain Circle Coffee\n"
        "Demo tahap 1–3 alur asisten: guardrails → model klasifikasi intent → RAG (FAISS). "
        "Jawaban LLM hanya tersedia lewat backend aplikasi. API: [`/docs`](/docs)."
    )
    question = gr.Textbox(label="Pertanyaan owner", value="Bagaimana cara menghemat bahan baku?")
    output = gr.Markdown()
    gr.Button("Analisis", variant="primary").click(inspect, question, output)
    gr.Examples(
        [
            "Kenapa status kas bulan ini waspada?",
            "Gaji karyawan terlalu besar, saran?",
            "Kalau omzet naik 2 juta jadi sehat?",
            "Siapa presiden Indonesia?",
        ],
        question,
    )

app.add_api_route("/", lambda: RedirectResponse("/ui"), include_in_schema=False)
# ssr_mode=False: Spaces menyalakan SSR Node.js di port 7860 yang sama dengan uvicorn
app = gr.mount_gradio_app(app, demo, path="/ui", ssr_mode=False)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "7860")))
