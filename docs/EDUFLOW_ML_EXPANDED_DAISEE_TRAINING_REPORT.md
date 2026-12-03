# EduFlow 2.0 — Expanded DAiSEE (112 Subjects / 8,924 Clips) Ingestion & Shadow Training Report

**Date:** 2026-11-30  
**Status:** Shadow-Only Browser Export & E2E Validation Complete (**Production Bundle Unchanged**)  
**Reference Production Bundle Preserved:** `frontend/public/models/candidate_c_multimodal_v2_bundle.json` (46-subject Candidate C v2a)  
**Reference 46-Subject Shadow Bundle Preserved:** `frontend/public/models/candidate_e_ordinal_v1_bundle.json` (`2973.3 KB`)  
**New 112-Subject Python Shadow Bundles (`.joblib`):**
- `ml/experiments/candidate_c_v2a_expanded_112subj/candidate_c_v2a_expanded_bundle.joblib` (`1,108,926` bytes / `1.109 MB`)
- `ml/experiments/candidate_e_expanded_112subj/candidate_e_expanded_bundle.joblib` (`1,119,529` bytes / `1.119 MB`)
**New 112-Subject Browser Shadow Bundles (`.json`, `shadow_only = true`):**
- `frontend/public/models/candidate_c_v2a_expanded_v1_bundle.json` (`6,111,825` bytes)
- `frontend/public/models/candidate_e_smooth_ord_expanded_v1_bundle.json` (`3,046,816` bytes)

---

## 1. Executive Summary

We ingested the full DAiSEE dataset (`9,067` raw videos on disk, `8,925` label rows in `AllLabels.csv`), reconciled and extracted `50x1280` `float16` EfficientNet-B0 embeddings and `50x12` `float32` MediaPipe kinematic sequences for all `5,291` newly matched clips, and merged them with the `3,633` preserved clips into an `8,924`-clip, `112`-subject dataset (`0` NaN/Inf, `mean_valid_frame_ratio = 0.99952`).

Two shadow-only models were trained and evaluated under strict subject-disjoint splits (`78` train / `17` val / `10` expanded_test / `7` historical_test):
1. **Candidate C v2a Expanded** (`LogisticRegression`, `C=0.03`, `class_weight="balanced"`, 125-D fusion: 64-D L2-normed EffNet-B0 PCA + 61-D MediaPipe rich kinematics):
   - **5-fold GroupKFold on dev (`95` subjects, `7,622` clips):** `bal_acc = 0.3918`, `macro_f1 = 0.3242`, `op_bin_auc = 0.6923`, `ece = 0.0579` (up from `0.3701` pooled / `0.3630` per-fold mean on 46 subjects).
   - **Historical Held-Out Test (`7` subjects, `495` clips):** `bal_acc = 0.3291` (`+0.0103` vs 46-subject C v2a `0.3188`), `op_bin_auc = 0.6573` (`+0.0068`), `macro_f1 = 0.3061`, `ece = 0.0835`.
   - **Expanded Held-Out Test (`10` unseen subjects, `807` clips):** `bal_acc = 0.3372`, `macro_f1 = 0.3074`, `op_bin_auc = 0.6853`, `ece = 0.0690`.
2. **Candidate E Expanded — Original (`cand_e_orig_ord`) & Smoothed Ordinal (`cand_e_smooth_ord`)** (3 binary ordinal thresholds per dimension, `alpha`-smoothed sample-mean-normalized weights tuned on `val` / nested 3-fold inner GroupKFold):
   - **Smoothed Ordinal (`cand_e_smooth_ord`) vs Original (`cand_e_orig_ord`):**
     - On `dev` 5-fold GroupKFold (`7,622` clips): `macro_f1` improves `0.2583 -> 0.3163`, `mae` improves `0.7395 -> 0.6710`, `ece` improves `0.1126 -> 0.0528` (`bal_acc` `0.3807 -> 0.3717`, `op_bin_auc` `0.6943 -> 0.6942`).
     - On `historical_test` (`495` clips): `cand_e_smooth_ord` achieves `bal_acc = 0.3668`, `macro_f1 = 0.2994` (`+0.0096` vs 46-subject Cand E `0.2898`), `mae = 0.6049` (`-0.0156`), `op_bin_auc = 0.6660` (`+0.0089`), `ece = 0.0925`.
     - On `expanded_test` (`807` clips): `cand_e_smooth_ord` achieves `bal_acc = 0.3195`, `macro_f1 = 0.2873`, `mae = 0.7193`, `op_bin_auc = 0.6917`, `ece = 0.0650`.

**Deployment Decision:** Both 112-subject models are exported and integrated strictly as **shadow-only** browser challengers (`shadow_only = true`), with the 46-subject `candidate_c_multimodal_v2_bundle.json` remaining the active production model. Neither challenger is promoted to production yet: `expanded_test` 4-class balanced accuracy (`0.3195–0.3372`) remains below `dev` CV (`0.3717–0.3918`) due to cross-subject domain shift and severe minority-class scarcity (`Engagement=0` has only `3` clips in `expanded_test` and `1` in `historical_test`), and physical webcam validation requires manual execution.

---

## 2. Dataset Reconciliation, Ingestion & Subject-Disjoint Splits

Source artifacts:
- `ml/data/expanded_daisee/dataset_reconciliation.json`
- `ml/data/expanded_daisee/ingestion_audit.json`
- `ml/data/expanded_daisee/expanded_split_manifest.json`

