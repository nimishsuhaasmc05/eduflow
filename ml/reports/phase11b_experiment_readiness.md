# EduFlow 2.0 — Phase 11B: Phase 12 Experiment Readiness Audit

**Date:** 2026-11-28  
**Audited Specs:** [`run_stage2_validation.py`](../../scratch/run_stage2_validation.py), [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md), [`phase11a_next_experiment_plan.md`](../../ml/reports/phase11a_next_experiment_plan.md)  
**Status:** **READY FOR PHASE 12** (No training launched in Phase 11B; all baselines & production artifacts untouched).

---

## 1. Single-Factor Isolation & Hypothesis Matrix Audit

Each Phase 12 experiment isolates **exactly one hypothesis** relative to the verified Stage-2 `H1c` baseline (`Causal Delta + Per-Frame L2 + 12-d MediaPipe`, `MultimodalPackedBiGRU`, `AdamW(lr=1e-3, weight_decay=1e-3)`, `5 Hz`, `5 × 4 × 3` nested CV):

| Experiment | Isolated Factor | Fixed Factors | Target Artifacts / Inputs |
|---|---|---|---|
| **Exp 1 (Zero-Training Diagnostic)** | Post-hoc calibration & threshold objective: (a) `BAcc`-optimal (Youden's J) vs Macro-F1 threshold; (b) temperature scaling / isotonic vs Platt (`C=1.0`) | Trained `H1c` inner-OOF & outer-test logits (`ml/experiments/stage2_full_cv/`) | Read-only from [`stage2_full_cv/inner_oof_calibrated/`](../../ml/experiments/stage2_full_cv/inner_oof_calibrated) & [`outer_predictions/`](../../ml/experiments/stage2_full_cv/outer_predictions) |
| **Exp 2 (`H1c + H3c`, `H1c + H3d`, `H1c + H3b`)** | Training loss only: Focal (`gamma=1.5, alpha_1=0.75`), Focal (`gamma=2.0, alpha_1=0.75`), or `CE-SqrtCap2` (`w_1 = min(sqrt(N_0/N_1), 2.0)`) | `H1c` representation, `MultimodalPackedBiGRU`, `AdamW`, `5 Hz` (`T <= 50`), `StratifiedGroupKFold` splits, Platt + MF1 | New isolated dir `ml/experiments/phase11_screening/` (Stage-1 `{1, 4}`, `seed=42`, `24` runs) |
| **Exp 3 (`H1c + H4b`)** | Temporal sampling rate only: deterministic uniform `2 Hz` (`T <= 20`) valid-frame subsampling before `H1c` causal delta | `H1c` causal delta + L2 + MP formula, `MultimodalPackedBiGRU`, `AdamW`, unweighted CE, Platt + MF1 | New isolated dir `ml/experiments/phase11_screening/` (Stage-1 `{1, 4}`, `seed=42`, `8` runs) |

---

## 2. Leakage, Causality & Split-Integrity Checklist

Verified against [`run_stage2_validation.py`](../../scratch/run_stage2_validation.py) and [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md#L68-L93):

- [x] **Subject-Disjoint Splits (`0` Overlap):** `outer_folds_manifest.csv` (`3,633` clips, `46` subjects) + `StratifiedGroupKFold(n_splits=4)` grouped by `subject_id` and stratified by `y_4c` inside `outer_tr_idx`. Code asserts `set(subjs[in_tr_idx]) & set(subjs[in_va_idx]) == ∅`, `set(subjs[in_tr_idx]) & outer_te_subjs == ∅`, and `set(subjs[in_va_idx]) & outer_te_subjs == ∅` for every split (`run_stage2_validation.py` L273–275, L481–495).
- [x] **Inner-Train-Only Preprocessing & Loss Weights:** `StandardScaler` (`fit_and_scale_split`) is fit strictly on `in_tr_idx` valid frames (`mask[in_tr_idx]`). For `H3b` (`CE-SqrtCap2`), `N_0 / N_1` must likewise be computed strictly on `y_bin[in_tr_idx]`.
- [x] **Zero Outer-Test Tuning:** Early-stopping (`inner_val_pr_auc`), calibration (Platt / temperature / isotonic), and threshold grid (`[0.10, 0.90]`, step `0.01`) are fit strictly on `in_va_idx` / concatenated 4-fold `inner_oof` (`100%` of `outer_tr_idx`) and applied frozen once to `outer_te_idx`.
- [x] **Strict Causality Assertion:** `H1c` (and `H1c + H4b` at `2 Hz`) must pass the zero-future-frame perturbation test (`eff[:, 15:, :] = 999.0` → `0` change in `t < 15` at `atol=1e-6`, `run_stage2_validation.py` L243–249).
- [x] **Immutable Baselines & App Isolation:** `milestone5b_full_inner_oof/`, `stage1_screening/`, `stage2_full_cv/`, `backend/`, and `frontend/` remain read-only.

---

## 3. Compute Budget, Gates & Execution Order

1. **Phase 12 Step 1 — Experiment 1 (`< 2 min` CPU, `< 500 MB` RAM):** Run zero-training calibration & threshold diagnostic on existing `H1c` Stage-2 `.npz` files.
2. **Phase 12 Step 2 — Experiments 2 & 3 Stage-1 Screen (`~32 min` CPU, `~5.3 GB` peak RSS):** Run `24` (`H1c + H3c/H3d/H3b`) + `8` (`H1c + H4b`) = `32` runs on Outer Folds `{1, 4}`, `seed = 42` in `ml/experiments/phase11_screening/` with checkpoint resume.
   - **Stage-1 Gate:** Mean Fold `{1, 4}` `BAcc >= H1c_S1 + 0.015` OR Fold 4 `R1 >= 0.25` (Fold 1 `FPR` delta `<= +0.03`), plus Inner `ECE <= 0.05` and `PR-AUC >= G-Raw`.
3. **Phase 12 Step 3 — Stage-2 Full `5 × 4 × 3` CV (Conditional):** Advance at most `1–2` Stage-1 winners (`60` runs/winner ≈ `70 min` each) against the strict all-criteria Stage-2 promotion bar (`BAcc >= 0.620`, `PR-AUC >= 0.355`, `ECE <= 0.035`, `0_pos <= 3/46`, `between_subj_std <= 0.075`, Fold 4 `R1 >= 0.250`, paired `subj_BAcc p < 0.05`, Gender non-regression).
