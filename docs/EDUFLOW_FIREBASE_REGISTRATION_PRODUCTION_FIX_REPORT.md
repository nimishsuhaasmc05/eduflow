# EduFlow 2.0 — Firebase Registration & Email Verification Production Fix Report

**Date:** 2026-12-01  
**Target Frontend:** `https://eduflowproj.netlify.app`  
**Target Backend:** `https://eduflow-backend-odxo.onrender.com`  
**Deployment Status:** Fixes implemented and verified locally (`NOT DEPLOYED` — awaiting explicit push/deploy approval)

---

## 1. Confirmed Root Causes

1. **Duplicate / Unthrottled Firebase Verification Requests (`auth/too-many-requests`):**
   - `frontend/src/services/firebaseAuth.ts` (`sendFirebaseVerificationEmail`) retried `sendEmailVerification` without custom `ActionCodeSettings` whenever `ActionCodeSettings.url` (`https://eduflowproj.netlify.app/verify-email`) was rejected (`auth/unauthorized-continue-uri` / `auth/invalid-continue-uri`), causing **2** consecutive `sendOobCode` calls on a single registration when `eduflowproj.netlify.app` was not yet listed in Firebase Console Authorized Domains.
   - `Register.tsx`, `VerifyEmail.tsx`, `Login.tsx`, and `VerifyEmailModal.tsx` did **not** start a throttle cooldown when Firebase returned `auth/too-many-requests`, lacked `useRef` concurrency guards on resend handlers, and `Register.tsx` fell back to `authApi.resendVerification()` on Firebase throttle errors instead of surfacing the throttle cooldown honestly.
   - Firebase Identity Toolkit enforces strict per-IP / per-project `sendOobCode` rate limits (`auth/too-many-requests`) when repeated signups/resends hit `eduflow-d3196` from the same client/IP.
2. **Non-Atomic Registration State (`Register.tsx`):**
   - `Register.tsx` swallowed `auth/too-many-requests`, `auth/operation-not-allowed`, `auth/unauthorized-domain`, and `assertFirebaseConfigured()` errors during Step 1 (`registerWithFirebase`), creating a PostgreSQL-only user in Step 2 without a Firebase session. Conversely, if Step 2 (`authApi.register`) failed (e.g., duplicate username), the newly created Firebase user was left orphaned, blocking subsequent retries with `auth/email-already-in-use`.
3. **Cross-Browser / Incognito & Stale-Token Sync Defects (`VerifyEmail.tsx`, `AuthContext.tsx`, `Login.tsx`, `authRefresh.ts`):**
   - `VerifyEmail.tsx` and `AuthContext.tsx` called `getIdToken()` without `true` (force refresh), risked sending cached `email_verified: false` tokens, and `VerifyEmail.tsx` displayed `"Email Verified Successfully!"` even when opened in another browser/incognito (`firebaseAuth.currentUser === null`) without syncing PostgreSQL `is_verified`.
   - `VerifyEmail.tsx` included `emailInput` in `useEffect` deps, re-triggering link validation on every keystroke.
   - `AuthContext.tsx` held a stale `user === null` closure in `onAuthStateChanged` and returned `true` from `checkVerificationStatus()` even if `/auth/verify-firebase` failed.
   - `Login.tsx` fired `loginWithFirebase()` unawaited on `403` unverified-email errors instead of syncing already-verified cross-browser Firebase users.
   - `authRefresh.ts` omitted `/auth/verify-firebase` and `/auth/verify-email` from `EXCLUDED_AUTH_PATHS`.
4. **Backend Hardening & SMTP Outbox Bug (`security.py`, `auth_service.py`, `deps.py`, `email_service.py`):**
   - `email_service.py` `send_verification_email` lacked `return record` after successful SMTP delivery, falling through to `.dev_outbox/` disk writes.
   - `security.py` used substring `"securetoken.google.com" not in iss` and skipped missing `exp`; `auth_service.py` checked truthiness of `email_verified`; `deps.py` Bearer Firebase fallback did not reject unverified Firebase accounts (`403`).

