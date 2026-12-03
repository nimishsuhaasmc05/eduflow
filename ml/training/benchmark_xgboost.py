"""
Development & CI Benchmark Pipeline for EduFlow XGBoost Classifier.
Trains an XGBoost model using the synthetic benchmark generator to verify ML pipeline mechanics,
feature order, and edge inference.

STRICT DESIGNATION:
Saves metadata with: training_data_type = 'SYNTHETIC_BENCHMARK'
Must NEVER be presented as real empirical evaluation.
"""

import os
import sys
import json
from datetime import datetime, timezone
import numpy as np
import pandas as pd
import joblib
from typing import Dict, Any

import xgboost as xgb
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score, f1_score, precision_score, recall_score

from ml.feature_schema import FEATURE_NAMES, LABEL_NAMES, LABEL_TO_ID, ID_TO_LABEL
from ml.preprocessing.dataset_converter import DatasetConverter
from ml.training.benchmark_generator import generate_benchmark_dataset


def train_benchmark_xgboost(
    data_dir: str = "ml/data",
    model_dir: str = "ml/models",
    random_seed: int = 42
) -> Dict[str, Any]:
    os.makedirs(data_dir, exist_ok=True)
    os.makedirs(model_dir, exist_ok=True)

    print("\n" + "=" * 65)
    print("DEVELOPMENT BENCHMARK TRAINING PIPELINE (SYNTHETIC BENCHMARK)")
    print("=" * 65)
    print("NOTE: This pipeline trains on synthetic benchmark data for CI/CD and development testing ONLY.")
    print("=" * 65 + "\n")

    df = generate_benchmark_dataset(samples_per_class=800, num_subjects=40, random_seed=random_seed)
    benchmark_path = os.path.join(data_dir, "learner_state_features.csv")
    df.to_csv(benchmark_path, index=False)
    print(f"[Benchmark] Generated {len(df)} feature windows across 40 subjects -> {benchmark_path}")

    # Subject-Independent Splitting
    train_df, val_df, test_df = DatasetConverter.subject_level_split(
        df, subject_col="source_subject_id", test_size=0.15, val_size=0.15, random_seed=random_seed
    )

    X_train = train_df[FEATURE_NAMES].values
    y_train = train_df["label_id"].values

    X_val = val_df[FEATURE_NAMES].values
    y_val = val_df["label_id"].values

    X_test = test_df[FEATURE_NAMES].values
    y_test = test_df["label_id"].values

    print(f"[Benchmark] Partitions: Train={len(X_train)}, Val={len(X_val)}, Test={len(X_test)}")

    model = xgb.XGBClassifier(
        n_estimators=120,
        max_depth=4,
        learning_rate=0.08,
        subsample=0.85,
        colsample_bytree=0.85,
        objective="multi:softprob",
        num_class=len(LABEL_NAMES),
        random_state=random_seed,
        eval_metric="mlogloss"
    )

    print("[Benchmark] Fitting XGBClassifier on synthetic benchmark...")
    model.fit(
        X_train,
        y_train,
        eval_set=[(X_val, y_val)],
        verbose=False
    )

    y_pred = model.predict(X_test)
    acc = float(accuracy_score(y_test, y_pred))
    f1_macro = float(f1_score(y_test, y_pred, average="macro", zero_division=0))
    f1_weighted = float(f1_score(y_test, y_pred, average="weighted", zero_division=0))
    prec_macro = float(precision_score(y_test, y_pred, average="macro", zero_division=0))
    rec_macro = float(recall_score(y_test, y_pred, average="macro", zero_division=0))
    cm = confusion_matrix(y_test, y_pred).tolist()

    report_dict = classification_report(y_test, y_pred, target_names=LABEL_NAMES, output_dict=True, zero_division=0)

    print("\n" + "=" * 65)
    print("BENCHMARK MODEL EVALUATION REPORT (SYNTHETIC DATA ONLY)")
    print("=" * 65)
    print(f"Data Source:        SYNTHETIC_BENCHMARK")
    print(f"Test Accuracy:      {acc * 100:.2f}%")
    print(f"Test Macro F1:      {f1_macro:.4f}")
    print("=" * 65)

    # Save Artifacts & Explicit Synthetic Provenance
    json_model_path = os.path.join(model_dir, "xgboost_learner_state.json")
    joblib_model_path = os.path.join(model_dir, "xgboost_learner_state.joblib")
    meta_path = os.path.join(model_dir, "model_metadata.json")

    model.save_model(json_model_path)
    joblib.dump(model, joblib_model_path)

    importances = model.feature_importances_
    feat_imp = {feat: float(imp) for feat, imp in zip(FEATURE_NAMES, importances)}

    metadata = {
        "model_type": "XGBClassifier",
        "training_data_type": "SYNTHETIC_BENCHMARK",
        "dataset_name": "synthetic_benchmark_v1",
        "dataset_source": "synthetic_benchmark_generator",
        "source_files": ["ml/training/benchmark_generator.py"],
        "number_of_subjects": 40,
        "number_of_samples": len(df),
        "labels_used": LABEL_NAMES,
        "features_used": FEATURE_NAMES,
        "split_method": "subject_level_split",
        "training_timestamp": datetime.now(timezone.utc).isoformat(),
        "n_estimators": 120,
        "max_depth": 4,
        "samples_trained": len(X_train),
        "samples_val": len(X_val),
        "samples_tested": len(X_test),
        "test_metrics": {
            "accuracy": acc,
            "f1_macro": f1_macro,
            "f1_weighted": f1_weighted,
            "precision_macro": prec_macro,
            "recall_macro": rec_macro
        },
        "confusion_matrix": cm,
        "classification_report": report_dict,
        "feature_importances": feat_imp
    }

    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    print(f"\nBenchmark artifacts saved with training_data_type: 'SYNTHETIC_BENCHMARK':")
    print(f"  - {json_model_path}")
    print(f"  - {joblib_model_path}")
    print(f"  - {meta_path}")

    return metadata


if __name__ == "__main__":
    train_benchmark_xgboost()
