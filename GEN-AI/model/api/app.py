"""
REST API Flask untuk serving model prediksi status kesehatan keuangan minggu depan.

Endpoint:
    GET  /          -> info singkat API
    GET  /health    -> cek apakah model sudah termuat
    POST /predict   -> prediksi untuk satu data (objek JSON) atau banyak data (list JSON)

Jalankan lokal :  python app.py
Jalankan server:  gunicorn app:app --bind 0.0.0.0:$PORT
"""
import os

import joblib
import pandas as pd
from flask import Flask, jsonify, request

VALID_STATUS = ("SEHAT", "WASPADA", "KRITIS")
NUMERIC_FIELDS = ("revenue_7d_idr", "cogs_7d_idr", "payroll_7d_idr", "operating_7d_idr")
REQUIRED_FIELDS = NUMERIC_FIELDS
OPTIONAL_FIELDS = ("status_current_week",)

# Ambang rasio biaya / pendapatan yang dipakai dataset untuk memberi label status
# (target_definition = NEXT_WEEK_PROVISIONAL_70_90; cocok 100% dengan data)
RATIO_SEHAT_MAX = 0.70
RATIO_WASPADA_MAX = 0.90


def status_from_ratio(ratio):
    """Tentukan status dari rasio biaya / pendapatan dengan aturan yang sama seperti dataset."""
    if ratio < RATIO_SEHAT_MAX:
        return "SEHAT"
    if ratio <= RATIO_WASPADA_MAX:
        return "WASPADA"
    return "KRITIS"

# Lokasi file model: default = folder yang sama dengan app.py,
# jadi API tetap jalan dari folder mana pun perintahnya dijalankan
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_DIR = os.environ.get("MODEL_DIR", BASE_DIR)

app = Flask(__name__)
app.json.sort_keys = False  # pertahankan urutan field di response JSON


class ModelWrapper:
    """Menyatukan preprocessor + model agar bisa dipanggil seperti satu pipeline."""

    def __init__(self, preprocessor, model):
        self.preprocessor = preprocessor
        self.model = model
        self.classes_ = model.classes_

    def predict(self, X):
        return self.model.predict(self.preprocessor.transform(X))

    def predict_proba(self, X):
        return self.model.predict_proba(self.preprocessor.transform(X))


def load_model():
    """
    Muat model sekali saat server menyala.
    Opsi 1: model_bundle.joblib (hasil sel ekspor di notebook)
    Opsi 2: tiga file terpisah hasil notebook:
            best_model_optional.pkl, preprocessor_optional.pkl, model_info_optional.pkl
    """
    bundle_path = os.path.join(MODEL_DIR, "model_bundle.joblib")
    if os.path.exists(bundle_path):
        bundle = joblib.load(bundle_path)
        return bundle["pipeline"], bundle

    model = joblib.load(os.path.join(MODEL_DIR, "best_model_optional.pkl"))
    preprocessor = joblib.load(os.path.join(MODEL_DIR, "preprocessor_optional.pkl"))
    info = joblib.load(os.path.join(MODEL_DIR, "model_info_optional.pkl"))
    return ModelWrapper(preprocessor, model), info


pipeline, bundle = load_model()
label_map = {int(k): v for k, v in bundle["label_map"].items()}
feature_order = bundle["features"]


class ValidationError(Exception):
    """Input dari client tidak valid (dikembalikan sebagai HTTP 400)."""


