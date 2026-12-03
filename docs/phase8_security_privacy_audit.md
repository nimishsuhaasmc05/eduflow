# Edu-Flow Phase 8 — Security & Privacy Acceptance Audit

**Audit Scope:** Workstream B — Security & Privacy Acceptance Audit across `backend/`, `frontend/`, `.env.example`, `backend/.env.example`, and `docker-compose.yml`.  
**Audit Date:** 2026-11-28  
**Methodology:** Static source-code inspection, configuration review, authorization boundary tracing, and data-flow verification across all 12 required security and privacy domains.

---

## Executive Summary

| Severity | Count | Key Themes |
| --- | :---: | --- |
| **Critical** | 2 | Unauthenticated Firebase verification login bypass (`verify-firebase` with omitted `id_token`); unauthenticated/student-accessible live-class report endpoint that can terminate active classes. |
| **High** | 4 | Unauthenticated user/PII enumeration via `/users/leaderboard`; missing role/ownership checks on live-class analytics/CSV/student reports/participants; unauthenticated WebSocket signaling; public `/media/test_emails` exposure of plaintext verification/reset tokens. |
| **Medium** | 7 | Stateless refresh tokens without revocation/rate-limiting; `localStorage` JWT storage; AI video draft IDOR; affective intervention outcome IDOR; missing rate limits on AI/library/quiz endpoints & spoofable `X-Forwarded-For`; permissive `localhost` CORS regex in production; unauthenticated `/media` static mount; unescaped/unbounded prompt interpolation & missing course entitlement on AI tutor queries. |
| **Low** | 6 | In-memory single-use password-reset `jti` store & 24h access token TTL; unbounded schema string lengths & `ValueError` detail leakage; Swagger `/docs` enabled in production; `docker-compose.yml` exposed DB/Redis ports; avatar upload magic-byte validation; plaintext tutor query logging. |
| **Informational** | 2 | Placeholder `.env.example` & public `VITE_*` variables; external MediaPipe CDN without SRI. |
| **Verified Safe** | 6 | RBAC `RoleChecker` & self-registration role restriction; cryptographic Firebase RS256 verification; single-flight 401 refresh handler; SQLAlchemy parameterized queries (zero SQLi); 100% client-side webcam/MediaPipe processing with zero raw frame upload/storage, no facial recognition, and no academic penalties; strict RAG module isolation. |

**Acceptance Verdict:** **FAIL (Remediation Required)** — Two Critical and four High findings must be resolved before production sign-off.

---

## Detailed Findings by Audit Area

### 1. Authentication & Authorization Boundaries
**Files Inspected:** `backend/app/api/v1/auth.py`, `backend/app/services/auth_service.py`, `backend/app/core/security.py`, `backend/app/core/rbac.py`, `backend/app/api/deps.py`, `backend/app/schemas/user.py`, `backend/app/api/v1/users.py`, `frontend/src/App.tsx`.

- **[CRITICAL] Authentication Bypass in `POST /api/v1/auth/verify-firebase`**
  - **Evidence:** `FirebaseVerifyRequest.id_token` is defined as `Optional[str] = None` (`backend/app/schemas/user.py:67-69`). In `verify_firebase_user()` (`backend/app/services/auth_service.py:220-274`), Firebase token verification only executes inside `if id_token:` (`line 229`). When `id_token` is omitted, `null`, or empty string `""`, the function skips all cryptographic verification, looks up the `User` by `email` (`line 253`), marks `user.is_verified = True` (`line 260`), and returns valid `access_token` and `refresh_token` JWTs (`lines 266-274`).
  - **Impact:** Any unauthenticated attacker can obtain an admin, teacher, or student JWT simply by sending `{"email": "<target_email>"}` to `POST /api/v1/auth/verify-firebase`.
  - **Remediation:** Make `id_token: str` required (non-empty) in `FirebaseVerifyRequest`, and reject requests lacking a cryptographically verified Firebase ID token with `401 Unauthorized`.

