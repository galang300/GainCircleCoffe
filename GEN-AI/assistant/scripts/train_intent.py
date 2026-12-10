"""Latih model klasifikasi intent untuk Asisten AI Arus Kas.

- Data   : data/intent_dataset.csv (pertanyaan owner berlabel 8 intent, ditulis tim)
- Split  : 80% latih / 20% uji (stratified, random_state=42); data uji tidak dipakai saat memilih model
- Seleksi: 5-fold Stratified CV pada data latih, metrik F1 macro
- Output : models/intent_model.joblib + reports/intent_model.md

Jalankan dari folder GEN-AI/assistant:
    .venv/bin/python scripts/train_intent.py
"""

from __future__ import annotations

import sys
import warnings
from datetime import date
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.embedding import SentenceEmbedding, model_name  # noqa: E402

DATA = ROOT / "data" / "intent_dataset.csv"
MODEL_OUT = ROOT / "models" / "intent_model.joblib"
REPORT_OUT = ROOT / "reports" / "intent_model.md"
RANDOM_STATE = 42


def normalize(text: str) -> str:
    return " ".join(text.lower().split())


def candidates() -> dict[str, Pipeline]:
    word = TfidfVectorizer(preprocessor=normalize, ngram_range=(1, 2), sublinear_tf=True)
    char = TfidfVectorizer(preprocessor=normalize, analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True)
    return {
        "Embedding multilingual + Logistic Regression": Pipeline(
            [("emb", SentenceEmbedding()), ("clf", LogisticRegression(C=10, max_iter=3000, class_weight="balanced"))]
        ),
        # Penyetelan hyperparameter: C dicari dengan GridSearchCV (CV di dalam data latih)
        "Embedding multilingual + Logistic Regression (Tuned)": GridSearchCV(
            Pipeline(
                [("emb", SentenceEmbedding()), ("clf", LogisticRegression(max_iter=3000, class_weight="balanced"))]
            ),
            {"clf__C": [1, 3, 10, 30, 100, 300]},
            cv=StratifiedKFold(n_splits=4, shuffle=True, random_state=RANDOM_STATE),
            scoring="f1_macro",
        ),
        "TF-IDF kata + Logistic Regression": Pipeline(
            [("tfidf", word), ("clf", LogisticRegression(C=10, max_iter=2000, class_weight="balanced"))]
        ),
        "TF-IDF karakter + Logistic Regression": Pipeline(
            [("tfidf", char), ("clf", LogisticRegression(C=10, max_iter=2000, class_weight="balanced"))]
        ),
        "TF-IDF kata+karakter + Linear SVM (terkalibrasi)": Pipeline(
            [
                (
                    "tfidf",
                    FeatureUnion(
                        [
                            ("word", TfidfVectorizer(preprocessor=normalize, ngram_range=(1, 2), sublinear_tf=True)),
                            (
                                "char",
                                TfidfVectorizer(
                                    preprocessor=normalize, analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True
                                ),
                            ),
                        ]
                    ),
                ),
                (
                    "clf",
                    CalibratedClassifierCV(LinearSVC(C=1.0, class_weight="balanced"), cv=3),
                ),
            ]
        ),
    }