def validate_item(item, index=None):
    """Periksa satu data input dan kembalikan versi yang sudah dibersihkan."""
    where = f"data ke-{index}: " if index is not None else ""

    if not isinstance(item, dict):
        raise ValidationError(f"{where}setiap data harus berupa objek JSON")

    missing = [f for f in REQUIRED_FIELDS if f not in item]
    if missing:
        raise ValidationError(f"{where}field wajib tidak ada: {', '.join(missing)}")

    clean = {}
    for field in NUMERIC_FIELDS:
        value = item[field]
        # bool adalah turunan int di Python, jadi ditolak secara eksplisit
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValidationError(f"{where}'{field}' harus berupa angka")
        if value < 0:
            raise ValidationError(f"{where}'{field}' tidak boleh negatif")
        clean[field] = float(value)

    if clean["revenue_7d_idr"] <= 0:
        raise ValidationError(f"{where}'revenue_7d_idr' harus lebih dari 0")

    raw_status = item.get("status_current_week")
    if raw_status is None or str(raw_status).strip() == "":
        # Status minggu ini tidak dikirim → hitung dari rasio biaya / pendapatan minggu ini
        expense = clean["cogs_7d_idr"] + clean["payroll_7d_idr"] + clean["operating_7d_idr"]
        clean["status_current_week"] = status_from_ratio(expense / clean["revenue_7d_idr"])
        clean["status_source"] = "dihitung_dari_rasio"
        return clean

    status = str(raw_status).strip().upper()
    if status not in VALID_STATUS:
        raise ValidationError(
            f"{where}'status_current_week' harus salah satu dari {', '.join(VALID_STATUS)} "
            "atau dikosongkan"
        )
    clean["status_current_week"] = status
    clean["status_source"] = "input"
    return clean


def build_features(items):
    """Hitung fitur turunan persis seperti cara dataset dibuat."""
    df = pd.DataFrame(items)
    df["expense_7d_idr"] = df["cogs_7d_idr"] + df["payroll_7d_idr"] + df["operating_7d_idr"]
    df["expense_revenue_ratio"] = df["expense_7d_idr"] / df["revenue_7d_idr"]
    df["net_operating_margin_proxy_idr"] = df["revenue_7d_idr"] - df["expense_7d_idr"]
    return df


def predict(items):
    df = build_features(items)
    X = df[feature_order]
    pred = pipeline.predict(X)
    proba = pipeline.predict_proba(X)
    classes = [label_map[int(c)] for c in pipeline.classes_]

    results = []
    for i, row in df.iterrows():
        results.append({
            "predicted_status_next_week": label_map[int(pred[i])],
            "confidence": round(float(proba[i].max()), 4),
            "probabilities": {cls: round(float(p), 4) for cls, p in zip(classes, proba[i])},
            "status_current_week": row["status_current_week"],
            # "input" = dikirim client, "dihitung_dari_rasio" = dihitung otomatis oleh API
            "status_current_week_source": row["status_source"],
            "derived_features": {
                "expense_7d_idr": round(float(row["expense_7d_idr"]), 2),
                "expense_revenue_ratio": round(float(row["expense_revenue_ratio"]), 4),
                "net_operating_margin_proxy_idr": round(float(row["net_operating_margin_proxy_idr"]), 2),
            },
        })
    return results


@app.get("/")
def index():
    return jsonify({
        "service": "Prediksi status kesehatan keuangan minggu depan",
        "model": bundle.get("model_name"),
        "endpoints": {"GET /health": "cek status", "POST /predict": "prediksi"},
        "required_fields": list(REQUIRED_FIELDS),
        "optional_fields": {
            "status_current_week": "SEHAT/WASPADA/KRITIS; jika kosong dihitung dari rasio "
                                   "biaya/pendapatan (<0,70 SEHAT, 0,70-0,90 WASPADA, >0,90 KRITIS)"
        },
        "status_values": list(VALID_STATUS),
    })


@app.get("/health")
def health():
    return jsonify({"status": "ok", "model_loaded": True, "model": bundle.get("model_name")})


@app.post("/predict")
def predict_endpoint():
    payload = request.get_json(silent=True)
    if payload is None:
        return jsonify({"error": "Body harus berupa JSON (Content-Type: application/json)"}), 400

    try:
        if isinstance(payload, list):
            if not payload:
                raise ValidationError("list data tidak boleh kosong")
            if len(payload) > 1000:
                raise ValidationError("maksimal 1000 data per request")
            items = [validate_item(item, i) for i, item in enumerate(payload)]
            return jsonify({"count": len(items), "predictions": predict(items)})

        item = validate_item(payload)
        return jsonify(predict([item])[0])
    except ValidationError as e:
        return jsonify({"error": str(e)}), 400


@app.errorhandler(404)
def not_found(_):
    return jsonify({"error": "Endpoint tidak ditemukan"}), 404


@app.errorhandler(405)
def method_not_allowed(_):
    return jsonify({"error": "Method tidak diizinkan untuk endpoint ini"}), 405


@app.errorhandler(500)
def server_error(_):
    return jsonify({"error": "Terjadi kesalahan di server"}), 500


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=False)