# EduFlow 2.0 — Dedicated ML Accuracy Improvement Report (Candidate D Investigation)

**Date:** 2026-11-30  
**Experiment Directory:** `ml/experiments/candidate_d_ml_improvement/`  
**Reference Candidate Retained:** **Candidate C v2a** (`candidate_c_multimodal_v2_bundle.json`, **Shadow-Only**)  
**Promotion Decision:** **Candidate D NOT promoted**; Candidate C v2a retained because no Candidate D variant reliably outperformed v2a on the untouched 7-subject held-out test set.

---

## 1. Verified Baseline (Candidate A, B, C v1, C v2)
- **Candidate A (`13` static MediaPipe features + XGBoost):** 5-fold GroupKFold `bal_acc = 0.2750`, `op_bin_auc = 0.5733`.
- **Candidate B (`G-Raw` BiGRU ONNX):** Binary boredom only (`RESEARCH_CANDIDATE` shadow).
- **Candidate C v1 (`EffNet mean+std PCA-64 + Temporal-61 + Balanced LogReg C=0.05`):** 5-fold `bal_acc = 0.3595`, `macro_f1 = 0.2944`, `op_bin_auc = 0.6445`, `ece = 0.1320`; Held-out 7-subject `bal_acc = 0.3191`, `macro_f1 = 0.2947`.
- **Candidate C v2a (`L2-norm EffNet mean+std+delta PCA-64 + Temporal-61 + Balanced LogReg C=0.03`):** 5-fold `bal_acc = 0.3630`, `macro_f1 = 0.3080`, `op_bin_auc = 0.6469`, `ece = 0.0895`; Held-out 7-subject `bal_acc = 0.3188`, `macro_f1 = 0.3069`, `op_bin_auc = 0.6505`, `ece = 0.0727`.

---

## 2. Dataset Audit & Annotation Limitations (`dataset_audit.json`)
Audited `3,633` aligned DAiSEE clips across `46` unique subjects (`ml/data/processed/daisee_features_v3/daisee_visual_features.csv` + `AllLabels.csv` + `daisee_effnet_b0_50x1280_fp16.npz` + `daisee_sequences_50x12.npz`):
- **Completeness & Quality:** `0` missing label rows; `99.98%` valid frame visibility in both EfficientNet (`0.99975`) and MediaPipe (`0.99979`); only `1` clip below `80%` valid frames.
- **Subject Balance & Leakage Check:** `min=1`, `median=87.0`, `max=142` clips/subject; `23` within-subject near-duplicate clips (`cosine > 0.999`), **`0` cross-subject near-duplicates**.
- **Severe Minority-Class Scarcity:**
  - Full `3,633` clips: Engagement `{0:27, 1:151, 2:1689, 3:1766}`, Boredom `{0:1611, 1:1233, 2:690, 3:99}`, Confusion `{0:2438, 1:908, 2:246, 3:41}`, Frustration `{0:2829, 1:675, 2:105, 3:24}`.
  - Untouched 7-subject held-out test (`495` clips): Engagement `{0:1, 1:9, 2:178, 3:307}`, Boredom `{0:259, 1:175, 2:57, 3:4}`, Confusion `{0:330, 1:127, 2:34, 3:4}`, Frustration `{0:410, 1:80, 2:4, 3:1}`.
- **External Datasets:** Full DAiSEE (`9,068` clips, `112` subjects) and EngageNet (`11,300+` clips, `127` subjects) remain gated behind academic agreements; `cwuau/CMOSE` hosts metadata/ratings without raw webcam videos.

---

## 3. Experiment Configurations (`ml/experiments/candidate_d_ml_improvement/`)
All ablations and architecture comparisons (`run_d_experiments.py`) ran on a **5-fold subject-disjoint GroupKFold over the 39 non-test subjects (`3,138` clips)**, keeping the 7-subject held-out test set completely untouched during model development.

---

