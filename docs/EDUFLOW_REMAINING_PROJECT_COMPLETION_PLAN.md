# EduFlow 2.0 — Remaining Software Project Completion Plan & Audit

**Audit Date:** 2026-11-28 (Final Acceptance Update — Post Parts B–I)  
**Scope:** Software project completion only (explicitly excludes research-paper writing, academic publication, cloud deployment, hosting, and production release).  
**Final Status:** **LOCAL DEMO READY** — See [EDUFLOW_FINAL_COMPLETION_AND_ACCEPTANCE_REPORT.md](../docs/EDUFLOW_FINAL_COMPLETION_AND_ACCEPTANCE_REPORT.md), [integrated_regression_report.md](../docs/final_testing/integrated_regression_report.md), [final_defect_register.md](../docs/final_testing/final_defect_register.md), and [EDUFLOW_FINAL_MANUAL_TEST_CHECKLIST.md](../docs/EDUFLOW_FINAL_MANUAL_TEST_CHECKLIST.md).

## Phase 6–15 Progress Summary (2026-11-28)
- **Completed:** Security remediation (`T-01`–`T-12`, Firebase bypass, leaderboard PII, live-class WS/REST auth, email outbox, IDORs, persistent `jti` revocation), B1 ONNX/WASM Vite dev-server fix, B2 `Login.tsx` Warm Editorial alignment, C3/C5 deprecation & warning cleanup, Part D Student Calendar & Reminders (`j0k1l2m3n4o5`), 4 independent Part E live browser audits (`senior_testing_engineer_report.md`, `student_portal_audit.md`, `teacher_portal_audit.md`, `admin_portal_audit.md`), Part F defect remediation (`DEF-001`–`DEF-008`), and Part G integrated regression (`335` backend tests, `44` frontend unit tests, `20` Playwright E2E tests, `6` ML validation tests, `0` SHA256 mismatches across `M5B`/`Stage-2`/`Phase12_S2`).
- **Completed:** `T-01` (JWT `/auth/refresh` + Axios 401 refresh interceptor + `TeacherRoleGuard`), `T-02` (`teacher.py` course ownership filtering + `live_classes.py` `active_participants_count`), `T-04` (`CertificateModal.tsx` real telemetry + `api.ts` + Warm Editorial theme), `T-05` (`LearningPlayer.tsx` dynamic chapter offset metadata), and `T-09` (Phase 5A browser-to-Python kinematic parity).
- **Partially Completed:** `T-03` (`main.py` `_ensure_dev_schema()` Alembic/production guard), `T-11` (global `ErrorBoundary` in `App.tsx`), and `T-12` (`WebcamMonitor.tsx` Warm Editorial styling).
- **ML Stage-1 Screening (`phase6_stage1_screening_results.md`):** Completed `64/64` controlled runs across `8` variants (`H1a–H1c`, `H2a–H2b`, `H3b–H3d`) on outer folds `{1, 4}`, `seed=42`. `H2b` (`EffNet-Only`, strict gate pass) and `H1c` (`Causal Delta+L2+MP`, conditional pass) are recommended for Stage-2 full `5 × 4 × 3` CV (not yet started).
- **Updated Remaining Completion Estimates (Software Tasks Only):**
  - **Best-Case:** **12 – 15 hours** (~1.5–2 working days)
  - **Realistic:** **19 – 24 hours** (~2.5–3 working days)
  - **Conservative:** **31 – 38 hours** (~4–5 working days)
  *(Excludes ~2–2.5 h CPU compute if ML Stage-2 validation for `H2b` & `H1c` is executed.)*

---

## 1. Executive Baseline & Verified Health Checks

| Check | Command | Verified Result | Notes |
|---|---|---|---|
| **Backend Core Suite** | `.\.venv_new\Scripts\python.exe -m pytest tests -q` (in `backend/`) | **73 passed** (`exit 0`, 25.14s) | 514 deprecation warnings (`datetime.utcnow()`, Pydantic v1 `class Config`, SQLAlchemy `declarative_base()`, FastAPI `@app.on_event`). |
| **Backend Legacy Root Tests** | `pytest test_*.py --collect-only -q` (in `backend/`) | **152 tests collected** (`exit 0`) | Located at `backend/test_*.py` outside `backend/tests/`; not part of the standard `pytest tests` run. |
| **Frontend TypeScript** | `.\node_modules\.bin\tsc.cmd --noEmit` (in `frontend/`) | **0 errors** (`exit 0`) | Clean typecheck. |
| **Frontend ESLint** | `npm run lint` (`--max-warnings 0`, in `frontend/`) | **0 errors, 0 warnings** (`exit 0`) | Clean lint. |
| **Frontend Unit/Parity/Lifecycle** | `node --test tests/adaptive_checkin.test.mjs tests/candidate_b_inference.test.mjs tests/final_assessment_timer.test.mjs tests/proctoring_logic.test.mjs tests/webcam_lifecycle_reliability.test.mjs` | **24/24 passed** (`exit 0`, 5.38s) | `frontend/src/services/__tests__/affectNetService.test.ts` is not wired into `package.json` scripts. |
| **ML AffectNet Validation** | `.\.venv_new\Scripts\python.exe -m pytest ..\ml\tests\test_affectnet_validation.py -q` | **6 passed** (`exit 0`, 12.81s) | Validates AffectNet ONNX export. |
| **Git Working Tree** | `git status` | **100+ modified / untracked files** | Large uncommitted feature & UI/ML refactor wave on `main` (ahead of `origin/main` by 1 commit). |

