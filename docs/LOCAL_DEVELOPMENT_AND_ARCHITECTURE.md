# EduFlow 2.0 — Local Development, Architecture & Operations Guide

## 1. Architecture Overview
EduFlow 2.0 is a local-first, privacy-preserving adaptive learning platform built with:
- **Frontend (`frontend/`, port `5173`):** React 19 + TypeScript + Vite + Tailwind CSS + Three.js (`KnowledgeCore3D`) + Framer Motion (`MotionPrimitives`), unified under the **Warm Editorial (`#F4EBDD` / `#FAF6EE` / `#E76F45` / `#253B35` / `#D9A441`) & Cinematic Graphite (`#121413` / `#1C1F1D` / `#E6A65D`)** design system with **Preserved Banyan Leaf** opening choreography (`CinematicIntro.tsx` -> `LandingPage.tsx`). See [DESIGN_AND_MOTION_REFERENCES.md](DESIGN_AND_MOTION_REFERENCES.md) for full token and motion details.
- **Client-Side Computer Vision & Privacy:** MediaPipe Face Mesh (478 landmarks) runs locally in the browser (`ClientVisionEngine`, `useProctoringMonitor`). **Zero raw webcam frames or video pixels are ever uploaded or stored**—only derived geometric telemetry (EAR, MAR, Gaze, Head Pose) and boolean/count proctoring events are transmitted. When webcam permission is denied, hardware is unavailable, or tracking is paused, EduFlow records `INSUFFICIENT_DATA` (`confidence: 0.0`) with zero academic penalty.
- **ML Shadow / Research-Candidate Mode & Python vs. Browser ONNX Distinction:**
  - **Browser / Node Runtime (`onnxruntime-web` WASM):** `affectNetService.ts` runs `affectnet_enet_b0_dual.onnx` (with fallback to `affectnet_enet_b0.onnx`) in **Shadow Mode Only** (`inferShadow`) via `onnxruntime-web` WASM, emitting both 10-dim AffectNet logits and 1280-dim EfficientNet-B0 embeddings. `candidateBService.ts` consumes those 1280-dim embeddings + 12-dim MediaPipe kinematics over a 50-frame (5 Hz) causal window to run `candidate_b_g_raw.onnx` (`RESEARCH_CANDIDATE`, Platt-calibrated) strictly as non-authoritative shadow telemetry (`ml/experiments/`, `research/`). Browser/Node ONNX execution is verified via `frontend/tests/candidate_b_inference.test.mjs` and `frontend/src/services/__tests__/affectNetService.test.ts`.
  - **Python Research Runtime (`backend/.venv_new`):** `backend/.venv_new` runs PyTorch and research/validation scripts (such as `scratch/generate_research_artifacts.py` and `ml/tests/test_affectnet_validation.py`) **without requiring Python `onnxruntime`**.
- **Backend (`backend/`, port `8000`):** FastAPI + Pydantic v2 + SQLAlchemy 2.0 + Alembic (`k1l2m3n4o5p6` head) + PostgreSQL (with SQLite supported for isolated/disposable testing). Single-worker runtime (`--workers 1` / `WEB_CONCURRENCY=1`) is enforced at startup for in-process WebSocket signaling and adaptive session memory consistency.
- **AI Tutor, RAG & Deterministic Offline Fallback:** Supports Google Gemini Developer API (`AIza...` keys) and Vertex AI Express Mode (`AQ....` keys with `GOOGLE_GENAI_USE_VERTEXAI=true`, auto-detected for `AQ.` prefixes), multi-key rotation (`GeminiKeyManager` across `GEMINI_API_KEY` and `GEMINI_API_KEY_1..3`), course- and module-isolated RAG (`RAGService`), optional OpenAI (`AI_PROVIDER=openai`), and **deterministic offline fallback** (`AI_PROVIDER=offline`, missing/invalid keys, or network/quota errors) so tutoring, quizzes, and interventions remain operational offline.
- **Live Classes (Native WebRTC vs. Optional Zoom S2S OAuth):** Built-in native WebRTC signaling (`/ws/{class_token}` and `/ws/class/{room_id}`) is active by default. Optional Zoom meeting creation requires real Zoom Server-to-Server OAuth credentials (`ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`); placeholder credentials are ignored and `/api/v1/live-classes/capabilities` reports honest availability.

