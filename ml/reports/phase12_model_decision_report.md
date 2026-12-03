# EduFlow 2.0 — Phase 12: ML Model Decision Gate Report

**Date:** 2026-11-28  
**Evidence:** [`phase12_controlled_experiments.md`](../../ml/reports/phase12_controlled_experiments.md), [`exp1_calibration_diagnostic.json`](../../ml/experiments/phase12_screening/exp1_calibration_diagnostic.json), [`stage1_summary.json`](../../ml/experiments/phase12_screening/stage1_summary.json), [`stage2_summary.json`](../../ml/experiments/phase12_stage2/stage2_summary.json)  
**Decision:** **Outcome B — No candidate passes the unchanged Stage-2 promotion bar. Keep `G-Raw` & shadow mode; do NOT promote any model.**

---

## 1. Stage-2 Promotion Gate Evaluation

All candidates from Phase 12 (Exp 1 post-hoc calibration/thresholding on `H1c`, Exp 2/3 Stage-1 variants, and Stage-2 `H1c_H3b`) were evaluated against the unchanged Stage-2 promotion criteria in [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md#L127-L132):

| Stage-2 Criterion | Required Threshold | `G-Raw` (Current) | `H1c_Platt_Youden` (Best Exp 1) | `H1c_H3b` (Stage-2 `5×4×3`) | `H1c_H3b` Gate Status |
|---|---|---|---|---|---|
| **Pooled `BAcc`** | `>= 0.620` | `0.5995 ± 0.0020` | `0.6097 ± 0.0229` | `0.5712 ± 0.0144` | **FAIL** (`-0.0488`) |
| **Pooled `PR-AUC`** | `>= 0.355` | `0.3380 ± 0.0112` | `0.3569 ± 0.0133` | `0.3329 ± 0.0044` | **FAIL** (`-0.0221`) |
| **Pooled `ECE`** | `<= 0.035` | `0.0248 ± 0.0015` | `0.0394 ± 0.0138` | `0.0431 ± 0.0097` | **FAIL** (`+0.0081`) |
| **`0_pos_subjs`** | `<= 3/46` | `6/46` | `2/46` | `5/46` | **FAIL** (`5/46`) |
| **`between_subj_std`** | `<= 0.075` | `0.0971` | `0.0538` | **`0.0435`** | **PASS** |
| **Fold 4 `R1`** | `>= 0.250` | `0.1176 ± 0.0963` | `0.2157` | `0.0806 ± 0.0272` | **FAIL** (`-0.1694`) |
| **Paired `subj_BAcc` vs `G-Raw`** | `p < 0.05` | ref | `t_p = 0.1017` | `t_p = 0.3326` (`w_p = 0.6960`) | **FAIL** |
| **Gender Fairness (`F` `0_pos` & `R1`)** | `F 0_pos <= 2/9` & `F R1` improves | `3/9` / `0.3132` | `1/9` / `0.4194` | `2/9` / `0.3132` (no `R1` gain) | **FAIL** |

---

## 2. Diagnostic Summary & Why `H1c_H3b` Failed Stage-2

1. **Stage-1 Over-Optimism on Folds `{1, 4}`:** `H1c_H3b` passed Stage-1 primarily due to Fold 1 (`BAcc = 0.6305`, `PR-AUC = 0.3903` on `seed = 42`), but on full `5 × 4 × 3` CV it regressed on Folds `0`, `2`, `3`, and `4` (Fold 0 `R1` dropped from `0.4177` in `G-Raw` to `0.1749`; Fold 4 `R1` collapsed to `0.0806`).
2. **Post-Hoc Thresholding (`Exp 1`) Is Insufficient Alone:** `H1c_Platt_Youden` (`BAcc = 0.6097`, `PR-AUC = 0.3569`, `0_pos = 2/46`, `F 0_pos = 1/9`, `F R1 = 0.4194`) and `H1c_Temp_Youden` (`BAcc = 0.6065`, `ECE = 0.0290`) improved over `H1c_Platt_MF1` and `G-Raw` on several axes, but still fell short of `BAcc >= 0.620`, `F4 R1 >= 0.250`, and `paired p < 0.05`.
3. **Focal Loss (`H1c_H3c`, `H1c_H3d`) Degraded Inner Calibration & Ranking:** Both failed Stage-1 (`PR-AUC = 0.2989` / `0.3077`, `max(Inner ECE) = 0.0539` / `0.0563`).
4. **`2 Hz` Subsampling (`H1c_H4b`) Showed Complementary Signal:** Passed Stage-1 (`F4 R1 = 0.2092`, `0_pos = 2/21`, `max(Inner ECE) = 0.0210`) in `206.9 s`, but its `Pooled{1,4} PR-AUC = 0.2976` was barely above `G-Raw` (`0.2970`) and well below `H1c_S2` (`0.3252`).

---

## 3. Classification & Recommendation

- **Classification:** **Outcome B** (No candidate passes Stage-2 promotion criteria).
- **Production Action:** **Keep `G-Raw` as the current reference model in shadow mode.** No model weights, ONNX artifacts, backend services, or frontend code are modified or promoted.
- **Immutability Confirmed:** `ml/experiments/stage2_full_cv/` (`374` files, `0` mismatches), `ml/experiments/candidate_b_frozen_effnet/`, `ml/experiments/stage1_screening/`, `backend/`, and `frontend/` remain untouched.
