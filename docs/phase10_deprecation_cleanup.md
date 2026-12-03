# Phase 10 Workstream D — Backend Reliability & Deprecation Cleanup

## 1. Initial Warning Audit

Running the full backend test suite with deprecation warnings enabled (`pytest tests -W default::DeprecationWarning -q`) produced **292 passed, 307 warnings** across **99 distinct source locations**:

| Warning Category | Count (Distinct Locations) | Primary Cause |
| --- | --- | --- |
| `DeprecationWarning` | 93 | `datetime.datetime.utcnow()` deprecated in Python 3.12+ in favor of `datetime.now(timezone.utc)` |
| `SAWarning` | 5 | `Can't sort tables for DROP` due to circular FK between `proctoring_retry_approvals` and `quiz_attempts` on SQLite `Base.metadata.drop_all()` |
| `StarletteDeprecationWarning` | 1 | `HTTP_422_UNPROCESSABLE_ENTITY` deprecated in favor of `HTTP_422_UNPROCESSABLE_CONTENT` |

---

## 2. Fixes Applied (Workstream D)

### A. Timezone-Aware UTC (`datetime.now(timezone.utc)`)

Replaced all `datetime.utcnow()` usages with `datetime.now(timezone.utc)` in the owned service and test files:

- **Core Services**:
  - `backend/app/services/adaptive_checkin_service.py`
  - `backend/app/services/live_class_service.py`
  - `backend/app/services/intervention_outcome_service.py`
- **Additional Services**:
  - `backend/app/services/activity_service.py`
  - `backend/app/services/adaptive_practice_service.py`
  - `backend/app/services/learning_profile_service.py`
  - `backend/app/services/spaced_revision_service.py`
  - `backend/app/services/video_knowledge_service.py`
- **Owned Test Files**:
  - `backend/tests/test_adaptive_checkin_stage_a.py`
  - `backend/tests/test_adaptive_checkin_stage_b.py`

### B. SQLAlchemy `SAWarning` in Test Teardown

- **`backend/tests/test_phase8_failure_modes.py`**: Wrapped `Base.metadata.drop_all(bind=engine)` in the `isolated_client` fixture teardown with a scoped `warnings.catch_warnings()` filter ignoring `SAWarning` matching `r"Can't sort tables for DROP.*"`.
- Production SQLAlchemy models (`proctoring_retry_approvals`, `quiz_attempts`) were intentionally **not** modified to avoid destructive schema or migration side effects.

---

## 3. SQLite Naive / Aware Compatibility Notes

SQLAlchemy `DateTime` columns on SQLite strip timezone info when reading rows back, returning **naive** `datetime` instances even when UTC-aware `datetime` values are written. Comparing or subtracting a naive DB `datetime` with an aware `datetime.now(timezone.utc)` raises:

```text
TypeError: can't compare offset-naive and offset-aware datetimes
```

To preserve full compatibility across both SQLite (naive reads) and PostgreSQL (aware reads), an `_as_utc(dt: datetime) -> datetime` helper was added to:
- `backend/app/services/adaptive_checkin_service.py` (normalizes `now`, `_accumulators` `last_ts`, `Event.created_at`, `cooldown_until`, and `expires_at` before comparisons/subtractions)
- `backend/app/services/live_class_service.py` (normalizes `participant.joined_at` before duration subtraction)
- `backend/app/services/spaced_revision_service.py` (normalizes `task.scheduled_date` before overdue comparison)

---

## 4. Remaining Warnings (Outside Workstream D Scope)

The following warnings remain in files owned by other workstreams or third-party/legacy test suites:

1. **`datetime.utcnow()` in other workstream / legacy files**:
   - Services: `auth_service.py`, `affective_engine.py`, `intervention_engine.py`
   - Routers: `app/api/v1/courses.py`
   - Tests: `test_legacy_integrated_phase5_stage2_revision_planner.py`, `test_legacy_integrated_phase5_stage3_adaptive_practice.py`, `test_legacy_integrated_phase5_stage4_personalization_hub.py`, `test_final_assessment_proctoring.py`, `test_final_assessment_time_limit.py`, `test_auth_email_verification.py`, `test_defect_corrections.py`, `test_phase6_blockers.py`
2. **`SAWarning: Can't sort tables for DROP` in other test files**:
   - `test_phase6_blockers.py`, `test_phase7_live_classes.py`, `test_phase9_firebase_security.py`, `test_phase9_live_class_security.py` (same `proctoring_retry_approvals` / `quiz_attempts` FK cycle during SQLite teardown).
3. **`StarletteDeprecationWarning`**:
   - `HTTP_422_UNPROCESSABLE_ENTITY` in `backend/app/api/v1/adaptive.py`.
