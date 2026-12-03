# EduFlow 2.0 — Phase 11A: Stage-2 ML Failure Analysis (`H2b` & `H1c`)

**Date:** 2026-11-28  
**Scope:** Evidence-based failure analysis of Stage-2 `5 × 4 × 3` nested CV validation (`120` runs, `n = 3,633` clips, `46` subjects) for **`H2b`** (`EffNet-Only`) and **`H1c`** (`Causal Delta + Per-Frame L2 + MP`) against immutable baselines **`G-Raw`** and **`G-CausalL2`**.  
**Evidence Integrity:** Verified `374/374` artifact hashes in [`sha256_manifest.json`](../../ml/experiments/stage2_full_cv/sha256_manifest.json) (`0` mismatches). No model is promoted; `G-Raw` remains the reference baseline and Candidate B remains in `RESEARCH_CANDIDATE` shadow mode.

---

## 1. Summary of Stage-2 Gate Failures

From [`phase7_stage2_validation.md`](../../ml/reports/phase7_stage2_validation.md):

| Criterion | Gate | `G-Raw` | `H2b` (`EffNet-Only`) | `H1c` (`Causal Delta+L2+MP`) |
|---|---|---|---|---|
| **Pooled `BAcc`** | `>= 0.620` | `0.5995 ± 0.0020` | `0.5998 ± 0.0094` (**FAIL**) | `0.5885 ± 0.0152` (**FAIL**) |
| **Pooled `PR-AUC`** | `>= 0.355` | `0.3380 ± 0.0112` | `0.3293 ± 0.0076` (**FAIL**) | **`0.3569 ± 0.0133`** (**PASS**) |
| **Pooled `ECE`** | `<= 0.035` | `0.0248 ± 0.0015` | `0.0372 ± 0.0109` (**FAIL**) | `0.0394 ± 0.0138` (**FAIL**) |
| **Fold 4 `R1`** | `>= 0.250` | `0.1176` | `0.0893` (**FAIL**) | `0.1547` (**FAIL**) |
| **`0_pos_subjs`** | `<= 3/46` | `6/46` | `7/46` (**FAIL**) | **`3/46`** (**PASS**) |
| **`between_subj_std`** | `<= 0.075` | `0.0971` | `0.0955` (**FAIL**) | **`0.0538`** (**PASS**) |
| **Paired `subj_BAcc`** | `p < 0.05` | — | `p = 0.2552` (`-0.0121`) (**FAIL**) | `p = 0.1735` (`+0.0152`) (**FAIL**) |
| **Overall Verdict** | All required | Baseline | **FAIL** | **FAIL** |

---

## 2. Detailed Root-Cause Analysis

### 2.1 Why `H2b` Failed to Generalize Across Outer Folds
- **Stage-1 Screening Selection Bias (`{1, 4}`):** In Stage-1, `H2b` passed strictly because it boosted Fold 1 `BAcc` (`0.6190` at seed 42; `0.6426` 3-seed mean in Stage-2, `R1 = 0.6345`).
- **Outer-Fold Regression:** Across all 5 folds in Stage-2, removing `12`-d MediaPipe kinematics caused Fold 0 `BAcc` to drop by `-0.0591` (`0.6365 → 0.5774`, `R1` `0.4177 → 0.2449`) and Fold 4 `R1` to worsen (`0.1176 → 0.0893`, `pred_pos = 4.05%`).
- **Subject Confounding Unchanged:** Without MediaPipe kinematics, `H2b` relies solely on raw static EfficientNet-B0 embeddings (`between_subj_std(mean_p1) = 0.0955`, `0_pos_subjs = 7/46`, `all_pos_subjs = 2/46`, `subj_BAcc = 0.5413 ± 0.0950`), confirming Phase 3's finding that raw EffNet embeddings encode subject identity (`75.13%` clip-mean variance).

### 2.2 Why `H1c` Achieved Stronger `PR-AUC` (`0.3569`) but Failed `BAcc` (`0.5885`)
- **Improved Ranking Without Threshold Alignment:** `H1c` achieved the highest `PR-AUC` (`0.3569`, `+0.0189` over `G-Raw`), highest `ROC-AUC` (`0.6839`), lowest `Brier` (`0.1601`), and lowest `FPR` (`0.1381` vs `0.1770`).
- **Conservative Decision Boundary Under Unweighted `CrossEntropyLoss`:** On `binary_boredom` (`prev = 0.2147`, `N_0 / N_1 ≈ 3.66`), unweighted `CrossEntropyLoss` + inner-OOF Macro-F1 thresholding produced conservative positive rates (`R1 = 0.3152 ± 0.0803` vs `0.3760` in `G-Raw`), depressing `BAcc = (R0 + R1)/2` despite superior ranking.

