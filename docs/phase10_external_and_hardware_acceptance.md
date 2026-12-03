# EduFlow 2.0 — Phase 10 External, Hardware & Infrastructure Acceptance Guide

**Date:** 2026-11-28  
**Branch:** `main`  
**Preflight Script:** [verify_local_acceptance.ps1](../scripts/verify_local_acceptance.ps1)  
**Companion Container/Webcam Procedure:** [pre_pilot_hardware_container_acceptance.md](../docs/pre_pilot_hardware_container_acceptance.md)

> [!IMPORTANT]
> **Strict Truthfulness Policy:** Only checks actually executed and observed passing in this repository are marked **PASSED**. Any check requiring physical hardware, live third-party credentials/network calls, or missing host binaries (`docker`, `psql`) is explicitly marked **UNVERIFIED / BLOCKED**.

---

## Current Host Capability Snapshot

Observed read-only on the current Windows development host:

| Capability | Status | Observed Detail |
|---|---|---|
| Python Virtual Environment | **AVAILABLE** | `backend\.venv_new\Scripts\python.exe` (`Python 3.12.10`) |
| Node.js & npm | **AVAILABLE** | `node` `v24.22.0`, `npm.cmd` `11.19.1` |
| Google Chrome | **AVAILABLE** | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| PostgreSQL TCP `127.0.0.1:5432` | **AVAILABLE** | Port `5432` open and accepting connections |
| `psql` CLI | **UNAVAILABLE** | `psql` not found on `PATH` |
| Docker / Docker Compose | **UNAVAILABLE** | `docker` CLI/daemon not installed on `PATH` |
| `.env` / `backend/.env` / `frontend/.env` | **PRESENT** | Core, Gemini, and Firebase keys present (values never printed); `ZOOM_*` keys not configured |

Run the read-only preflight script at any time to re-check prerequisites without printing secret values:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/verify_local_acceptance.ps1
```

---

## Category 1: Automated Checks Completed Locally

All Category 1 checks have been executed locally in prior phases (most recently documented in [phase9_security_remediation_report.md](../docs/phase9_security_remediation_report.md) and [phase8_acceptance_security_and_quality_report.md](../docs/phase8_acceptance_security_and_quality_report.md)) using local virtual environments, SQLite/isolated PostgreSQL, and deterministic mocks.

| Check | Status | Command | Observed Result |
|---|---|---|---|
| **Backend Pytest Suite** | **PASSED** | `cd backend && .\.venv_new\Scripts\python.exe -m pytest tests -q` | **292 passed, 0 failed** (includes Phase 6/7/8/9 & integrated legacy tests) |
| **Frontend Unit & Parity Tests** | **PASSED** | `cd frontend && npm.cmd test` | **44 passed, 0 failed** (`36/36` `.test.mjs` + `8/8` `affectNetService.test.ts`) |
| **Frontend TypeScript / Lint / Build** | **PASSED** | `cd frontend && .\node_modules\.bin\tsc.cmd --noEmit && npm.cmd run lint && npm.cmd run build` | **0 TS errors, 0 ESLint warnings, build exit 0** |
| **Playwright E2E Suite** | **PASSED** | `cd frontend && npm.cmd run test:e2e` | **13 passed, 0 failed** (Vite dev server + Chrome + mocked API/webcam) |
| **ML AffectNet Validation** | **PASSED** | `cd backend && .\.venv_new\Scripts\python.exe -m pytest ..\ml\tests\test_affectnet_validation.py -q` | **6 passed, 0 failed** (ONNX export contract) |
| **PostgreSQL Migration Data Preservation** | **PASSED** | `cd backend && .\.venv_new\Scripts\python.exe -m pytest tests/test_legacy_integrated_migration_data_preservation.py -q` | **2 passed, 0 failed** against `localhost:5432` (`eduflow_iso_test_db`) |

---

## Category 2: Physical Hardware Checks — **UNVERIFIED / BLOCKED**

**Status:** **UNVERIFIED / BLOCKED**  
**Reason:** Automated frontend unit tests and Playwright E2E tests use mocked `getUserMedia` / `useWebcamFaceMesh` streams. Real physical USB/integrated webcam hardware, OS camera permissions, hardware disconnect/reconnect, and real-world lighting/multi-face scenarios have **not** been executed.

### Prerequisites
- Physical USB or integrated webcam connected and enabled in Windows/macOS Privacy settings.
- Desktop Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) on a secure context (`http://localhost:5173` or `http://localhost`).
- Backend and frontend dev servers running locally:
  ```powershell
  # Terminal 1 (Backend)
  cd backend
  .\.venv_new\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000

  # Terminal 2 (Frontend)
  cd frontend
  npm.cmd run dev -- --host 127.0.0.1 --port 5173
  ```

