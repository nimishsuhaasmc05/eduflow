# EduFlow 2.0 — Phase 4: Python-to-Browser Inference Parity Audit

**Date:** 2026-11-28  
**Workstream:** B — Phase 4 (Python-to-Browser Inference Parity Audit)  
**Target Model:** Candidate B (`G-Raw`, `candidate_b_g_raw_outer0_inner0_seed42`, `binary_boredom`, `RESEARCH_CANDIDATE`)  
**Scope:** Read-only audit of Python training/export pipelines vs browser ONNX (`onnxruntime-web`) & MediaPipe inference pipelines, plus isolated parity tests.

---

## 1. Executive Summary & Overall Parity Verdict

The **ONNX graph, StandardScaler parameters, temporal masking math, and Platt calibration/postprocessing** in the browser (`candidateBService.ts` + `candidate_b_g_raw.onnx` + `candidate_b_g_raw_config.json`) achieve **exact numerical parity** with the Python Milestone 5B `MultimodalPackedBiGRU` reference (`max_abs_logit_err <= 1.19e-7` in PyTorch-to-ONNX and `< 1e-5` in `onnxruntime-web` WASM, `100%` class agreement).

However, **critical upstream feature-extraction mismatches** exist between the Python `daisee_sequences_50x12.npz` feature pipeline and the browser `visionEngine.ts` -> `attentionMonitor.ts` -> `extractMediaPipeKinematicFeatures()` pipeline:

