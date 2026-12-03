# EduFlow 2.0 — Phase 5A: Python-to-Browser Inference Parity Corrections Report

**Date:** 2026-11-28  
**Workstream:** A — Phase 5A (Correct Python-to-Browser Inference Parity)  
**Target Model:** Candidate B (`G-Raw`, `candidate_b_g_raw`, `binary_boredom`, `RESEARCH_CANDIDATE` shadow mode)  

---

## 1. Executive Summary

Phase 5A resolved all five upstream feature-extraction and preprocessing mismatches identified in the [Phase 4 Inference Parity Audit](../../ml/reports/phase4_browser_inference_parity_audit.md) (`F-01` through `F-05`) without modifying any ML training artifacts, checkpoints, scalers, ONNX models, `candidate_b_g_raw_config.json`, thresholds (`0.26`), Platt coefficients, or `RESEARCH_CANDIDATE` shadow-only safeguards.

All browser fixes were implemented in the client-side feature extraction and preprocessing layer (`candidateBService.ts`, `attentionMonitor.ts`, `visionEngine.ts`, `affectNetService.ts`), while preserving the operational heuristic attention/closed-loop controller (`attentionMonitor.getSmoothedPose()` and `closedLoopController.ts`).

---

## 2. Mismatches, Root Causes, and Corrections

