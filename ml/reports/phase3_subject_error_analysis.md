# EduFlow 2.0 — Workstream A, Phase 3: Model Error & Subject-Level Analysis

**Date:** 2026-11-28  
**Scope:** Read-only diagnostic analysis of Milestone 5B (`G-Raw` and `G-CausalL2` on DAiSEE `binary_boredom`: `3,633` clips, `46` subjects)  
**Deliverable Owner:** Phase 3 Analysis (no existing checkpoints, scalers, manifests, datasets, ONNX files, or production code were modified)

---

## 1. Evaluation Protocol

All metrics and predictions analyzed in this report come from the frozen Milestone 5B evaluation pipeline:

- **Configuration:** [`ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_config.json`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_config.json)
- **Evaluation Script:** [`ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/evaluate_milestone5b.py`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/evaluate_milestone5b.py)
- **Dataset & Split Manifest:** [`ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_folds_manifest.csv`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_folds_manifest.csv) (`3,633` unique clips across `46` subjects; `boredom_bin = 1` when `boredom_4 >= 2`, overall prevalence `0.2147`).
- **Cross-Validation:** Nested subject-disjoint `StratifiedGroupKFold` with `5` outer folds and `4` inner folds (`0` subject overlap between train, inner-val, and outer-test across all `40` scalers and `120` inner runs).
- **Models & Seeds:** `G-Raw` (raw frozen EfficientNet-B0 embeddings `e_t`) and `G-CausalL2` (strictly causal per-frame L2-normalized embeddings `e_t / (||e_t||_2 + 1e-8)`), each trained for `15` epochs (`AdamW(lr=1e-3, weight_decay=1e-3)`, unweighted `CrossEntropyLoss`, `inner_val_pr_auc` checkpoint selection) across `3` seeds `[42, 100, 2024]` (`120` total inner checkpoints).
- **Calibration & Thresholding:** For each `(model, outer_fold, seed)`, all `4` inner-validation logit sets (`100%` of outer-train clips) were concatenated to fit Platt scaling (`LogisticRegression(C=1.0)` on `logit_1 - logit_0`) and select a frozen threshold on `[0.10, 0.90]` (step `0.01`, `81` points) maximizing inner-OOF Macro F1 (ties broken by closest to `0.50`, then lowest threshold).
- **Frozen Outer-Test Evaluation:** Untouched `outer_test` clips in [`outer_predictions/`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_predictions/) were scored using the 4-inner-model mean logits + frozen Platt calibrator + frozen threshold. Outer-test labels were never used for training, scaling, calibration, or threshold selection.
- **Reproducibility Command:**
  ```powershell
  backend\.venv_new\Scripts\python.exe scratch\phase3_error_analysis.py
  ```

---

## 2. Fold-Level Results & Fold 4 Collapse Investigation

### 2.1 Verified 5-Fold Outer-Test Metrics

Values below report **3-seed mean** per outer fold (matching `evaluate_milestone5b.py` and [`milestone5b_final_evaluation_and_export_report.md`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_final_evaluation_and_export_report.md)), plus 3-seed mean probabilistic metrics (`PR-AUC`, `ROC-AUC`, `Brier`, `ECE`) and 3-seed ensemble (`ens_*`) probabilistic metrics.

#### `G-Raw` (Comparison Baseline)

| Fold | Subjs | Clips | Pos Prev | Thresh (Seeds) | Pred Pos Rate | Acc | BAcc | MF1 | P1 | R1 | F1_1 | FPR | FNR | PR-AUC | ROC-AUC | Brier | ECE | Ens PR-AUC | Ens ROC-AUC |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 8 | 699 | 0.2318 | 0.2800 (0.26/0.29/0.29) | 0.2079 | 0.7539 | 0.6365 | 0.6375 | 0.4712 | 0.4177 | 0.4332 | 0.1446 | 0.5823 | 0.4385 | 0.7516 | 0.1596 | 0.0722 | 0.4398 | 0.7541 |
| 1 | 10 | 708 | 0.2345 | 0.2667 (0.25/0.30/0.25) | 0.3611 | 0.6398 | 0.5920 | 0.5692 | 0.3263 | 0.5020 | 0.3951 | 0.3180 | 0.4980 | 0.3061 | 0.6637 | 0.1783 | 0.0827 | 0.3070 | 0.6669 |
| 2 | 8 | 712 | 0.2191 | 0.2700 (0.27/0.27/0.27) | 0.3254 | 0.6709 | 0.6063 | 0.5847 | 0.3313 | 0.4915 | 0.3956 | 0.2788 | 0.5085 | 0.3959 | 0.6725 | 0.1597 | 0.0394 | 0.3944 | 0.6729 |
| 3 | 9 | 740 | 0.2054 | 0.2900 (0.28/0.29/0.30) | 0.1716 | 0.7608 | 0.6031 | 0.6086 | 0.4023 | 0.3355 | 0.3646 | 0.1293 | 0.6645 | 0.3830 | 0.6930 | 0.1494 | 0.0276 | 0.3901 | 0.6956 |
| **4** | **11** | **774** | **0.1977** | **0.2600 (0.28/0.27/0.23)** | **0.0521** | **0.7967** | **0.5408** | **0.5278** | **0.4733** | **0.1176** | **0.1720** | **0.0360** | **0.8824** | **0.3263** | **0.6140** | **0.1560** | **0.0549** | **0.3271** | **0.6157** |

#### `G-CausalL2` (Primary Research Candidate)

