# EduFlow 2.0 — GitHub CI Stabilization & Public Deliverables Removal Report

**Date:** 2026-12-01  
**Repository:** `https://github.com/nimishsuhaasmc05/eduflow-2.0` (`PUBLIC`, default branch `main`)  
**Legacy Repository Preserved:** `https://github.com/nimishsuhaasmc05/eduflow` (unchanged; remote `legacy-origin`)

---

## 1. Deliverables Removed from Public GitHub Repository

Removed `release/EduFlow_2.0_Final_Deliverables/` (`14` files) from `main` in commit `41412ac93fcac287c887ac61d051f87811f62f94`:

- `release/EduFlow_2.0_Final_Deliverables/EDUFLOW_IEEE_REVISED_PAPER_FINAL.pdf`
- `release/EduFlow_2.0_Final_Deliverables/EDUFLOW_IEEE_REVISED_PAPER_SOURCE.docx`
- `release/EduFlow_2.0_Final_Deliverables/EDUFLOW_APPLICATION_SCREENSHOTS.pdf`
- `release/EduFlow_2.0_Final_Deliverables/MANIFEST.md`
- `release/EduFlow_2.0_Final_Deliverables/MANIFEST.json`
- `release/EduFlow_2.0_Final_Deliverables/screenshots/SCREENSHOT_MANIFEST.md`
- `release/EduFlow_2.0_Final_Deliverables/screenshots/01-landing-page.jpg` through `08-live-class.jpg` (`8` JPEGs)

**Verification:**
- Remote `main` tree inspection confirmed `release/` has `0` entries (`520` total blobs remotely vs `534` previously).
- All `14` local files under `release/EduFlow_2.0_Final_Deliverables/` remain **intact and readable** on local disk.
- Removed the now-broken `## 📦 Final Release Deliverables` section from `README.md`.
- **History Disclosure:** Removing files via a normal forward commit (`41412ac93fcac287c887ac61d051f87811f62f94`) removes them from `HEAD` (`main`) and future clones/checkouts, but does **not** erase them from earlier commit `f0a420951395e154a5bfe929107aab38d83e084b` because Git history was preserved without rewriting or force-pushing.

---

## 2. Root Causes Diagnosed in Failed CI Run #1 (`46621569210`)

Run URL: `https://github.com/nimishsuhaasmc05/eduflow-2.0/actions/runs/46621569210` (commit `f0a420951395e154a5bfe929107aab38d83e084b`)

| Job | Step & Exit Code | Exact First Error & Root Cause | Fix Applied |
|---|---|---|---|
| **Frontend Lint, Typecheck, Build & Test** | Step 5 (`npm ci`), exit code `1` | `npm error code ERESOLVE`: `lucide-react@0.354.0` declares `peer react@"^16.5.1 \|\| ^17.0.0 \|\| ^18.0.0"`, conflicting with `react@^19.0.0` during strict `npm ci` resolution on a fresh runner. | Updated `npm ci` to `npm ci --legacy-peer-deps` in `.github/workflows/ci.yml` (and `.github/workflows/deploy.yml`) so the locked dependency graph installs identically without risking icon breaking changes. |
| **Backend Pytest Suite** | Step 5 (`pytest tests -q`), exit code `4` | `ImportError` in `tests/conftest.py:28` (`ModuleNotFoundError: No module named 'app'`): bare `pytest` does not insert CWD (`backend/`) into `sys.path[0]`, whereas `python -m pytest` does. | Changed `pytest tests -q` to `python -m pytest . -q` in `.github/workflows/ci.yml` (runs both `backend/tests/` and root `backend/test_*.py` with `backend/` on `sys.path`). |
| **ML Inference Validation** | Step 5 (`Verify ONNX artifacts`), exit code `1` | `SHA-256 mismatch for ml/models/weights/affectnet_enet_b0.onnx: expected ...89d3a5, got ...89d83a5`: 1-character typo (`89d3a5` instead of `89d83a5`) in `.github/workflows/ci.yml`. (`download_weights.py` download and SHA-256 check for `enet_b0_8_va_mtl.pt` succeeded.) | Corrected expected SHA-256 to `23cafa0f1d488bd959316205e24aa0d49c230ed699141019aad94731a89d83a5` and used `python -m pytest ml/tests/test_affectnet_validation.py -q`. |

