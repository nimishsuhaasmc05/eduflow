# EduFlow 2.0 — Phase 7: Stage-2 Full `5 × 4 × 3` Nested CV Validation (`H2b` & `H1c`)

**Date:** 2026-11-28  
**Scope:** Full `5 × 4 × 3` nested CV validation on DAiSEE `binary_boredom` (`3,633` clips, `46` subjects) for Stage-1 promoted candidates **`H2b`** (EffNet-Only) and **`H1c`** (Causal Delta + Per-Frame L2 + MP)  
**Script:** [`run_stage2_validation.py`](../../scratch/run_stage2_validation.py)  
**Output Directory:** [`ml/experiments/stage2_full_cv/`](../../ml/experiments/stage2_full_cv) (`374` files verified in [`sha256_manifest.json`](../../ml/experiments/stage2_full_cv/sha256_manifest.json), `0` mismatches)  
**Immutable Baselines:** Milestone 5B [`G-Raw`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_predictions) and [`G-CausalL2`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_predictions)

> [!IMPORTANT]
> **No Model Promoted / No ONNX Export:** Neither `H2b` nor `H1c` passed the Stage-2 promotion gate in [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md#L127-L132). Both are classified as **FAIL** against the strict all-criteria promotion bar. Immutable `G-Raw`, `G-CausalL2`, [`stage1_screening/`](../../ml/experiments/stage1_screening), and [`frontend/public/models/`](../../frontend/public/models) remain untouched.

---

## 1. Protocol, Leakage & Causality Verification

- **Nested CV Design:** `5` outer folds (`0..4` from [`outer_folds_manifest.csv`](../../ml/experiments/stage2_full_cv/outer_folds_manifest.csv)) × `4` inner folds (`StratifiedGroupKFold(n_splits=4)` grouped by `subject_id`, stratified by `y_4c`) × `3` seeds (`[42, 100, 2024]`) = **`60` runs per candidate (`120` runs total)**.
- **Leakage & Causality Checks Passed:**
  - `120/120` inner checkpoints/predictions and `40` `StandardScaler` artifacts verified with `0` subject overlap across `(in_tr_idx, in_va_idx, outer_te_idx)` and `100%` inner-OOF coverage.
  - Zero-future-frame causality assertion passed for `H1c` (`eff[:, 15:, :] = 999.0` produced `0` change in `t < 15` at `atol=1e-6`).
  - 4-fold inner-OOF Platt scaling (`LogisticRegression(C=1.0)` on `logit_1 - logit_0`) and Macro-F1 threshold grid (`[0.10, 0.90]`, step `0.01`, `81` points) fit strictly on concatenated inner-validation logits.
- **Compute & Memory Profile (`torch 2.14.1+cpu`, `cuda: False`, `4` threads):**
  - `H2b` (`60` runs): `5,580.32 s` (`93.0 min`, mean `93.01 s/run`).
  - `H1c` (`60` runs): `4,189.56 s` (`69.8 min`, mean `69.83 s/run`).
  - Total Stage-2 script wall time (including checkpoint resume & evaluation): `6,364.1 s` (`106.1 min`), peak RSS: `5,340.0 MB`.

---

## 2. Pooled Outer-Test Results (3-Seed Mean ± Std, `n = 3,633` clips)

| Model | Acc | BAcc | MF1 | P1 | R1 | F1_1 | FPR | FNR | PR-AUC | ROC-AUC | Brier | ECE (10 bins) | Summed CM (`3` seeds) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **`G-Raw`** *(M5B)* | `0.7259 ± 0.0039` | `0.5995 ± 0.0020` | **`0.5990 ± 0.0026`** | `0.3709 ± 0.0061` | `0.3760 ± 0.0039` | `0.3734 ± 0.0028` | `0.1770 ± 0.0056` | `0.6240 ± 0.0039` | `0.3380 ± 0.0112` | `0.6767 ± 0.0121` | `0.1604 ± 0.0017` | `0.0248 ± 0.0015` | `[[7022, 1510], [1477, 890]]` |
| **`G-CausalL2`** *(M5B)* | `0.7263 ± 0.0100` | `0.5924 ± 0.0092` | `0.5934 ± 0.0101` | `0.3665 ± 0.0189` | `0.3557 ± 0.0106` | `0.3609 ± 0.0136` | `0.1709 ± 0.0112` | `0.6443 ± 0.0106` | `0.3407 ± 0.0080` | `0.6758 ± 0.0129` | `0.1603 ± 0.0013` | **`0.0231 ± 0.0017`** | `[[7074, 1458], [1525, 842]]` |
| **`H2b`** *(EffNet-Only)* | `0.7180 ± 0.0089` | **`0.5998 ± 0.0094`** | `0.5965 ± 0.0053` | `0.3622 ± 0.0066` | **`0.3908 ± 0.0394`** | **`0.3752 ± 0.0173`** | `0.1912 ± 0.0217` | **`0.6092 ± 0.0394`** | `0.3293 ± 0.0076` | `0.6780 ± 0.0071` | `0.1613 ± 0.0008` | `0.0372 ± 0.0109` | `[[6901, 1631], [1442, 925]]` |
| **`H1c`** *(Causal Delta+L2+MP)* | **`0.7432 ± 0.0223`** | `0.5885 ± 0.0152` | `0.5919 ± 0.0087` | **`0.3936 ± 0.0297`** | `0.3152 ± 0.0803` | `0.3442 ± 0.0366` | **`0.1381 ± 0.0506`** | `0.6848 ± 0.0803` | **`0.3569 ± 0.0133`** | **`0.6839 ± 0.0189`** | **`0.1601 ± 0.0020`** | `0.0394 ± 0.0138` | `[[7354, 1178], [1621, 746]]` |

---

## 3. Per-Fold Breakdown (3-Seed Mean)

| Model | Fold | Thresh | Inner ECE | Acc | BAcc | MF1 | P1 | R1 | F1_1 | FPR | FNR | PR-AUC | ROC-AUC | Brier | ECE | `mean_p1` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`G-Raw`** | 0 | `0.280` | `0.0239` | `0.7539` | `0.6365` | `0.6375` | `0.4712` | `0.4177` | `0.4332` | `0.1446` | `0.5823` | `0.4385` | `0.7516` | `0.1596` | `0.0722` | `0.2065` |
| **`G-Raw`** | 1 | `0.267` | `0.0238` | `0.6398` | `0.5920` | `0.5692` | `0.3263` | `0.5020` | `0.3951` | `0.3180` | `0.4980` | `0.3061` | `0.6637` | `0.1783` | `0.0827` | `0.2450` |
| **`G-Raw`** | 2 | `0.270` | `0.0219` | `0.6709` | `0.6063` | `0.5847` | `0.3313` | `0.4915` | `0.3956` | `0.2788` | `0.5085` | `0.3959` | `0.6725` | `0.1597` | `0.0394` | `0.2295` |
| **`G-Raw`** | 3 | `0.290` | `0.0241` | `0.7608` | `0.6031` | `0.6086` | `0.4023` | `0.3355` | `0.3646` | `0.1293` | `0.6645` | `0.3830` | `0.6930` | `0.1494` | `0.0276` | `0.2083` |
| **`G-Raw`** | 4 | `0.260` | `0.0402` | `0.7967` | `0.5408` | `0.5278` | `0.4733` | `0.1176` | `0.1720` | `0.0360` | `0.8824` | `0.3263` | `0.6140` | `0.1560` | `0.0549` | `0.1428` |
| **`H2b`** | 0 | `0.257` | `0.0210` | `0.7558` | `0.5774` | `0.5836` | `0.4511` | `0.2449` | `0.3159` | `0.0900` | `0.7551` | `0.4187` | `0.7378` | `0.1666` | `0.0931` | `0.1979` |
| **`H2b`** | 1 | `0.247` | `0.0232` | `0.6469` | **`0.6426`** | **`0.5977`** | `0.3573` | **`0.6345`** | **`0.4572`** | `0.3493` | `0.3655` | `0.3076` | `0.6687` | `0.1754` | `0.0906` | `0.2429` |
| **`H2b`** | 2 | `0.270` | `0.0364` | `0.6517` | `0.6156` | `0.5767` | `0.3338` | `0.5513` | `0.4062` | `0.3201` | `0.4487` | `0.3896` | `0.6888` | `0.1591` | `0.0353` | `0.2381` |
| **`H2b`** | 3 | `0.247` | `0.0371` | `0.7315` | `0.6156` | `0.6086` | `0.3729` | `0.4189` | `0.3902` | `0.1876` | `0.5811` | `0.3551` | `0.6963` | `0.1514` | `0.0356` | `0.1918` |
| **`H2b`** | 4 | `0.280` | `0.0367` | `0.7972` | `0.5304` | `0.5166` | `0.4365` | `0.0893` | `0.1483` | `0.0284` | `0.9107` | `0.3135` | `0.6292` | `0.1552` | `0.0514` | `0.1480` |
| **`H1c`** | 0 | `0.277` | `0.0351` | `0.7692` | `0.6120` | `0.6156` | `0.4948` | `0.3189` | `0.3735` | `0.0950` | `0.6811` | `0.4348` | `0.7512` | `0.1628` | `0.0896` | `0.1981` |
| **`H1c`** | 1 | `0.273` | `0.0422` | `0.6662` | `0.5904` | `0.5740` | `0.3499` | `0.4478` | `0.3807` | `0.2669` | `0.5522` | **`0.3420`** | `0.6710` | `0.1702` | `0.0438` | `0.2347` |
| **`H1c`** | 2 | `0.257` | `0.0228` | `0.7378` | `0.5985` | `0.6017` | `0.3926` | `0.3504` | `0.3691` | `0.1535` | `0.6496` | `0.3922` | `0.6898` | `0.1610` | `0.0490` | `0.2146` |
| **`H1c`** | 3 | `0.270` | `0.0398` | `0.7541` | `0.5826` | `0.5807` | `0.4270` | `0.2917` | `0.3147` | `0.1264` | `0.7083` | `0.3707` | `0.6634` | `0.1545` | `0.0295` | `0.2127` |
| **`H1c`** | 4 | `0.273` | `0.0464` | `0.7847` | `0.5473` | `0.5433` | `0.3963` | **`0.1547`** | **`0.2116`** | `0.0601` | `0.8453` | `0.3199` | **`0.6538`** | `0.1528` | **`0.0298`** | **`0.1813`** |

---

## 4. 46-Subject Diagnostics, Paired Tests & GenderClips Evaluation

### 4.1 46-Subject Diagnostics & Paired `subj_BAcc` Tests (`n = 42` subjects with both classes)

| Model | `0_pos_subjs` | `all_pos_subjs` | `between_subj_std(mean_p1)` | `subj_BAcc` (`n=42`) | `subj_FPR_std` | `subj_FNR_std` | 3-Seed Ens ECE | Paired vs `G-Raw` (`t p` / `Wilcoxon p` / `wins`) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **`G-Raw`** | `6/46` | `1/46` | `0.0971` | `0.5534 ± 0.0738` | `0.3277` | `0.3696` | `0.0218` | — |
| **`G-CausalL2`** | `7/46` | `1/46` | `0.0978` | `0.5484 ± 0.0742` | `0.3288` | `0.3659` | `0.0205` | `-0.0050 ± 0.0142` (`p=0.0297` / `0.0362` / `11/42`) |
| **`H2b`** | `7/46` | `2/46` | `0.0955` | `0.5413 ± 0.0950` | `0.3655` | `0.3864` | `0.0355` | `-0.0121 ± 0.0677` (`p=0.2552` / `0.1392` / `12/42`) |
| **`H1c`** | **`3/46`** | **`0/46`** | **`0.0538`** | **`0.5686 ± 0.0824`** | **`0.2424`** | **`0.3044`** | `0.0527` | `+0.0152 ± 0.0710` (`p=0.1735` / `0.1896` / `23/42`) |

*Note:* Comparing `H1c` against `G-CausalL2` (`n=42`): `mean_diff = +0.0201 ± 0.0692`, `paired_t p = 0.0664`, `wilcoxon p = 0.0787`, `wins = 24/42`.

### 4.2 Gender-Stratified Evaluation-Only Diagnostic (`GenderClips/`)

Across all `3,633` clips (`46` subjects), `GenderClips/` maps `40/46` subjects (`3,127` clips): `M` = `31` subjects (`2,208` clips, `pos_rate = 0.2577`), `F` = `9` subjects (`919` clips, `pos_rate = 0.1980`); `6` subjects (`506` clips) are unmapped in `GenderClips/`. Gender is never used as a feature, weight, or threshold.

| Model | Male `R1` | Male `FPR` | Male `BAcc` | Male `mean_p1` | Male `0_pos` | Female `R1` | Female `FPR` | Female `BAcc` | Female `mean_p1` | Female `0_pos` | M/F `FPR` Gap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`G-Raw`** | `0.3884 ± 0.0137` | `0.2445 ± 0.0115` | `0.5720 ± 0.0059` | `0.2319` | `1/31` | `0.3132 ± 0.0495` | `0.0633 ± 0.0130` | `0.6249 ± 0.0213` | `0.1625` | `3/9` | `0.1812` |
| **`G-CausalL2`** | `0.3538 ± 0.0120` | `0.2345 ± 0.0153` | `0.5597 ± 0.0129` | `0.2309` | `2/31` | `0.3333 ± 0.0671` | `0.0651 ± 0.0072` | `0.6341 ± 0.0305` | `0.1639` | `3/9` | `0.1694` |
| **`H2b`** | `0.3702 ± 0.0492` | `0.2400 ± 0.0235` | `0.5651 ± 0.0137` | `0.2230` | `1/31` | **`0.4267 ± 0.0441`** | `0.1000 ± 0.0398` | **`0.6634 ± 0.0130`** | `0.1726` | `4/9` | `0.1400` |
| **`H1c`** | `0.3140 ± 0.0887` | **`0.1794 ± 0.0734`** | `0.5673 ± 0.0089` | `0.2235` | `1/31` | `0.3114 ± 0.0480` | `0.0837 ± 0.0162` | `0.6138 ± 0.0174` | **`0.1876`** | **`2/9`** | **`0.0957`** |

---

## 5. Stage-2 Decision Gate Verdict (`phase5b_controlled_experiment_plan.md` Section 6)

| Criterion | Threshold vs `G-Raw` | `H2b` (EffNet-Only) | `H1c` (Causal Delta+L2+MP) |
|---|---|---|---|
| **1a. Pooled `BAcc`** | `>= 0.620` (`+0.020`) | **FAIL** (`0.5998`) | **FAIL** (`0.5885`) |
| **1b. Pooled `PR-AUC`** | `>= 0.355` | **FAIL** (`0.3293`) | **PASS** (`0.3569`) |
| **1c. Pooled `ECE`** | `<= 0.035` | **FAIL** (`0.0372`) | **FAIL** (`0.0394`) |
| **2a. `0_pos_subjs`** | `<= 3/46` | **FAIL** (`7/46`) | **PASS** (`3/46`) |
| **2b. `between_subj_std(mean_p1)`** | `<= 0.075` | **FAIL** (`0.0955`) | **PASS** (`0.0538`) |
| **2c. Fold 4 `R1`** | `>= 0.250` | **FAIL** (`0.0893`) | **FAIL** (`0.1547`) |
| **2d. Paired `subj_BAcc` (`n=42`)** | `p < 0.05` | **FAIL** (`p=0.2552`, `-0.0121`) | **FAIL** (`p=0.1735`, `+0.0152`) |
| **3. Gender Fairness Non-Regression** | Female `0_pos` down + Female `R1` up without wider FPR gap | **FAIL** (`0_pos 4/9` worse, `R1 0.4267`) | **PARTIAL** (`0_pos 2/9` down, FPR gap `0.0957` down, `R1 0.3114` flat) |
| **Final Stage-2 Classification** | **All criteria required** | **FAIL** | **FAIL** |

---

## 6. Key Scientific Conclusions & Next-Step Guidance

1. **`H2b` (EffNet-Only) Overfit Stage-1 Fold 1:** Removing MediaPipe boosted Fold 1 `BAcc` (`0.6426`) and `R1` (`0.6345`), but regressed on Fold 0 (`BAcc 0.5774` vs `0.6365`), Fold 4 (`R1 0.0893` vs `0.1176`), `PR-AUC` (`0.3293`), `0_pos_subjs` (`7/46`), and `subj_BAcc` (`0.5413`).
2. **`H1c` (Causal Delta + Per-Frame L2 + MP) Solved Subject-Identity Dominance, Not Recall:** `H1c` achieved the strongest ranking (`PR-AUC = 0.3569`, `ROC-AUC = 0.6839`), lowest `Brier` (`0.1601`), lowest `between_subj_std(mean_p1)` (`0.0538`, `-44.6%`), fewest `0_pos_subjs` (`3/46`, `0/46` `all_pos_subjs`), and narrowed the M/F `FPR` gap (`0.1812 -> 0.0957`). However, under unweighted `CrossEntropyLoss`, its decision threshold remained conservative (`R1 = 0.3152`, Fold 4 `R1 = 0.1547`), depressing `BAcc` (`0.5885`).
3. **Recommended Next Experiment (Not Executed Here):** Screen **`H1c + H3c/H3d` (Focal Loss on Causal Delta + L2 + MP)** and **`H1c + H3b` (`CE-SqrtCap2`)** in Stage-1 to test whether pairing minority-class focusing with `H1c`'s debiased representation recovers Fold 4 `R1` without re-introducing subject-identity overfitting.
