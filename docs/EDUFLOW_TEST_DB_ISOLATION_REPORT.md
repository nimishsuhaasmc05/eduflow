# EduFlow 2.0 — Backend Test Database Isolation Report

**Date:** 2026-12-01  
**Implementation:** `backend/tests/conftest.py`

---

## 1. Root Cause of Prior Test-Data Contamination
Seven backend test modules (`test_auth_email_verification.py`, `test_defect_corrections.py`, `test_final_assessment_proctoring.py`, `test_final_assessment_time_limit.py`, `test_mandatory_final_assessment.py`, `test_phase7_backend_reliability.py`, `test_phase9_leaderboard_security.py`) previously imported `SessionLocal` directly from `app.core.database`, writing test users, courses, quizzes, and enrollments into the configured development PostgreSQL database during `pytest` runs.

---

## 2. Isolation Architecture & Fail-Fast Guard
- **`backend/tests/conftest.py`:**
  1. Sets `os.environ["DATABASE_URL"]` to an isolated temporary SQLite file (`eduflow_pytest_isolated_<pid>.db`) and `AUTO_CREATE_TABLES=true` before `app.core.config` / `app.core.database` are imported.
  2. Overrides `app.core.database.engine` and `app.core.database.SessionLocal` to bind to the isolated SQLite database, creates all schema tables via `Base.metadata.create_all`, and seeds baseline demo accounts/courses inside the isolated SQLite DB only.
  3. Enforces a fail-fast guard in `pytest_configure` and `pytest_runtest_setup`: if `engine.dialect.name == "postgresql"` or `"postgres"` appears in `engine.url`, `pytest.exit(..., returncode=1)` aborts immediately.
  4. Registers `atexit` cleanup to dispose the SQLite engine and unlink the temporary test DB file.
- **PostgreSQL `FOR UPDATE` Concurrency Tests:**
  - `test_postgresql_concurrency_start_abandon_submit` (`test_final_assessment_proctoring.py`) and `test_duplicate_and_parallel_submissions` (`test_final_assessment_time_limit.py`) explicitly skip when `dialect.name == "sqlite"` because SQLite does not support row-level `SELECT ... FOR UPDATE` locking across parallel threads.

---

## 3. Protected PostgreSQL Counts Before vs. After Full `pytest tests/`

| Metric | Before Full `pytest` | After Full `pytest` (`359 passed, 2 skipped`) | Delta |
| :--- | :---: | :---: | :---: |
| `users` | 1,536 | 1,536 | **0** |
| `courses` | 464 | 464 | **0** |
| `courses (published)` | 9 | 9 | **0** |
| `courses (draft)` | 2 | 2 | **0** |
| `courses (archived)` | 453 | 453 | **0** |
| `modules` | 39 | 39 | **0** |
| `enrollments` | 682 | 682 | **0** |
| `certificates` | 3 | 3 | **0** |
| `video_knowledge` | 35 | 35 | **0** |
| `lesson_knowledge_segments` | 58 | 58 | **0** |
| `quizzes` | 579 | 579 | **0** |
| `quiz_attempts` | 1,391 | 1,391 | **0** |