### 2.1 Reconciliation & Audit Summary
- **Videos found on disk:** `9,067` (`duplicate_video_filenames = 0`, `unreadable_videos = 0`)
- **Rows in `AllLabels.csv`:** `8,925`
- **Matched labeled clips:** `8,924` (`3,633` preserved + `5,291` newly ingested)
- **Excluded / missing:** `143` unlabeled videos excluded; `1` labeled row missing video on disk (`2100552061`)
- **Unique subjects:** `112` (`46` preserved + `66` new subjects added)
- **Zero-leakage invariant:** All `7` subjects (`495` clips) from the original 46-subject held-out test set are preserved verbatim in `historical_test`.

### 2.2 Subject-Disjoint Partition Table

| Split | Subjects | Clips | Purpose |
| :--- | :---: | :---: | :--- |
| `train` | `78` | `6,299` | Model fitting, scaler & PCA fitting (strictly train-only) |
| `val` | `17` | `1,323` | Hyperparameter selection (`C`, `alpha`) & selective threshold fitting |
| `dev` (`train` + `val`) | `95` | `7,622` | 5-fold subject-disjoint `GroupKFold` CV |
| `expanded_test` | `10` | `807` | New unseen-subject generalization benchmark |
| `historical_test` | `7` | `495` | Preserved 46-subject test set for apples-to-apples comparison |
| **Total** | **`112`** | **`8,924`** | **0 subject overlap across any partition** |

### 2.3 Target Class Distributions (`counts` per class `[0, 1, 2, 3]`)

| Split (`n`) | Engagement | Boredom | Confusion | Frustration |
| :--- | :--- | :--- | :--- | :--- |
| `train` (`6,299`) | `[55, 357, 3108, 2779]` | `[2678, 1962, 1391, 268]` | `[4222, 1484, 528, 65]` | `[4829, 1143, 262, 65]` |
| `val` (`1,323`) | `[2, 48, 727, 546]` | `[530, 426, 336, 31]` | `[896, 321, 91, 15]` | `[1059, 216, 39, 9]` |
| `expanded_test` (`807`) | `[3, 41, 409, 354]` | `[355, 287, 138, 27]` | `[503, 201, 87, 16]` | `[588, 174, 33, 12]` |
| `historical_test` (`495`) | `[1, 9, 178, 307]` | `[259, 175, 57, 4]` | `[330, 127, 34, 4]` | `[410, 80, 4, 1]` |

---

## 3. Feature Extraction & Merge Verification

Source artifacts:
- `ml/data/expanded_daisee/feature_extraction_summary.json`
- `ml/data/expanded_daisee/merge_integrity_report.json`

- **Extraction Pipeline:** `ml/ingestion/extract_expanded_features.py` extracted `50x1280` `float16` EfficientNet-B0 embeddings (matching `ml/experiments/candidate_b_frozen_effnet/candidate_b_extraction_config.json`) and `50x12` `float32` MediaPipe kinematic sequences across `27` chunks (`CHUNK_SIZE = 200`, `SEQ_LEN = 50`, `INTERVAL = 0.2s`, `NUM_WORKERS = 6`).
  - *Execution note:* Chunks `0–1` were extracted first; chunks `2–26` were re-extracted outside the sandbox (`task-12412`, `5,835.6s`) after initial sandbox `FILE_NOT_FOUND` on raw video paths.
- **Merge & Disk Verification (`ml/ingestion/merge_expanded_features.py`, `8.894s` total):**
  - `5,291 / 5,291` new clips reported `SUCCESS` (`0` non-success clips, `0` zero-valid-frame clips).
  - `expanded_effnet_b0_50x1280_fp16.npz` (`1,142,915,793` bytes): `embeddings` shape `(8924, 50, 1280)` `float16`, `masks` shape `(8924, 50)` `bool`, `0` NaN, `0` Inf.
  - `expanded_sequences_50x12.npz` (`22,061,389` bytes): `features` shape `(8924, 50, 12)` `float32`, `masks` shape `(8924, 50)` `bool`, `0` NaN, `0` Inf.
  - `mean_valid_frame_ratio`: `0.99952` overall (`0.99975` preserved `3,633`, `0.99936` new `5,291`).
  - `all_checks_passed = true` across all `12` integrity checks (exact count `8,924`, zero duplicate `clip_base`, exact manifest row order, identical masks between `.npz` archives).

---

## 4. Training Configurations & Methodology Audit Fixes

1. **Strict Train-Only Preprocessing:** For all held-out evaluations (`val`, `expanded_test`, `historical_test`) and inside every `GroupKFold` fold, L2-normalized EfficientNet-B0 pooling (`3,840`-D: mean, std, half-delta), `StandardScaler`, and `PCA(n_components=64)` (`train_pca_explained_variance_sum = 0.6455` on the 78-subject train split) + `61`-D MediaPipe rich kinematics (`125`-D total fusion) were fit **strictly** on the training partition.
2. **Candidate C v2a Expanded (`train_and_eval_c_v2a_expanded.py`, `46.96s`):**
   - Reference config: `LogisticRegression(C=0.03, class_weight="balanced", max_iter=1000, random_state=42)`.
   - Also ran a `C` ablation on `val` (`C in {0.005, 0.01, 0.03, 0.05, 0.1, 0.3}`): best `val` balanced accuracy per target was `Engagement` `C=0.3` (`0.3277`), `Boredom` `C=0.005` (`0.3884`), `Confusion` `C=0.005` (`0.3656`), `Frustration` `C=0.005` (`0.3644`).
