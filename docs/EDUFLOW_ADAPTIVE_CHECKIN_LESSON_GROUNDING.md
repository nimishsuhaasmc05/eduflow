# EduFlow 2.0 — Intelligent, Lesson-Grounded Adaptive Check-Ins

**Date:** 2026-11-30  
**Status:** Implemented & Verified (All Original Safety Thresholds Preserved)

---

## 1. Preserved Safety Thresholds & Non-Autonomy Guarantees

All server-authoritative thresholds in `backend/app/services/adaptive_checkin_service.py` remain unchanged:
- `SUSTAINED_EVIDENCE_SECONDS = 60.0`
- `COOLDOWN_SECONDS = 300`
- `PROVISIONAL_CONFIDENCE_THRESHOLD = 0.75`
- `CHECKIN_QUESTION_COUNT = 3`
- `MAX_STEP_SECONDS = 15.0`
- `MAX_EVIDENCE_GAP_SECONDS = 45.0`
- `EVIDENCE_WINDOW_SECONDS = 300`
- **Two independent server-persisted signals** (`len(supporting_signals) >= 2`) required.
- **Webcam observations alone never qualify** (`webcam_available` / `attention` do not count as an independent signal).
- **No autonomous ML-based interventions** and zero impact on formal `QuizAttempt` or `LearnerProfile` mastery (`formal_assessment_impact: false`, `mastery_impact: false`).

---

## 2. Behaviour-Aware Pedagogical Framing

`_derive_behaviour_estimate()` maps qualifying server-persisted signals (plus optional validated context) to a provisional, non-diagnostic behavioural category:
- `possible_boredom` → practical examples, interesting applications, and active recall.
- `possible_distraction` → short lesson recap and retrieval of the main idea.
- `possible_confusion` → alternative explanations, simpler examples, and concept clarification.
- `possible_frustration` → smaller learning steps, encouraging explanations, and reduced complexity.

Prompts and UI labels use supportive, non-alarming wording and never label predictions as confirmed emotions or diagnoses.

---

## 3. Lesson-Content Grounding & Progress Scoping

`_extract_reached_lesson_context()` grounds Q1 strictly in what the student has actually reached:
1. Queries `VideoKnowledge` **strictly by `module_id`** (preventing cross-module leakage where a different module's `VideoKnowledge` was previously returned when a module lacked its own).
2. Filters `VideoKnowledge.timestamps` to `ts <= playback_position_seconds` (excluding future sections).
3. Truncates `module.transcript` to the reached portion using `[MM:SS]` timestamp markers or `playback_position_seconds / video_duration_seconds`.
4. Checks `_get_previous_checkin_questions()` to avoid repeating recent completed Q1 prompts.
5. Validates generated Q1 candidates via `_is_question_grounded()` (rejecting unreached-section references or hallucinated off-topic text) and falls back safely to `module.title` / `course.title` when transcript/knowledge is missing.

---

## 4. Structured Three-Question Check-In & Post-Response Adaptation

Every check-in contains exactly three distinct questions:
1. **Q1 (`understanding_check`, `is_graded=True`):** Verifiable comprehension question grounded in reached lesson content.
2. **Q2 (`difficulty_check`, `is_graded=False`):** Identifies which part needs clarification (core idea, walkthrough, practical example, or comfortable so far).
3. **Q3 (`preferred_support`, `is_graded=False`):** Captures preferred next support (`show_example`, `explain_differently` / `break_into_steps`, `summarize_section`, `practice_question` / `continue_lesson`).

Students can **skip any question** (`None`/`null` in `answers`, via **Skip Question** in `AdaptiveQuizModal.tsx`) or **dismiss** the check-in without academic penalty (`-1` and out-of-range integers continue to return HTTP `422`). `complete()` computes `recommended_next_action` and `next_action_details` (`explain_differently`, `show_example`, `summarize_section`, `break_into_steps`, `practice_question`, `continue_lesson`), surfaced in `AdaptiveQuizModal` with an optional **Open AI Tutor** shortcut and **Resume Video**.

---

## 5. Verification Summary

- **Backend Pytest (`test_adaptive_checkin_stage_a.py`, `test_adaptive_checkin_stage_b.py`, `test_adaptive_checkin_lesson_grounded.py`, `test_final_assessment_proctoring.py`):** `17/17` passed (`18.48s`).
- **Frontend Unit & Parity (`npm.cmd test`):** `56/56` `.test.mjs` + `8/8` `affectNetService.test.ts` passed.
- **Frontend Lint, Typecheck & Build:** `npm.cmd run lint` (`--max-warnings 0`), `npx.cmd tsc --noEmit`, `npm.cmd run build` (`14.22s`) all passed (exit code `0`).
- **Playwright E2E (`02-student-learning-and-adaptive.spec.ts`, `03-teacher-and-admin-workflows.spec.ts`, `10-dev-shadow-qa.spec.ts`):** `5/5` passed (`15.7s`).

---

## 6. Remaining Limitations & Recommended Improvements

- When a video transcript lacks `[MM:SS]` timestamp markers, progress scoping falls back to proportional sentence truncation (`playback_position_seconds / video_duration_seconds`), which is approximate if pacing varies.
- `possible_boredom` is primarily triggered when explicit `behaviour_estimate` or replay/disengagement patterns are present because server-persisted `LearningSignalEvent` currently logs replays, confusion feedback, and tutor questions rather than explicit boredom signals.
- Recommended next improvement: generate structured timestamped `VideoKnowledge` segments automatically during teacher course upload for modules that currently have empty transcripts.
