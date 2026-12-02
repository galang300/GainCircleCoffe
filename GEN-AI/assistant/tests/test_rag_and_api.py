import json
import httpx
import pytest
from fastapi.testclient import TestClient
from app.guardrails import NO_DATA_TEXT
from app.llm_client import OpenAICompatibleClient
from app.main import create_app
from tests.fixtures import (
    make_kritis_context,
    make_no_data_context,
    make_sehat_context,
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
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=transport,
    )
    client = TestClient(create_app(llm_client=llm))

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
    assert "REFERENSI GLOSARIUM (RAG):" in user_msg


def test_no_data_guard_avoids_llm_and_does_not_hallucinate() -> None:
    transport = CaptureTransport("Seharusnya tidak terpanggil")
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=transport,
    )
    client = TestClient(create_app(llm_client=llm))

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
    llm = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="")
    client = TestClient(create_app(llm_client=llm))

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

    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=httpx.MockTransport(handler),
    )
    client = TestClient(create_app(llm_client=llm))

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

    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=httpx.MockTransport(handler),
    )
    client = TestClient(create_app(llm_client=llm))

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Apa yang bisa dihemat?", "context": make_waspada_context()},
    )
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "AI_UNAVAILABLE"


def test_contradiction_guard_blocks_wrong_status_claim() -> None:
    transport = CaptureTransport("Status kas bulan ini adalah Sehat dan sangat aman.")
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=transport,
    )
    client = TestClient(create_app(llm_client=llm))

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
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key="test-key",
        transport=transport,
    )
    client = TestClient(create_app(llm_client=llm))

    res = client.post(
        "/internal/v1/assistant/answer",
        json={"text": "Apa yang bisa dihemat?", "context": make_kritis_context()},
    )
    assert res.status_code == 200
    assert res.json()["success"] is True


def test_validation_422_empty_and_overlong_text() -> None:
    llm = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="test-key")
    client = TestClient(create_app(llm_client=llm))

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


def test_internal_service_key_protection(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INTERNAL_API_KEY", "kunci-rahasia-internal")
    llm = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="")
    client = TestClient(create_app(llm_client=llm))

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


def test_health_endpoint() -> None:
    llm = OpenAICompatibleClient(base_url="https://mock.local/v1", api_key="abc")
    client = TestClient(create_app(llm_client=llm))

    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {
        "success": True,
        "data": {"status": "ok", "llm_configured": True, "version": "0.1.0"},
    }
