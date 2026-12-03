# EduFlow 2.0 — Browser Real-Time ML Inference Pipeline

## 1. Implemented Models & ONNX Artifacts

| Model | Role | Status | Artifact(s) |
|---|---|---|---|
| **EfficientNet-B0 (AffectNet MTL)** | Per-frame facial expression (8 classes + Valence/Arousal) and 1280-d embedding extraction | Active Shadow Mode | `frontend/public/models/affectnet_enet_b0_dual.onnx` (fallback: `affectnet_enet_b0.onnx`) |
| **Candidate B (`G-Raw` BiGRU)** | Temporal DAiSEE `binary_boredom` classifier over 50-frame (5 Hz) windows | `RESEARCH_CANDIDATE` Shadow Mode | `frontend/public/models/candidate_b_g_raw.onnx`, `frontend/public/models/candidate_b_g_raw_config.json` |
| **Rule-Based Heuristic (`attentionMonitor` + `learnerStateClassifier`)** | Real-time EAR/MAR/gaze/head-pose fusion & 60s sustained-disengagement state | Active Primary / Fallback | `frontend/src/services/attentionMonitor.ts`, `frontend/src/services/learnerStateClassifier.ts` |

- **Note on DAiSEE 4 Dimensions:** Offline Python XGBoost models exist in `ml/experiments/candidate_a_xgboost/`, while the exported browser ONNX temporal model (`candidate_b_g_raw.onnx`) is trained strictly for DAiSEE `binary_boredom`. Engagement, Confusion, and Frustration are not fabricated from `candidate_b_g_raw.onnx`.
- **Stage-2 Promotion Decision:** `G-Raw` remains in `RESEARCH_CANDIDATE` shadow mode (pooled `BAcc = 0.5995 ± 0.0020`, `PR-AUC = 0.3380 ± 0.0112`, `ECE = 0.0248 ± 0.0015`); neither `H2b` nor `H1c` nor Phase-12 `H1c_H3b` passed the Stage-2 promotion bar.

## 2. Browser Execution Path

1. **Webcam & Landmarks:** `ClientVisionEngine` (`frontend/src/services/visionEngine.ts`) acquires `getUserMedia` video locally and runs `@mediapipe/face_mesh@0.4.1633559619` (`478` 3D landmarks). Raw video frames never leave browser memory.
2. **Face Crop & EfficientNet-B0:** `AffectNetService.preprocess()` (`frontend/src/services/affectNetService.ts`) crops the landmark bounding box + 20% margin, resizes to `224×224`, applies ImageNet normalization (`mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`), formats NCHW `[1, 3, 224, 224]`, and runs `affectnet_enet_b0_dual.onnx` (`logits: [1, 10]`, `embedding: [1, 1280]`). Input tensors are disposed in `finally`.
3. **Kinematics & Temporal BiGRU:** `extractMediaPipeKinematicFeatures()` (`frontend/src/services/candidateBService.ts`) computes 12 unsmoothed features (`ear`, `delta_ear`, `mar`, `delta_mar`, `gaze_offset`, `delta_gaze`, `yaw`, `pitch`, `roll`, `v_head`, `face_pres`, `face_loss_dur`), buffers 50 frames at `5 Hz` (`200ms` stride), applies `StandardScaler` + right-aligned zero-padding (`mask: [1, 50]`), runs `candidate_b_g_raw.onnx` (`xa: [1, 50, 1280]`, `xb: [1, 50, 12]`, `mask: [1, 50]`), and applies Platt calibration (`platt_coef = 0.38445019721984863`, `platt_intercept = -0.6974683403968811`, threshold `0.26`).
4. **UI Presentation:** `AffectiveHUD` (`frontend/src/components/vision/AffectiveHUD.tsx`) separates Rule-Based Heuristic telemetry from ML Shadow Inference (ONNX) and displays `Unknown / Insufficient Data` whenever the camera is off or face is lost (`NO_FACE`).

## 3. Running & Testing the Pipeline

- **Frontend ONNX & unit tests:** `cd frontend && npm.cmd test` (`tests/candidate_b_inference.test.mjs`, `src/services/__tests__/affectNetService.test.ts`, `tests/adaptive_checkin.test.mjs`).
- **Playwright ONNX WASM browser test:** `cd frontend && npx.cmd playwright test e2e/06-onnx-wasm-and-login-theme.spec.ts`.
