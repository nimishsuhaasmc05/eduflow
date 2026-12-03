# EduFlow 2.0 — Final Security & Technical Debt Register

**Date:** 2026-11-28  
**Branch:** `main`

---

## 1. Security Status Matrix (Phases 8–14)

| Item | Original Severity | Current Status | Evidence / Rationale |
|---|---|---|---|
| `POST /api/v1/auth/verify-firebase` optional `id_token` bypass | **Critical** | **Fixed & Verified** | `id_token` required (`min_length=1`), `verify_firebase_id_token` + `email` + `email_verified` enforced (`test_phase9_firebase_security.py`). |
| `GET /api/v1/live-classes/{class_id}/report` student access / class termination | **Critical** | **Fixed & Verified** | Restricted to host teacher/admin; `GET` never calls `end_live_class` (`test_phase7_live_classes.py`). |
| `GET /api/v1/users/leaderboard` unauthenticated PII exposure | **High** | **Fixed & Verified** | Requires `get_current_user`; uses `LeaderboardEntryResponse` (`test_phase9_leaderboard_security.py`). |
| Live-class REST & WebSocket authorization (`/ws/{class_token}`, `/ws/class/{room_id}`) | **High** | **Fixed & Verified** | Role/ownership/enrollment enforced; WS closes `4001`/`4003` before `manager.connect` (`test_phase9_live_class_security.py`). |
| `EmailService` dev outbox under publicly mounted `/media/test_emails` | **High** | **Fixed & Verified** | Moved default outbox to `backend/.dev_outbox` with `Settings` + runtime guards (`test_phase9_email_outbox_security.py`). |
| `ai_video`, `affective`, `videos`, `quizzes`, `adaptive` IDORs | **Medium** | **Fixed & Verified** | Ownership/entitlement checks enforced (`test_phase10_idor_security.py`). |
| Refresh-token revocation persistence & session invalidation | **Medium** | **Fixed & Verified** | DB-backed `RevokedRefreshToken` + `RevokedUserSession` + Alembic `i9j0k1l2m3n4` (`test_phase11_persistent_jti.py`, PG roundtrip verified). |
| Production CORS, `/docs` exposure, `ZOOM_SDK_SECRET`, AI prompt delimiters & entitlement | **Medium / Low** | **Fixed & Verified** | `get_cors_config`, `get_app_docs_config`, `CourseSecurityService`, `wrap_untrusted_input` (`test_phase10_cors_ai_security.py`). |
| `X-Forwarded-For` spoofing & unbounded rate-limiter buckets | **Medium** | **Fixed & Verified** | `rate_limit.py` trusts `X-Forwarded-For` only from `TRUSTED_PROXY_IPS` (`127.0.0.1`, `::1`) + bucket eviction (`test_phase14_hardening.py`). |
| `ACCESS_TOKEN_EXPIRE_MINUTES` configuration | **Low** | **Partially Fixed (Env-Configurable)** | Now env-configurable via `ACCESS_TOKEN_EXPIRE_MINUTES` (`config.py:22`); default remains `1440` (24h) for local dev/session compatibility. Recommend `15–30` in production `.env`. |
| `localStorage` JWT storage vs `HttpOnly` cookies | **Medium** | **Deferred Intentionally** | Switching requires HTTPS/same-site reverse-proxy architecture and would break current Bearer `api.ts`/`authRefresh.ts` transport. See [phase10_token_session_architecture.md](../docs/phase10_token_session_architecture.md). |
| `/media/uploads/videos` static mount gating | **Medium** | **Deferred Intentionally** | `LearningPlayer.tsx` consumes `resolveMediaUrl(mod.video_url)` directly for local MP4s alongside `/videos/stream/{module_id}`. Removing `/media/uploads/videos` requires migrating `LearningPlayer.tsx` to always acquire `/videos/stream-token` first. |
| Avatar upload magic-byte verification & `INFO` query logging | **Low** | **Deferred Intentionally** | `upload_avatar` prevents path traversal via safe server filenames; Pillow magic-byte re-encoding and log truncation remain safe future hardening. |