---

## 2. Complete 22-Area Product Audit

Status legend: **IMPLEMENTED** (verified working + tested), **PARTIAL** (core exists with verified gaps/shortcuts), **BROKEN / MISMATCH** (verified defect or parity mismatch), **UNTESTED / UNVERIFIED** (code exists without automated/hardware verification), **MISSING** (not implemented).

| # | Product Area | Status | Evidence & Verified Implementation | Remaining Gaps / Defects / Risks |
|---|---|---|---|---|
| **1** | **Landing / 3D** | **IMPLEMENTED** (Untested E2E) | `CinematicIntro.tsx`, `LandingPage.tsx`, `KnowledgeCore3D.tsx`, `KnowledgeSphere3D.tsx`, `ThreePageEditorialBook.tsx`, `AnimatedBook.tsx`, `HeroCarousel.tsx`. Warm Editorial & Cinematic Graphite tokens + `prefers-reduced-motion` + `ESC` skip + 5.5s fallback. | No automated browser/Playwright E2E test verifying WebGL fallback, intro handoff (`eduflow:intro-complete`), or mobile rendering. |
| **2** | **Auth / Roles** | **PARTIAL** | `auth.py`, `AuthContext.tsx`, `rbac.py`, `Login.tsx`, `Register.tsx`, `VerifyEmail.tsx`, `VerifyEmailModal.tsx`, `firebaseAuth.ts`. JWT login, registration, email verification (`test_auth_email_verification.py`), `AdminRoleGuard` in `App.tsx`. | **Missing:** `POST /auth/refresh` endpoint and Axios 401 refresh-token interceptor in `api.ts` (`eduflow_refresh_token` is stored in `localStorage` but never used); **Missing:** forgot/reset-password flow; no explicit `TeacherRoleGuard` route wrapper (relies on `DashboardSelector`). |
| **3** | **Teacher / Admin** | **PARTIAL** | `TeacherDashboard.tsx`, `AdminDashboard.tsx`, `AdminUserManagement.tsx`, `AdminTeacherManagement.tsx`, `AdminStudentManagement.tsx`, `AdminCourseManagement.tsx`, `AdminLiveClasses.tsx`, `AdminSystemMonitoring.tsx`, `AdminAuditLogs.tsx`, `AdminSettings.tsx`, `admin.py`, `teacher.py`. | `backend/app/api/v1/teacher.py:20-22` (`GET /teacher/students`) hardcodes `course_id = 1` instead of aggregating across the authenticated teacher's courses. Admin pages lack automated frontend tests. |
| **4** | **Course Editor** | **IMPLEMENTED** (Partial QA) | `CourseEditorModal.tsx` (1,199 lines), `CourseUploadModal.tsx`, `AIVideoCreatorModal.tsx`, `courses.py`, `ai_video.py`, `video_assembly_service.py`. Buffered module editing, drag-drop upload, YouTube/MP4 support, final assessment config, AI video generation. | `video_assembly_service.py` uses Pillow/OpenCV slide synthesis (`arial.ttf` fallback on Linux containers); no automated frontend tests for `CourseEditorModal` or `AIVideoCreatorModal`. |
| **5** | **Video Player** | **PARTIAL** | `LearningPlayer.tsx`, `CourseView.tsx`, `videos.py`, `video_service.py`. Supports MP4, YouTube, module switching, progress updates, AI explainer context, check-in banner. | `LearningPlayer.tsx:68-75` has hardcoded `MODULE_CHAPTER_OFFSETS` for one specific YouTube course (`0..5`), which can mis-seek other multi-module YouTube courses. |
| **6** | **Adaptive Learning** | **IMPLEMENTED** | `AffectiveContext.tsx`, `closedLoopController.ts`, `learnerStateClassifier.ts`, `adaptive.py`, `adaptive_checkin_service.py`, `multimodal_adaptive_service.py`, `learning_path_service.py`, `spaced_revision_service.py`, `adaptive_practice_service.py`. Verified by `test_adaptive_checkin_stage_a/b.py` and `adaptive_checkin.test.mjs`. | Closed-loop decisions still rely on heuristic `learnerStateClassifier.ts` while ML Candidate B runs shadow-only (by design until Milestone 3 + parity fixes pass). |
| **7** | **Webcam Privacy** | **IMPLEMENTED** (Hardware Unverified) | `WebcamMonitor.tsx`, `visionEngine.ts`, `useWebcamFaceMesh.ts`, `useProctoringMonitor.ts`. Client-side MediaPipe only (zero raw frame uploads), `INSUFFICIENT_DATA` (`null` / `0.0` confidence) when offline, track `onended`/`onmute`, `devicechange` recovery. Verified by `webcam_lifecycle_reliability.test.mjs` & `proctoring_logic.test.mjs`. | Physical USB/integrated webcam acceptance (`docs/pre_pilot_hardware_container_acceptance.md` §3) not yet executed on real browser hardware; `WebcamMonitor.tsx` retains legacy dark-navy styling (`#070E1A`, `glass-panel`). |
| **8** | **ML Parity & Experiments** | **BROKEN / MISMATCH** (Research Gate) | `ml/reports/phase4_browser_inference_parity_audit.md` & `next_research_milestone_plan.md` document exact ONNX/scaler/Platt parity (`<1e-5` logits), **but** 3 critical upstream feature mismatches (`F-01` `pitch` solvePnP `67.94°` vs `~0°` `-14.3σ` shift; `F-02` `v_head` `/dtSec` 5× inflation; `F-03` `gaze_offset` `1 - gazeScore` vs iris `hypot`) and 2 partial mismatches (`F-04` EMA/rounding/EAR indices; `F-05` square vs rectangular face crop). Plus Milestone 3 (`G-Delta-Causal`, 5-fold nested CV) is planned but unexecuted, and `opencv_vision.py:32` is a hardcoded placeholder (`ear=0.28`, `attention_score=88.0`). | Must resolve `F-01`–`F-05` parity mismatches (or re-extract/retrain under Milestone 3) before promoting Candidate B from `RESEARCH_CANDIDATE` shadow mode; clean up or deprecate `opencv_vision.py` placeholder. |
| **9** | **Browser ONNX** | **IMPLEMENTED** (Shadow Mode) | `affectNetService.ts`, `candidateBService.ts`, `frontend/public/models/` (`affectnet_enet_b0_dual.onnx`, `affectnet_enet_b0.onnx`, `candidate_b_g_raw.onnx`, `candidate_b_g_raw_config.json`), `frontend/public/wasm/` (`onnxruntime-web` WASM). Verified by `candidate_b_inference.test.mjs` & `phase4_parity_audit.test.mjs`. | `frontend/src/services/__tests__/affectNetService.test.ts` is not included in `package.json` test scripts; `candidateBService.ts` currently receives mismatched kinematic inputs from `visionEngine.ts`/`attentionMonitor.ts` (`F-01`–`F-04`). |
| **10** | **AI Tutor / Gemini** | **IMPLEMENTED** | `AITutorSidebar.tsx`, `GeminiStudyAssistant.tsx`, `ai_tutor.py`, `explainer.py`, `gemini_service.py`, `gemini_key_manager.py`, `rag_service.py`, `ai_tutor_service.py`. Supports Developer API (`AIza...`) & Vertex Express (`AQ....`), multi-key rotation, RAG, offline deterministic fallback. | Live-key integration smoke check (non-mocked Gemini response) depends on runtime `.env` keys; `main.py` has duplicate direct route aliases (`/api/tutor/ask`, `/api/library/ask-gemini`) alongside `/api/v1/...`. |
| **11** | **Quizzes / Assessments** | **IMPLEMENTED** | `AdaptiveQuizModal.tsx`, `FinalAssessmentPanel.tsx`, `FinalAssessmentConfigPanel.tsx`, `FinalAssessmentProctoringReport.tsx`, `quizzes.py`, `courses.py`, `quiz_generator.py`. Server-authoritative time limits, proctoring event logging, retry approval hardening, isolated 3-question check-ins. Verified by `test_mandatory_final_assessment.py`, `test_final_assessment_time_limit.py`, `test_final_assessment_proctoring.py`, `test_gemini_quiz_validation.py`. | No browser E2E test for full timer expiry -> auto-submit -> teacher retry approval -> student retake flow. |
| **12** | **Progress / Reports** | **PARTIAL** | `AnalyticsPage.tsx`, `AdaptiveReportModal.tsx`, `StudentDashboard.tsx`, `StudentAnalyticsTable.tsx`, `PersonalizationHubPage.tsx`, `analytics_service.py`. | `AnalyticsPage.tsx` and `AdaptiveReportModal.tsx` lack automated frontend tests; `teacher.py` student roster endpoint defaults to `course_id=1`. |
| **13** | **Certificates** | **PARTIAL / DEFECT** | `CertificateModal.tsx`, `courses.py` (`claim-certificate`, `certificates/my`). Backend enforces 100% completion + mandatory final assessment pass (`test_mandatory_final_assessment.py`). | `CertificateModal.tsx:19-23` uses raw `fetch('/api/v1/...')` instead of `api` Axios client; lines `116, 120` hardcode `"92.4% Optimal"` Attention Score & `"100% Adaptive"` Recovery instead of real DB metrics; uses legacy dark-navy styling (`#0F172A`). |
| **14** | **Live Classes** | **PARTIAL** | `LiveClassesPage.tsx`, `LiveClassLobby.tsx`, `LiveClassroomView.tsx`, `live_classes.py`, `live_class_service.py`, `main.py` (`/ws/class/{room_id}`). WebSocket signaling, live quizzes, AI query, class reports. | **`ZoomService` (`zoom_service.py`) is a stub** generating random 11-digit Zoom IDs without Zoom API/SDK auth; `build_live_class_response()` (`live_classes.py:100`) hardcodes `active_participants_count=0`; WebRTC multi-peer signaling not tested end-to-end. |
| **15** | **PostgreSQL / Alembic** | **PARTIAL (Tech Debt)** | 13 Alembic migrations (`13ab85ba801a` through `h8i9j0k1l2m3` head), `test_migration_remediation.py` passes. | `backend/main.py:14-40, 196-214` still executes `Base.metadata.create_all(bind=engine)` and raw inline `ALTER TABLE` SQL on every startup, duplicating/bypassing Alembic; `test_migration_data_preservation.py` is outside `backend/tests/`. |
| **16** | **Backend API** | **IMPLEMENTED** (Needs Cleanup) | 13 FastAPI routers under `backend/app/api/v1/`, `/health` & `/api/v1/health`, single-worker guard. | Duplicate route aliases in `main.py` (`/api/online-classes`, `/api/tutor/ask`, `/api/library/ask-gemini`); 514 deprecation warnings (Pydantic v1 `Config`, `datetime.utcnow()`, `@app.on_event("startup")`). |
| **17** | **FE / BE Integration** | **PARTIAL** | `frontend/src/services/api.ts` (814 lines), `vite.config.ts`, `nginx.conf`, `frontend/nginx.conf`. | `CertificateModal.tsx` bypasses `api.ts` with raw `fetch`; `ProfilePage.tsx:195` & `CourseEditorModal.tsx:25` manually strip `/api/v1` from `VITE_API_URL` for media URLs; no 401 token-refresh interceptor; Docker/Nginx integration (`docs/pre_pilot_hardware_container_acceptance.md` §2) unexecuted on host. |
| **18** | **Error / Loading States** | **PARTIAL** | `StatePanel.tsx` implemented and used in 7 core pages (`AdminDashboard`, `AnalyticsPage`, `CourseView`, `ExploreCoursesPage`, `PersonalizationHubPage`, `StudentDashboard`, `TeacherDashboard`). | Remaining pages (`AdminUser/Teacher/Student/Course/LiveClasses/System/Audit/Settings`, `DigitalLibraryPage`, `LeaderboardPage`, `LiveClasses*`, `PlayZonePage`, `ProfilePage`) use inconsistent ad-hoc loading/error UI; no global React ErrorBoundary in `App.tsx`. |
| **19** | **Responsive / A11y** | **PARTIAL** | Mobile sidebar drawer (`App.tsx`, `Sidebar.tsx`), responsive Tailwind classes, `prefers-reduced-motion` on `CinematicIntro` & `LandingPage`. | Only **36** `aria-*` / `role=` attributes across all `.tsx` files; modals (`CertificateModal`, `CourseEditorModal`, `AdaptiveQuizModal`) lack focus-trap / `aria-modal` / `Escape` standardization; no automated a11y (axe) or responsive viewport test suite. |
| **20** | **Security / Privacy** | **IMPLEMENTED** (Hardening Gaps) | `config.py` production validator (blocks default `SECRET_KEY` and DB creds when `ENVIRONMENT=production`), `rbac.py`, `course_security.py`, `no-store` cache headers on `/api/`, client-only webcam processing. | JWT `access_token` + `refresh_token` stored in `localStorage` (XSS exposure vs HttpOnly cookies); `ZoomService` placeholder keys in `config.py`; CORS allows all methods/headers; no rate-limiting middleware on `/auth/login`, `/auth/register`, or `/tutor/ask`. |
| **21** | **Automated Tests / QA** | **PARTIAL** | `backend/tests/` (73 passing), `frontend/tests/` (24 passing), `ml/tests/` (6 passing), `tsc` & `eslint` clean. | 12 legacy `backend/test_*.py` files (152 tests) are orphaned at `backend/` root; `affectNetService.test.ts` is not wired into `npm test`; **zero** Playwright/Cypress browser E2E tests; `.github/workflows/deploy.yml` only—no dedicated PR CI test workflow. |
| **22** | **Setup / Docs** | **IMPLEMENTED** (Needs Sync) | `docs/LOCAL_DEVELOPMENT_AND_ARCHITECTURE.md`, `docs/DESIGN_AND_MOTION_REFERENCES.md`, `docs/pre_pilot_hardware_container_acceptance.md`, `README.md`, `.env.example`, `backend/.env.example`. | Needs sync once remaining tasks (e.g., `npm test` script, `/auth/refresh`, `ZoomService` mode, legacy test consolidation, and `git` commit hygiene) are completed. |

