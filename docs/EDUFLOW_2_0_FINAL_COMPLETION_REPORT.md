# EduFlow 2.0 — Master Product Completion & Final Validation Report

**Date:** 2026-11-29  
**Branch:** `main` (`ahead 1` of `origin/main`, all existing user/experiment work preserved)  
**Overall Readiness Verdict:** **Ready for Local Demonstration with Shadow-Only ML Telemetry.** Not production-ready for autonomous ML-driven interventions.

---

## 1. Final Project Architecture
- **Frontend (`frontend/`):** React + TypeScript + Vite SPA featuring the Warm Editorial theme (`#F4EBDD` canvas, `#FAF6EE`/`#EFE3D0` surfaces, `#E76F45` terracotta, `#253B35` forest charcoal, `#D9A441` saffron, `#1D2421` ink; dark surfaces `#121413`/`#1C1F1D`), 3D landing/knowledge-core visuals, role-based portals (Student, Teacher, Admin), interactive video player, adaptive 3-question check-in modal, AI Tutor sidebar, live-class lobby/classroom, and client-side webcam/ML HUD (`AffectiveHUD.tsx`).
- **Browser-Local ML Pipeline (`frontend/src/services/`):**
  - `visionEngine.ts` (`ClientVisionEngine`): Manages `getUserMedia`, MediaPipe FaceMesh (`maxNumFaces: 1`, `refineLandmarks: true`), tab-visibility pausing (`tabHidden`), track `onended`/`onmute`/`onunmute`, and `devicechange` recovery.
  - `affectNetService.ts`: Runs `affectnet_enet_b0_dual.onnx` via `onnxruntime-web` WASM (`preprocessRgbaToTensor`, `computeFaceCropRect`) producing 8-class expression probabilities, Valence/Arousal, and a `1280`-d embedding.
  - `candidateAService.ts`: Runs `candidate_a_4state_bundle.json` (4 `xgb_weighted_*` `multi:softprob` models on 13 MediaPipe aggregate features).
  - `candidateBService.ts`: Runs `candidate_b_g_raw.onnx` (BiGRU binary boredom shadow model on 50×1280 EffNet + 50×12 MediaPipe kinematics).
  - `candidateCService.ts`: Runs `candidate_c_multimodal_v2_bundle.json` (L2-normalized EffNet `mean+std+delta` PCA-64 + 61 temporal MediaPipe kinematic stats + Balanced L2 LogisticRegression across all 4 DAiSEE states).
- **Backend (`backend/`):** FastAPI + SQLAlchemy + Alembic REST & WebSocket API supporting JWT auth + persistent JTI revocation, role-based access (`STUDENT`, `TEACHER`, `ADMIN`), courses/modules/progress, formal quizzes, isolated 3-question adaptive check-ins (`adaptive_checkin_service.py`), RAG-grounded AI Tutor, live classes, and analytics.

---

## 2. Completed Product Features
- **Student Workflows:** Course discovery, interactive video player, lesson progress persistence, formal quizzes, isolated optional 3-question adaptive check-ins, grounded AI Tutor, Personalization Hub, Cognitive Reports, Digital Library, and Certificates.
- **Teacher Workflows:** Teacher Dashboard KPIs, course creation/editing, module management, affective analytics, and live-class hosting.
- **Admin Workflows:** User management, course oversight, live-class monitoring, system monitoring, and audit logs.
- **Warm Editorial UI:** Verified across desktop, tablet, and mobile viewports with zero horizontal overflow and zero console/page errors (`05-responsive-and-console-audit.spec.ts`, `06-onnx-wasm-and-login-theme.spec.ts`).

---

