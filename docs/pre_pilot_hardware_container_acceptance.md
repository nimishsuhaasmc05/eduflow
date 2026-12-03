# EduFlow 2.0 — Pre-Pilot Physical Hardware & Container Acceptance Procedure

**Purpose:** Repeatable, non-destructive acceptance procedure for verifying the two remaining pre-pilot gaps that cannot be automated in the current build environment:
1. **Isolated Docker & Nginx Container Runtime** (Workstream A)
2. **Physical Webcam Lifecycle & Privacy** (Workstream B)

> [!IMPORTANT]
> **Safety Rule:** Never run these procedures against the normal development database (`localhost:5432`) or default Compose project. Always use an isolated Compose project name (`eduflow_acceptance`) and a disposable `.env.acceptance` file with test-only credentials.

---

## 1. Host Prerequisites

### Container Acceptance Host
- Docker Engine 24+ and Docker Compose v2 (`docker compose version`)
- `curl` (for HTTP, `/health`, and `/media/` Range checks)
- `websocat` or Python `websockets` (for `/ws/` WebSocket handshake checks)
- Free host ports `80`, `8000`, `5432`, `6379` (or use the isolated port-override file in §2.2 if a local PostgreSQL/Redis/Nginx instance is already bound)

### Physical Webcam Acceptance Host
- Physical USB or integrated webcam connected and enabled in OS privacy settings
- Desktop Chrome or Edge (latest stable)
- Secure Context: `http://localhost` (Nginx container) or `http://localhost:5174` / HTTPS (`window.isSecureContext === true`)

---

## 2. Workstream A — Isolated Docker Acceptance

### 2.1 Create Disposable Environment File (Test-Only Credentials)

Create a temporary `.env.acceptance` outside Git tracking (or in `%TEMP%` / `/tmp`) so `.env` is never modified:

```powershell
# PowerShell (Windows)
$EnvFile = "$env:TEMP\eduflow.env.acceptance"
@"
ENVIRONMENT=production
WEB_CONCURRENCY=1
POSTGRES_DB=eduflow_acceptance_db
POSTGRES_USER=eduflow_accept_user
POSTGRES_PASSWORD=accept_only_test_pw_9941
SECRET_KEY=acceptance_test_secret_key_not_for_production_use_0123456789abcdef
AI_PROVIDER=gemini
GEMINI_API_KEY=replace_with_test_key_or_leave_empty_for_container_check
GEMINI_MODEL=gemini-2.0-flash
FRONTEND_URL=http://localhost
"@ | Set-Content -Path $EnvFile -Encoding UTF8
```

> [!CAUTION]
> Never print `.env.acceptance` or `GEMINI_API_KEY` / `SECRET_KEY` values in terminal logs or acceptance reports.

### 2.2 Port & Container Name Isolation Check

`docker-compose.yml` defines fixed `container_name` values (`eduflow_postgres`, `eduflow_redis`, `eduflow_backend`, `eduflow_celery`, `eduflow_frontend`) and host ports (`5432`, `6379`, `8000`, `80`).
- Verify no existing development containers or local PostgreSQL service are occupying those names/ports before starting:
  ```powershell
  docker ps -a --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  ```
- If local PostgreSQL is already running on `5432`, stop only if safe, or run on an isolated Docker host/VM so the development database on `localhost:5432` is never touched.

### 2.3 Build & Start the Isolated Stack

```powershell
docker compose -p eduflow_acceptance --env-file "$env:TEMP\eduflow.env.acceptance" build --no-cache
docker compose -p eduflow_acceptance --env-file "$env:TEMP\eduflow.env.acceptance" up -d
```

**Expected outcomes:**
- `backend/Dockerfile` installs `libgl1` (Debian Bookworm compatible) with exit code `0`.
- `frontend/Dockerfile` runs `npm ci` and `npm run build` with exit code `0`.
- `postgres`, `redis`, `backend`, `celery_worker`, and `frontend` reach `Up` / `healthy` state:
  ```powershell
  docker compose -p eduflow_acceptance ps
  ```
- Backend startup logs show Alembic upgrade to head `h8i9j0k1l2m3` and single-worker Uvicorn (`--workers 1`):
  ```powershell
  docker compose -p eduflow_acceptance logs backend --tail 50
  ```

### 2.4 Endpoint & Health Verification

```powershell
# Direct backend health
curl.exe -i http://localhost:8000/health
curl.exe -i http://localhost:8000/api/v1/health

# Proxied through Nginx (frontend container on port 80)
curl.exe -i http://localhost/
curl.exe -i http://localhost/api/v1/health
```