| Fold | Subjs | Clips | Pos Prev | Thresh (Seeds) | Pred Pos Rate | Acc | BAcc | MF1 | P1 | R1 | F1_1 | FPR | FNR | PR-AUC | ROC-AUC | Brier | ECE | Ens PR-AUC | Ens ROC-AUC |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 8 | 699 | 0.2318 | 0.2933 (0.28/0.29/0.31) | 0.1583 | 0.7568 | 0.6032 | 0.6084 | 0.4719 | 0.3169 | 0.3683 | 0.1105 | 0.6831 | 0.4290 | 0.7435 | 0.1603 | 0.0696 | 0.4306 | 0.7443 |
| 1 | 10 | 708 | 0.2345 | 0.2667 (0.25/0.30/0.25) | 0.3804 | 0.6384 | 0.6043 | 0.5741 | 0.3317 | 0.5402 | 0.4097 | 0.3315 | 0.4598 | 0.3062 | 0.6667 | 0.1768 | 0.0832 | 0.3060 | 0.6698 |
| 2 | 8 | 712 | 0.2191 | 0.2767 (0.28/0.27/0.28) | 0.2926 | 0.6802 | 0.5931 | 0.5801 | 0.3288 | 0.4380 | 0.3753 | 0.2518 | 0.5620 | 0.3934 | 0.6698 | 0.1599 | 0.0465 | 0.3928 | 0.6708 |
| 3 | 9 | 740 | 0.2054 | 0.2867 (0.28/0.30/0.28) | 0.1878 | 0.7500 | 0.6012 | 0.6046 | 0.3909 | 0.3487 | 0.3654 | 0.1463 | 0.6513 | 0.3856 | 0.6895 | 0.1492 | 0.0274 | 0.3910 | 0.6919 |
| **4** | **11** | **774** | **0.1977** | **0.2567 (0.27/0.27/0.23)** | **0.0508** | **0.7989** | **0.5430** | **0.5341** | **0.5171** | **0.1198** | **0.1832** | **0.0338** | **0.8802** | **0.3288** | **0.6187** | **0.1562** | **0.0588** | **0.3295** | **0.6196** |

### 2.2 Why Fold 4 Collapses on Minority-Class Recall (`R1 ≈ 0.12`)

Fold 4's recall collapse (`R1 = 0.1176` in `G-Raw`, `0.1198` in `G-CausalL2`; `FNR = 0.8824` / `0.8802`) is **not** caused by an overly strict threshold — Fold 4 actually has the **lowest** frozen thresholds (`0.2600` / `0.2567`). Instead, it is driven by three compounding factors:

1. **Severe Downward Probability Shift in Outer-Test (`mean_p1 = 0.1428` / `0.1389` vs `0.2225` Inner-OOF):**
   - In Fold 4's inner-OOF (`2,859` clips), Platt-calibrated probabilities had `mean = 0.2225`, `q75 = 0.3087` (`G-Raw`) / `0.3057` (`G-CausalL2`), and `34.14%–34.49%` of clips exceeded the frozen threshold.
   - On Fold 4's `774` held-out clips (`11` subjects, `153` actual positives), the predicted probability distribution collapsed downward: `mean = 0.1428` (`G-Raw`) / `0.1389` (`G-CausalL2`), `median = 0.1354` / `0.1306`, and **`q90 = 0.2149` / `0.2100`**, leaving >90% of Fold 4 clips below the `0.260` / `0.257` decision boundary (`pred_pos_rate = 5.21%` / `5.08%`).
2. **Weakest Class Ranking (`ROC-AUC = 0.6140` / `0.6187`) + Highest Embedding Centroid Shift:**
   - Fold 4 has the lowest `ROC-AUC` of all 5 folds (`0.6140` / `0.6187` vs `0.6637–0.7516` in Folds 0–3) and the highest inner-OOF ECE (`0.0402` / `0.0468` vs `0.0213–0.0296` in Folds 0–3).
   - In 1280-D EfficientNet space, Fold 4's test centroid has the lowest cosine similarity (`0.9189`) and largest L2 distance (`1.2373`) to its outer-train centroid.
3. **Concentration of Actual Positives in Low-Baseline Subjects:**
   - Five Fold 4 subjects (`334463`, `400018`, `210058`, `110012`, `110011`) hold **`125 / 153` (`81.7%`)** of Fold 4's actual positives, yet all 5 have subject-level `mean_p1` between `0.0830` and `0.1696`. For example, `334463` (`108` clips, `26` positives) has `mean_p1 = 0.0830` (`std = 0.0114`) and `0` positive predictions across all 3 seeds; `400018` (`118` clips, `37` positives) has `mean_p1 = 0.1292` / `0.1251` and `R1 = 0.0180`.

---

## 3. 46-Subject-Level Failure Analysis

### 3.1 Summary of Extreme Failure Modes

- **Zero-Positive Prediction Subjects (0 positive predictions across all 3 seeds):**
  - **`G-Raw` (`6/46`):** `342227` (F0, F), `459999` (F0, F), `337021` (F1, F), `401835` (F3, F), `110011` (F4, M), `334463` (F4, F).
  - **`G-CausalL2` (`7/46`):** Same `6` subjects plus `110012` (F4, M).
  - These subjects span `mean_p1` from `0.0830` to `0.1617` (`std_p1 <= 0.0272`), meaning their entire clip-level probability distributions sit below the `0.26–0.29` threshold band.
- **All-Positive Prediction Subjects (100% positive predictions across all 3 seeds):**
  - **Both models (`1/46`):** `110010` (F4, M) — has only **`1` clip** (`act_pos = 1`, `mean_p1 = 0.2909` `G-Raw` / `0.2867` `G-CausalL2`).
  - Near-all-positive runner-up: `310068` (F2, M, `19` clips) with `pred_pos_rate = 0.9825`, `R1 = 1.0000`, `FPR = 0.9630`, `mean_p1 = 0.4558` / `0.4635`.
- **High-FPR Subjects (`FPR >= 0.40`):**
  - **`G-Raw` (`12/46`):** `310068` (`0.9630`), `310079` (`0.9476`), `210055` (`0.9359`), `110015` (`0.8994`), `200054` (`0.8524`), `310064` (`0.8506`), `310080` (`0.8333`), `110017` (`0.5476`), `110007` (`0.4656`), `110014` (`0.4364`), `310069` (`0.4321`), `110016` (`0.4074`).
  - **`G-CausalL2` (`11/46`):** `310068` (`0.9630`), `310079` (`0.9476`), `210055` (`0.9359`), `310064` (`0.9195`), `110015` (`0.8868`), `310080` (`0.8333`), `200054` (`0.7905`), `110017` (`0.5119`), `310069` (`0.4938`), `411021` (`0.4624`), `110014` (`0.4000`).