---

## 3. Prioritized Task Inventory, Dependencies & Parallel Execution Map

> **Scope Exclusion:** Research-paper writing, publication, cloud deployment, hosting, and production release are explicitly excluded.

### Group Legend & Shared-File Ownership
- **Parallel Groups:** `P1` (Backend Core & Security), `P2` (Frontend Core & UX), `P3` (ML Parity & Browser ONNX), `P4` (Live Classes & Certificates), `P5` (Testing, CI & Docs).
- **Shared-File Ownership (Avoid Concurrent Edits):**
  - `backend/main.py` → Owned by **T-03** (startup cleanup) & **T-06** (router/lifespan cleanup) — run sequentially.
  - `frontend/src/App.tsx` → Owned by **T-01** (route guards) & **T-11** (ErrorBoundary) — run sequentially.
  - `frontend/src/services/api.ts` → Owned by **T-01** (401 refresh interceptor) & **T-10** (media URL helper) — run sequentially.
  - `frontend/src/services/candidateBService.ts` & `visionEngine.ts` → Owned by **T-07** (kinematic parity fixes).

### Priority 1: Critical Blockers (Must Fix Before Software Sign-Off)

| ID | Task | Group | Deps | Owner / Files | Validation Criteria |
|---|---|---|---|---|---|
| **T-01** | **Implement JWT Refresh & Auth Guards** — **DONE (Phase 6)** | `P1`/`P2` (Seq on `api.ts`, `App.tsx`) | None | `backend/app/api/v1/auth.py`, `backend/app/services/auth_service.py`, `frontend/src/services/api.ts`, `frontend/src/App.tsx` | `POST /auth/refresh` issues new access token from valid refresh token; Axios 401 interceptor refreshes once and retries or logs out cleanly; `TeacherRoleGuard` added for teacher-only routes. Unit tests pass. |
| **T-02** | **Fix `Teacher` Roster & `LiveClass` Participant Count** — **DONE (Phase 6)** | `P1` (Parallel) | None | `backend/app/api/v1/teacher.py`, `backend/app/api/v1/live_classes.py` | `GET /teacher/students` aggregates across all courses owned by `current_user.id` (no hardcoded `course_id=1`); `build_live_class_response()` queries `LiveClassParticipant` `CONNECTED` count instead of hardcoded `0`. |
| **T-03** | **Remove Legacy Startup `ALTER TABLE` / `create_all` Debt** — **PARTIAL (Phase 6 Alembic Guard)** | `P1` (Seq on `main.py`) | None | `backend/main.py` | Remove inline `ALTER TABLE` blocks (lines 16–40, 196–214) and rely on Alembic (`h8i9j0k1l2m3` head) + optional dev-only check; `pytest tests` and `test_migration_remediation.py` pass on fresh DB. |
| **T-04** | **Fix `CertificateModal` Hardcoded Metrics & `api.ts` Integration** — **DONE (Phase 6)** | `P4` (Parallel) | None | `frontend/src/components/student/CertificateModal.tsx`, `backend/app/api/v1/courses.py` | Replace raw `fetch()` with `api` client; replace hardcoded `"92.4% Optimal"` & `"100% Adaptive"` with real telemetry/enrollment summary from backend (or `N/A` if webcam offline); apply Warm Editorial / Cinematic Graphite tokens. |
| **T-05** | **Fix `LearningPlayer` Hardcoded YouTube Chapter Offsets** — **DONE (Phase 6)** | `P2` (Parallel) | None | `frontend/src/components/student/LearningPlayer.tsx`, `backend/app/models/course.py` (optional) | Remove hardcoded `MODULE_CHAPTER_OFFSETS` (`0..5`); only apply start offset when module metadata explicitly specifies a timestamp/chapter offset, preventing wrong seeks on teacher-created courses. |

