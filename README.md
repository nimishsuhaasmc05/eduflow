# 🎓 Edu-Flow: Affective-Feedback Closed-Loop System for Generative Adaptive Learning

[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.141+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.2+-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4+-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![ONNX Runtime Web](https://img.shields.io/badge/ONNX_Runtime_Web-WASM-005CED?style=for-the-badge&logo=onnx&logoColor=white)](https://onnxruntime.ai/)
[![Docker](https://img.shields.io/badge/Docker-Enabled-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)

---

## 📌 Executive Overview

**Edu-Flow 2.0** is a local-first, privacy-preserving adaptive learning platform that combines client-side computer vision (MediaPipe Face Mesh + `onnxruntime-web` AffectNet/Candidate B shadow telemetry), evidence-based closed-loop interventions, and Generative AI (**Google Gemini** with course- and module-isolated Retrieval-Augmented Generation, plus deterministic offline fallback).

Its interface is unified under the **Warm Editorial (`#F4EBDD` / `#FAF6EE` / `#E76F45` / `#253B35` / `#D9A441`) & Cinematic Graphite (`#121413` / `#1C1F1D` / `#E6A65D`)** design system, opening with the **Preserved Banyan Leaf** 3D choreography (`CinematicIntro.tsx` -> `LandingPage.tsx`).

When webcam access is enabled by the learner, browser-side geometry (EAR, MAR, Gaze, Head Pose) and optional shadow-mode ONNX inference are processed strictly in transient browser memory—**raw video frames never leave the browser**. When the camera is unavailable, denied, or paused, EduFlow operates seamlessly in `INSUFFICIENT_DATA` mode (`confidence: 0.0`) with zero academic penalty.

---

## 🏗️ System Architecture & Closed-Loop Flow

```mermaid
flowchart TD
    subgraph Client ["Client Device (Browser Memory - Privacy Preserved)"]
        Cam["Webcam Stream (Optional)"] --> MP["MediaPipe 3D Face Mesh (478 Landmarks)"]
        MP --> Geo["Geometric Kinematics (EAR, MAR, Gaze, Head Pose)"]
        Cam --> Shadow["onnxruntime-web WASM Shadow Mode (AffectNet + Candidate B G-Raw, RESEARCH_CANDIDATE)"]
    end

    subgraph Core ["Edu-Flow Core System"]
        Geo --> Controller["Closed-Loop Affective Controller (with INSUFFICIENT_DATA Safeguard)"]
        Controller --> Thresholds{"Adaptive Threshold Crossed?"}
        
        Thresholds -- "Yes (Confusion/Boredom/Distraction)" --> RAG["Google Gemini + Course/Module RAG Engine (with Offline Fallback)"]
        RAG --> Intervention["Adaptive Pedagogical Action (Socratic Hints / Check-Ins / Flashcards)"]
        Intervention --> UI["Student Portal Live HUD & AI Tutor"]
        
        Thresholds -- "No (Focused/Engaged)" --> UI
    end

    subgraph Data ["Persistence & Monitoring Layer"]
        UI --> DB[("PostgreSQL / SQLite Database")]
        Controller --> Analytics["Teacher & Admin Real-Time Dashboards"]
    end
```

---

## ✨ Key Features

### 🛡️ Privacy-First Client Vision Engine
- **Zero Video Transmission**: Raw webcam pixels are processed strictly inside client browser memory using MediaPipe Face Mesh (478 landmarks) and immediately discarded.
- **Edge Analytics & Graceful Abstention**: Calculates Eye Aspect Ratio (EAR), Mouth Aspect Ratio (MAR), Gaze Vector, and Head Pose Euler angles locally. Missing, denied, or paused camera access records `INSUFFICIENT_DATA` (`confidence: 0.0`) with zero academic penalty.

### 🧠 AffectNet & Candidates A–E Shadow ML Architecture (Browser WASM vs. Python Research)
- **Browser / Node Inference (`onnxruntime-web` WASM)**: `affectNetService.ts` runs `affectnet_enet_b0_dual.onnx` (fallback `affectnet_enet_b0.onnx`), alongside shadow-mode research candidates **Candidate A** (XGBoost), **Candidate B** (`candidate_b_g_raw.onnx`, `1280`-d embeddings + `12`-d kinematics across a `50`-frame / `5.0 Hz` window, Platt-calibrated), **Candidate C** (`candidateCService.ts`), and **Candidate E** (`candidateEService.ts`). All ML candidates operate strictly in non-authoritative shadow telemetry mode alongside the active heuristic engine and never override mastery or academic safeguards.
- **Python Research Environment (`backend/.venv_new`)**: Research training, ablation, and artifact generation (`scratch/generate_research_artifacts.py`, `ml/tests/test_affectnet_validation.py`) run in PyTorch inside `backend/.venv_new` **without requiring Python `onnxruntime`**. See [research/README.md](research/README.md) and [research/related_work.md](research/related_work.md).

### 🤖 Closed-Loop Google Gemini, RAG & Offline Fallback
- **Real-Time Intervention**: Triggered when sustained affective/pacing signals cross configured thresholds (with cooldown and `INSUFFICIENT_DATA` safeguards).
- **Google Gemini + Course/Module RAG**: Dynamically generates Socratic hints, analogies, micro-quizzes, and review flashcards grounded in course context via `google-genai` (supporting AI Studio `AIza...` and Vertex AI Express `AQ....` keys with `GeminiKeyManager` rotation).
- **Deterministic Offline Fallback**: When `AI_PROVIDER=offline`, no valid API key is present, or external AI APIs are unreachable/rate-limited, EduFlow falls back to deterministic local responses so tutoring and quizzes continue working.

### 🎥 Live Classrooms (Native WebRTC & Optional Zoom S2S OAuth)
- **Built-in Native WebRTC**: Active out of the box via FastAPI WebSocket signaling (`/ws/{class_token}`, `/ws/class/{room_id}`) with role-aware join/leave tracking and attendance persistence.
- **Optional Zoom Integration**: Configuring real Zoom Server-to-Server OAuth credentials (`ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`) enables `"zoom"` delivery mode; placeholder values are ignored and `/api/v1/live-classes/capabilities` reports live availability.

### 🎨 Warm Editorial Design & Preserved Banyan Leaf Intro
- **Preserved Banyan Leaf Intro (`CinematicIntro.tsx`)**: Root-mounted 3D icosahedron + astrolabe opening sequence that plays once per hard refresh (respecting `prefers-reduced-motion` and `ESC` skip) and hands off via `eduflow:intro-transition` / `eduflow:intro-complete` into `LandingPage.tsx`.
- **Warm Editorial & Cinematic Graphite Tokens**: Light ivory (`#F4EBDD` / `#FAF6EE`), terracotta (`#E76F45`), forest charcoal (`#253B35`), and saffron (`#D9A441`) paired with dark graphite (`#121413` / `#1C1F1D`) and warm amber (`#E6A65D`). See [docs/DESIGN_AND_MOTION_REFERENCES.md](docs/DESIGN_AND_MOTION_REFERENCES.md).

### 👥 Role-Based Portals (RBAC)
- 🎓 **Student Portal**: Video lecture player with live HUD affect telemetry, interactive Graph RAG AI Tutor, dynamic micro-quizzes, flashcards, **Mandatory Final Assessment** (timed, server-graded, anti-cheat proctoring & attempt locking), learning streaks, and completion certificates.
- 👨‍🏫 **Teacher Portal**: Class-wide temporal affect heatmaps, student roster engagement scores, course upload & automatic document chunking/vectorization, final assessment configuration & proctoring review, and AI-generated classroom digests.
- ⚙️ **Admin Portal**: System health indicators, API latency tracking, user role assignment, security audit logs, and platform-wide learning analytics.

---

## 🛠️ Technology Stack

| Layer | Technology | Key Libraries / Modules |
| :--- | :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Vite | Tailwind CSS, Framer Motion, Three.js, Recharts, Lucide Icons |
| **Edge Vision & Shadow ML** | MediaPipe Face Mesh, ONNX Runtime Web | `@mediapipe/face_mesh`, `onnxruntime-web` WASM (`affectNetService.ts`, `candidateBService.ts`) |
| **Backend API** | FastAPI, Python 3.12 | Uvicorn (`--workers 1`), SQLAlchemy 2.0, Alembic (`k1l2m3n4o5p6`), Pydantic v2 |
| **GenAI & RAG** | Google Gemini + Course/Module RAG | `google-genai` (AI Studio & Vertex AI Express), Multi-Key Rotation, Offline Fallback |
| **Research ML (`ml/`, `research/`)** | PyTorch (in `backend/.venv_new`) | EfficientNet-B0 / Bi-GRU (`Candidate B`), DAiSEE & AffectNet validation scripts |
| **Database** | PostgreSQL / SQLite | Psycopg3, SQLite3 |
| **Testing** | Pytest, Node Test Runner, Playwright | `pytest`, `node --test`, `@playwright/test` (`frontend/e2e/`) |

---

## 📂 Repository Directory Structure

```
Edu-Flow/
├── backend/                  # FastAPI Application Core
│   ├── app/
│   │   ├── api/v1/          # REST Endpoints (Auth, Users, Courses, Telemetry, AI Tutor, Live Classes)
│   │   ├── core/            # Config, Security, JWT, Gemini Key Manager
│   │   ├── models/          # SQLAlchemy 2.0 ORM Models
│   │   ├── schemas/         # Pydantic v2 Request/Response Schemas
│   │   ├── services/        # Business Logic, RAG, Gemini, Rate Limit, Zoom/WebRTC, Email Outbox
│   │   └── workers/         # Celery Async Background Tasks
│   ├── alembic/             # Database Migration Scripts (head: k1l2m3n4o5p6)
│   ├── tests/               # Core Backend Automated Pytest Suite
│   ├── Dockerfile           # Backend Container Specification
│   ├── main.py              # Application Entry Point, Lifespan & Middleware
│   └── requirements.txt     # Python Dependencies
├── frontend/                 # React + Vite Client Application
│   ├── public/              # Local Photography, ONNX Shadow Models, ORT WASM
│   ├── src/
│   │   ├── components/      # UI Components (Common incl. Modal, StatePanel, CinematicIntro, Student, Teacher, Admin)
│   │   ├── pages/           # Application Routes & Dashboards (incl. LandingPage)
│   │   ├── services/        # API Client, VisionEngine, AffectNet & Candidate B Shadow Services
│   │   └── context/         # AuthContext, AffectiveContext, ThemeContext
│   ├── tests/               # Node Unit, Inference, A11y & Lifecycle Tests
│   ├── e2e/                 # Playwright E2E Test Specs & Offline Mock API Helpers
│   ├── playwright.config.ts # Playwright Configuration
│   ├── package.json         # Node Dependencies & Scripts
│   └── tailwind.config.js   # Warm Editorial & Cinematic Graphite Design Tokens
├── docs/                     # Architecture, Local Setup, Design & Motion References
├── research/                 # Affective & Engagement Research Evidence Package (DAiSEE / AffectNet)
├── ml/                       # Research ML Experiments, Candidate A/B/C & Validation Tests
├── scratch/                  # Artifact Generation & Verification Scripts
├── docker-compose.yml        # Full-Stack Multi-Container Orchestration
├── nginx.conf                # Production Reverse Proxy Configuration
└── README.md                 # System Documentation
```

---

## 🚀 Quick Start Guide

### Prerequisites
- **Node.js**: `v18.0.0` or higher (Node 22+ recommended for `--experimental-strip-types` in `npm test`)
- **Python**: `v3.11` or higher (`backend/.venv_new` recommended on Windows)
- **Git LFS**: Required for large ONNX/WASM ML assets (`git lfs pull`)
- **Docker & Docker Compose**: (Optional, for containerized execution)

### Option A: Running Locally (Verified Development Setup)

#### 1. Clone, LFS Assets & Environment Configuration
If cloning fresh, pull Git LFS assets first (`git lfs pull`). Copy `.env.example` to `.env` (root) and `backend/.env.example` to `backend/.env`, then set your own `SECRET_KEY`, `DATABASE_URL`, and optional `GEMINI_API_KEY`.

#### 2. Backend Setup (Port `8000`, Single Worker)
```powershell
cd backend

# Create virtual environment and install dependencies (if not already present)
python -m venv .venv_new
.\.venv_new\Scripts\python.exe -m pip install -r requirements.txt

# Run database migrations (must be run from backend/ where alembic.ini resides)
.\.venv_new\Scripts\python.exe -m alembic upgrade head

# Launch FastAPI development server (single worker required for WebRTC/WS signaling)
.\.venv_new\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1
```
- **Database initialization note**: `_ensure_dev_schema()` in `backend/main.py` only auto-creates tables in non-production environments when `AUTO_CREATE_TABLES=true` and `alembic_version` is absent. Once `alembic upgrade head` is run (recommended), Alembic manages all schema state.
- API Swagger Documentation is live at `http://localhost:8000/docs` and health checks at `http://localhost:8000/health` and `http://localhost:8000/api/v1/health`.
- See [docs/LOCAL_DEVELOPMENT_AND_ARCHITECTURE.md](docs/LOCAL_DEVELOPMENT_AND_ARCHITECTURE.md) and [docs/USER_AND_OPERATIONS_GUIDE.md](docs/USER_AND_OPERATIONS_GUIDE.md) for full configuration, operations, and troubleshooting details.

#### 3. Frontend Setup (Port `5173`)
```powershell
cd frontend

# Install Node dependencies (--legacy-peer-deps avoids React 19 / lucide-react peer conflict)
npm install --legacy-peer-deps

# Start Vite dev server
npm run dev
```
Frontend Application is live at `http://localhost:5173`.

### Option B: Running with Docker Compose
1. Copy `.env.example` to `.env` and configure `GEMINI_API_KEY`, `SECRET_KEY`, `POSTGRES_PASSWORD`, `DATABASE_URL` (use `@postgres:5432/eduflow` inside Docker containers), and `ZOOM_SDK_SECRET` (or set `ENVIRONMENT=development` if running locally without production security validation).
2. Run `docker compose up --build`.
3. Access Frontend at `http://localhost` and Backend API Docs at `http://localhost:8000/docs`.

---

## 🔑 Demo Login Credentials (Non-Production)

When `ENVIRONMENT` is not `production`, `seed_database()` creates:

| Portal | Username / Email | Password | Role Description |
| :--- | :--- | :--- | :--- |
| **Student Portal** | `student@eduflow.ai` | `student123` | Access interactive learning player, live HUD, AI Tutor, quizzes & certificates |
| **Teacher Portal** | `teacher@eduflow.ai` | `teacher123` | Monitor class affect heatmaps, upload course materials, generate AI digests |
| **Admin Portal** | `admin@eduflow.ai` | `admin123` | View system health analytics, manage user roles, audit security logs |

---

## ⚙️ Environment Variables Reference

See `.env.example` and `backend/.env.example` for the complete template (placeholders only).

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `ENVIRONMENT` | `development` | `development` or `production` (`production` enforces `validate_production_security()` and skips demo seeding) |
| `AUTO_CREATE_TABLES` | `true` | Allows `_ensure_dev_schema()` in non-production when `alembic_version` is absent |
| `SECRET_KEY` | — | JWT Signing Secret (must be >= 32 chars and non-default in `production`) |
| `ALGORITHM` | `HS256` | JWT Hashing Algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | Access token validity duration in minutes (24h) |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | Refresh token validity duration in days |
| `DATABASE_URL` | `postgresql+psycopg://...` | Database connection string (PostgreSQL or SQLite) |
| `REDIS_URL` | `redis://localhost:6379/0` | Redis cache and Celery broker URL |
| `WEB_CONCURRENCY` | `1` | Worker count (keep `1` for in-memory WebSocket signaling & session state) |
| `AI_PROVIDER` | `gemini` | Active AI provider (`gemini`, `openai`, or `offline`) |
| `GEMINI_API_KEY` | — | Primary Gemini API key (AI Studio `AIza...` or Vertex Express `AQ....`) |
| `GEMINI_API_KEY_1..3` | — | Optional additional keys for `GeminiKeyManager` rotation |
| `GOOGLE_GENAI_USE_VERTEXAI` | `false` | Route Gemini client via Vertex AI Express (auto-enabled for `AQ.` keys) |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Primary Gemini model identifier (automatic fallback includes `gemini-2.5-flash`) |
| `ZOOM_ACCOUNT_ID` / `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET` | — | Optional Zoom Server-to-Server OAuth credentials (native WebRTC active when unset) |
| `EMAIL_DEV_OUTBOX_DIR` | `backend/.dev_outbox` | Local dev outbox directory for verification/reset emails when `SMTP_HOST` is unset (must not reside inside `MEDIA_DIR`) |
| `TRUSTED_PROXY_IPS` | `127.0.0.1,::1` | Comma-separated proxy IPs trusted for forwarded rate-limit/client headers |
| `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES` | `30` | Short-lived single-use password reset token TTL in minutes |
| `RATE_LIMIT_ENABLED` | `true` | Enable sliding-window rate limiting on auth and AI tutor endpoints |
| `RATE_LIMIT_AUTH_REQUESTS` / `RATE_LIMIT_AUTH_WINDOW_SECONDS` | `30` / `60` | Auth endpoint rate-limit threshold and window (seconds) |
| `RATE_LIMIT_TUTOR_REQUESTS` / `RATE_LIMIT_TUTOR_WINDOW_SECONDS` | `30` / `60` | AI Tutor endpoint rate-limit threshold and window (seconds) |
| `VITE_API_URL` | `http://localhost:8000/api/v1` | Frontend API base URL |
| `VITE_FIREBASE_*` | — | Optional Firebase Auth / Email verification client config |
| `CONFUSION_THRESHOLD` / `DISTRACTION_THRESHOLD` / `BOREDOM_THRESHOLD` / `HIGH_COGNITIVE_LOAD_THRESHOLD` | `0.65` / `0.70` / `0.60` / `0.75` | Closed-loop affective intervention thresholds |

---

## 🧪 Verification & Testing

```powershell
# 1. Core backend pytest suite (must be run from backend/)
cd backend
.\.venv_new\Scripts\python.exe -m pytest tests -q

# 2. Frontend unit, ONNX WASM inference, a11y, lint, typecheck, and build (from frontend/)
cd frontend
npm test
npm run lint
npx tsc --noEmit
npm run build

# 3. Frontend Playwright E2E suite (from frontend/)
# (One-time browser setup if not installed: npm install -D @playwright/test && npx playwright install chromium)
cd frontend
npm run test:e2e
```

---

## 🔒 Privacy, Safety & Ethical Guidelines

1. **Strict Client-Side Boundary**: Video frames are processed strictly in transient browser RAM. No raw video feed or individual frame pixels are transmitted across the network.
2. **Opt-In Server Telemetry & Erasure**: Optional scalar telemetry ingestion (`POST /api/v1/affective/telemetry` and `POST /api/v1/live-classes/{class_id}/telemetry`) is gated server-side by explicit user consent (`GET/PUT /api/v1/users/me/privacy/consent`) with an audit trail, personal data export (`GET /api/v1/users/me/privacy/export`), and self-service telemetry erasure (`DELETE /api/v1/users/me/telemetry`).
3. **Webcam Secure Context Requirement**: Browser camera capture (`navigator.mediaDevices.getUserMedia`) requires HTTPS or `localhost` / `127.0.0.1`; if permission is denied, blocked, or offline, learning workflows continue normally without blocking video playback or quizzes.
4. **No Facial Recognition**: The system extracts relative geometric ratios (EAR, MAR, Euler angles) and shadow-mode affect embeddings without calculating or storing biometric facial identification templates.
5. **Educational Context Scope**: Classification results refer strictly to learning-friction and engagement cues (`FOCUSED`, `NEEDS_SUPPORT`, `INSUFFICIENT_DATA`, etc.) and avoid making medical or diagnostic claims.

See [EDUFLOW_2_PRIVACY_AND_DATA_PROTECTION.md](docs/EDUFLOW_2_PRIVACY_AND_DATA_PROTECTION.md) for the full privacy architecture, consent enforcement, and deployment governance checklist.

---

## ⚠️ Known Limitations

- **Live Classroom TURN / Multi-Worker Scale**: Native WebRTC signaling uses in-process FastAPI WebSockets (`--workers 1`) and public STUN servers with no bundled TURN relay; multi-worker deployment would require external pub/sub (e.g., Redis) and symmetric NAT environments would require a TURN server.
- **ML Shadow Candidates**: ML Candidates A, B, C, and E operate strictly in **browser-local shadow mode** alongside the active heuristic policy and are not promoted to autonomous intervention authority.
- **SQLite vs. PostgreSQL Concurrency**: Local SQLite development databases work out of the box for single-user flows, whereas row-level `SELECT ... FOR UPDATE` locking in Final Assessments and Proctoring runs on PostgreSQL.
- **Items Not Verified in Live / Hardware Environments**: End-to-end live Firebase RS256 token verification (mocked in tests), live external YouTube playback/caption scraping, physical webcam hardware lifecycle checks (Gate 8), and real two-device multi-peer WebRTC audio/video streaming remain manual/unverified in automated CI.
- **Large ML / ONNX Assets**: Local datasets (`ml/data/`), experiment directories, and training checkpoints (`*.pt`, `*.pth`, `*.task`) are excluded by `.gitignore`; required runtime/CI `.onnx` and `.wasm` assets are tracked via Git LFS (`.gitattributes`), and `ml/models/download_weights.py` downloads and SHA-256-verifies `enet_b0_8_va_mtl.pt`.

---

## 📜 License

Distributed under the **MIT License**. See `LICENSE` for details.