- **High-Confidence Clip-Level Errors (3-Seed Ensemble `p1`):**
  - **Highest-confidence False Positives (`y_true = 0`):** In `G-Raw`, **all 10 of the top 10** highest-`p1` FPs (`p1 = 0.5506–0.6106`) belong to subject `310079` (Fold 1). In `G-CausalL2`, **9 of the top 10** (`p1 = 0.5421–0.5949`) belong to `310079` (plus `303830147` at `0.5647`).
  - **Lowest-confidence False Negatives (`y_true = 1`):** Dominated by `334463` (Fold 4, `8/10` in `G-Raw`, `9/10` in `G-CausalL2`, `p1 = 0.0682–0.0776`, including `boredom_4 = 3` clip `3344630276` at `p1 = 0.0695` / `0.0686`) alongside `33702102170` (`p1 = 0.0681` / `0.0706`) and `401835015` (`p1 = 0.0776`).

### 3.2 Complete 46-Subject Table (`G-Raw` and `G-CausalL2`)

`TP/FP/TN/FN` are summed across the 3 seeds (`3 * clips` total predictions per subject); `mean_p1` and `std_p1` are computed over the 3-seed ensemble probabilities per clip.

#### `G-Raw` — All 46 Subjects

| Subject | Fold | Gender | Clips | Pos | Neg | Prev | PredPos | TP | FP | TN | FN | R1 | P1 | FPR | BAcc | mean_p1 | std_p1 |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 110001 | 0 | M | 114 | 0 | 114 | 0.0000 | 0.0819 | 0 | 28 | 314 | 0 | — | 0.0000 | 0.0819 | — | 0.2162 | 0.0417 |
| 110007 | 0 | M | 142 | 79 | 63 | 0.5563 | 0.4554 | 106 | 88 | 101 | 131 | 0.4473 | 0.5464 | 0.4656 | 0.4908 | 0.2773 | 0.0315 |
| 110014 | 0 | M | 89 | 34 | 55 | 0.3820 | 0.5056 | 63 | 72 | 93 | 39 | 0.6176 | 0.4667 | 0.4364 | 0.5906 | 0.2757 | 0.1039 |
| 110016 | 0 | M | 31 | 13 | 18 | 0.4194 | 0.3978 | 15 | 22 | 32 | 24 | 0.3846 | 0.4054 | 0.4074 | 0.4886 | 0.2814 | 0.0654 |
| 240846 | 0 | F | 89 | 8 | 81 | 0.0899 | 0.0412 | 2 | 9 | 234 | 22 | 0.0833 | 0.1818 | 0.0370 | 0.5231 | 0.2000 | 0.0338 |
| 310082 | 0 | M | 55 | 15 | 40 | 0.2727 | 0.1879 | 17 | 14 | 106 | 28 | 0.3778 | 0.5484 | 0.1167 | 0.6306 | 0.2051 | 0.0910 |
| **342227** | 0 | F | 97 | 2 | 95 | 0.0206 | **0.0000** | 0 | 0 | 285 | 6 | 0.0000 | — | 0.0000 | 0.5000 | 0.1115 | 0.0172 |
| **459999** | 0 | F | 82 | 11 | 71 | 0.1341 | **0.0000** | 0 | 0 | 213 | 33 | 0.0000 | — | 0.0000 | 0.5000 | 0.0873 | 0.0086 |
| 110008 | 1 | M | 9 | 0 | 9 | 0.0000 | 0.2963 | 0 | 8 | 19 | 0 | — | 0.0000 | 0.2963 | — | 0.2275 | 0.0319 |
| 110015 | 1 | M | 78 | 25 | 53 | 0.3205 | 0.8932 | 66 | 143 | 16 | 9 | 0.8800 | 0.3158 | 0.8994 | 0.4903 | 0.3635 | 0.0739 |
| 200048 | 1 | M | 31 | 5 | 26 | 0.1613 | 0.1290 | 4 | 8 | 70 | 11 | 0.2667 | 0.3333 | 0.1026 | 0.5821 | 0.2201 | 0.0595 |
| 210053 | 1 | M | 127 | 5 | 122 | 0.0394 | 0.0157 | 4 | 2 | 364 | 11 | 0.2667 | 0.6667 | 0.0055 | 0.6306 | 0.1247 | 0.0342 |
| 210055 | 1 | M | 34 | 8 | 26 | 0.2353 | 0.9510 | 24 | 73 | 5 | 0 | 1.0000 | 0.2474 | 0.9359 | 0.5321 | 0.3887 | 0.0715 |
| 310079 | 1 | M | 87 | 17 | 70 | 0.1954 | 0.9579 | 51 | 199 | 11 | 0 | 1.0000 | 0.2040 | 0.9476 | 0.5262 | 0.4899 | 0.0878 |
| 310083 | 1 | M | 29 | 7 | 22 | 0.2414 | 0.2414 | 7 | 14 | 52 | 14 | 0.3333 | 0.3333 | 0.2121 | 0.5606 | 0.2350 | 0.0556 |
| **337021** | 1 | F | 90 | 3 | 87 | 0.0333 | **0.0000** | 0 | 0 | 261 | 9 | 0.0000 | — | 0.0000 | 0.5000 | 0.1042 | 0.0237 |
| 411021 | 1 | F | 112 | 81 | 31 | 0.7232 | 0.3631 | 89 | 33 | 60 | 154 | 0.3663 | 0.7295 | 0.3548 | 0.5057 | 0.2438 | 0.0624 |
| 414081 | 1 | F | 111 | 15 | 96 | 0.1351 | 0.1261 | 5 | 37 | 251 | 40 | 0.1111 | 0.1190 | 0.1285 | 0.4913 | 0.1895 | 0.0643 |
| 110017 | 2 | M | 78 | 22 | 56 | 0.2821 | 0.5598 | 39 | 92 | 76 | 27 | 0.5909 | 0.2977 | 0.5476 | 0.5216 | 0.2881 | 0.0824 |
| 200054 | 2 | M | 89 | 19 | 70 | 0.2135 | 0.8652 | 52 | 179 | 31 | 5 | 0.9123 | 0.2251 | 0.8524 | 0.5299 | 0.3484 | 0.0612 |
| 226051 | 2 | F | 95 | 27 | 68 | 0.2842 | 0.3895 | 70 | 41 | 163 | 11 | 0.8642 | 0.6306 | 0.2010 | 0.8316 | 0.2166 | 0.1105 |
| 290428 | 2 | F | 93 | 7 | 86 | 0.0753 | 0.4050 | 14 | 99 | 159 | 7 | 0.6667 | 0.1239 | 0.3837 | 0.6415 | 0.2373 | 0.0838 |
| 310068 | 2 | M | 19 | 10 | 9 | 0.5263 | 0.9825 | 30 | 26 | 1 | 0 | 1.0000 | 0.5357 | 0.9630 | 0.5185 | 0.4558 | 0.0952 |
| 310075 | 2 | M | 109 | 59 | 50 | 0.5413 | 0.0489 | 16 | 0 | 150 | 161 | 0.0904 | 1.0000 | 0.0000 | 0.5452 | 0.1735 | 0.0430 |
| 310078 | 2 | M | 116 | 5 | 111 | 0.0431 | 0.0460 | 4 | 12 | 321 | 11 | 0.2667 | 0.2500 | 0.0360 | 0.6153 | 0.1686 | 0.0445 |
| 350361 | 2 | F | 113 | 7 | 106 | 0.0619 | 0.0619 | 5 | 16 | 302 | 16 | 0.2381 | 0.2381 | 0.0503 | 0.5939 | 0.1787 | 0.0578 |
| 110002 | 3 | M | 41 | 10 | 31 | 0.2439 | 0.0081 | 1 | 0 | 93 | 29 | 0.0333 | 1.0000 | 0.0000 | 0.5167 | 0.1525 | 0.0446 |
| 202614 | 3 | F | 77 | 8 | 69 | 0.1039 | 0.2987 | 11 | 58 | 149 | 13 | 0.4583 | 0.1594 | 0.2802 | 0.5891 | 0.2702 | 0.0796 |
| 210057 | 3 | M | 118 | 48 | 70 | 0.4068 | 0.0480 | 9 | 8 | 202 | 135 | 0.0625 | 0.5294 | 0.0381 | 0.5122 | 0.2201 | 0.0328 |
| 210059 | 3 | M | 124 | 14 | 110 | 0.1129 | 0.1425 | 11 | 42 | 288 | 31 | 0.2619 | 0.2075 | 0.1273 | 0.5673 | 0.2526 | 0.0355 |
| 210061 | 3 | M | 123 | 17 | 106 | 0.1382 | 0.0244 | 6 | 3 | 315 | 45 | 0.1176 | 0.6667 | 0.0094 | 0.5541 | 0.1216 | 0.0547 |
| 303830 | 3 | F | 83 | 17 | 66 | 0.2048 | 0.1566 | 31 | 8 | 190 | 20 | 0.6078 | 0.7949 | 0.0404 | 0.7837 | 0.2008 | 0.1185 |
| 310064 | 3 | M | 53 | 24 | 29 | 0.4528 | 0.8994 | 69 | 74 | 13 | 3 | 0.9583 | 0.4825 | 0.8506 | 0.5539 | 0.3690 | 0.0483 |
| 310069 | 3 | M | 38 | 11 | 27 | 0.2895 | 0.4386 | 15 | 35 | 46 | 18 | 0.4545 | 0.3000 | 0.4321 | 0.5112 | 0.2712 | 0.0621 |
| **401835** | 3 | F | 83 | 3 | 80 | 0.0361 | **0.0000** | 0 | 0 | 240 | 9 | 0.0000 | — | 0.0000 | 0.5000 | 0.1003 | 0.0233 |
| **110010** | 4 | M | 1 | 1 | 0 | 1.0000 | **1.0000** | 3 | 0 | 0 | 0 | 1.0000 | 1.0000 | — | — | 0.2909 | 0.0000 |
| **110011** | 4 | M | 75 | 8 | 67 | 0.1067 | **0.0000** | 0 | 0 | 201 | 24 | 0.0000 | — | 0.0000 | 0.5000 | 0.1617 | 0.0173 |
| 110012 | 4 | M | 87 | 11 | 76 | 0.1264 | 0.0038 | 1 | 0 | 228 | 32 | 0.0303 | 1.0000 | 0.0000 | 0.5152 | 0.1429 | 0.0272 |
| 110013 | 4 | M | 8 | 1 | 7 | 0.1250 | 0.2500 | 1 | 5 | 16 | 2 | 0.3333 | 0.1667 | 0.2381 | 0.5476 | 0.2201 | 0.0229 |
| 181374 | 4 | F | 112 | 5 | 107 | 0.0446 | 0.0119 | 0 | 4 | 317 | 15 | 0.0000 | 0.0000 | 0.0125 | 0.4938 | 0.1381 | 0.0324 |
| 210058 | 4 | M | 99 | 43 | 56 | 0.4343 | 0.0909 | 15 | 12 | 156 | 114 | 0.1163 | 0.5556 | 0.0714 | 0.5224 | 0.1696 | 0.0506 |
| 248510 | 4 | F | 80 | 0 | 80 | 0.0000 | 0.0125 | 0 | 3 | 237 | 0 | — | 0.0000 | 0.0125 | — | 0.0915 | 0.0312 |
| 310070 | 4 | M | 83 | 20 | 63 | 0.2410 | 0.2570 | 29 | 35 | 154 | 31 | 0.4833 | 0.4531 | 0.1852 | 0.6491 | 0.2281 | 0.0454 |
| 310080 | 4 | M | 3 | 1 | 2 | 0.3333 | 0.8889 | 3 | 5 | 1 | 0 | 1.0000 | 0.3750 | 0.8333 | 0.5833 | 0.3953 | 0.0784 |
| **334463** | 4 | F | 108 | 26 | 82 | 0.2407 | **0.0000** | 0 | 0 | 246 | 78 | 0.0000 | — | 0.0000 | 0.5000 | 0.0830 | 0.0114 |
| 400018 | 4 | M | 118 | 37 | 81 | 0.3136 | 0.0141 | 2 | 3 | 240 | 109 | 0.0180 | 0.4000 | 0.0123 | 0.5028 | 0.1292 | 0.0385 |