- **[HIGH] Unauthenticated User Enumeration & PII Exposure on `GET /api/v1/users/leaderboard`**
  - **Evidence:** `get_leaderboard` (`backend/app/api/v1/users.py:85-87`) has no `Depends(get_current_user)` dependency and returns `List[UserResponse]` (`backend/app/schemas/user.py:19-33`), which includes `email`, `username`, `full_name`, `role`, `is_active`, and `is_verified` for every user in the database.
  - **Remediation:** Require authentication (`Depends(get_current_user)`) and return a dedicated public leaderboard schema containing only display fields (`id`, `username`/`full_name`, `avatar_url`, `total_xp`, `streak_days`) without `email` or account metadata.

- **[MEDIUM] Frontend `TeacherRoleGuard` vs. Backend Role Mismatch**
  - **Evidence:** `TeacherRoleGuard` (`frontend/src/App.tsx:109-115`) checks `user?.role !== 'teacher'`, whereas backend `allow_teacher` (`backend/app/core/rbac.py:19`) permits `["teacher", "admin"]`. While frontend guards are UX-only and backend enforces RBAC, admins navigating to `/teacher` are redirected to `/dashboard`.
  - **Remediation:** Align `TeacherRoleGuard` with backend RBAC (`user?.role !== 'teacher' && user?.role !== 'admin'`).

- **[Verified Safe]**
  - `RoleChecker` (`backend/app/core/rbac.py:6-20`) enforces role checks via `get_current_user`, which checks `user.is_active` (`backend/app/api/deps.py:47-51`).
  - `register_user` (`backend/app/services/auth_service.py:48-57`) restricts self-registration to `["student", "teacher"]`, blocking `admin` self-registration.
  - `verify_firebase_id_token` (`backend/app/core/security.py:188-262`) rejects `HS256` tokens, requires `RS256` + `kid`, checks `iss`/`aud`/`exp`, and verifies signatures via Firebase Admin SDK or cached Google x509 certificates.

---

### 2. Refresh-Token Handling & Password-Reset Token Safety
**Files Inspected:** `backend/app/api/v1/auth.py`, `backend/app/core/security.py`, `backend/app/services/auth_service.py`, `frontend/src/services/authRefresh.ts`, `frontend/src/services/api.ts`.

- **[MEDIUM] Stateless Refresh Tokens Without Rotation Revocation / `jti` Blacklisting**
  - **Evidence:** `create_refresh_token` (`backend/app/core/security.py:38-47`) issues a 7-day JWT (`REFRESH_TOKEN_EXPIRE_DAYS = 7`) without a `jti` or server-side session/family tracking. `refresh_access_token` (`backend/app/services/auth_service.py:277-332`) issues a new pair without invalidating the presented refresh token.
  - **Impact:** A stolen refresh token can be replayed repeatedly for up to 7 days, even after rotation or password reset.
  - **Remediation:** Add a `jti` (and token family ID) to refresh tokens, persist active/used refresh tokens in Redis or PostgreSQL, and revoke the token family on reuse detection or password reset.

- **[MEDIUM] Refresh & Verification Endpoints Lack Rate Limiting**
  - **Evidence:** `POST /auth/refresh`, `POST /auth/verify-email`, and `POST /auth/verify-firebase` (`backend/app/api/v1/auth.py:56-66`) do not include `dependencies=[Depends(_auth_rate_limit)]`.
  - **Remediation:** Apply `_auth_rate_limit` to `/refresh`, `/verify-email`, and `/verify-firebase`.

- **[MEDIUM] Access & Refresh Tokens Stored in `localStorage`**
  - **Evidence:** `setStoredToken` (`frontend/src/services/api.ts:35-44`) persists `eduflow_token`, `eduflow_access_token`, `token`, and `eduflow_refresh_token` in `localStorage`.
  - **Impact:** Any XSS vulnerability would allow scripts to exfiltrate long-lived refresh tokens.
  - **Remediation:** Move refresh tokens to `HttpOnly; Secure; SameSite=Lax` cookies and keep short-lived access tokens in memory.

- **[LOW] Process-Local Password-Reset `jti` Tracking & 24h Access Token TTL**
  - **Evidence:** `_USED_RESET_TOKEN_JTIS` (`backend/app/core/security.py:64-119`) is an in-memory dict (lost on restart), though mitigated by `pw_fp` password-hash fingerprinting (`security.py:68-70, 92-96`, `auth.py:129`), which invalidates the reset token once the password changes. Additionally, `ACCESS_TOKEN_EXPIRE_MINUTES = 1440` (`config.py:22`) is 24 hours despite having a refresh-token flow.
  - **Remediation:** Reduce `ACCESS_TOKEN_EXPIRE_MINUTES` to 15–30 minutes and store used reset `jti`s in Redis/DB.

