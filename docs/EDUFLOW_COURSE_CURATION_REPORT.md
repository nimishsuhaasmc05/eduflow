# EduFlow 2.0 — Course Curation & Data Provenance Report

**Date:** 2026-12-01  
**Audit Companion:** `docs/EDUFLOW_COURSE_AND_DATA_QUALITY_AUDIT.md`  
**Reversible Snapshot:** `backend/data/pre_curation_snapshot.json`

---

## 1. Before vs. After Catalog Counts

| Metric | Before Curation | After Curation (Live PostgreSQL) |
| :--- | :---: | :---: |
| **Total Courses** | 457 | 464 *(0 rows deleted; +7 test-created rows during `pytest` then archived)* |
| **Published Courses** | 457 | **9** *(curated, multi-module, assessed)* |
| **Draft Courses** | 0 | **2** *(duplicate demo courses `id=31, 32`)* |
| **Archived Courses** | 0 | **453** *(443+7 zero-module shells + 3 test courses `id=28, 34, 35`)* |
| **Total Modules** | 39 | 39 *(preserved intact)* |
| **Users** | 1,505 | 1,505 *(0 deleted/modified)* |
| **Enrollments** | 672 | 672 *(0 deleted/modified)* |
| **Certificates** | 3 | 3 *(0 deleted/modified)* |
| **Quiz Attempts** | 1,371 | 1,371 *(0 deleted/modified)* |
| **VideoKnowledge Records** | 12 | **35** |
| **LessonKnowledgeSegment Records** | 0 | **58** |
| **Quizzes (inc. Final Assessments)** | 563 | **572** *(+9 configured 5-question Final Assessments)* |

---

## 2. Curated Student-Facing Catalog (9 Published Courses)

1. **`id=1` — Algorithms and Data Structures** (`6` modules, `Computer Science`, `Beginner to Intermediate`, `teacher=25 curriculum@freecodecamp.org`) — `freeCodeCamp.org` (*Algorithms and Data Structures Tutorial - Full Course for Beginners*, `https://www.youtube.com/watch?v=8hly31xKli0`), rich transcripts (410–943 chars/module), timestamped `LessonKnowledgeSegment`s, and 5-question Final Assessment.
2. **`id=2` — Deep Learning Architecture & Affective Feedback Loops** (`3` modules, `AI & Machine Learning`, `Advanced`) — `3Blue1Brown` (*But what is a neural network? | Deep learning chapter 1*, `https://www.youtube.com/watch?v=aircAruvnKk`).
3. **`id=3` — Python for Data Science: From Zero to Analysis** (`3` modules, `Data Science`, `Beginner`) — `freeCodeCamp.org` (*Learn Python for Data Science – Full Course for Beginners*, `https://www.youtube.com/watch?v=CMEWVn1uZpQ`).
4. **`id=4` — Full-Stack Web Development with React & FastAPI** (`4` modules, `Web Development`, `Intermediate`) — `freeCodeCamp.org` (*Learn HTML5 and CSS3 From Scratch*, `mU6anWqZJcc`; *React Course - Beginner's Tutorial*, `bMknfKXIFA8`) + `ProgrammingKnowledge` (*FastAPI Tutorial for Beginners*, `VirndPTeRaw`).
5. **`id=5` — Introduction to Machine Learning** (`3` modules, `AI & Machine Learning`, `Beginner`) — `freeCodeCamp.org` (*Scikit-Learn Course - Machine Learning in Python Tutorial*, `https://www.youtube.com/watch?v=pqNCD_5r0IU`) — Missing `learning_objectives` populated.
6. **`id=6` — Computer Vision Fundamentals with OpenCV** (`3` modules, `AI & Machine Learning`, `Intermediate`) — `freeCodeCamp.org` (*OpenCV Course - Full Tutorial with Python*, `https://www.youtube.com/watch?v=oXlwWbU8l2o`).
7. **`id=7` — Cognitive Psychology for Learning Design** (`3` modules, `Education & Psychology`, `Beginner`) — `CrashCourse` (*How We Make Memories*, `bSycdIx-C48`; *Memory: Crash Course Study Skills #3*, `SZbdK9e9bxs`; *Remembering and Forgetting*, `HVWbrNls-Kw`) — Missing `learning_objectives` populated.
8. **`id=29` — Introduction to Python** (`3` modules, `Programming`, `Beginner`) — `freeCodeCamp.org` (*Python for Beginners – Full Course*, `https://www.youtube.com/watch?v=eWRfhZUzrAc`).
9. **`id=30` — Web Development Basics** (`3` modules, `Web Development`, `Intermediate`) — `freeCodeCamp.org` (*Learn HTML5 and CSS3*, `mU6anWqZJcc`; *JavaScript Programming - Full Course*, `jS4aFq5-91M`; *React Course*, `bMknfKXIFA8`).

---

## 3. Data Provenance & Separation from ML Research Artifacts

- **Product Course Media & Transcripts:**
  - `Course 1` uses the external freeCodeCamp YouTube lecture (`8hly31xKli0`) paired with curated module transcripts in `backend/app/seed_courses.py`. During this run, `youtube-transcript-api` encountered `RequestBlocked`/`IpBlocked` from YouTube on the host IP, so original module transcripts were preserved without fabricating YouTube captions and segmented deterministically into `LessonKnowledgeSegment` rows.
  - `Courses 2–7, 29, 30` use the local sample video asset (`backend/media/sample_course_video.mp4`) and authored curriculum transcripts/objectives.
  - `frontend/src/utils/libraryData.ts` holds static Digital Library reference cards (client-side only).
- **ML Research Datasets & Model Artifacts (Completely Isolated):**
  - `ml/` (`data/`, `ingestion/`, `training/`, `evaluation/`, `experiments/` including `reliability_audit_112subj/`) and `frontend/public/models/` (`affectnet_enet_b0_dual.onnx`, `candidate_a_4state_bundle.json`, `candidate_b_g_raw.onnx`, `candidate_c_v2a_expanded_v1_bundle.json`, `candidate_e_smooth_ord_expanded_v1_bundle.json`) were verified intact and untouched. Candidate C and Candidate E remain `shadow_only`.

---

## 4. Quality Gates & Code Changes

- **Zero-Module Publish Guard:** Added validation in `PUT /api/v1/courses/{course_id}` (`backend/app/api/v1/courses.py`) and `POST /api/v1/admin/courses/{course_id}/status` (`backend/app/api/v1/admin.py`) returning `400 Bad Request` if a teacher or admin attempts to publish a course with `0` modules.
- **Automated Regression Test:** Added `test_cannot_publish_empty_zero_module_course` to `backend/tests/test_role_workflows_security.py`.

---

## 5. Verification Results (Isolated DBs + Static/E2E)

- **Isolated Backend Pytest (`task-13358`, 30 isolated SQLite test files):** `208 passed, 0 failed` (`106.35s`).
- **Frontend Tests, Lint, TypeScript & Build (`task-13359`):** `62/62` `.test.mjs` + `8/8` `affectNetService.test.ts` passed; ESLint (`--max-warnings 0`) passed; `tsc --noEmit` passed; `vite build` passed (`13.10s`).
- **Playwright E2E (`task-13360`, specs `02, 03, 08, 09, 10, 11`):** `8 passed` (`23.0s`).
- **PostgreSQL Post-Test Observation:** A subset of pre-existing backend test files in the 30-file run still connect to `SessionLocal()` rather than an isolated SQLite DB, creating `+7` zero-module test courses (`457 -> 464`); those `7` zero-module test courses were immediately archived (`status='archived'`), restoring the student-facing published catalog to **`9` published, `2` draft, `453` archived**.
