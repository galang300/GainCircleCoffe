from typing import Literal
from pydantic import BaseModel, Field, field_validator

CashStatus = Literal["sehat", "waspada", "kritis", "belum"]


class TopCategory(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    share: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class CashflowSummary(BaseModel):
    status: CashStatus
    ratio: float | None = Field(default=None, ge=0.0, allow_inf_nan=False)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False)
    inflow: float | None = Field(default=None, ge=0.0, allow_inf_nan=False)
    outflow: float | None = Field(default=None, ge=0.0, allow_inf_nan=False)
    top_category: TopCategory | None = None
    main_factor: str | None = Field(default=None, max_length=160)
    period_label: str = Field(default="Periode berjalan", min_length=1, max_length=80)
    updated_at: str | None = Field(default=None, max_length=40)


class CategoryBreakdown(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    total: float = Field(ge=0.0, allow_inf_nan=False)


class ShapFactor(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    value: float = Field(allow_inf_nan=False)


class SeriesPoint(BaseModel):
    label: str = Field(min_length=1, max_length=40)
    inflow: float = Field(ge=0.0, allow_inf_nan=False)
    outflow: float = Field(ge=0.0, allow_inf_nan=False)


class HistoryItem(BaseModel):
    at: str = Field(min_length=1, max_length=40)
    status: CashStatus
    ratio: float = Field(ge=0.0, allow_inf_nan=False)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False)
    factor: str | None = Field(default=None, max_length=160)


class CashflowContext(BaseModel):
    summary: CashflowSummary
    categories: list[CategoryBreakdown] = Field(default_factory=list, max_length=20)
    shap: list[ShapFactor] = Field(default_factory=list, max_length=20)
    series: list[SeriesPoint] = Field(default_factory=list, max_length=24)
    history: list[HistoryItem] = Field(default_factory=list, max_length=24)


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