### Priority 2: High-Priority Functionality

| ID | Task | Group | Deps | Owner / Files | Validation Criteria |
|---|---|---|---|---|---|
| **T-06** | **Live Class Zoom Integration Decision & WebRTC Verification** — **DONE (Phase 7)** | `P4` (Parallel) | None | `backend/app/services/zoom_service.py`, `frontend/src/pages/LiveClassroomView.tsx` | Either integrate real Zoom Server-to-Server OAuth + Meeting SDK signature generation (when credentials configured) or explicitly label/gate built-in WebRTC room mode so random fake Zoom URLs are never presented as real Zoom meetings. |
| **T-07** | **Password Reset / Forgot-Password Flow** — **DONE (Phase 7)** | `P1` (Seq after T-01) | T-01 | `backend/app/api/v1/auth.py`, `backend/app/services/email_service.py`, `frontend/src/pages/Login.tsx` | `POST /auth/forgot-password` + `POST /auth/reset-password` using `EmailService` dev outbox / SMTP; UI modal/page on `/login`; unit test in `backend/tests/`. |
| **T-08** | **Consolidate Duplicate Routes & FastAPI Lifespan** — **DONE (Phase 7)** | `P1` (Seq after T-03) | T-03 | `backend/main.py`, `backend/app/core/config.py`, `backend/app/schemas/*.py` | Migrate `@app.on_event("startup")` to FastAPI `lifespan`, remove/deprecate redundant `/api/*` aliases if unused by frontend, and resolve Pydantic v2 `ConfigDict` / `datetime.now(timezone.utc)` deprecation warnings. |

