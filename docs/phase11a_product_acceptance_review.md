# EduFlow 2.0 — Phase 11A Product Acceptance & Readiness Review

**Date:** 2026-11-28  
**Branch:** `main`  
**Scope:** End-to-end software readiness review across EduFlow 2.0 workflows, remaining security/reliability items, deprecation warnings, test coverage, and external/hardware blockers.

---

## 1. Workflow-by-Workflow Product Status

| Workflow | Status | Verified Implementation & Evidence | Remaining Gaps / Blockers |
|---|---|---|---|
| **Landing & 3D Intro** | **Complete** | `CinematicIntro.tsx`, `LandingPage.tsx`, `KnowledgeCore3D.tsx`, `ThreePageEditorialBook.tsx`, Warm Editorial tokens, `prefers-reduced-motion` + `ESC` skip; verified in Playwright `01-auth-and-rbac.spec.ts`. | Physical mobile/tablet visual spot-check outside headless Chrome optional. |
| **Auth, Roles & Sessions** | **Complete (In-Memory Revocation)** | JWT access/refresh rotation with `jti`/`iat` single-use consumption, `POST /auth/logout`, `/auth/forgot-password` & `/auth/reset-password` (local dev outbox in `.dev_outbox`), `POST /auth/verify-firebase` requiring verified `id_token`, `TeacherRoleGuard`/`AdminRoleGuard`, auth rate limiting (`30/60s`). Verified in `test_phase6_blockers.py`, `test_phase7_backend_reliability.py`, `test_phase9_firebase_security.py`, `test_phase10_token_session_security.py`. | In-memory `jti` revocation resets on restart; `localStorage` JWT storage deferred (migration plan below); live Firebase project verification unexecuted. |
| **Course Management & Video Learning** | **Complete** | `CourseEditorModal.tsx`, `CourseUploadModal.tsx`, `AIVideoCreatorModal.tsx`, `LearningPlayer.tsx`, `resolveMediaUrl()`, metadata-driven `deriveModuleStartOffset()`, `courses.py` + `videos.py` + `ai_video.py` ownership & entitlement guards. Verified in `test_phase10_idor_security.py` & Playwright `02`/`03`. | `app.mount("/media", ...)` serves `/media/uploads/videos` statically without signed-token gating when accessed directly; `opencv_vision.py` remains a legacy server-side placeholder. |
| **Adaptive Assessments & Check-Ins** | **Complete** | `AdaptiveQuizModal.tsx`, `FinalAssessmentPanel.tsx`, server-authoritative timers, proctoring logs, retry approvals, 3-question check-ins, `quizzes.py` & `adaptive.py` entitlement/ownership guards. Verified in `test_adaptive_checkin_stage_a/b.py`, `test_mandatory_final_assessment.py`, `test_phase10_idor_security.py`, and Playwright `02`. | — |
| **AI Tutor & Video Explainer** | **Complete (Fallback Verified)** | `AITutorSidebar.tsx`, `GeminiStudyAssistant.tsx`, `ai_tutor.py`, `explainer.py`, `gemini_service.py`, `rag_service.py` with `CourseSecurityService` entitlement, DB-authoritative context, `max_length` bounds, prompt-injection XML delimiters, rate limiting, and deterministic offline fallback. Verified in `test_phase8_failure_modes.py` & `test_phase10_cors_ai_security.py`. | Live outbound Gemini API call with real quota/latency is **UNVERIFIED / BLOCKED** locally. |
| **Affective Telemetry & Privacy** | **Complete (Hardware Unverified)** | 100% client-side MediaPipe Face Mesh (`WebcamMonitor.tsx`, `visionEngine.ts`), zero raw frame/video upload/storage, `INSUFFICIENT_DATA` (`null`/`0.0`) fallback, `affective.py` ownership checks (`intervention-outcome`), Candidate B in `RESEARCH_CANDIDATE` shadow mode. Verified in `test_affectnet_validation.py` (`6/6`), `npm test` (`44/44`), and Playwright `04`. | **Physical USB/integrated webcam** permission, unplug/replug, and multi-face lifecycle **UNVERIFIED / BLOCKED** on real hardware. |
| **Reports & Certificates** | **Complete** | `AnalyticsPage.tsx`, `TeacherDashboard.tsx` (nullish hotspot guard), `CertificateModal.tsx` (real telemetry / `N/A` fallback), `courses.py` 100% completion + final assessment pass gate, `leaderboard` authenticated & PII-minimized. Verified in `test_phase8_failure_modes.py`, `test_phase9_leaderboard_security.py`, and Playwright `02`/`03`. | — |
| **Live Classes (WebRTC / Zoom)** | **Complete (Zoom External Unverified)** | Honest `webrtc` (default) vs `zoom` capability gating (`zoom_service.py`), REST & WebSocket JWT/enrollment/host authorization (`4001`/`4003`), attendance & disconnect cleanup, `StatePanel` + reconnect UI. Verified in `test_phase7_live_classes.py` & `test_phase9_live_class_security.py`, and Playwright `04`. | Live **Zoom S2S OAuth / Meeting SDK** and multi-browser peer-to-peer WebRTC media negotiation **UNVERIFIED / BLOCKED** (no Zoom credentials configured). |
| **Infrastructure & CI** | **Partial** | PostgreSQL `localhost:5432` migration data preservation (`2/2` passed), Alembic head `h8i9j0k1l2m3`, production CORS/docs/secret guards, `scripts/verify_local_acceptance.ps1`. | **Docker/Compose** acceptance **BLOCKED** (`docker` not on PATH); `.github/workflows/ci.yml` not yet created (`T-14`). |