## 3. ML Candidates, Actual Roles & Promotion Status
| Candidate | Model / Features | Current Role | Promotion Status |
| :--- | :--- | :--- | :--- |
| **Rule-Based Heuristics** | MediaPipe EAR/MAR/Gaze/HeadPose + `attentionMonitor.ts` + `learnerStateClassifier.ts` | **Active Telemetry** | Active (paired with server-side 60s + 2-signal + 300s safeguards) |
| **EfficientNet-B0 (`affectnet_enet_b0_dual.onnx`)** | 8 facial expressions + Valence/Arousal + `1280`-d embedding | **Shadow + Feature Extractor** | Shadow-only (facial expression ≠ learning state) |
| **Candidate A (`candidate_a_4state_bundle.json`)** | 4 × `xgb_weighted` on 13 static MediaPipe features | **Shadow Baseline** | Preserved shadow-only (`calibration_status: UNCALIBRATED_INDEPENDENT`) |
| **Candidate B (`candidate_b_g_raw.onnx`)** | BiGRU on 50×1280 EffNet + 50×12 kinematics | **Shadow (Boredom Binary Only)** | Preserved shadow-only (`RESEARCH_CANDIDATE`) |
| **Candidate C v1 (`candidate_c_multimodal_v1_bundle.json`)** | EffNet `mean+std` PCA-64 + 61 Temporal + Balanced LogReg | **Preserved Shadow Reference** | Preserved on disk |
| **Candidate C v2 (`candidate_c_multimodal_v2_bundle.json`)** | L2-norm EffNet `mean+std+delta` PCA-64 + 61 Temporal + LogReg `C=0.03` | **Primary 4-State Shadow Candidate** | **Shadow-only** (not promoted to autonomous triggers) |

---

## 4. Verified Model Metrics & Evaluation Splits
All evaluations are **subject-disjoint** on DAiSEE (`3,633` clips, `46` unique subjects; `32` train / `7` val / `7` test in held-out split; `46` subjects in 5-fold GroupKFold):

- **5-Fold Subject-Disjoint GroupKFold (`3,633` clips, `46` subjects):**
  - Candidate A (`13` static XGBoost): `4c_bal_acc = 0.2750`, `op_bin_auc = 0.5733`
  - Candidate C v1: `4c_bal_acc = 0.3595`, `macro_f1 = 0.2944`, `op_bin_auc = 0.6445`, `ece = 0.1320`
  - **Candidate C v2a:** `4c_bal_acc = 0.3630`, `macro_f1 = 0.3080`, `op_bin_auc = 0.6469`, `ece = 0.0895` (`-32%` ECE)
  - Candidate C v2c (`0.6 LogReg + 0.4 Reg-XGB` blend): `4c_bal_acc = 0.3504`, `macro_f1 = 0.3172`, `op_bin_auc = 0.6625`, `ece = 0.0648`
  - Candidate C v2d (PyTorch BiGRU): `4c_bal_acc = 0.3332`, `macro_f1 = 0.2849`, `op_bin_auc = 0.6304` (overfit on 32–37 train subjects)
- **Untouched Held-Out 7-Subject Test (`495` clips):**
  - Candidate C v1: `bal_acc = 0.3191`, `macro_f1 = 0.2947`
  - **Candidate C v2a:** `bal_acc = 0.3188`, **`macro_f1 = 0.3069`**, lower ECE on all 4 dimensions (`Engagement 0.0525`, `Boredom 0.0332`, `Confusion 0.0798`, `Frustration 0.1254`).

---

## 5. Real Webcam-to-Inference Integration Evidence
- **Runtime Chain:** `ClientVisionEngine` (`getUserMedia` → MediaPipe `FaceMesh` → `processFrameLandmarks`) → `AffectNetService.preprocessFrame` / `preprocessRgbaToTensor` → `affectnet_enet_b0_dual.onnx` (`1280`-d embedding) → `candidateBHelpers.extractMediaPipeKinematicFeatures` → `CandidateCService.pushFrame` / `inferWindow` → `AffectiveContext` → `AffectiveHUD`.
- **Edge Cases & Privacy:**
  - `NO_FACE`, `INSUFFICIENT_DATA`, `CAMERA_OFF`, `UNINITIALIZED`, `INITIALIZING`, `ERROR` all map to explicit non-punitive states (never `0` engagement).
  - `maxNumFaces: 1` handles multi-face frames safely via `multiFaceLandmarks[0]`; `tabHidden` pauses frame processing; `stop()`/`dispose()` release tracks, MediaPipe, and ONNX sessions.
  - Zero raw webcam frames, crops, or biometric images are transmitted to the backend.
- **Physical Webcam Limitation:** Host OpenCV probe (`cv2.VideoCapture(0)`) confirmed a physical camera exists (`opened: True, frame: True`), and automated Playwright E2E verified all browser flows, ONNX WASM loading, and bundle inference (`24 passed`). However, **interactive manual testing with a human subject in front of the physical camera was not executed by the agent** (requires user browser camera permission grant).

---

