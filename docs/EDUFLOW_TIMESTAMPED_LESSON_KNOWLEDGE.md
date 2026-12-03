# EduFlow 2.0 — Automatic Timestamped Lesson Knowledge Extraction

**Date:** 2026-11-30  
**Status:** Implemented & Automated-Tested (Manual End-to-End Teacher Upload UI Walkthrough Recommended)

---

## 1. Extraction Architecture & Transcript Sources

`VideoKnowledgeService` (`backend/app/services/video_knowledge_service.py`) automatically extracts and validates lesson segments whenever a teacher creates a course (`POST /api/v1/courses`), adds or updates a module (`POST/PUT /api/v1/courses/{course_id}/modules`), uploads a video (`POST /api/v1/videos/upload` with `module_id`), or triggers a manual re-extraction (`POST /api/v1/videos/module/{module_id}/reextract`).

**Transcript / Caption Priority (`parse_timestamped_cues`):**
1. **Explicit Timestamped Transcripts:** SRT/VTT cue blocks (`HH:MM:SS,mmm --> HH:MM:SS,mmm`) and inline/line-start `[MM:SS]`, `[HH:MM:SS]`, or `MM:SS` markers.
2. **YouTube Captions:** Public timestamped captions via `fetch_timestamped_youtube_transcript(video_url)`.
3. **Untimestamped Transcripts:** Paragraph/sentence chunking with `is_timestamped = False` (status `COMPLETED_UNTIMESTAMPED`) — timestamps are **never** fabricated.
4. **Missing Transcript:** Safe metadata fallback (`COMPLETED_UNTIMESTAMPED`) without blocking course or module creation.

---

## 2. Timestamp Validation & Idempotency

`build_validated_segments()` enforces:
- `start_seconds >= 0` and `start_seconds < end_seconds`
- Bounds within `[0, video_duration_seconds]` when duration is known
- Strictly monotonic, non-overlapping segment ordering (`start >= prev_end`)
- Filtering of empty or ultra-short (`< 15` chars) segments and deduplication of titles/evidence
- Verbatim `source_evidence` preserved on every segment

**Idempotency (`extract_and_persist_for_module`):**
- Computes a SHA-256 `content_hash` over `(video_url, title, description, transcript, duration_seconds)`.
- Re-running extraction with unchanged content returns the existing `VideoKnowledge` record without duplicating `LessonKnowledgeSegment` rows.
- `force_reanalyze=True` or modified content atomically replaces segments for that module.
- Exceptions during extraction set `extraction_status = "FAILED"` and `extraction_error` without blocking course/module persistence.

---

## 3. Data Model & Relationships

- **`VideoKnowledge` (`backend/app/models/course.py`):** Extended with `extraction_status`, `extraction_error`, `is_timestamped`, `video_duration_seconds`, `content_hash`, and `segments` relationship (plus Alembic migration `backend/alembic/versions/k1l2m3n4o5p6_add_lesson_knowledge_segments.py`).
- **`LessonKnowledgeSegment` (`lesson_knowledge_segments`):** Linked to `video_knowledge.id` (`ON DELETE CASCADE`), `courses.id`, and `course_modules.id` (`segment_index`, `start_seconds`, `end_seconds`, `title`, `concepts`, `important_points`, `terminology`, `source_evidence`, `is_timestamped`).

---

## 4. Adaptive Check-In Integration & Safety Preservation

`AdaptiveCheckinService._extract_reached_lesson_context()` (`backend/app/services/adaptive_checkin_service.py`) queries `LessonKnowledgeSegment` strictly for the active `module_id`:
- **Timestamped mode (`grounding_mode = "timestamped_segments"`):** Includes only segments with `start_seconds <= playback_position_seconds` (with a `+5s` tolerance only for segment 0), excluding all future segments and preserving `source_evidence` on Q1 (`understanding_check`).
- **Untimestamped mode (`grounding_mode = "untimestamped_approximate"`):** Uses untimestamped segments or reached transcript approximation without accessing other modules' knowledge.
- **Preserved Safety Rules:** `SUSTAINED_EVIDENCE_SECONDS = 60.0`, `COOLDOWN_SECONDS = 300`, `PROVISIONAL_CONFIDENCE_THRESHOLD = 0.75`, `CHECKIN_QUESTION_COUNT = 3`, `MAX_STEP_SECONDS = 15.0`, `MAX_EVIDENCE_GAP_SECONDS = 45.0`, two independent server-persisted signals, no webcam-only trigger, and shadow-only ML isolation.

---

## 5. Privacy Considerations

- Extraction processes only teacher-provided course/module metadata, transcripts, and video URLs/captions.
- Student webcam frames remain strictly browser-local and are never uploaded, stored, or used by lesson knowledge extraction.

---

## 6. Automated Test Results & Limitations

- **Backend Pytest (`test_lesson_knowledge_extraction.py`, `test_adaptive_checkin_stage_a.py`, `test_adaptive_checkin_stage_b.py`, `test_adaptive_checkin_lesson_grounded.py`, `test_final_assessment_proctoring.py`):** `26/26` passed (`24.73s`).
- **Frontend Unit & Parity (`npm.cmd test`):** `56/56` `.test.mjs` + `8/8` `affectNetService.test.ts` passed.
- **Playwright E2E (`02-student-learning-and-adaptive.spec.ts`, `03-teacher-and-admin-workflows.spec.ts`, `10-dev-shadow-qa.spec.ts`):** `5/5` passed (`18.5s`).
- **Known Limitations:** Uploaded local MP4/WebM files without a teacher-provided `[MM:SS]`/SRT/VTT transcript do not run local speech-to-text ASR (no local Whisper/ASR dependency is installed); they are marked `COMPLETED_UNTIMESTAMPED` and prompt the teacher in `CourseEditorModal` to add `[MM:SS]` timestamps if timestamped precision is desired.

---

## 7. Manual Verification Instructions

1. Start backend (`uvicorn main:app --port 8000`) and frontend (`npm.cmd run dev -- --port 5173`), and run `alembic upgrade head` in `backend/` if using an existing PostgreSQL database.
2. Log in as a teacher, open **Upload Course** or **Course Editor**, add a module with a `[MM:SS]` timestamped transcript (or YouTube URL with captions), and save.
3. Confirm the module card displays **"Timestamped Knowledge Ready (N segments)"** (and test **Re-extract Knowledge**).
4. Log in as an enrolled student, play the module up to an early timestamp, and verify adaptive check-in Q1 references only reached segments.