## 4. Feature Ablation & Model Comparison (39-Subject Dev 5-Fold GroupKFold)
| Experiment | Bal Acc (± Fold Std) | Macro F1 | Op Bin AUC | ECE (↓) |
| :--- | :---: | :---: | :---: | :---: |
| `A1_behavioral_only_70d_logreg` | `0.3125 ± 0.051` | `0.2503` | `0.5950` | `0.1089` |
| `A2_visual_only_v2_pca64_logreg` | `0.3410 ± 0.042` | `0.2965` | `0.6390` | `0.0979` |
| **`A3_v2a_baseline_pca64_logreg_c003`** | **`0.3633 ± 0.049`** | `0.3068` | `0.6562` | `0.1011` |
| `A4_multiscale_eff_pca96_beh70_logreg` | `0.3345 ± 0.046` | `0.2727` | `0.6310` | `0.1645` |
| `M1_highdim_no_pca_logreg_c0005` | `0.3413 ± 0.048` | `0.3070` | `0.6589` | **`0.0710`** |
| `M2_smoothed_w06_pca64_logreg_c003` | `0.3381 ± 0.044` | **`0.3202`** | `0.6631` | `0.0848` |
| `M3_random_forest_balanced` (`XGBRF`) | `0.3150 ± 0.022` | `0.3014` | `0.6300` | `0.1753` |
| `M4_xgb_reg_multimodal` | `0.3182 ± 0.029` | `0.2936` | `0.6383` | `0.0848` |
| `M5_focal_mlp_aug_pca64_beh70` | `0.3347 ± 0.044` | `0.2334` | `0.6181` | `0.1316` |
| `M6_tcn_sequence_pca48_12` | `0.3082 ± 0.066` | `0.2073` | `0.6001` | `0.1623` |
| `M7_hybrid_logreg_xgb_rf_blend` | `0.3549 ± 0.051` | `0.3146` | **`0.6635`** | `0.0805` |

**Key Ablation Findings:**
1. **Multimodal fusion is justified:** `A3` (`Visual + Behavioral`) beats Visual-only (`+0.0223` bal acc) and Behavioral-only (`+0.0508` bal acc).
2. **Simpler regularized linear fusion beats deeper networks:** `Focal MLP` (`0.3347`), `1D-TCN` (`0.3082`), and `3-segment 6400-d PCA-96` (`0.3345`) overfit to the 31-subject training folds.

---

## 5. Final 46-Subject CV & Untouched 7-Subject Held-Out Test Comparison (`evaluate_final_candidates.py`)
| Candidate | 46-Subj CV Bal Acc | 46-Subj CV Macro F1 | 46-Subj CV AUC | 46-Subj CV ECE | Held-Out Bal Acc | Held-Out Macro F1 | Held-Out AUC | Held-Out ECE |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`cand_c_v2a` (Retained)** | `0.3630` | `0.3080` | `0.6469` | `0.0895` | **`0.3188`** | **`0.3069`** | **`0.6505`** | `0.0727` |
| `cand_d1_beh70_logreg` | **`0.3636`** | `0.3085` | `0.6468` | `0.0902` | `0.3172` | `0.3004` | `0.6476` | **`0.0711`** |
| `cand_d2_hybrid_blend` | `0.3502` | **`0.3218`** | **`0.6647`** | **`0.0755`** | `0.2992` | `0.2889` | `0.6383` | `0.1262` |
| `cand_d3_per_target` | `0.3508` | `0.3152` | `0.6514` | `0.0983` | `0.3066` | `0.2922` | `0.6459` | `0.0931` |

---

## 6. Overfitting, Leakage & Calibration Checks
- **Leakage:** Zero subject overlap across train/val/test splits (`GroupKFold` and `subject_split_manifest.json`), `0` cross-subject near-duplicates, and all scalers/PCA/augmentation fit strictly on training folds.
- **Calibration:** `cand_c_v2a` achieves `ECE = 0.0727` on held-out test (`0.0895` on 5-fold CV), outperforming `cand_d2_hybrid_blend` (`0.1262` on held-out) and `v1` (`0.1320` on 5-fold CV).

---

## 7. Browser Inference Feasibility & Retention Decision
- **Best-Performing Qualifying Candidate:** **Candidate C v2a** (`frontend/public/models/candidate_c_multimodal_v2_bundle.json`, already integrated and parity-verified in `candidateCService.ts` + `candidate_c_inference.test.mjs`).
- **Why Candidate D Was Not Promoted:** While `cand_d2_hybrid_blend` improved 5-fold CV macro F1 (`0.3218`) and operational AUC (`0.6647`), it degraded held-out balanced accuracy (`0.2992` vs `0.3188`), held-out macro F1 (`0.2889` vs `0.3069`), and held-out ECE (`0.1262` vs `0.0727`), and `cand_d1_beh70_logreg` was statistically indistinguishable from `cand_c_v2a`. Retaining **Candidate C v2a** avoids shipping added complexity without genuine unseen-subject generalization gain.

---

## 8. Remaining Limitations & Recommended Next ML Phase
1. **Fundamental Data Bottleneck:** `46` subjects (`3,633` clips) with `< 4%` minority-class support for severe Frustration/Confusion caps achievable generalization regardless of classifier family.
2. **Recommended Next Phase:** Complete academic data-access agreements for the remaining `5,292` DAiSEE clips (`66` unseen subjects) and `EngageNet` (`127` subjects), then fine-tune the frozen EfficientNet-B0 penultimate layer with subject-disjoint multi-task ordinal/contrastive pretraining before re-evaluating promotion gates.