#### `G-CausalL2` — All 46 Subjects

| Subject | Fold | Gender | Clips | Pos | Neg | Prev | PredPos | TP | FP | TN | FN | R1 | P1 | FPR | BAcc | mean_p1 | std_p1 |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 110001 | 0 | M | 114 | 0 | 114 | 0.0000 | 0.0819 | 0 | 28 | 314 | 0 | — | 0.0000 | 0.0819 | — | 0.2259 | 0.0430 |
| 110007 | 0 | M | 142 | 79 | 63 | 0.5563 | 0.2723 | 65 | 51 | 138 | 172 | 0.2743 | 0.5603 | 0.2698 | 0.5022 | 0.2751 | 0.0322 |
| 110014 | 0 | M | 89 | 34 | 55 | 0.3820 | 0.4719 | 60 | 66 | 99 | 42 | 0.5882 | 0.4762 | 0.4000 | 0.5941 | 0.2779 | 0.1036 |
| 110016 | 0 | M | 31 | 13 | 18 | 0.4194 | 0.3118 | 11 | 18 | 36 | 28 | 0.2821 | 0.3793 | 0.3333 | 0.4744 | 0.2817 | 0.0630 |
| 240846 | 0 | F | 89 | 8 | 81 | 0.0899 | 0.0112 | 0 | 3 | 240 | 24 | 0.0000 | 0.0000 | 0.0123 | 0.4938 | 0.1974 | 0.0338 |
| 310082 | 0 | M | 55 | 15 | 40 | 0.2727 | 0.1818 | 18 | 12 | 108 | 27 | 0.4000 | 0.6000 | 0.1000 | 0.6500 | 0.2115 | 0.0980 |
| **342227** | 0 | F | 97 | 2 | 95 | 0.0206 | **0.0000** | 0 | 0 | 285 | 6 | 0.0000 | — | 0.0000 | 0.5000 | 0.1136 | 0.0172 |
| **459999** | 0 | F | 82 | 11 | 71 | 0.1341 | **0.0000** | 0 | 0 | 213 | 33 | 0.0000 | — | 0.0000 | 0.5000 | 0.0854 | 0.0084 |
| 110008 | 1 | M | 9 | 0 | 9 | 0.0000 | 0.3704 | 0 | 10 | 17 | 0 | — | 0.0000 | 0.3704 | — | 0.2339 | 0.0307 |
| 110015 | 1 | M | 78 | 25 | 53 | 0.3205 | 0.8889 | 67 | 141 | 18 | 8 | 0.8933 | 0.3221 | 0.8868 | 0.5033 | 0.3612 | 0.0728 |
| 200048 | 1 | M | 31 | 5 | 26 | 0.1613 | 0.1290 | 4 | 8 | 70 | 11 | 0.2667 | 0.3333 | 0.1026 | 0.5821 | 0.2177 | 0.0507 |
| 210053 | 1 | M | 127 | 5 | 122 | 0.0394 | 0.0184 | 4 | 3 | 363 | 11 | 0.2667 | 0.5714 | 0.0082 | 0.6292 | 0.1308 | 0.0358 |
| 210055 | 1 | M | 34 | 8 | 26 | 0.2353 | 0.9510 | 24 | 73 | 5 | 0 | 1.0000 | 0.2474 | 0.9359 | 0.5321 | 0.3825 | 0.0667 |
| 310079 | 1 | M | 87 | 17 | 70 | 0.1954 | 0.9579 | 51 | 199 | 11 | 0 | 1.0000 | 0.2040 | 0.9476 | 0.5262 | 0.4801 | 0.0846 |
| 310083 | 1 | M | 29 | 7 | 22 | 0.2414 | 0.2759 | 7 | 17 | 49 | 14 | 0.3333 | 0.2917 | 0.2576 | 0.5379 | 0.2390 | 0.0541 |
| **337021** | 1 | F | 90 | 3 | 87 | 0.0333 | **0.0000** | 0 | 0 | 261 | 9 | 0.0000 | — | 0.0000 | 0.5000 | 0.1101 | 0.0246 |
| 411021 | 1 | F | 112 | 81 | 31 | 0.7232 | 0.4405 | 105 | 43 | 50 | 138 | 0.4321 | 0.7095 | 0.4624 | 0.4849 | 0.2510 | 0.0590 |
| 414081 | 1 | F | 111 | 15 | 96 | 0.1351 | 0.1562 | 7 | 45 | 243 | 38 | 0.1556 | 0.1346 | 0.1562 | 0.4997 | 0.1969 | 0.0658 |
| 110017 | 2 | M | 78 | 22 | 56 | 0.2821 | 0.5214 | 36 | 86 | 82 | 30 | 0.5455 | 0.2951 | 0.5119 | 0.5168 | 0.2854 | 0.0861 |
| 200054 | 2 | M | 89 | 19 | 70 | 0.2135 | 0.7940 | 46 | 166 | 44 | 11 | 0.8070 | 0.2170 | 0.7905 | 0.5083 | 0.3474 | 0.0677 |
| 226051 | 2 | F | 95 | 27 | 68 | 0.2842 | 0.3579 | 66 | 36 | 168 | 15 | 0.8148 | 0.6471 | 0.1765 | 0.8192 | 0.2162 | 0.1129 |
| 290428 | 2 | F | 93 | 7 | 86 | 0.0753 | 0.3405 | 12 | 83 | 175 | 9 | 0.5714 | 0.1263 | 0.3217 | 0.6249 | 0.2324 | 0.0833 |
| 310068 | 2 | M | 19 | 10 | 9 | 0.5263 | 0.9825 | 30 | 26 | 1 | 0 | 1.0000 | 0.5357 | 0.9630 | 0.5185 | 0.4635 | 0.0963 |
| 310075 | 2 | M | 109 | 59 | 50 | 0.5413 | 0.0306 | 9 | 1 | 149 | 168 | 0.0508 | 0.9000 | 0.0067 | 0.5221 | 0.1687 | 0.0413 |
| 310078 | 2 | M | 116 | 5 | 111 | 0.0431 | 0.0230 | 2 | 6 | 327 | 13 | 0.1333 | 0.2500 | 0.0180 | 0.5577 | 0.1630 | 0.0411 |
| 350361 | 2 | F | 113 | 7 | 106 | 0.0619 | 0.0590 | 4 | 16 | 302 | 17 | 0.1905 | 0.2000 | 0.0503 | 0.5701 | 0.1812 | 0.0589 |
| 110002 | 3 | M | 41 | 10 | 31 | 0.2439 | 0.0081 | 1 | 0 | 93 | 29 | 0.0333 | 1.0000 | 0.0000 | 0.5167 | 0.1451 | 0.0408 |
| 202614 | 3 | F | 77 | 8 | 69 | 0.1039 | 0.3420 | 12 | 67 | 140 | 12 | 0.5000 | 0.1519 | 0.3237 | 0.5882 | 0.2765 | 0.0840 |
| 210057 | 3 | M | 118 | 48 | 70 | 0.4068 | 0.0395 | 8 | 6 | 204 | 136 | 0.0556 | 0.5714 | 0.0286 | 0.5135 | 0.2203 | 0.0342 |
| 210059 | 3 | M | 124 | 14 | 110 | 0.1129 | 0.1801 | 13 | 54 | 276 | 29 | 0.3095 | 0.1940 | 0.1636 | 0.5729 | 0.2490 | 0.0356 |
| 210061 | 3 | M | 123 | 17 | 106 | 0.1382 | 0.0244 | 6 | 3 | 315 | 45 | 0.1176 | 0.6667 | 0.0094 | 0.5541 | 0.1205 | 0.0545 |
| 303830 | 3 | F | 83 | 17 | 66 | 0.2048 | 0.1606 | 32 | 8 | 190 | 19 | 0.6275 | 0.8000 | 0.0404 | 0.7935 | 0.2067 | 0.1286 |
| 310064 | 3 | M | 53 | 24 | 29 | 0.4528 | 0.9497 | 71 | 80 | 7 | 1 | 0.9861 | 0.4702 | 0.9195 | 0.5333 | 0.3920 | 0.0498 |
| 310069 | 3 | M | 38 | 11 | 27 | 0.2895 | 0.4912 | 16 | 40 | 41 | 17 | 0.4848 | 0.2857 | 0.4938 | 0.4955 | 0.2752 | 0.0654 |
| **401835** | 3 | F | 83 | 3 | 80 | 0.0361 | **0.0000** | 0 | 0 | 240 | 9 | 0.0000 | — | 0.0000 | 0.5000 | 0.1027 | 0.0242 |
| **110010** | 4 | M | 1 | 1 | 0 | 1.0000 | **1.0000** | 3 | 0 | 0 | 0 | 1.0000 | 1.0000 | — | — | 0.2867 | 0.0000 |
| **110011** | 4 | M | 75 | 8 | 67 | 0.1067 | **0.0000** | 0 | 0 | 201 | 24 | 0.0000 | — | 0.0000 | 0.5000 | 0.1514 | 0.0162 |
| **110012** | 4 | M | 87 | 11 | 76 | 0.1264 | **0.0000** | 0 | 0 | 228 | 33 | 0.0000 | — | 0.0000 | 0.5000 | 0.1351 | 0.0253 |
| 110013 | 4 | M | 8 | 1 | 7 | 0.1250 | 0.2500 | 1 | 5 | 16 | 2 | 0.3333 | 0.1667 | 0.2381 | 0.5476 | 0.2248 | 0.0233 |
| 181374 | 4 | F | 112 | 5 | 107 | 0.0446 | 0.0030 | 0 | 1 | 320 | 15 | 0.0000 | 0.0000 | 0.0031 | 0.4984 | 0.1345 | 0.0310 |
| 210058 | 4 | M | 99 | 43 | 56 | 0.4343 | 0.0875 | 16 | 10 | 158 | 113 | 0.1240 | 0.6154 | 0.0595 | 0.5323 | 0.1664 | 0.0498 |
| 248510 | 4 | F | 80 | 0 | 80 | 0.0000 | 0.0125 | 0 | 3 | 237 | 0 | — | 0.0000 | 0.0125 | — | 0.0893 | 0.0319 |
| 310070 | 4 | M | 83 | 20 | 63 | 0.2410 | 0.2610 | 30 | 35 | 154 | 30 | 0.5000 | 0.4615 | 0.1852 | 0.6574 | 0.2254 | 0.0480 |
| 310080 | 4 | M | 3 | 1 | 2 | 0.3333 | 0.8889 | 3 | 5 | 1 | 0 | 1.0000 | 0.3750 | 0.8333 | 0.5833 | 0.3947 | 0.0802 |
| **334463** | 4 | F | 108 | 26 | 82 | 0.2407 | **0.0000** | 0 | 0 | 246 | 78 | 0.0000 | — | 0.0000 | 0.5000 | 0.0831 | 0.0123 |
| 400018 | 4 | M | 118 | 37 | 81 | 0.3136 | 0.0169 | 2 | 4 | 239 | 109 | 0.0180 | 0.3333 | 0.0165 | 0.5008 | 0.1251 | 0.0393 |