3. **Candidate E Expanded (`train_and_eval_e_expanded.py`, `154.21s`):**
   - **Sample-Mean Weight Normalization (`alpha < 0.99`):** For smoothed ordinal targets (`alpha in {0.5, 0.75, 0.9, 1.0}`), binary sample weights were normalized to unit mean so `C` regularization strength remains comparable across smoothing levels.
   - **Nested Inner 3-Fold GroupKFold for `cand_e_smooth_ord` CV:** Inside each of the 5 outer `dev` folds, `(C, ordinal_alpha)` was selected via inner 3-fold `GroupKFold` to prevent validation leakage in CV metrics.
   - **Val-Selected Configs for Final Shadow Model:** `Engagement` (`C=0.01, alpha=0.75`), `Boredom` (`C=0.1, alpha=0.5`), `Confusion` (`C=0.1, alpha=1.0`), `Frustration` (`C=0.03, alpha=1.0`).
   - **Enforced Ordinal Monotonicity:** Cumulative probabilities `P(y >= 1) >= P(y >= 2) >= P(y >= 3)` were enforced after binary prediction; `enforced_monotonicity_violations = 0` and `probs_sum_max_err = 2.22e-16` across all targets and splits (raw unclipped violations on `expanded_test` were `180/407/369/339` for `orig_ord` and reduced to `62/62/357/339` for `smooth_ord`).

---

## 5. Evaluation Comparison Tables

### 5.1 5-Fold GroupKFold CV: Expanded Dev (`95` Subjects, `7,622` Clips) vs 46-Subject (`3,633` Clips)

| Dataset / Scope | Model | Bal Acc | Macro F1 | MAE (↓) | Spearman | Op Bin AUC | ECE (↓) | Brier (↓) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **46 subj (`3,633` clips)** | Cand C v2a (per-fold mean) | `0.3630` | `0.3080` | — | — | `0.6469` | `0.0895` | — |
| **46 subj (`3,633` clips)** | Cand C v2a (pooled OOF) | `0.3701` | `0.3170` | `0.7254` | `0.2026` | `0.6540` | `0.0668` | — |
| **46 subj (`3,633` clips)** | Cand E Orig (pooled OOF) | `0.3613` | `0.2838` | `0.6861` | `0.2256` | `0.6690` | `0.0904` | — |
| **95 subj (`7,622` clips)** | **Cand C v2a Expanded** | **`0.3918`** | **`0.3242`** | — | — | `0.6923` | `0.0579` | `0.6515` |
| **95 subj (`7,622` clips)** | **Cand E Orig Expanded** | `0.3807` | `0.2583` | `0.7395` | `0.2764` | **`0.6943`** | `0.1126` | `0.6760` |
| **95 subj (`7,622` clips)** | **Cand E Smooth Expanded** | `0.3717` | `0.3163` | **`0.6710`** | **`0.2830`** | `0.6942` | **`0.0528`** | **`0.5803`** |

### 5.2 Historical Held-Out Test (`7` Unseen Subjects, `495` Clips)

| Training Scale | Model | Bal Acc | Macro F1 | MAE (↓) | Spearman | Op Bin AUC | ECE (↓) | Brier (↓) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **46 subj** | Cand C v2a (baseline) | `0.3188` | **`0.3069`** | `0.6510` | `0.1343` | `0.6505` | **`0.0727`** | — |
| **46 subj** | Cand E Orig (baseline) | **`0.3756`** | `0.2898` | `0.6205` | `0.1520` | `0.6571` | `0.0895` | — |
| **112 subj (`78` train)** | Cand C v2a Expanded | `0.3291` | `0.3061` | — | — | `0.6573` | `0.0835` | `0.5586` |
| **112 subj (`78` train)** | Cand E Orig Expanded | `0.3600` | `0.2484` | `0.6362` | `0.1927` | `0.6659` | `0.0937` | `0.5654` |
| **112 subj (`78` train)** | **Cand E Smooth Expanded** | `0.3668` | `0.2994` | **`0.6049`** | **`0.1965`** | **`0.6660`** | `0.0925` | **`0.5217`** |

### 5.3 Expanded Held-Out Test (`10` New Unseen Subjects, `807` Clips)

**Summary Means:**

| Model | Bal Acc | Macro F1 | MAE (↓) | Spearman | Op Bin AUC | ECE (↓) | Brier (↓) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Cand C v2a Expanded** | **`0.3372`** | **`0.3074`** | — | — | `0.6853` | `0.0690` | `0.6704` |
| **Cand E Orig Expanded** | `0.3163` | `0.2537` | `0.7630` | **`0.2723`** | **`0.6930`** | `0.0994` | `0.6934` |
| **Cand E Smooth Expanded** | `0.3195` | `0.2873` | **`0.7193`** | `0.2690` | `0.6917` | **`0.0650`** | **`0.6339`** |

**Per-Dimension Breakdown (`expanded_test`, `807` Clips):**