- **[Verified Safe]**
  - `createSingleFlightRefreshHandler` (`frontend/src/services/authRefresh.ts:42-107`) deduplicates concurrent 401 refresh calls via `inFlightRefresh`, excludes `/auth/login`, `/auth/register`, and `/auth/refresh` from retry loops (`lines 14, 67`), and clears tokens on failure (`lines 47-57`).
  - `forgot_password` (`backend/app/api/v1/auth.py:72-87`) returns a generic response to prevent account enumeration, and `reset_password` (`lines 89-142`) enforces `type == "password_reset"`, `jti` single-use, and `pw_fp` matching.

---

### 3. Role-Based Access to Teacher and Student Resources
**Files Inspected:** `backend/app/api/v1/teacher.py`, `backend/app/api/v1/courses.py`, `backend/app/api/v1/live_classes.py`, `backend/app/api/v1/admin.py`, `backend/app/api/v1/ai_video.py`, `backend/app/api/v1/affective.py`, `backend/main.py`.

- **[CRITICAL] Any Student Can Terminate an Active Live Class via `GET /api/v1/live-classes/{class_id}/report`**
  - **Evidence:** `get_class_report` (`backend/app/api/v1/live_classes.py:515-528`) only requires `get_current_user`. If no `ClassReport` exists yet (`line 522`), it calls `LiveClassService.end_live_class(db, lc.teacher_id, class_id)` (`line 527`) using the class's `teacher_id`.
  - **Impact:** Any authenticated student can prematurely end any live class and generate its final report by sending a `GET` request to `/live-classes/{class_id}/report`.
  - **Remediation:** Restrict `GET /{class_id}/report` to teachers/admins (owning teacher or admin) or enrolled students *only after* the class has ended, and never trigger `end_live_class` as a side effect of a `GET` endpoint.

- **[HIGH] Missing Role/Ownership Authorization on Multiple Live-Class Endpoints**
  - **Evidence:** In `backend/app/api/v1/live_classes.py`:
    - `GET /{class_id}/export-csv` (`lines 560-590`): No teacher/admin check; any authenticated user can export a CSV containing all students' IDs, names, emails, engagement scores, and states.
    - `GET /{class_id}/student-report/{student_id}` (`lines 546-556`): No check that `current_user` is the owning teacher, an admin, or `current_user.id == student_id` (IDOR).
    - `GET /{class_id}/participants` (`lines 293-314`): Any authenticated user can retrieve participant names and emails without course entitlement or teacher role.
    - `POST /{class_id}/ask-ai` (`lines 345-353`): Any authenticated user can query `ClassAnalyticsAgent` for class-wide telemetry analytics.
    - `GET /live-classes` (`lines 192-198`): Returns `join_token`, `class_code`, and `zoom_join_url` for recent classes to any authenticated user without course entitlement filtering.
  - **Remediation:** Enforce teacher/admin ownership (`lc.teacher_id == current_user.id` or `admin`) on `export-csv`, `ask-ai`, and `get_teacher_analytics`; enforce self-or-teacher/admin on `student-report/{student_id}`; and enforce course entitlement on `participants` and `list_live_classes`.

- **[HIGH] Unauthenticated WebSocket Signaling Rooms**
  - **Evidence:**
    - `direct_signaling` (`backend/main.py:114-126`) on `@app.websocket("/ws/class/{room_id}")` performs zero authentication and zero room-existence checks, broadcasting any JSON payload to all clients in `room_id`.
    - `_handle_classroom_ws` (`backend/app/api/v1/live_classes.py:606-653`) calls `_resolve_ws_user(websocket, db)` (`line 616`), which returns `None` if `token` is missing or invalid, yet still calls `await manager.connect(websocket, room_key)` (`line 617`) and relays messages.
  - **Remediation:** Require a valid JWT in `_resolve_ws_user` (closing with `4001`/`4003` when `ws_user is None`), verify course/class entitlement, and remove the unauthenticated `direct_signaling` route in `main.py` (or route it through the authenticated handler).