---

## 2. Technical Debt & Remaining Warnings (`78` Backend Warnings)

- **Backend Deprecation Warnings (`78` remaining in `pytest tests -q`, down from `89` / `556`; `0` warnings in the 60-test targeted adaptive/time-limit/revision/practice suite):**
  - `datetime.datetime.utcnow()` (`15` warnings): `14` warnings in `tests/test_legacy_integrated_phase5_stage4_personalization_hub.py` and `1` warning in `tests/test_phase10_idor_security.py:314`. (`test_final_assessment_time_limit.py`, `test_legacy_integrated_phase5_stage2_revision_planner.py`, and `test_legacy_integrated_phase5_stage3_adaptive_practice.py` are now migrated to `datetime.now(timezone.utc).replace(tzinfo=None)`.)
  - `SAWarning: Can't sort tables for DROP` (`63` warnings): Circular FK between `proctoring_retry_approvals` and `quiz_attempts` in SQLite `Base.metadata.drop_all()` test teardowns (`test_phase6_blockers.py` [6], `test_phase7_live_classes.py` [6], `test_phase9_firebase_security.py` [15], `test_phase9_live_class_security.py` [10], `test_phase10_cors_ai_security.py` [9], `test_phase10_idor_security.py` [5], `test_phase10_token_session_security.py` [6], `test_phase11_persistent_jti.py` [6]). Does not affect Alembic/PostgreSQL schemas.
  - `PydanticDeprecatedSince20: The dict method is deprecated` (`0` warnings): **Fixed** — `req.dict()` in `backend/app/api/v1/adaptive.py:154` replaced with `req.model_dump()`.
- **`opencv_vision.py` (`T-10`):** **Fixed** — explicitly marked deprecated (`DeprecationWarning`) and stripped of hardcoded `ear=0.28, attention_score=88.0` stub metrics (`test_phase14_hardening.py`).
- **Remaining Static UI Text / Legacy Theme Classes (Documented, Not Broadly Redesigned):**
  - `Login.tsx` is now aligned with the Warm Editorial palette (B2 fixed).
  - `frontend/src/components/teacher/AffectiveHeatmap.tsx:74` and `frontend/src/pages/TeacherDashboard.tsx:240` (`aiReportGenerated` banner) retain legacy example strings (top KPI cards and `StudentAnalyticsTable` are dynamic).
  - `AffectiveHeatmap.tsx` (`57–75`), `FinalAssessmentProctoringReport.tsx` (`55, 74–82`), and `App.tsx` (`87–90`) retain isolated `slate`/cool-dark utility classes.
  - See [final_defect_register.md](../docs/final_testing/final_defect_register.md) for `DEF-001`–`DEF-008` (Fixed & Verified) and `DEF-009`–`DEF-011` (Deferred Post-Acceptance).
- **CI `.gitignore` Note:** `.github/workflows/ci.yml` defines `ml-inference-validation` (`pytest ml/tests/test_affectnet_validation.py -q`), while `.gitignore` currently ignores `ml/` and `*.onnx`; track `ml/tests/` & required test fixtures or guard the CI step if `ml/` is kept untracked remotely.
- **Preserved Historical Backup Files (`9` files, Untouched per Safety Rules):**
  - `backend/.env.gemini-backup`
  - `backend/app/services/agents/quiz_agent.py.audit_backup_20261016`
  - `backend/app/services/ai_provider.py.audit_backup_20261016`
  - `backend/app/services/ai_provider.py.gemini-backup`
  - `backend/app/services/gemini_service.py.audit_backup_20261016`
  - `backend/app/services/gemini_service.py.gemini-backup`
  - `backend/app/services/intervention_engine.py.audit_backup_20261016`
  - `backend/scratch/test_attention_activity.py.audit_backup_20261016`
  - `backend/scratch/test_corrective_pass.py.audit_backup_20261016`
