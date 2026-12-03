# EduFlow 2.0 — Workstream B, Phase 5B: Controlled ML Experiment Plan

**Date:** 2026-11-28  
**Scope:** Controlled experiment design for `binary_boredom` on DAiSEE (`3,633` clips, `46` subjects)  
**Status:** Design-only plan (100% read-only on all existing code, checkpoints, scalers, datasets, manifests, ONNX files, and evaluation scripts)  
**Immutable Comparison Baselines:** Milestone 5B [`G-Raw`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_final_evaluation_and_export_report.md#L42-L63) and [`G-CausalL2`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_final_evaluation_and_export_report.md#L66-L87)

---

## 1. Motivation & Baseline Anchors

From [`phase3_subject_error_analysis.md`](../../ml/reports/phase3_subject_error_analysis.md) and [`milestone5b_final_evaluation_and_export_report.md`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/milestone5b_final_evaluation_and_export_report.md), the immutable Milestone 5B baselines exhibit three structural bottlenecks:

1. **Subject-Identity Dominance:** `75.13%` of clip-mean 1280-D EfficientNet-B0 variance is explained by `subject_id` vs. `0.71%` by `boredom_bin`. Causal per-frame L2 normalization (`G-CausalL2`) did not reduce between-subject probability spread (`between_subj_std(mean_p1) = 0.0978` vs. `0.0971` for `G-Raw`).
2. **Fold 4 Recall Collapse & Extreme Subject Miscalibration:** Fold 4 `R1` collapses to `0.1176` (`G-Raw`) / `0.1198` (`G-CausalL2`) with `ROC-AUC = 0.6140` / `0.6187` and severe downward score shift (`mean_p1 = 0.1428` / `0.1389` vs. `0.2225` inner-OOF). Across `46` subjects, `6/46` (`G-Raw`) and `7/46` (`G-CausalL2`) receive `0` positive predictions across all 3 seeds (`subj_FPR_std ≈ 0.33`).
3. **Gender-Stratified Disparity (Evaluation Diagnostic):** Female subjects (`15/46`, `1,425` clips) have lower boredom prevalence (`0.1459` vs. `0.2824` for `31` Male subjects) and account for `5/6` (`G-Raw`) and `5/7` (`G-CausalL2`) zero-positive subjects.

| Immutable Baseline | Pooled BAcc | Pooled MF1 | P1 / R1 / F1_1 | PR-AUC | ROC-AUC | ECE | Fold 4 R1 | `0_pos_subjs` | `subj_BAcc` (`n=42`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`G-Raw`** | `0.5995 ± 0.0020` | `0.5990 ± 0.0026` | `0.3709 / 0.3760 / 0.3734` | `0.3380` | `0.6767` | `0.0248` | `0.1176` | `6/46` | `0.5534 ± 0.0738` |
| **`G-CausalL2`** | `0.5924 ± 0.0092` | `0.5934 ± 0.0101` | `0.3665 / 0.3557 / 0.3609` | `0.3407` | `0.6758` | `0.0231` | `0.1198` | `7/46` | `0.5484 ± 0.0742` |

---

## 2. Hypotheses & Controlled Experimental Matrix

Each hypothesis varies **one factor at a time** against `G-Raw` (or the promoted H1 winner where explicitly noted) while holding all other pipeline components fixed.

### H1 — Reduce Subject-Identity Dependence (Causal Visual Representations)
*Hypothesis:* Removing static per-subject appearance/background offsets from frozen EfficientNet-B0 embeddings (`e_t`) before `StandardScaler` will reduce `between_subj_std(mean_p1)`, reduce `0_pos_subjs`, and improve Fold 4 `ROC-AUC` / `R1`.

- **`H1a — Causal Temporal-Delta (`Delta-EffNet`):**
  - For valid frames `0, ..., L-1` of a clip: `d_0 = 0`, `d_t = e_t - e_{t-1}` for `t >= 1`.
  - Cancels time-invariant subject appearance and background bias while remaining strictly causal (`0` future frames).
- **`H1b — Causal Running-Mean Centering (`CausalMean-EffNet`):**
  - Strictly causal prefix mean over valid frames: `\mu_t = \frac{1}{t+1} \sum_{\tau=0}^{t} e_\tau`, with damped centering `c_0 = 0`, `c_t = e_t - \mu_{t-1}` for `t >= 1` (subtracting the causal history `\mu_{t-1}` avoids zeroing `e_t` at `t=0` while keeping `c_0 = 0`).
  - *Note:* Non-causal full-clip centering (`e_t - mean(e_{0..L-1})`) is **excluded** from deployable candidates because it leaks future frames.
- **`H1c — Causal Delta + Per-Frame L2 (`DeltaL2-EffNet`):**
  - `d_t / (||d_t||_2 + 1e-8)` for `t >= 1` (`0` at `t=0`), testing whether normalizing motion magnitude in delta space further stabilizes cross-subject scale.

### H2 — Feature Ablation (Modality Contribution)
*Hypothesis:* Appearance-free MediaPipe kinematics (`12`-d, which correlate with subject prevalence via `delta_ear`, `delta_gaze`, `ear`) provide complementary signal, whereas raw EfficientNet-B0 (`1280`-d) drives subject-identity overfitting.

- **`H2a — MediaPipe-Only (`12`-d):** `mp_proj(xb)` (`12 -> 32`) feeding `GRU(32, 32, bidirectional=True)`. `eff_proj` ablated.
- **`H2b — EfficientNet-Only (`1280`-d):** `eff_proj(xa)` (`1280 -> 64`) feeding `GRU(64, 32, bidirectional=True)`. `mp_proj` ablated.
- **`H2c — Best H1 Visual + MediaPipe (`Delta/CausalMean-EffNet + MP`):** Combines the winning causal H1 visual representation (`1280`-d) with `12`-d MediaPipe using the exact `MultimodalPackedBiGRU` architecture.
- **Baseline Comparator:** Immutable `G-Raw` (`Raw EffNet + MP`).

### H3 — Class Imbalance Handling
*Hypothesis:* On `binary_boredom` (`prev = 0.2147`, `N_0 / N_1 ≈ 3.66`), mild minority-class upweighting or focal loss will increase minority recall (`R1`) and stabilize Fold 4 predictions without collapsing calibration (`ECE`).

- **`H3a — Unweighted CrossEntropyLoss`:** Fixed M5B baseline (`weight=None`).
- **`H3b — Mild Capped Class Weighting (`CE-SqrtCap2`):** `w_0 = 1.0`, `w_1 = min(sqrt(N_0 / N_1), 2.0)` computed **strictly on `in_tr_idx`** (`~1.91` on full dataset).
- **`H3c — Focal Loss (`gamma=1.5`, `alpha_1=0.75`):** `FL(p_t) = -alpha_t (1 - p_t)^gamma log(p_t)` with `alpha_1 = 0.75, alpha_0 = 0.25`.
- **`H3d — Focal Loss (`gamma=2.0`, `alpha_1=0.75`):** Stronger hard-example focusing; compared directly against `H3c` and `H3a`.

### H4 — Temporal Sampling Rate
*Hypothesis:* Subsampling redundant frames from `5 Hz` (`T=50`) to `2 Hz` (`T=20`) or `1 Hz` (`T=10`) reduces static-appearance memorization and cuts GRU training time by `2.5x–5x`.

- **`H4a — 5 Hz (`T <= 50`):** Fixed M5B baseline (all valid frames).
- **`H4b — 2 Hz (`T <= 20`):** Deterministic uniform subsampling of valid frames (`np.linspace(0, L-1, min(L, 20), dtype=int)` or stride-based `2.5x` reduction; exact index rule fixed across all splits).
- **`H4c — 1 Hz (`T <= 10`):** Deterministic uniform subsampling (`10` frames per `10 s` clip, stride `5` on `L=50`).

---

## 3. Experimental vs. Fixed Variables

| Category | Variable | Specification |
|---|---|---|
| **Fixed (Immutable)** | Dataset & Target | `daisee_effnet_b0_50x1280_fp16.npz` + `daisee_sequences_50x12.npz`, `joint_mask = b_mask & c_mask`, `binary_boredom` (`3,633` clips, `46` subjects) |
| **Fixed (Immutable)** | Outer/Inner CV Splits | Exact [`outer_folds_manifest.csv`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_folds_manifest.csv) (`5` outer × `4` inner `StratifiedGroupKFold` grouped by `subject_id`, stratified by `y_4c`) |
| **Fixed (Immutable)** | Architecture | [`MultimodalPackedBiGRU`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/run_milestone5b.py#L114-L132) (except `H2a`/`H2b` single-branch ablations where the unused projection is removed) |
| **Fixed (Immutable)** | Optimization & Seeds | `15` epochs, `batch_size=32`, `AdamW(lr=1e-3, weight_decay=1e-3)`, `clip_grad_norm_(2.0)`, `inner_val_pr_auc` checkpointing, seeds `[42, 100, 2024]` (Stage 2) |
| **Fixed (Immutable)** | Calibration & Thresholding | Platt scaling (`LogisticRegression(C=1.0)` on `logit_1 - logit_0` over full 4-fold inner-OOF); threshold grid `[0.10, 0.90]` step `0.01` (`81` points) maximizing inner-OOF Macro F1 (ties: closest to `0.50`, then lowest) |
| **Experimental** | H1 / H2 / H3 / H4 | Visual representation (`Raw`, `Delta`, `CausalMean`, `DeltaL2`), modality (`MP-only`, `Eff-only`, `Multimodal`), loss (`CE`, `SqrtCap2`, `Focal 1.5/2.0`), sampling (`5 Hz`, `2 Hz`, `1 Hz`) |

---

## 4. Strict Evaluation Protocol & Leakage Protections

### 4.1 Evaluation Requirements
Every Stage 2 candidate must be evaluated with the exact logic of [`evaluate_milestone5b.py`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/evaluate_milestone5b.py):
- **Pooled & Per-Fold Metrics (3-seed mean ± std):** `Acc`, `BAcc`, `MF1`, `P1`, `R1`, `F1_1`, `FPR`, `FNR`, `PR-AUC`, `ROC-AUC`, `Brier`, `ECE (10 bins)`, and summed `2x2` confusion matrix.
- **46-Subject Diagnostics:** `0_pos_subjs`, `all_pos_subjs`, `between_subj_std(mean_p1)`, `subj_BAcc` (`n=42` subjects with both classes), `subj_FPR_std`, `subj_FNR_std`, plus paired `t`-test and Wilcoxon signed-rank test on `subj_BAcc` vs. `G-Raw`.
- **Gender-Stratified Fairness Check (Evaluation-Only):** Using `ml/data/raw/daisee/DAiSEE/GenderClips/` (`31 M / 15 F`), report `R1`, `FPR`, `BAcc`, `mean_p1`, and `0_pos_subjs` separately for `M` and `F`.
  - **Hard Fairness Guardrail:** Gender is **never** used as an input feature, sample weight, or group-specific threshold, and no missing metadata (age, ethnicity/skin tone, lighting, camera) may be inferred or fabricated.

### 4.2 Leakage Protections
1. **Zero Subject/Clip Overlap:** Assert `set(subjs[in_tr_idx]) & set(subjs[in_va_idx]) == ∅`, `set(subjs[in_tr_idx]) & outer_te_subjs == ∅`, and `set(subjs[in_va_idx]) & outer_te_subjs == ∅` for all `40` scalers and `60` inner runs.
2. **Inner-Train-Only Fitting:** `StandardScaler` and `H3b` class weights are fit **only** on `in_tr_idx` (valid frames `mask[in_tr_idx]`).
3. **Inner-OOF-Only Calibration & Thresholding:** Platt scaling and threshold selection see **only** concatenated 4-fold inner-validation logits (`100%` of `outer_tr_idx`). `outer_te_idx` is scored once with frozen parameters.
4. **Strict Causality Assertion (H1):** Perturbing frames `t >= 15` (`eff[:, 15:, :] = 999.0`) must produce `0` change in `t < 15` (`atol=1e-6`).

---

## 5. Hardware Profile, Compute Estimates & Two-Stage Protocol

### 5.1 Actual Runtime Baseline (`m5b_inner_training_log.jsonl`)
Measured directly on this machine (`torch 2.14.1+cpu`, `cuda: False`, `cpu_count: 12`, `torch.get_num_threads() = 6`) across `120` Milestone 5B runs:
- **Median:** `55.91 s/run` | **P90:** `71.39 s/run` | **Min:** `45.11 s/run`
- **Mean (excluding 2 system-sleep outliers of `1277.28 s` and `5643.95 s`, `n=118`):** `58.08 s/run` (`~0.97 min/run`).
- **Full 5×4×3 Validation Cost per Model (`60` inner runs at `5 Hz`):** `~58.1 min` (`~1.0 hr`). Running `10` variants blindly at full scale would cost `600` runs (`~9.7 hours` CPU).

### 5.2 Two-Stage Screening → Full 5×4 Validation Protocol
To avoid wasting compute on weak candidates while preserving valid inner-OOF calibration:

- **Stage 1 — Fast Screening (`2` Outer Folds × `4` Inner Folds × `1` Seed = `8` runs/variant):**
  - **Folds:** Outer Fold `1` (high-FPR regime: `FPR = 0.3180` in `G-Raw`) and Outer Fold `4` (recall-collapse regime: `R1 = 0.1176` in `G-Raw`), using all `4` inner folds (preserving full inner-OOF Platt calibration) and `seed = 42`.
  - **Runtime per Variant:** `8 × 58.1 s ≈ 7.7 min` at `5 Hz` (`~3–4 min` for `2 Hz`/`1 Hz` or `MP-only`).
  - **Total Stage 1 Budget (10 variants across H1–H4):** `80` runs ≈ **`~65–75 min`**.
  - **Critical Rule:** **Stage 1 screening results are NEVER final validation** and must never be reported as benchmark performance or used for model export.

- **Stage 2 — Full 5×4×3 Validation (`5` Outer × `4` Inner × `3` Seeds = `60` runs/variant):**
  - Only the **top 2–3 promoted Stage 1 candidates** (plus at most `1` combined H1+H3/H4 winner if complementary) advance to Stage 2.
  - **Total Stage 2 Budget (3–4 promoted variants):** `180–240` runs ≈ **`~2.9–3.9 hours`**.
  - **Combined End-to-End Budget:** **`~4.0–5.0 hours`** (saving `~50–60%` compute vs. brute-force `600`-run sweeps).

---

## 6. Candidate Selection & Promotion Rules

### Stage 1 → Stage 2 Gate (Must Pass vs. `G-Raw` Fold `1` & `4`, `seed=42`)
A variant advances to Stage 2 only if it satisfies **both**:
1. **No Collapse / Improvement on Hard Folds:** Mean Fold `{1, 4}` `BAcc` ≥ `G-Raw` Fold `{1, 4}` `BAcc` `+ 0.015`, **or** Fold 4 `R1 >= 0.25` without degrading Fold 1 `FPR` by more than `+0.03`.
2. **Calibration Integrity:** Inner-OOF `ECE <= 0.05` and outer Fold `{1, 4}` `PR-AUC >= G-Raw` baseline.

### Stage 2 → Production / Export Candidate Promotion (vs. Immutable `G-Raw` & `G-CausalL2`)
A Stage 2 candidate is promoted over `G-Raw` (`BAcc = 0.5995`, `MF1 = 0.5990`, `PR-AUC = 0.3380`, `ECE = 0.0248`, `0_pos_subjs = 6/46`, Fold 4 `R1 = 0.1176`) only if it meets **all** criteria:
1. **Aggregate Performance:** Pooled 3-seed `BAcc >= 0.620` (`+0.020` over `G-Raw`) and `PR-AUC >= 0.355` with `ECE <= 0.035`.
2. **Subject-Bias & Fold 4 Recovery:** `0_pos_subjs <= 3/46`, `between_subj_std(mean_p1) <= 0.075` (down from `0.0971`), Fold 4 `R1 >= 0.250`, and statistically significant improvement (`p < 0.05`) on paired `subj_BAcc` (`n=42`).
3. **Gender Fairness Non-Regression:** Female `0_pos_subjs <= 2/15` (down from `5/15`) and Female `R1` improves without increasing Male/Female `FPR` gap.

---

## 7. Expected Outputs & Artifact Layout

All new experiment runs must write strictly to a **new isolated directory** (e.g., `ml/experiments/candidate_b_frozen_effnet/phase5b_controlled/`) and **never** overwrite `milestone5b_full_inner_oof/`:
- `stage1_screening/` (logs, configs, Fold 1 & 4 inner-OOF & outer-test summaries)
- `stage2_full_cv/` (`checkpoints/`, `scalers/`, `inner_predictions/`, `inner_oof_calibrated/`, `outer_predictions/`, `logs/`, `sha256_manifest.json`)
- `ml/reports/phase5b_experiment_results.md` (final comparison table against immutable `G-Raw` and `G-CausalL2`, paired subject tests, and gender-stratified fairness audit)

---

## 8. Risks & Limitations

1. **Small Subject Sample (`46` subjects, `15` Female):** High subject-level variance (`110010` has `1` clip, `310080` has `3` clips) limits statistical power; Stage 1 on 2 folds can miss regressions on Folds 0/2/3, which is why Stage 2 full 5×4×3 is mandatory.
2. **Clip-Level Causality Horizon (`T <= 50`, `10 s`):** `H1b` causal running mean starts with high variance at `t=1..5` because DAiSEE clips are independent 10-second segments without cross-clip session continuity.
3. **CPU-Only Training Bottleneck:** With `cuda: False`, runs average `~58 s`; background OS sleep/throttling can cause outliers (`1277 s`–`5644 s` seen in M5B), so scripts must support checkpoint resume and per-run logging.
4. **Missing Confounder Metadata:** Without lighting, camera, or annotator IDs, improvements cannot be attributed to specific environmental confounders.
5. **ONNX Export Blockers Remain Separate:** Any promoted model must still resolve the M5B ONNX export gaps (`onnxruntime` installation and `pack_padded_sequence` variable-length masking parity) before production deployment.

---

## 9. Recommended Execution Order

1. **Step 1 — Stage 1 H1 Screening (`3` variants: `H1a`, `H1b`, `H1c`; `24` runs, `~23 min`):** Test causal subject-debiasing representations first, since `75.13%` subject-identity variance is the primary root cause.
2. **Step 2 — Stage 1 H2 Feature Ablation (`3` variants: `H2a` MP-only, `H2b` Eff-only, `H2c` H1-winner + MP; `24` runs, `~18 min`):** Quantify whether MediaPipe helps or frozen EffNet-only suffices.
3. **Step 3 — Stage 1 H3 Imbalance & H4 Sampling (`5` variants: `H3b`, `H3c`, `H3d`, `H4b`, `H4c`; `40` runs, `~25–30 min`):** Run on the best representation from Steps 1–2.
4. **Step 4 — Stage 2 Full 5×4×3 Validation (`2–4` promoted candidates; `120–240` runs, `~2–4 hours`):** Execute full nested CV, Platt calibration, paired subject tests, gender fairness checks, and SHA256 manifest generation.