---

## 4. Probability & Threshold (`0.26`–`0.29`) Analysis

- **Weak Class Separation vs. Large Subject Offset:**
  - Across all `3,633` clips (3-seed ensemble `p1`), `G-Raw` yields `mean = 0.1918 ± 0.0996` (`q50 = 0.1653, q90 = 0.3289`) for `y = 0` vs `0.2539 ± 0.1087` (`q50 = 0.2469, q90 = 0.4004`) for `y = 1`. `G-CausalL2` is nearly identical (`0.1917 ± 0.0999` vs `0.2543 ± 0.1105`).
  - Meanwhile, subject-level `mean_p1` spans `0.0830–0.4899` (`between_subj_std = 0.0971` / `0.0978`), which is **larger than the gap (`~0.062`) between the `y = 0` and `y = 1` class means**.
- **Inner-OOF vs. Outer-Test Distribution Shift:**
  - Fold 1 shifts **upward** (`0.2130` inner-OOF → `0.2450` / `0.2475` outer-test, pushing `FPR` to `0.3180` / `0.3315`).
  - Fold 4 shifts **downward** (`0.2225` inner-OOF → `0.1428` / `0.1389` outer-test; `>= threshold` drops from `34.14%–34.49%` in inner-OOF to `4.48%–4.82%` in outer-test).
