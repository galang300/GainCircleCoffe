import asyncio
import json
import httpx
import pytest
from fastapi.testclient import TestClient
from app.guardrails import NO_DATA_TEXT, format_rupiah_short
from app.llm_client import DEFAULT_TIMEOUT_SECONDS, OpenAICompatibleClient
from app.main import create_app
from app.schemas import AssistantRequest
from app.service import answer_question
from tests.fixtures import (
    make_kritis_context,
    make_model_prediction,
    make_no_data_context,
    make_sehat_context,
    make_test_client,
    make_waspada_context,
)

POSITIVE_PROMPTS = [
    ("Kenapa status kas bulan ini waspada?", "tanya_status_kas"),
    ("Pengeluaran apa yang paling besar bulan ini?", "tanya_kategori"),
    ("Apa yang bisa dihemat?", "minta_saran"),
    ("Bandingkan dengan minggu lalu", "bandingkan_periode"),
    ("Kapan status bisa kritis?", "prediksi_status"),
]


class CaptureTransport(httpx.AsyncBaseTransport):
    def __init__(self, reply_text: str) -> None:
        self.reply_text = reply_text
        self.captured_payloads: list[dict] = []

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        self.captured_payloads.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": self.reply_text}}]},
        )


@pytest.mark.parametrize(("prompt", "expected_intent"), POSITIVE_PROMPTS)
def test_positive_prompts_inject_rag_and_cashflow_context(prompt: str, expected_intent: str) -> None:
    transport = CaptureTransport(
        "Status kas Waspada dengan rasio 82%. Pengeluaran terbesar berasal dari Bahan baku (46%)."
    )
    client = make_test_client(transport=transport)

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": prompt, "context": make_waspada_context()},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["success"] is True
    data = body["data"]
    assert data["intent"] == expected_intent
    assert data["intent_score"] >= 0.8
    assert "Data kas Desember 2026 (s.d. 3)" in data["sources"]
    assert any(src.startswith("Glosarium:") for src in data["sources"])
    assert data["created_at"].endswith("+07:00")

    assert len(transport.captured_payloads) == 1
    user_msg = transport.captured_payloads[0]["messages"][1]["content"]
    assert "82%" in user_msg
    assert "Bahan baku" in user_msg
    assert "Rasio pengeluaran / omzet" in user_msg
    assert "Riwayat status kas sebelumnya:" in user_msg
    assert "Omzet naik, bahan baku stabil" in user_msg
    assert "REFERENSI GLOSARIUM (RAG):" in user_msg
    assert f"<pertanyaan_pemilik>\n{prompt}\n</pertanyaan_pemilik>" in user_msg


def test_no_data_guard_avoids_llm_and_does_not_hallucinate() -> None:
    transport = CaptureTransport("Seharusnya tidak terpanggil")
    client = make_test_client(transport=transport)

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas bulan ini waspada?", "context": make_no_data_context()},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["data"]["text"] == NO_DATA_TEXT
    assert body["data"]["sources"] == ["Data kas (belum tersedia)"]
    assert len(transport.captured_payloads) == 0


def test_fallback_503_when_api_key_missing() -> None:
    client = make_test_client(api_key="")

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas bulan ini waspada?", "context": make_waspada_context()},
    )
    assert res.status_code == 503
    err = res.json()["error"]
    assert err["code"] == "AI_UNAVAILABLE"
    assert "Waspada" in err["meta"]["fallback"]
    assert "82%" in err["meta"]["fallback"]


@pytest.mark.parametrize("status_code", [429, 500])
def test_fallback_503_on_upstream_http_error(status_code: int) -> None:
    async def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code, json={"error": "upstream failure"})

    client = make_test_client(transport=httpx.MockTransport(handler))

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Apa yang bisa dihemat?", "context": make_waspada_context()},
    )
    assert res.status_code == 503
    err = res.json()["error"]
    assert err["code"] == "AI_UNAVAILABLE"
    assert "Waspada" in err["meta"]["fallback"]


def test_fallback_503_on_llm_timeout() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timeout", request=request)

    client = make_test_client(transport=httpx.MockTransport(handler))

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Apa yang bisa dihemat?", "context": make_waspada_context()},
    )
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"