---

## 2. Files Changed & Rationale

| File | Summary of Change |
| :--- | :--- |
| `frontend/src/services/firebaseAuth.ts` | Added `DEFAULT_RESEND_COOLDOWN_SECONDS` (`60`), `FIREBASE_THROTTLE_COOLDOWN_SECONDS` (`180`), `isFirebaseThrottleError()`, explicit non-retry on `auth/too-many-requests`, and safe error-code logging. |
| `frontend/src/pages/Register.tsx` | Aborts before PostgreSQL registration if `registerWithFirebase` fails; deletes orphaned `fbUser` if `authApi.register` fails; starts `60s` cooldown after initial send and `180s` cooldown on `auth/too-many-requests`; adds `isResendingRef` concurrency guard and interval cleanup; stops masking Firebase throttles with fallback claims. |
| `frontend/src/pages/VerifyEmail.tsx` | Removes `emailInput` from `useEffect` deps; uses `getIdToken(true)`; requires `/auth/verify-firebase` success before showing verified state; adds `needsLoginSync` cross-browser/incognito activation form; adds `isResendingRef` + `180s` throttle cooldown. |
| `frontend/src/pages/Login.tsx` | On `403` unverified-email error, awaits `loginWithFirebase()`, reloads, syncs `getIdToken(true)` -> `/auth/verify-firebase`, and completes login seamlessly if already verified in another browser; enforces `180s` cooldown on throttle. |
| `frontend/src/components/common/VerifyEmailModal.tsx` | Enforces `180s` cooldown on Firebase throttle errors. |
| `frontend/src/context/AuthContext.tsx` | Fixes stale `userRef` in `onAuthStateChanged`, uses `getIdToken(true)`, and returns `true` from `checkVerificationStatus()` only when backend sync confirms `is_verified`. |
| `frontend/src/services/authRefresh.ts` | Excludes `/auth/verify-firebase` and `/auth/verify-email` from 401 refresh interception. |
| `backend/app/core/security.py` | Enforces exact `iss == f"https://securetoken.google.com/{aud}"` and requires `exp` claim. |
| `backend/app/services/auth_service.py` | Enforces `claims.get("email_verified") is not True`. |
| `backend/app/api/deps.py` | Rejects unverified Firebase Bearer tokens (`None` / `403`). |
| `backend/app/services/email_service.py` | Adds `return record` after successful SMTP delivery. |
| `backend/tests/test_firebase_verification_regression.py` | Added 4 backend regression tests for issuer/exp, strict `email_verified`, `deps.py` 403 block, and SMTP outbox skip. |
| `frontend/tests/firebase_verification_regression.test.mjs` | Added 3 frontend unit tests for `authRefresh`, `firebaseAuth` throttle handling, and sync/rollback invariants. |

---

## 3. Before / After Request Flow

- **Before:** `Register` -> `createUserWithEmailAndPassword` (swallowed non-listed errors) -> `POST /auth/register` (no Firebase rollback on failure) -> `sendEmailVerification` (auto-retried on unauthorized continue-URI, no cooldown on `auth/too-many-requests`) -> `handleResend` (no `useRef` guard, fell back silently on throttle) -> `VerifyEmail` (skipped backend sync in incognito/other browser, used cached `getIdToken()`, re-ran on `emailInput` typing).
- **After:** `Register` -> `createUserWithEmailAndPassword` (aborts cleanly on any error) -> `POST /auth/register` (deletes orphaned `fbUser` if backend fails) -> single `sendEmailVerification` (`60s` cooldown on success, `180s` cooldown with zero retries on `auth/too-many-requests`) -> `VerifyEmail` (`getIdToken(true)` + strict backend sync, or cross-browser password-sync prompt) -> `Login` (auto-syncs cross-browser verified Firebase users on `403`).

---

## 4. Automated Test Results

