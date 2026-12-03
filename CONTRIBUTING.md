# Contributing to EduFlow 2.0

Thank you for maintaining or contributing to **EduFlow 2.0**. This guide summarizes the repository conventions, test suites, database migration rules, and CI checks.

---

## 1. Repository Structure

| Path | Purpose |
| :--- | :--- |
| `backend/` | FastAPI application, SQLAlchemy async models, Alembic migrations, services, and `pytest` suite |
| `frontend/` | React 19 + TypeScript + Vite SPA, ONNX/MediaPipe client-side inference assets, Vitest & Playwright tests |
| `ml/` | Model training, evaluation, and ONNX export scripts |
| `docs/` | Architecture, stabilization, manual QA checklists, operations, and acceptance reports |
| `.github/workflows/ci.yml` | GitHub Actions CI (`backend-tests`, `frontend-checks`, `ml-validation`) |

---

## 2. Environment & Asset Hygiene

- **Git LFS**: Large ONNX/WASM ML assets are tracked with Git LFS. After cloning, run:
  ```bash
  git lfs pull
  ```
- **Secrets**: Never commit `.env`, `backend/.env`, API keys (`GEMINI_API_KEY`, `SECRET_KEY`, `ZOOM_SDK_SECRET`), or generated SQLite databases (`*.db`). Use `.env.example` and `backend/.env.example` as templates.
- **Dependencies**:
  - Backend (Windows): use `backend/.venv_new` (`python -m venv .venv_new && .\.venv_new\Scripts\python.exe -m pip install -r requirements.txt`).
  - Frontend: always install with `--legacy-peer-deps` (`npm ci --legacy-peer-deps` or `npm install --legacy-peer-deps`) to avoid `ERESOLVE` peer conflicts between `react@^19.0.0` and `lucide-react`.

---

## 3. Running Automated Checks Locally

### Backend (`pytest`)
`backend/tests/conftest.py` isolates tests using an in-memory SQLite async engine (`sqlite+aiosqlite://` with `StaticPool`) unless PostgreSQL test variables are explicitly supplied.

```powershell
cd backend
.\.venv_new\Scripts\python.exe -m pytest -q
```

- **PostgreSQL concurrency tests**: `tests/test_pg_concurrency.py` is skipped unless `TEST_PG_ADMIN_URL` is set to a reachable PostgreSQL instance.
- **ML validation**:
  ```powershell
  cd backend
  .\.venv_new\Scripts\python.exe -m pytest tests/test_affectnet_validation.py -q
  ```

### Frontend (Lint, Typecheck, Build, Unit Tests)
```powershell
cd frontend
npm run lint
npx tsc --noEmit
npm run build
npm test
```

### End-to-End (Playwright)
```powershell
cd frontend
npx playwright test
```

---

## 4. Database & Alembic Migration Rules

- Always run Alembic commands from `backend/` (where `alembic.ini` lives):
  ```powershell
  cd backend
  .\.venv_new\Scripts\python.exe -m alembic upgrade head
  ```
- Do not rely on `_ensure_dev_schema()` in production; it only runs in non-production environments when `AUTO_CREATE_TABLES=true` and `alembic_version` is absent.
- **Rollback caution**: Verify `downgrade()` before running `alembic downgrade` in production. In the current migration history, `g7h8i9j0k1l2` has a no-op `downgrade()`, `k1l2m3n4o5p6` downgrade omits 5 `video_knowledge` columns, and `i9j0`–`k1l2` omit `context.is_offline_mode()` branches. Always take a `pg_dump` backup prior to schema changes.

---

## 5. Single-Worker Signaling Constraint

Live-class WebRTC/WebSocket signaling state is maintained in-process. Run Uvicorn with `--workers 1` in development and single-instance deployments unless an external Redis/pub-sub signaling store is added.

---

## 6. Pull Request & CI Workflow

1. Create a focused feature/fix branch from `main`.
2. Ensure all backend (`pytest`), frontend (`lint`, `tsc --noEmit`, `build`, `npm test`), and relevant Playwright/ML checks pass locally.
3. Keep commits scoped; exclude datasets, local logs, and `release/` deliverables.
4. Confirm all 3 jobs in `.github/workflows/ci.yml` (`backend-tests`, `frontend-checks`, `ml-validation`) pass before merging.
