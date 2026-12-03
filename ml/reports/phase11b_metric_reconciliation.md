# EduFlow 2.0 — Phase 11B: Stage-2 Metric Reconciliation & Integrity Audit

**Date:** 2026-11-28  
**Script:** [`reconcile_stage2.py`](../../scratch/reconcile_stage2.py)  
**Scope:** Independent recalculation of all Stage-2 metrics directly from `outer_predictions/*.npz` and `inner_oof_calibrated/*` for **`G-Raw`**, **`G-CausalL2`** ([`milestone5b_full_inner_oof/`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof)), **`H2b`**, and **`H1c`** ([`stage2_full_cv/`](../../ml/experiments/stage2_full_cv)), plus SHA256 integrity verification and exact `zero_pos` / `all_pos` subject ID recovery.

---

## 1. Artifact Integrity & Historical Baseline Verification

| Artifact Store | Manifest / Check | Entries | Missing | Mismatches | Status |
|---|---|---:|---:|---:|---|
| [`stage2_full_cv/`](../../ml/experiments/stage2_full_cv) | [`sha256_manifest.json`](../../ml/experiments/stage2_full_cv/sha256_manifest.json) | `374` | `0` | `0` | **PASS (Untouched)** |
| [`milestone5b_full_inner_oof/`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof) | [`milestone5b_sha256_manifest.json`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_sha256_manifest.json) | `399` | `0` | `0` | **PASS (Untouched)** |
| [`stage1_screening/`](../../ml/experiments/stage1_screening) | Directory & file count check | `242` files | — | — | **Present (Untouched)** |
| `outer_folds_manifest.csv` | Exact DataFrame equality (M5B vs Stage-2) | `3,633` clips (`46` subjs) | `0` | `0` | **PASS (Identical)** |

- All `60` `outer_predictions/*.npz` and `60` `inner_oof_calibrated/*_inner_oof.npz` + `*_calibration.json` files across the `4` models (`G-Raw`, `G-CausalL2`, `H2b`, `H1c` × `5` folds × `3` seeds) were verified for `outer_pred == (outer_platt_prob1 >= frozen_threshold)` and `len(val_true) + len(outer_idx) == 3,633` with `0` index overlap.

---

## 2. Resolution of `H1c` Fold 4 `R1` Discrepancy (`0.1547` vs `0.3152`)

There is **no reporting error** in [`phase7_stage2_validation.md`](../../ml/reports/phase7_stage2_validation.md) or [`phase11a_failure_analysis.md`](../../ml/reports/phase11a_failure_analysis.md). The two values measure different evaluation scopes:

- **`0.3152 ± 0.0803`** is `H1c`'s **Pooled `R1`** across all `n = 3,633` outer-test clips (3-seed mean: seed `42` = `0.4056`, seed `100` = `0.2522`, seed `2024` = `0.2877`).
- **`0.1547 ± 0.0828`** is `H1c`'s **Fold 4 `R1`** across the `n = 774` clips (`153` positives) in Outer Fold 4:

| Scope | Seed | Thresh | `n` (`n_pos`) | `pred_pos` (`rate`) | `mean_p1` | `P1` | `R1` | `BAcc` | Confusion Matrix `[[TN, FP], [FN, TP]]` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| **Fold 4** | `42` | `0.28` | `774` (`153`) | `24` (`0.0310`) | `0.1714` | `0.4167` | `0.0654` | `0.5214` | `[[607, 14], [143, 10]]` |
| **Fold 4** | `100` | `0.27` | `774` (`153`) | `94` (`0.1214`) | `0.1802` | `0.3723` | `0.2288` | `0.5669` | `[[562, 59], [118, 35]]` |
| **Fold 4** | `2024` | `0.27` | `774` (`153`) | `65` (`0.0840`) | `0.1923` | `0.4000` | `0.1699` | `0.5536` | `[[582, 39], [127, 26]]` |
| **Fold 4 Mean ± Std** | — | `0.273` | `774` (`153`) | `61.0` (`0.0788`) | `0.1813` | `0.3963` | **`0.1547 ± 0.0828`** | `0.5473` | Summed `[[1751, 112], [388, 71]]` |
| **Pooled (`0..4`)** | `42` | — | `3,633` (`789`) | `870` (`0.2395`) | — | `0.3678` | `0.4056` | — | — |
| **Pooled (`0..4`)** | `100` | — | `3,633` (`789`) | `467` (`0.1285`) | — | `0.4261` | `0.2522` | — | — |
| **Pooled (`0..4`)** | `2024` | — | `3,633` (`789`) | `587` (`0.1616`) | — | `0.3867` | `0.2877` | — | — |
| **Pooled Mean ± Std** | — | — | `3,633` (`789`) | `641.3` (`0.1765`) | — | `0.3936` | **`0.3152 ± 0.0803`** | `0.5885` | Summed `[[7354, 1178], [1621, 746]]` |

