"""Entry point Hugging Face Spaces (SDK Gradio).

Menjalankan API FastAPI yang sama (app.main:app, endpoint /predict, /health, /docs) di port Space,
ditambah halaman demo Gradio di /ui. Backend Express tetap memanggil /predict seperti biasa.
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
from fastapi.testclient import TestClient

from app.main import app

_client = TestClient(app)
_HEADERS = {"X-Internal-Service-Key": os.getenv("INTERNAL_API_KEY", "")}


def predict(revenue: float, cogs: float, payroll: float, operating: float) -> str:
    res = _client.post(
        "/predict",
        headers=_HEADERS,
        json={
            "revenue_7d_idr": revenue,
            "cogs_7d_idr": cogs,
            "payroll_7d_idr": payroll,
            "operating_7d_idr": operating,
        },
    )
    body = res.json()
    if res.status_code != 200:
        return f"**Error {res.status_code}**: {body.get('error', {}).get('message', body)}"
    if body["status"] == "BELUM_ADA_DATA":
        return f"**BELUM ADA DATA** ({body['reason']})"
    factors = "\n".join(f"| {f['category']} | {f['value']:+.2f} |" for f in body["factors"])
    probs = ", ".join(f"{k} {v:.0%}" for k, v in body["probabilities"].items())
    return (
        f"## {body['status']}\n"
        f"Keyakinan **{body['confidence']:.0%}** · rasio pengeluaran/omzet **{body['ratio']:.0%}** · "
        f"faktor utama **{body['main_factor']}**\n\nProbabilitas: {probs}\n\n"
        f"| Faktor | Kontribusi (positif = ke arah Kritis) |\n|---|---|\n{factors}"
    )


with gr.Blocks(title="Gain Circle · Klasifikasi Status Kas") as demo:
    gr.Markdown(
        "# Klasifikasi Status Kas Gain Circle Coffee\n"
        "Model Logistic Regression (F1 macro uji 0,945). Isi total 7 hari dalam rupiah. "
        "API untuk backend: [`/docs`](/docs)."
    )
    with gr.Row():
        revenue = gr.Number(label="Omzet 7 hari", value=11_000_000)
        cogs = gr.Number(label="Bahan baku", value=4_800_000)
        payroll = gr.Number(label="Gaji & upah", value=2_500_000)
        operating = gr.Number(label="Operasional (sewa, marketing, peralatan, lainnya)", value=2_000_000)
    output = gr.Markdown()
    gr.Button("Klasifikasikan", variant="primary").click(predict, [revenue, cogs, payroll, operating], output)

# Halaman utama Space diarahkan ke demo; endpoint API tetap di path aslinya
app.router.routes = [r for r in app.router.routes if getattr(r, "path", None) != "/"]
app.add_api_route("/", lambda: RedirectResponse("/ui"), include_in_schema=False)
# ssr_mode=False: Spaces menyalakan SSR Node.js di port 7860 yang sama dengan uvicorn
app = gr.mount_gradio_app(app, demo, path="/ui", ssr_mode=False)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "7860")))