| Dimension (Support `[0,1,2,3]`) | Model | Bal Acc | Macro F1 | MAE (↓) | Op Bin AUC | ECE (↓) | Per-Class Recall `[0,1,2,3]` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Engagement** `[3, 41, 409, 354]` | C v2a Exp | `0.3214` | **`0.2960`** | — | `0.6987` | **`0.0556`** | `[0.000, 0.341, 0.433, 0.511]` |
| **Engagement** `[3, 41, 409, 354]` | E Orig Exp | **`0.3301`** | `0.2536` | `0.6388` | `0.7051` | `0.1358` | `[0.000, 0.439, 0.090, 0.791]` |
| **Engagement** `[3, 41, 409, 354]` | E Smooth Exp | `0.3125` | `0.2849` | **`0.5663`** | **`0.7149`** | `0.0612` | `[0.000, 0.220, 0.203, 0.828]` |
| **Boredom** `[355, 287, 138, 27]` | C v2a Exp | **`0.3888`** | **`0.3715`** | — | `0.6734` | **`0.0441`** | `[0.544, 0.463, 0.326, 0.222]` |
| **Boredom** `[355, 287, 138, 27]` | E Orig Exp | `0.3309` | `0.2435` | `0.7552` | **`0.6873`** | `0.1897` | `[0.758, 0.115, 0.043, 0.407]` |
| **Boredom** `[355, 287, 138, 27]` | E Smooth Exp | `0.3517` | `0.3473` | **`0.6747`** | `0.6723` | `0.1001` | `[0.704, 0.359, 0.196, 0.148]` |
| **Confusion** `[503, 201, 87, 16]` | C v2a Exp | **`0.3454`** | **`0.3053`** | — | **`0.7094`** | `0.0912` | `[0.467, 0.328, 0.586, 0.000]` |
| **Confusion** `[503, 201, 87, 16]` | E Orig Exp | `0.3228` | `0.2840` | `0.7901` | `0.7079` | **`0.0271`** | `[0.813, 0.030, 0.448, 0.000]` |
| **Confusion** `[503, 201, 87, 16]` | E Smooth Exp | `0.3321` | `0.2835` | **`0.7682`** | `0.7076` | `0.0537` | `[0.781, 0.030, 0.517, 0.000]` |
| **Frustration** `[588, 174, 33, 12]` | C v2a Exp | **`0.2931`** | **`0.2567`** | — | `0.6596` | `0.0850` | `[0.435, 0.374, 0.364, 0.000]` |
| **Frustration** `[588, 174, 33, 12]` | E Orig Exp | `0.2815` | `0.2335` | `0.8680` | **`0.6719`** | **`0.0450`** | `[0.759, 0.011, 0.273, 0.083]` |
| **Frustration** `[588, 174, 33, 12]` | E Smooth Exp | `0.2815` | `0.2335` | **`0.8680`** | **`0.6719`** | **`0.0450`** | `[0.759, 0.011, 0.273, 0.083]` |

---

## 6. Selective Prediction Coverage Tradeoffs (Thresholds Fit Strictly on `val`)

### 6.1 Candidate C v2a Expanded (`expanded_test`, `807` Clips)
- **Engagement:** `cov_100` (`100.0%`, `n=807`): `acc=0.4610`, `bal_acc=0.3214`, `bin_auc=0.6987` → `cov_75` (`72.4%`, `n=584`): `acc=0.4983`, `bal_acc=0.3296`, `bin_auc=0.7401` → `cov_50` (`51.9%`, `n=419`): `acc=0.5131`, `bal_acc=0.3574`, `bin_auc=0.7621` → `cov_25` (`24.2%`, `n=195`): `acc=0.4769`, `bal_acc=0.3491`, `bin_auc=0.7723`.
- **Boredom:** `cov_100` (`100.0%`, `n=807`): `acc=0.4672`, `bal_acc=0.3888`, `bin_auc=0.6734` → `cov_75` (`71.0%`, `n=573`): `acc=0.5148`, `bal_acc=0.4191`, `bin_auc=0.7134` → `cov_50` (`53.8%`, `n=434`): `acc=0.5714`, `bal_acc=0.4528`, `bin_auc=0.7441` → `cov_25` (`35.9%`, `n=290`): `acc=0.6034`, `bal_acc=0.4460`, `bin_auc=0.7411`.
- **Confusion:** `cov_100` (`100.0%`, `n=807`): `acc=0.4362`, `bal_acc=0.3454`, `bin_auc=0.7094` → `cov_75` (`76.0%`, `n=613`): `acc=0.4649`, `bal_acc=0.3589`, `bin_auc=0.7333` → `cov_50` (`45.9%`, `n=370`): `acc=0.5162`, `bal_acc=0.3787`, `bin_auc=0.7560` → `cov_25` (`22.9%`, `n=185`): `acc=0.5838`, `bal_acc=0.3977`, `bin_auc=0.7657`.
- **Frustration:** `cov_100` (`100.0%`, `n=807`): `acc=0.4126`, `bal_acc=0.2931`, `bin_auc=0.6596` → `cov_75` (`73.1%`, `n=590`): `acc=0.4525`, `bal_acc=0.2950`, `bin_auc=0.6742` → `cov_50` (`44.1%`, `n=356`): `acc=0.4747`, `bal_acc=0.3051`, `bin_auc=0.6922` → `cov_25` (`20.5%`, `n=165`): `acc=0.5212`, `bal_acc=0.3311`, `bin_auc=0.7049`.

