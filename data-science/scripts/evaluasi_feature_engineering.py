"""Evaluasi pengaruh feature engineering (*_share) pada data_model_sintetis.csv."""
from pathlib import Path
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import GroupKFold, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.utils.class_weight import compute_sample_weight
from xgboost import XGBClassifier

DATA_PATH = Path(__file__).resolve().parents[2] / "GEN-AI" / "model" / "data" / "data_model_sintetis.csv"
RANDOM_STATE = 42
ORDER = ["SEHAT", "WASPADA", "KRITIS"]
LABEL_MAP = {s: i for i, s in enumerate(ORDER)}

df = pd.read_csv(DATA_PATH).sort_values(["scenario_id", "week_start"]).reset_index(drop=True)
for kat in ["cogs", "payroll", "operating"]:
    df[f"{kat}_share"] = df[f"{kat}_7d_idr"] / df["revenue_7d_idr"]

train_df = df[df["split_group"] == "TRAIN"].reset_index(drop=True)
val_df = df[df["split_group"] == "VALIDATION"].reset_index(drop=True)
test_df = df[df["split_group"] == "TEST"].reset_index(drop=True)

y_train = train_df["status_current_week"].map(LABEL_MAP)
y_val = val_df["status_current_week"].map(LABEL_MAP)
y_test = test_df["status_current_week"].map(LABEL_MAP)
groups_train = train_df["scenario_id"]
sample_weight_train = compute_sample_weight("balanced", y_train)
cv = GroupKFold(n_splits=4)

BASE_FEATS = ["revenue_7d_idr", "cogs_7d_idr", "payroll_7d_idr", "operating_7d_idr"]
ENG_FEATS = BASE_FEATS + ["cogs_share", "payroll_share", "operating_share"]

rows = []
for set_name, feats in [
    ("Tanpa FE (4 fitur nominal)", BASE_FEATS),
    ("Dengan FE (7 fitur: + *_share)", ENG_FEATS),
]:
    models = {
        "Logistic Regression": LogisticRegression(max_iter=5000, class_weight="balanced", random_state=RANDOM_STATE),
        "Random Forest": RandomForestClassifier(n_estimators=300, class_weight="balanced", random_state=RANDOM_STATE),
        "XGBoost": XGBClassifier(eval_metric="mlogloss", random_state=RANDOM_STATE, verbosity=0),
    }
    for name, clf in models.items():
        prep = ColumnTransformer([("num", Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())]), feats)])
        pipe = Pipeline([("prep", prep), ("clf", clf)])
        fit_params = {"clf__sample_weight": sample_weight_train} if name == "XGBoost" else {}
        scores = cross_val_score(pipe, train_df[feats], y_train, groups=groups_train, cv=cv, scoring="f1_macro", params=fit_params)
        pipe.fit(train_df[feats], y_train, **fit_params)
        pv = pipe.predict(val_df[feats])
        pt = pipe.predict(test_df[feats])
        rows.append({
            "Set Fitur": set_name,
            "Model": name,
            "CV F1 mean": round(float(scores.mean()), 4),
            "CV F1 std": round(float(scores.std()), 4),
            "Val F1 macro": round(float(f1_score(y_val, pv, average="macro")), 4),
            "Test F1 macro": round(float(f1_score(y_test, pt, average="macro")), 4),
            "Test Accuracy": round(float(accuracy_score(y_test, pt)), 4),
        })

print(pd.DataFrame(rows).to_string(index=False))