**Expected outcomes:**
- `/health` and `/api/v1/health` return `HTTP/1.1 200 OK` with `{"status":"healthy","database":"connected","environment":"production","single_worker_enforced":true}`.
- `http://localhost/` returns `HTTP/1.1 200 OK` with `index.html`.

### 2.5 Gemini Configuration Verification (No Secret Leakage)

Verify the environment keys are injected into both `backend` and `celery_worker` without printing secret values:

```powershell
docker compose -p eduflow_acceptance exec backend python -c "import os; print('AI_PROVIDER=', os.getenv('AI_PROVIDER'), 'GEMINI_KEY_SET=', bool(os.getenv('GEMINI_API_KEY')), 'MODEL=', os.getenv('GEMINI_MODEL'))"
docker compose -p eduflow_acceptance exec celery_worker python -c "import os; print('AI_PROVIDER=', os.getenv('AI_PROVIDER'), 'GEMINI_KEY_SET=', bool(os.getenv('GEMINI_API_KEY')), 'MODEL=', os.getenv('GEMINI_MODEL'))"
```

**Expected outcome:** Both print `AI_PROVIDER= gemini GEMINI_KEY_SET= True MODEL= gemini-2.0-flash` (or `False` if intentionally testing without a key), with zero secret material printed.

### 2.6 `/media/` HTTP Range & Persistence Verification

1. Create a small deterministic test file inside the `media_data` volume via `backend`:
   ```powershell
   docker compose -p eduflow_acceptance exec backend python -c "from pathlib import Path; p = Path('/app/media/uploads/videos/acceptance_probe.bin'); p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(b'EDUFLOW_RANGE_TEST_' * 200); print('SIZE=', p.stat().st_size)"
   ```
2. Probe `/media/` through Nginx with an HTTP `Range` header:
   ```powershell
   curl.exe -i -H "Range: bytes=0-1023" http://localhost/media/uploads/videos/acceptance_probe.bin
   ```
   **Expected outcome:** `HTTP/1.1 206 Partial Content`, `Content-Range: bytes 0-1023/...`, `Accept-Ranges: bytes`, and `Content-Length: 1024`.
3. Verify `media_data` persistence across container restart:
   ```powershell
   docker compose -p eduflow_acceptance restart backend celery_worker
   curl.exe -s -o NUL -w "HTTP_CODE=%{http_code}\n" -H "Range: bytes=0-15" http://localhost/media/uploads/videos/acceptance_probe.bin
   ```
   **Expected outcome:** `HTTP_CODE=206` after restart.

### 2.7 `/ws/` WebSocket Upgrade Verification

Verify both `/ws/` (direct signaling route `backend/main.py:119`) and `/api/` WebSocket upgrade (`nginx.conf`):

```powershell
# Using Python websockets (run inside backend or host Python with websockets installed)
python -c "import asyncio, websockets; asyncio.run((lambda: websockets.connect('ws://localhost/ws/class/acceptance-room-1'))())"
```

Or with `websocat`:
```powershell
websocat -v ws://localhost/ws/class/acceptance-room-1
```

**Expected outcome:** HTTP `101 Switching Protocols` handshake succeeds without Nginx `400`/`502` or premature disconnect.

### 2.8 Staging E2E Against Isolated Stack

If running `verify_staging_e2e.py` against this isolated stack, point it at the isolated container URL (`http://localhost:8000` / `http://localhost`) and ensure it does not reference `localhost:5432` dev data.

---

## 3. Workstream B — Physical Webcam Acceptance

### Tested Automatically vs. Requiring Physical Hardware

- **Verified by automated tests (`19/19` Node tests):** Mocked `getUserMedia` `PERMISSION_DENIED` handling, mocked `track.onended`/`onmute`/`onunmute` lifecycle cleanup, `INSUFFICIENT_DATA` with `null` metrics when camera is unavailable, 90s sustained threshold, 3-question isolated check-in, and 300s cooldown.
- **Requires manual physical-hardware verification:** Real browser `getUserMedia` permission prompts, physical USB/built-in camera disconnect/reconnect, OS tab-background throttling, and visual inspection of MediaPipe Face Mesh overlay.

### Manual Browser Webcam Checklist

Open `http://localhost` (or `http://localhost:5174`), log in as a student, open a course in `LearningPlayer`, and open Browser DevTools (`Console` + `Network` tabs).