### 6.2 Candidate E Smoothed Ordinal (`expanded_test`, `807` Clips)
- **Engagement:** `cov_100pct` (`100.0%`, `n=807`): `acc=0.4771`, `bin_auc=0.7149` → `cov_75pct` (`63.8%`, `n=515`): `acc=0.5184`, `bin_auc=0.7484` → `cov_50pct` (`36.2%`, `n=292`): `acc=0.5068`, `bin_auc=0.7217` → `cov_25pct` (`19.8%`, `n=160`): `acc=0.4625`, `bin_auc=0.6843`.
- **Boredom:** `cov_100pct` (`100.0%`, `n=807`): `acc=0.4758`, `bin_auc=0.6723` → `cov_75pct` (`71.0%`, `n=573`): `acc=0.5183`, `bin_auc=0.7034` → `cov_50pct` (`45.2%`, `n=365`): `acc=0.5753`, `bin_auc=0.7432` → `cov_25pct` (`26.9%`, `n=217`): `acc=0.6636`, `bin_auc=0.7838`.
- **Confusion:** `cov_100pct` (`100.0%`, `n=807`): `acc=0.5502`, `bin_auc=0.7076` → `cov_75pct` (`71.4%`, `n=576`): `acc=0.6059`, `bin_auc=0.7304` → `cov_50pct` (`42.0%`, `n=339`): `acc=0.7021`, `bin_auc=0.7106` → `cov_25pct` (`23.2%`, `n=187`): `acc=0.7540`, `bin_auc=0.6679`.
- **Frustration:** `cov_100pct` (`100.0%`, `n=807`): `acc=0.5675`, `bin_auc=0.6719` → `cov_75pct` (`66.9%`, `n=540`): `acc=0.6537`, `bin_auc=0.7105` → `cov_50pct` (`42.3%`, `n=341`): `acc=0.7331`, `bin_auc=0.7050` → `cov_25pct` (`20.7%`, `n=167`): `acc=0.7784`, `bin_auc=0.6135`.

*Note on `historical_test` (`495` clips) selective prediction:* On `historical_test`, `C v2a Expanded` `Engagement` `bin_auc` rises cleanly `0.7728 -> 0.8254 -> 0.8726 -> 0.9229` (`cov_100 -> cov_25`), while `Confusion` and `Frustration` `bin_auc` drop at `cov_25` (`0.4444` and `0.4978` for C v2a; `0.6464` and `0.4560` for E Smooth) because high-confidence predictions collapse onto majority class `0`.

---

## 7. Limitations & Mixed/Negative Findings

1. **Cross-Subject Generalization Gap:** `expanded_test` (`10` unseen subjects) 4-class balanced accuracy (`0.3163–0.3372`) is noticeably lower than `dev` 5-fold GroupKFold (`0.3717–0.3918`). Linear models over frozen EfficientNet-B0 + 61-D kinematics improve operational binary AUC (`0.6853–0.6930` on `expanded_test` vs `0.6505–0.6571` on 46-subject `historical_test`), but still struggle on 4-way ordinal separation for unseen subjects.
2. **Severe Minority-Class Scarcity:** Even at `8,924` clips, `Engagement=0` has only `55` train, `2` val, `3` expanded_test, and `1` historical_test clips; `Confusion=3` and `Frustration=3` have `16` and `12` clips in `expanded_test` (`0.000`–`0.083` recall).
3. **Middle-Class (`1`) Squeeze in Ordinal Models:** Ordinal subtraction still suppresses class `1` recall on `Confusion` (`0.030` on `expanded_test`) and `Frustration` (`0.011`), though `cand_e_smooth_ord` substantially recovers `Boredom` class `1` recall (`0.115 -> 0.359`) and cuts ECE (`0.0994 -> 0.0650`).
4. **Shadow-Only Status & Pending Physical Webcam Validation:** Both 112-subject models are exported as `shadow_only = true` browser JSON bundles and validated in automated Playwright E2E with mocked/unavailable webcam, but neither is promoted to production until manual physical-webcam validation is completed and cross-subject/minority-class performance justifies promotion.

---

## 8. Browser Bundle Export, Shadow Integration & Validation

### 8.1 Exported Shadow-Only Browser Bundles (Production Bundle Unchanged)
- **Production Reference Preserved:** `frontend/public/models/candidate_c_multimodal_v2_bundle.json`
- **Candidate C v2a Expanded (`frontend/public/models/candidate_c_v2a_expanded_v1_bundle.json`):**
  - Exported via `ml/experiments/candidate_c_v2a_expanded_112subj/export_c_v2a_expanded_bundle.py`
  - Size: `6,111,825` bytes | File SHA-256: `542268069c5f654b20abf20b65160834a4abe9b90126a5d4b72be9607981782d`
  - `manifest.sha256.weights_sha256`: `9061047186c9957ee7f4432bbc17dfab7d6f308943d50cc6e39b91cd415e42c7`
  - `manifest.shadow_only = true`, `manifest.version = "2.0.0-expanded-shadow"`
- **Candidate E Smoothed Ordinal Expanded (`frontend/public/models/candidate_e_smooth_ord_expanded_v1_bundle.json`):**
  - Exported via `ml/experiments/candidate_e_expanded_112subj/export_e_expanded_bundle.py`
  - Size: `3,046,816` bytes | File SHA-256: `ad4ba629d89a07d1abe4e894694f9ed84a3b35ec07d16e301e408a5c7a877870`
  - `manifest.sha256`: `4a83417ccaacb09d85337b63305f7c6952acdb01588f13b241680b37fd196786`
  - `manifest.shadow_only = true`, `manifest.version = "1.0.0-shadow"`

