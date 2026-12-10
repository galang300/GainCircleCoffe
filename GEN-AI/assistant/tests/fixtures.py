import httpx
from fastapi.testclient import TestClient
from app.llm_client import OpenAICompatibleClient
from app.main import create_app


def make_test_client(
    transport: httpx.AsyncBaseTransport | None = None,
    api_key: str = "test-key",
) -> TestClient:
    llm = OpenAICompatibleClient(
        base_url="https://mock.local/v1",
        api_key=api_key,
        transport=transport,
    )
    return TestClient(create_app(llm_client=llm))


def make_model_prediction(status: str = "WASPADA", main_factor: str = "Bahan baku") -> dict:
    """Bentuk respons POST /predict layanan model (GEN-AI/model/api), termasuk field tambahan."""
    status_key = status.upper()
    others = [s for s in ("SEHAT", "WASPADA", "KRITIS") if s != status_key]
    probabilities = {status_key: 0.78, others[0]: 0.04, others[1]: 0.18}
    return {
        "status": status_key,
        "status_basis": "MODEL_CLASSIFIER_PROVISIONAL_70_90",
        "confidence": probabilities[status_key],
        "probabilities": probabilities,
        "ratio": 0.82,
        "rule_status": status_key,
        "main_factor": main_factor,
        "factors": [
            {"category": "Bahan baku", "value": 14.7},
            {"category": "Gaji & upah", "value": 4.9},
            {"category": "Omzet", "value": -2.5},
            {"category": "Operasional", "value": -14.8},
        ],
        "model_version": "status-kas-20261206",
    }


def make_waspada_context() -> dict:
    return {
        "summary": {
            "status": "waspada",
            "ratio": 0.82,
            "confidence": 0.87,
            "inflow": 41_500_000,
            "outflow": 34_000_000,
            "top_category": {"name": "Bahan baku", "share": 0.46},
            "main_factor": "Rasio & bahan baku",
            "period_label": "Desember 2026 (s.d. 3)",
            "updated_at": "2026-12-03T00:00:00+07:00",
        },
        "categories": [
            {"category": "Bahan baku", "total": 15_640_000},
            {"category": "Gaji & upah", "total": 7_480_000},
            {"category": "Sewa & utilitas", "total": 4_760_000},
            {"category": "Marketing & event", "total": 2_720_000},
            {"category": "Peralatan & perawatan", "total": 2_040_000},
            {"category": "Lainnya", "total": 1_360_000},
        ],
        "shap": [
            {"label": "Rasio pengeluaran / omzet", "value": 0.41},
            {"label": "Proporsi bahan baku", "value": 0.29},
            {"label": "Lonjakan marketing / event", "value": 0.12},
            {"label": "Omzet terakhir", "value": -0.15},
        ],
        "series": [
            {"label": "Nov", "inflow": 88_000_000, "outflow": 70_000_000},
            {"label": "Des", "inflow": 41_500_000, "outflow": 34_000_000},
        ],
        "history": [
            {
                "at": "2026-11-26T08:00:00+07:00",
                "status": "sehat",
                "ratio": 0.66,
                "confidence": 0.91,
                "factor": "Omzet naik, bahan baku stabil",
            }
        ],
    }


def make_sehat_context() -> dict:
    return {
        "summary": {
            "status": "sehat",
            "ratio": 0.62,
            "confidence": 0.91,
            "inflow": 50_000_000,
            "outflow": 31_000_000,
            "top_category": {"name": "Bahan baku", "share": 0.42},
            "main_factor": "Omzet stabil",
            "period_label": "November 2026",
            "updated_at": "2026-11-30T23:00:00+07:00",
        },
        "categories": [{"category": "Bahan baku", "total": 13_020_000}],
        "shap": [{"label": "Rasio pengeluaran / omzet", "value": -0.35}],
        "series": [],
        "history": [],
    }


def make_kritis_context() -> dict:
    return {
        "summary": {
            "status": "kritis",
            "ratio": 0.95,
            "confidence": 0.89,
            "inflow": 30_000_000,
            "outflow": 28_500_000,
            "top_category": {"name": "Bahan baku", "share": 0.50},
            "main_factor": "Rasio melewati 90%",
            "period_label": "Desember 2026 (s.d. 3)",
            "updated_at": "2026-12-03T00:00:00+07:00",
        },
        "categories": [{"category": "Bahan baku", "total": 14_250_000}],
        "shap": [{"label": "Rasio pengeluaran / omzet", "value": 0.58}],
        "series": [],
        "history": [],
    }


def make_no_data_context() -> dict:
    return {
        "summary": {
            "status": "belum",
            "ratio": None,
            "confidence": None,
            "inflow": 0,
            "outflow": 0,
            "top_category": None,
            "main_factor": None,
            "period_label": "Desember 2026 (s.d. 3)",
            "updated_at": None,
        },
        "categories": [],
        "shap": [],
        "series": [],
        "history": [],
    }