Every metric in [`phase7_stage2_validation.md`](../../ml/reports/phase7_stage2_validation.md) and [`phase11a_failure_analysis.md`](../../ml/reports/phase11a_failure_analysis.md) matched our independent recalculation to 4 decimal places; therefore, **neither report required edits**.

---

## 3. Reconciled Metrics by Aggregation Scope

### 3.1 Pooled Outer-Test Metrics (`n = 3,633` per seed → 3-Seed Mean ± Std)

| Model | `BAcc` | `MF1` | `PR-AUC` | `ROC-AUC` | `ECE (10 bins)` | `Brier` | `P1` | `R1` | `F1_1` | `FPR` | `FNR` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`G-Raw`** | `0.5995 ± 0.0020` | `0.5990 ± 0.0026` | `0.3380 ± 0.0112` | `0.6767 ± 0.0121` | `0.0248 ± 0.0015` | `0.1604 ± 0.0017` | `0.3709` | `0.3760` | `0.3734` | `0.1770` | `0.6240` |
| **`G-CausalL2`** | `0.5924 ± 0.0092` | `0.5934 ± 0.0101` | `0.3407 ± 0.0080` | `0.6758 ± 0.0129` | `0.0231 ± 0.0017` | `0.1603 ± 0.0013` | `0.3665` | `0.3557` | `0.3609` | `0.1709` | `0.6443` |
| **`H2b`** | `0.5998 ± 0.0094` | `0.5965 ± 0.0053` | `0.3293 ± 0.0076` | `0.6780 ± 0.0071` | `0.0372 ± 0.0109` | `0.1613 ± 0.0008` | `0.3622` | `0.3908` | `0.3752` | `0.1912` | `0.6092` |
| **`H1c`** | `0.5885 ± 0.0152` | `0.5919 ± 0.0087` | `0.3569 ± 0.0133` | `0.6839 ± 0.0189` | `0.0394 ± 0.0138` | `0.1601 ± 0.0020` | `0.3936` | `0.3152` | `0.3442` | `0.1381` | `0.6848` |

### 3.2 Fold-Averaged Metrics (Mean ± Std Across 5 Fold Means) & Per-Fold Breakdown

| Model | Fold-Avg `BAcc` | Fold-Avg `MF1` | Fold-Avg `R1` | Fold-Avg `PR-AUC` | Fold-Avg `ECE` |
|---|---:|---:|---:|---:|---:|
| **`G-Raw`** | `0.5958 ± 0.0349` | `0.5856 ± 0.0413` | `0.3729 ± 0.1575` | `0.3700 ± 0.0537` | `0.0554 ± 0.0227` |
| **`G-CausalL2`** | `0.5890 ± 0.0261` | `0.5803 ± 0.0298` | `0.3527 ± 0.1565` | `0.3686 ± 0.0501` | `0.0571 ± 0.0214` |
| **`H2b`** | `0.5963 ± 0.0435` | `0.5766 ± 0.0358` | `0.3878 ± 0.2225` | `0.3569 ± 0.0480` | `0.0612 ± 0.0287` |
| **`H1c`** | `0.5862 ± 0.0243` | `0.5831 ± 0.0277` | `0.3127 ± 0.1062` | `0.3719 ± 0.0447` | `0.0484 ± 0.0246` |

*Per-Fold 3-Seed Means (`0..4`):*
- **`G-Raw`:** F0 `BAcc=0.6365, R1=0.4177` | F1 `0.5920, 0.5020` | F2 `0.6063, 0.4915` | F3 `0.6031, 0.3355` | F4 `0.5408, 0.1176`
- **`G-CausalL2`:** F0 `0.6032, 0.3169` | F1 `0.6043, 0.5402` | F2 `0.5931, 0.4380` | F3 `0.6012, 0.3487` | F4 `0.5430, 0.1198`
- **`H2b`:** F0 `0.5774, 0.2449` | F1 `0.6426, 0.6345` | F2 `0.6156, 0.5513` | F3 `0.6156, 0.4189` | F4 `0.5304, 0.0893`
- **`H1c`:** F0 `0.6120, 0.3189` | F1 `0.5904, 0.4478` | F2 `0.5985, 0.3504` | F3 `0.5826, 0.2917` | F4 `0.5473, 0.1547`

### 3.3 Subject-Averaged (`n = 46` / `n = 42` Dual-Class) & `GenderClips` Subgroup Metrics