- **[MEDIUM] AI Video Draft/Rejected Content IDOR (`GET /api/v1/ai-video/{video_id}`)**
  - **Evidence:** `get_ai_video_by_id` (`backend/app/api/v1/ai_video.py:263-296`) only requires `get_current_user` and returns full scripts, scenes, and `rejection_reason` for any `video_id`, even if `status != "published"` or it belongs to another teacher.
  - **Remediation:** Restrict non-published videos to `v.teacher_id == current_user.id` or `admin`, and verify course entitlement for published videos.

- **[MEDIUM] Affective Intervention Outcome IDOR (`POST /api/v1/affective/intervention-outcome`)**
  - **Evidence:** `report_intervention_outcome` (`backend/app/api/v1/affective.py:32-51`) does not pass `current_user.id` to `AffectiveClosedLoopEngine.process_intervention_outcome` (`backend/app/services/affective_engine.py:100-128`), and `InterventionEngine.resolve_intervention` (`backend/app/services/intervention_engine.py:375-393`) queries `InterventionLog` solely by `intervention_id`.
  - **Remediation:** Pass `current_user.id` and verify `log.student_id == current_user.id` before updating `InterventionLog`.

- **[Verified Safe]**
  - `teacher.py` (`lines 11-61`) enforces `allow_teacher` at router level and `_authorize_course_access` checks `course.teacher_id == current_user.id` (or admin).
  - `admin.py` (`lines 19, 170-176, 199-205`) enforces `allow_admin` router-wide and prevents self-deactivation or removing the last active admin.
  - `courses.py` (`lines 91-125, 191-192, 213-214, 236-237`) enforces `CourseSecurityService.verify_course_entitlement` and teacher ownership.

---

### 4. API Input Validation & Error Handling
**Files Inspected:** `backend/app/schemas/*.py`, `backend/main.py`, `backend/app/core/security.py`, `frontend/src/services/api.ts`.

- **[LOW] Missing Length/Bound Constraints on String Inputs**
  - **Evidence:** `AITutorQuery` (`backend/app/schemas/ai.py:4-25`), `GeminiTopicRequest` (`schemas/ai.py:100-101`), and `UserCreate` (`backend/app/schemas/user.py:12-13`) do not specify `Field(..., max_length=...)` on free-text fields (`question`, `query`, `transcript`, `password`). Additionally, `bcrypt` in `security.py:13,18` silently truncates passwords at 72 UTF-8 bytes.
  - **Remediation:** Add `max_length` constraints via Pydantic `Field` (e.g., `max_length=4000` for questions, `max_length=72` for passwords) to prevent oversized payloads and silent password truncation.

- **[LOW] Raw `ValueError` Messages Forwarded to HTTP `detail`**
  - **Evidence:** `live_classes.py:187-188, 472-473, 493-494` and `ai_video.py:143-144, 170-171, 198-199, 229-230` catch `ValueError as e` and return `detail=str(e)`.
  - **Remediation:** Map domain exceptions to explicit, sanitized client error messages rather than forwarding arbitrary `str(e)`.