---

## 2. Local Setup & Environment Variables
1. Copy `.env.example` to `.env` at the repository root and `backend/.env.example` to `backend/.env` (keep placeholder secrets out of version control).
2. Key variables in `backend/app/core/config.py`:
   - **Runtime & Database:**
     - `ENVIRONMENT`: `development` (default; seeds demo accounts and allows `_ensure_dev_schema()`) or `production` (enforces `validate_production_security()` on `SECRET_KEY` >= 32 chars and non-default `DATABASE_URL`, and skips demo seeding).
     - `AUTO_CREATE_TABLES`: `true` (default) or `false`.
     - `WEB_CONCURRENCY`: `1` (keep `1`; multi-worker startup is blocked unless `ALLOW_UNSAFE_MULTI_WORKER=true`).
     - `DATABASE_URL`: PostgreSQL connection string (e.g. `postgresql+psycopg://<user>:<password>@localhost:5432/eduflow`) or SQLite for local dev.
     - `REDIS_URL`: `redis://localhost:6379/0`.
   - **AI & RAG:**
     - `AI_PROVIDER`: `gemini` (default), `openai`, or `offline`.
     - `GEMINI_API_KEY` and optional `GEMINI_API_KEY_1..3`: AI Studio (`AIza...`) or Vertex AI Express (`AQ....`) keys.
     - `GOOGLE_GENAI_USE_VERTEXAI`: `false` (auto-enabled for `AQ.` keys).
     - `GEMINI_MODEL`: `gemini-2.0-flash` (automatic fallback chain includes `gemini-2.5-flash`).
   - **Email, Verification & Password Reset:**
     - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_TLS`: When `SMTP_HOST` is empty, verification and password-reset emails fall back to the local dev outbox (`EMAIL_DEV_OUTBOX_DIR`, defaulting to `backend/.dev_outbox`, writing `reset_*.json` and logging `method="local_dev_outbox"`).
     - `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES`: `30` (single-use `jti` + password fingerprint `pw_fp`).
     - `EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS`: `24`, `EMAIL_RESEND_COOLDOWN_SECONDS`: `60`.
   - **Rate Limiting (`backend/app/services/rate_limit.py`):**
     - `RATE_LIMIT_ENABLED`: `true` (sliding-window limiter on auth and AI tutor endpoints returning `429` + `Retry-After`).
     - `RATE_LIMIT_AUTH_REQUESTS`: `30`, `RATE_LIMIT_AUTH_WINDOW_SECONDS`: `60`.
     - `RATE_LIMIT_TUTOR_REQUESTS`: `30`, `RATE_LIMIT_TUTOR_WINDOW_SECONDS`: `60`.
   - **Optional Zoom Integration:**
     - `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` (plus optional `ZOOM_SDK_KEY`, `ZOOM_SDK_SECRET`). Leave blank to use built-in native WebRTC.
   - **Frontend (`frontend/`):**
     - `VITE_API_URL=http://localhost:8000/api/v1` and optional `VITE_FIREBASE_*` keys for Firebase email verification.

---

## 3. Database Initialization & Migrations (`alembic upgrade head` vs. `_ensure_dev_schema()`)
- **Alembic Migrations (Recommended & Production Authority):**
  Always run `alembic` commands from `backend/`, where `alembic.ini` and `alembic/` reside:
  ```powershell
  cd backend
  .\.venv_new\Scripts\python.exe -m alembic upgrade head
  ```
  Current head revision: `k1l2m3n4o5p6`.