### Priority 3: ML Completion & Integration (Software Parity Only)

| ID | Task | Group | Deps | Owner / Files | Validation Criteria |
|---|---|---|---|---|---|
| **T-09** | **Fix Browser-to-Python Kinematic Feature Parity (`F-01`–`F-05`)** — **DONE (Phase 5A)** | `P3` (Parallel) | None | `frontend/src/services/candidateBService.ts`, `frontend/src/services/visionEngine.ts`, `frontend/src/services/attentionMonitor.ts`, `frontend/src/services/affectNetService.ts` | Fix `F-02` (`v_head` remove `/dtSec`), `F-03` (`gaze_offset` from iris landmarks), `F-04` (unsmoothed raw EAR/MAR/pose for Candidate B), `F-05` (rectangular `±20%` face crop), and `F-01` (`pitch` 3D PnP alignment or calibrated offset). Re-run `phase4_parity_audit.test.mjs` with updated fixture assertions. |
| **T-10** | **Clean Up `opencv_vision.py` Placeholder & Wire `affectNetService.test.ts`** — **DONE (Phase 7 & Final Pass)** | `P3` (Parallel) | None | `backend/app/services/opencv_vision.py`, `frontend/package.json` | Either implement real MediaPipe/OpenCV landmark calculation in `opencv_vision.py` or mark it explicitly deprecated/unused since vision runs client-side; add `"test"` script to `frontend/package.json` running all 6+ frontend test files. |

