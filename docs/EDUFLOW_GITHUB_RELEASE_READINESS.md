# EduFlow 2.0 — GitHub Release Readiness Guide

**Date:** 2026-12-01  
**Branch:** `main` (`HEAD` at `a9208ed`, remote `origin -> https://github.com/nimishsuhaasmc05/eduflow.git`)  
**Safety Guarantee:** No `git add`, `git commit`, `git push`, `git reset`, `git clean`, `git checkout`, `git restore`, or `git stash` was executed.

---

## 1. Current Working Tree Summary

At full verification (`git status --porcelain=v1 -uall -z`), the working tree contains **`288`** collapsed `git status --short` lines (`459` uncollapsed entries: **`M: 159`**, **`D: 2`**, **`??: 298`**):

- **Tracked Deletions (`2`) & Tracked `.agent/` Note:** Exact paths deleted from disk (still indexed in `HEAD` commit `a9208ed`): `.agent/skills/pentest-tools/src-hunter/references/payloader/tools/系统命令.md` and `.agent/skills/pentest-tools/src-hunter/references/playbooks/intranet-postexp.md`. Note that `.agent/` (`10,909` tracked files, `108.26 MiB` in `HEAD`) and root `css2` (`19,410 B`) are already committed in `HEAD`; both are now listed in `.gitignore` and should be removed from the index cleanly via `git rm -r --cached .agent css2` before pushing.
- **Modified Application & Infrastructure Files (`M: 159`):**
  - Core root/config/docs (5): `.env.example`, `.gitignore`, `README.md`, `docker-compose.yml`, `nginx.conf`.
  - Backend (81 = 74 source/migrations/env + 7 test): `backend/.env.example`, `backend/Dockerfile`, `backend/main.py`, `backend/requirements.txt`, `backend/alembic/env.py`, `7a8e9f1b2c3d_...py`, `app/` & 7 test files.
  - Frontend (73): `frontend/.env.example`, `Dockerfile`, `index.html`, `nginx.conf`, `package.json`, `package-lock.json`, `tailwind.config.js`, `vite.config.ts`, `src/`.
- **Untracked Additions (`??: 298`):**
  - Source code (`152`): `.github/workflows/ci.yml` (`1`), `scripts/` (`2`), `backend/` migrations & app & tests (`63`), `frontend/` E2E/unit/src (`61`), `ml/` Python code/notebook/validation test (`25`).
  - Documentation (`68`): `LICENSE` (`1`), `docs/` (`52`), `ml/` docs & `ml/reports/` (`15`).
  - ML artifacts (`33`): `frontend/public/models/*.json` (`7`, `18.12 MiB`), `frontend/public/wasm/*.mjs` (`22`, `17.14 MiB`), `ml/models/{affective_metadata.json,model_metadata.json,face_landmarker.task}` + `ml/evaluation/evaluation_results.json` (`4`).
  - Project deliverables & snapshots (`40`): `research/` (`39`), `backend/data/pre_curation_snapshot.json` (`1`, `52,640 B` — local DB snapshot; exclude or review before staging).
  - Local-only legacy backup (`5`): `ml/backups/old_model_backup_pre_affective/*` (exclude unless intentionally archived).

---

## 2. Secrets, Credentials & Local Artifacts Excluded by `.gitignore`

Verified ignored and **never staged/exposed**:
- `.env`, `backend/.env`, `frontend/.env`, `.env.*`, `*.gemini-backup`, `*.audit_backup_*` (real secrets are kept local; only `.env.example`, `backend/.env.example`, and `frontend/.env.example` remain un-ignored via `!` exceptions).
- `backend/.dev_outbox/` (contains local password-reset/verification email JSON files generated during tests/dev).
- `backend/data/admin_settings.json`, `*.db`, `*.sqlite*`, `*.sql`, `*.pem`, `*.key`, `*service-account*.json`.
- `backend/media/`, `media/`, `.pytest_cache/`, `node_modules/`, `dist/`, `frontend/playwright-report/`, `frontend/test-results/`, `paper_completion/`, `.agent/`, `css2`, `scratch/`.

> **Important:** Verify `backend/data/` before staging (`git status -s` showed `?? backend/data/`) to ensure only intended non-secret files are staged.

---

## 3. Large Files Audit

- **Excluded by `.gitignore`:**
  - `ml/data/` (`~8.82 GB` datasets/videos), `ml/experiments/` (`~1.67 GB` logs/checkpoints), `ml/models/weights/` (`~46 MB` `.pt` weights), `*.npz`, `*.pt`, `*.pth`, `*.onnx`, `*.mp4`.
  - `.agent/` (`~109.98 MB` IDE skill cache — currently tracked from prior commit `a9208ed`, recommended to un-index via `git rm -r --cached`).
  - `paper_completion/` (local screenshots, isolated HTML/PDF/DOCX paper outputs).