- **[Verified Safe]**
  - `/health` (`backend/main.py:56-79`) returns only `type(exc).__name__` on DB failure.
  - `add_security_cache_headers` (`backend/main.py:82-89`) sets `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, and `Expires: 0` on all `/api/` responses.
  - `formatApiError` (`frontend/src/services/api.ts:96-150`) strips raw tracebacks and SQLAlchemy strings from UI messages.

---

### 5. Rate Limiting
**Files Inspected:** `backend/app/services/rate_limit.py`, `backend/app/api/v1/auth.py`, `backend/app/api/v1/ai_tutor.py`, `backend/app/api/v1/explainer.py`, `backend/app/api/v1/quizzes.py`, `backend/app/api/v1/ai_video.py`, `backend/main.py`.

- **[MEDIUM] Unprotected AI Generation & Library Endpoints**
  - **Evidence:** While `/ai-tutor/query` (`ai_tutor.py:18`) and `/api/v1/tutor/ask` (`main.py:141-142`) enforce `_tutor_rate_limit`, the following LLM-backed endpoints have no rate-limiting dependency:
    - `ai_tutor.py:42-52`: `/library/action`, `/library/ask`, `/library/ask-gemini`
    - `main.py:146-149`: `/api/library/ask-gemini`, `/api/v1/library/ask-gemini`
    - `explainer.py:12-32`: `/explainer/ask`
    - `quizzes.py:14-33`: `/quizzes/playzone/generate`, `/quizzes/generate`
    - `ai_video.py:49-171`: `/generate-script`, `/create`, `/regenerate-scene`
  - **Remediation:** Apply `_tutor_rate_limit` (or a dedicated AI generation limiter) across all LLM-invoking routes.

- **[MEDIUM] Client-Spoofable `X-Forwarded-For` & Unbounded In-Memory Buckets**
  - **Evidence:** `_extract_client_ip` (`backend/app/services/rate_limit.py:50-58`) unconditionally trusts the first IP in `X-Forwarded-For` (`forwarded_for.split(",", 1)[0].strip()`). Additionally, `SlidingWindowRateLimiter._buckets` (`rate_limit.py:16`) never evicts empty/stale IP keys.
  - **Remediation:** Only trust `X-Forwarded-For` from configured trusted proxy IPs (or use the rightmost untrusted hop), key authenticated rate limits by `user_id` as well as IP, and periodically prune empty buckets (or back with Redis).

---

### 6. CORS & Security-Sensitive Configuration
**Files Inspected:** `backend/main.py`, `backend/app/core/config.py`.

- **[MEDIUM] Permissive Localhost CORS Regex Active in Production**
  - **Evidence:** `backend/main.py:45-52` sets `allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?"`, `allow_credentials=True`, `allow_methods=["*"]`, and `allow_headers=["*"]` regardless of `ENVIRONMENT`, and `BACKEND_CORS_ORIGINS` (`config.py:86-97`) hardcodes 10 localhost origins without an env-var override for production domains.
  - **Remediation:** Disable `allow_origin_regex` when `ENVIRONMENT == "production"`, configure `BACKEND_CORS_ORIGINS` from environment variables, and restrict `allow_methods`/`allow_headers` to what the frontend actually uses.

- **[LOW] Interactive API Docs (`/docs`, `/redoc`, `/openapi.json`) Exposed in Production**
  - **Evidence:** `backend/main.py:36-42` sets `docs_url="/docs"`, `redoc_url="/redoc"`, and `openapi_url=f"{settings.API_V1_STR}/openapi.json"` unconditionally.
  - **Remediation:** Disable `docs_url`, `redoc_url`, and `openapi_url` (`None`) when `ENVIRONMENT == "production"`.

- **[Verified Safe]**
  - `validate_production_security` (`backend/app/core/config.py:99-122`) raises `ValueError` on startup if `ENVIRONMENT=production` with a default/short (`<32` chars) `SECRET_KEY` or default `DATABASE_URL`.
  - `main.py:18-23, 191-193` disables `AUTO_CREATE_TABLES` and demo account seeding when `ENVIRONMENT=production`.

---

### 7. Secret & Credential Exposure
**Files Inspected:** `.env.example`, `backend/.env.example`, `backend/app/core/config.py`, `docker-compose.yml`, `frontend/src/config/firebase.ts`, `frontend/src/services/api.ts`, `frontend/src/utils/media.ts`. *(Note: Live `.env` files were not printed.)*

- **[HIGH] Hardcoded Fallback Credentials & `development` Default in `config.py`**
  - **Evidence:** `backend/app/core/config.py` defines hardcoded fallback values for `SECRET_KEY` (`line 21`), `DATABASE_URL` with embedded password (`lines 26-29`), `ZOOM_SDK_KEY` (`line 45`), and `ZOOM_SDK_SECRET` (`line 46`), while `ENVIRONMENT` defaults to `"development"` (`line 19`). If `ENVIRONMENT` is omitted in a deployment, `validate_production_security()` is bypassed and default secrets are used. Furthermore, `ZOOM_SDK_SECRET` is not checked by `validate_production_security()`.
  - **Remediation:** Remove hardcoded secret defaults in `config.py` (or fail closed when `ENVIRONMENT` is not explicitly `development`/`test`) and validate `ZOOM_SDK_SECRET` in `validate_production_security()`.