- **`_ensure_dev_schema()` Fallback (`backend/main.py`):**
  On import and FastAPI `lifespan` startup, `_ensure_dev_schema()` checks whether `ENVIRONMENT != "production"`, `AUTO_CREATE_TABLES=true`, and the `alembic_version` table is absent. Only when all three hold does it call `Base.metadata.create_all(bind=engine)` for disposable/fresh dev databases. Once `alembic upgrade head` has been run (creating `alembic_version`) or `ENVIRONMENT=production` is set, `_ensure_dev_schema()` is a no-op.

---

## 4. Starting & Stopping Locally
- **Backend (Port `8000`, single worker):**
  ```powershell
  cd backend
  .\.venv_new\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1
  ```
  Health endpoints: `GET http://127.0.0.1:8000/health` and `GET http://127.0.0.1:8000/api/v1/health`. Swagger UI: `http://127.0.0.1:8000/docs`.
- **Frontend (Port `5173`):**
  ```powershell
  cd frontend
  npm install
  npm run dev
  ```
  Open `http://localhost:5173`.

---

## 5. Testing Commands
- **Backend Automated Suite (`backend/tests/`):**
  ```powershell
  cd backend
  .\.venv_new\Scripts\python.exe -m pytest tests -q
  ```
- **Frontend Unit, ONNX WASM Inference & A11y Tests, Typecheck, Lint & Build (`frontend/`):**
  ```powershell
  cd frontend
  npm test
  npm run lint
  npx tsc --noEmit
  npm run build
  ```
  (`npm test` executes `node --test tests/*.test.mjs && node --experimental-strip-types --test src/services/__tests__/affectNetService.test.ts`.)
- **Frontend Playwright E2E Suite (`frontend/e2e/`):**
  ```powershell
  cd frontend
  npm run test:e2e
  ```
  - Configured in `frontend/playwright.config.ts` (defaults to `http://localhost:5173`, auto-starts `npm run dev` unless `PLAYWRIGHT_SKIP_WEBSERVER=1`; override target URL with `PLAYWRIGHT_BASE_URL`).
  - Uses `frontend/e2e/helpers/mockApi.ts` to intercept `/api/v1/**` for deterministic offline/CI runs.
  - If Playwright browsers/packages are not yet installed in your local `node_modules`, run `npm install -D @playwright/test && npx playwright install chromium` once in `frontend/` before running `npm run test:e2e`.

---

## 6. Demo Accounts (Local Seeded in Non-Production)
When `ENVIRONMENT` is not `production`, `seed_database()` in `backend/main.py` seeds:
- **Admin:** `admin@eduflow.ai` / `admin123`
- **Teacher:** `teacher@eduflow.ai` / `teacher123`
- **Student:** `student@eduflow.ai` / `student123`

---

## 7. Troubleshooting
- **Gemini 403 / 401 / Offline:** Ensure `AQ.` Vertex AI Express keys use `GOOGLE_GENAI_USE_VERTEXAI=true` (auto-detected by `GeminiKeyManager`), or supply a standard AI Studio `AIza...` key. When offline, unconfigured, or rate-limited, EduFlow automatically falls back to deterministic local responses.
- **Alembic `Path doesn't exist`:** Always run `alembic` commands from `backend/`, where `alembic.ini` resides.
- **Webcam Permission / Hardware Unavailable:** EduFlow continues normally in `INSUFFICIENT_DATA` mode (`confidence: 0.0`) with zero academic penalty, and live classrooms display actionable camera/microphone permission diagnostics.
- **Zoom Unavailable in Live Classes:** Without `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, and `ZOOM_CLIENT_SECRET`, Live Classes use built-in native WebRTC signaling and report Zoom as unavailable via `/api/v1/live-classes/capabilities`.
- **Python `onnxruntime` Not Installed in `backend/.venv_new`:** Expected; browser/Node ONNX inference runs via `onnxruntime-web` WASM in `frontend/`, while `backend/.venv_new` runs PyTorch and research validation scripts.