- `.github/workflows/ci.yml` compatibility & remaining release considerations:
  - `frontend/public/wasm/` (`4` tracked `.wasm` binaries, `14.16–28.15 MiB`, `86.82 MiB` total in `HEAD`) are below GitHub's `50 MB` warning and `100 MB` hard limit, though optional Git LFS or build-time copy from `node_modules/onnxruntime-web/dist` would shrink git clone size.
  - `frontend/public/models/*.onnx` (`31.62 MiB`) and `ml/models/weights/` (`46.43 MiB`) are ignored by `.gitignore` (`*.onnx`, `*.pt`), which means GitHub Actions `frontend-checks` (`npm test` ONNX parity tests) and `ml-inference-validation` (`pytest ml/tests/test_affectnet_validation.py`) in `.github/workflows/ci.yml` will fail on a clean checkout unless `ml/models/download_weights.py` / GitHub Releases / Git LFS provides those weights.
  - Legacy `.github/workflows/deploy.yml` triggers on `push` to `main` and runs `docker-compose build` without passing `POSTGRES_PASSWORD` (required by `docker-compose.yml`).
  - `release/` (`release/EduFlow_2.0_Final_Deliverables/`), `paper_completion/`, `.pytest_cache/`, `frontend/playwright-report/`, `frontend/test-results/`, `.agent/`, `css2`, `ml/data/` (`8.82 GiB`), and `ml/experiments/` (`1.67 GiB`) are all ignored by `.gitignore`.

---

## 4. Environment Templates, `.gitignore`, `LICENSE`, & `README.md` Updates

- **Release Blocker Fixes Applied Before Staging Checklist:**
  - `backend/app/core/config.py`: Added `Annotated[List[str], NoDecode]` + comma-splitting `@field_validator("TRUSTED_PROXY_IPS", mode="before")` so `TRUSTED_PROXY_IPS=127.0.0.1,::1` parses cleanly instead of crashing `Settings()`.
  - `.env.example` & `backend/.env.example`: Commented out `# EMAIL_DEV_OUTBOX_DIR=` so leaving it unset preserves the safe default (`backend/.dev_outbox`).
  - `backend/test_migration_data_preservation.py` & `backend/tests/test_legacy_integrated_migration_data_preservation.py`: Removed hardcoded PostgreSQL credentials in favor of `TEST_PG_ADMIN_URL` / `EDUFLOW_ISOLATED_PG_TEST_URL` env vars.
  - Sanitized hardcoded local `file:///C:/Users/...` paths across `docs/*.md`, `ml/*.md`, `ml/reports/*.md`, and `research/*.md` to repo-relative links.
- **`.gitignore`:** Updated to ignore `backend/.dev_outbox/`, `backend/data/admin_settings.json`, `frontend/playwright-report/`, `frontend/test-results/`, `.pytest_cache/`, `paper_completion/`, `release/`, `.agent/`, `css2`, `*.sqlite*`, `*.sql`, `*.pem`, `*.key`, `ml/data/`, `ml/experiments/`, `ml/models/weights/`, while keeping `!.env.example`, `!backend/.env.example`, `!frontend/.env.example` and `ml/**/*.py` + `ml/tests/` trackable.
- **Environment Templates (`.env.example`, `backend/.env.example`, `frontend/.env.example`):** Fixed inaccurate `EMAIL_DEV_OUTBOX_DIR` comment to `backend/.dev_outbox`, added `TRUSTED_PROXY_IPS=127.0.0.1,::1` and `VITE_FIREBASE_MEASUREMENT_ID=`, and replaced hardcoded Firebase project names (`edu-flow-app` / `eduflow-d3196`) with generic placeholders (`your-firebase-project`).
- **`LICENSE`:** Created MIT License file at repository root matching README badge.
- **`README.md`:** Fixed License badge URL typo (`green?style=`), updated Alembic head (`h8i9j0k1l2m3` -> `k1l2m3n4o5p6`), documented Candidates A–E shadow mode, Mandatory Final Assessment & Proctoring, Privacy/Consent/Export/Erasure APIs, Webcam Secure Context requirement, WebRTC STUN/no-TURN/`--workers 1`, and Known Limitations.
- **`docs/` Sanitization:** Replaced all hardcoded local `file:///C:/Users/<user>/...` paths in `docs/*.md` with portable repository-relative links.

---

## 5. Exact Manual Commands for Review, Cleanup, Commit & Push

Review changes first (do not skip inspection before staging):

```powershell
# 1. Inspect working tree and verify no .env or secret files appear
git status -uall
git diff --stat

# 2. (Recommended) Remove previously committed .agent/ cache and root css2 from git index (keeps local files intact)
git rm -r --cached .agent css2

# 3. Verify ignored secrets/outputs stay excluded
git status --short

# 4. Stage intended source, tests, docs, CI, and config updates cleanly (omitting backend/data/ & ml/backups/)
git add .gitignore LICENSE README.md .env.example .github/ docs/ research/ scripts/
git add backend/.env.example backend/Dockerfile backend/alembic/ backend/app/ backend/main.py backend/requirements.txt backend/tests/ backend/test_*.py
git add frontend/.env.example frontend/Dockerfile frontend/index.html frontend/nginx.conf frontend/package*.json frontend/playwright.config.ts frontend/tailwind.config.js frontend/vite.config.ts frontend/public/ frontend/src/ frontend/tests/ frontend/e2e/
git add ml/*.py ml/README.md ml/evaluation/ ml/export/ ml/inference/ ml/ingestion/ ml/models/ ml/notebooks/ ml/preprocessing/ ml/reports/ ml/tests/ ml/training/ ml/tuning/

# 5. Final pre-commit check (confirm zero .env / *.db / *.dev_outbox / *.key files staged)
git diff --cached --name-only

# 6. Commit with clean release message
git commit -m "feat(eduflow-2.0): finalize Warm Editorial UI/UX, WebRTC multi-peer, server-side privacy consent, and release readiness"

# 7. Push to GitHub when ready
git push origin main
```