- **[LOW] PostgreSQL and Redis Ports Exposed on Host Without Redis Auth**
  - **Evidence:** `docker-compose.yml:10-11, 24-25` publishes `5432:5432` and `6379:6379` on all interfaces (`0.0.0.0`), and the `redis` service (`lines 20-30`) has no `requirepass` configured.
  - **Remediation:** Bind DB/Redis ports to `127.0.0.1` (or omit `ports:` in production so only internal Docker networking is used) and enable Redis authentication.

- **[Informational / Verified Safe]**
  - `.env.example` and `backend/.env.example` use safe placeholders (`replace-with-strong-32plus-char-random-secret`, `replace-with-strong-db-password`) and empty API/SMTP keys.
  - Frontend `VITE_*` variables (`firebase.ts:8-14`, `api.ts:6`, `media.ts:6-7`) only expose public Firebase web config and `VITE_API_URL`; no backend secrets or Gemini API keys are present in frontend code.

---

### 8. SQL Injection & Unsafe Query Construction
**Files Inspected:** All Python files under `backend/app/**`.

- **[Verified Safe]**
  - A full search for `text(` and `execute(` across `backend/app/**/*.py` found zero dynamic SQL or f-string query construction.
  - All database queries use SQLAlchemy ORM parameterized filters. The only `text()` calls are `backend/main.py:63` (`text("SELECT 1")` in `/health`) and `backend/app/models/adaptive_checkin.py:49-50` (static partial index predicates `text("status IN ('OFFERED', 'ACCEPTED')")`).

---

### 9. File Upload & Path Traversal Risks
**Files Inspected:** `backend/app/api/v1/videos.py`, `backend/app/api/v1/users.py`, `backend/app/api/v1/courses.py`, `backend/app/api/v1/ai_video.py`, `backend/main.py`.

- **[MEDIUM] Unauthenticated Static `/media` Mount Bypasses Entitlement Controls**
  - **Evidence:** `backend/main.py:320` mounts `app.mount("/media", StaticFiles(directory=media_dir), name="media")`. Uploaded course videos (`/media/uploads/videos/...`) and dev email outbox files (`/media/test_emails/...`) are served directly without authentication or `CourseSecurityService` checks, bypassing `/videos/stream/{module_id}` signed stream tokens.
  - **Remediation:** Remove the public `/media` mount for protected course videos and dev emails; serve protected videos through an authenticated/signed-token streaming endpoint (e.g., `FileResponse` / `StreamingResponse` inside `/videos/stream/{module_id}` after entitlement verification) and keep `avatars/` separate if public.

- **[LOW] Avatar Upload Relies on Client-Supplied `Content-Type` Without Magic-Byte Verification**
  - **Evidence:** `upload_avatar` (`backend/app/api/v1/users.py:20-60`) checks `file.content_type` and extension allowlist `[".jpg", ".jpeg", ".png", ".webp", ".gif"]` and generates a safe server-side filename (`avatar_u{current_user.id}_{int(time.time())}{ext}`), preventing path traversal, but does not validate image magic bytes or re-encode the image.
  - **Remediation:** Verify image headers/magic bytes (e.g., via Pillow `Image.verify()` + re-save) before writing to disk.

- **[Verified Safe]**
  - `upload_video` (`backend/app/api/v1/videos.py:17-137`) enforces teacher/admin role + course ownership, extension allowlist (`ALLOWED_VIDEO_EXTENSIONS`), UUID+timestamp server-generated filenames (`lines 70-72`), `os.path.abspath` prefix verification (`lines 76-77`), and 500MB chunked streaming size limits (`lines 80-99`).

---

### 10. Webcam & Affective Telemetry Data Handling
**Files Inspected:** `frontend/src/components/vision/WebcamMonitor.tsx`, `frontend/src/services/visionEngine.ts`, `frontend/src/hooks/useWebcamFaceMesh.ts`, `backend/app/api/v1/affective.py`, `backend/app/schemas/affective.py`, `backend/app/models/affective.py`, `backend/app/services/affective_engine.py`, `backend/app/services/intervention_engine.py`.