- **Descriptive Behavior Across `0.26`–`0.29` (No Outer-Test Threshold Tuning):**
  - Evaluating the 3-seed ensemble `p1` at fixed points `0.26, 0.27, 0.28, 0.29` shows a smooth precision-recall tradeoff overall (`G-Raw`: `R1 = 0.4360 → 0.3207`, `P1 = 0.3660 → 0.3793`, `BAcc = 0.6132 → 0.5875`), but **even at `0.26`, Fold 4 `R1` remains `0.1176` (`G-Raw`) / `0.1046` (`G-CausalL2`)** because Fold 4's `q90` is `0.2149` / `0.2100`. Thus, no single global threshold in `[0.26, 0.29]` can rescue Fold 4 without causing severe false positives on Fold 1 (`mean_p1 = 0.2450`).

---

## 5. Feature & Embedding Distribution Findings

All `3,633` clips (`50` frames) align 1:1 across [`daisee_sequences_50x12.npz`](../../ml/experiments/candidate_c_temporal_gru/data/daisee_sequences_50x12.npz), [`daisee_effnet_b0_50x1280_fp16.npz`](../../ml/experiments/candidate_b_frozen_effnet/data/daisee_effnet_b0_50x1280_fp16.npz), and `outer_folds_manifest.csv` (`6` frame mask entries differ between `seq` [`181,611` valid] and `eff` [`181,605` valid]).