- **Backend Auth, Firebase & Session Suites (`pytest`):**
  ```powershell
  cd backend; .\.venv_new\Scripts\python.exe -m pytest tests/test_auth_email_verification.py tests/test_phase9_firebase_security.py tests/test_phase10_token_session_security.py tests/test_phase11_persistent_jti.py tests/test_firebase_verification_regression.py -v
  ```
  - **Result:** **`44 passed, 29 warnings in 34.33s`**.
- **Frontend Lint, Typecheck, Unit Tests & Production Build (Re-verified in Follow-Up):**
  ```powershell
  cd frontend; npm.cmd run lint; npx.cmd tsc --noEmit; npm.cmd test; npm.cmd run build
  ```
  - `eslint`: **`0` warnings/errors**
  - `tsc --noEmit`: **`0` errors**
  - `npm.cmd test`: **`72 + 8 = 80 passed, 0 failed`** (`firebase_verification_regression.test.mjs` expanded to 4 regression test groups covering all 7 duplicate-registration & recovery scenarios)
  - `vite build`: **`✓ built in 14.90s`**

---

## 5. Final Account Consistency & Independent Review Findings

- **Firebase + PostgreSQL Consistency:** `Register.tsx` aborts before PostgreSQL registration if `registerWithFirebase()` fails, and rolls back (`fbUser.delete()`) if `authApi.register()` fails, preventing orphaned Firebase accounts (`auth/email-already-in-use`) and PostgreSQL-only half-states.
- **Recovery Paths:**
  - *Firebase verified in another browser / incognito without PostgreSQL sync:* `VerifyEmail.tsx` renders `needsLoginSync` password confirmation, and `Login.tsx` (`403` handler) awaits `loginWithFirebase()` -> `getIdToken(true)` -> `/auth/verify-firebase` -> retries `/auth/login` without creating another account.
  - *PostgreSQL-only verified users (seeded/grandfathered):* Unaffected; `/auth/login` authenticates directly via PostgreSQL + HS256 JWT.
  - *PostgreSQL unverified users without Firebase session:* `Login.tsx` / `VerifyEmail.tsx` / `VerifyEmailModal.tsx` fall back to `/auth/resend-verification` -> `/auth/verify-email`.
  - *Historical orphaned Firebase account without PostgreSQL record:* `Register.tsx` surfaces `auth/email-already-in-use` cleanly without false success; if no PostgreSQL record exists, `/auth/login` returns `401` (safe non-bypass; requires admin cleanup or different email).

---

## 6. Firebase Console Verification Status (`NOT VERIFIED`)

Firebase Console access is unavailable from this environment, so the following production settings remain **`NOT VERIFIED`**:
1. **Authentication -> Sign-in method -> Email/Password:** `NOT VERIFIED` (must be enabled in `eduflow-d3196`).
2. **Authentication -> Settings -> Authorized domains:** `NOT VERIFIED` (`eduflowproj.netlify.app` must be listed).
3. **Email action URL / continue URL settings:** `NOT VERIFIED` (`${origin}/verify-email` requires `eduflowproj.netlify.app` authorized).
4. **Remaining Production Risks:** Temporary per-IP `auth/too-many-requests` cooldowns from earlier production test runs; `frontend` changes are not yet deployed to Netlify (`NOT DEPLOYED`).

---

## 7. Files Changed During This Follow-Up

- `frontend/tests/firebase_verification_regression.test.mjs` — expanded explicit regression assertions for `auth/email-already-in-use`, `auth/too-many-requests`, duplicate registration/resend guards, backend failure rollback, email failure state, and cross-browser recovery.
- `docs/EDUFLOW_FIREBASE_REGISTRATION_PRODUCTION_FIX_REPORT.md` — updated with independent review findings, Firebase Console `NOT VERIFIED` disclosure, and final verdict.

---

## 8. Final Verdict

**CONDITIONAL PASS** — All account-consistency, throttling, cross-browser sync, and automated regression checks (**44 backend**, **80 frontend**, **0 lint/TS errors**, **clean Vite build**) **PASS** locally. Production sign-off requires verifying the 4 Firebase Console settings above (especially adding `eduflowproj.netlify.app` to Authorized Domains) and running 1 live signup + incognito verification smoke test after approved deployment.