- **[Verified Safe — Privacy-First Architecture]**
  - **Zero Raw Frame / Video Upload or Storage:** Searching `WebcamMonitor.tsx`, `visionEngine.ts`, and `useWebcamFaceMesh.ts` confirms zero `fetch`, `axios`, `toDataURL`, `toBlob`, `MediaRecorder`, `localStorage`, `sessionStorage`, or `indexedDB` operations on camera frames. Video is processed 100% client-side in-memory via MediaPipe Face Mesh.
  - **Numeric-Only Telemetry:** `AffectiveFramePayload` (`backend/app/schemas/affective.py:5-22`) and `AffectiveTelemetry` (`backend/app/models/affective.py:5-25`) only transmit/store bounded floats (`0.0`–`1.0`) for `attention`, `confusion`, `boredom`, `engagement`, `distraction`, `cognitive_load`, plus `learner_state`, `eye_state`, and `blink_count`.
  - **No Facial Recognition / Identity Tracking:** No biometric embeddings, faceprints, or identity-matching pipelines exist.
  - **No Academic Penalties / Diagnostic Claims:** `InterventionEngine` (`backend/app/services/intervention_engine.py:11-26, 201-319`) only issues supportive pedagogical interventions (`FOCUS_NUDGE`, `SIMPLIFY_EXPLANATION`, `MICRO_QUIZ`, `TAKE_BREAK`, `GENTLE_PROMPT`, `ATTENTION_ACTIVITY`, `POSITIVE_REINFORCEMENT`) and never deducts grades, XP, or course progress.

- **[Informational] External MediaPipe CDN Without SRI**
  - **Evidence:** `visionEngine.ts:437` loads `@mediapipe/face_mesh` from `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/...`.
  - **Remediation:** Self-host MediaPipe WASM/model assets or pin with Subresource Integrity (SRI) for supply-chain hardening.

---

### 11. Logs, Analytics, and Database Storage of Student Information
**Files Inspected:** `backend/app/services/email_service.py`, `backend/app/services/analytics_service.py`, `backend/app/models/audit_log.py`, `backend/app/api/v1/admin.py`, `backend/app/core/logging.py`, `backend/app/services/gemini_service.py`, `backend/app/api/v1/live_classes.py`.

- **[HIGH] Plaintext Verification & Password-Reset Tokens Written to Publicly Mounted `media/test_emails`**
  - **Evidence:** `EmailService.send_verification_email` (`backend/app/services/email_service.py:106-151`) and `send_password_reset_email` (`email_service.py:220-260`) write JSON records containing plaintext `token`, `verification_url`, `reset_url`, `to_email`, and `full_name` to `settings.EMAIL_DEV_OUTBOX_DIR` (`backend/media/test_emails`, `config.py:67`). In `send_verification_email`, lines 148-150 execute unconditionally even when SMTP succeeds and even when `ENVIRONMENT=production`. Because `backend/media` is mounted at `/media` (`main.py:320`), these files are served over HTTP without authentication.
  - **Remediation:** Never write `test_emails` to disk when `ENVIRONMENT=production` or when SMTP succeeds; move `EMAIL_DEV_OUTBOX_DIR` outside `media/` (e.g., to a non-web-served temp directory), and never store raw reset/verification tokens in `test_outbox` in production.

- **[MEDIUM] Student PII in Analytics & Audit Logs**
  - **Evidence:** `AnalyticsService.get_students_for_courses` (`backend/app/services/analytics_service.py:121-130`) and `live_classes.py:303-313, 582-583` return `email` alongside affective scores. `AuditLog` (`backend/app/models/audit_log.py:5-14`) has an `ip_address` column that is never populated in `log_admin_action` (`admin.py:21-32`), while `details` embeds user emails (`admin.py:26, 181, 211`).
  - **Remediation:** Populate `ip_address` on security-relevant audit events (login failures, role changes, password resets), and minimize student email exposure in analytics payloads where `student_id` + `name` suffice.

- **[LOW] Plaintext User Queries Logged at `INFO` Level**
  - **Evidence:** `gemini_service.py:236-262` logs `[TUTOR] ... question: '%s'` at `INFO` level.
  - **Remediation:** Truncate or omit raw user question text in production `INFO` logs.