### 5.1 EfficientNet-B0 1280-D Embeddings (Direct Input to `G-Raw` / `G-CausalL2`)

- **Subject Identity Dominates Embedding Variance:**
  - Total clip-mean 1280-D variance = `12.6221`.
  - **Variance explained by `subject_id` (46 subjects): `75.13%` (`0.7513`)**.
  - **Variance explained by `boredom_bin` (2 classes): `0.71%` (`0.0071`)**.
- **Fold Centroid Shifts & Frame L2 Norms:**
  - Fold 4 has the **lowest** outer-test vs. outer-train centroid cosine similarity (`0.9189` vs `0.9206–0.9347` in Folds 0–3) and **highest** centroid L2 distance (`1.2373` vs `1.0609–1.1657`).
  - Frame L2 norms (`||e_t||_2`) vary moderately by fold (`4.5439 ± 0.2639` in Fold 2 to `4.9159 ± 0.6828` in Fold 1; Fold 4 `4.7925 ± 0.3407`), and subject-level `eff_l2_norm` does **not** correlate significantly with `mean_p1` (`r = -0.0957, p = 0.5270` `G-Raw`; `r = -0.0856, p = 0.5714` `G-CausalL2`), explaining why causal L2 normalization did not reduce between-subject `mean_p1` variance (`0.0978` vs `0.0971`).

### 5.2 12 MediaPipe Features (Independent Behavioral/Pose Diagnostics)

- `face_pres` (`1.0000`) and `face_loss_dur` (`0.0000`) have **zero variance** across all valid frames (`valid_frames` mean `49.9893 / 50`).
- **Fold-Level Shifts (z-scores vs. global clip mean/std):**
  - **Fold 4:** lower `gaze_offset` (`z = -0.272`), higher `pitch` (`z = +0.495`), lower `v_head` (`z = -0.178`).
  - **Fold 0:** higher `mar` (`z = +0.587`), lower `pitch` (`z = -0.748`).
  - **Fold 3:** lower `ear` (`z = -0.510`), higher `gaze_offset` (`z = +0.223`).
- **Subject-Level Correlations (`n = 46`):**
  - Model `mean_p1` correlates significantly with actual subject boredom prevalence (`r = 0.4188, p = 0.0038` `G-Raw`; `r = 0.4177, p = 0.0039` `G-CausalL2`), and weakly/non-significantly with `roll` (`r = -0.2764 / -0.2869`) and `v_head` (`r = 0.2480 / 0.2642`).
  - Actual subject prevalence correlates significantly with `delta_ear` (`r = 0.4306, p = 0.0028`), `delta_gaze` (`r = -0.4140, p = 0.0042`), and `ear` (`r = -0.3915, p = 0.0071`).

---

## 6. Metadata Availability (`ml/data/raw/daisee/DAiSEE/`)