### Priority 4: UI/UX, Responsive & Accessibility

| ID | Task | Group | Deps | Owner / Files | Validation Criteria |
|---|---|---|---|---|---|
| **T-11** | **Global ErrorBoundary, Unified `StatePanel` & Media URL Helper** — **DONE (Phase 7)** | `P2` (Seq after T-01) | T-01 | `frontend/src/App.tsx`, `frontend/src/services/api.ts`, 14 remaining `pages/*.tsx` | Add React `ErrorBoundary` around routes; standardize loading/empty/error states with `StatePanel` across Admin/Analytics/Library/Live/PlayZone/Profile pages; extract `resolveMediaUrl()` in `api.ts`. |
| **T-12** | **Theme Consistency (`WebcamMonitor`) & Modal Accessibility (A11y)** — **DONE (Phase 7)** | `P2` (Parallel after T-04) | T-04 | `frontend/src/components/vision/WebcamMonitor.tsx`, modals (`CourseEditorModal`, `AdaptiveQuizModal`, `CertificateModal`), `Navbar.tsx`, `Sidebar.tsx` | Align `WebcamMonitor.tsx` with Warm Editorial / Cinematic Graphite tokens; add `role="dialog"`, `aria-modal="true"`, `Escape` key handler, and focus management to modals; add `aria-label`s to icon-only buttons. |

### Priority 5: Reliability, Security, Testing/QA & Docs

