# EduFlow 2.0 — Phase 12: Controlled ML Improvement Experiments

**Date:** 2026-11-28  
**Script:** [`run_phase12_experiments.py`](../../scratch/run_phase12_experiments.py) (`sha256: 4c86ba4bcd6646751147743df03704012ebe178564b3cbf28f2e41298b36c4ec`)  
**Scope:** Controlled single-factor experiments on `binary_boredom` (`3,633` clips, `46` subjects) following [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md) and [`phase11b_experiment_readiness.md`](../../ml/reports/phase11b_experiment_readiness.md).  
**Isolation & Baseline Integrity:** All immutable baselines ([`milestone5b_full_inner_oof/`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof), [`stage1_screening/`](../../ml/experiments/stage1_screening), [`stage2_full_cv/`](../../ml/experiments/stage2_full_cv)) and application directories (`backend/`, `frontend/`) remain untouched (`stage2_full_cv/sha256_manifest.json`: `374` entries, `0` missing, `0` mismatches).

---

## 1. Experiment 1 — Zero-Training Calibration & Thresholding on `H1c`

**Setup:** Loaded existing `H1c` inner-OOF and outer-test logits from [`stage2_full_cv/`](../../ml/experiments/stage2_full_cv) (`5` outer folds × `3` seeds `[42, 100, 2024]`). All calibrators and thresholds (`[0.10, 0.90]`, step `0.01`) were fit **strictly on inner-OOF** and applied frozen to `outer_test`.  
**Artifact:** [`exp1_calibration_diagnostic.json`](../../ml/experiments/phase12_screening/exp1_calibration_diagnostic.json) (`sha256: 4bdcce46588cc9c46601d9268524d09eba5cefa2a39c381c0fa642ad06644bde`).

| Variant | Pooled `BAcc` | Pooled `MF1` | `PR-AUC` | `ROC-AUC` | `ECE` | `Brier` | `P1` / `R1` / `FPR` | `F4 R1` | `0_pos` | `subj_std` | `subj_BAcc` (`p` vs `G-Raw`) | `F` `0_pos` / `F R1` |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|---|
| **`G-Raw` (Ref)** | `0.5995 ± 0.0020` | `0.5990` | `0.3380` | `0.6767` | `0.0248` | `0.1604` | `0.3709 / 0.3760 / 0.1770` | `0.1176` | `6/46` | `0.0971` | `0.5534` (ref) | `3/9` / `0.3132` |
| **`H1c_Platt_MF1`** | `0.5885 ± 0.0152` | `0.5919` | `0.3569` | `0.6839` | `0.0394` | `0.1601` | `0.3936 / 0.3152 / 0.1381` | `0.1547` | `3/46` | `0.0538` | `0.5686` (`0.1735`) | `2/9` / `0.3114` |
| **`H1c_Platt_Youden`** | **`0.6097 ± 0.0229`** | **`0.6008`** | **`0.3569`** | `0.6839` | `0.0394` | `0.1601` | `0.3681 / 0.4229 / 0.2036` | **`0.2157`** | **`2/46`** | **`0.0538`** | `0.5720` (`0.1017`) | **`1/9` / `0.4194`** |
| **`H1c_Temp_MF1`** | `0.5906 ± 0.0162` | `0.5935` | `0.3558` | `0.6851` | `0.0290` | `0.1592` | `0.3927 / 0.3228 / 0.1416` | `0.1808` | `3/46` | `0.0882` | `0.5715` (`0.1353`) | `2/9` / `0.3132` |
| **`H1c_Temp_Youden`** | `0.6065 ± 0.0199` | `0.6000` | `0.3558` | **`0.6851`** | `0.0290` | **`0.1592`** | `0.3666 / 0.4106 / 0.1977` | `0.2092` | `2/46` | `0.0882` | `0.5719` (`0.1028`) | `1/9` / `0.3938` |
| **`H1c_Iso_MF1`** | `0.5816 ± 0.0040` | `0.5869` | `0.3304` | `0.6463` | **`0.0278`** | `0.1627` | `0.3885 / 0.2940 / 0.1308` | `0.1808` | `4/46` | `0.0686` | `0.5702` (`0.1887`) | `2/9` / `0.3059` |
| **`H1c_Iso_Youden`** | `0.6060 ± 0.0195` | `0.6001` | `0.3304` | `0.6463` | **`0.0278`** | `0.1627` | `0.3686 / 0.4068 / 0.1948` | `0.2092` | `2/46` | `0.0686` | `0.5723` (`0.0985`) | `1/9` / `0.3938` |

