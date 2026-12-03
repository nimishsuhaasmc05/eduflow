# EduFlow 2.0 — Phase 11B CI Workflow & Local Acceptance Report

**Date:** 2026-11-28  
**CI Workflow:** [.github/workflows/ci.yml](../.github/workflows/ci.yml)  
**Preflight Script:** [verify_local_acceptance.ps1](../scripts/verify_local_acceptance.ps1)  
**Reference Acceptance Guide:** [phase10_external_and_hardware_acceptance.md](../docs/phase10_external_and_hardware_acceptance.md)

> [!IMPORTANT]
> Only checks executed and observed passing in this session are marked **PASSED**. Any check requiring physical hardware, live external credentials, or missing host binaries (`docker`, `psql`) is marked **BLOCKED / UNVERIFIED**.

---

## 1. GitHub Actions CI Workflow (`.github/workflows/ci.yml`)

Created [.github/workflows/ci.yml](../.github/workflows/ci.yml) triggered on `push` and `pull_request` to `main` and `master`. It contains **no** deploy, publish, or hosting jobs and requires **no** private Firebase, Gemini, or Zoom secrets.

| Job | Runner & Runtime | Steps |
|---|---|---|
| `backend-tests` | `ubuntu-latest`, Python `3.12` | Install `backend/requirements.txt`, run `pytest tests -q` in `backend/` with non-secret CI test env vars (`ENVIRONMENT=test`, `DATABASE_URL=sqlite:///./ci_test.db`, `AUTO_CREATE_TABLES=true`) |
| `frontend-checks` | `ubuntu-latest`, Node `22` | Run `npm ci`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `npm test` in `frontend/` (Node 22 is used because `npm test` invokes `node --experimental-strip-types`) |
| `ml-inference-validation` | `ubuntu-latest`, Python `3.12` | Install `backend/requirements.txt` and `onnxruntime`, run `pytest ml/tests/test_affectnet_validation.py -q` |

- **YAML Syntax Verification:** **PASSED** via `backend\.venv_new\Scripts\python.exe -c "import yaml; data = yaml.safe_load(open('.github/workflows/ci.yml')); print('YAML valid, jobs:', list(data['jobs'].keys()))"` → `YAML valid, jobs: ['backend-tests', 'frontend-checks', 'ml-inference-validation']`.
- **Repository Tracking Note:** `.gitignore` currently ignores `ml/`, `*.pt`, and `*.onnx`. Local execution of `ml/tests/test_affectnet_validation.py` passes with the local weights/test files present, whereas a clean GitHub Actions checkout will require `ml/tests/test_affectnet_validation.py` and its model fixtures/weights to be tracked or fetched if `ml-inference-validation` is expected to run on remote runners.

---

## 2. Local Preflight Check (`scripts/verify_local_acceptance.ps1`)

Executed `powershell -ExecutionPolicy Bypass -File scripts\verify_local_acceptance.ps1` (read-only, secret values redacted):

| Check | Status | Observed Detail |
|---|---|---|
| `backend\.venv_new` | **PASS** | `Python 3.12.10` |
| `Node.js` / `npm` | **PASS** | `Node.js v24.22.0`, `npm 11.19.1` |
| `Google Chrome` | **PASS** | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| `PostgreSQL TCP 127.0.0.1:5432` | **PASS** | Port is open and accepting connections |
| `psql CLI` | **WARN** | `psql` not found on `PATH` |
| `Docker CLI` | **BLOCKED** | `docker` not found on `PATH` (Category 4 container acceptance blocked on this host) |
| `.env` / `backend\.env` / `frontend\.env` | **PASS** | `20` / `13` / `8` keys defined; required backend & frontend keys set |
| `Zoom S2S/SDK Keys` | **WARN** | `0/5` keys set (native WebRTC active; live Zoom S2S acceptance blocked) |

**Preflight Summary:** `Blocked items: 1 | Warnings: 2` (exit code `0`).

---

## 3. Locally Verified Automated Checks (Executed This Session)

| Check | Status | Command | Observed Result |
|---|---|---|---|
| **CI YAML Syntax** | **PASSED** | `backend\.venv_new\Scripts\python.exe -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"` | Valid YAML; 3 jobs parsed |
| **Backend Pytest Suite** | **PASSED** | `cd backend; .\.venv_new\Scripts\python.exe -m pytest tests -q` | **316 passed**, 185 warnings, 0 failed (`117.69s`) |
| **Frontend Typecheck** | **PASSED** | `cd frontend; .\node_modules\.bin\tsc.cmd --noEmit` | Exit code `0` (0 TS errors) |
| **Frontend ESLint** | **PASSED** | `cd frontend; npm.cmd run lint` | Exit code `0` (0 warnings) |
| **Frontend Unit & Parity Tests** | **PASSED** | `cd frontend; npm.cmd test` | **44 passed**, 0 failed (`36/36` `tests/*.test.mjs` + `8/8` `affectNetService.test.ts`) |
| **Frontend Production Build** | **PASSED** | `cd frontend; npm.cmd run build` | Vite build succeeded (`16.12s`, exit code `0`) |
| **ML AffectNet Validation** | **PASSED** | `cd backend; .\.venv_new\Scripts\python.exe -m pytest ..\ml\tests\test_affectnet_validation.py -q` | **6 passed**, 0 failed (`10.71s`) |

*(Playwright E2E and PostgreSQL migration data preservation suites were not re-run in this session; see [phase10_external_and_hardware_acceptance.md](../docs/phase10_external_and_hardware_acceptance.md) for their prior Phase 10 results.)*

---

## 4. Remaining Blocked / Unverified Checks

Per [phase10_external_and_hardware_acceptance.md](../docs/phase10_external_and_hardware_acceptance.md), the following categories remain **BLOCKED / UNVERIFIED** on this host:

1. **Physical Webcam & OS Camera Hardware (Category 2):** Automated frontend tests mock `getUserMedia` / `useWebcamFaceMesh`. Real USB/integrated webcam permission grant/revoke, unplug/replug recovery, no-face/multi-face hardware testing, and 15–30 minute session stability require physical hardware and manual verification.
2. **Live External Credentials (Category 3):**
   - **Firebase RS256 Auth:** Backend tests mock Google x509 certificate verification; live browser-to-backend `id_token` verification was not executed.
   - **Gemini API:** Live outbound Generative Language API requests were not executed (automated tests use offline/mocked responses).
   - **Zoom S2S OAuth & Meeting SDK:** `0/5` `ZOOM_*` keys are configured in `.env` / `backend/.env`.
3. **Docker, Docker Compose & Nginx Stack (Category 4):** `docker` CLI/daemon and `psql` CLI are not installed on this Windows host, so `docker compose up -d --build`, Nginx `/media/` Range requests, and Nginx WebSocket upgrade checks remain blocked until run on a Docker-enabled host.