| # | Scenario | Action | Expected Outcome | Pass/Fail |
|---|---|---|---|---|
| 1 | **Permission granted** | Click **Start Camera** in `WebcamMonitor`; click **Allow** in browser prompt. | Status becomes `CONNECTED`; live FPS > 0 and cyan Face Mesh landmarks render on `<canvas>`. | ☐ |
| 2 | **Permission denied / revoked** | Revoke camera permission in browser site settings (or deny on prompt) and click **Retry Camera**. | Status transitions to `PERMISSION_DENIED` (or `OFFLINE` on revoke); `AffectiveContext` emits `primary_state: INSUFFICIENT_DATA` with `null` metrics; learning player continues uninterrupted without penalty. | ☐ |
| 3 | **Camera unplugged while active** | While `CONNECTED`, physically unplug USB camera (or disable camera device in OS). | `track.onended` fires (`[Edu-Flow][MediaPipe] Webcam track ended...`); status transitions to `OFFLINE`; stream tracks stopped and `srcObject` cleared. | ☐ |
| 4 | **Camera reconnected** | Reconnect USB camera and click **Start Camera** / **Retry Camera** (do **not** refresh the page). | Camera re-initializes and returns to `CONNECTED` without full-page reload. *(Note: `ondevicechange` auto-reconnect is not implemented; manual click of Start/Retry Camera is expected.)* | ☐ |
| 5 | **Tab backgrounded & restored** | Switch to another browser tab for 15–30 seconds, then return to EduFlow tab. | No uncaught exceptions in Console; frame loop resumes cleanly or handles `onmute`/`onunmute` gracefully. | ☐ |
| 6 | **LearningPlayer unmounted / closed** | Navigate away from `LearningPlayer` (e.g., back to Dashboard). | `LearningPlayer` unmount `useEffect` calls `stopWebcam()`; browser camera indicator LED turns off immediately. | ☐ |
| 7 | **Camera unavailable = no penalty** | Leave camera off (`OFFLINE` / `PERMISSION_DENIED`) while watching video normally. | No zero-attention assumption, no negative affective telemetry penalties, and student progress/video playback remain normal. | ☐ |
| 8 | **Adaptive check-in thresholds** | Trigger qualifying sustained signals for **90 seconds** (or verify server-authoritative heartbeat accumulation). | Non-blocking check-in banner appears; accepting opens a **3-question** check-in modal; completing or dismissing enforces a **300-second** module cooldown. | ☐ |
| 9 | **No raw webcam frames transmitted** | Inspect DevTools `Network` tab (`Fetch/XHR` & `WS`) during 60s of `CONNECTED` monitoring. | Only lightweight JSON affective/heartbeat payloads are sent; zero `image/*`, `Blob`, base64 frame strings, or raw video frames are transmitted or persisted. | ☐ |

---

## 4. Evidence to Record

Attach the following to the pilot sign-off record:
- Output of `docker compose -p eduflow_acceptance ps` and exit code (`0`)
- `curl.exe -i` outputs for `/health`, `/api/v1/health`, and `/media/...` (`206 Partial Content`)
- WebSocket `101 Switching Protocols` handshake confirmation
- Completed Webcam Checklist (§3) with tester name, browser version, OS, camera model, and date
- Confirmation that zero raw secrets or raw webcam frames appeared in logs/network captures

---

## 5. Isolated Cleanup (Safe — Never Touches Dev DB or Default Project)

Run **only** against `eduflow_acceptance` and the temporary `.env.acceptance` file:

```powershell
docker compose -p eduflow_acceptance --env-file "$env:TEMP\eduflow.env.acceptance" down -v --remove-orphans
Remove-Item "$env:TEMP\eduflow.env.acceptance" -ErrorAction SilentlyContinue
```

> [!WARNING]
> Do **not** run `docker system prune -a --volumes` or `docker compose down -v` without `-p eduflow_acceptance` on a shared development host.

---

## 6. Troubleshooting

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `Conflict. The container name "/eduflow_postgres" is already in use` | Existing dev stack is using fixed `container_name` in `docker-compose.yml` | Stop the conflicting dev stack (`docker compose down` without `-v`) or run acceptance on a clean host |
| `Bind for 0.0.0.0:5432 failed: port is already allocated` | Local PostgreSQL is listening on `5432` | Run acceptance on a clean host/VM without local PostgreSQL bound to `5432` |
| `/health` returns `503` | `postgres` not ready or migration failed | Check `docker compose -p eduflow_acceptance logs backend` |
| `/media/` returns `404` or `200` instead of `206` | `media_data` volume not mounted or Nginx `/media/` block missing | Verify `nginx.conf` matches `frontend/nginx.conf` and `media_data:/app/media` is mounted |
| `INSECURE_CONTEXT` in browser | Accessing app via LAN IP over plain `http://` | Open via `http://localhost` or configure HTTPS |
