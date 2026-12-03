# EduFlow 2.0 — Phase 11A: Next Controlled ML Experiment Plan

**Date:** 2026-11-28  
**Scope:** Prioritized, compute-budgeted experiment plan following `H2b` and `H1c` Stage-2 results.  
**Status:** Design-only (no training launched in Phase 11A; immutable baselines `G-Raw`, `G-CausalL2`, `stage1_screening/`, `stage2_full_cv/`, and `frontend/public/models/` preserved).

---

## 1. Guiding Principle

Stage-2 proved that **`H1c` (Causal Delta + Per-Frame L2 + MediaPipe)** solves subject-identity dominance (`between_subj_std = 0.0538`, `PR-AUC = 0.3569`) while **`H3*` (imbalance losses)** failed previously *only* because they were tested on raw subject-confounded `G-Raw` embeddings. Therefore, the next cycle must **keep the `H1c` representation fixed** and test targeted recall/calibration/temporal hypotheses one factor at a time—starting with a zero-training diagnostic on existing Stage-2 inner-OOF logits.

---

## 2. Prioritized Experiment Matrix

### Experiment 1 (Zero-Retraining Diagnostic): Calibration & Threshold Objective on Existing `H1c` Stage-2 Logits
- **Hypothesis:** Part of `H1c`'s `BAcc` (`0.5885`) and `ECE` (`0.0394`) deficit stems from Macro-F1 thresholding (which favors precision over recall under `3.66:1` imbalance) and unregularized Platt slope variance across seeds.
- **Justification:** `H1c` already achieves `PR-AUC = 0.3569` and `ROC-AUC = 0.6839`—higher than `G-Raw` (`0.3380` / `0.6767`)—yet predicts only `7.88%` positives in Fold 4.
- **Exact Change:** Evaluate strictly on existing `ml/experiments/stage2_full_cv/inner_oof_calibrated/` & `outer_predictions/` (`H1c`): compare (a) inner-OOF `BAcc`-optimal threshold (Youden's J) vs Macro-F1 threshold, and (b) temperature scaling / isotonic calibration vs Platt (`C=1.0`), fit **strictly on inner-OOF** and applied frozen to `outer_test`.
- **Split & Baseline:** Exact `5 × 4 × 3` Stage-2 splits (`3,633` clips, `46` subjects); compared against `G-Raw` and `H1c` (Platt + MF1).
- **Metrics & Gate:** Exact Phase 5B metrics + Stage-2 promotion criteria (`BAcc >= 0.620`, `PR-AUC >= 0.355`, `ECE <= 0.035`, Fold 4 `R1 >= 0.250`, `0_pos <= 3/46`, `subj_BAcc p < 0.05`, Gender non-regression).
- **Compute & Time:** **< 2 minutes** CPU, `< 500 MB` RAM (no model training).
- **Risks & Rollback:** Purely read-only evaluation on existing `.npz` files; zero risk to artifacts.

### Experiment 2 (Primary Training Screen): Imbalance-Aware Losses on Debiased `H1c` (`H1c + H3c`, `H1c + H3d`, `H1c + H3b`)
- **Hypothesis:** Combining `H1c` (Causal Delta + Per-Frame L2 + MP) with Focal Loss (`H3c`: `gamma=1.5, alpha_1=0.75`; `H3d`: `gamma=2.0, alpha_1=0.75`) or capped class weighting (`H3b`: `w_1 = min(sqrt(N_0/N_1), 2.0)`) will lift minority recall (`R1`, Fold 4 `R1`) without re-introducing subject-identity overfitting.
- **Justification:** In Stage-1, `H3d` on `G-Raw` achieved the highest Fold 4 `R1` (`0.1634`) and Fold 4 `PR-AUC` (`0.3603`), but failed because `G-Raw` amplified subject bias. `H1c` removes `44.6%` of that subject spread.
- **Exact Change:** Hold `H1c` representation, `MultimodalPackedBiGRU`, `AdamW`, and `5 Hz` sampling fixed; vary only the loss function (`H3c`, `H3d`, `H3b` computed strictly on `in_tr_idx`).
- **Split & Baseline:**
  - **Stage 1 Screen:** Outer folds `{1, 4}`, `seed = 42` (`3 × 8 = 24` runs). Gate: Mean F{1,4} `BAcc >= H1c_S1 + 0.015` OR Fold 4 `R1 >= 0.25` (F1 `FPR` delta `<= +0.03`), plus Inner ECE `<= 0.05` and `PR-AUC >= G-Raw`.
  - **Stage 2 Full CV (only for Stage-1 winners):** Full `5 × 4 × 3` (`60` runs/winner) vs `G-Raw` & `H1c`.
- **Compute & Time (`torch.set_num_threads(4)`):** Stage-1 = `24 × ~70 s ≈ 28 min` (`~5.3 GB` peak RSS). Stage-2 (if 1 winner promoted) = `60 × ~70 s ≈ 70 min`.
- **Risks & Rollback:** Isolated in `ml/experiments/phase11_screening/` with checkpoint resume; if Stage-1 fails gate, stop without launching Stage-2.

### Experiment 3 (Secondary Training Screen): `2 Hz` Temporal Sampling on `H1c` (`H1c + H4b`)
- **Hypothesis:** At `5 Hz` (`0.2 s`/frame), frame-to-frame EfficientNet deltas (`e_t - e_{t-1}`) are dominated by high-frequency jitter; deterministic `2 Hz` subsampling (`T <= 20`, `0.5 s` stride) will capture clearer facial/postural boredom transitions and cut training time by `~2.5×`.
- **Justification:** Stage-1 `H1c` (`0.2 s` delta) improved ranking but still had high seed variance (`R1` std `0.0803`).
- **Exact Change:** Deterministic uniform valid-frame subsampling `T <= 20` before computing `H1c` causal deltas (`d_0 = 0`, `d_t = e_t - e_{t-1}`), verified strictly causal (`atol=1e-6`).
- **Split & Baseline:** Stage-1 `{1, 4}` `seed = 42` (`8` runs) vs `G-Raw` and `H1c`.
- **Compute & Time:** `8 × ~30 s ≈ 4 min` CPU, `~4.5 GB` peak RSS.
- **Risks & Rollback:** Isolated in `ml/experiments/phase11_screening/`; if `PR-AUC` drops below `H1c`, discard immediately.

---

## 3. Execution Order & Decision Rules

1. Run **Experiment 1** (`< 2 min`, zero training) first to quantify how much `BAcc`/`ECE` gain is achievable purely via calibration/thresholding on `H1c`.
2. Run **Experiment 2** (`24` runs, `~28 min`) and **Experiment 3** (`8` runs, `~4 min`) Stage-1 screening (`32` runs total ≈ `~32 min`).
3. Advance **at most 1–2 winners** to Stage-2 `5 × 4 × 3` CV only if they pass the strict Stage-1 gate. If none pass, retain `G-Raw` in shadow mode and prioritize dataset/label-quality or `12`-d kinematic + AffectNet-emotion feature fusion instead of further `1280`-d EffNet tuning.