### 2.3 Why Both Models Failed Calibration Requirements (`ECE <= 0.035`)
- **Fold-Level Distribution Shift:** Although 4-fold inner-OOF Platt calibration achieved low inner ECE (`0.0210–0.0464`), outer-test folds exhibited substantial calibration drift—most sharply in Fold 0 (`H2b` ECE `0.0931`, `H1c` ECE `0.0896`) and Fold 1 (`H2b` ECE `0.0906`).
- **3-Seed Ensemble Calibration:** `H1c`'s 3-seed ensemble ECE (`0.0527`) was higher than its single-seed mean ECE (`0.0394`), indicating seed-to-seed probability scale variance across outer folds (`R1` std `0.0803`, `FPR` std `0.0506`).

### 2.4 Why Fold 4 Recall Failed (`R1 >= 0.250`)
- **Persistent Downward Probability Shift:** In Phase 3, `G-Raw` Fold 4 collapsed to `mean_p1 = 0.1428` (`pred_pos = 5.21%`, `R1 = 0.1176`).
- **Partial Recovery in `H1c`:** `H1c` lifted Fold 4 `mean_p1` from `0.1428 → 0.1813` (`+27%` relative), `q90` to `0.2550`, `ROC-AUC` from `0.6140 → 0.6538`, and `ECE` from `0.0549 → 0.0298`. However, because `H1c`'s frozen Fold 4 threshold was `0.273`, >92% of Fold 4 clips still fell below threshold (`pred_pos = 7.88%`, `R1 = 0.1547`).
- **`H2b` Regression:** `H2b` remained collapsed on Fold 4 (`mean_p1 = 0.1480`, `q90 = 0.2234`, `pred_pos = 4.05%`, `R1 = 0.0893`).

### 2.5 Subject-Level Variability, Zero-Positive Cases & Statistical Power
- **Subject Spread & Zero-Positives:** `H1c` cut `between_subj_std(mean_p1)` by **`44.6%`** (`0.0971 → 0.0538`), eliminated `all_pos_subjs` (`1/46 → 0/46`), and halved `0_pos_subjs` (`6/46 → 3/46`). `H2b` worsened both (`7/46` zero-pos, `2/46` all-pos).
- **Non-Significant Paired Test (`p = 0.1735`):** `H1c` improved mean `subj_BAcc` (`0.5686 ± 0.0824` vs `0.5534 ± 0.0738`, `23/42` subject wins, `+0.0152 ± 0.0710`), and vs `G-CausalL2` achieved `p = 0.0664` (`24/42` wins). With only `n = 42` dual-class subjects and `sd ≈ 0.071`, a `+0.015` mean gain is underpowered (`~28%` power) to clear `p < 0.05`.

### 2.6 Feature/Preprocessing Consistency & Gender-Stratified Diagnostics
- **Browser Parity Scope:** Phase 5A fixed `F-01`–`F-05` for `G-Raw` in `visionEngine.ts`/`candidateBService.ts`, whereas `H1c` (`e_t - e_{t-1}` + L2) exists only in Python CV and has no ONNX export.
- **Gender-Stratified Observations (`GenderClips/`, evaluation-only):** Across `40/46` mapped subjects (`31 M` `prev = 0.2577`, `9 F` `prev = 0.1980`), `H1c` narrowed the Male/Female `FPR` gap by **`47.2%`** (`0.1812 → 0.0957`), reduced Female `0_pos_subjs` (`3/9 → 2/9`), and raised Female `mean_p1` (`0.1625 → 0.1876`), though Female `R1` remained flat (`0.3114` vs `0.3132`) due to the high `0.273` threshold.

---

## 3. Evidence Classification

| Category | Findings |
|---|---|
| **Demonstrated by Existing Evidence** | (1) `H2b` overfits Fold 1 and does not solve subject-identity confounding (`between_subj_std = 0.0955`, `7/46` zero-pos). (2) `H1c` substantially reduces subject confounding (`0.0538`, `-44.6%`) and improves ranking (`PR-AUC = 0.3569`, `ROC-AUC = 0.6839`). (3) Unweighted CE + Macro-F1 thresholding leaves `H1c` under-predicting positives (`R1 = 0.3152`, Fold 4 `pred_pos = 7.88%`). |
| **Plausible Hypotheses Requiring Experiment** | (1) Applying mild minority-class focus (`H3c`/`H3d`/`H3b`) on top of `H1c`'s debiased representation will recover Fold 4 `R1` and `BAcc` without triggering the `0_pos` collapse seen when `H3*` was tested on `G-Raw`. (2) Selecting thresholds on inner-OOF `BAcc` (Youden's J) instead of Macro-F1, or using `2 Hz` temporal deltas (`H4b`), may improve `BAcc` and reduce `0.2s` frame-to-frame delta noise. |
| **Changes NOT Justified** | (1) Promoting `H2b` or `H1c` to production/ONNX. (2) Relaxing `BAcc >= 0.620`, `ECE <= 0.035`, or Fold 4 `R1 >= 0.250` gates. (3) Removing MediaPipe kinematics (`H2b` proved MP helps cross-fold stability). (4) Using gender or subject IDs as features, weights, or group-specific thresholds. |