- **Available Metadata:**
  - `ml/data/raw/daisee/DAiSEE/GenderClips/Females` (`2,840` clip entries) and `GenderClips/Males` (`6,228` clip entries) map cleanly to **100% (`3,633 / 3,633`)** of manifest clips and **`46 / 46`** subjects (`0` mixed-gender tags):
    - **Male (`M`):** `31` subjects, `2,208` clips.
    - **Female (`F`):** `15` subjects, `1,425` clips.
  - **Gender-Stratified Behavior (`G-Raw` / `G-CausalL2`):**
    - Female subjects have roughly half the actual boredom prevalence (`0.1459` vs `0.2824` for Male) and much lower `mean_p1` (`0.1635` / `0.1651` vs `0.2537` / `0.2534`).
    - Female subjects account for **`5 / 6` (`G-Raw`)** and **`5 / 7` (`G-CausalL2`)** of the zero-positive-prediction subjects (`342227`, `459999`, `337021`, `401835`, `334463`), while Male subjects account for `11 / 12` (`G-Raw`) and `10 / 11` (`G-CausalL2`) high-FPR (`>= 0.40`) subjects.
    - Fold 4 contains `8 M / 3 F` subjects (`474 M / 300 F` clips), similar to Folds 0–3 (`5–7 M / 3 F`), so gender imbalance alone does not explain Fold 4's collapse.
  - `Labels/` (`AllLabels.csv`, `TrainLabels.csv`, `ValidationLabels.csv`, `TestLabels.csv`) and `DataSet/` (`Train.txt`, `Validation.txt`, `Test.txt`) contain only clip IDs and 4 affective state scores (`Boredom, Engagement, Confusion, Frustration`).
- **Unavailable Metadata (Explicitly Absent from `ml/data/raw/daisee/DAiSEE/`):**
  - Age, ethnicity/skin tone, lighting/illumination conditions, camera model/resolution/FPS, recording environment/background, and annotator IDs or per-annotator agreement scores are **not available** in the dataset files.

---

## 7. Confirmed Findings vs. Hypotheses

### Confirmed Findings (Directly Observed)
1. **Subject-identity dominance in EfficientNet-B0 features:** `75.13%` of clip-mean 1280-D variance is explained by `subject_id` vs. `0.71%` by `boredom_bin`.
2. **Fold 4 collapse mechanism:** Fold 4's outer-test `p1` distribution shifts sharply downward (`mean = 0.1428` / `0.1389` vs. `0.2225` inner-OOF; `q90 = 0.2149` / `0.2100`), leaving >90% of clips below the `0.260` / `0.257` threshold, compounded by the lowest `ROC-AUC` (`0.6140` / `0.6187`) and largest embedding centroid shift (`cos = 0.9189`, `L2 = 1.2373`).
3. **Extreme subject-level miscalibration:** `6/46` (`G-Raw`) and `7/46` (`G-CausalL2`) subjects receive `0` positive predictions across all 3 seeds; `1/46` (`110010`, `1` clip) receives `100%` positive predictions; `11–12/46` subjects have `FPR >= 0.40`.
4. **Gender-correlated prevalence & score shift:** Female subjects (`15/46`) have lower boredom prevalence (`0.1459` vs `0.2824`), lower `mean_p1` (`0.1635` vs `0.2537`), and represent `5/6` (`G-Raw`) and `5/7` (`G-CausalL2`) zero-positive subjects.
5. **L2 normalization insufficiency:** `G-CausalL2` does not reduce between-subject `mean_p1` std (`0.0978` vs `0.0971`) because directional subject-identity variance (`75.13%`), not embedding norm (`r = -0.0957`), drives subject bias.

### Hypotheses (Inferred, Not Directly Tested)
1. **Appearance/background shortcutting:** Because frozen ImageNet EfficientNet-B0 encodes static face/clothing/background appearance (`75.13%` subject variance), the BiGRU likely uses subject-level visual cues as a proxy for subject boredom base rate (`r = 0.4188` with `prev`), causing systematic over-prediction on some subjects (`310079`, `310068`) and under-prediction on others (`334463`, `400018`).
2. **MediaPipe signal complementarity:** Actual subject prevalence correlates with `delta_ear`, `delta_gaze`, and `ear` (`|r| ≈ 0.39–0.43`), suggesting appearance-free facial dynamics carry complementary signal that frozen EfficientNet embeddings miss or drown out.

---

## 8. Limitations

- **Small Sample Size at Subject Level:** `46` subjects (`15 F`, `31 M`), including very small subject clip counts in Fold 4 (`110010`: `1` clip; `310080`: `3` clips; `110013`: `8` clips) and Fold 1 (`110008`: `9` clips).
- **Missing Confounder Metadata:** Without lighting, camera, background, or annotator IDs, environmental vs. physiological causes of Fold 4's shift cannot be separated.
- **Label Granularity:** Binary collapsing (`boredom_4 >= 2`) discards intensity gradations (`0` vs `1` vs `2` vs `3`) and rests on noisy crowdsourced DAiSEE annotations.

---

## 9. Recommended Next Experiments (Not Executed)

1. **Subject-Invariant Representation / Adversarial Debiasing:** Train a subject-adversarial or within-subject centered (`e_t - running_subject_mean`) temporal model on frozen embeddings to test whether removing the `75.13%` subject-identity variance improves Fold 4 `ROC-AUC` and reduces `0_pos_subjs` / `subj_FPR_std`.
2. **Causal Streaming Baseline Calibration:** Evaluate a strictly causal per-session/per-subject running probability or logit centering (using only past frames/clips of the same session) inside nested CV to counter subject-level offset without outer-test leakage.
3. **Multimodal Fusion with Appearance-Free MediaPipe Dynamics:** Combine `G-Raw` / `G-CausalL2` with the 12 MediaPipe kinematic features (`ear`, `delta_ear`, `gaze_offset`, `delta_gaze`, `v_head`) or train an appearance-free baseline to isolate behavioral signal from static appearance bias.
4. **Gender- & Subject-Stratified Evaluation Gate:** Add gender-stratified `R1`/`FPR` and worst-fold `BAcc` checks to the model promotion criteria before any future ONNX export or production integration.
