# EduFlow 2.0 — Course and Data Quality Audit

**Audit Date:** 2026-12-01  
**Database:** Configured PostgreSQL (`alembic_version = k1l2m3n4o5p6`)  
**Scope:** Full inventory of courses, modules, video/transcript/knowledge records, assessments, enrollments, certificates, user accounts, and ML research datasets/artifacts.

---

## 1. Executive Summary & Live Database Counts (Pre-Cleanup)

| Entity / Table | Count | Notes |
| :--- | :---: | :--- |
| `users` | 1,505 | Includes real/demo accounts + test-generated user rows from legacy integration tests |
| `courses` | 457 | **All 457** currently have `status = 'published'` |
| `modules` | 39 | Belong to only **14 courses** (`443` courses have `0` modules) |
| `enrollments` | 672 | Across 449 courses (including test courses) |
| `certificates` | 3 | Issued on courses `1`, `37`, `39` |
| `video_knowledge` | 12 | Partial extraction coverage across the 39 modules |
| `lesson_knowledge_segments` | 0 | No timestamped lesson knowledge segments persisted yet for seeded courses |
| `quizzes` | 563 | Mostly test-generated final/adaptive quizzes on test courses; 0 configured on courses `1..7`, `29..32` |
| `quiz_questions` | 749 | Questions belonging to those quizzes |
| `quiz_attempts` | 1,371 | Student/test assessment attempt history |
| `activity_events` | 666 | Recorded learning & explainer events |

---

## 2. Classification Criteria & Inventory

Every record group is classified into one of six categories before any action is proposed:

1. **Genuine student-facing learning content (9 courses, 30 modules):**
   - `id=1` *Algorithms and Data Structures* (6 modules, real freeCodeCamp YouTube URL `https://www.youtube.com/watch?v=8hly31xKli0`, 410–943 char transcripts, `enr=5`, `cert=1`)
   - `id=2` *Deep Learning Architecture & Affective Feedback Loops* (3 modules, `/media/sample_course_video.mp4`, `enr=1`)
   - `id=3` *Python for Data Science: From Zero to Analysis* (3 modules)
   - `id=4` *Full-Stack Web Development with React & FastAPI* (4 modules)
   - `id=5` *Introduction to Machine Learning* (3 modules, `enr=1`)
   - `id=6` *Computer Vision Fundamentals with OpenCV* (3 modules)
   - `id=7` *Cognitive Psychology for Learning Design* (3 modules, `enr=1`)
   - `id=29` *Introduction to Python* (3 modules)
   - `id=30` *Web Development Basics* (3 modules)
2. **Incomplete or duplicate demo content (2 courses, 5 modules):**
   - `id=31` *Data Structures and Algorithms* (3 modules, `enr=1`) — duplicates `id=1` (*Algorithms and Data Structures*).
   - `id=32` *Python for Data Science & Machine Learning* (2 modules, `enr=0`) — overlaps with `id=3` and `id=5`.
3. **Seed / test-fixture courses with modules (3 courses, 3 modules):**
   - `id=28` *Advanced Quantum Neural Networks (Premium)* (`teacher_id=1 pgtestuser@eduflow.ai`, placeholder URL `https://youtube.com/watch?v=quantum123`, `Confidential quantum state equations...`, `enr=1`)
   - `id=34` *Uploaded Video Test Course* (`Test transcript`, `enr=1`)
   - `id=35` *URL Video Course Test* (`dQw4w9WgXcQ`, `Sample transcript`, `enr=0`)
4. **Test-generated 0-module fixture courses (443 courses, 0 modules):**
   - Created by automated test suites (`Strict Assessment Course Unique` ×68, `Timed Assessment Course *`, `E2E Proctored Course`, `Test Final Assessment Course`, `Legacy Course Without Assessment`, etc.).
   - Many carry `enrollments`, `quizzes`, `quiz_attempts`, or `certificates` (`id=37`, `id=39`).
5. **Real user-generated data:**
   - All `users`, `enrollments`, `certificates`, `quiz_attempts`, and `activity_events` must be preserved intact without cascade deletion.
6. **ML research data and artifacts (completely separate from student catalog):**
   - `ml/` (`data/`, `ingestion/`, `training/`, `evaluation/`, `experiments/` including `reliability_audit_112subj/`) and `frontend/public/models/` (`affectnet_enet_b0_dual.onnx`, `candidate_a_4state_bundle.json`, `candidate_b_g_raw.onnx`, `candidate_c_v2a_expanded_v1_bundle.json`, `candidate_e_smooth_ord_expanded_v1_bundle.json`, etc.).
   - **Rule:** Read-only/untouched; DAiSEE and shadow models remain completely isolated from the student course catalog.

---

## 3. Quality Issues Identified

1. **Catalog Pollution:** 446 non-student-facing courses (`443` empty 0-module test courses + `3` test-module courses) and `2` duplicate courses (`id=31`, `id=32`) are currently `status='published'` and appear in student catalog listings.
2. **Missing Learning Objectives:** Courses `id=5` (*Introduction to Machine Learning*) and `id=7` (*Cognitive Psychology for Learning Design*) have empty `learning_objectives`.
3. **Missing Timestamped Lesson Knowledge:** `lesson_knowledge_segments` has `0` rows across all 9 genuine courses; `VideoKnowledge` exists on only 12 modules total.
4. **Missing Final Assessments on Curated Courses:** None of the 9 genuine courses (`1..7`, `29..30`) have a `Quiz` with `is_final_assessment = True`, preventing students from completing assessments and unlocking certificates.
5. **YouTube Caption Rate-Limiting:** `youtube-transcript-api` currently receives `RequestBlocked` / `IpBlocked` from YouTube for `8hly31xKli0` from this host IP. Existing curated module transcripts must be preserved and segmented deterministically without fabricating YouTube captions.

---

## 4. Cleanup Manifest (Reversible Operations Only)

| Record(s) | Current Status | Classification | Proposed Action | Reason | Dependencies | Reversible? |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| 443 zero-module courses | `published` | Test fixtures / empty shells | `status = 'archived'` | Prevent empty test shells from appearing in student catalog | `enrollments`, `quizzes`, `quiz_attempts`, `certificates` (`id=37, 39`) preserved | Yes |
| `id=28, 34, 35` (3 courses) | `published` | Test-fixture courses with placeholder content | `status = 'archived'` | Remove `quantum123` / `Test transcript` / `dQw4w9WgXcQ` from catalog | `enrollments` (`id=28, 34`), `modules`, `video_knowledge` preserved | Yes |
| `id=31, 32` (2 courses) | `published` | Duplicate demo courses | `status = 'draft'` | Avoid redundant DSA & Python/ML duplicates alongside `id=1, 3, 5` | `enrollment` on `id=31` preserved | Yes |
| `id=5, 7` | `published` | Genuine courses missing objectives | Populate `learning_objectives` | Ensure complete course overview metadata | None | Yes |
| `id=1..7, 29, 30` (30 modules) | `published` | Genuine courses missing segments & exams | Run `VideoKnowledgeService.extract_and_persist_for_module` + add 5-question Final Assessment per course | Enable timestamped adaptive grounding, AI Tutor context, and legitimate certificate eligibility | Preserves existing `transcript`, `enrollments`, `certificates` | Yes |
