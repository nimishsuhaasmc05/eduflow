# EduFlow 2.0 — Autonomous Dataset Expansion & Candidate C v2 Final Report

**Date:** 2026-11-29  
**Experiment Directory:** `ml/experiments/candidate_c_ml_improvement_v2/`  
**Deployment Status:** Shadow-Only Research Candidate (`calibration_status: UNCALIBRATED_INDEPENDENT`; **NOT production-ready for autonomous interventions**)

---

## 1. Completed & Failed Tasks
- **Completed:**
  - Audited `ml/data/raw/daisee/` (`3,633` unique clips, `46` unique subjects, zero duplicate clips).
  - Researched official DAiSEE, EngageNet, Kaur, DIPSER, and `cwuau/CMOSE` (HuggingFace) datasets and verified licensing/access gates.
  - Executed `ml/experiments/candidate_c_ml_improvement_v2/run_v2_experiments.py` (`task-12035`, `1061.94s`): 5-fold subject-disjoint GroupKFold (`46` subjects) + held-out `7`-subject test (`495` clips) across 5 architectures (`v1`, `v2a`, `v2b`, `v2c_blend`, `v2d_sequence_bigru`).
  - Exported `frontend/public/models/candidate_c_multimodal_v2_bundle.json` (`2978.1 KB`) while preserving Candidate A, Candidate B, and Candidate C v1 artifacts untouched.
  - Updated `frontend/src/services/candidateCService.ts` and `frontend/src/services/affectNetService.ts` (`preprocessRgbaToTensor`), and verified full E2E parity + regression suite.
- **Failed / Blocked Tasks (Diagnosed):**
  - `task-12024` (PyTorch `enet_b0_8_va_mtl.pt` direct load): Failed with `AttributeError: 'DepthwiseSeparableConv' object has no attribute 'conv_s2d'` due to `timm` version mismatch between checkpoint pickle and `.venv_new`. Superseded cleanly by running `affectnet_enet_b0_dual.onnx` directly via `onnxruntime-web` in `candidate_c_inference.test.mjs`.
  - Complete DAiSEE (`9,068` clips / `112` subjects) & EngageNet (`11,300+` clips / `127` subjects) download: Blocked by mandatory non-commercial academic form/author-approval gates (never bypassed).

---

## 2. External Datasets Discovered & Evaluated
| Dataset | Official Source | Scale | Labels & Compatibility | License & Access | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DAiSEE (Full)** | IIT Hyderabad (`people.iith.ac.in`) | `9,068` clips (`8,925` in `AllLabels.csv`), `112` subjects | 4 levels (`0..3`) × 4 states (`Engagement, Boredom, Confusion, Frustration`) | Non-commercial research agreement form (~15 GB) | `3,633` clips (`46` subjects) already on disk; remaining `5,292` require manual form approval |
| **EngageNet** | IIT Ropar / WACV 2024 (`engagenet_baselines`) | `11,300+` clips, `127` subjects | 4 engagement levels (*Highly-Engaged* to *Not-Engaged*); no Confusion/Frustration/Boredom labels | Academic request to authors (`abhinav@iitrpr.ac.in`) | Manual author approval required |
| **CMOSE** | HuggingFace (`cwuau/CMOSE`) | `12,193` segments, `102` subjects | 4 engagement levels; repo hosts JSON annotations/ratings (`58` files), not raw webcam video | `cc-by-sa-4.0` (`gated: False`) | Inspected; no raw video frames for visual feature extraction |
| **AffectNet** | `enet_b0_8_va_mtl.pt` / `affectnet_enet_b0_dual.onnx` | Static facial expressions + Valence/Arousal | Incompatible as direct DAiSEE labels; **already integrated** as frozen `1280`-d visual encoder | Pretrained checkpoint on disk | Active in-browser feature extractor |

---

## 3. Dataset Integrity & Class Distributions (`3,633` Aligned Clips, `46` Subjects)
- **Engagement:** `{0: 27 (0.74%), 1: 151 (4.16%), 2: 1689 (46.49%), 3: 1766 (48.61%)}`
- **Boredom:** `{0: 1611 (44.34%), 1: 1233 (33.94%), 2: 690 (18.99%), 3: 99 (2.73%)}`
- **Confusion:** `{0: 2438 (67.11%), 1: 908 (24.99%), 2: 246 (6.77%), 3: 41 (1.13%)}`
- **Frustration:** `{0: 2829 (77.87%), 1: 675 (18.58%), 2: 105 (2.89%), 3: 24 (0.66%)}`

---

## 4. Candidate A, B, C v1, and C v2 Comparison