### 8.2 Isolated Frontend Shadow Integration
- `frontend/src/services/candidateCExpandedService.ts` and `frontend/src/services/candidateEExpandedService.ts` instantiate isolated `CandidateCService` / `CandidateEService` instances with `NaN`/`Infinity` input sanitization and `resetWindow()`.
- `frontend/src/services/visionEngine.ts` and `frontend/src/context/AffectiveContext.tsx` run both challengers independently of `candidateBSvc?.isReady()`, clear predictions and reset windows on camera-off, tab-hide, or mute, dispose cleanly on `stop()`, and keep `attentionMonitor`, `learnerStateClassifier`, and `closedLoopController` (adaptive check-ins, cooldowns, and learner-facing reports) completely isolated.

### 8.3 Python/Browser Parity Results
- **Python Round-Trip (`expanded_test` 807 clips / 7 fixtures):**
  - Candidate C v2a Expanded: `max_abs_diff = 9.992e-15`
  - Candidate E Smooth Ord Expanded: `max_abs_diff_probabilities = 1.885e-6`, `28/28` class & `uncertain` agreement
- **Node/JS Parity (`frontend/tests/candidate_c_v2a_expanded_parity.test.mjs`, `3/3` passed):**
  - `192` probability comparisons: `max_abs_error = 1.126e-7`, `mean_abs_error = 1.028e-8` (`< 5e-5`), plus `NO_FACE`, `INSUFFICIENT_DATA`, `NaN`/`Inf` sanitization, `resetWindow()`, `dispose()`, and `affectnet_enet_b0_dual.onnx` E2E pipeline.
- **Node/JS Parity (`frontend/tests/candidate_e_smooth_ord_expanded_parity.test.mjs`, `3/3` passed):**
  - `128` probability comparisons: `max_abs_error = 1.393e-5`, `mean_abs_error = 3.578e-6`
  - `20` expected score comparisons: `max_abs_error = 2.595e-5`, `mean_abs_error = 7.580e-6`
  - `28/28` `isUncertain` agreement, monotonic `cumulativeProbs`, plus `NO_FACE`, `INSUFFICIENT_DATA`, `NaN`/`Inf` sanitization, `resetWindow()`, `dispose()`, and `affectnet_enet_b0_dual.onnx` E2E pipeline.

### 8.4 Quality Gates & Playwright E2E Results
- `npm test`: `56/56` `.test.mjs` (including `shadow_qa_diagnostics.test.mjs`) + `8/8` `affectNetService.test.ts` passed.
- `npm run lint` (`--max-warnings 0`), `npx tsc --noEmit`, `npm run build` (`vite build` in `10.64s`): all passed (exit code `0`).
- **Playwright E2E (`04-live-class-and-webcam.spec.ts`, `08-candidate-a-4state-ml.spec.ts`, `09-expanded-shadow-challengers.spec.ts`, `10-dev-shadow-qa.spec.ts`):** `7/7` passed (`12.9s`), HTTP 200 bundle fetch, `p95 < 20ms`, zero `pageerror`/`console.error`, denied-camera & session-reset verification on `/dev/shadow-qa`, and no auto-triggered adaptive modal.

### 8.5 Developer-Only Physical Webcam QA Procedure & Promotion Gate
> [!NOTE]
> Automated Playwright suites use mocked/unavailable camera APIs. Physical webcam validation remains **outstanding** and must be executed manually on real hardware. Neither 112-subject challenger is promoted to production.

1. **Start Backend & Frontend Locally:**
   - Backend (optional for `/dev/shadow-qa`, required for full app login):
     ```powershell
     Set-Location backend; .\.venv_new\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
     ```
   - Frontend (local dev server):
     ```powershell
     Set-Location frontend; npm.cmd run dev -- --host 127.0.0.1 --port 5173
     ```
2. **Open the Local Developer-Only QA Workflow:**
   - Navigate to `http://127.0.0.1:5173/dev/shadow-qa?devShadowQa=1` (in production builds without `?devShadowQa=1` or `localStorage.eduflow_dev_shadow_qa = "1"`, this route redirects away and is never linked to students or teachers).
   - Confirm the privacy banner, `Session #1`, and initial `OFFLINE` / `UNINITIALIZED` states.
3. **Grant Webcam Permission:**
   - Click **Start Camera** inside the Webcam Sensor card and allow browser camera access.
   - Verify `Webcam Sensor` transitions to `CONNECTED`, `Camera Hardware` shows `AVAILABLE`, and `Cand C v2a Expanded` + `Cand E Smooth Ord Exp` reach `READY`.
   - *(Optional negative check)*: Test blocking camera permission in browser settings and confirm `PERMISSION_DENIED` is logged cleanly.
4. **Run a Normal Visibility Session (>= 60 seconds):**
   - Sit under normal lighting looking at the screen until `Sequence Buffer` reaches `>= 10/50` valid frames.
   - Confirm **Production Reference Path** (`FOCUSED` / `NEEDS_SUPPORT` / `LOW_ENGAGEMENT`), **Candidate C v2a Expanded** (`SUCCESS`), and **Candidate E Smooth Ord Exp** (`SUCCESS`, showing `UNCERTAIN` or `p=...` per dimension) all update cleanly.
   - Test **poor lighting / partial face visibility** and confirm outputs stay finite (`NaN`-free) and do not crash.
