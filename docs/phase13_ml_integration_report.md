# EduFlow 2.0 — Phase 13 ML Integration & Fallback Validation Report

**Date:** 2026-11-28  
**ML Decision Gate Reference:** [`phase12_model_decision_report.md`](../ml/reports/phase12_model_decision_report.md) — **Outcome B** (No candidate passed the unchanged Stage-2 all-criteria promotion bar).

---

## 1. Model Promotion & Shadow-Mode Status

- **Model Promotion:** **Deferred.** Neither `H2b`, `H1c`, `H1c_H3b` (`Stage-2`), `H1c_H3c`, `H1c_H3d`, `H1c_H4b`, nor post-hoc `H1c_Platt_Youden` cleared every required gate.
- **Active Reference Baseline:** **`G-Raw`** (`candidate_b_g_raw.onnx` + `candidate_b_g_raw_config.json`) remains in **`RESEARCH_CANDIDATE` shadow mode** (`candidateBService.ts`).
- **Clear Product Distinction (Section 5.3):**
  - **Heuristic Production Closed-Loop Engine:** `learnerStateClassifier.ts` + `closedLoopController.ts` + `AdaptiveCheckinService` drive non-blocking adaptive interventions.
  - **Shadow-Mode Research Candidate:** `candidateBService.ts` (`G-Raw`) + `affectNetService.ts` (`affectnet_enet_b0_dual.onnx`) run in shadow mode only (`RESEARCH_CANDIDATE`) and never drive academic penalties, grades, or diagnostic claims.
  - **No Unvalidated Accuracy Claims:** No unvalidated ML accuracy percentages are presented as production claims in the UI.

---

## 2. Verified Fallback, Parity & Affective Flow Guarantees

| Check | Verification Method & Evidence | Status |
|---|---|---|
| **AffectNet ONNX Contract** | `ml/tests/test_affectnet_validation.py` (`6 passed`) + `src/services/__tests__/affectNetService.test.ts` (`8 passed`) | **Verified** |
| **Browser ONNX Loading & Missing-Model Fallback** | `frontend/tests/candidate_b_inference.test.mjs`, `affectNetService.test.ts` (degraded shadow mode on missing config/session; never blocks ordinary learning) | **Verified** |
| **Python-to-Browser Feature Parity** | `frontend/tests/phase4_parity_audit.test.mjs` & `phase5a_parity_corrections.test.mjs` (`F-01`–`F-05` parity suite) | **Verified** |
| **Webcam Optionality & Privacy** | `WebcamMonitor.tsx`, `visionEngine.ts`, `adaptive_checkin.test.mjs`, `webcam_lifecycle_reliability.test.mjs`, Playwright `04-live-class-and-webcam.spec.ts` (zero raw frame uploads, `INSUFFICIENT_DATA` / `null` / `0.0` confidence when offline) | **Verified (Mocked Browser)** |
| **Sustained Evidence & Cooldowns** | `90.0s` sustained evidence (`AdaptiveCheckinService`), `3` check-in questions, `300s` cooldown (`300000ms`), no yawning/drowsiness conflation (`learnerConfig.ts`), zero academic penalties | **Verified** |
| **Artifact & Rollback Integrity** | `ml/experiments/candidate_b_frozen_effnet/` (`399/399` SHA256), `stage2_full_cv/` (`374/374` SHA256), `phase12_stage2/` (`188/188` SHA256), `frontend/public/models/` untouched | **Verified** |
| **Physical Hardware Latency/Memory** | Real USB/integrated webcam CPU/memory profiling on physical hardware | **UNVERIFIED / BLOCKED** |
