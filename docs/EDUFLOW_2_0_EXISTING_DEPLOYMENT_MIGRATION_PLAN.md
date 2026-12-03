# EduFlow 2.0 — Existing Repository Migration Compatibility & Plan

**Date:** 2026-12-01  
**Mode:** Read-Only Compatibility Audit (no code modified, no commits/pushes, no production DB changes)  
**Target Repository (Existing Deployment):** `https://github.com/nimishsuhaasmc05/eduflow.git` (`legacy-origin/main`)  
**Source Baseline:** `https://github.com/nimishsuhaasmc05/eduflow-2.0.git` (`eduflow-2.0/main` at `fad07d649248f478a4d0453beae3b615582d4acb`)  
**Recommendation:** **SAFE AFTER FIXES**

---

## 1. Repository Comparison (`eduflow` vs `eduflow-2.0`)

| Dimension | Legacy Repo (`nimishsuhaasmc05/eduflow`) | New Repo (`nimishsuhaasmc05/eduflow-2.0`) |
| :--- | :--- | :--- |
| **Local Remote** | `legacy-origin` | `eduflow-2.0` |
| **Default Branch & HEAD** | `main` at `ba16cde` (`2` commits: `685526e`, `ba16cde`) | `main` at `fad07d6` (`3` commits: `f0a4209`, `41412ac`, `fad07d6`) |
| **Common Ancestor (`git merge-base`)** | **None (Unrelated Git Histories)** | **None (Unrelated Git Histories)** |
| **Tree Diff (`legacy-origin/main..eduflow-2.0/main`)** | `498` files changed (`+256,814` / `-7,885` lines) | Includes Phases 1–14, ML ONNX/WASM, security/privacy hardening, CI/docs |
| **Git LFS (`.gitattributes`)** | **Absent** | **Present** (`*.onnx`, `*.wasm` tracked via LFS) |
| **GitHub Workflows** | `.github/workflows/deploy.yml` (push/PR trigger) | `.github/workflows/ci.yml` + `deploy.yml` (`workflow_dispatch`) |

---

## 2. Existing Deployment Architecture

- **In-Repo Deployment Artifacts (`legacy-origin/main`):**
  - `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `nginx.conf`, and `.github/workflows/deploy.yml`.
  - No PaaS-specific manifests (`render.yaml`, `vercel.json`, `railway.json`, `fly.toml`, `netlify.toml`) exist in either repository.
- **Trigger Behavior in `legacy-origin/main`:**
  - `legacy-origin/main:.github/workflows/deploy.yml` runs on `push` and `pull_request` to `main`/`master` (services: Postgres 15, Redis 7; runs `alembic upgrade head`, `python -m compileall`, `npm install && npm run build`, `docker-compose build`). It does **not** SSH or push to a cloud host inside the workflow itself.
  - **External Hosting Trigger Risk:** If an external hosting provider (e.g., Render, Railway, Vercel, or a VPS webhook) watches `nimishsuhaasmc05/eduflow` `main`, **any push to `legacy-origin/main` will automatically trigger a production deployment**. Treat pushing to `eduflow:main` as a production deployment action.
- **External Host / SSL / Production DB Details:** Not stored in Git (`NOT VERIFIED` from repo alone; must be confirmed in the hosting dashboard / server before cutover).

---

## 3. Compatibility Findings

| Area | Status | Findings & Required Action |
| :--- | :--- | :--- |
| **Git Histories** | **INCOMPATIBLE FOR DIRECT PUSH** | `legacy-origin/main` (`ba16cde`) and `eduflow-2.0/main` (`fad07d6`) have unrelated histories. Direct `git push` without `--force` will be rejected. Must bridge via a normal commit on top of `ba16cde` (see Section 5). |
| **PostgreSQL & Alembic Migrations** | **14 NEW MIGRATIONS** | `legacy-origin/main` has `2` revisions (`13ab85ba801a`, `5f5dabde2309`). `eduflow-2.0/main` adds `14` revisions (`7a8e9f1b2c3d` through `k1l2m3n4o5p6`) for adaptive profiles, prerequisites, revision tasks, assessments, proctoring, token revocation, calendar events, and lesson segments. Requires `pg_dump` backup before `alembic upgrade head`. |
| **Production Startup Security Check** | **BREAKING IF ENV MISSING** | `backend/app/core/config.py` `validate_production_security()` raises `ValueError` when `ENVIRONMENT=production` if `SECRET_KEY` or `ZOOM_SDK_SECRET` is default/short (`< 16` chars) or `DATABASE_URL` uses default dev credentials. `legacy-origin/main`'s `docker-compose.yml` did not pass `ZOOM_SDK_SECRET`. |
| **Frontend Docker Build (`fad07d6`)** | **DEFECT IN `fad07d6`** | `frontend/Dockerfile` in `fad07d6` uses `RUN npm ci` without `--legacy-peer-deps`, risking `ERESOLVE` (`react@^19.0.0` vs `lucide-react@^0.354.0`). (Already fixed locally in `frontend/Dockerfile` post-`fad07d6`, uncommitted.) |
| **Git LFS Assets (`*.onnx`, `*.wasm`)** | **NEW REQUIREMENT** | `eduflow-2.0/main` stores `affectnet_enet_b0_dual.onnx`, `candidate_b_g_raw.onnx`, and 4 `ort-wasm-simd-threaded*.wasm` files as ~133-byte LFS pointers. `nimishsuhaasmc05/eduflow` and its build host must receive `git lfs push` and run `git lfs pull` during builds. |
| **WebRTC Signaling & HTTPS** | **CONSTRAINT** | Native WebRTC requires HTTPS (`wss://` + `https://`) in production browsers and single-worker Uvicorn (`--workers 1`, already set in `eduflow-2.0/main` `docker-compose.yml` and `backend/Dockerfile`). `nginx.conf` in `eduflow-2.0` adds `/ws/`, `/media/`, and `client_max_body_size 512m`. |
| **Firebase Email Verification** | **VERIFY IN CONSOLE** | Production domain must be listed in Firebase Console -> Authentication -> Settings -> Authorized Domains, and `VITE_FIREBASE_*` build args/env vars must be supplied when building `frontend`. |
| **Secrets & Local Files** | **SAFE IF EXCLUDED** | `.env`, `backend/.env`, `frontend/.env`, `release/`, datasets, and checkpoints must **never** be copied into the migration commit. |