1. **`MISMATCH` — `pitch` coordinate baseline (`~67.94°` vs `~0°`):** Python's `cv2.solvePnP` head pose (`daisee_rich_feature_extraction_v2.py:320-385`) produces `pitch` with `mean = 67.94°` (`std = 4.75°`) on frontal DAiSEE faces, whereas the browser's 2D heuristic (`attentionMonitor.ts:827-849`) outputs `pitch ≈ 0°` for frontal faces—producing a **`-14.3σ` z-score shift** after `StandardScaler`.
2. **`MISMATCH` — `v_head` velocity divisor (`||Δpose||_2` vs `||Δpose||_2 / dtSec`):** Python's `daisee_sequences_50x12.npz` stores `v_head` as the un-divided per-frame Euclidean pose delta `||Δ(yaw, pitch, roll)||_2` (`max_diff = 3.49e-6`), whereas `candidateBService.ts:171` divides by `dtSec` (`0.2s` at 5 Hz), inflating `v_head` by **5x**.
3. **`MISMATCH` — `gaze_offset` formula (`hypot(gaze_h, gaze_v)` vs `1 - gazeScore`):** `visionEngine.ts:542` passes `attentionMonitor.getDebugInfo().gazeScore` (`1.0` when centered) into `candidateBService.ts:145-146`, which computes `Math.max(0, 1 - gazeScore)` (`0.0` when centered), bypassing iris landmark geometry (`mean = 0.1562` in Python).
4. **`PARTIAL` — Landmark smoothing/rounding & EAR landmark pairs:** Browser `attentionMonitor.ts` applies EMA smoothing (`alpha = 0.20`), integer rounding on `yaw/pitch/roll` (`attentionMonitor.ts:976-979`), and slightly different vertical eye landmarks for EAR (`[159, 145, 158, 144]` vs Python's `[160, 158, 153, 144]`).
5. **`PARTIAL` — EfficientNet-B0 face crop geometry:** Python (`run_full_extraction.py:103-114`) uses an un-squared landmark bounding box with `±20%` margin per axis; browser (`affectNetService.ts:227-232`) forces a square crop using `1.25 * max(boxW, boxH)`.

**Deployment Status:** `RESEARCH_CANDIDATE` (shadow telemetry only). ONNX/scaler/calibration parity is **VERIFIED**, but live browser kinematic inputs require upstream alignment before any non-shadow evaluation.

---

## 2. Pipeline Architecture Map

| Stage | Python Reference Pipeline | Browser Inference Pipeline | Backend Role |
|---|---|---|---|
| **Face & Landmarks** | `mediapipe.tasks.python.vision.FaceLandmarker` (`ml/models/face_landmarker.task`, 478 landmarks) | `@mediapipe/face_mesh@0.4.1633559619` (`visionEngine.ts:436-445`, `refineLandmarks: true`) | None (frames never leave client) |
| **Visual Backbone** | `timm` `tf_efficientnet_b0.ns_jft_in1k` (`enet_b0_8_va_mtl.pt`), `run_full_extraction.py:47-53, 128-131` | `affectnet_enet_b0_dual.onnx` via `onnxruntime-web` WASM (`affectNetService.ts:77, 134, 358-380`) | None |
| **12-d Kinematics** | `daisee_rich_feature_extraction_v2.py` -> `daisee_sequences_50x12.npz` (`feature_schema.json`) | `attentionMonitor.ts` + `candidateBService.ts:112-196` (`extractMediaPipeKinematicFeatures`) | None |
| **Temporal Model** | `MultimodalPackedBiGRU` -> `MultimodalExportBiGRU` (`export_model.py:26-86`) | `candidate_b_g_raw.onnx` via `candidateBService.ts:263, 497` | None |
| **Postprocessing** | `platt_coef * (logit1 - logit0) + platt_intercept` -> `sigmoid` -> `>= 0.26` (`verify_ort_parity.py:38-42`) | `candidateBService.ts:512-525` using `candidate_b_g_raw_config.json` | `backend/app/services/affective_engine.py` ingests `AffectiveFramePayload` (heuristic closed-loop only; does not run Candidate B) |

---

## 3. Artifact Inventory & SHA-256 Checksum Verification

| Artifact | Path | Size (bytes) | SHA-256 | Status |
|---|---|---|---|---|
| Browser Candidate B ONNX | `frontend/public/models/candidate_b_g_raw.onnx` | 898,839 | `9403d179140ddc135615006cb512d2457275c05ffbd1d61fc81ad6d6af132d4c` | `MATCH` |
| Recovery Package ONNX | `ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/export_recovery/packages/G-Raw/model.onnx` | 898,839 | `9403d179140ddc135615006cb512d2457275c05ffbd1d61fc81ad6d6af132d4c` | `MATCH` |
| Browser Candidate B Config | `frontend/public/models/candidate_b_g_raw_config.json` | 55,953 | `18ce871919c68197dd98add3e87f1a8379f01e608b8d9dbbfea234acf912fef` | `MATCH` |
| Dual AffectNet ONNX | `frontend/public/models/affectnet_enet_b0_dual.onnx` | 16,127,841 | `aef149e3a2c3407bef2a6b8a4b95b2bef87e251b378115f7e746bb29164ea054` | `MATCH` |
| Fallback AffectNet ONNX | `frontend/public/models/affectnet_enet_b0.onnx` | 16,130,071 | `23cafa0f1d488bd959316205e24aa0d49c230ed699141019aad94731a89d83a5` | `MATCH` (Fallback only) |
| Original Fold Scaler NPZ | `ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/scalers/G-Raw__outer0__inner0.npz` | 35,322 | `f39c67f1e2513cb9053fd0253e3f7db102e6faf8608759989db27bf9b5702e4` | `MATCH` (values) |
| Exported Package Scaler NPZ | `ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/export_recovery/packages/G-Raw/scaler.npz` | 11,350 | `674abc7f1285e152143a85447b7ece713f6deca8e3e53f01b5d9f85d0ae6ea86` | `MATCH` (values) |

---

## 4. 12-Feature Kinematic Extraction Parity Audit

Python feature order (`ml/experiments/candidate_c_temporal_gru/data/feature_schema.json:6-19`):  
`["ear", "delta_ear", "mar", "delta_mar", "gaze_offset", "delta_gaze_offset", "yaw", "pitch", "roll", "v_head", "face_present", "face_loss_dur"]`  
Browser feature order (`candidateBService.ts:17-30`, `candidate_b_g_raw_config.json`):  
`["ear", "delta_ear", "mar", "delta_mar", "gaze_offset", "delta_gaze", "yaw", "pitch", "roll", "v_head", "face_pres", "face_loss_dur"]`

| # | Feature | Python (`daisee_sequences_50x12.npz` / `daisee_rich_feature_extraction_v2.py`) | Browser (`visionEngine.ts` + `attentionMonitor.ts` + `candidateBService.ts`) | Status |
|---|---|---|---|---|
| 0 | `ear` | Mean of L/R EAR using `[33,160,158,133,153,144]` & `[362,385,387,263,373,380]`, unsmoothed (`mean=0.3686`) | `attentionMonitor.ts:790-822` uses `[159,145,158,144,33,133]` & `[386,374,385,373,362,263]`, EMA `alpha=0.20`, rounded to 3 decimals | `PARTIAL` |
| 1 | `delta_ear` | `ear[t] - ear[t-1]`, `0.0` at `t=0` | `ear - tracker.prevEar` (`candidateBService.ts:165`), `0` when `!hasPrev` | `MATCH` (formula) |
| 2 | `mar` | `(v1+v2+v3)/(2*h)` on `[13,14,82,87,312,317,61,291]` (`L259-272`), unsmoothed (`mean=0.0591`) | Same landmark formula (`attentionMonitor.ts:883-904`), EMA `alpha=0.20`, rounded to 3 decimals | `PARTIAL` |
| 3 | `delta_mar` | `mar[t] - mar[t-1]`, `0.0` at `t=0` | `mar - tracker.prevMar` (`candidateBService.ts:166`) | `MATCH` (formula) |
| 4 | `gaze_offset` | `clip(hypot(gaze_h, gaze_v), 0, 1.414)` from L/R iris centers (`L275-317`, `mean=0.1562`) | `visionEngine.ts:542` passes `debug.gazeScore` -> `candidateBService.ts:146` computes `Math.max(0, 1 - gazeScore)` (`0.0` when centered) | `MISMATCH` |
| 5 | `delta_gaze` | `gaze_offset[t] - gaze_offset[t-1]` | `gazeOffset - tracker.prevGazeOffset` (`candidateBService.ts:167`), inherits `gaze_offset` mismatch | `MISMATCH` |
| 6 | `yaw` | `solvePnP` + `Rodrigues` degrees `[-90, 90]` (`L320-385`, `mean=1.90°`) | 2D heuristic `(noseHorizOffset / eyeDist) * 110` degrees (`attentionMonitor.ts:842`), EMA + `Math.round` | `PARTIAL` |
| 7 | `pitch` | `solvePnP` + `Rodrigues` degrees `[-90, 90]`, frontal `mean=67.94°`, `std=4.75°` | 2D heuristic `(noseVertRatio - 0.4) * 120` degrees (`attentionMonitor.ts:846`), frontal `~0°`, EMA + `Math.round` (`-14.3σ` shift) | `MISMATCH` |
| 8 | `roll` | `solvePnP` + `Rodrigues` degrees `[-90, 90]` (`mean=-1.43°`) | `atan2(dy, dx) * 180 / PI` degrees (`attentionMonitor.ts:839`), EMA + `Math.round` | `PARTIAL` |
| 9 | `v_head` | Per-step L2 delta `||Δ(yaw, pitch, roll)||_2` (no `/dt`, verified `max_diff=3.49e-6`) | `sqrt(dYaw^2 + dPitch^2 + dRoll^2) / dtSec` (`candidateBService.ts:171`), **5x larger** at 5 Hz (`dtSec=0.2`) | `MISMATCH` |
| 10 | `face_pres` | `1.0` when detected, `0.0` when missing | `1` when `faceDetected`, `0` when `!faceDetected` (`candidateBService.ts:129, 193`) | `MATCH` |
| 11 | `face_loss_dur` | `0.0` when detected; increments by `0.2s` per missing frame (`0.2..4.0`) | `0` when detected; `(now - tracker.lastFaceSeenMs) / 1000` (`candidateBService.ts:128, 130, 194`) | `MATCH` |

**Sampling Rate, Missing-Frame Defaults, & NaN/Inf Handling:**
- **Sampling rate:** Both use `5.0 Hz` (`200 ms` stride; `feature_schema.json:3-4`, `candidateBService.ts:91, 339-341`, `visionEngine.ts:521`). `MATCH`.
- **Missing-frame defaults:** When `faceDetected === false`, `extractMediaPipeKinematicFeatures` sets `out[10]=0`, `out[11]=faceLossDurSec`, all others `0`, and `pushFrame` sets `valid=false` and zero-fills `embCopy` and `mpCopy` (`candidateBService.ts:350-366`), with `mask=0`. Python `daisee_sequences_50x12.npz` sets `gaze_offset=1.0` on missing raw frames, but `run_milestone5b.py:149` zeroes all `~mask` entries before model input. `MATCH` (post-masking).
- **NaN/Inf handling:** `candidateBService.ts:356, 364` sanitizes non-finite values with `Number.isFinite(v) ? v : 0`. `MATCH`.

---

## 5. EfficientNet-B0 Visual Embedding Parity Audit

| Property | Python (`run_full_extraction.py`) | Browser (`affectNetService.ts`) | Status |
|---|---|---|---|
| **Backbone & Weights** | `tf_efficientnet_b0.ns_jft_in1k`, `enet_b0_8_va_mtl.pt` (`pre_logits=True`) | `affectnet_enet_b0_dual.onnx` (opset 17, inputs: `['input']`, outputs: `['logits', 'embedding']`) | `MATCH` |
| **Input Shape & Dtype** | `[N, 3, 224, 224]` `float32` (NCHW) | `[1, 3, 224, 224]` `float32` (NCHW, `affectNetService.ts:271`) | `MATCH` |
| **Color Space** | RGB (`cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)`, `L98`) | RGBA canvas `getImageData` -> R, G, B planes (`L260-268`) | `MATCH` |
| **Landmark Crop** | Rectangular `min/max` of 478 landmarks + `20%` margin per axis (`L103-114`) | Square crop `side = max(boxW, boxH) * 1.25` (`L227-232`) | `PARTIAL` |
| **Resize / Interpolation** | `cv2.resize(..., (224, 224), interpolation=cv2.INTER_LINEAR)` (`L116`) | `offscreenCtx.drawImage(..., 0, 0, 224, 224)` (`L237-247`) | `MATCH` |
| **Normalization** | `(px / 255.0 - mean) / std`, `mean=[0.485,0.456,0.406]`, `std=[0.229,0.224,0.225]` | Identical constants & formula (`L83-84, 261-268`) | `MATCH` |
| **Embedding Dim & Dtype** | `1280`, stored as `float16` in NPZ, cast to `float32` in training/export | `1280` `Float32Array` (`L378-380`) | `MATCH` |

---

## 6. Temporal Sequence, Padding, & Masking Parity Audit

- **Sequence Length & Batch Dim:** Fixed `50` steps, dynamic `batch` axis in ONNX (`['batch', 50, 1280]`, `['batch', 50, 12]`, `['batch', 50]`), browser feeds `batch=1` (`candidateBService.ts:431-433`). `MATCH`.
- **Historical `0.013019` BiGRU Divergence Resolution:** `MultimodalMaskedPaddedBiGRU` previously diverged by `0.013019` for `L < 50` because `nn.GRU` integrated reverse-direction biases (`max |bias_hh_l0_reverse| = 0.2180`) over padded timesteps. `export_model.py:26-86` (`MultimodalExportBiGRU`) fixes this using explicit `_gru_cell_step` + `torch.where(m_t, h_next, h_prev)`, matching `MultimodalPackedBiGRU` to `1.192e-7` (verified). `MATCH`.
- **Left-Aligned (Python) vs Right-Aligned (Browser) Padding:** Python compacts valid frames to `0..L-1`; browser (`candidateBService.ts:403`) right-aligns recent frames to `50-count..49` and leaves `false` holes for dropped frames. Because `MultimodalExportBiGRU` skips state updates and pooling whenever `mask == False`, **both layouts are mathematically invariant** (`max_diff = 0.000e+00` verified in `scratch/phase4_parity_audit.py`). `MATCH`.
- **Zero-Valid-Frame (`L=0`) Behavior:** `candidateBService.ts:468-486` blocks `validFrames < 10` with `INSUFFICIENT_DATA` before ONNX execution. Direct `L=0` ONNX execution also produces finite logits (`[-0.02113, -0.14174]`) via `.clamp(min=1.0)`. `MATCH`.

---

## 7. Normalization, StandardScaler, & Tensor Interface Parity Audit

- **Scaler Values:** `candidate_b_g_raw_config.json` (`eff_mean`, `eff_scale`, `mp_mean`, `mp_scale`) compared against `G-Raw__outer0__inner0.npz` and `export_recovery/packages/G-Raw/scaler.npz`: **`0.000e+00` max abs diff** across all 4 arrays (`1280`, `1280`, `12`, `12`). `MATCH`.
- **Scaling & Mask Zeroing:** `(x - mean) / scale` with zero-fill on `~mask` (`run_milestone5b.py:148-149` vs `candidateBService.ts:410-427`). `MATCH`.
- **Concatenation & Tensor Names:** Inputs `xa` (`float32`), `xb` (`float32`), `mask` (`bool` / `Uint8Array`); `eff_proj(xa)` (`64-d`) + `mp_proj(xb)` (`32-d`) concatenated inside ONNX graph (`96-d`). `MATCH`.

---

## 8. ONNX Graph & Postprocessing / Calibration Parity Audit

- **Model Status & Task:** `model_status = "RESEARCH_CANDIDATE"`, `task = "binary_boredom"`, `causal_l2 = false`. `MATCH`.
- **Calibration Constants:** `platt_coef = 0.38445019721984863`, `platt_intercept = -0.6974683403968811`, `threshold = 0.26` match `calibration.json` identically. `MATCH`.
- **Logit Ordering & Platt Math:** `z = platt_coef * (logit1 - logit0) + platt_intercept`, `p1 = 1 / (1 + exp(-z))`, `is_positive = p1 >= 0.26` (`verify_ort_parity.py:39-41` vs `candidateBService.ts:512-524`). `MATCH`.
- **Insufficient-Data Handling:** `validFrames < 10` returns `status: 'INSUFFICIENT_DATA'`, `probability: null`, `confidence: 0`. `MATCH`.

---

## 9. End-to-End Numerical Parity Results

| Comparison | Test Suite | Max Abs Logit Err | Max Abs Prob Err | Class Agreement |
|---|---|---|---|---|
| PyTorch `MultimodalPackedBiGRU` vs `MultimodalExportBiGRU` | `L=50`, `L=15` | `1.192e-07` | — | `100%` |
| `MultimodalExportBiGRU` Left-Pad vs Right-Pad (Browser) | `L=15` (`0..14` vs `35..49`) | `0.000e+00` | `0.000e+00` | `100%` |
| PyTorch `MultimodalPackedBiGRU` vs `onnxruntime` CPU (`ort_verification_summary.json`) | `outer0` (`N=699`) + synthetic (`N=6`) | `9.537e-07` | `1.192e-07` | `100%` |
| PyTorch `MultimodalExportBiGRU` vs `onnxruntime-web` WASM (`phase4_parity_audit.test.mjs`) | 5 cases (`L=50, 15-L, 15-R, 10-sparse, 0`) | `< 1.0e-05` | `< 1.0e-06` | `100%` |

---

## 10. Isolated Parity Test Suite & Execution Evidence

1. **`scratch/phase4_parity_audit.py`** — Executed with `backend\.venv_new\Scripts\python.exe`: **7/7 checks PASSED** (ONNX SHA-256, scaler exact float32 parity, Packed vs Export BiGRU, left-pad vs right-pad invariance, `L=0` finite logits, `v_head` formula verification, reference vector export).
2. **`frontend/tests/phase4_parity_audit.test.mjs`** — Executed with `node --test tests\phase4_parity_audit.test.mjs` in `frontend/`: **4/4 tests PASSED** (config schema & feature ordering, StandardScaler + NaN/Inf + missing-frame masking, calibration math + `INSUFFICIENT_DATA` guard, end-to-end `onnxruntime-web` WASM inference parity against PyTorch reference vectors).

---

## 11. Consolidated Findings Register

| ID | Area | Finding | Classification |
|---|---|---|---|
| F-01 | Kinematics | `pitch` baseline mismatch: Python `solvePnP` `mean=67.94°` vs browser 2D heuristic `~0°` (`-14.3σ` z-score shift) | `MISMATCH` |
| F-02 | Kinematics | `v_head` divisor mismatch: Python `||Δpose||_2` vs browser `||Δpose||_2 / dtSec` (`5x` scale error at 5 Hz) | `MISMATCH` |
| F-03 | Kinematics | `gaze_offset` formula mismatch: Python iris `hypot(h, v)` vs browser `max(0, 1 - gazeScore)` | `MISMATCH` |
| F-04 | Kinematics | Browser EMA smoothing, integer pose rounding, and EAR vertical landmark indices differ from Python | `PARTIAL` |
| F-05 | Visual | Browser face crop uses `1.25 * max(W, H)` square vs Python `±20%` rectangular bbox | `PARTIAL` |
| F-06 | Visual | 224x224 RGB, ImageNet mean/std, NCHW float32, 1280-d embedding output | `MATCH` |
| F-07 | Temporal | `MultimodalExportBiGRU` eliminates `0.013019` bias drift; left-pad vs right-pad invariant (`0.0` diff); `L=0` safe | `MATCH` |
| F-08 | Scalers | `eff_mean`, `eff_scale`, `mp_mean`, `mp_scale` exact `0.0` diff vs `G-Raw__outer0__inner0.npz` | `MATCH` |
| F-09 | ONNX & Calib | `candidate_b_g_raw.onnx` SHA-256 identical; `platt_coef`, `platt_intercept`, `threshold=0.26`, `RESEARCH_CANDIDATE` match | `MATCH` |
| F-10 | E2E Runtime | `onnxruntime-web` WASM inference matches PyTorch reference within `< 1e-5` logits / `< 1e-6` prob | `MATCH` |

---

## 12. Remediation Recommendations & Deployment Gate Status

1. **Fix `v_head` in `candidateBService.ts`:** Remove `/ dtSec` (or match Python's per-step `||Δpose||_2`) if feeding `G-Raw` trained on `daisee_sequences_50x12.npz`.
2. **Fix `gaze_offset` in `visionEngine.ts` / `candidateBService.ts`:** Compute 2D iris `hypot(gaze_h, gaze_v)` from landmarks `[468, 473, 33, 133, 160, 153, 362, 263, 385, 373]` instead of `1 - attentionMonitor.gazeScore`.
3. **Fix `pitch` / `yaw` / `roll` parity:** Either port `solvePnP` (or a calibrated 3D PnP solver) to the browser, or retrain/re-extract Python features using the exact browser 2D pose formula without EMA/integer rounding.
4. **Align face crop & EAR:** Use rectangular `±20%` margin crop in `affectNetService.ts` and unsmoothed raw EAR/MAR in `candidateBService` feature extraction.
5. **Gate Status:** Keep `RESEARCH_CANDIDATE` shadow-only; do **not** promote to intervention decisions until F-01..F-05 are resolved and re-audited.
