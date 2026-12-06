"""Logika inti: memuat model, menghitung fitur, prediksi status kas, dan faktor penyebab."""
from __future__ import annotations

import os
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_MODEL_PATH = BASE_DIR / "models" / "model_bundle.joblib"

# Aturan label provisional (sama dengan dataset, belum disetujui owner)
RATIO_SEHAT_MAX = 0.70     # rasio <= 0,70        -> SEHAT
RATIO_WASPADA_MAX = 0.90   # 0,70 < rasio <= 0,90 -> WASPADA, > 0,90 -> KRITIS
NEAR_THRESHOLD = 0.03      # jarak ke ambang yang memicu peringatan "mepet ambang"

# Nama kategori untuk ditampilkan ke owner (pemetaan 6 kategori Express ada di KONTRAK_FASTAPI.md)
KATEGORI = {
    "revenue": "Omzet",
    "cogs": "Bahan baku",
    "payroll": "Gaji & upah",
    "operating": "Operasional",
}
EXPENSE_FIELDS = ("cogs_7d_idr", "payroll_7d_idr", "operating_7d_idr")


class ModelUnavailableError(Exception):
    """Model belum termuat (file tidak ada atau gagal dibaca)."""


def status_from_ratio(ratio: float) -> str:
    if ratio <= RATIO_SEHAT_MAX:
        return "SEHAT"
    if ratio <= RATIO_WASPADA_MAX:
        return "WASPADA"
    return "KRITIS"


def build_features(items: list[dict]) -> pd.DataFrame:
    """Hitung fitur turunan persis seperti di notebook pelatihan."""
    df = pd.DataFrame(items)
    df["expense_7d_idr"] = df[list(EXPENSE_FIELDS)].sum(axis=1)
    df["expense_revenue_ratio"] = df["expense_7d_idr"] / df["revenue_7d_idr"]
    df["net_operating_margin_proxy_idr"] = df["revenue_7d_idr"] - df["expense_7d_idr"]
    for kat in ("cogs", "payroll", "operating"):
        df[f"{kat}_share"] = df[f"{kat}_7d_idr"] / df["revenue_7d_idr"]
    return df


def _kategori_fitur(nama_fitur: str) -> str:
    return KATEGORI.get(nama_fitur.split("_")[0], nama_fitur)