def test_contradiction_guard_blocks_wrong_status_claim() -> None:
    transport = CaptureTransport("Status kas bulan ini adalah Sehat dan sangat aman.")
    client = make_test_client(transport=transport)

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas bulan ini kritis?", "context": make_kritis_context()},
    )
    assert res.status_code == 503
    err = res.json()["error"]
    assert err["code"] == "AI_UNAVAILABLE"
    assert "Kritis" in err["meta"]["fallback"]


def test_allows_mentioning_sehat_threshold_when_status_is_kritis() -> None:
    transport = CaptureTransport(
        "Status kas saat ini Kritis (rasio 95%). Kurangi belanja bahan baku agar kembali Sehat di bawah 70%."
    )
    client = make_test_client(transport=transport)

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Apa yang bisa dihemat?", "context": make_kritis_context()},
    )
    assert res.status_code == 200
    assert res.json()["success"] is True


def test_validation_422_empty_overlong_and_numeric_bounds() -> None:
    client = make_test_client()

    empty_res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "   ", "context": make_sehat_context()},
    )
    assert empty_res.status_code == 422
    assert empty_res.json()["error"]["code"] == "VALIDATION"

    long_res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "a" * 301, "context": make_sehat_context()},
    )
    assert long_res.status_code == 422
    assert long_res.json()["error"]["code"] == "VALIDATION"

    bad_ctx = make_sehat_context()
    bad_ctx["summary"]["inflow"] = -100
    bad_inflow = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas sehat?", "context": bad_ctx},
    )
    assert bad_inflow.status_code == 422
    assert bad_inflow.json()["error"]["code"] == "VALIDATION"

    bad_share_ctx = make_sehat_context()
    bad_share_ctx["summary"]["top_category"] = {"name": "Bahan baku", "share": 1.5}
    bad_share = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas sehat?", "context": bad_share_ctx},
    )
    assert bad_share.status_code == 422
    assert bad_share.json()["error"]["code"] == "VALIDATION"


def test_invalid_timeout_env_falls_back_to_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "invalid-number")
    client = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="test-key")
    assert client.timeout_seconds == DEFAULT_TIMEOUT_SECONDS

    monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "-5")
    client_neg = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="test-key")
    assert client_neg.timeout_seconds == DEFAULT_TIMEOUT_SECONDS


def test_format_rupiah_short_handles_positive_and_negative() -> None:
    assert format_rupiah_short(41_500_000) == "Rp 41,5 jt"
    assert format_rupiah_short(-1_500_000) == "-Rp 1,5 jt"
    assert format_rupiah_short(-500_000) == "-Rp 500.000"


def test_internal_service_key_protection(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_KEY", "kunci-rahasia-internal")
    client = make_test_client(api_key="")

    unauthorized = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Halo", "context": make_sehat_context()},
    )
    assert unauthorized.status_code == 401
    assert unauthorized.json()["error"]["code"] == "UNAUTHORIZED"

    authorized = client.post(
        "/internal/v1/assistant/answer",
        headers={"X-Internal-Service-Key": "kunci-rahasia-internal"},
        json={"text": "Halo", "context": make_sehat_context()},
    )
    assert authorized.status_code == 200


def test_unhandled_exception_returns_safe_500_without_leaking_details() -> None:
    class BrokenClient(OpenAICompatibleClient):
        async def generate(self, system_prompt: str, user_prompt: str) -> str:
            raise RuntimeError("secret-db-detail")

    app = create_app(llm_client=BrokenClient(base_url="https://mock.local/v1", api_key="test-key"))
    client = TestClient(app, raise_server_exceptions=False)

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa status kas bulan ini waspada?", "context": make_waspada_context()},
    )
    assert res.status_code == 500
    assert res.json() == {
        "success": False,
        "error": {"code": "SERVER_ERROR", "message": "Server sedang bermasalah."},
    }
    assert "secret-db-detail" not in res.text


def test_answer_question_supports_deterministic_clock() -> None:
    transport = CaptureTransport("Status kas Sehat dengan rasio 62%.")
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=transport,
    )
    req = AssistantRequest.model_validate(
        {"text": "Halo!", "context": make_sehat_context()}
    )
    result = asyncio.run(
        answer_question(req, llm, clock=lambda: "2026-12-03T12:00:00+07:00")
    )
    assert result.created_at == "2026-12-03T12:00:00+07:00"