| Model | `subj_BAcc` (`n=42`) | `between_subj_std(mean_p1)` | `0_pos_subjs` | `all_pos_subjs` | Paired vs `G-Raw` (`t p` / `W p` / `wins`) | `M` (`31` subjs): `R1 / FPR / BAcc / 0_pos` | `F` (`9` subjs): `R1 / FPR / BAcc / 0_pos` | `UNK` (`6` subjs): `R1 / FPR / 0_pos` |
|---|---:|---:|---:|---:|---|---|---|---|
| **`G-Raw`** | `0.5534 ± 0.0738` | `0.0971` | `6/46` | `1/46` | — | `0.3884 / 0.2445 / 0.5720 / 1` | `0.3132 / 0.0633 / 0.6249 / 3` | `0.4912 / 0.1197 / 2` |
| **`G-CausalL2`** | `0.5484 ± 0.0742` | `0.0978` | `7/46` | `1/46` | `0.0297 / 0.0362 / 11` | `0.3538 / 0.2345 / 0.5597 / 2` | `0.3333 / 0.0651 / 0.6341 / 3` | `0.4912 / 0.1147 / 2` |
| **`H2b`** | `0.5413 ± 0.0950` | `0.0955` | `7/46` | `2/46` | `0.2552 / 0.1392 / 12` | `0.3702 / 0.2400 / 0.5651 / 1` | `0.4267 / 0.1000 / 0.6634 / 4` | `0.5263 / 0.1638 / 2` |
| **`H1c`** | `0.5686 ± 0.0824` | `0.0538` | `3/46` | `0/46` | `0.1735 / 0.1896 / 23` | `0.3140 / 0.1794 / 0.5673 / 1` | `0.3114 / 0.0837 / 0.6138 / 2` | `0.3509 / 0.0791 / 0` |

*(Note: `phase5b_controlled_experiment_plan.md` Section 1 line 16 had an early pre-mapping note of `15` Female subjects; actual `GenderClips/` mapping covers `40/46` subjects: `31 M` [`2,208` clips, `pos_rate = 0.2577`], `9 F` [`919` clips, `pos_rate = 0.1980`], and `6 UNK` [`506` clips, `pos_rate = 0.0751`], as accurately reported in `phase7_stage2_validation.md`.)*

---

## 4. Exact Recovered `zero_pos` and `all_pos` Subject IDs (Across All 3 Seeds)

Recovered directly from `outer_predictions/*.npz` (`subject_ids` and `outer_pred`):

### 4.1 `zero_pos` Subjects (`0` positive predictions across all `3` seeds `[42, 100, 2024]`)

| Subject ID | Fold | Gender | Clips | True Pos (`rate`) | `G-Raw` (`mean_p1`) | `G-CausalL2` (`mean_p1`) | `H2b` (`mean_p1`) | `H1c` (`mean_p1`) |
|---|---:|---|---:|---:|---|---|---|---|
| **`110011`** | `4` | `M` | `75` | `8` (`0.1067`) | **0_pos** (`0.1617`) | **0_pos** (`0.1514`) | **0_pos** (`0.1418`) | **0_pos** (`0.1450`) |
| **`342227`** | `0` | `F` | `97` | `2` (`0.0206`) | **0_pos** (`0.1115`) | **0_pos** (`0.1136`) | **0_pos** (`0.1374`) | **0_pos** (`0.1351`) |
| **`459999`** | `0` | `F` | `82` | `11` (`0.1341`) | **0_pos** (`0.0873`) | **0_pos** (`0.0854`) | **0_pos** (`0.1313`) | **0_pos** (`0.1110`) |
| **`334463`** | `4` | `F` | `108` | `26` (`0.2407`) | **0_pos** (`0.0830`) | **0_pos** (`0.0831`) | **0_pos** (`0.0965`) | Recovered |
| **`337021`** | `1` | `UNK` | `90` | `3` (`0.0333`) | **0_pos** (`0.1042`) | **0_pos** (`0.1101`) | **0_pos** (`0.1282`) | Recovered |
| **`401835`** | `3` | `UNK` | `83` | `3` (`0.0361`) | **0_pos** (`0.1003`) | **0_pos** (`0.1027`) | **0_pos** (`0.0977`) | Recovered |
| **`110012`** | `4` | `M` | `87` | `11` (`0.1264`) | — | **0_pos** (`0.1351`) | — | — |
| **`181374`** | `4` | `F` | `112` | `5` (`0.0446`) | — | — | **0_pos** (`0.1325`) | — |

### 4.2 `all_pos` Subjects (`100%` positive predictions across all `3` seeds `[42, 100, 2024]`)

| Subject ID | Fold | Gender | Clips | True Pos (`rate`) | `G-Raw` (`mean_p1`) | `G-CausalL2` (`mean_p1`) | `H2b` (`mean_p1`) | `H1c` |
|---|---:|---|---:|---:|---|---|---|---|
| **`110010`** | `4` | `M` | `1` | `1` (`1.0000`) | **all_pos** (`0.2909`) | **all_pos** (`0.2867`) | **all_pos** (`0.3193`) | `0/46` |
| **`310080`** | `4` | `M` | `3` | `1` (`0.3333`) | — | — | **all_pos** (`0.5033`) | `0/46` |