### A. 5-Fold Subject-Disjoint GroupKFold (`46` Subjects, `3,633` Clips)
| Candidate | 4-Class Bal Acc | Macro F1 | Op Binary AUC | ECE (↓) |
| :--- | :---: | :---: | :---: | :---: |
| **Candidate A (`13` static XGBoost)** | `0.2750` | — | `0.5733` | — |
| **Candidate B (`G-Raw` BiGRU, Boredom binary only)** | — | — | Boredom binary only | — |
| **Candidate C v1 (`EffNet mean+std PCA-64 + Temporal-61 + LogReg`)** | `0.3595` | `0.2944` | `0.6445` | `0.1320` |
| **Candidate C v2a (`L2-norm + half-delta PCA-64 + Temporal-61 + LogReg C=0.03`)** | **`0.3630`** | `0.3080` | `0.6469` | `0.0895` |
| **Candidate C v2b (`L2-norm + half-delta PCA-48 + Temporal-61 + LogReg C=0.02`)** | `0.3604` | `0.3075` | `0.6547` | `0.0825` |
| **Candidate C v2c (`0.6 LogReg + 0.4 Reg-XGBoost Blend`)** | `0.3504` | **`0.3172`** | **`0.6625`** | **`0.0648`** |
| **Candidate C v2d (`PyTorch Sequence BiGRU PCA-32 + 12-d`)** | `0.3332` | `0.2849` | `0.6304` | `0.1057` |

*(Operational binary label definitions: Engagement `<= 1`, Boredom `>= 2`, Confusion `>= 1`, Frustration `>= 1`.)*

### B. Untouched Held-Out 7-Subject Test Split (`495` Clips): Candidate C v1 vs. v2a
| Dimension | v1 Bal Acc [95% CI] | v2a Bal Acc [95% CI] | v1 Macro F1 | v2a Macro F1 | v1 ECE | v2a ECE | v1 Subj Mean±Std | v2a Subj Mean±Std |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Engagement** | `0.3702 [0.304, 0.581]` | `0.2917 [0.251, 0.445]` | `0.3211` | `0.2793` | `0.0603` | **`0.0525`** | `0.409 ± 0.088` | `0.356 ± 0.100` |
| **Boredom** | `0.3573 [0.265, 0.511]` | `0.3503 [0.264, 0.506]` | `0.3298` | **`0.3376`** | `0.0573` | **`0.0332`** | `0.327 ± 0.125` | **`0.345 ± 0.079`** |
| **Confusion** | `0.3031 [0.256, 0.360]` | **`0.3651 [0.264, 0.514]`** | `0.2764` | **`0.3506`** | `0.1283` | **`0.0798`** | `0.416 ± 0.245` | `0.398 ± 0.200` |
| **Frustration** | `0.2457 [0.228, 0.355]` | **`0.2683 [0.240, 0.393]`** | `0.2515` | **`0.2601`** | `0.1465` | **`0.1254`** | `0.418 ± 0.214` | **`0.428 ± 0.212`** |

---

## 5. End-to-End Python/Browser Parity
Verified in `frontend/tests/candidate_a_inference.test.mjs` and `frontend/tests/candidate_c_inference.test.mjs`:
- **MediaPipe Landmark Math (EAR, MAR, Gaze, `solvePnP`):** `< 1e-9` (EAR/MAR/Gaze) and `< 0.01°` (head pose).
- **ImageNet NCHW Preprocessing (`AffectNetService.preprocessRgbaToTensor` & `computeFaceCropRect`) -> `affectnet_enet_b0_dual.onnx` -> `CandidateCService`:** Verified end-to-end (`embLen=1280`, `maxAbsDiff < 1e-5` on both v1 and v2 bundles).

---

## 6. Files Created / Updated
- `ml/experiments/candidate_c_ml_improvement_v2/run_v2_experiments.py`
- `ml/experiments/candidate_c_ml_improvement_v2/v2_experiment_results.json`
- `ml/experiments/candidate_c_ml_improvement_v2/export_candidate_c_v2_bundle.py`
- `frontend/public/models/candidate_c_multimodal_v2_bundle.json`
- `frontend/src/services/candidateCService.ts`
- `frontend/src/services/affectNetService.ts` (`preprocessRgbaToTensor`)
- `frontend/tests/candidate_c_inference.test.mjs`
- `docs/EDUFLOW_CANDIDATE_C_V2_FINAL_REPORT.md`

---

## 7. Quality Gate Verdict & Next Phase
- **Verdict:** **Qualifies for shadow-only telemetry (`v2a` improves 5-fold balanced accuracy to `0.3630`, macro F1 to `0.3080`, and reduces calibration error ECE by 32% to `0.0895`); DOES NOT qualify for autonomous production interventions.**
- **Recommended Next Phase:** Submit official academic data-access agreements for the remaining `5,292` DAiSEE clips (`66` unseen subjects) and `EngageNet` (`127` subjects) to break the 46-subject sample ceiling, then re-evaluate `v2a` and `v2c_blend` on `>= 150` unseen subjects.