---

## 2. Remaining Security, Session & Deprecation Review

### 2.1 Refresh-Token Revocation & `HttpOnly` Cookie Plan
- **Current State:** `security.py` + `auth_service.py` + `auth.py` enforce single-use refresh rotation (`_REVOKED_REFRESH_JTIS`), `/auth/logout`, and password-reset invalidation (`_REVOKED_USER_BEFORE`) in memory, preserving frontend `api.ts` / `authRefresh.ts` compatibility (`Phase 10 Workstream B`).
- **Limitation:** Process-local memory resets on server restart and does not share state across multiple workers.
- **Migration Plan (Non-Breaking, Phase 11B+):**
  1. Add an Alembic migration creating `refresh_sessions (jti PK, user_id FK, family_id, issued_at, expires_at, revoked_at, replaced_by_jti)` (or Redis TTL store keyed by `jti` + `user_revoked_before:{user_id}`).
  2. Keep `authRefresh.ts` single-flight coalescing unchanged while moving the refresh token into an `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` cookie only when deploying behind HTTPS/same-site reverse proxy, removing `eduflow_refresh_token` from `localStorage`.

### 2.2 Remaining Security Findings (Phase 8 Deferred Items)
- **Medium:** `X-Forwarded-For` trusted-proxy allowlist in `rate_limit.py`; static `/media/uploads/videos` direct access bypassing `/videos/stream/{module_id}` signed tokens; `localStorage` access/refresh token exposure.
- **Low:** `ACCESS_TOKEN_EXPIRE_MINUTES = 1440` (recommend reducing to `15–30` min now that single-flight refresh works); avatar upload magic-byte verification via Pillow; truncating raw user queries in `gemini_service.py` `INFO` logs.

### 2.3 Remaining 185 Backend Deprecation Warnings
From `pytest tests -q` (**316 passed, 185 warnings**):
- **`datetime.datetime.utcnow()`** (~125 warnings): Remaining calls in un-migrated services (`auth_service.py`, `courses.py`, `affective_engine.py`, `intervention_engine.py`, `quiz_generator.py`) and legacy/test fixtures (`test_auth_email_verification.py`, `test_phase6_blockers.py`, `test_phase7_live_classes.py`). Safe to migrate incrementally with `_as_utc()` SQLite normalization.
- **`SAWarning: Can't sort tables for DROP`** (~55 warnings): Circular FK between `proctoring_retry_approvals` and `quiz_attempts` in SQLite `Base.metadata.drop_all()` test teardowns (`test_phase6_blockers.py`, `test_phase7_live_classes.py`, `test_phase9_*.py`). Does not affect Alembic/PostgreSQL production schemas.
- **`StarletteDeprecationWarning`** (`1` warning): `HTTP_422_UNPROCESSABLE_ENTITY` in `backend/app/api/v1/adaptive.py:1512` (replace with `422` or `HTTP_422_UNPROCESSABLE_CONTENT` when Starlette version permits).

---

## 3. Verified Baseline Test Counts (Current)

- **Backend (`pytest tests -q`):** **316 passed, 0 failed** (`185` warnings).
- **ML AffectNet (`test_affectnet_validation.py`):** **6 passed, 0 failed**.
- **Frontend (`npm run build`, `npm run lint`, `npm test`):** **Passed** (`0` TS errors, `0` lint warnings, **44/44** unit tests).
- **Playwright E2E (`npm run test:e2e`):** **13 passed, 0 failed** (with deterministic mocks).
- **ML Stage-2 Validation (`5 × 4 × 3` CV):** **120/120 runs** complete, `374/374` SHA256 hashes verified (`0` mismatches).