def test_model_prediction_payload_injected_and_cited() -> None:
    transport = CaptureTransport(
        "Status kas minggu ini Waspada, namun prediksi status kas Kritis untuk minggu depan "
        "dengan keyakinan 78%."
    )
    client = make_test_client(transport=transport)
    context = make_waspada_context()
    context["model_prediction"] = make_model_prediction()

    res = client.post(
        "/internal/v1/assistant/answer",
        json={
            "text": "Bagaimana prediksi status kas minggu depan dan berapa peluang kritis?",
            "context": context,
        },
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["intent"] == "prediksi_status"
    assert "Prediksi model mingguan (Random Forest)" in data["sources"]
    assert "Glosarium: model prediksi kas" in data["sources"]

    user_msg = transport.captured_payloads[0]["messages"][1]["content"]
    assert "Prediksi model minggu depan (Random Forest):" in user_msg
    assert "Sehat 4%, Waspada 18%, Kritis 78%" in user_msg
    assert "margin operasional bersih Rp 1,9 jt" in user_msg


def test_model_prediction_accepts_negative_operating_margin() -> None:
    transport = CaptureTransport(
        "Status kas saat ini Kritis dan prediksi minggu depan tetap Kritis karena margin negatif."
    )
    client = make_test_client(transport=transport)
    context = make_kritis_context()
    context["model_prediction"] = make_model_prediction(
        predicted="KRITIS",
        current="KRITIS",
        margin_idr=-2_400_000.0,
    )

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Kenapa prediksi minggu depan kritis?", "context": context},
    )
    assert res.status_code == 200
    user_msg = transport.captured_payloads[0]["messages"][1]["content"]
    assert "margin operasional bersih -Rp 2,4 jt" in user_msg


def test_fallback_503_includes_model_prediction_summary() -> None:
    client = make_test_client(api_key="")
    context = make_waspada_context()
    context["model_prediction"] = make_model_prediction(predicted="KRITIS")

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Bagaimana prediksi minggu depan?", "context": context},
    )
    assert res.status_code == 503
    fallback = res.json()["error"]["meta"]["fallback"]
    assert "Waspada" in fallback
    assert "Prediksi minggu depan: Kritis (keyakinan 78%)" in fallback


def test_contradiction_guard_handles_differing_current_and_next_week_status() -> None:
    context = make_waspada_context()
    context["model_prediction"] = make_model_prediction(predicted="KRITIS", current="WASPADA")

    truthful_client = make_test_client(
        transport=CaptureTransport(
            "Status kas minggu ini Waspada, namun prediksi status kas Kritis untuk minggu depan."
        )
    )
    ok_res = truthful_client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Bagaimana prediksi minggu depan?", "context": context},
    )
    assert ok_res.status_code == 200

    hallucinating_current = make_test_client(
        transport=CaptureTransport("Status kas bulan ini adalah Sehat dan sangat aman.")
    )
    blocked_current = hallucinating_current.post(
        "/internal/v1/assistant/answer",
        json={"text": "Bagaimana prediksi minggu depan?", "context": context},
    )
    assert blocked_current.status_code == 503

    hallucinating_next_week = make_test_client(
        transport=CaptureTransport("Status kas minggu depan adalah Sehat meski bulan ini Waspada.")
    )
    blocked_next = hallucinating_next_week.post(
        "/internal/v1/assistant/answer",
        json={"text": "Bagaimana prediksi minggu depan?", "context": context},
    )
    assert blocked_next.status_code == 503


def test_model_prediction_rejects_belum_status() -> None:
    client = make_test_client()
    context = make_waspada_context()
    prediction = make_model_prediction()
    prediction["predicted_status_next_week"] = "BELUM"
    context["model_prediction"] = prediction

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Bagaimana prediksi minggu depan?", "context": context},
    )
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION"


def test_health_endpoint() -> None:
    client = make_test_client(api_key="abc")

    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {
        "success": True,
        "data": {"status": "ok", "llm_configured": True, "version": "0.1.0"},
    }