| ID | Task | Group | Deps | Owner / Files | Validation Criteria |
|---|---|---|---|---|---|
| **T-13** | **Auth/AI Rate Limiting & Security Hardening** — **DONE (Core + Proxy/Bucket Hardening; Deferred Items Tracked)** | `P1` (Seq after T-08) | T-08 | `backend/app/core/security.py`, `backend/app/api/v1/auth.py`, `backend/app/api/v1/ai_tutor.py` | Add rate limiting on `/auth/login`, `/auth/register`, `/auth/resend-verification`, and `/tutor/ask`; restrict CORS `allow_methods`/`allow_headers` explicitly in production. *(All Critical/High/core Medium items fixed; deferred items tracked in `EDUFLOW_FINAL_SECURITY_AND_TECHNICAL_DEBT.md`.)* |
| **T-14** | **Consolidate Legacy `backend/test_*.py` & Add GitHub CI Test Workflow** — **DONE (Phase 7 & Master Milestone)** | `P5` (Seq after T-01..T-08) | T-01..T-08 | `backend/tests/`, `.github/workflows/ci.yml` | Verify/triage all 152 tests in `backend/test_*.py` into `backend/tests/` (or separate `legacy` marker), and add `.github/workflows/ci.yml` running `pytest`, `tsc --noEmit`, `eslint`, and `node --test`. |
| **T-15** | **Browser E2E Smoke Suite (Playwright) & Hardware/Container Acceptance** — **PARTIAL (Phase 8 Playwright E2E Passing)** | `P5` (Seq after T-11, T-12) | T-11, T-12 | `frontend/e2e/`, `docs/pre_pilot_hardware_container_acceptance.md` | Automated Playwright smoke tests for Landing -> Login -> CourseView -> Quiz/Check-in -> Certificate; execute isolated Docker/Nginx acceptance (§2) and physical webcam acceptance (§3) on host. |
| **T-16** | **Final Documentation Sync & Git/Backup Hygiene** — **PARTIAL (Phase 8 Docs Synced)** | `P5` (Final) | T-14, T-15 | `README.md`, `docs/LOCAL_DEVELOPMENT_AND_ARCHITECTURE.md`, `*.audit_backup_20261016` / `*.gemini-backup` | Update docs to match final auth, test scripts, and ML shadow-gate status; remove stale `.audit_backup_20261016` / `.gemini-backup` files and commit clean working tree. |

---

## 4. Dependency Graph & Critical Path

```mermaid
flowchart LR
    T01["T-01: JWT Refresh & Guards"] --> T07["T-07: Password Reset"]
    T01 --> T11["T-11: ErrorBoundary & StatePanel"]
    T03["T-03: Remove Startup SQL"] --> T08["T-08: Lifespan & Warnings"]
    T08 --> T13["T-13: Rate Limiting & Security"]
    T04["T-04: Fix CertificateModal"] --> T12["T-12: Theme & Modal A11y"]
    T11 --> T15["T-15: E2E & Hardware Acceptance"]
    T12 --> T15
    T07 --> T14["T-14: Consolidate Tests & CI"]
    T13 --> T14
    T14 --> T16["T-16: Docs Sync & Git Hygiene"]
    T15 --> T16
```

- **Critical Path:** `T-01` → `T-11` → `T-15` → `T-16` (parallelized alongside `T-03` → `T-08` → `T-13` → `T-14`).
- **Parallelizable Tracks:**
  - **Track A (`P1` Backend):** `T-02` ∥ (`T-01` → `T-07`) ∥ (`T-03` → `T-08` → `T-13`)
  - **Track B (`P2` Frontend):** `T-05` ∥ (`T-04` → `T-12`) ∥ `T-11`
  - **Track C (`P3` ML Parity):** `T-09` ∥ `T-10` (independent of backend/UI critical path)
  - **Track D (`P4` Live Classes):** `T-06` (independent until `T-15` E2E)

---

## 5. Evidence-Based Time Estimates

Estimates distinguish **Active Dev/Agent Time** (hands-on coding/test writing), **Wait/Execution Time** (builds, Docker, test runs, hardware setup), and **Human Review/Decision Time** (PR review, Zoom/ML gate decisions, physical webcam check).

