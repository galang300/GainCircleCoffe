import hmac
import logging
import os
import threading
from pathlib import Path
from typing import Any
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from app import intent_classifier
from app.llm_client import OpenAICompatibleClient
from app.retriever import retrieval_backend, retrieve
from app.schemas import AssistantRequest
from app.service import AIUnavailableError, answer_question

APP_VERSION = "0.2.0"
logger = logging.getLogger(__name__)

load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)


class UnauthorizedInternalError(Exception):
    pass


def _verify_internal_key(x_internal_service_key: str | None = Header(default=None)) -> None:
    expected = os.getenv("INTERNAL_API_KEY", "").strip()
    if expected and not hmac.compare_digest(x_internal_service_key or "", expected):
        raise UnauthorizedInternalError()


def _error_response(status_code: int, code: str, message: str, **extra: Any) -> JSONResponse:
    error_body: dict[str, Any] = {"code": code, "message": message}
    error_body.update(extra)
    return JSONResponse(
        status_code=status_code,
        content={"success": False, "error": error_body},
    )


def _warm_up() -> None:
    """Muat model embedding, indeks FAISS, dan model intent agar request pertama tidak timeout."""
    try:
        intent_classifier.predict("status kas bulan ini")
        retrieve("status kas bulan ini", "tanya_status_kas")
        logger.info("Model intent & RAG siap (%s)", retrieval_backend())
    except Exception:  # pragma: no cover - jangan gagalkan startup
        logger.exception("Pemanasan model gagal")


def create_app(llm_client: OpenAICompatibleClient | None = None) -> FastAPI:
    app = FastAPI(
        title="Gain Circle Cashflow Assistant (RAG)",
        version=APP_VERSION,
        description=(
            "Asisten AI Arus Kas untuk owner Gain Circle Coffee. Alur: guardrails -> model klasifikasi intent "
            "(embedding multilingual + Logistic Regression) -> RAG (FAISS) -> LLM dengan prompt terstruktur "
            "dan few-shot -> validasi konsistensi status. Dipanggil server-ke-server oleh backend Express."
        ),
    )
    app.state.llm_client = llm_client or OpenAICompatibleClient()
    if os.getenv("WARMUP", "1") != "0":
        threading.Thread(target=_warm_up, daemon=True).start()

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = ".".join(str(part) for part in err.get("loc", []) if part != "body")
            fields[loc or "body"] = err.get("msg", "Input tidak valid.")
        return _error_response(422, "VALIDATION", "Ada isian yang perlu diperbaiki.", fields=fields)

    @app.exception_handler(AIUnavailableError)
    async def ai_unavailable_handler(_request: Request, exc: AIUnavailableError) -> JSONResponse:
        return _error_response(
            503,
            "AI_UNAVAILABLE",
            "Asisten sedang sibuk (kuota API). Coba lagi sebentar ya.",
            meta={"fallback": exc.fallback},
        )

    @app.exception_handler(UnauthorizedInternalError)
    async def unauthorized_handler(_request: Request, _exc: UnauthorizedInternalError) -> JSONResponse:
        return _error_response(401, "UNAUTHORIZED", "Kunci layanan internal tidak valid.")

    @app.exception_handler(Exception)
    async def unhandled_handler(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error in cashflow assistant", exc_info=exc)
        return _error_response(500, "SERVER_ERROR", "Server sedang bermasalah.")

    @app.get("/health")
    async def health() -> dict:
        client: OpenAICompatibleClient = app.state.llm_client
        return {
            "success": True,
            "data": {
                "status": "ok",
                "llm_configured": bool(client.api_key.strip()),
                "version": APP_VERSION,
                "intent": intent_classifier.info().get("backend"),
                "retrieval": retrieval_backend(),
            },
        }

    @app.post("/internal/v1/assistant/answer", dependencies=[Depends(_verify_internal_key)])
    async def assistant_answer(payload: AssistantRequest) -> dict:
        result = await answer_question(payload, app.state.llm_client)
        return {"success": True, "data": result.model_dump()}

    return app


app = create_app()