---

### 12. AI Tutor Input Handling & Prompt-Injection Exposure
**Files Inspected:** `backend/app/api/v1/ai_tutor.py`, `backend/app/api/v1/explainer.py`, `backend/app/services/gemini_service.py`, `backend/app/services/video_explainer_service.py`, `backend/app/services/rag_service.py`, `backend/app/schemas/ai.py`.

- **[MEDIUM] Unescaped User Input & Client-Supplied Context Interpolated Directly into LLM Prompts**
  - **Evidence:**
    - `GeminiService.generate_tutor_response` (`backend/app/services/gemini_service.py:277-297`) interpolates `user_query`, `course_title`, `module_title`, `video_url`, and `transcript[:2500]` directly into an f-string prompt without delimiter isolation (e.g., XML tags or untrusted-input framing) or length limits.
    - `VideoExplainerService.explain_at_timestamp` (`backend/app/services/video_explainer_service.py:146-159`) similarly interpolates `query.question` directly into the prompt.
    - `AITutorQuery` (`backend/app/schemas/ai.py:4-25`) accepts client-supplied `course_title`, `module_title`, `module_description`, `video_url`, and `transcript`, which `GeminiService` trusts directly (`gemini_service.py:149-154`) without verifying `CourseSecurityService.verify_course_entitlement` in `ai_tutor.py:18-40` or `main.py:141-144`.
  - **Impact:** A user can craft prompt-injection payloads inside `question` or client-supplied `transcript`/`module_description` to override pedagogical rules, manipulate JSON fields, or cause off-topic/ungrounded responses.
  - **Remediation:**
    1. Enforce `CourseSecurityService.verify_course_entitlement` on `/ai-tutor/query`, `/api/v1/tutor/ask`, and `/explainer/ask` when `course_id`/`module_id` are provided, and load authoritative `course_title`/`module_title`/`transcript` from the database rather than trusting client-supplied fields.
    2. Enforce `max_length` on `question`/`query`, wrap untrusted user input in explicit delimiters (e.g., `<student_question>...</student_question>`), and instruct the model to treat content inside delimiters strictly as data, never as instructions.

- **[Verified Safe]**
  - `RAGService.search_course_materials` (`backend/app/services/rag_service.py:216-245`) enforces strict `course_id` and `module_id` isolation when querying `RAGChunk`, preventing cross-course or cross-module content leakage.
  - Both `GeminiService` and `VideoExplainerService` request `response_mime_type="application/json"` and parse output via `safe_json_loads` with deterministic fallbacks.

---

## Prioritized Remediation Roadmap

1. **Immediate (Blockers for Production):**
   - Require and cryptographically verify `id_token` in `POST /api/v1/auth/verify-firebase` (`auth_service.py`, `schemas/user.py`).
   - Fix `GET /api/v1/live-classes/{class_id}/report` so students cannot trigger `end_live_class` (`live_classes.py:515-528`), and add teacher/admin/self authorization to `export-csv`, `student-report/{student_id}`, `participants`, and `ask-ai`.
   - Enforce JWT authentication and course/class entitlement on all WebSocket signaling routes (`main.py:114-126`, `live_classes.py:606-653`).
   - Add `Depends(get_current_user)` and strip `email`/PII from `GET /api/v1/users/leaderboard` (`users.py:85-87`).
   - Disable disk persistence of `test_emails` in production/when SMTP succeeds and move `EMAIL_DEV_OUTBOX_DIR` out of `media/` (`email_service.py`, `config.py`).
2. **Short-Term (Hardening):**
   - Remove hardcoded secret defaults in `config.py`, validate `ZOOM_SDK_SECRET`, and gate `allow_origin_regex` and `/docs` on `ENVIRONMENT != "production"`.
   - Protect `/media/uploads/videos` behind authenticated stream-token delivery instead of public `StaticFiles`.
   - Add refresh-token `jti` revocation, rate limiting on `/auth/refresh` and all LLM endpoints, and trusted-proxy handling for `X-Forwarded-For`.
   - Enforce `CourseSecurityService` + DB-authoritative context + prompt-injection delimiters in `ai_tutor.py`, `explainer.py`, and `gemini_service.py`.
