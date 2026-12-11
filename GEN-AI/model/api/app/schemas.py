"""Skema request/response. Dipakai FastAPI untuk validasi dan dokumentasi Swagger (/docs)."""
from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictFloat, StrictInt

Angka = StrictInt | StrictFloat   # menolak string ("100") dan boolean (true/false)
Status = Literal["SEHAT", "WASPADA", "KRITIS"]


class PredictRequest(BaseModel):
    model_config = ConfigDict(
        extra="ignore",
        json_schema_extra={"examples": [{
            "period_start": "2026-11-16",
            "period_end": "2026-11-22",
            "is_period_complete": True,
            "source_type": "synthetic_demo",
            "revenue_7d_idr": 11000000,
            "cogs_7d_idr": 2400000,
            "payroll_7d_idr": 1500000,
            "operating_7d_idr": 1300000,
        }]},
    )

    revenue_7d_idr: Angka | None = Field(None, ge=0, description="Total omzet 7 hari (Rp). Kosong/0 -> BELUM_ADA_DATA")
    cogs_7d_idr: Angka = Field(..., ge=0, description="Bahan baku 7 hari (Rp)")
    payroll_7d_idr: Angka = Field(..., ge=0, description="Gaji & upah 7 hari (Rp)")
    operating_7d_idr: Angka = Field(..., ge=0, description="Sewa, utilitas, marketing, peralatan, lainnya 7 hari (Rp)")
    period_start: date | None = None
    period_end: date | None = None
    is_period_complete: bool = Field(True, description="false -> BELUM_ADA_DATA")
    source_type: str = Field("synthetic_demo", description="synthetic_demo | owner_aggregate | public_synthetic")


class Factor(BaseModel):
    category: str
    value: float


class ExpenseItem(BaseModel):
    category: str
    amount_idr: float
    share_of_revenue: float


class TopCategory(BaseModel):
    name: str
    share: float = Field(description="Porsi kategori ini terhadap total pengeluaran")


class DerivedFeatures(BaseModel):
    expense_7d_idr: float
    expense_revenue_ratio: float
    net_operating_margin_proxy_idr: float


class PredictResponse(BaseModel):
    status: Status
    status_basis: str
    confidence: float
    probabilities: dict[str, float]
    ratio: float
    rule_status: Status = Field(description="Status menurut aturan rasio 70/90, untuk transparansi")
    main_factor: str
    factors: list[Factor] = Field(description="Kontribusi tiap kategori terhadap risiko (positif = mendorong ke KRITIS, negatif = ke SEHAT)")
    top_category: TopCategory
    expense_breakdown: list[ExpenseItem]
    derived_features: DerivedFeatures
    assessment_period: str | None = None
    source_type: str
    model_version: str
    is_production_validated: bool
    warnings: list[str]


class NoDataResponse(BaseModel):
    status: Literal["BELUM_ADA_DATA"] = "BELUM_ADA_DATA"
    reason: Literal["missing_revenue_or_expense", "revenue_zero_needs_owner_rule", "period_incomplete"]
    assessment_period: str | None = None
    model_version: str | None = None


class BatchResponse(BaseModel):
    count: int
    predictions: list[PredictResponse | NoDataResponse]


class ModelInfo(BaseModel):
    model_name: str
    model_version: str
    target: str
    features: list[str]
    thresholds: dict[str, float]
    metrics: dict
    versions: dict

class ForecastRequest(BaseModel):
    model_config = ConfigDict(
        extra="ignore",
        json_schema_extra={"examples": [{
            "revenue_7d_idr": 11000000,
            "cogs_7d_idr": 4400000,
            "payroll_7d_idr": 2000000,
            "operating_7d_idr": 1800000,
            "revenue_prev_7d_idr": 10500000,
        }]},
    )

    revenue_7d_idr: Angka = Field(..., gt=0, description="Omzet 7 hari terakhir (Rp)")
    cogs_7d_idr: Angka = Field(..., ge=0, description="Bahan baku 7 hari terakhir (Rp)")
    payroll_7d_idr: Angka = Field(..., ge=0, description="Gaji & upah 7 hari terakhir (Rp)")
    operating_7d_idr: Angka = Field(..., ge=0, description="Operasional 7 hari terakhir (Rp)")
    revenue_prev_7d_idr: Angka | None = Field(
        None, ge=0, description="Omzet 7 hari sebelumnya (Rp). Kosong/0 -> perubahan omzet dianggap 0")


class ForecastResponse(BaseModel):
    predicted_ratio: float = Field(description="Ramalan rasio pengeluaran/omzet minggu depan")
    predicted_status: Status = Field(description="Status dari ramalan rasio memakai ambang 70/90")
    range_low: float = Field(description="Ramalan dikurangi MAE uji")
    range_high: float = Field(description="Ramalan ditambah MAE uji")
    current_ratio: float
    current_status: Status
    trend: Literal["naik", "turun", "stabil"]
    model_name: str
    model_version: str
    mae_test: float
    beats_baseline: bool
    warnings: list[str]
