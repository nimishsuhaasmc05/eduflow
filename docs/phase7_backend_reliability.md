# Phase 7 — Backend Reliability (`T-07`, `T-08`, `T-03`, `T-13`)

## Summary of Changes

### 1. Forgot-Password & Password-Reset Workflow (`T-07`)
- **Endpoints (`backend/app/api/v1/auth.py`, `backend/app/schemas/user.py`)**:
  - `POST /api/v1/auth/forgot-password` (`ForgotPasswordRequest` -> `ForgotPasswordResponse`): Returns a generic `200 OK` response regardless of whether the email exists, preventing account enumeration and never leaking reset tokens in the HTTP response.
  - `POST /api/v1/auth/reset-password` (`ResetPasswordRequest` -> `ResetPasswordResponse`): Validates token signature, `type == "password_reset"`, expiration, password fingerprint (`pw_fp`), and single-use `jti` status before updating `hashed_password`.
- **Single-Use & Short Expiry (`backend/app/core/security.py`, `backend/app/core/config.py`)**:
  - `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES` defaults to `30` minutes.
  - Tokens include a cryptographic fingerprint of `user.hashed_password` (`pw_fp`) plus an in-memory `jti` revocation set (`_USED_RESET_TOKEN_JTIS`) so tokens cannot be reused after a password change or within the same process.
- **Local Dev Outbox (`backend/app/services/email_service.py`)**:
  - `EmailService.send_password_reset_email()` sends via SMTP when configured; otherwise it writes to `EMAIL_DEV_OUTBOX_DIR` (`reset_*.json`) and `EmailService.test_outbox` with `method="local_dev_outbox"` and `delivered=False`, logged clearly as a local-dev outbox fallback.

### 2. Pydantic v2, UTC Datetime, Lifespan & Schema Cleanup (`T-08`, `T-03`)
- **Pydantic v2 `ConfigDict`**: Replaced deprecated `class Config:` with `SettingsConfigDict` in `backend/app/core/config.py` and `ConfigDict(from_attributes=True)` across `backend/app/schemas/{user,affective,course,revision}.py`.
- **SQLAlchemy 2.0 `declarative_base`**: Updated `backend/app/core/database.py` to import `declarative_base` from `sqlalchemy.orm`.
- **Timezone-Aware UTC Datetimes**: Replaced `datetime.utcnow` / `datetime.utcfromtimestamp` with `datetime.now(timezone.utc)` / `datetime.fromtimestamp(..., tz=timezone.utc)` in `backend/app/core/security.py`, `backend/app/services/email_service.py`, and all 17 SQLAlchemy model files in `backend/app/models/*.py`.
- **FastAPI Lifespan (`backend/main.py`)**: Migrated `@app.on_event("startup")` to `@asynccontextmanager async def lifespan(_app: FastAPI)` and verified `_ensure_dev_schema()` remains Alembic-aware with zero inline `ALTER TABLE` statements.

### 3. Auth & AI Endpoint Rate Limiting (`T-13`)
- **Sliding-Window Rate Limiter (`backend/app/services/rate_limit.py`)**:
  - Thread-safe `SlidingWindowRateLimiter` keyed by `(scope, client_ip)` with configurable settings (`RATE_LIMIT_ENABLED`, `RATE_LIMIT_AUTH_REQUESTS`, `RATE_LIMIT_AUTH_WINDOW_SECONDS`, `RATE_LIMIT_TUTOR_REQUESTS`, `RATE_LIMIT_TUTOR_WINDOW_SECONDS`).
  - Applied to `/api/v1/auth/login`, `/api/v1/auth/token`, `/api/v1/auth/register`, `/api/v1/auth/resend-verification`, `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`, `/api/v1/ai-tutor/query`, `/api/v1/tutor/ask`, and `/api/tutor/ask`.
  - Returns `429 Too Many Requests` with a `Retry-After` header when limits are exceeded.

## Verification
- Verified with `.\.venv_new\Scripts\python.exe -m pytest tests -q` in `backend/`, including `backend/tests/test_phase7_backend_reliability.py`.