5. **Test Face Loss & Recovery:**
   - Step out of frame or cover the camera for 5–10 seconds.
   - Confirm `FACE_LOST` is logged in the Lifecycle Event Log, `Face-Loss Events` increments, and both challengers transition to `NO_FACE` (`Unknown / Insufficient`) without retaining stale `SUCCESS` predictions.
   - Return to frame and confirm recovery back to `SUCCESS`.
6. **Test Camera-Off & Tab-Hide Behavior:**
   - Switch to another browser tab for 5 seconds, then return: confirm `TAB_HIDDEN` / `TAB_RESTORED` events, cleared shadow predictions while hidden, and clean resumption.
   - Click **Stop Camera**: confirm status returns to `OFFLINE` and stale async frames do not repopulate predictions.
7. **Compare Candidate C & Candidate E:**
   - Inspect **Session Comparison Diagnostics**: `Valid Windows`, `Insufficient/NoFace`, `C vs E Disagreement %` (overall and per-dimension), `Latency (mean / max ms)`, and 4-class `[VL/L/H/VH]` histograms + Candidate E `Uncert` counts.
8. **Reset the Session & Confirm Cleanup:**
   - Click **Reset / End Session**. Confirm `Session #2` starts, all counters/histograms reset to `0`, `SESSION_RESET` appears, and no network requests or `localStorage` biometric entries were created.

**What Evidence to Record & Share:**
- Screenshot of `/dev/shadow-qa` at the end of the 60s visibility + face-loss + recovery run (showing `Session Comparison Diagnostics` table and `Lifecycle Event Log`).
- Copy of the `Valid Windows`, `Face-Loss Events`, `C vs E Disagreement %`, `Latency`, per-dimension `[VL/L/H/VH]` counts, and any `Session Errors` or console errors observed.

---

## 9. Reproducibility: Environment, Commands & Artifact Inventory

- **Python Environment:** `backend\.venv_new\Scripts\python.exe` (`Python 3.12.10`)
- **Ingestion & Merge Commands:**
  ```powershell
  backend\.venv_new\Scripts\python.exe ml\ingestion\prepare_full_daisee.py --verify-videos --resume
  backend\.venv_new\Scripts\python.exe ml\ingestion\extract_expanded_features.py
  backend\.venv_new\Scripts\python.exe ml\ingestion\merge_expanded_features.py
  ```
- **Shadow Training & Evaluation Commands:**
  ```powershell
  backend\.venv_new\Scripts\python.exe ml\experiments\candidate_c_v2a_expanded_112subj\train_and_eval_c_v2a_expanded.py
  backend\.venv_new\Scripts\python.exe ml\experiments\candidate_e_expanded_112subj\train_and_eval_e_expanded.py
  ```
- **Browser Bundle Export & Verification Commands:**
  ```powershell
  backend\.venv_new\Scripts\python.exe ml\experiments\candidate_c_v2a_expanded_112subj\export_c_v2a_expanded_bundle.py
  backend\.venv_new\Scripts\python.exe ml\experiments\candidate_e_expanded_112subj\export_e_expanded_bundle.py
  Set-Location frontend; npm.cmd test; npm.cmd run lint; npx tsc --noEmit; npm.cmd run build
  ```

---

## 10. Reliability Audit, Browser Hardening & 8-Gate Promotion Verdict

Following the integration and physical webcam QA setup, an end-to-end reliability and generalization audit was executed on the 112-subject (`8,924`-clip) expanded dataset, browser inference services, and adaptive safety boundaries (`ml/experiments/reliability_audit_112subj/evaluate_promotion_gates.py`, `ml/experiments/reliability_audit_112subj/promotion_gate_report.json`).

### 10.1 Expanded Dataset & Generalization Audit (112 Subjects, 8,924 Clips)
- **Integrity Verified:** `8,924` clips across `112` subjects (`train`: 78 subj / 6,299 clips, `val`: 17 subj / 1,323 clips, `expanded_test`: 10 subj / 807 clips, `historical_test`: 7 subj / 495 clips), `0` pairwise split overlaps, `mean_valid_frame_ratio = 0.99952`, and `0` `NaN`/`Inf` values.
- **Mean 4-Target Metrics (`expanded_test`, 10 unseen subjects):**
  - **Candidate C v2a Expanded:** `Acc 0.4442`, `BalAcc 0.3372`, `MacroF1 0.3074`, `OpBinAUC 0.6853`, `ECE 0.0690`, `Brier 0.6704`, `SubjBalAcc 0.3429`.
  - **Candidate E Smooth Ord Expanded:** `Acc 0.5177`, `BalAcc 0.3195`, `MacroF1 0.2873`, `OpBinAUC 0.6917`, `ECE 0.0650`, `Brier 0.6339`, `MAE 0.7193`, `Spearman 0.2690`, `SubjBalAcc 0.3352`.
- **Minority-Class & Abstention Behavior:** Extreme class scarcity on `expanded_test` (`Engagement c0` support 3 -> recall `0.0000` for both; `Confusion c3` support 16 -> recall `0.0000` for both; `Frustration c3` support 12 -> recall `0.0000` for C, `0.0833` / F1 `0.0154` for E). Under `val`-fitted abstention (`cov_75`), minority classes are disproportionately abstained (`Frustration c3` abstained `66.67%` for C; `Engagement c0` abstained `66.67%` and `Frustration c3` `50.00%` for E; on `historical_test`, `cov_75` drops E `BalAcc` from `0.3668` to `0.3587`).

