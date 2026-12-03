# Experimental Setup

## 1. Software & Compute Environment

- **OS / Hardware:** Windows local CPU environment (`backend\.venv_new`).
- **Training & Evaluation Stack:** Python `3.12.10`, PyTorch `2.14.1+cpu`, `scikit-learn` `1.9.0`, `numpy` `2.5.1`, `pandas` `3.0.5`, `matplotlib` `3.11.1`.
- **ONNX Export & Verification Stack (`export_recovery/.venv_ort`):** `onnx` `1.23.2`, `onnxruntime` `1.32.0` (`CPUExecutionProvider`).

---

## 2. Training Hyperparameters & Protocols

| Protocol | Split Strategy | Seeds | Epochs | Batch Size | Optimizer | Loss & Selection Metric |
|---|---|---|---:|---:|---|---|
| **Candidate A** (`XGBoost`) | `32/7/7` (`2,631 / 507 / 495`) | `42` | `100` trees | Full | `lr=0.05, max_depth=4` | `multi:softprob` (`mlogloss`) |
| **Candidate C** (`Bi-GRU`) | `32/7/7` (`2,631 / 507 / 495`) | `42` | — | — | — | Unweighted / Regularized / Class-weighted |
| **Candidate B `2D`** (`Exp E–H`) | `32/7/7` (`2,631 / 507 / 495`) | `42, 100, 2024, 777, 9999` | `20` | `32` | `AdamW(lr=1e-3, wd=1e-3)` | Class-weighted CE (`3.83:1` binary); `val_macro_f1` |
| **Milestone 3** (`G-Raw`, `G-Delta-Causal`, `G-ClipCenter-Oracle`) | 5-fold outer / 4-fold inner `StratifiedGroupKFold` (`46` subj, fold 0 val) | `42, 100, 2024` | `15` | `32` | `AdamW(lr=1e-3, wd=1e-3)` | Binary: Unweighted CE (`inner_val_pr_auc`); 4-class: Weighted CE (`inner_val_macro_f1`) |
| **Milestone 5B** (`G-Raw`, `G-CausalL2`) | 5-fold outer / **full 4-fold inner-OOF** `StratifiedGroupKFold` (`46` subj, `120` runs) | `42, 100, 2024` | `15` | `32` | `AdamW(lr=1e-3, wd=1e-3)` | Unweighted CE; `inner_val_pr_auc`; total runtime `232.2 min` |

---

## 3. Calibration & Threshold Selection Protocols

- **Milestone 2D/2E (`Exp G`):** Default threshold `t = 0.50` vs. validation-tuned (`mean t = 0.51`, maximizing `val` Macro F1). No Platt scaling.
- **Milestone 5B (`G-Raw`, `G-CausalL2`):**
  1. For each `(model, outer_fold, seed)`, concatenate logits from all `4` inner validation folds (`100%` of outer-train clips).
  2. Fit **Platt Scaling** (`LogisticRegression(C=1.0)`) on inner-OOF `(logit_1 - logit_0)`.
  3. Sweep threshold grid `0.10` to `0.90` (step `0.01`, `81` points) to maximize inner-OOF **Macro F1** (ties broken by closest to `0.50`, then lowest threshold).
  4. Evaluate untouched `outer_test` clips using the 4-inner-model mean logits + frozen Platt model + frozen threshold.
