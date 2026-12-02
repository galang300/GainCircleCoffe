import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from app.llm_client import OpenAICompatibleClient
from app.schemas import AssistantRequest
from app.service import AIUnavailableError, answer_question

load_dotenv(Path(__file__).resolve().parent.parent / ".env", override=False)


class UnauthorizedInternalError(Exception):
    pass


def _verify_internal_key(x_internal_service_key: str | None = Header(default=None)) -> None:
    expected = os.getenv("INTERNAL_API_KEY", "").strip()
    if expected and x_internal_service_key != expected:
        raise UnauthorizedInternalError()


def create_app(llm_client: OpenAICompatibleClient | None = None) -> FastAPI:
    app = FastAPI(title="Gain Circle Cashflow Assistant (RAG)", version="0.1.0")
    app.state.llm_client = llm_client

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = ".".join(str(part) for part in err.get("loc", []) if part != "body")
            fields[loc or "body"] = err.get("msg", "Input tidak valid.")
        return JSONResponse(
            status_code=422,
            content={
                "success": False,
                "error": {
                    "code": "VALIDATION",
                    "message": "Ada isian yang perlu diperbaiki.",
                    "fields": fields,
                },
            },
        )

    @app.exception_handler(AIUnavailableError)
    async def ai_unavailable_handler(_request: Request, exc: AIUnavailableError) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={
                "success": False,
                "error": {
                    "code": "AI_UNAVAILABLE",
                    "message": "Asisten sedang sibuk (kuota API). Coba lagi sebentar ya.",
                    "meta": {"fallback": exc.fallback},
                },
            },
        )

    @app.exception_handler(UnauthorizedInternalError)
    async def unauthorized_handler(_request: Request, _exc: UnauthorizedInternalError) -> JSONResponse:
        return JSONResponse(
            status_code=401,
            content={
                "success": False,
                "error": {
                    "code": "UNAUTHORIZED",
                    "message": "Kunci layanan internal tidak valid.",
                },
            },
        )

    @app.get("/health")
    async def health() -> dict:
        client = app.state.llm_client or OpenAICompatibleClient()
        return {
            "success": True,
            "data": {
                "status": "ok",
                "llm_configured": bool(client.api_key.strip()),
                "version": "0.1.0",
            },
        }

    @app.post("/internal/v1/assistant/answer", dependencies=[Depends(_verify_internal_key)])
    async def assistant_answer(payload: AssistantRequest) -> dict:
        client = app.state.llm_client or OpenAICompatibleClient()
        result = await answer_question(payload, client)
        return {"success": True, "data": result.model_dump()}

    return app


app = create_app()
