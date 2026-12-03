# EduFlow 2.0 — Privacy & Data Protection Architecture

> [!NOTE]
> This document describes the implemented privacy, consent, export, and telemetry-erasure controls in EduFlow 2.0 as verified in the codebase, along with explicit unresolved legal and platform-owner policy decisions. It does **not** constitute legal advice or assert regulatory certification (e.g., DPDP, GDPR, FERPA).

---

## 1. Client-Side Raw-Frame Guarantee

- **Local Browser Processing Only:** Webcam video streams acquired via `navigator.mediaDevices.getUserMedia` in `frontend/src/services/visionEngine.ts` (`ClientVisionEngine`) and `frontend/src/hooks/useProctoringMonitor.ts` are processed strictly in client-side browser memory using MediaPipe Face Mesh (`@mediapipe/face_mesh`).
- **Zero Raw Video Transmission:** Raw webcam frames, video streams, and facial images are **not** transmitted to or stored by the EduFlow backend for affective telemetry (`POST /api/v1/affective/telemetry`). Only derived numerical scores and discrete state labels leave the browser, and only when the user has explicitly opted in.
- **Simulation Guard:** In `frontend/src/context/AffectiveContext.tsx`, developer-simulated metrics (`attentionMonitor.isSimulationActive()`) are blocked from submitting to backend telemetry.

---

## 2. What Affective Telemetry Is Collected & Why

### 2.1 Optional Closed-Loop Affective Telemetry (`POST /api/v1/affective/telemetry`)
Defined by `AffectiveFramePayload` (`backend/app/schemas/affective.py`) and persisted in `AffectiveTelemetry` (`backend/app/models/affective.py`):

- **Context identifiers:** `student_id` (authenticated user), `course_id` (optional), `module_id` (optional), `timestamp_seconds`
- **Derived numerical scores (`0.0` to `1.0`):** `attention`, `confusion`, `boredom`, `engagement`, `distraction`, `cognitive_load`
- **Derived state & intervention fields:** `primary_state`, `intervention_triggered`, `created_at` (plus transient request fields `learner_state`, `eye_state`, `blink_count`, `recent_quiz_score` used during closed-loop decisioning)

**Purpose:**
1. **Closed-Loop Interventions:** `AffectiveClosedLoopEngine.process_telemetry` (`backend/app/services/affective_engine.py`) delegates to `InterventionEngine.decide` to trigger real-time pedagogical nudges (e.g., `FOCUS_NUDGE`, `SIMPLIFY_EXPLANATION`, `INTERACTIVE_QUIZ`, `TAKE_BREAK`) and log outcomes (`POST /api/v1/affective/intervention-outcome`).
2. **Adaptive Learner Profile Trends:** Rolling `focus_score_trend` and `confusion_trend` arrays (up to 50 entries) on `LearnerProfile` and multimodal adaptive summaries (`MultimodalAdaptiveService`, `CognitiveTrendAnalyzer`, `AnalyticsService`).

### 2.2 Other Telemetry Endpoints Checked
- **`POST /api/v1/live-classes/{class_id}/telemetry`** (`backend/app/api/v1/live_classes.py`): Accepts `ClassTelemetrySample` (`attention`, `confusion`, `boredom`, `engagement`, `distraction`, `cognitive_load`, `webcam_active`, `primary_state`, `timestamp_seconds`) and stores `ClassEngagementSample` records via `LiveClassService.record_telemetry_sample` for live-class host/admin analytics and post-class reports.
  - **Current enforcement state:** Enforces live-class access/enrollment authorization (`_is_user_authorized_for_class`), **not** `has_active_affective_consent`. See Section 7 for the open policy/engineering follow-up.
- **`POST /api/v1/adaptive/snapshot`** (`backend/app/api/v1/adaptive.py`): Computes multimodal snapshots using behavioral video playback signals (`video_pauses`, `video_rewinds`, `video_progress_percentage`), quiz performance, and existing persisted telemetry. It does not ingest raw camera frames.

---

## 3. Opt-In Consent & Server-Side Enforcement

1. **Default Opt-Out:** New accounts default to `affective_telemetry_consent = false`.
2. **Consent Persistence (`backend/app/api/v1/users.py`):**
   - `GET /api/v1/users/me/privacy` returns current consent state, `consent_updated_at`, `retention_note`, and per-user `telemetry_summary` (`total_records`, `oldest_record_at`, `latest_record_at`).
   - `PUT /api/v1/users/me/privacy/consent` accepts `{"affective_telemetry_consent": boolean}` and appends an `AuditLog` entry with action `AFFECTIVE_TELEMETRY_CONSENT_GRANTED` or `AFFECTIVE_TELEMETRY_CONSENT_WITHDRAWN` and non-sensitive JSON details (`{"affective_telemetry_consent": <bool>, "scope": "optional_affective_telemetry"}`).
