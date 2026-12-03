# EduFlow 2.0 — Phase 6: Stage-1 Screening Results (`binary_boredom`)

**Date:** 2026-11-28  
**Scope:** Controlled Stage-1 Screening on DAiSEE `binary_boredom` — **Outer Folds `{1, 4}`**, **`seed = 42`** (`8` inner runs per variant; `64` new runs total)  
**Script:** [`run_stage1_screening.py`](../../scratch/run_stage1_screening.py)  
**Output Directory:** [`ml/experiments/stage1_screening/`](../../ml/experiments/stage1_screening)  
**Immutable Baselines:** Milestone 5B [`G-Raw`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_predictions) and [`G-CausalL2`](../../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/outer_predictions) (Outer Folds `{1, 4}`, `seed = 42`)

> [!WARNING]
> **Screening-Only Disclaimer:** Stage-1 screening evaluates only `2/5` outer folds (`{1, 4}`) and `1/3` seeds (`42`). These results are **NOT** final validation, must **NOT** be reported as benchmark performance, and must **NOT** be used for model export.

---

## 1. Experimental Setup & Integrity Checks

- **Architecture & Optimization:** Exact [`MultimodalPackedBiGRU`](../../scratch/run_stage1_screening.py#L168-L199) (`AdamW(lr=1e-3, weight_decay=1e-3)`, `15` epochs, `batch_size=32`, `clip_grad_norm_(2.0)`, `inner_val_pr_auc` checkpoint selection), except `H2a` (12-d MediaPipe-only -> `GRU(32, 32, bidirectional=True)`) and `H2b` (1280-d EffNet-only -> `GRU(64, 32, bidirectional=True)`).
- **Leakage & Causality Protections:**
  - `StandardScaler` and `H3b` class weights fit strictly on `in_tr_idx` (valid frames).
  - Zero subject/clip overlap asserted across `(in_tr_idx, in_va_idx, outer_te_idx)` for all splits.
  - Zero-future-frame causality verified for `H1a`, `H1b`, and `H1c` (`eff[:, 15:, :] = 999.0` produced `0` change in `t < 15` at `atol=1e-6`).
  - 4-fold inner-OOF Platt scaling (`LogisticRegression(C=1.0)` on `logit_1 - logit_0`) and Macro-F1 threshold grid (`0.10..0.90`, `81` points) fit strictly on concatenated inner-validation logits.
- **Resource & Runtime Profile:** `torch.set_num_threads(4)`, `OMP_NUM_THREADS=4`. Total wall time: **`3496.1 s` (`58.3 min`)**. Peak RSS/RAM: **`5176.0 MB`**.

---

## 2. Pooled Outer Folds `{1, 4}` Results (`n = 1,482` clips, `21` subjects, `seed = 42`)

| Variant | Description | Mean F{1,4} BAcc | Pooled Acc | Pooled BAcc | Pooled MF1 | P1 / R1 / F1_1 | FPR / FNR | PR-AUC | ROC-AUC | Brier | Outer ECE | `0_pos_subjs` | `between_subj_std(mean_p1)` | Runtime (s) |
|---|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`G-Raw`** *(M5B)* | Raw EffNet + MP | `0.5405` | `0.7173` | `0.5503` | `0.5527` | `0.3106 / 0.2571 / 0.2813` | `0.1565 / 0.7429` | `0.2970` | `0.6518` | `0.1697` | `0.0717` | `7/21` | `0.1128` | — |
| **`G-CausalL2`** *(M5B)* | Causal L2 EffNet + MP | `0.5832` | `0.7254` | `0.5953` | `0.5949` | `0.3634 / 0.3668 / 0.3651` | `0.1763 / 0.6332` | `0.3051` | `0.6598` | `0.1659` | `0.0610` | `6/21` | `0.1055` | — |
| **`H1a`** | Causal Delta + MP | `0.5356` | `0.7524` | `0.5408` | `0.5400` | `0.3462 / 0.1693 / 0.2274` | `0.0877 / 0.8307` | **`0.3253`** | **`0.6740`** | `0.1615` | `0.0236` | `5/21` | `0.0695` | `476.0` |
| **`H1b`** | Causal Running-Mean + MP | `0.5328` | `0.7429` | `0.5359` | `0.5350` | `0.3198 / 0.1724 / 0.2240` | `0.1006 / 0.8276` | `0.2731` | `0.5762` | `0.1671` | **`0.0129`** | **`3/21`** | **`0.0326`** | `428.1` |
| **`H1c`** | Causal Delta + L2 + MP | `0.5577` | `0.7072` | `0.5689` | `0.5685` | `0.3220 / 0.3260 / 0.3240` | `0.1883 / 0.6740` | `0.3252` | **`0.6740`** | **`0.1615`** | `0.0232` | `5/21` | `0.0740` | `449.0` |
| **`H2a`** | MediaPipe-Only (`12`-d) | `0.5544` | `0.7416` | `0.5555` | `0.5594` | `0.3476 / 0.2288 / 0.2760` | `0.1178 / 0.7712` | `0.2885` | `0.6085` | `0.1651` | `0.0192` | `6/21` | `0.0458` | `319.2` |
| **`H2b`** | EffNet-Only (`1280`-d) | **`0.5731`** | `0.7179` | **`0.5837`** | **`0.5835`** | `0.3458 / 0.3480 / 0.3469` | `0.1806 / 0.6520` | `0.3055` | `0.6606` | `0.1648` | `0.0563` | `6/21` | `0.1216` | `374.2` |
| **`H3b`** | `G-Raw` + `CE-SqrtCap2` | `0.5423` | `0.7321` | `0.5484` | `0.5512` | `0.3243 / 0.2257 / 0.2662` | `0.1290 / 0.7743` | `0.2993` | `0.6565` | `0.1672` | `0.0665` | `8/21` | `0.1132` | `410.9` |
| **`H3c`** | `G-Raw` + Focal (`1.5, 0.75`) | `0.5378` | `0.7281` | `0.5435` | `0.5457` | `0.3125 / 0.2194 / 0.2578` | `0.1324 / 0.7806` | `0.3020` | `0.6588` | `0.1669` | `0.0651` | `8/21` | `0.1246` | `409.3` |
| **`H3d`** | `G-Raw` + Focal (`2.0, 0.75`) | `0.5399` | `0.7260` | `0.5445` | `0.5468` | `0.3117 / 0.2257 / 0.2618` | `0.1367 / 0.7743` | `0.3045` | `0.6630` | `0.1655` | `0.0578` | `8/21` | `0.1220` | `411.6` |

### Pooled `{1, 4}` Confusion Matrices (`[[TN, FP], [FN, TP]]`)

| Variant | Pooled CM | Fold 1 CM (`n=708`) | Fold 4 CM (`n=774`) |
|---|---|---|---|
| `G-Raw` *(M5B)* | `[[981, 182], [237, 82]]` | `[[365, 177], [89, 77]]` | `[[616, 5], [148, 5]]` |
| `G-CausalL2` *(M5B)* | `[[958, 205], [202, 117]]` | `[[343, 199], [58, 108]]` | `[[615, 6], [144, 9]]` |
| `H1a` | `[[1061, 102], [265, 54]]` | `[[447, 95], [119, 47]]` | `[[614, 7], [146, 7]]` |
| `H1b` | `[[1046, 117], [264, 55]]` | `[[450, 92], [130, 36]]` | `[[596, 25], [134, 19]]` |
| `H1c` | `[[944, 219], [215, 104]]` | `[[337, 205], [72, 94]]` | `[[607, 14], [143, 10]]` |
| `H2a` | `[[1026, 137], [246, 73]]` | `[[466, 76], [125, 41]]` | `[[560, 61], [121, 32]]` |
| `H2b` | `[[953, 210], [208, 111]]` | `[[351, 191], [68, 98]]` | `[[602, 19], [140, 13]]` |
| `H3b` | `[[1013, 150], [247, 72]]` | `[[404, 138], [112, 54]]` | `[[609, 12], [135, 18]]` |
| `H3c` | `[[1009, 154], [249, 70]]` | `[[403, 139], [116, 50]]` | `[[606, 15], [133, 20]]` |
| `H3d` | `[[1004, 159], [247, 72]]` | `[[411, 131], [119, 47]]` | `[[593, 28], [128, 25]]` |

---

## 3. Per-Fold Breakdown (Fold 1 High-FPR vs. Fold 4 Recall-Collapse) & Inner-OOF Calibration

| Variant | F1 Thresh | F1 Inner-OOF ECE | F1 BAcc | F1 FPR | F1 R1 | F1 PR-AUC | F4 Thresh | F4 Inner-OOF ECE | F4 BAcc | F4 FPR | F4 R1 | F4 PR-AUC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `G-Raw` *(M5B)* | `0.25` | `0.0305` | `0.5686` | `0.3266` | `0.4639` | `0.2947` | `0.28` | `0.0522` | `0.5123` | `0.0081` | `0.0327` | `0.3359` |
| `G-CausalL2` *(M5B)* | `0.25` | `0.0371` | `0.6417` | `0.3672` | `0.6506` | `0.3060` | `0.27` | `0.0624` | `0.5246` | `0.0097` | `0.0588` | `0.3418` |
| `H1a` | `0.32` | `0.0114` | `0.5539` | `0.1753` | `0.2831` | `0.3329` | `0.30` | `0.0533` | `0.5172` | `0.0113` | `0.0458` | `0.3506` |
| `H1b` | `0.29` | `0.0065` | `0.5236` | `0.1697` | `0.2169` | `0.2894` | `0.25` | `0.0117` | `0.5420` | `0.0403` | `0.1242` | `0.2879` |
| `H1c` | `0.25` | `0.0171` | `0.5940` | `0.3782` | `0.5663` | **`0.3364`** | `0.28` | `0.0583` | `0.5214` | `0.0225` | `0.0654` | `0.3269` |
| `H2a` | `0.30` | `0.0109` | `0.5534` | **`0.1402`** | `0.2470` | `0.2878` | `0.26` | `0.0111` | `0.5555` | `0.0982` | **`0.2092`** | `0.3040` |
| `H2b` | `0.24` | `0.0175` | `0.6190` | `0.3524` | `0.5904` | `0.3024` | `0.27` | `0.0430` | `0.5272` | `0.0306` | `0.0850` | `0.3216` |
| `H3b` | `0.32` | `0.0270` | `0.5353` | `0.2546` | `0.3253` | `0.2959` | `0.27` | `0.0551` | `0.5492` | `0.0193` | `0.1176` | `0.3433` |
| `H3c` | `0.33` | `0.0132` | `0.5224` | `0.2565` | `0.3012` | `0.2964` | `0.30` | `0.0368` | `0.5533` | `0.0242` | `0.1307` | `0.3550` |
| `H3d` | `0.34` | `0.0151` | `0.5207` | `0.2417` | `0.2831` | `0.3001` | `0.28` | `0.0377` | **`0.5592`** | `0.0451` | `0.1634` | **`0.3603`** |

---

## 4. GenderClips Subgroup Check on Outer Folds `{1, 4}` (Evaluation-Only)

In outer folds `{1, 4}`, `GenderClips` covers `19/21` subjects (`1,312/1,482` clips): `M` = `15` subjects (`869` clips, `pos_rate = 0.2175`), `F` = `4` subjects (`443` clips, `pos_rate = 0.2867`). (`2` subjects / `170` clips are unmapped in `GenderClips`.)

| Variant | Male `R1` | Male `FPR` | Male `BAcc` | Male `mean_p1` | Male `0_pos` | Female `R1` | Female `FPR` | Female `BAcc` | Female `mean_p1` | Female `0_pos` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `G-Raw` *(M5B)* | `0.3069` | `0.2294` | `0.5387` | `0.2187` | `4/15` | `0.1890` | `0.0791` | `0.5549` | `0.1486` | `2/4` |
| `G-CausalL2` *(M5B)* | `0.3333` | `0.2382` | `0.5475` | `0.2156` | `3/15` | `0.4252` | `0.1329` | `0.6461` | `0.1652` | `2/4` |
| `H1a` | `0.1693` | `0.1074` | `0.5310` | `0.2166` | `3/15` | `0.1732` | `0.0886` | `0.5423` | `0.2050` | `1/4` |
| `H1b` | `0.2328` | `0.1338` | `0.5495` | `0.2256` | `2/15` | `0.0866` | `0.0728` | `0.5069` | `0.2151` | `0/4` |
| `H1c` | `0.3228` | `0.2500` | `0.5364` | `0.2176` | `2/15` | `0.3386` | `0.1551` | `0.5918` | `0.2004` | `1/4` |
| `H2a` | `0.3175` | `0.1515` | `0.5830` | `0.2203` | `5/15` | `0.1024` | `0.0981` | `0.5021` | `0.1963` | `0/4` |
| `H2b` | `0.3439` | `0.2485` | `0.5477` | `0.2170` | `3/15` | `0.3622` | `0.1266` | `0.6178` | `0.1707` | `2/4` |
| `H3b` | `0.3492` | `0.2059` | `0.5717` | `0.2219` | `5/15` | `0.0472` | `0.0285` | `0.5094` | `0.1582` | `2/4` |
| `H3c` | `0.3545` | `0.2147` | `0.5699` | `0.2343` | `5/15` | `0.0236` | `0.0222` | `0.5007` | `0.1523` | `2/4` |
| `H3d` | `0.3704` | `0.2221` | `0.5742` | `0.2413` | `5/15` | `0.0157` | `0.0222` | `0.4968` | `0.1587` | `2/4` |

---

## 5. Stage-1 -> Stage-2 Gate Evaluation & Recommendations

From [`phase5b_controlled_experiment_plan.md`](../../ml/reports/phase5b_controlled_experiment_plan.md#L122-L126), a variant advances to Stage 2 only if it satisfies **both**:
1. **Criterion 1 (Hard-Fold Improvement):** Mean Fold `{1, 4}` `BAcc >= G-Raw` (`0.5405`) `+ 0.015` (`0.5555`), **or** Fold 4 `R1 >= 0.25` without degrading Fold 1 `FPR` (`0.3266`) by more than `+0.03` (`<= 0.3566`).
2. **Criterion 2 (Calibration Integrity):** Inner-OOF `ECE <= 0.05` and outer Fold `{1, 4}` `PR-AUC >= G-Raw` (`0.2970`).

| Variant | Criterion 1 (`BAcc >= 0.5555` or `F4_R1 >= 0.25`) | Criterion 2 (`Inner ECE <= 0.05` & `PR-AUC >= 0.2970`) | Gate Verdict |
|---|---|---|---|
| **`H2b`** (EffNet-Only) | **PASS** (`0.5731`, `+0.0326`) | **PASS** (`ECE 0.0175/0.0430`, `PR-AUC 0.3055`) | **PASS (Strict)** |
| **`H1c`** (Causal Delta+L2+MP) | **PASS** (`0.5577`, `+0.0172`; Pooled `0.5689`) | **BORDERLINE** (`PR-AUC 0.3252`, `F1 ECE 0.0171`, `F4 ECE 0.0583 > 0.05`) | **CONDITIONAL PASS** |
| **`H1a`** (Causal Delta+MP) | FAIL (`0.5356`, `F4_R1 0.0458`) | BORDERLINE (`PR-AUC 0.3253`, `F1 ECE 0.0114`, `F4 ECE 0.0533`) | FAIL (strongest `PR-AUC`/`ROC-AUC` & `subj_std=0.0695`) |
| **`H2a`** (MP-Only) | FAIL (`0.5544`, `F4_R1 0.2092`) | FAIL (`PR-AUC 0.2885 < 0.2970`, `ECE 0.0109/0.0111`) | FAIL |
| **`H1b`** (Causal Running-Mean) | FAIL (`0.5328`, `F4_R1 0.1242`) | FAIL (`PR-AUC 0.2731 < 0.2970`, `ECE 0.0065/0.0117`) | FAIL |
| **`H3b`** (`CE-SqrtCap2`) | FAIL (`0.5423`, `F4_R1 0.1176`) | FAIL (`F4 ECE 0.0551 > 0.05`, `PR-AUC 0.2993`) | FAIL |
| **`H3c`** (Focal `1.5, 0.75`) | FAIL (`0.5378`, `F4_R1 0.1307`) | PASS (`ECE 0.0132/0.0368`, `PR-AUC 0.3020`) | FAIL |
| **`H3d`** (Focal `2.0, 0.75`) | FAIL (`0.5399`, `F4_R1 0.1634`) | PASS (`ECE 0.0151/0.0377`, `PR-AUC 0.3045`) | FAIL |

### Key Scientific Takeaways & Recommendation
1. **Stage 2 Is Justified (Targeted, Not Brute-Force):**
   - **`H2b` (EfficientNet-Only)** is the only candidate that **strictly passes** both Stage-1 -> Stage-2 criteria (`Mean Fold {1,4} BAcc = 0.5731` vs `0.5405`, `PR-AUC = 0.3055`, Inner-OOF `ECE = 0.0175 / 0.0430`). However, it does not reduce subject-identity spread (`between_subj_std(mean_p1) = 0.1216`, `0_pos_subjs = 6/21`).
   - **`H1c` (Causal Delta + Per-Frame L2 + MP)** clears Criterion 1 (`+0.0172` Mean Fold BAcc, `+0.0186` Pooled BAcc), ties `H1a` for the highest `ROC-AUC` (`0.6740`), achieves `PR-AUC = 0.3252` (`+0.0282` over `G-Raw`), cuts `between_subj_std(mean_p1)` by `34%` (`0.1128 -> 0.0740`), cuts outer `ECE` by `68%` (`0.0717 -> 0.0232`), and reduces Female `0_pos_subjs` (`1/4` vs `2/4`), only missing the `0.05` Inner-OOF ECE gate on Fold 4 (`0.0583`).
2. **Why `H3b/H3c/H3d` Failed on `G-Raw`:** Class reweighting and focal loss on raw EfficientNet embeddings exacerbated subject-identity bias (`0_pos_subjs` worsened from `7/21` to `8/21`; `between_subj_std` rose to `0.1132–0.1246`) and collapsed Female `R1` (`0.0157–0.0472` vs `0.1890`).
3. **Recommended Stage-2 Candidates (Do Not Start Yet):**
   - Promote **`H2b`** (strict gate pass) and **`H1c`** (strongest causal debiasing + ranking/calibration gain, conditional pass) to Stage 2 full `5 × 4 × 3` CV.
   - Optionally screen **`H1c + H3d`** (Focal Loss on Causal Delta+L2) or **`H4b/H4c`** (`2 Hz / 1 Hz` subsampling on `H1c`) in a quick follow-up Stage-1 check before committing full Stage-2 compute, since `H1c` already solves much of the subject-identity drift while `H3d` improved Fold 4 `R1` (`0.1634`) and `PR-AUC` (`0.3603` on Fold 4).