| Task ID | Active Dev/Agent | Wait / Run Time | Human Review | Best-Case | Realistic | Conservative |
|---|---:|---:|---:|---:|---:|---:|
| **T-01** JWT Refresh & Role Guards | 2.5 h | 0.25 h | 0.5 h | 2.5 h | 3.25 h | 4.5 h |
| **T-02** Teacher Roster & LiveClass Count | 1.0 h | 0.25 h | 0.25 h | 1.0 h | 1.5 h | 2.0 h |
| **T-03** Remove Startup SQL Debt | 1.5 h | 0.5 h | 0.5 h | 1.5 h | 2.5 h | 4.0 h |
| **T-04** Fix `CertificateModal` | 1.5 h | 0.25 h | 0.25 h | 1.5 h | 2.0 h | 3.0 h |
| **T-05** Fix `LearningPlayer` Offsets | 1.0 h | 0.25 h | 0.25 h | 1.0 h | 1.5 h | 2.0 h |
| **T-06** Zoom Integration / WebRTC Gate | 3.0 h | 0.5 h | 1.0 h | 2.0 h | 4.5 h | 8.0 h |
| **T-07** Forgot/Reset Password Flow | 2.5 h | 0.25 h | 0.5 h | 2.5 h | 3.25 h | 4.5 h |
| **T-08** Lifespan & Deprecation Cleanup | 2.0 h | 0.25 h | 0.25 h | 1.5 h | 2.5 h | 3.5 h |
| **T-09** Browser-Python Kinematic Parity | 4.0 h | 0.5 h | 1.0 h | 3.5 h | 5.5 h | 9.0 h |
| **T-10** `opencv_vision` & `npm test` Wiring | 1.0 h | 0.25 h | 0.25 h | 1.0 h | 1.5 h | 2.0 h |
| **T-11** ErrorBoundary, `StatePanel`, Media Helper | 3.5 h | 0.25 h | 0.5 h | 3.0 h | 4.25 h | 6.0 h |
| **T-12** `WebcamMonitor` Theme & Modal A11y | 3.0 h | 0.25 h | 0.5 h | 2.5 h | 3.75 h | 5.5 h |
| **T-13** Rate Limiting & CORS Hardening | 1.5 h | 0.25 h | 0.5 h | 1.5 h | 2.25 h | 3.5 h |
| **T-14** Legacy Test Consolidation & CI | 3.0 h | 0.75 h | 0.5 h | 3.0 h | 4.25 h | 6.5 h |
| **T-15** E2E Smoke & Docker/Webcam Acceptance | 4.0 h | 1.5 h | 1.5 h | 4.5 h | 7.0 h | 11.0 h |
| **T-16** Docs Sync & Git Commit Hygiene | 1.0 h | 0.25 h | 0.5 h | 1.25 h | 1.75 h | 2.5 h |
| **Subtotal (Remaining Effort Sum after Phase 5A & Phase 6)** | **23.5 h** | **4.75 h** | **6.25 h** | **21.75 h** | **34.5 h** | **52.5 h** |

*(Completed in Phase 5A & Phase 6: `T-01`, `T-02`, `T-04`, `T-05`, `T-09`; partially completed: `T-03` Alembic guard, `T-11` `ErrorBoundary`, `T-12` `WebcamMonitor` theme.)*

## Phase 10 & Phase 11A Update (2026-11-28)
- **Phase 10 Completed:** IDOR remediation (`ai_video.py`, `affective.py`, `videos.py`, `quizzes.py`, `adaptive.py`), in-memory refresh-token `jti` single-use rotation + `/auth/logout` + password-reset revocation, production CORS/docs/`ZOOM_SDK_SECRET` hardening, AI prompt-injection delimiters + entitlement checks, deprecation cleanup (`384 → 185` warnings), and `scripts/verify_local_acceptance.ps1`.
- **ML Stage-2 (`phase7_stage2_validation.md` & `phase11a_failure_analysis.md`) Complete:** `120/120` runs verified (`374/374` SHA256 hashes, `0` mismatches). Both `H2b` and `H1c` failed the strict Stage-2 promotion gate; `G-Raw` remains baseline in `RESEARCH_CANDIDATE` shadow mode. Next controlled experiments (`H1c` threshold/calibration diagnostic + `H1c + H3c/H3d/H3b` Stage-1) designed in `ml/reports/phase11a_next_experiment_plan.md`.
- **Product Acceptance (`phase11a_product_acceptance_review.md`):** Verified `316` backend tests, `44` frontend unit tests, `13` Playwright E2E tests, and `6` ML validation tests passing. Remaining software tasks: `.github/workflows/ci.yml` (`T-14`), `opencv_vision.py` cleanup (`T-10`), remaining `185` warnings, optional Redis/DB `jti` + `/media` video hardening, physical webcam/Docker/live-API acceptance (`T-15`), and git backup cleanup (`T-16`).

### Total Project Completion Scenarios (Updated After Final Antigravity Pass)

All Antigravity-executable software, security, CI, and automated testing tasks are complete. Remaining work consists of the user's manual/hardware/external-credential checklist ([EDUFLOW_FINAL_MANUAL_TEST_CHECKLIST.md](../docs/EDUFLOW_FINAL_MANUAL_TEST_CHECKLIST.md)), optional deferred hardening ([EDUFLOW_FINAL_SECURITY_AND_TECHNICAL_DEBT.md](../docs/EDUFLOW_FINAL_SECURITY_AND_TECHNICAL_DEBT.md)), and git backup cleanup/commit (`T-16`).

| Scenario | Wall-Clock Duration | Breakdown | Assumptions |
|---|---|---|---|
| **Best-Case** | **1 – 2 hours** | User manual checklist (`M-01`–`M-07`) + git commit | Local demo checklist passes first try; production-only Docker/Zoom deferred. |
| **Realistic** | **2.5 – 4 hours** | Full manual checklist (`M-01`–`M-11`) + backup cleanup | Includes Docker/Nginx + live Firebase/Gemini checks on a Docker-enabled host. |
| **Conservative** | **5 – 8 hours** | Full manual checklist + deferred hardening | Includes `HttpOnly` cookie + `/media/uploads/videos` signed-stream migration + remaining `89` warnings. |
