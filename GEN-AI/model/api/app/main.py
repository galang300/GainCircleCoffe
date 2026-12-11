"""
REST API FastAPI: klasifikasi status kas Gain Circle Coffee (SEHAT / WASPADA / KRITIS).

Dokumentasi interaktif (Swagger): http://localhost:8000/docs
Jalankan lokal : uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import hmac
import logging
import os
from typing import Any

from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.schemas import (BatchResponse, ForecastRequest, ForecastResponse, ModelInfo, NoDataResponse,
                         PredictRequest, PredictResponse)
from app.service import (RATIO_SEHAT_MAX, RATIO_WASPADA_MAX, ForecastService, ModelService,
                         ModelUnavailableError)

APP_VERSION = "1.0.0"
MAX_BATCH = 1000
logger = logging.getLogger(__name__)


class UnauthorizedInternalError(Exception):
    pass


def _verify_internal_key(x_internal_service_key: str | None = Header(default=None)) -> None:
    """Opsional: aktif jika INTERNAL_API_KEY diset (sama seperti layanan asisten)."""
    expected = os.getenv("INTERNAL_API_KEY", "").strip()
    if expected and not hmac.compare_digest(x_internal_service_key or "", expected):
        raise UnauthorizedInternalError()


def _error(status_code: int, code: str, message: str, **extra: Any) -> JSONResponse:
    body: dict[str, Any] = {"code": code, "message": message, **extra}
    return JSONResponse(status_code=status_code, content={"success": False, "error": body})


def _periode(req: PredictRequest) -> str | None:
    if req.period_start and req.period_end:
        return f"{req.period_start}/{req.period_end}"
    return None


def _cek_data(req: PredictRequest) -> str | None:
    """Kembalikan alasan BELUM_ADA_DATA, atau None jika data cukup."""
    if not req.is_period_complete:
        return "period_incomplete"
    if req.revenue_7d_idr is None or (req.cogs_7d_idr + req.payroll_7d_idr + req.operating_7d_idr) == 0:
        return "missing_revenue_or_expense"
    if req.revenue_7d_idr == 0:
        return "revenue_zero_needs_owner_rule"   # omzet 0 / tutup: perlu aturan owner, jangan otomatis KRITIS
    return None


def create_app(service: ModelService | None = None, forecast_service: ForecastService | None = None) -> FastAPI:
    app = FastAPI(
        title="Gain Circle Coffee - Klasifikasi Status Kas",
        version=APP_VERSION,
        description=(
            "Mengklasifikasikan status kas periode 7 hari menjadi **SEHAT / WASPADA / KRITIS** dari omzet dan "
            "pengeluaran per kategori, beserta kategori penyebabnya.\n\n"
            "Label memakai ambang rasio pengeluaran/omzet (≤70% Sehat, 70–90% Waspada, "
            ">90% Kritis) yang sudah disetujui owner. Model dilatih dengan data sintetis.\n\n"
            "`POST /forecast` meramal rasio pengeluaran/omzet **minggu depan** (regresi) dari 7 hari terakhir."
        ),
    )
    try:
        app.state.service = service or ModelService()
    except ModelUnavailableError as exc:
        logger.error("Model gagal dimuat: %s", exc)
        app.state.service = None
    try:
        app.state.forecast = forecast_service or ForecastService()
    except ModelUnavailableError as exc:
        logger.error("Model forecasting gagal dimuat: %s", exc)
        app.state.forecast = None

    def get_service() -> ModelService:
        if app.state.service is None:
            raise ModelUnavailableError("Model belum termuat")
        return app.state.service

    @app.exception_handler(RequestValidationError)
    async def validation_handler(_r: Request, exc: RequestValidationError) -> JSONResponse:
        fields = {".".join(str(p) for p in e.get("loc", []) if p != "body") or "body": e.get("msg", "Input tidak valid")
                  for e in exc.errors()}
        return _error(422, "VALIDATION", "Ada isian yang perlu diperbaiki.", fields=fields)

    @app.exception_handler(ModelUnavailableError)
    async def model_unavailable_handler(_r: Request, _exc: ModelUnavailableError) -> JSONResponse:
        return _error(503, "MODEL_UNAVAILABLE", "Layanan model sedang tidak tersedia. Coba lagi nanti.")

    @app.exception_handler(UnauthorizedInternalError)
    async def unauthorized_handler(_r: Request, _exc: UnauthorizedInternalError) -> JSONResponse:
        return _error(401, "UNAUTHORIZED", "Kunci layanan internal tidak valid.")

    def _satu(req: PredictRequest, svc: ModelService) -> dict:
        alasan = _cek_data(req)
        if alasan:
            return NoDataResponse(reason=alasan, assessment_period=_periode(req),
                                  model_version=svc.model_version).model_dump()
        hasil = svc.predict([req.model_dump(include={"revenue_7d_idr", "cogs_7d_idr",
                                                     "payroll_7d_idr", "operating_7d_idr"})])[0]
        hasil.update(assessment_period=_periode(req), source_type=req.source_type)
        return hasil

    @app.get("/", tags=["info"])
    def index() -> dict:
        return {"service": "Klasifikasi status kas Gain Circle Coffee", "version": APP_VERSION,
                "docs": "/docs", "endpoints": ["GET /health", "GET /model/info", "POST /predict", "POST /predict/batch",
                                               "POST /forecast"]}

    @app.get("/health", tags=["info"])
    def health() -> dict:
        svc = app.state.service
        return {"status": "ok" if svc else "degraded", "model_loaded": svc is not None,
                "model": svc.model_name if svc else None, "model_version": svc.model_version if svc else None,
                "forecast_loaded": app.state.forecast is not None}

    @app.get("/model/info", response_model=ModelInfo, tags=["info"])
    def model_info(svc: ModelService = Depends(get_service)) -> dict:
        return {"model_name": svc.model_name, "model_version": svc.model_version, "target": svc.target,
                "features": svc.features, "metrics": svc.metrics, "versions": svc.versions,
                "thresholds": {"sehat_max": RATIO_SEHAT_MAX, "waspada_max": RATIO_WASPADA_MAX}}

    @app.post("/predict", response_model=PredictResponse | NoDataResponse, tags=["prediksi"],
              dependencies=[Depends(_verify_internal_key)])
    def predict(req: PredictRequest, svc: ModelService = Depends(get_service)) -> dict:
        return _satu(req, svc)

    @app.post("/predict/batch", response_model=BatchResponse, tags=["prediksi"],
              dependencies=[Depends(_verify_internal_key)])
    def predict_batch(reqs: list[PredictRequest], svc: ModelService = Depends(get_service)) -> Any:
        if not reqs or len(reqs) > MAX_BATCH:
            return _error(422, "VALIDATION", f"Jumlah data harus 1–{MAX_BATCH}.")
        hasil = [_satu(r, svc) for r in reqs]
        return {"count": len(hasil), "predictions": hasil}

    @app.post("/forecast", response_model=ForecastResponse, tags=["prediksi"],
              dependencies=[Depends(_verify_internal_key)])
    def forecast(req: ForecastRequest) -> dict:
        if app.state.forecast is None:
            raise ModelUnavailableError("Model forecasting belum termuat")
        return app.state.forecast.forecast(req.model_dump())

    return app


app = create_app()