**Takeaway:** Switching threshold objective from `MF1` to Youden's J (`BAcc`-optimal) recovers `+0.0212` `BAcc` on `H1c` (`0.5885 -> 0.6097`), cuts `0_pos` to `2/46` (Female `0_pos = 1/9`, Female `R1 = 0.4194`), and raises Fold 4 `R1` to `0.2157`; temperature scaling lowers `ECE` to `0.0290` (`<= 0.035`). However, **no Exp 1 variant reaches `BAcc >= 0.620`, `F4 R1 >= 0.250`, or `paired p < 0.05`**.

---

## 2. Experiments 2 & 3 — Stage-1 Screening (Outer Folds `{1, 4}`, `seed = 42`)

**Setup:** `32` runs (`4` variants × `2` outer folds × `4` inner folds, `seed = 42`, `torch.set_num_threads(4)`, `OMP_NUM_THREADS=4`) in [`ml/experiments/phase12_screening/`](../../ml/experiments/phase12_screening).  
**Integrity Checks:** `0` subject overlap across `in_tr_idx`, `in_va_idx`, `outer_te_idx`; `StandardScaler` and `CE-SqrtCap2` weights (`w_1 = min(sqrt(N_0/N_1), 2.0)`) fit strictly on `in_tr_idx`; zero-future-frame causality passed for both `5 Hz` `H1c` and `2 Hz` `H1c + H4b` (`atol = 1e-6`).  
**Artifact:** [`stage1_summary.json`](../../ml/experiments/phase12_screening/stage1_summary.json) (`sha256: de97ecbaa142287a156ae3719a68c690f10b3bc123287df538dc9de21fd3b5eb`, wall `1804.1 s`, peak RSS `4815.6 MB`).

| Model | `Mean F{1,4} BAcc` | `Pooled{1,4} PR-AUC` | `F1 FPR` | `F4 R1` | `max(Inner ECE)` | `0_pos` (`{1,4}`) | `subj_std` | Runtime (`s`) | Stage-1 Gate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **`G-Raw` (Gate Ref)** | `0.5405` | `0.2970` | `0.3266` | `0.0327` | `0.0522` | `7/21` | `0.1128` | — | Ref |
| **`H1c_S2` (Stage-2 Ref)** | `0.5577` | `0.3252` | `0.3782` | `0.0654` | `0.0583` | `5/21` | `0.0740` | — | `FAIL` (`Inner ECE > 0.05`) |
| **`H1c_H3c` (Focal `g=1.5, a1=0.75`)** | `0.5491` | `0.2989` | `0.1827` | `0.0915` | `0.0539` | `4/21` | `0.0551` | `520.7` | **FAIL** (`BAcc` & `ECE`) |
| **`H1c_H3d` (Focal `g=2.0, a1=0.75`)** | `0.5493` | `0.3077` | `0.3524` | `0.0915` | `0.0563` | `4/21` | `0.0624` | `501.8` | **FAIL** (`BAcc` & `ECE`) |
| **`H1c_H3b` (`CE-SqrtCap2`)** | **`0.5747`** | **`0.3669`** | `0.2269` | `0.0588` | `0.0487` | `5/21` | **`0.0484`** | `469.8` | **PASS** (Top 1) |
| **`H1c_H4b` (`2 Hz, T<=20`)** | `0.5585` | `0.2976` | `0.2989` | **`0.2092`** | **`0.0210`** | **`2/21`** | `0.0571` | `206.9` | **PASS** |

*Gate Rule:* `(Mean F{1,4} BAcc >= G-Raw + 0.015 [0.5555] OR F4 R1 >= 0.25 with F1 FPR <= G-Raw + 0.03 [0.3566]) AND max(Inner ECE) <= 0.05 AND Pooled{1,4} PR-AUC >= G-Raw [0.2970]`.  
`H1c_H3b` ranked #1 on Stage-1 (`Mean F{1,4} BAcc = 0.5747`, `+0.0342` over `G-Raw`; `PR-AUC = 0.3669`, `+0.0699` over `G-Raw`) and was selected as the single candidate for full `5 × 4 × 3` Stage-2 CV.

---

## 3. Stage-2 Full `5 × 4 × 3` Validation — `H1c_H3b`

**Setup:** `60` runs (`5` outer × `4` inner × `3` seeds `[42, 100, 2024]`) in [`ml/experiments/phase12_stage2/`](../../ml/experiments/phase12_stage2).  
**Artifacts:** [`stage2_summary.json`](../../ml/experiments/phase12_stage2/stage2_summary.json) (`sha256: d8ff7e567e6f06229087ed9be7865962eddbcb7b59f4ea70f496e1ef4c497ac3`, wall `4354.7 s`), [`sha256_manifest.json`](../../ml/experiments/phase12_stage2/sha256_manifest.json) (`188` files, `0` missing, `0` mismatches, `sha256: fd3b5736b4677a691857dae6635a7d4b8035f42a02bf59f53311ab76c8bfb10f`).