| ID | Feature / Stage | Root Cause in Browser | Correction Implemented | Verification |
|---|---|---|---|---|
| **F-01** | `pitch` (and `yaw`, `roll`) | `attentionMonitor.ts` used a 2D heuristic (`(noseVertRatio - 0.4) * 120`, frontal `~0°`), whereas Python `daisee_rich_feature_extraction_v2.py:320-385` uses `cv2.solvePnP(..., SOLVEPNP_ITERATIVE)` with Y-up 3D model points + `cv2.Rodrigues` + `abs(pitch) > 90` flip disambiguation, producing frontal `pitch` `mean = 67.94°` (`std = 4.75°`) in `daisee_sequences_50x12.npz`. | Added `estimateSolvePnPHeadPose()` in `candidateBService.ts` (and exposed `AttentionMonitorService.calculateSolvePnPHeadPose()` in `attentionMonitor.ts`) implementing a 6-point Levenberg-Marquardt PnP solver with identical 3D model points, camera matrix (`fx=fy=w`, `cx=w/2`, `cy=h/2`), extrinsic guess (`rvec=[0,0,0]`, `tvec=[0,0,w]`), Rodrigues rotation, Euler extraction, and `[-90, 90]` clamping. `visionEngine.ts` now feeds raw landmarks + frame dimensions into `extractMediaPipeKinematicFeatures()`. | Synthetic 3D-to-2D frontal, yaw-right, pitch-down, pitch-up, and roll-cw vectors match Python `cv2.solvePnP` within `< 0.05°`. |
| **F-02** | `v_head` | `candidateBService.ts:171` divided `||Δ(yaw, pitch, roll)||_2` by `dtSec` (`0.2s` at 5 Hz), inflating `v_head` by `5x` compared to `daisee_sequences_50x12.npz` (`mean = 0.5416`). | Removed `/ dtSec` from `extractMediaPipeKinematicFeatures()` so `v_head = Math.sqrt(dYaw*dYaw + dPitch*dPitch + dRoll*dRoll)` per 5 Hz (`200 ms`) step, matching Python. | Verified `||(3, 4, 0)||_2 = 5.0` at both `200 ms` and `400 ms` strides. |
| **F-03** | `gaze_offset` & `delta_gaze` | `visionEngine.ts:542` passed `attentionMonitor.getDebugInfo().gazeScore` (`1.0` when centered) and `candidateBService.ts:146` computed `Math.max(0, 1 - gazeScore)` (`0.0` when centered), bypassing iris landmark geometry (`mean = 0.1562` in Python). | Added `computeRawGazeOffset(landmarks)` in `candidateBService.ts` matching `daisee_rich_feature_extraction_v2.py:275-317`: `clip(hypot(gaze_h, gaze_v), 0, 1.414)` from iris centers `[468, 473]` and eye corners/lids `[33, 133, 160, 153, 362, 263, 385, 373]`. Safely returns `0.0` when `< 474` landmarks or non-finite coordinates are present. `visionEngine.ts` passes `landmarks` directly. | Verified `0.0` on centered iris, exact `hypot(gaze_h, gaze_v)` on deflected iris, and `0.0` on short/NaN landmark arrays. |
| **F-04** | `ear`, `mar`, EMA smoothing, integer rounding | `attentionMonitor.ts` applied EMA (`alpha = 0.20`), `Math.round` on pose, `toFixed(3)` on MAR, and slightly different EAR indices (`[159,145,158,144]` vs Python's `[160,158,153,144]`). | Added `computeRawEAR()` and `computeRawMAR()` in `candidateBService.ts` using Python's exact landmark indices (`[33,160,158,133,153,144]` & `[362,385,387,263,373,380]` for EAR; `[13,14,82,87,312,317,61,291]` for MAR) without EMA or rounding. | Verified unsmoothed raw EAR (`0.40`) and MAR (`0.1125`) outputs match Python formulas. |
| **F-05** | EfficientNet-B0 face crop | `affectNetService.ts:227-232` forced a square crop `1.25 * max(boxW, boxH)` around the bounding box center. | Added `computeFaceCropRect(landmarks, videoW, videoH)` in `affectNetService.ts` matching `run_full_extraction.py:103-114`: rectangular `min/max` landmark bounding box in pixel space (`Math.trunc`) with `±20%` margin per axis (`mw = trunc(w*0.2)`, `mh = trunc(h*0.2)`), clamped to `[0, videoW] x [0, videoH]`, resized bilinearly (`imageSmoothingEnabled = true`) to `224x224`. | Verified exact pixel crop coordinates on interior and frame-edge bounding boxes. |

---

## 3. Intentional Retained Differences vs Fixed Differences

- **Retained (Intentional) in `attentionMonitor.ts`:**
  - `attentionMonitor.calculateHeadPose()`, `getSmoothedPose()` (2D heuristic with `~0°` frontal pitch, EMA `alpha=0.20`, and `Math.round()`), and `attentionMonitor`'s calibrated EAR (`[159, 145, 158, 144]`) are **intentionally preserved** so `ClosedLoopController` thresholds (`HEAD_PITCH_DOWN_THRESHOLD_DEG = 13`, `HEAD_PITCH_UP_THRESHOLD_DEG = 18`) and the UI attention score remain unaffected.
  - `extractMediaPipeKinematicFeatures()` retains `gazeScore` / `pose` / `ear` / `mar` fallbacks **only** when `landmarks` are omitted (supporting legacy unit-test inputs), while live `visionEngine.ts` frames always supply `landmarks`, `frameWidth`, and `frameHeight`.
- **Fixed for Candidate B:**
  - Unsmoothed, unrounded raw `ear`, `mar`, `gaze_offset`, `solvePnP` `yaw`/`pitch`/`roll`, un-divided `v_head`, and rectangular `±20%` face crop for EfficientNet-B0 embeddings.
- **Verified Unchanged:**
  - NaN/Inf sanitization (`Number.isFinite(v) ? v : 0`), missing-face masking (`face_pres = 0`, `valid = false`, `mask = 0`), `INSUFFICIENT_DATA` (`validFrames < 10`), StandardScaler parameters, Platt calibration, `threshold = 0.26`, and `RESEARCH_CANDIDATE` shadow-only status.

---

## 4. Files Changed

- `frontend/src/services/candidateBService.ts`
- `frontend/src/services/attentionMonitor.ts`
- `frontend/src/services/visionEngine.ts`
- `frontend/src/services/affectNetService.ts`
- `frontend/tests/phase5a_parity_corrections.test.mjs` (new)
- `ml/reports/phase5a_inference_parity_corrections.md` (new)

---

## 5. Verification Results (Before vs After)

### Before Phase 5A
- `pitch` frontal baseline: `~0°` (browser 2D heuristic) vs `67.94°` (Python `solvePnP`) -> `-14.3σ` z-score shift.
- `v_head`: `5x` inflated at 5 Hz (`/ 0.2s`).
- `gaze_offset`: `0.0` centered (`1 - gazeScore`) vs `hypot(gaze_h, gaze_v)`.
- Face crop: `1.25 * max(W, H)` square vs rectangular `±20%` margin.

### After Phase 5A (All Checks Run & Passing)
- `npm.cmd run build` (`tsc && vite build`): **PASSED** (exit code `0`).
- `npm.cmd run lint`: **PASSED** (exit code `0`).
- `node --test tests/phase5a_parity_corrections.test.mjs tests/phase4_parity_audit.test.mjs tests/candidate_b_inference.test.mjs tests/webcam_lifecycle_reliability.test.mjs`: **10/10 PASSED** (`phase5a_parity_corrections.test.mjs` verified 5 `solvePnP` poses within `< 0.05°`, `v_head` at 200ms/400ms, `gaze_offset` centered/deflected/missing/NaN, raw EAR/MAR, and rectangular `±20%` face crop).
- `node --experimental-strip-types --test src/services/__tests__/affectNetService.test.ts`: **8/8 PASSED**.

---

## 6. Remaining Limitations

1. **Landmark Detector Implementation:** Python used `mediapipe.tasks.python.vision.FaceLandmarker` (`face_landmarker.task`), whereas the browser uses `@mediapipe/face_mesh@0.4.1633559619`. Minor sub-pixel landmark coordinate differences between the two MediaPipe runtimes cannot be eliminated without switching the browser runtime to `@mediapipe/tasks-vision`.
2. **Canvas Bilinear Resampling vs OpenCV `INTER_LINEAR`:** Browser `CanvasRenderingContext2D.drawImage` uses browser-native bilinear filtering, which may differ at sub-LSB (`±1/255`) rounding boundaries from `cv2.resize(..., INTER_LINEAR)`.
3. **No Live Webcam Recording Harness:** Parity was verified with deterministic synthetic 3D-to-2D landmark vectors, Python `cv2.solvePnP` reference outputs, and ONNX Runtime WASM tests; live webcam end-to-end validation remains subject to real camera lighting/FPS variance.
4. **Deployment Gate:** Candidate B remains `RESEARCH_CANDIDATE` (shadow telemetry only).
