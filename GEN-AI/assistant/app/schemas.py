from typing import Literal
from pydantic import BaseModel, Field, field_validator

CashStatus = Literal["sehat", "waspada", "kritis", "belum"]


class TopCategory(BaseModel):
    name: str
    share: float


class CashflowSummary(BaseModel):
    status: CashStatus
    ratio: float | None = None
    confidence: float | None = None
    inflow: float | None = None
    outflow: float | None = None
    top_category: TopCategory | None = None
    main_factor: str | None = None
    period_label: str = "Periode berjalan"
    updated_at: str | None = None


class CategoryBreakdown(BaseModel):
    category: str
    total: float


class ShapFactor(BaseModel):
    label: str
    value: float


class SeriesPoint(BaseModel):
    label: str
    inflow: float
    outflow: float


class HistoryItem(BaseModel):
    at: str
    status: CashStatus
    ratio: float
    confidence: float | None = None
    factor: str | None = None


class CashflowContext(BaseModel):
    summary: CashflowSummary
    categories: list[CategoryBreakdown] = Field(default_factory=list)
    shap: list[ShapFactor] = Field(default_factory=list)
    series: list[SeriesPoint] = Field(default_factory=list)
    history: list[HistoryItem] = Field(default_factory=list)


class AssistantRequest(BaseModel):
    text: str
    context: CashflowContext

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Pertanyaan tidak boleh kosong.")
        if len(cleaned) > 300:
            raise ValueError("Pertanyaan maksimal 300 karakter.")
        return cleaned


class AssistantData(BaseModel):
    text: str
    intent: str
    intent_score: float
    sources: list[str]
    created_at: str
