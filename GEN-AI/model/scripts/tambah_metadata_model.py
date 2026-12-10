"""Lengkapi model_bundle.joblib dengan versi, metrik data uji, dan versi library.

Model (pipeline) TIDAK dilatih ulang: skrip hanya mengevaluasi pipeline yang sudah ada pada
split TEST bawaan (3 kafe yang tidak dilihat saat latih), lalu menyimpan metadata agar
GET /model/info dan dashboard dapat menampilkan versi serta F1-score.

Jalankan dari folder GEN-AI/model:
    api/.venv/bin/python scripts/tambah_metadata_model.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "data_model_sintetis.csv"
BUNDLE = ROOT / "api" / "models" / "model_bundle.joblib"
MODEL_VERSION = "status-kas-20261206"


def main() -> None:
    bundle = joblib.load(BUNDLE)
    label_map: dict[int, str] = bundle["label_map"]
    order = [label_map[i] for i in sorted(label_map)]
    to_idx = {s: i for i, s in label_map.items()}

    df = pd.read_csv(DATA, encoding="utf-8-sig")
    for kat in ("cogs", "payroll", "operating"):
        df[f"{kat}_share"] = df[f"{kat}_7d_idr"] / df["revenue_7d_idr"]
    test = df[df["split_group"] == "TEST"]

    y_true = test["status_current_week"].map(to_idx).to_numpy()
    y_pred = bundle["pipeline"].predict(test[bundle["features"]])
    per_class = f1_score(y_true, y_pred, average=None, labels=list(range(len(order))))

    metrics = {
        "dataset": "TEST (split_group bawaan, 3 kafe tidak terlihat saat latih)",
        "n_test": int(len(test)),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, y_pred)), 4),
        "f1_macro": round(float(f1_score(y_true, y_pred, average="macro")), 4),
        "f1_per_class": {s: round(float(v), 4) for s, v in zip(order, per_class)},
        "confusion_matrix": {"labels": order, "matrix": confusion_matrix(y_true, y_pred).tolist()},
    }

    bundle["model_version"] = MODEL_VERSION
    bundle["metrics"] = metrics
    bundle["versions"] = {
        "python": sys.version.split()[0],
        "scikit-learn": sklearn.__version__,
        "numpy": np.__version__,
        "pandas": pd.__version__,
    }
    joblib.dump(bundle, BUNDLE)
    print(json.dumps({"model_version": MODEL_VERSION, **metrics}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