3. **Client-Side Gating (`frontend/src/context/AffectiveContext.tsx`):**
   - `AffectiveProvider` synchronizes consent via `userApi.getPrivacyStatus()` (failing closed to `false` on error or unauthenticated state) and only invokes `closedLoopController.evaluateMetrics(...)` when `telemetryConsentRef.current` is `true`.
4. **Server-Side Enforcement (`backend/app/api/v1/affective.py` & `users.py`):**
   - `has_active_affective_consent(db, user_id)` queries the user's latest consent `AuditLog` entry (`AFFECTIVE_TELEMETRY_CONSENT_GRANTED` vs `AFFECTIVE_TELEMETRY_CONSENT_WITHDRAWN`), defaulting to `False` when absent.
   - `POST /api/v1/affective/telemetry` checks `has_active_affective_consent(db, current_user.id)` before calling `AffectiveClosedLoopEngine.process_telemetry`.
   - When consent is absent or withdrawn, the API rejects the request with **HTTP `403 Forbidden`** and detail `"Affective telemetry consent has not been granted or was withdrawn."`, ensuring zero `AffectiveTelemetry` rows are written.

---

## 4. Consent Withdrawal

- Users can withdraw consent at any time via **Profile → Privacy & Telemetry Consent → Withdraw Telemetry Consent** (`PUT /api/v1/users/me/privacy/consent` with `{"affective_telemetry_consent": false}`).
- Withdrawal appends an `AFFECTIVE_TELEMETRY_CONSENT_WITHDRAWN` entry to `AuditLog`.
- Subsequent calls to `POST /api/v1/affective/telemetry` are **immediately rejected** with HTTP `403 Forbidden`, preventing any further `AffectiveTelemetry` database writes.

---

## 5. Data Export & Telemetry Erasure

- **Self-Service Export (`GET /api/v1/users/me/privacy/export`):**
  - Requires authentication and exports only the authenticated user's non-sensitive profile fields (excluding `hashed_password` and `verification_token_hash`), current `privacy` status, and all `AffectiveTelemetry` records where `student_id == current_user.id`.
- **Self-Service Telemetry Erasure (`DELETE /api/v1/users/me/telemetry`):**
  - Requires authentication and deletes only `AffectiveTelemetry` rows belonging to `current_user.id` (leaving all other users' records untouched).
  - Records an `AuditLog` entry (`AFFECTIVE_TELEMETRY_ERASED`) with `{"deleted_count": <int>}` and returns `deleted_count` and a confirmation message.

---

## 6. Retention Behavior

- As stated by `PRIVACY_RETENTION_NOTE` in `backend/app/api/v1/users.py`:
  > *"Optional affective telemetry is only collected when you explicitly opt in. Retention duration is configurable by the platform owner/administrator under owner-approved policy; no automated deletion schedule or legal compliance certification is implied."*
- Currently, stored `AffectiveTelemetry` records persist until deleted by the user (`DELETE /api/v1/users/me/telemetry`), removed via course deletion cleanup (`DELETE /api/v1/courses/{course_id}`), or purged manually by a database administrator. There is **no** automated background TTL/retention purge job implemented in the codebase.

---

## 7. Unresolved Legal & Platform-Owner Decisions

The following decisions remain explicitly unresolved and require platform-owner policy approval and/or qualified legal counsel review before production rollout:

1. **Concrete Retention Periods & Automated Purge Schedule:** Define exact retention durations (e.g., days/months) and implement an automated purge/anonymization worker for `AffectiveTelemetry`, `ClassEngagementSample`, `InterventionLog`, and `AuditLog`.
2. **Live-Class Telemetry Consent Alignment (`live_classes.py`):** Decide whether `POST /api/v1/live-classes/{class_id}/telemetry` (`ClassEngagementSample`) must also enforce `has_active_affective_consent(db, current_user.id)` (or a separate live-classroom consent scope) and whether `DELETE /api/v1/users/me/telemetry` and `GET /api/v1/users/me/privacy/export` should also include `ClassEngagementSample`.
3. **Derived Profile & Intervention Log Erasure Scope:** Decide whether `DELETE /api/v1/users/me/telemetry` (or a broader account-erasure endpoint) should also clear `LearnerProfile.focus_score_trend`, `LearnerProfile.confusion_trend`, and `InterventionLog` entries derived from past affective telemetry.
4. **Jurisdictional Regulatory Compliance & Age/Guardian Rules:** Complete formal legal assessment under applicable laws (e.g., India DPDP Act, EU GDPR, US FERPA/COPPA) — including age verification, parental/guardian consent flows for minors, DPO/grievance contact details, and data-processing agreements with third-party AI/hosting providers.
5. **Full Account Erasure Endpoint:** Decide on and implement a full user account deletion / anonymization workflow beyond `DELETE /api/v1/users/me/telemetry`.