### 10.2 Browser Inference & Diagnostics Hardening
- **NaN/Inf & Inference Error Boundaries (`candidateCService.ts`, `candidateEService.ts`):** Wrapped `inferWindow()` in `try/catch`, validated vector lengths and `Number.isFinite` in `predictFromPooledVectors()` (returning `status: 'ERROR'` and `uncertain_count: 4` on invalid inputs), and guarded Candidate E uncertainty (`!Number.isFinite(bestP) || bestP < tau`).
- **Telemetry & Diagnostics (`shadowQaDiagnostics.ts`, `DevShadowQaPage.tsx`):** Added `model_version`, `bundle_name`, `ood_z_norm`, `is_ood`, `oodWindows` (`|z| > 4`), `consecutiveFlips`, `abstention` (`candidateEAnyUncertainWindows`, `candidateEAllUncertainWindows`), and `180ms` timestamp deduplication for `validInferenceWindows.production`.

### 10.3 8-Gate Promotion Verdict: `DO_NOT_PROMOTE`
- **PASS:** Gate 5 (Calibration & reliability — `ECE <= 0.08`), Gate 6 (Browser/Python parity & runtime stability), Gate 7 (Adaptive safety & threshold preservation — `60s` / `300s` / `0.75` / `3` questions / `MAX_STEP_SECONDS = 15` / `MAX_EVIDENCE_GAP_SECONDS = 45` untouched).
- **FAIL:** Gate 1 (Macro-F1 & Balanced Accuracy), Gate 2 (Minority-class recognition), Gate 3 (Subject-level generalization stability), Gate 4 (Uncertainty/Abstention utility).
- **NOT_COMPLETED:** Gate 8 (Physical webcam QA on real hardware remains manual).
- **Decision:** Both Candidate C v2a Expanded and Candidate E Smooth Ord Expanded remain strictly **`shadow_only`** (`DO_NOT_PROMOTE`). Production learner behavior and adaptive interventions remain unchanged.

---

## 11. Controlled Reliability Improvement Experiments (`reliability_improvement_112subj`)

To test whether OOF temperature scaling, higher-dimensional multimodal features (`PCA(128)` + `61-d` MediaPipe = `189-d`), or non-linear classifiers resolve Gates 1–3 without touching `expanded_test` (`807` clips) or `historical_test` (`495` clips) during tuning, we ran three controlled experiments in `ml/experiments/reliability_improvement_112subj/run_experiments.py` (`661.36s`, strictly `train` + `dev_gkf5` OOF temperature fitting):

| Experiment | `expanded_test` BalAcc | `expanded_test` MacroF1 | `expanded_test` OpBinAUC | `expanded_test` ECE | `expanded_test` Brier | `historical_test` BalAcc | `historical_test` MacroF1 | `historical_test` ECE | Gate Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Cand C v2a Baseline** | `0.3372` | `0.3074` | `0.6853` | `0.0690` | `0.6704` | `0.3291` | `0.3061` | `0.0835` | `DO_NOT_PROMOTE` |
| **Cand E Smooth Ord Baseline** | `0.3195` | `0.2873` | `0.6917` | `0.0650` | `0.6339` | **`0.3668`** | `0.2994` | `0.0925` | `DO_NOT_PROMOTE` |
| **Exp 1: `c_v2a_temp_calibrated`** | `0.3372` | `0.3074` | `0.6882` | **`0.0484`** | `0.6638` | `0.3291` | `0.3061` | `0.1116` | `DO_NOT_PROMOTE` |
| **Exp 2: `multimodal_mlp_189d_balanced`** | `0.2929` | `0.2910` | `0.6264` | `0.0782` | `0.5920` | `0.3070` | `0.3004` | `0.1000` | `DO_NOT_PROMOTE` |
| **Exp 3: `multimodal_hgb_lr_blend`** | `0.3321` | **`0.3092`** | **`0.6950`** | `0.0549` | **`0.6176`** | `0.3543` | **`0.3323`** | **`0.0563`** | `DO_NOT_PROMOTE` |

### Key Conclusions
1. **Temperature calibration (`c_v2a_temp_calibrated`)** lowers `expanded_test` ECE from `0.0690` to `0.0484` (`<= 0.05`), but prior shift causes `historical_test` ECE to rise to `0.1116`.
2. **Regularized MLP (`multimodal_mlp_189d_balanced`)** overfits subject-specific visual features on `train`, reducing `expanded_test` `BalAcc` to `0.2929`.
3. **Balanced LR + HistGradientBoosting blend (`multimodal_hgb_lr_blend`)** achieves the strongest overall ranking & calibration balance (`expanded_test` `MacroF1 0.3092`, `OpBinAUC 0.6950`, `Brier 0.6176`; `historical_test` `MacroF1 0.3323`, `ECE 0.0563`), yet still fails Gate 1 (`BalAcc 0.3321 < 0.45`), Gate 2 (`0.0` recall on `Confusion=3`, `Frustration=3`, `Engagement=0`), and Gate 3 (`ECE > 0.05`).
4. **Final Model Decision:** All challengers remain **`shadow_only = true`** (`DO_NOT_PROMOTE`). Production reference bundle and all adaptive thresholds (`60s` / `300s` / `0.75` / `3` questions) remain unchanged.