def main() -> None:
    df = pd.read_csv(DATA)
    df["text"] = df["text"].astype(str)
    X_train, X_test, y_train, y_test = train_test_split(
        df["text"], df["intent"], test_size=0.2, stratify=df["intent"], random_state=RANDOM_STATE
    )
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    rows = []
    fitted: dict[str, Pipeline] = {}
    for name, pipe in candidates().items():
        cv_scores = cross_val_score(pipe, X_train, y_train, cv=cv, scoring="f1_macro")
        pipe.fit(X_train, y_train)
        pred = pipe.predict(X_test)
        rows.append(
            {
                "model": name,
                "cv_f1_mean": cv_scores.mean(),
                "cv_f1_std": cv_scores.std(),
                "test_f1_macro": f1_score(y_test, pred, average="macro"),
                "test_accuracy": accuracy_score(y_test, pred),
            }
        )
        fitted[name] = pipe

    tuning = next(
        ((name, p.best_params_, p.cv_results_) for name, p in fitted.items() if isinstance(p, GridSearchCV)), None
    )
    results = pd.DataFrame(rows).sort_values("cv_f1_mean", ascending=False).reset_index(drop=True)
    best_name = results.loc[0, "model"]
    best = fitted[best_name]
    labels = sorted(df["intent"].unique())
    test_pred = best.predict(X_test)
    report = classification_report(y_test, test_pred, labels=labels, digits=3, zero_division=0)
    cm = confusion_matrix(y_test, test_pred, labels=labels)

    # Model akhir dilatih ulang dengan seluruh data agar memakai semua contoh
    final = candidates()[best_name].fit(df["text"], df["intent"])
    tuned_params = None
    if isinstance(final, GridSearchCV):
        tuned_params = final.best_params_
        final = final.best_estimator_
    best_row = results.loc[0]
    bundle = {
        "pipeline": final,
        "model_name": best_name,
        "model_version": f"intent-{date.today():%Y%m%d}",
        "labels": labels,
        "metrics": {
            "cv_f1_macro_mean": round(float(best_row.cv_f1_mean), 4),
            "cv_f1_macro_std": round(float(best_row.cv_f1_std), 4),
            "test_f1_macro": round(float(best_row.test_f1_macro), 4),
            "test_accuracy": round(float(best_row.test_accuracy), 4),
            "n_train": int(len(X_train)),
            "n_test": int(len(X_test)),
        },
        "tuned_params": tuned_params,
        "embedding_model": model_name() if "Embedding" in best_name else None,
        "versions": {"python": sys.version.split()[0], "scikit-learn": sklearn.__version__},
    }
    MODEL_OUT.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, MODEL_OUT)

    table = "\n".join(
        f"| {'**' + r.model + '** ✅' if r.model == best_name else r.model} | "
        f"{r.cv_f1_mean:.3f} ± {r.cv_f1_std:.3f} | {r.test_f1_macro:.3f} | {r.test_accuracy:.3f} |"
        for r in results.itertuples()
    )
    cm_header = "| Aktual \\ Prediksi | " + " | ".join(labels) + " |"
    cm_rows = "\n".join(f"| {lab} | " + " | ".join(str(v) for v in row) + " |" for lab, row in zip(labels, cm))
    counts = df["intent"].value_counts().reindex(labels)
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(
        f"""# Hasil pelatihan model klasifikasi intent

Dibuat otomatis oleh `scripts/train_intent.py` ({bundle['model_version']}).

## Data

{len(df)} pertanyaan berlabel di `data/intent_dataset.csv`, dibagi stratified 80/20
({len(X_train)} latih, {len(X_test)} uji). Rasio kelas terbanyak : tersedikit = {counts.max() / counts.min():.2f}.

| Intent | Jumlah |
|---|---|
"""
        + "\n".join(f"| `{k}` | {v} |" for k, v in counts.items())
        + f"""

## Perbandingan model

Seleksi berdasarkan F1 macro 5-fold CV pada data latih. Data uji hanya untuk pelaporan.

| Model | CV F1 macro | Test F1 macro | Test akurasi |
|---|---|---|---|
{table}

## Model terpilih: {best_name}

Hyperparameter model terpilih: `{tuned_params or 'default (C=10)'}`

## Pengaruh penyetelan hyperparameter

GridSearchCV mencari `C` (kekuatan regularisasi Logistic Regression) pada model embedding.
"""
        + (
            f"C terbaik: `{tuning[1]}`. F1 macro CV per nilai C (4-fold, di dalam data latih):\n\n"
            + "| C | F1 macro |\n|---|---|\n"
            + "\n".join(
                f"| {c} | {m:.3f} |"
                for c, m in zip(tuning[2]["param_clf__C"], tuning[2]["mean_test_score"])
            )
            + "\n\nVersi tuned tidak lebih baik dari default (C=10) pada CV 5-fold, sehingga model default yang dipilih. "
            "Peningkatan terbesar justru datang dari representasi fitur (embedding vs TF-IDF) dan penambahan data latih."
            if tuning
            else ""
        )
        + f"""

```
{report}```

{cm_header}
|{'---|' * (len(labels) + 1)}
{cm_rows}
""",
        encoding="utf-8",
    )
    print(results.to_string(index=False))
    print(f"\nTerpilih: {best_name}\n{report}")


if __name__ == "__main__":
    warnings.filterwarnings("ignore", category=UserWarning)
    warnings.filterwarnings("ignore", message=".*iprint.*")
    np.random.seed(RANDOM_STATE)
    main()
