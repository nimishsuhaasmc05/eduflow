# Phase 11 — Backend Persistent Refresh-Token JTI Revocation & Deprecation Cleanup

## 1. Persistent Refresh-Token `jti` Revocation

### Schema & Migration
- **Models** (`backend/app/models/refresh_session.py`, registered in `backend/app/models/__init__.py`):
  - `RevokedRefreshToken` (`revoked_refresh_tokens`): stores consumed or explicitly revoked `jti` values (`unique=True`, indexed), optional `user_id` (`FK users.id ON DELETE CASCADE`), `expires_at_ts` (UTC unix timestamp, indexed), and `revoked_at`.
  - `RevokedUserSession` (`revoked_user_sessions`): stores per-user `revoked_before_ts` cutoff timestamps (`user_id` unique, `FK users.id ON DELETE CASCADE`) for logout and password-reset invalidation.
- **Alembic Migration** (`backend/alembic/versions/i9j0k1l2m3n4_persistent_refresh_token_revocation.py`):
  - Revises `h8i9j0k1l2m3` -> `i9j0k1l2m3n4`.
  - `upgrade()` idempotently creates `revoked_refresh_tokens` and `revoked_user_sessions` with their indexes.
  - `downgrade()` cleanly drops both tables and their indexes.

### Runtime Behavior & Backward Compatibility
- **Bearer transport preserved**: No `HttpOnly` cookie changes were made.
- **Backward-compatible session preservation**: Refresh tokens issued prior to the migration (which have no pre-existing DB row) are accepted once unless their `jti` is in `revoked_refresh_tokens` / `_REVOKED_REFRESH_JTIS` or their `iat <= revoked_before_ts`.
- **Atomic single-use rotation**: `consume_refresh_token(..., db=db)` in `backend/app/core/security.py` enforces in-memory thread safety (`_REVOKED_REFRESH_LOCK`) and DB-level uniqueness (`UNIQUE` constraint on `revoked_refresh_tokens.jti`, catching `IntegrityError` to reject concurrent replays).
- **Logout & Password Reset**:
  - `POST /api/v1/auth/logout` (`backend/app/api/v1/auth.py`) persists `revoked_before_ts` via `revoke_user_refresh_tokens_before(..., db=db)` and, when `refresh_token` is provided, also persists the token's `jti` via `revoke_refresh_token(..., db=db)`.
  - `POST /api/v1/auth/reset-password` persists `revoked_before_ts` via `revoke_user_refresh_tokens_before(user.id, db=db)`.
  - `authenticate_user`, `verify_firebase_user`, and `refresh_access_token` in `backend/app/services/auth_service.py` pass `db=db` to `create_refresh_token` and `consume_refresh_token`.
- **Graceful un-migrated DB fallback**: If a database has not yet run `alembic upgrade head` (missing `revoked_refresh_tokens` / `revoked_user_sessions`), `security.py` catches `(ProgrammingError, OperationalError)`, rolls back the failed statement, and falls back to the in-memory revocation store.

## 2. Deprecation Warning Cleanup

- Replaced `datetime.utcnow()` with `datetime.now(timezone.utc)` (with `_as_utc()` for naive SQLite `DateTime` comparisons in `auth_service.py`, and `.replace(tzinfo=None)` in `courses.py` to preserve naive SQLite comparisons with `started_at` and `_to_naive_utc`):
  - `backend/app/services/auth_service.py`
  - `backend/app/api/v1/courses.py`
  - `backend/app/services/affective_engine.py`
  - `backend/app/services/intervention_engine.py`
- **Note on `StarletteDeprecationWarning` (`HTTP_422_UNPROCESSABLE_ENTITY`)**:
  - The warning surfaced in `test_adaptive_checkin_stage_b.py` points to `backend/app/api/v1/adaptive.py:1512` (`return AdaptiveCheckinService.complete(...)`), but the actual `status.HTTP_422_UNPROCESSABLE_ENTITY` references live in `backend/app/services/adaptive_checkin_service.py` (lines 543, 653, 664), which is outside this task's exclusive file ownership.

## 3. Verification Results

- **Phase 11 & Phase 10 Token Security Tests**:
  - `backend/tests/test_phase11_persistent_jti.py` (7 tests) + `backend/tests/test_phase10_token_session_security.py` (7 tests): **14 passed**.
  - Covers simulated process restarts (`reset_token_revocation_state()`), rotation replay rejection, logout with/without `refresh_token` body, password reset revocation, backward-compatible pre-migration tokens, 5-thread concurrent refresh, expired token rejection, and SQLite Alembic `upgrade head` -> `downgrade h8i9j0k1l2m3` -> `upgrade head`.
- **Isolated PostgreSQL Alembic Roundtrip**:
  - Verified on a temporary isolated PostgreSQL database (`eduflow_phase11_alembic_test`, dropped after verification): `upgrade head` (`i9j0k1l2m3n4`) -> `downgrade h8i9j0k1l2m3` -> `upgrade head` succeeded cleanly (`PG_ALEMBIC_ROUNDTRIP_OK`), without modifying `eduflow` prod/dev data.
- **Full Backend Pytest Suite** (`.\.venv_new\Scripts\python.exe -m pytest tests -q` in `backend/`):
  - **Baseline before changes**: `316 passed, 185 warnings`
  - **After Phase 11 changes**: `320 passed, 3 failed, 111 warnings` (warning count reduced by 74; all `datetime.utcnow()` warnings in the targeted source files eliminated).
  - **3 failures (outside exclusive file ownership, hardcoded to previous Alembic head `h8i9j0k1l2m3`)**:
    1. `tests/test_deployment_config.py::test_alembic_migration_chain_integrity` (expects `heads == ["h8i9j0k1l2m3"]` and `len(revisions) == 13`; new head is `i9j0k1l2m3n4`, 14 revisions).
    2. `tests/test_legacy_integrated_phase3_quality_audit.py::Phase3QualityAuditTest::test_audit_06_alembic_migration_graph` (expects `heads == ["h8i9j0k1l2m3"]`).
    3. `tests/test_migration_remediation.py::test_remediation_migration_populated_legacy_upgrade_and_downgrade` (runs `command.upgrade(cfg, "head")` and asserts `ver == "h8i9j0k1l2m3"`).
  - **Remaining 111 warnings** stem from files outside exclusive ownership: `SAWarning` on `Base.metadata.drop_all(bind=engine)` for the `proctoring_retry_approvals` / `quiz_attempts` cycle, `StarletteDeprecationWarning` in `adaptive_checkin_service.py`, and `datetime.utcnow()` calls in test files (e.g. `test_auth_email_verification.py`, `test_phase6_blockers.py`).
