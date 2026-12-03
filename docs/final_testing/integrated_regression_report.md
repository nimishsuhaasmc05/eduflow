# EduFlow 2.0 — Final Integrated Regression Report (Part G)

**Execution Date:** 2026-11-28
**Repository Branch:** `main`
**Alembic Head:** `j0k1l2m3n4o5` (`add_student_calendar_events`, 15 revisions)

---

## 1. Integrated Regression Summary

| Check | Command / Scope | Latest Result | Notes |
|---|---|---|---|
| **Backend Full Pytest Suite** | `backend\.venv_new\Scripts\python.exe -m pytest tests -q` | **335 passed, 0 failed** (`86` warnings, `115.52s`) | Includes `test_student_calendar.py` (5) and `test_part_f_defect_fixes.py` (2). |
| **PostgreSQL Alembic Head & Roundtrip** | `alembic upgrade head` (live PostgreSQL 5432) + isolated `upgrade head -> downgrade -> upgrade head` | **PASS** (`j0k1l2m3n4o5`) | Data preserved; schema parity verified. |
| **Frontend TypeScript Check** | `.\node_modules\.bin\tsc.cmd --noEmit` | **PASS** (exit `0`) | Zero type errors. |
| **Frontend ESLint** | `npm.cmd run lint` (`--max-warnings 0`) | **PASS** (exit `0`, 0 warnings) | Clean across all `ts`/`tsx` files. |
| **Frontend Unit Tests** | `npm.cmd test` (`tests/*.test.mjs` + `affectNetService.test.ts`) | **44 passed, 0 failed** (`36 + 8`) | Covers ONNX AffectNet, Candidate B, MediaPipe privacy/offline null invariants, ClosedLoopController. |
| **Frontend Production Build** | `npm.cmd run build` (`vite build`) | **PASS** (exit `0`, `16.32s`) | `dist/wasm/` and `dist/models/` bundled cleanly. |
| **Playwright Full E2E Suite** | `npx.cmd playwright test` (`e2e/01` – `e2e/06`) | **20 passed, 0 failed** (`43.4s`) | Includes `06-onnx-wasm-and-login-theme.spec.ts` (B1 ONNX/WASM dev serving + B2 Login Warm Editorial theme). |
| **Part E/F Live Integrated Stack Retest** | Chrome Playwright against `http://127.0.0.1:5174` -> `http://127.0.0.1:8010` | **PASS** | Zero SVG `<circle>` errors, zero Firebase `400` on login, zero `403`/`404` on `/teacher`, `DELETE /api/v1/courses/414` -> `200`, `PUT /api/v1/admin/settings` persisted across reload, mobile calendar height `734px`, mobile hub/library tabs unclipped. |
| **ML Artifact SHA256 Integrity** | `milestone5b_full_inner_oof`, `stage2_full_cv`, `phase12_stage2` manifests | **PASS (`0` mismatches)** | `399/399` (M5B), `374/374` (Stage-2), `188/188` (Phase12_S2). Outcome B (`G-Raw` baseline, Candidate B shadow mode) retained. |
| **Local Acceptance Preflight** | `scripts\verify_local_acceptance.ps1` | **PASS** (exit `0`) | `1` blocked item (`docker` CLI absent on host); `2` warnings (`psql` CLI absent on PATH, Zoom S2S keys unset -> WebRTC active). |

---

## 2. ML & Privacy Guardrails (Part H)

- **G-Raw Baseline & Candidate B Shadow Mode (Outcome B):** Preserved untouched; no production promotion or model overwrite performed.
- **Offline / Missing Face Privacy Invariant:** `AffectiveContext`, `attentionMonitor`, and `learnerStateClassifier` emit `null` metrics and `INSUFFICIENT_DATA` (`0.0` confidence) with zero synthetic zero-filling and zero telemetry leakage.
- **Calendar & Resource Isolation:** `/api/v1/calendar/*` enforces `allow_student` and strict `student_id == current_user.id` ownership (`403` / `404` cross-student isolation).
- **Admin Settings RBAC & Audit:** `PUT /api/v1/admin/settings` enforces `allow_admin` (`403` for students/teachers), validates inputs (`422`), and records `AuditLog` entries.