## 6. Adaptive-Learning Safeguards Verification
Verified in `backend/app/services/adaptive_checkin_service.py` and `frontend/tests/adaptive_checkin.test.mjs`:
- `SUSTAINED_EVIDENCE_SECONDS = 60.0` (server wall-clock accumulation)
- `PROVISIONAL_CONFIDENCE_THRESHOLD = 0.75`
- `COOLDOWN_SECONDS = 300`
- `MAX_STEP_SECONDS = 15.0` (`EVIDENCE_WINDOW_SECONDS = 300`)
- Exactly `3` non-blocking optional check-in questions (isolated from formal `/quizzes/submit` mastery/grades)
- Two independent server-persisted signals required; Candidate A/B/C shadow outputs cannot bypass or trigger check-ins.

---

## 7. Student, Teacher & Admin Workflow Results
All 8 Playwright E2E specs (`01` through `08`) passed in `52.9s` (`24/24` tests), covering auth/RBAC, course learning, adaptive quiz, AI tutor, personalization hub, cognitive reports, certificates, teacher course creation & analytics, admin user/course/live-class/monitoring/audit views, live-class lobby & webcam permission-denied/unavailable/toggle flows, responsive layout, Warm Editorial login theme, ONNX WASM loading, and ML HUD separation.

---

## 8. Exact Test Commands & Outcomes
| Suite | Command | Outcome |
| :--- | :--- | :--- |
| **Frontend Unit & Parity** | `Set-Location frontend; npm.cmd test` | **Passed:** `53/53` (`45` `.test.mjs` including `candidate_a_inference.test.mjs` & `candidate_c_inference.test.mjs` + `8` `affectNetService.test.ts`) |
| **ESLint** | `Set-Location frontend; npm.cmd run lint` | **Passed:** `0` errors, `0` warnings |
| **TypeScript + Vite Build** | `Set-Location frontend; npm.cmd run build` | **Passed:** `tsc && vite build` (`20.01s`) |
| **Playwright Full E2E** | `Set-Location frontend; npx.cmd playwright test` | **Passed:** `24/24` across all 8 specs (`52.9s`) |
| **Backend Pytest (Full Suite)** | `Set-Location backend; .\.venv_new\Scripts\python.exe -m pytest -q` | **494 passed, 1 failed** (`169.40s`): `tests/test_phase11_persistent_jti.py::test_concurrent_refresh_allows_only_single_winner_with_db` hit SQLite concurrency contention during full-suite run |
| **Backend JTI Concurrency (Isolated)** | `Set-Location backend; .\.venv_new\Scripts\python.exe -m pytest tests/test_phase11_persistent_jti.py -k test_concurrent_refresh_allows_only_single_winner_with_db` | **Passed:** `1/1` (`3.92s`) |

---

## 9. Known Limitations & Unresolved Items
1. **ML Generalization Ceiling:** Candidate C v2 (`0.3630` 5-fold 4-class balanced accuracy, `0.6469` operational binary AUC) is trained on only `46` DAiSEE subjects (`3,633` clips) with severe minority-class scarcity (`Frustration >= 2` is `3.55%`). It is **not** accurate or calibrated enough for autonomous interventions.
2. **External Dataset Access Gates:** Remaining `5,292` DAiSEE clips (`66` subjects) and `EngageNet` (`127` subjects) require manual academic agreement/author approval.
3. **SQLite Concurrency in Full Backend Run:** `test_concurrent_refresh_allows_only_single_winner_with_db` failed once under full-suite SQLite lock contention (`494 passed, 1 failed`), passing when run standalone (`1 passed`). Production PostgreSQL row-level locking avoids SQLite file locks.
4. **Live Physical-Camera Human Session:** Automated tests mocked webcam unavailability/permissions; interactive human-in-front-of-webcam verification remains a manual checklist item.

---

## 10. Required Manual Setup & Local Run Instructions
1. **Backend:**
   ```powershell
   Set-Location backend
   .\.venv_new\Scripts\uvicorn.exe main:app --host 127.0.0.1 --port 8000
   ```
   *(Configure `.env` / PostgreSQL and `GEMINI_API_KEY` if testing live LLM/DB features outside SQLite.)*
2. **Frontend (Production Preview):**
   ```powershell
   Set-Location frontend
   npm.cmd run build
   npm.cmd run preview -- --host 127.0.0.1 --port 4173
   ```
3. **Manual Physical-Webcam Verification:** Open `http://127.0.0.1:4173`, sign in as a student, open a course's Interactive Video Player, grant webcam permission, expand **Telemetry**, and confirm live updates for `Rule-Based`, `Candidate A`, `EfficientNet-B0`, `Candidate B`, and `Candidate C (Multimodal Fusion Shadow)`.
