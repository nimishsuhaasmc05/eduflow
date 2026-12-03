# Phase 10 Workstream B: Token and Session Security Architecture

## 1. Current Threat Model (`localStorage` vs `HttpOnly; Secure; SameSite=Lax` Cookies)

### Current Frontend & Backend Transport
EduFlow's SPA frontend (`frontend/src/services/authRefresh.ts` via `AuthTokenStorage`) currently stores `access_token` and `refresh_token` in browser-accessible storage (`localStorage`), sends `Authorization: Bearer <access_token>` on API calls, and sends `{ "refresh_token": "..." }` in the JSON body of `POST /api/v1/auth/refresh`.

| Property | Current (`localStorage` + Bearer) | Target (`HttpOnly; Secure; SameSite=Lax` Cookie) |
| --- | --- | --- |
| **XSS Token Exfiltration** | Vulnerable: any injected script can read `localStorage` and steal both tokens. | Mitigated: `HttpOnly` cookies cannot be read by `document.cookie` or JS. |
| **CSRF Exposure** | Immune: browsers never auto-attach `Authorization` headers or JSON bodies. | Requires defense: `SameSite=Lax` + `Origin`/CSRF token checks on state-changing routes. |
| **Multi-Tab Rotation Sync** | Local storage events / shared storage. | Automatic via browser cookie jar across tabs. |

### Why Frontend Transport Was Not Silently Changed
Switching `POST /api/v1/auth/login` and `POST /api/v1/auth/refresh` to `HttpOnly` cookies without coordinated frontend changes (`withCredentials: true`, `authRefresh.ts` storage removal, CSRF header injection, and CORS `allow_credentials=True` alignment) would silently break all existing authenticated SPA sessions and integration tests. Therefore, Phase 10 Workstream B hardens the existing Bearer + JSON refresh contract without breaking existing schemas, routes, or frontend transport.

---

## 2. Phase 10 Workstream B Hardening (Non-Breaking, No Schema Migrations)

1. **Unique Token Identifiers (`jti` and `iat`)**:
   - `create_access_token` and `create_refresh_token` in `backend/app/core/security.py` now embed a cryptographically random `jti` (`secrets.token_urlsafe(16)`) and numeric `iat` timestamp.
2. **Single-Use Refresh Token Rotation (`_REVOKED_REFRESH_JTIS`)**:
   - `refresh_access_token` in `backend/app/services/auth_service.py` calls `consume_refresh_token(jti, user_id, iat, exp)` under `_REVOKED_REFRESH_LOCK`.
   - The `jti` is atomically checked and recorded in `_REVOKED_REFRESH_JTIS` (pruned past `exp`). Any attempt to replay an already-rotated refresh token is rejected with `401 Unauthorized`.
3. **Session-Wide Revocation on Logout and Password Reset (`_REVOKED_USER_BEFORE`)**:
   - `POST /api/v1/auth/logout` (authenticated via `get_current_user`, accepting an optional `{ "refresh_token": "..." }` body) records a user-level revocation timestamp in `_REVOKED_USER_BEFORE` and revokes any supplied refresh token `jti`.
   - `POST /api/v1/auth/reset-password` calls `revoke_user_refresh_tokens_before(user.id)` immediately after committing the new password hash.
   - Any refresh token for that user with `iat <= revoked_before` (or missing `iat` after revocation) is rejected with `401 Unauthorized`. New tokens minted after revocation receive `iat > revoked_before` so subsequent logins work even within the same clock tick.
4. **Auth Rate Limiting**:
   - `_auth_rate_limit` (`SlidingWindowRateLimiter` on scope `"auth"`) is now enforced on `POST /api/v1/auth/refresh`, `POST /api/v1/auth/verify-email`, and `POST /api/v1/auth/logout`.

---

## 3. Interaction with `frontend/src/services/authRefresh.ts` Single-Flight Coalescing

`createSingleFlightRefreshHandler` in `frontend/src/services/authRefresh.ts` maintains a single `inFlightRefresh: Promise<string> | null` guard:

1. When multiple concurrent API requests receive `401 Unauthorized`, only the **first** caller invokes `options.requestRefresh(refreshToken)` (`POST /api/v1/auth/refresh`).
2. All concurrent `401` callers await the same `inFlightRefresh` promise.
3. Upon success, `storage.setTokens(data.access_token, data.refresh_token)` updates both tokens before `inFlightRefresh` clears, and all queued requests retry with the new `access_token`.
4. Consequently, single-tab concurrency sends **one** refresh request per expired access token, matching single-use rotation cleanly.
5. If a race or replay occurs outside single-flight (e.g., stolen token replay or two independent clients), `consume_refresh_token` acquires `_REVOKED_REFRESH_LOCK` atomically: at most **one** request succeeds (`200`), and all concurrent/subsequent requests with the same `jti` receive `401 Unauthorized`.

---

## 4. Proposed Persistent DB / Redis Migration Design

In-memory revocation (`_REVOKED_REFRESH_JTIS`, `_REVOKED_USER_BEFORE`) is bounded to a single worker process and resets on process restart. For multi-worker horizontal scaling and persistent revocation:

1. **Redis + PostgreSQL Hybrid Revocation Store**:
   - **Redis** (low-latency hot path):
     - `rt:used:{jti}` -> `1` with TTL = remaining refresh token lifetime (`exp - now`), using atomic `SET key 1 EX ttl NX` for single-use rotation.
     - `rt:user_revoked_before:{user_id}` -> Unix timestamp, checked on every refresh.
     - `rt:family:{family_id}` -> `{ user_id, current_jti, compromised: bool }` to detect **refresh token reuse**. If a previously rotated `jti` in `family_id` is presented again, mark the entire `family_id` compromised and reject all tokens in that family.
   - **PostgreSQL** (durable fallback & audit):
     - Add `users.token_valid_after` (`TIMESTAMPTZ`, nullable) for durable logout-all / password-reset invalidation across Redis restarts.
     - Optional `refresh_sessions` table (`id`, `user_id`, `family_id`, `current_jti_hash`, `expires_at`, `revoked_at`, `user_agent_hash`) to support "active sessions" UI and per-device sign-out.
2. **Coordinated Cookie Transport Migration**:
   - Serve `refresh_token` in an `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` cookie, keep short-lived `access_token` in memory (never `localStorage`), enable `allow_credentials=True` for explicit `BACKEND_CORS_ORIGINS`, and require `X-Requested-With` / CSRF token validation on `/api/v1/auth/refresh` and `/api/v1/auth/logout`.