---

## 4. Database Migration & Rollback Plan

1. **Before Pushing / Migrating:**
   - Record current Alembic revision in production: `python -m alembic current`.
   - Take a full compressed PostgreSQL backup:
     ```bash
     pg_dump -Fc -h <prod-host> -U <prod-user> -d eduflow -f eduflow_pre_2_0_$(date +%Y%m%d_%H%M%S).dump
     ```
2. **Forward Migration:**
   - `docker-compose.yml` runs `python -m alembic upgrade head` on backend startup, applying the 14 new revisions additively without dropping existing `users`, `courses`, `enrollments`, `certificates`, or `quiz_attempts`.
3. **Rollback Caution:**
   - Historical migrations `g7h8i9j0k1l2` (no-op `downgrade()`) and `k1l2m3n4o5p6` (omits 5 `video_knowledge` columns in `downgrade()`) are **not cleanly reversible via `alembic downgrade`**.
   - **True Rollback Strategy:** Restore code to `ba16cde` on `eduflow:main` (via `git revert` or redeploying previous release) **and** restore the pre-migration `pg_dump` snapshot with `pg_restore --clean --if-exists`.

---

## 5. Safe File Synchronization Strategy (Preserving History, No Force-Push)

Because `legacy-origin/main` (`ba16cde`) and `eduflow-2.0/main` (`fad07d6`) have unrelated histories, use an **isolated temporary worktree** branched from `legacy-origin/main` to create a single clean, reviewable migration commit on top of `ba16cde`, followed by a **normal fast-forward push**:

```powershell
# 1. (DO NOT RUN UNTIL APPROVED) Ensure remotes and LFS are up to date
git fetch legacy-origin
git fetch eduflow-2.0

# 2. Create an isolated worktree at legacy-origin/main (leaves current workspace untouched)
git worktree add ..\eduflow-legacy-sync -b migrate-2.0-to-legacy remotes/legacy-origin/main

# 3. Replace tracked tree contents in the temporary worktree with the verified 2.0 tree
#    (plus the local frontend/Dockerfile --legacy-peer-deps fix if approved),
#    excluding .env*, credentials, datasets, and release/
cd ..\eduflow-legacy-sync
git rm -rf .
git checkout fad07d649248f478a4d0453beae3b615582d4acb -- .
# (Apply approved frontend/Dockerfile --legacy-peer-deps fix)

# 4. Verify staged files (confirm zero .env, zero secrets, zero release/ deliverables)
git status
git commit -m "feat: upgrade EduFlow to stabilized 2.0 release (from eduflow-2.0@fad07d6)"

# 5. Push Git LFS objects and fast-forward push to legacy-origin/main
git lfs push legacy-origin migrate-2.0-to-legacy
git push legacy-origin migrate-2.0-to-legacy:main

# 6. Clean up temporary worktree
cd "c:\Users\nimis\Downloads\Nimish Suhaas — Video Editor_files"
git worktree remove ..\eduflow-legacy-sync
```

*(Note: Step 3 `git checkout <commit> -- .` runs ONLY inside the isolated `..\eduflow-legacy-sync` worktree, never in the main working directory.)*

---

## 6. Blockers & Estimated Migration Time

### Pre-Migration Blockers (Must Complete Before Pushing)
1. **Confirm External Host & Auto-Deploy Behavior:** Identify where `nimishsuhaasmc05/eduflow` is hosted, confirm whether `push` to `main` auto-deploys, and verify preview/staging availability.
2. **Configure Production Env Vars:** Add `ZOOM_SDK_SECRET` (>=16 chars), `SECRET_KEY`, `FRONTEND_URL`, `BACKEND_CORS_ORIGINS`, `VITE_API_URL`, and `VITE_FIREBASE_*` to the production host environment.
3. **Include `frontend/Dockerfile` `--legacy-peer-deps` Fix:** Ensure the container build does not fail on `npm ci`.
4. **Verify Git LFS Support on Host:** Confirm the build environment runs `git lfs pull` (or copies LFS-resolved binaries) so `.onnx` and `.wasm` assets are not 133-byte pointers.
5. **Take Production `pg_dump` Backup** prior to running `alembic upgrade head`.

### Estimated Migration Time
- **Pre-flight checks, env var setup & `pg_dump` backup:** ~20–30 minutes
- **Isolated worktree sync, LFS push & fast-forward push to `eduflow:main`:** ~10–15 minutes
- **Build, Alembic upgrade, health checks & live smoke test (login + Firebase + WebRTC):** ~15–25 minutes
- **Total Estimated Time:** **~45–70 minutes**

---

## 7. Final Recommendation

**Verdict: `SAFE AFTER FIXES`**

Do **not** push directly yet. Once you (1) confirm the production host's auto-deploy & Git LFS support, (2) set `ZOOM_SDK_SECRET` and `VITE_FIREBASE_*` in production env vars, (3) take a `pg_dump` backup, and (4) include the `frontend/Dockerfile` `--legacy-peer-deps` fix via the isolated-worktree fast-forward strategy above, migrating EduFlow 2.0 into `nimishsuhaasmc05/eduflow` is safe and reversible.