### Manual Hardware Acceptance Checklist

Open `http://localhost:5173`, sign in as a student, open a course in `LearningPlayer`, and open Chrome DevTools (`Console` + `Network` tabs).

| # | Check Area | Step-by-Step Procedure | Expected Outcome | Status |
|---|---|---|---|---|
| 2.1 | **Physical Webcam Permission Grant & Deny/Revoke** | 1. Click **Start Camera** in `WebcamMonitor` and click **Allow**.<br>2. Revoke camera permission in Chrome site settings (lock icon -> Camera -> Block) and click **Retry Camera**. | 1. Status becomes `CONNECTED`; live FPS > 0; cyan MediaPipe Face Mesh landmarks render on `<canvas>`.<br>2. Status transitions to `PERMISSION_DENIED` / `OFFLINE`; `AffectiveContext` emits `INSUFFICIENT_DATA` with `null` metrics; video playback continues without penalty. | ☐ **UNVERIFIED** |
| 2.2 | **Unplug / Replug Recovery** | 1. While `CONNECTED`, physically unplug the USB webcam (or disable camera in OS Device Manager).<br>2. Reconnect/re-enable the camera and click **Start Camera** / **Retry Camera** without refreshing the page. | 1. `track.onended` fires; status transitions to `OFFLINE`; tracks stopped and `srcObject` cleared.<br>2. Camera re-initializes to `CONNECTED` without full-page reload. | ☐ **UNVERIFIED** |
| 2.3 | **No-Face & Multi-Face Detection** | 1. Cover the lens or step completely out of frame for 10 seconds.<br>2. Have a second person step into the camera frame alongside the student. | 1. No uncaught exceptions; state falls back gracefully when no face is detected.<br>2. Multi-face condition is detected/handled cleanly without crashing `visionEngine` or `useProctoringMonitor`. | ☐ **UNVERIFIED** |
| 2.4 | **Long Session Stability & Privacy** | 1. Keep `LearningPlayer` + `WebcamMonitor` `CONNECTED` for 15–30 minutes (including switching tabs for 30s and returning).<br>2. Inspect DevTools `Network` tab (`Fetch/XHR` & `WS`) and `Memory` snapshot.<br>3. Navigate back to Dashboard (unmount `LearningPlayer`). | 1. Zero uncaught Console errors, stable FPS/heap, no runaway timers.<br>2. Zero `image/*`, `Blob`, base64 frame strings, or raw video frames transmitted.<br>3. Camera hardware indicator LED turns off immediately on unmount. | ☐ **UNVERIFIED** |

---

## Category 3: External Credential Checks — **UNVERIFIED / BLOCKED**

**Status:** **UNVERIFIED / BLOCKED**  
**Reason:** Automated tests mock Firebase RS256 certificate verification, Gemini API responses (falling back to deterministic offline responses), and Zoom S2S OAuth/Meeting SDK calls. Live external network/credential checks have **not** been executed.

### 3A. Live Firebase Project RS256 Auth — **UNVERIFIED / BLOCKED**

- **Prerequisite Check:** Ensure `FIREBASE_PROJECT_ID` (backend) and `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` (frontend) point to a real test Firebase project.
- **Checklist:**
  1. Start backend (`127.0.0.1:8000`) and frontend (`127.0.0.1:5173`).
  2. Sign in via Firebase Auth in the browser UI and capture the live `idToken` from the client network request or browser console.
  3. Verify backend RS256 verification against live Google x509 certs:
     ```powershell
     # Replace <LIVE_FIREBASE_ID_TOKEN> in memory only — never commit tokens
     curl.exe -i -X POST http://127.0.0.1:8000/api/v1/auth/verify-firebase `
       -H "Content-Type: application/json" `
       -d '{"id_token":"<LIVE_FIREBASE_ID_TOKEN>"}'
     ```
  4. **Expected:** `200 OK` with EduFlow JWT `access_token` and `refresh_token`; tampered/expired token returns `401`; unverified email returns `403`.

### 3B. Live Gemini API Smoke Check — **UNVERIFIED / BLOCKED**

- **Prerequisite Check:** `GEMINI_API_KEY` (and optional `GEMINI_API_KEY_1`) must be valid non-revoked keys in `backend/.env` with outbound HTTPS access to Google Generative Language API.
- **Checklist:**
  1. Start backend (`127.0.0.1:8000`) and verify configuration without printing key values:
     ```powershell
     cd backend
     .\.venv_new\Scripts\python.exe -c "from app.core.config import settings; print('AI_PROVIDER=', settings.AI_PROVIDER, 'KEY_SET=', bool(settings.GEMINI_API_KEY), 'MODEL=', settings.GEMINI_MODEL)"
     ```
  2. Authenticate via `POST /api/v1/auth/login` to obtain a bearer token.
  3. Send a live tutor/explainer request (`POST /api/v1/tutor/ask` or `POST /api/v1/explainer/ask`) and confirm the response is generated by the live Gemini model (not the deterministic offline fallback message).
  4. Confirm no API keys appear in backend stdout logs.