### 3.1 Pooled Outer-Test Metrics (`n = 3,633`, 3-Seed Mean ± Std)

| Model | `Acc` | `BAcc` | `MF1` | `P1` / `R1` / `F1_1` | `FPR` / `FNR` | `PR-AUC` | `ROC-AUC` | `ECE` | `Brier` | Summed CM |
|---|---|---|---|---|---|---|---|---|---|---|
| **`G-Raw`** | `0.7259 ± 0.0039` | **`0.5995 ± 0.0020`** | **`0.5990 ± 0.0026`** | `0.3709 / 0.3760 / 0.3734` | `0.1770 / 0.6240` | **`0.3380 ± 0.0112`** | **`0.6767 ± 0.0121`** | **`0.0248 ± 0.0015`** | **`0.1604`** | `[[7022, 1510], [1477, 890]]` |
| **`H1c_H3b`** | `0.7431 ± 0.0102` | `0.5712 ± 0.0144` | `0.5761 ± 0.0151` | `0.3729 / 0.2674 / 0.3102` | `0.1249 / 0.7326` | `0.3329 ± 0.0044` | `0.6700 ± 0.0023` | `0.0431 ± 0.0097` | `0.1623` | `[[7466, 1066], [1734, 633]]` |

### 3.2 Per-Fold Breakdown (`H1c_H3b` vs `G-Raw`)

| Fold | `G-Raw` `BAcc` / `R1` / `PR-AUC` | `H1c_H3b` `BAcc` / `MF1` / `R1` / `FPR` / `PR-AUC` / `ECE` |
|---|---|---|
| **Fold 0** | `0.6365` / `0.4177` / `0.4385` | `0.5567` / `0.5552` / `0.1749` / `0.0615` / `0.4138` / `0.0811` |
| **Fold 1** | `0.5920` / `0.5020` / `0.3061` | `0.5938` / `0.5813` / `0.4538` / `0.2663` / `0.3483` / `0.0433` |
| **Fold 2** | `0.6063` / `0.4915` / `0.3959` | `0.6025` / `0.6081` / `0.3333` / `0.1283` / `0.3798` / `0.0506` |
| **Fold 3** | `0.6031` / `0.3355` / `0.3830` | `0.5652` / `0.5587` / `0.2829` / `0.1525` / `0.3447` / `0.0363` |
| **Fold 4** | `0.5408` / `0.1176` / `0.3263` | `0.5266` / `0.5092` / **`0.0806 ± 0.0272`** / `0.0274` / `0.3167` / `0.0379` |

### 3.3 Subject (`n = 46` / `42`) & `GenderClips` Diagnostics

- **`H1c_H3b` Subject Diagnostics:** `0_pos_subjs = 5/46`, `all_pos_subjs = 0/46`, `between_subj_std(mean_p1) = 0.0435` (vs `G-Raw 0.0971`), `subj_BAcc = 0.5655 ± 0.0921` (vs `G-Raw 0.5534 ± 0.0738`).
- **Paired Subject Test (`n = 42`) vs `G-Raw`:** `mean_diff = +0.0121 ± 0.0800`, `t = 0.9804` (`p = 0.3326`), Wilcoxon `p = 0.6960`, `wins = 20/42`.
- **`GenderClips`:** `M` (`31` subjs): `R1 = 0.2472`, `FPR = 0.1607`, `BAcc = 0.5433`, `0_pos = 3/31`; `F` (`9` subjs): `R1 = 0.3132`, `FPR = 0.0778`, `BAcc = 0.6177`, `0_pos = 2/9`.

---

## 4. Reproducibility Commands

```powershell
# Experiment 1 (Zero-training calibration & threshold diagnostic, < 2 min)
backend\.venv_new\Scripts\python.exe scratch\run_phase12_experiments.py --mode exp1

# Experiments 2 & 3 (Stage-1 screening on folds {1, 4}, seed=42, 32 runs)
backend\.venv_new\Scripts\python.exe scratch\run_phase12_experiments.py --mode stage1

# Stage-2 Full 5x4x3 CV for H1c_H3b (60 runs, isolated to ml/experiments/phase12_stage2/)
backend\.venv_new\Scripts\python.exe scratch\run_phase12_experiments.py --mode stage2 --variant H1c_H3b
```
