from typing import Annotated, Any, Literal
from pydantic import AliasChoices, BaseModel, BeforeValidator, Field, field_validator

CashStatus = Literal["sehat", "waspada", "kritis", "belum"]
ClassifiedStatus = Literal["sehat", "waspada", "kritis"]


def _normalize_cash_status(value: Any) -> Any:
    if isinstance(value, str):
        return value.strip().lower()
    return value


NormalizedCashStatus = Annotated[CashStatus, BeforeValidator(_normalize_cash_status)]
NormalizedClassifiedStatus = Annotated[ClassifiedStatus, BeforeValidator(_normalize_cash_status)]


class TopCategory(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    share: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


class CashflowSummary(BaseModel):
    status: NormalizedCashStatus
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
    status: NormalizedCashStatus
    ratio: float = Field(ge=0.0, allow_inf_nan=False)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False)
    factor: str | None = Field(default=None, max_length=160)


class ModelProbabilities(BaseModel):
    sehat: float = Field(ge=0.0, le=1.0, allow_inf_nan=False, validation_alias=AliasChoices("SEHAT", "sehat"))
    waspada: float = Field(ge=0.0, le=1.0, allow_inf_nan=False, validation_alias=AliasChoices("WASPADA", "waspada"))
    kritis: float = Field(ge=0.0, le=1.0, allow_inf_nan=False, validation_alias=AliasChoices("KRITIS", "kritis"))


class ModelFactor(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    value: float = Field(allow_inf_nan=False)


class ModelPrediction(BaseModel):
    """Respons POST /predict layanan model (GEN-AI/model/api); field lain diabaikan."""

    status: NormalizedClassifiedStatus
    confidence: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    probabilities: ModelProbabilities | None = None
    main_factor: str | None = Field(default=None, max_length=80)
    factors: list[ModelFactor] = Field(default_factory=list, max_length=10)
    model_version: str | None = Field(default=None, max_length=60)


class CashflowContext(BaseModel):
    summary: CashflowSummary
    categories: list[CategoryBreakdown] = Field(default_factory=list, max_length=20)
    shap: list[ShapFactor] = Field(default_factory=list, max_length=20)
    series: list[SeriesPoint] = Field(default_factory=list, max_length=24)
    history: list[HistoryItem] = Field(default_factory=list, max_length=24)
    model_prediction: ModelPrediction | None = None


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