### Node.js 20 Deprecation Warnings
Run #1 emitted runner warnings for `actions/checkout@v4`, `actions/setup-python@v5`, and `actions/setup-node@v4`. Updated both `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` to Node 24-native official releases: `actions/checkout@v7`, `actions/setup-python@v7`, and `actions/setup-node@v7`.

---

## 3. Files Modified

- `.github/workflows/ci.yml` — Fixed all three job root causes and upgraded action versions to `@v7`.
- `.github/workflows/deploy.yml` — Upgraded action versions to `@v7`, Python `3.12`, Node `22`, and `npm ci --legacy-peer-deps` while keeping `workflow_dispatch` + `DEPLOY` + `environment: production` deployment gates intact (`NOT DEPLOYED`).
- `README.md` — Removed the `Final Release Deliverables` section that pointed to `release/EduFlow_2.0_Final_Deliverables/`.
- `docs/EDUFLOW_GITHUB_CI_STABILIZATION_REPORT.md` — This stabilization report.

---

## 4. Local Verification Results (Exact Commands)

| Suite | Command | Exit Code | Result |
|---|---|---:|---|
| Workflow YAML | `python -c "import yaml, pathlib; [yaml.safe_load(...)]"` | `0` | `YAML VALID` (`ci.yml`, `deploy.yml`) |
| ML CI | `python ml/models/download_weights.py enet_b0_8_va_mtl` + `python -m pytest ml/tests/test_affectnet_validation.py -q` | `0` | Weight SHA-256 verified; **6 passed** in `9.90s` |
| Backend CI | `python -m pytest . -q` (from `backend/`, `ENVIRONMENT=test`, `sqlite:///./ci_test.db`) | `0` | **539 passed, 4 skipped** in `168.65s` (2 SQLite-skipped PG `FOR UPDATE` tests + 2 unconfigured `TEST_PG_ADMIN_URL` migration tests) |
| Frontend CI | `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm test` | `0` | `0` lint warnings, `0` TS errors, build succeeded, **76/76 passed** (`68` `.test.mjs` + `8` `affectNetService.test.ts`) |

---

## 5. Git Commits & Verified GitHub Actions Result

- **Initial Publication Commit:** `f0a420951395e154a5bfe929107aab38d83e084b`
- **Stabilization & Deliverables Removal Commit:** `41412ac93fcac287c887ac61d051f87811f62f94` (`fix(ci,repo): stabilize GitHub Actions workflows and remove public release deliverables`, fast-forward push to `eduflow-2.0` `main`)
- **Verified GitHub Actions Run:** `https://github.com/nimishsuhaasmc05/eduflow-2.0/actions/runs/46625066674`
  - **Overall Status:** `completed` — **`success`**
  - `Backend Pytest Suite`: **`success`**
  - `ML Inference Validation`: **`success`**
  - `Frontend Lint, Typecheck, Build & Test`: **`success`**
  - **Annotations / Warnings:** `0` (Node.js 20 deprecation warnings eliminated)
- **Deployment Status:** **NOT DEPLOYED**

---

## 6. Unresolved Items / Environment Limitations

- Playwright E2E (`npm run test:e2e`), live PostgreSQL `FOR UPDATE` concurrency tests (`TEST_PG_ADMIN_URL` / live PG server), live Firebase RS256 verification, physical webcam Gate 8 hardware checks, and two-device WebRTC media streaming are outside the automated `ci.yml` unit/parity suite and remain verified/documented as previously reported.
