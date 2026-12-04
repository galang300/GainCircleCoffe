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


def make_model_prediction(
    predicted: str = "KRITIS",
    current: str = "WASPADA",
    margin_idr: float = 1_900_000.0,
) -> dict:
    predicted_key = predicted.upper()
    other_keys = [status for status in ("SEHAT", "WASPADA", "KRITIS") if status != predicted_key]
    probabilities = {predicted_key: 0.78, other_keys[0]: 0.04, other_keys[1]: 0.18}
    return {
        "predicted_status_next_week": predicted,
        "confidence": probabilities[predicted_key],
        "probabilities": probabilities,
        "status_current_week": current,
        "status_current_week_source": "dihitung_dari_rasio",
        "derived_features": {
            "expense_7d_idr": 9_100_000.0,
            "expense_revenue_ratio": 0.8273,
            "net_operating_margin_proxy_idr": margin_idr,
        },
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
