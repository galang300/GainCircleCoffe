"""Uji API klasifikasi status kas. Jalankan dari folder api/:  pytest"""
import pytest
from fastapi.testclient import TestClient

from app.main import create_app

NORMAL = {"revenue_7d_idr": 11_000_000, "cogs_7d_idr": 2_400_000,
          "payroll_7d_idr": 1_500_000, "operating_7d_idr": 1_300_000}


@pytest.fixture(scope="module")
def client():
    return TestClient(create_app())


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["model_loaded"] is True


def test_model_info(client):
    body = client.get("/model/info").json()
    assert body["thresholds"] == {"sehat_max": 0.70, "waspada_max": 0.90}
    assert "cogs_share" in body["features"]


def test_swagger_tersedia(client):
    assert client.get("/docs").status_code == 200
    assert "/predict" in client.get("/openapi.json").json()["paths"]


# Skenario dari Rencana Pengujian Project Plan (bagian F)
@pytest.mark.parametrize("data, status, faktor", [
    (NORMAL, "SEHAT", None),
    ({**NORMAL, "cogs_7d_idr": 6_000_000}, "WASPADA", "Bahan baku"),          # lonjakan bahan baku
    ({**NORMAL, "payroll_7d_idr": 5_500_000}, "WASPADA", "Gaji & upah"),      # lonjakan gaji
    ({"revenue_7d_idr": 8_000_000, "cogs_7d_idr": 3_500_000,
      "payroll_7d_idr": 3_000_000, "operating_7d_idr": 2_500_000}, "KRITIS", None),  # pengeluaran > pemasukan
])
def test_skenario_project_plan(client, data, status, faktor):
    body = client.post("/predict", json=data).json()
    assert body["status"] == status
    assert body["status"] == body["rule_status"]
    if faktor:
        assert body["main_factor"] == faktor


def test_field_response_lengkap(client):
    body = client.post("/predict", json={**NORMAL, "period_start": "2026-11-16", "period_end": "2026-11-22"}).json()
    for f in ("status", "confidence", "probabilities", "ratio", "main_factor", "factors",
              "top_category", "expense_breakdown", "model_version", "warnings"):
        assert f in body
    assert body["assessment_period"] == "2026-11-16/2026-11-22"
    assert body["is_production_validated"] is False


@pytest.mark.parametrize("data, reason", [
    ({**NORMAL, "revenue_7d_idr": 0}, "revenue_zero_needs_owner_rule"),
    ({k: v for k, v in NORMAL.items() if k != "revenue_7d_idr"}, "missing_revenue_or_expense"),
    ({**NORMAL, "cogs_7d_idr": 0, "payroll_7d_idr": 0, "operating_7d_idr": 0}, "missing_revenue_or_expense"),
    ({**NORMAL, "is_period_complete": False}, "period_incomplete"),
])
def test_belum_ada_data(client, data, reason):
    r = client.post("/predict", json=data)
    assert r.status_code == 200
    assert r.json()["status"] == "BELUM_ADA_DATA" and r.json()["reason"] == reason


@pytest.mark.parametrize("data", [
    {**NORMAL, "cogs_7d_idr": -1},          # negatif
    {**NORMAL, "payroll_7d_idr": "1500000"},  # string
    {**NORMAL, "operating_7d_idr": True},   # boolean
    {k: v for k, v in NORMAL.items() if k != "cogs_7d_idr"},  # field wajib hilang
])
def test_input_tidak_valid(client, data):
    r = client.post("/predict", json=data)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION"


def test_batch(client):
    r = client.post("/predict/batch", json=[NORMAL, {**NORMAL, "revenue_7d_idr": 0}])
    body = r.json()
    assert r.status_code == 200 and body["count"] == 2
    assert body["predictions"][1]["status"] == "BELUM_ADA_DATA"


def test_peringatan_dekat_ambang(client):
    # rasio 0,71 -> dekat ambang 0,70
    body = client.post("/predict", json={"revenue_7d_idr": 10_000_000, "cogs_7d_idr": 2_500_000,
                                         "payroll_7d_idr": 1_300_000, "operating_7d_idr": 3_300_000}).json()
    assert any("dekat ambang" in w for w in body["warnings"])


def test_model_tidak_ada(tmp_path, monkeypatch):
    monkeypatch.setenv("MODEL_PATH", str(tmp_path / "tidak_ada.joblib"))
    c = TestClient(create_app())
    assert c.get("/health").json()["model_loaded"] is False
    r = c.post("/predict", json=NORMAL)
    assert r.status_code == 503 and r.json()["error"]["code"] == "MODEL_UNAVAILABLE"

# ---------- forecasting rasio minggu depan ----------
def test_forecast_sehat_stabil(client):
    body = client.post("/forecast", json={**NORMAL, "revenue_prev_7d_idr": 10_500_000}).json()
    assert body["current_status"] == "SEHAT" and body["predicted_status"] == "SEHAT"
    assert body["range_low"] <= body["predicted_ratio"] <= body["range_high"]
    assert body["model_name"] == "Random Forest Regressor" and body["beats_baseline"] is True
    assert body["warnings"] == []


def test_forecast_rasio_tinggi_tetap_tinggi(client):
    data = {"revenue_7d_idr": 8_000_000, "cogs_7d_idr": 3_500_000, "payroll_7d_idr": 3_000_000,
            "operating_7d_idr": 2_500_000, "revenue_prev_7d_idr": 9_000_000}
    body = client.post("/forecast", json=data).json()
    assert body["current_status"] == "KRITIS"
    assert body["predicted_ratio"] > 0.9


def test_forecast_tanpa_omzet_sebelumnya_diberi_peringatan(client):
    body = client.post("/forecast", json=NORMAL).json()
    assert any("sebelumnya belum ada" in w for w in body["warnings"])


@pytest.mark.parametrize("data", [
    {**NORMAL, "revenue_7d_idr": 0},
    {k: v for k, v in NORMAL.items() if k != "cogs_7d_idr"},
    {**NORMAL, "revenue_prev_7d_idr": -1},
])
def test_forecast_input_tidak_valid(client, data):
    r = client.post("/forecast", json=data)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION"


def test_forecast_model_tidak_ada(monkeypatch):
    monkeypatch.setenv("FORECAST_MODEL_PATH", "/tidak/ada.joblib")
    c = TestClient(create_app())
    assert c.get("/health").json()["forecast_loaded"] is False
    r = c.post("/forecast", json=NORMAL)
    assert r.status_code == 503 and r.json()["error"]["code"] == "MODEL_UNAVAILABLE"
    assert c.post("/predict", json=NORMAL).status_code == 200  # klasifikasi tetap jalan