class ModelService:
    def __init__(self, model_path: str | Path | None = None):
        path = Path(model_path or os.getenv("MODEL_PATH") or DEFAULT_MODEL_PATH)
        if not path.exists():
            raise ModelUnavailableError(f"File model tidak ditemukan: {path}")
        bundle = joblib.load(path)
        self.pipeline = bundle["pipeline"]
        self.features: list[str] = list(bundle["features"])
        self.label_map = {int(k): v for k, v in bundle["label_map"].items()}
        self.model_name: str = bundle.get("model_name", "unknown")
        self.model_version: str = bundle.get("model_version", "unversioned")
        self.metrics: dict = bundle.get("metrics", {})
        self.target: str = bundle.get("target", "")
        self.versions: dict = bundle.get("versions", {})
        self._cek_versi()

    def _cek_versi(self) -> None:
        """Peringatkan jika versi scikit-learn berbeda dengan saat model disimpan (file .joblib bisa rusak/beda hasil)."""
        import logging
        import sklearn
        dilatih = self.versions.get("scikit-learn")
        if dilatih and dilatih != sklearn.__version__:
            logging.getLogger(__name__).warning(
                "Versi scikit-learn berbeda: model dilatih dengan %s, server memakai %s. "
                "Samakan di requirements.txt.", dilatih, sklearn.__version__)

    # ---------- faktor penyebab ----------
    def _contributions(self, X: pd.DataFrame) -> np.ndarray:
        """Kontribusi tiap fitur terhadap RISIKO, yaitu skor KRITIS dikurangi skor SEHAT.

        Positif = mendorong ke arah KRITIS, negatif = mendorong ke arah SEHAT.
        Arah risiko dipakai (bukan skor kelas tengah WASPADA) karena status bersifat berurutan,
        sehingga penjelasannya konsisten untuk ketiga status.
        """
        prep = self.pipeline.named_steps["prep"]
        clf = self.pipeline.named_steps["clf"]
        Xt = np.asarray(prep.transform(X), dtype=float)
        inv = {v: k for k, v in self.label_map.items()}
        kelas = list(clf.classes_)
        i_kritis, i_sehat = kelas.index(inv["KRITIS"]), kelas.index(inv["SEHAT"])
        if hasattr(clf, "coef_"):
            # Model linear: (koef KRITIS - koef SEHAT) x nilai terstandardisasi (setara SHAP linear)
            return Xt * (clf.coef_[i_kritis] - clf.coef_[i_sehat])
        if clf.__class__.__name__ == "XGBClassifier":
            from xgboost import DMatrix
            contrib = clf.get_booster().predict(DMatrix(Xt), pred_contribs=True)  # TreeSHAP
            return contrib[:, i_kritis, :-1] - contrib[:, i_sehat, :-1]
        if hasattr(clf, "feature_importances_"):
            return np.tile(clf.feature_importances_, (len(Xt), 1))
        return np.zeros((len(Xt), len(self.features)))

    def _faktor_per_kategori(self, contrib_row: np.ndarray) -> list[dict]:
        per_kat: dict[str, float] = {}
        for nama, nilai in zip(self.features, contrib_row):
            kat = _kategori_fitur(nama)
            per_kat[kat] = per_kat.get(kat, 0.0) + float(nilai)
        urut = sorted(per_kat.items(), key=lambda kv: kv[1], reverse=True)
        return [{"category": k, "value": round(v, 4)} for k, v in urut]

    # ---------- prediksi ----------
    def predict(self, items: list[dict]) -> list[dict]:
        df = build_features(items)
        X = df[self.features]
        proba = self.pipeline.predict_proba(X)
        classes = [self.label_map[int(c)] for c in self.pipeline.classes_]
        pred_idx = proba.argmax(axis=1)
        contrib = self._contributions(X)

        results = []
        for i, row in df.iterrows():
            status = classes[pred_idx[i]]
            ratio = float(row["expense_revenue_ratio"])
            rule_status = status_from_ratio(ratio)
            factors = self._faktor_per_kategori(contrib[i])
            expense_factors = [f for f in factors if f["category"] != KATEGORI["revenue"]]

            warnings = ["Ambang 70%/90% masih aturan contoh; belum disetujui owner."]
            jarak = min(abs(ratio - RATIO_SEHAT_MAX), abs(ratio - RATIO_WASPADA_MAX))
            if jarak <= NEAR_THRESHOLD:
                warnings.append(f"Rasio {ratio:.1%} berada dekat ambang status; pantau pengeluaran berikutnya.")
            if status != rule_status:
                warnings.append(f"Prediksi model ({status}) berbeda dengan aturan rasio ({rule_status}).")

            breakdown = [
                {
                    "category": KATEGORI[f.split("_")[0]],
                    "amount_idr": float(row[f]),
                    "share_of_revenue": round(float(row[f]) / float(row["revenue_7d_idr"]), 4),
                }
                for f in EXPENSE_FIELDS
            ]
            top = max(breakdown, key=lambda b: b["amount_idr"])

            results.append({
                "status": status,
                "status_basis": "MODEL_CLASSIFIER_PROVISIONAL_70_90",
                "confidence": round(float(proba[i].max()), 4),
                "probabilities": {c: round(float(p), 4) for c, p in zip(classes, proba[i])},
                "ratio": round(ratio, 4),
                "rule_status": rule_status,
                # WASPADA/KRITIS: kategori biaya yang paling menaikkan risiko
                # SEHAT: faktor yang paling menjaga status tetap sehat (kontribusi paling negatif)
                "main_factor": (expense_factors[0]["category"] if status != "SEHAT" and expense_factors
                                else factors[-1]["category"]),
                "factors": factors,
                "top_category": {"name": top["category"],
                                 "share": round(top["amount_idr"] / float(row["expense_7d_idr"]), 4)
                                 if row["expense_7d_idr"] > 0 else 0.0},
                "expense_breakdown": breakdown,
                "derived_features": {
                    "expense_7d_idr": float(row["expense_7d_idr"]),
                    "expense_revenue_ratio": round(ratio, 4),
                    "net_operating_margin_proxy_idr": float(row["net_operating_margin_proxy_idr"]),
                },
                "model_version": self.model_version,
                "is_production_validated": False,
                "warnings": warnings,
            })
        return results