### 3C. Live Zoom S2S OAuth & Meeting SDK — **UNVERIFIED / BLOCKED**

- **Current State:** `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_SDK_KEY`, and `ZOOM_SDK_SECRET` are **not configured** in `.env` or `backend/.env` (native WebRTC mode is active by default).
- **Checklist (when Zoom credentials are provisioned):**
  1. Populate all 5 `ZOOM_*` variables in `backend/.env` (never commit them).
  2. Restart backend and create a live class as a teacher (`POST /api/v1/live-classes`).
  3. Verify `zoom_service.py` obtains a live Server-to-Server OAuth token, creates a real Zoom meeting ID/join URL, and generates a valid Meeting SDK signature (`POST /api/v1/live-classes/{id}/zoom-signature` or equivalent live endpoint).
  4. Join the meeting from a browser session and confirm host/participant roles work as expected.

---

## Category 4: Unavailable Infrastructure Checks — **UNVERIFIED / BLOCKED**

**Status:** **UNVERIFIED / BLOCKED**  
**Reason:** `docker` CLI/daemon and `psql` CLI are **not installed** on the current host (`docker --version` and `psql --version` both failed). Therefore, the full-stack containerized deployment (`docker-compose.yml` + `nginx.conf` + `celery_worker`) has **not** been built or tested.

### Prerequisites on Acceptance Host
- Docker Engine 24+ and Docker Compose v2 (`docker compose version`)
- `psql` CLI (optional, for direct DB inspection) and `curl.exe`
- Isolated disposable env file (`$env:TEMP\eduflow.env.acceptance`) and Compose project name (`-p eduflow_acceptance`) so the local dev database is never touched.

### Container & Nginx Acceptance Checklist

Full step-by-step instructions are maintained in [pre_pilot_hardware_container_acceptance.md](../docs/pre_pilot_hardware_container_acceptance.md). Summary verification sequence:

| # | Check | Command | Expected Outcome | Status |
|---|---|---|---|---|
| 4.1 | **Build & Start Isolated Stack** | `docker compose -p eduflow_acceptance --env-file "$env:TEMP\eduflow.env.acceptance" up -d --build` | All 5 services (`postgres`, `redis`, `backend`, `celery_worker`, `frontend`) reach `Up` / `healthy`; Alembic upgrades to head; `--workers 1` enforced. | ☐ **UNVERIFIED** |
| 4.2 | **Nginx & Backend Health** | `curl.exe -i http://localhost/ && curl.exe -i http://localhost/api/v1/health` | `HTTP/1.1 200 OK` for SPA `index.html` and `{"status":"healthy","database":"connected",...}`. | ☐ **UNVERIFIED** |
| 4.3 | **`/media/` HTTP Range & Persistence** | `curl.exe -i -H "Range: bytes=0-1023" http://localhost/media/uploads/videos/acceptance_probe.bin` | `HTTP/1.1 206 Partial Content`, `Accept-Ranges: bytes`, persists across `restart`. | ☐ **UNVERIFIED** |
| 4.4 | **WebSocket Upgrade via Nginx** | `websocat -v ws://localhost/ws/class/acceptance-room-1` (with valid `?token=`) | `101 Switching Protocols` without Nginx `400`/`502`; unauthenticated requests rejected with `4001`. | ☐ **UNVERIFIED** |
| 4.5 | **Isolated Cleanup** | `docker compose -p eduflow_acceptance --env-file "$env:TEMP\eduflow.env.acceptance" down -v --remove-orphans` | Acceptance containers and volumes removed cleanly without touching dev DB. | ☐ **UNVERIFIED** |

---

## Sign-Off Record Template

| Category | Executed By | Date | Host / Browser / Camera | Verdict | Notes |
|---|---|---|---|---|---|
| Category 1 (Automated Local) | Automated Suite | 2026-11-28 | Windows, Chrome, Python 3.12.10, Node 24.22.0 | **PASSED** | 292 BE + 44 FE + 13 E2E + 6 ML + 2 PG |
| Category 2 (Physical Webcam) | *Pending* | — | — | **UNVERIFIED / BLOCKED** | Requires physical camera + human tester |
| Category 3 (External Credentials) | *Pending* | — | — | **UNVERIFIED / BLOCKED** | Requires live Firebase/Gemini/Zoom creds |
| Category 4 (Docker + Nginx) | *Pending* | — | — | **UNVERIFIED / BLOCKED** | `docker` CLI/daemon unavailable on host |
