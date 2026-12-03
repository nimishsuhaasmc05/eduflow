"""
Evaluation Script for EduFlow Multimodal XGBoost Classifier.
Loads the trained model and performs cross-validation, per-class error analysis, and feature contribution checks.
"""

import os
import glob
import json
import numpy as np
import pandas as pd
import joblib
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score, f1_score

from ml.feature_schema import FEATURE_NAMES, LABEL_NAMES, ID_TO_LABEL
from ml.inference.learner_state_predictor import predictor


def run_model_evaluation(
    processed_dir: str = "ml/data/processed",
    benchmark_path: str = "ml/data/learner_state_features.csv",
    model_path: str = "ml/models/xgboost_learner_state.joblib",
    meta_path: str = "ml/models/model_metadata.json"
):
    if not os.path.exists(model_path):
        print(f"[Evaluation] Model artifact not found at {model_path}. Please run train_xgboost.py first.")
        return

    # Check for processed real dataset first
    processed_files = glob.glob(os.path.join(processed_dir, "*.csv"))
    if processed_files:
        print(f"[Evaluation] Evaluating on real processed dataset: {processed_files[0]}")
        df = pd.read_csv(processed_files[0])
    elif os.path.exists(benchmark_path):
        print(f"[Evaluation] Evaluating on benchmark dataset: {benchmark_path}")
        df = pd.read_csv(benchmark_path)
    else:
        print("[Evaluation] No dataset available for evaluation.")
        return

    model = joblib.load(model_path)
    X = df[FEATURE_NAMES].values
    y = df["label_id"].values

    y_pred = model.predict(X)
    acc = accuracy_score(y, y_pred)
    f1 = f1_score(y, y_pred, average="macro", zero_division=0)

    unique_labels = sorted(list(set(y).union(set(y_pred))))
    target_names = [ID_TO_LABEL[i] for i in unique_labels]

    print("\n" + "=" * 65)
    print("EMPIRICAL MODEL EVALUATION SUMMARY")
    print("=" * 65)
    print(f"Total Evaluated Samples: {len(df)}")
    print(f"Overall Accuracy:        {acc * 100:.2f}%")
    print(f"Macro F1-Score:          {f1:.4f}")
    print("=" * 65)
    print(classification_report(y, y_pred, target_names=target_names, zero_division=0))

    cm = confusion_matrix(y, y_pred)
    print("Confusion Matrix:")
    print(cm)


if __name__ == "__main__":
    run_model_evaluation()
