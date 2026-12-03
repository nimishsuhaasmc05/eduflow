"""Backend-authoritative Adaptive AI Check-In Service (Stages B1-B6).

Reuses AdaptiveDecisionEngine, ContentAgent, QuizAgent, LearningSignalEvent,
ComprehensionFeedback, and AdaptiveDecisionLog while keeping formal QuizAttempt,
LearnerProfile mastery, and Final Assessment completely isolated.
"""
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import re
import threading
from typing import Any, Dict, List, Optional
from uuid import uuid4

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.gemini_key_manager import GeminiKeyManager
from app.models.adaptive_checkin import AdaptiveCheckinSession, ACTIVE_CHECKIN_STATUSES
from app.models.course import Course, Enrollment, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.learning_signals import AdaptiveDecisionLog, ComprehensionFeedback, LearningSignalEvent
from app.services.activity_service import ActivityService
from app.services.adaptive_decision_engine import AdaptiveDecisionEngine
from app.services.agents.content_agent import ContentAgent
from app.services.agents.quiz_agent import QuizAgent

logger = logging.getLogger(__name__)

SUSTAINED_EVIDENCE_SECONDS = 30.0
PROVISIONAL_CONFIDENCE_THRESHOLD = 0.75
COOLDOWN_SECONDS = 300
OFFER_EXPIRY_SECONDS = 180
CHECKIN_QUESTION_COUNT = 3
MAX_STEP_SECONDS = 15.0  # Cap per-heartbeat accumulation to prevent forged jumps
MAX_EVIDENCE_GAP_SECONDS = 45.0  # Reset sustained accumulation if observation gap exceeds 45s
EVIDENCE_WINDOW_SECONDS = 300  # Active DB evidence expires after 5 minutes

VALID_SUPPORT_ACTIONS = {
    "show_example",
    "explain_differently",
    "break_into_steps",
    "summarize_section",
    "practice_question",
    "continue_lesson",
}
VALID_ACTION_OUTCOMES = {"completed", "dismissed"}


def _as_utc(dt: datetime) -> datetime:
    """Normalize a naive (SQLite) or aware datetime to UTC-aware."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class AdaptiveCheckinService:
    """Thread-safe backend-authoritative evidence accumulator and check-in lifecycle manager."""

    _lock = threading.Lock()
    # (student_id, course_id, module_id) -> {"sustained_seconds": float, "last_ts": datetime}
    _accumulators: Dict[tuple, Dict[str, Any]] = {}

    @classmethod
    def reset_accumulators(cls) -> None:
        with cls._lock:
            cls._accumulators.clear()

    @classmethod
    def _accumulate_active_seconds(
        cls,
        student_id: int,
        course_id: int,
        module_id: int,
        now: datetime,
        has_active_disengagement_signal: bool,
        is_inactive: bool,
        webcam_available: bool,
        elapsed_hint_seconds: Optional[float] = None,  # Explicitly ignored: server clock is sole authority
    ) -> float:
        """Accumulate sustained observable seconds strictly from server wall-clock timestamps."""
        _ = (webcam_available, elapsed_hint_seconds)
        now = _as_utc(now)
        key = (student_id, course_id, module_id)
        with cls._lock:
            state = cls._accumulators.get(key)
            if is_inactive or not has_active_disengagement_signal:
                if state is not None:
                    if now > _as_utc(state["last_ts"]):
                        state["last_ts"] = now
                    # Reset sustained accumulation when inactive or when qualifying signals disappear
                    state["sustained_seconds"] = 0.0
                return 0.0

            if state is None:
                cls._accumulators[key] = {"sustained_seconds": 0.0, "last_ts": now}
                return 0.0

            delta = (now - _as_utc(state["last_ts"])).total_seconds()
            # Reject out-of-order, duplicate, or implausibly rapid (< 1.0s) heartbeats
            if delta < 1.0:
                return state["sustained_seconds"]

            # Break in sustained observation (> MAX_EVIDENCE_GAP_SECONDS): reset accumulator
            if delta > MAX_EVIDENCE_GAP_SECONDS:
                state["sustained_seconds"] = 0.0
                state["last_ts"] = now
                return 0.0

            step = min(delta, MAX_STEP_SECONDS)
            state["sustained_seconds"] += step
            state["last_ts"] = now
            return state["sustained_seconds"]

    @classmethod
    def _reset_accumulator(cls, student_id: int, course_id: int, module_id: int) -> None:
        with cls._lock:
            cls._accumulators.pop((student_id, course_id, module_id), None)

    @staticmethod
    def _count_deduplicated_events(events: List[Any], min_gap_seconds: float = 2.0) -> int:
        """Count persisted DB events deduplicated by minimum time gap to resist rapid-fire spam."""
        timestamps = sorted(
            [_as_utc(e.created_at) for e in events if getattr(e, "created_at", None) is not None]
        )
        if not timestamps:
            return len(events)
        kept = [timestamps[0]]
        for ts in timestamps[1:]:
            if (ts - kept[-1]).total_seconds() >= min_gap_seconds:
                kept.append(ts)
        return len(kept)

    @staticmethod
    def _validate_attention(webcam_available: bool, raw_attention: Any) -> Optional[float]:
        """Accept client attention telemetry only when webcam is active and value is finite in [0.0, 1.0]."""
        if not webcam_available or raw_attention is None or isinstance(raw_attention, bool):
            return None
        try:
            val = float(raw_attention)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(val) or val < 0.0 or val > 1.0:
            return None
        return val

    @classmethod
    def _expire_stale_sessions(cls, db: Session, student_id: int, course_id: int, now: datetime) -> None:
        stale = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.course_id == course_id,
                AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
                AdaptiveCheckinSession.expires_at.isnot(None),
                AdaptiveCheckinSession.expires_at <= now,
            )
            .all()
        )
        for sess in stale:
            sess.status = "EXPIRED"
            sess.cooldown_until = now + timedelta(seconds=COOLDOWN_SECONDS)
        if stale:
            db.commit()

    @staticmethod
    def _derive_behaviour_estimate(
        replay_count: int,
        confused_count: int,
        questions_asked: int,
        attention: Optional[float],
        payload: Dict[str, Any],
    ) -> Dict[str, str]:
        """Derive a provisional, non-diagnostic behavioural estimate from qualifying signals."""
        hint = str(payload.get("behaviour_estimate") or "").strip().lower()
        if hint in ("possible_boredom", "possible_distraction", "possible_confusion", "possible_frustration"):
            category = hint
        elif questions_asked >= 3 and confused_count >= 2:
            category = "possible_frustration"
        elif confused_count >= 1 or questions_asked >= 2:
            category = "possible_confusion"
        elif replay_count >= 2 and attention is not None and attention < 0.45:
            category = "possible_distraction"
        elif replay_count >= 2:
            category = "possible_distraction"
        else:
            category = "possible_confusion"

        framing_map = {
            "possible_boredom": {
                "target_affect": "BOREDOM",
                "pedagogical_focus": "practical examples, interesting applications, and active recall",
                "prompt_title": "Quick applied check-in",
                "prompt_message": "Want to try a quick practical check-in on what you just covered?",
            },
            "possible_distraction": {
                "target_affect": "DISTRACTION",
                "pedagogical_focus": "a short lesson recap and retrieval of the main idea",
                "prompt_title": "Quick lesson recap check-in",
                "prompt_message": "Would you like a brief recap check-in on the main idea so far?",
            },
            "possible_confusion": {
                "target_affect": "CONFUSION",
                "pedagogical_focus": "alternative explanations, simpler examples, and concept clarification",
                "prompt_title": "Quick learning check-in",
                "prompt_message": "Would you like three short questions to clarify what you just covered?",
            },
            "possible_frustration": {
                "target_affect": "FRUSTRATION",
                "pedagogical_focus": "smaller learning steps, encouraging explanations, and reduced complexity",
                "prompt_title": "Step-by-step check-in",
                "prompt_message": "Would you like a gentle, step-by-step check-in at your own pace?",
            },
        }
        return {"category": category, **framing_map[category]}

    @staticmethod
    def _collect_segment_fields(segments: List[LessonKnowledgeSegment]) -> Dict[str, Any]:
        """Aggregate concepts, important points, terminology, definitions, and source evidence from segments."""
        concepts: List[str] = []
        important_points: List[str] = []
        definitions: Dict[str, str] = {}
        terminology: List[str] = []
        source_evidence_list: List[str] = []
        section_titles: List[str] = []

        for seg in segments:
            if getattr(seg, "title", None):
                section_titles.append(str(seg.title))
            for c in (getattr(seg, "concepts", None) or []):
                c_s = str(c).strip()
                if c_s and c_s not in concepts:
                    concepts.append(c_s)
            for p in (getattr(seg, "important_points", None) or []):
                p_s = str(p).strip()
                if p_s and p_s not in important_points:
                    important_points.append(p_s)

            seg_terms = getattr(seg, "terminology", None)
            if isinstance(seg_terms, dict):
                for k, v in seg_terms.items():
                    k_s = str(k).strip()
                    v_s = str(v).strip()
                    if k_s:
                        if v_s:
                            definitions[k_s] = v_s
                        if k_s not in terminology:
                            terminology.append(k_s)
            elif isinstance(seg_terms, list):
                for item in seg_terms:
                    if isinstance(item, dict):
                        term = str(item.get("term") or item.get("name") or "").strip()
                        defn = str(item.get("definition") or item.get("meaning") or "").strip()
                        if term:
                            if defn:
                                definitions[term] = defn
                            if term not in terminology:
                                terminology.append(term)
                    else:
                        t_s = str(item).strip()
                        if t_s and t_s not in terminology:
                            terminology.append(t_s)

            ev = str(getattr(seg, "source_evidence", None) or "").strip()
            if ev:
                source_evidence_list.append(ev)

        return {
            "concepts": concepts,
            "important_points": important_points,
            "definitions": definitions,
            "terminology": terminology,
            "source_evidence_list": source_evidence_list,
            "section_titles": section_titles,
        }

    @staticmethod
    def _extract_reached_transcript(
        raw_transcript: str,
        playback_position_seconds: Optional[float],
        video_duration_seconds: Optional[float],
    ) -> tuple[str, List[str]]:
        """Slice transcript to the reached portion and detect any unreached [MM:SS] marker labels."""
        reached_transcript = raw_transcript
        unreached_markers: List[str] = []
        if raw_transcript and playback_position_seconds is not None and playback_position_seconds > 0:
            ts_matches = list(re.finditer(r"\[?(\d{1,2}):(\d{2})\]?", raw_transcript))
            if ts_matches:
                cut_idx = len(raw_transcript)
                for m in ts_matches:
                    sec = int(m.group(1)) * 60 + int(m.group(2))
                    if sec > playback_position_seconds:
                        if cut_idx == len(raw_transcript):
                            cut_idx = m.start()
                        snippet = raw_transcript[m.end():m.end() + 80].strip().splitlines()[0] if raw_transcript[m.end():].strip() else ""
                        if snippet:
                            unreached_markers.append(snippet[:40])
                reached_transcript = raw_transcript[:cut_idx].strip()
            elif video_duration_seconds and video_duration_seconds > 0 and playback_position_seconds < video_duration_seconds:
                ratio = max(0.15, min(1.0, float(playback_position_seconds) / float(video_duration_seconds)))
                sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", raw_transcript) if s.strip()]
                if len(sentences) > 1:
                    keep = max(1, int(round(len(sentences) * ratio)))
                    reached_transcript = " ".join(sentences[:keep]).strip()
        return reached_transcript, unreached_markers

    @classmethod
    def _extract_reached_lesson_context(
        cls,
        db: Session,
        course: Course,
        module: Module,
        playback_position_seconds: Optional[float] = None,
        video_duration_seconds: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Extract verified lesson content strictly scoped to what the student has reached."""
        segments = (
            db.query(LessonKnowledgeSegment)
            .filter(LessonKnowledgeSegment.module_id == module.id)
            .order_by(LessonKnowledgeSegment.segment_index.asc())
            .all()
        )
        raw_transcript = (module.transcript or "").strip()
        reached_transcript, transcript_unreached = cls._extract_reached_transcript(
            raw_transcript, playback_position_seconds, video_duration_seconds
        )

        timestamped_segments = [
            s for s in segments
            if bool(getattr(s, "is_timestamped", False)) and s.start_seconds is not None
        ]

        if timestamped_segments:
            if playback_position_seconds is not None and playback_position_seconds > 0:
                reached_segments = [
                    s for s in timestamped_segments if float(s.start_seconds) <= playback_position_seconds
                ]
                unreached_segments = [
                    s for s in timestamped_segments if float(s.start_seconds) > playback_position_seconds
                ]
                if not reached_segments:
                    if float(timestamped_segments[0].start_seconds) <= playback_position_seconds + 5:
                        reached_segments = [timestamped_segments[0]]
                        unreached_segments = timestamped_segments[1:]
                    else:
                        unreached_segments = list(timestamped_segments)
            elif playback_position_seconds is not None and playback_position_seconds <= 0:
                reached_segments = [s for s in timestamped_segments if float(s.start_seconds) <= 0]
                unreached_segments = [s for s in timestamped_segments if float(s.start_seconds) > 0]
                if not reached_segments and float(timestamped_segments[0].start_seconds) <= 5:
                    reached_segments = [timestamped_segments[0]]
                    unreached_segments = timestamped_segments[1:]
            else:
                reached_segments = list(timestamped_segments)
                unreached_segments = []

            collected = cls._collect_segment_fields(reached_segments)
            reached_sections = collected["section_titles"]
            unreached_sections = [str(s.title) for s in unreached_segments if getattr(s, "title", None)]
            source_evidence_joined = " ".join(collected["source_evidence_list"]).strip()
            filtered_timestamps = {
                str(s.title): float(s.start_seconds)
                for s in reached_segments
                if getattr(s, "title", None) and s.start_seconds is not None
            }
            has_rich_transcript = len(reached_transcript) >= 30 and bool(reached_segments or playback_position_seconds is None)
            has_segment_knowledge = bool(
                reached_segments
                and (
                    source_evidence_joined
                    or collected["concepts"]
                    or collected["important_points"]
                    or collected["definitions"]
                )
            )
            context_text = (
                source_evidence_joined
                or (reached_transcript if reached_segments else "")
                or (module.description or "").strip()
                or (course.description or "").strip()
            )
            filtered_knowledge = {
                "topic": module.title or course.title,
                "concepts": collected["concepts"],
                "important_points": collected["important_points"],
                "definitions": collected["definitions"],
                "terminology": collected["terminology"],
                "timestamps": filtered_timestamps,
                "reached_sections": reached_sections,
                "unreached_sections": unreached_sections,
                "source_evidence": source_evidence_joined,
                "active_timestamp_transcript": source_evidence_joined or (reached_transcript if has_rich_transcript else None),
            }
            return {
                "grounding_mode": "timestamped_segments",
                "knowledge": filtered_knowledge,
                "reached_segments": reached_segments,
                "unreached_segments": unreached_segments,
                "concepts": collected["concepts"],
                "important_points": collected["important_points"],
                "terminology": collected["terminology"],
                "source_evidence": source_evidence_joined,
                "source_evidence_list": collected["source_evidence_list"],
                "reached_transcript": reached_transcript,
                "context_text": context_text,
                "has_sufficient_context": has_segment_knowledge or has_rich_transcript,
                "reached_sections": reached_sections,
                "unreached_sections": unreached_sections,
            }

        if segments:
            collected = cls._collect_segment_fields(segments)
            source_evidence_joined = " ".join(collected["source_evidence_list"]).strip()
            has_rich_transcript = len(reached_transcript) >= 30
            has_segment_knowledge = bool(
                source_evidence_joined
                or collected["concepts"]
                or collected["important_points"]
                or collected["definitions"]
            )
            context_text = (
                reached_transcript
                or source_evidence_joined
                or (module.description or "").strip()
                or (course.description or "").strip()
            )
            filtered_knowledge = {
                "topic": module.title or course.title,
                "concepts": collected["concepts"],
                "important_points": collected["important_points"],
                "definitions": collected["definitions"],
                "terminology": collected["terminology"],
                "timestamps": {},
                "reached_sections": collected["section_titles"],
                "unreached_sections": transcript_unreached,
                "source_evidence": source_evidence_joined,
                "active_timestamp_transcript": reached_transcript if has_rich_transcript else source_evidence_joined,
            }
            return {
                "grounding_mode": "untimestamped_approximate",
                "knowledge": filtered_knowledge,
                "reached_segments": segments,
                "unreached_segments": [],
                "concepts": collected["concepts"],
                "important_points": collected["important_points"],
                "terminology": collected["terminology"],
                "source_evidence": source_evidence_joined,
                "source_evidence_list": collected["source_evidence_list"],
                "reached_transcript": reached_transcript,
                "context_text": context_text,
                "has_sufficient_context": has_segment_knowledge or has_rich_transcript,
                "reached_sections": collected["section_titles"],
                "unreached_sections": transcript_unreached,
            }

        # Fallback: no LessonKnowledgeSegment rows for this module; scope VideoKnowledge strictly to module.id
        module_vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module.id).first()
        knowledge = (
            ContentAgent.get_grounded_content(
                db=db,
                course_id=course.id,
                module_id=module.id,
                video_url=module.video_url,
                title=module.title,
                description=module.description,
                query_text=module.title,
                current_timestamp=playback_position_seconds,
            )
            if module_vk is not None
            else {}
        ) or {}

        raw_timestamps = knowledge.get("timestamps") or {}
        reached_sections: List[str] = []
        unreached_sections: List[str] = []
        if isinstance(raw_timestamps, dict):
            for label, ts in raw_timestamps.items():
                try:
                    ts_val = float(ts)
                except (TypeError, ValueError):
                    continue
                if playback_position_seconds is not None and playback_position_seconds > 0 and ts_val > playback_position_seconds:
                    unreached_sections.append(str(label))
                else:
                    reached_sections.append(str(label))

        has_rich_transcript = len(reached_transcript) >= 30
        has_knowledge = bool(knowledge.get("definitions")) or bool(knowledge.get("important_points"))
        context_text = reached_transcript or (module.description or "").strip() or (course.description or "").strip()

        filtered_timestamps = {
            k: v for k, v in (raw_timestamps.items() if isinstance(raw_timestamps, dict) else [])
            if k not in unreached_sections
        }
        filtered_knowledge = {
            **knowledge,
            "topic": knowledge.get("topic") or module.title or course.title,
            "timestamps": filtered_timestamps,
            "reached_sections": reached_sections,
            "unreached_sections": unreached_sections,
            "active_timestamp_transcript": reached_transcript if has_rich_transcript else knowledge.get("active_timestamp_transcript"),
        }
        return {
            "grounding_mode": "untimestamped_approximate",
            "knowledge": filtered_knowledge,
            "reached_segments": [],
            "unreached_segments": [],
            "concepts": list(knowledge.get("concepts") or []),
            "important_points": list(knowledge.get("important_points") or []),
            "terminology": [],
            "source_evidence": "",
            "source_evidence_list": [],
            "reached_transcript": reached_transcript,
            "context_text": context_text,
            "has_sufficient_context": has_rich_transcript or has_knowledge,
            "reached_sections": reached_sections,
            "unreached_sections": unreached_sections,
        }

    @staticmethod
    def _is_question_grounded(
        q_text: str,
        explanation: str,
        topic: str,
        course_title: str,
        context_text: str,
        unreached_sections: List[str],
    ) -> bool:
        """Reject questions that reference unreached sections or appear ungrounded."""
        combined = f"{q_text} {explanation}".lower()
        for unreached in unreached_sections:
            u_clean = (unreached or "").strip().lower()
            if len(u_clean) >= 4 and u_clean in combined:
                return False
        tokens = {
            w for w in re.findall(r"[a-z0-9]{4,}", f"{topic} {course_title} {context_text}".lower())
        }
        if not tokens:
            return True
        q_tokens = set(re.findall(r"[a-z0-9]{4,}", combined))
        return len(tokens.intersection(q_tokens)) >= 1

    @staticmethod
    def _get_previous_checkin_questions(
        db: Session, student_id: int, course_id: int, module_id: int
    ) -> List[str]:
        """Collect previously asked understanding questions for this student/module to avoid repetition."""
        prev_sessions = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.course_id == course_id,
                AdaptiveCheckinSession.module_id == module_id,
                AdaptiveCheckinSession.status == "COMPLETED",
            )
            .order_by(AdaptiveCheckinSession.completed_at.desc())
            .limit(5)
            .all()
        )
        seen: List[str] = []
        for s in prev_sessions:
            for q in (s.questions_json or []):
                txt = str(q.get("question") or "").strip()
                if txt:
                    seen.append(txt.lower())
        return seen

    @staticmethod
    def _select_source_evidence(q_text: str, lesson_ctx: Dict[str, Any]) -> Optional[str]:
        """Select the most relevant reached segment source_evidence for traceability on Q1."""
        reached_segments = lesson_ctx.get("reached_segments") or []
        q_tokens = set(re.findall(r"[a-z0-9]{4,}", (q_text or "").lower()))
        best_ev: Optional[str] = None
        best_score = -1
        for seg in reached_segments:
            ev = str(getattr(seg, "source_evidence", None) or "").strip()
            if not ev:
                continue
            seg_text = " ".join(
                [
                    str(getattr(seg, "title", "") or ""),
                    ev,
                    " ".join(str(c) for c in (getattr(seg, "concepts", None) or [])),
                    " ".join(str(p) for p in (getattr(seg, "important_points", None) or [])),
                ]
            ).lower()
            overlap = len(q_tokens.intersection(set(re.findall(r"[a-z0-9]{4,}", seg_text))))
            if overlap > best_score:
                best_score = overlap
                best_ev = ev
        if best_ev:
            return best_ev
        ev_list = lesson_ctx.get("source_evidence_list") or []
        if ev_list:
            return str(ev_list[-1])
        fallback_ev = str(lesson_ctx.get("source_evidence") or "").strip()
        return fallback_ev or None

    @classmethod
    def _build_grounded_questions(
        cls,
        db: Session,
        course: Course,
        module: Module,
        student_id: Optional[int] = None,
        behaviour: Optional[Dict[str, str]] = None,
        playback_position_seconds: Optional[float] = None,
        video_duration_seconds: Optional[float] = None,
    ) -> List[Dict[str, Any]]:
        behaviour = behaviour or cls._derive_behaviour_estimate(2, 1, 0, None, {})
        lesson_ctx = cls._extract_reached_lesson_context(
            db=db,
            course=course,
            module=module,
            playback_position_seconds=playback_position_seconds,
            video_duration_seconds=video_duration_seconds,
        )
        knowledge = lesson_ctx["knowledge"]
        topic = str(knowledge.get("topic") or module.title or course.title)
        reached_sections = lesson_ctx["reached_sections"]
        unreached_sections = lesson_ctx["unreached_sections"]
        context_text = lesson_ctx["context_text"]
        prior_questions = (
            cls._get_previous_checkin_questions(db, student_id, course.id, module.id)
            if student_id is not None
            else []
        )

        # Build candidate Q1 (verifiable understanding check grounded strictly in reached content)
        q1_item: Optional[Dict[str, Any]] = None
        if lesson_ctx["has_sufficient_context"]:
            if not knowledge.get("definitions") and not knowledge.get("important_points") and lesson_ctx["reached_transcript"]:
                knowledge = {
                    **knowledge,
                    "important_points": [lesson_ctx["reached_transcript"][:220]],
                }
            quiz_data = QuizAgent.generate_adaptive_quiz(
                topic=topic,
                target_affect=behaviour.get("target_affect", "CONFUSION"),
                num_questions=CHECKIN_QUESTION_COUNT,
                course_id=course.id,
                module_id=module.id,
                context=context_text,
                video_knowledge=knowledge,
                exclude_question_ids=prior_questions,
            )
            for cand in quiz_data.get("questions", []):
                q_text = str(cand.get("question") or cand.get("text") or "").strip()
                expl = str(cand.get("explanation") or f"Grounded in {topic}.").strip()
                opts = [str(o) for o in (cand.get("options") or [])]
                if (
                    q_text
                    and len(opts) >= 2
                    and q_text.lower() not in prior_questions
                    and cls._is_question_grounded(q_text, expl, topic, course.title, context_text, unreached_sections)
                ):
                    c_idx = int(cand.get("correct_index", cand.get("correct_answer", cand.get("correct", 0))))
                    if c_idx < 0 or c_idx >= len(opts):
                        c_idx = 0
                    q1_item = {
                        "index": 0,
                        "question_type": "understanding_check",
                        "is_graded": True,
                        "question": q_text,
                        "options": opts,
                        "correct_option_index": c_idx,
                        "explanation": expl,
                        "source_evidence": cls._select_source_evidence(q_text, lesson_ctx),
                        "grounding_mode": lesson_ctx.get("grounding_mode", "untimestamped_approximate"),
                    }
                    break

        if q1_item is None:
            # Safe, verified fallback strictly anchored to module.title & reached section (no invented facts)
            section_note = f" (section: {reached_sections[-1]})" if reached_sections else ""
            prompt_by_behaviour = {
                "possible_boredom": f"In {topic}{section_note}, which approach best applies the lesson idea to a real task?",
                "possible_distraction": f"Quick recap of {topic}{section_note}: what is the main goal of this part of {course.title}?",
                "possible_frustration": f"Step-by-step check on {topic}{section_note}: what is the safest first step to focus on?",
                "possible_confusion": f"Concept check for {topic}{section_note}: which statement accurately describes this lesson's focus?",
            }
            fallback_q = prompt_by_behaviour.get(behaviour["category"], prompt_by_behaviour["possible_confusion"])
            q1_item = {
                "index": 0,
                "question_type": "understanding_check",
                "is_graded": True,
                "question": fallback_q,
                "options": [
                    f"Understanding how {topic} works step by step in {course.title}",
                    f"Memorizing unrelated trivia outside {course.title}",
                    f"Skipping {topic} without checking the core idea",
                    "Ignoring how inputs and outputs relate in this lesson",
                ],
                "correct_option_index": 0,
                "explanation": f"This check-in focuses on understanding the core principles covered so far in {topic}.",
                "source_evidence": cls._select_source_evidence(fallback_q, lesson_ctx),
                "grounding_mode": lesson_ctx.get("grounding_mode", "untimestamped_approximate"),
            }

        # Q2: Learning difficulty check (non-graded diagnostic)
        q2_item = {
            "index": 1,
            "question_type": "difficulty_check",
            "is_graded": False,
            "question": f"Which part of {topic} would you like to clarify right now?",
            "options": [
                "The core definition or main idea",
                "The step-by-step walkthrough or logic",
                "How to apply it to a practical example",
                "Nothing right now — I feel comfortable so far",
            ],
            "correct_option_index": 3,
            "explanation": "Thank you — your response helps tailor the next learning step with no grade impact.",
        }

        # Q3: Preferred support (non-graded preference mapped directly to next learning action)
        q3_item = {
            "index": 2,
            "question_type": "preferred_support",
            "is_graded": False,
            "question": "What kind of support would help you most next?",
            "options": [
                "Show a practical example",
                "Explain in simpler steps or a different way",
                "Summarize the previous section",
                "Try a short practice question or continue the lesson",
            ],
            "correct_option_index": 3,
            "explanation": "We will use your preference to suggest the most helpful next step.",
        }

        return [q1_item, q2_item, q3_item]

    @staticmethod
    def _sanitize_questions_for_student(questions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        return [
            {
                "index": q["index"],
                "question_type": q.get("question_type", "understanding_check"),
                "allow_skip": True,
                "question": q["question"],
                "options": q["options"],
            }
            for q in questions
        ]

    @classmethod
    def evaluate(
        cls,
        db: Session,
        student_id: int,
        payload: Dict[str, Any],
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = _as_utc(now) if now is not None else datetime.now(timezone.utc)
        course_id = payload.get("course_id")
        module_id = payload.get("module_id")
        if not course_id or not module_id:
            return {"eligible": False, "reason": "invalid_context", "message": "course_id and module_id are required."}

        course = db.query(Course).filter(Course.id == course_id).first()
        module = db.query(Module).filter(Module.id == module_id, Module.course_id == course_id).first()
        if not course or not module:
            return {"eligible": False, "reason": "invalid_context", "message": "Course or module not found."}

        enrollment = (
            db.query(Enrollment)
            .filter(Enrollment.student_id == student_id, Enrollment.course_id == course_id)
            .first()
        )
        if not enrollment:
            return {"eligible": False, "reason": "invalid_context", "message": "Student is not enrolled in course."}

        cls._expire_stale_sessions(db, student_id, course_id, now)

        # 1. Prevent duplicate/concurrent active offer for (student_id, course_id)
        active = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.course_id == course_id,
                AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
            )
            .first()
        )
        if active:
            return {
                "eligible": False,
                "reason": "active_offer_exists",
                "session_id": active.session_uuid,
                "status": active.status,
                "message": "An active check-in offer or session already exists for this course.",
            }

        # 2. Enforce 300s per-(student, course, module) cooldown
        recent_cd = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.course_id == course_id,
                AdaptiveCheckinSession.module_id == module_id,
                AdaptiveCheckinSession.cooldown_until.isnot(None),
                AdaptiveCheckinSession.cooldown_until > now,
            )
            .order_by(AdaptiveCheckinSession.cooldown_until.desc())
            .first()
        )
        if recent_cd:
            remaining = int(max(1, (_as_utc(recent_cd.cooldown_until) - now).total_seconds()))
            return {
                "eligible": False,
                "reason": "cooldown_active",
                "cooldown_remaining_seconds": remaining,
                "message": f"Module check-in cooldown active ({remaining}s remaining).",
            }

        # 3. Inspect multimodal signals (missing webcam != low attention!)
        # Security Boundary: Client-supplied attention value and webcam_available flag are UNTRUSTED.
        # Without a cryptographic hardware attestation or verified server-side feature extraction
        # pipeline, raw client attention values cannot serve as an independent qualifying evidence signal.
        # We validate the telemetry for schema sanity and record it for observational telemetry/logs,
        # but FAIL CLOSED: client attention does NOT count toward the required independent qualifying signals.
        webcam_available = bool(payload.get("webcam_available", False))
        attention = cls._validate_attention(webcam_available, payload.get("attention"))
        is_inactive = bool(payload.get("is_inactive", False))

        # Query trusted server-side DB signals in active window (300s) for this student/course/module.
        # Client-supplied counts (video_replay_count, comprehension_confused_count,
        # incorrect_answer_count, questions_asked_count) are NOT trusted as verified evidence.
        cutoff = now - timedelta(seconds=EVIDENCE_WINDOW_SECONDS)
        replay_events = (
            db.query(LearningSignalEvent)
            .filter(
                LearningSignalEvent.student_id == student_id,
                LearningSignalEvent.course_id == course_id,
                LearningSignalEvent.module_id == module_id,
                LearningSignalEvent.signal_type == "video_replay",
                LearningSignalEvent.created_at >= cutoff,
            )
            .all()
        )
        confused_events = (
            db.query(ComprehensionFeedback)
            .filter(
                ComprehensionFeedback.student_id == student_id,
                ComprehensionFeedback.course_id == course_id,
                ComprehensionFeedback.module_id == module_id,
                ComprehensionFeedback.feedback_type.in_(["confused", "need_example", "need_simpler"]),
                ComprehensionFeedback.created_at >= cutoff,
            )
            .all()
        )
        question_events = (
            db.query(LearningSignalEvent)
            .filter(
                LearningSignalEvent.student_id == student_id,
                LearningSignalEvent.course_id == course_id,
                LearningSignalEvent.module_id == module_id,
                LearningSignalEvent.signal_type == "question_asked",
                LearningSignalEvent.created_at >= cutoff,
            )
            .all()
        )

        replay_count = cls._count_deduplicated_events(replay_events)
        confused_count = cls._count_deduplicated_events(confused_events)
        # Fail closed for signals lacking a trusted server-side pre-check-in source
        incorrect_count = 0
        questions_asked = cls._count_deduplicated_events(question_events)

        supporting_signals: List[str] = []
        confidence_score = 0.0

        # Note: Unverified client-supplied attention does NOT generate an independent qualifying signal.
        # An intervention requires two genuinely independent, verified server-persisted learning events.
        # Observational logging retains attention telemetry if present.
        if webcam_available and attention is not None and float(attention) < 0.45:
            # Retained strictly as untrusted client context, NOT as an independent qualification signal
            pass

        # Single replay must NOT count as strong evidence; >= 2 replays required
        if replay_count >= 2:
            supporting_signals.append("repeated_video_replay")
            confidence_score += 0.35

        if confused_count >= 1:
            supporting_signals.append("comprehension_confused_feedback")
            confidence_score += 0.35

        # Single wrong answer must NOT independently trigger; >= 2 wrong answers required
        if incorrect_count >= 2:
            supporting_signals.append("multiple_incorrect_checks")
            confidence_score += 0.35

        if questions_asked >= 2:
            supporting_signals.append("repeated_tutor_questions")
            confidence_score += 0.35

        # Reuse existing AdaptiveDecisionEngine for rationale & alignment
        adaptive_eval = AdaptiveDecisionEngine.evaluate(
            db=db,
            student_id=student_id,
            context={
                "course_id": course_id,
                "module_id": module_id,
                "video_replay_count": replay_count,
                "video_section_concept": module.title,
                "comprehension_confused_count": confused_count,
                "comprehension_concept": module.title,
                "questions_asked_count": questions_asked,
                "question_concept": module.title,
                "attention_score": float(attention) if attention is not None else 1.0,
            },
        )

        has_signal = len(supporting_signals) > 0
        sustained_seconds = cls._accumulate_active_seconds(
            student_id=student_id,
            course_id=course_id,
            module_id=module_id,
            now=now,
            has_active_disengagement_signal=has_signal,
            is_inactive=is_inactive,
            webcam_available=webcam_available,
            elapsed_hint_seconds=payload.get("elapsed_seconds"),
        )

        # Safeguard 1: False-positive protection (require >= 2 independent signals)
        if len(supporting_signals) < 2:
            return {
                "eligible": False,
                "reason": "insufficient_evidence",
                "sustained_seconds": round(sustained_seconds, 1),
                "confidence": round(min(confidence_score, 0.95), 3),
                "confidence_is_provisional": True,
                "webcam_available": webcam_available,
                "message": "Requires at least two independent supporting learning signals.",
            }

        # Safeguard 2: Sustained observable evidence >= 60 seconds
        if sustained_seconds < SUSTAINED_EVIDENCE_SECONDS:
            return {
                "eligible": False,
                "reason": "insufficient_sustained_duration",
                "sustained_seconds": round(sustained_seconds, 1),
                "required_seconds": SUSTAINED_EVIDENCE_SECONDS,
                "confidence": round(min(confidence_score, 0.95), 3),
                "confidence_is_provisional": True,
                "message": "Sustained evidence duration has not reached 30 seconds.",
            }

        # Safeguard 3: Conservative evidence-based confidence gate (>= 0.75 provisional)
        # Note: confidence_is_provisional=True indicates heuristic rule scoring, not calibrated ML probability.
        final_confidence = round(min(confidence_score + 0.05, 0.95), 3)
        if final_confidence < PROVISIONAL_CONFIDENCE_THRESHOLD:
            return {
                "eligible": False,
                "reason": "confidence_below_threshold",
                "confidence": final_confidence,
                "confidence_is_provisional": True,
                "confidence_basis": "conservative_multimodal_rule",
                "threshold": PROVISIONAL_CONFIDENCE_THRESHOLD,
                "message": "Provisional confidence below 0.75 threshold.",
            }

        behaviour = cls._derive_behaviour_estimate(
            replay_count=replay_count,
            confused_count=confused_count,
            questions_asked=questions_asked,
            attention=attention,
            payload=payload,
        )
        questions = cls._build_grounded_questions(
            db=db,
            course=course,
            module=module,
            student_id=student_id,
            behaviour=behaviour,
            playback_position_seconds=payload.get("playback_position_seconds"),
            video_duration_seconds=payload.get("video_duration_seconds"),
        )
        if len(questions) != CHECKIN_QUESTION_COUNT:
            return {
                "eligible": False,
                "reason": "question_generation_incomplete",
                "message": "Could not generate 3 grounded check-in questions.",
            }

        evidence_summary = {
            "supporting_signals": supporting_signals,
            "sustained_seconds": round(sustained_seconds, 1),
            "webcam_available": webcam_available,
            "attention_present": attention is not None,
            "confidence_is_provisional": True,
            "adaptive_decision_type": adaptive_eval.decision_type,
            "behaviour_estimate": behaviour["category"],
            "pedagogical_focus": behaviour["pedagogical_focus"],
            "playback_position_seconds": payload.get("playback_position_seconds"),
            "video_duration_seconds": payload.get("video_duration_seconds"),
        }

        session_uuid = f"CHK-{uuid4().hex[:12]}"
        new_session = AdaptiveCheckinSession(
            session_uuid=session_uuid,
            student_id=student_id,
            course_id=course_id,
            module_id=module_id,
            status="OFFERED",
            confidence=final_confidence,
            evidence_summary=evidence_summary,
            questions_json=questions,
            offered_at=now,
            expires_at=now + timedelta(seconds=OFFER_EXPIRY_SECONDS),
        )
        try:
            db.add(new_session)
            db.add(
                AdaptiveDecisionLog(
                    student_id=student_id,
                    course_id=course_id,
                    module_id=module_id,
                    decision_type="adaptive_checkin_offer",
                    concept=module.title,
                    rationale=adaptive_eval.rationale,
                    signals_used=supporting_signals,
                    confidence=final_confidence,
                    recommended_action="Offer optional 3-question non-blocking check-in.",
                )
            )
            db.commit()
            db.refresh(new_session)
        except IntegrityError:
            db.rollback()
            existing = (
                db.query(AdaptiveCheckinSession)
                .filter(
                    AdaptiveCheckinSession.student_id == student_id,
                    AdaptiveCheckinSession.course_id == course_id,
                    AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
                )
                .first()
            )
            return {
                "eligible": False,
                "reason": "active_offer_exists",
                "session_id": existing.session_uuid if existing else None,
                "message": "Concurrent offer prevented.",
            }

        cls._reset_accumulator(student_id, course_id, module_id)
        return {
            "eligible": True,
            "reason": "eligible",
            "session_id": new_session.session_uuid,
            "status": new_session.status,
            "confidence": new_session.confidence,
            "confidence_is_provisional": True,
            "behaviour_estimate": behaviour["category"],
            "expires_at": new_session.expires_at.isoformat(),
            "prompt_title": behaviour["prompt_title"],
            "prompt_message": behaviour["prompt_message"],
            "question_count": CHECKIN_QUESTION_COUNT,
        }

    @classmethod
    def respond(
        cls,
        db: Session,
        student_id: int,
        session_uuid: str,
        action: str,
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = _as_utc(now) if now is not None else datetime.now(timezone.utc)
        sess = (
            db.query(AdaptiveCheckinSession)
            .filter(AdaptiveCheckinSession.session_uuid == session_uuid)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Check-in session not found.")
        if sess.student_id != student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this check-in.")

        if sess.expires_at and now > _as_utc(sess.expires_at) and sess.status in ACTIVE_CHECKIN_STATUSES:
            db.query(AdaptiveCheckinSession).filter(
                AdaptiveCheckinSession.session_uuid == session_uuid,
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
            ).update(
                {"status": "EXPIRED", "cooldown_until": now + timedelta(seconds=COOLDOWN_SECONDS)},
                synchronize_session=False,
            )
            db.commit()
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Check-in offer has expired.")

        act = (action or "").strip().lower()
        if act not in ("accept", "dismiss"):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="action must be 'accept' or 'dismiss'.")

        target_status = "ACCEPTED" if act == "accept" else "DISMISSED"
        if not sess.can_transition_to(target_status):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid lifecycle transition from {sess.status} to {target_status}.",
            )

        if target_status == "DISMISSED":
            cooldown_until = now + timedelta(seconds=COOLDOWN_SECONDS)
            updated = (
                db.query(AdaptiveCheckinSession)
                .filter(
                    AdaptiveCheckinSession.session_uuid == session_uuid,
                    AdaptiveCheckinSession.student_id == student_id,
                    AdaptiveCheckinSession.status == "OFFERED",
                )
                .update(
                    {
                        "status": "DISMISSED",
                        "responded_at": now,
                        "cooldown_until": cooldown_until,
                    },
                    synchronize_session=False,
                )
            )
            db.commit()
            if updated != 1:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Check-in offer was already responded to or expired.",
                )
            return {
                "session_id": sess.session_uuid,
                "status": "DISMISSED",
                "cooldown_seconds": COOLDOWN_SECONDS,
                "cooldown_until": cooldown_until.isoformat(),
            }

        # Extend expiry while student completes the 3 questions
        updated = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.session_uuid == session_uuid,
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.status == "OFFERED",
            )
            .update(
                {
                    "status": "ACCEPTED",
                    "responded_at": now,
                    "expires_at": now + timedelta(seconds=600),
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if updated != 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Check-in offer was already responded to or expired.",
            )
        return {
            "session_id": sess.session_uuid,
            "status": "ACCEPTED",
            "questions": cls._sanitize_questions_for_student(sess.questions_json or []),
        }

    @staticmethod
    def _select_next_learning_action(
        behaviour_category: str,
        understanding_correct: Optional[bool],
        difficulty_choice: Optional[int],
        support_choice: Optional[int],
    ) -> Dict[str, Any]:
        """Select a supportive, non-punitive next learning action from check-in responses."""
        # 1. Explicit student support preference (Q3) takes priority
        if support_choice == 0:
            return {
                "action_id": "show_example",
                "label": "Show a practical example",
                "guidance": "Review a concrete worked example of this concept before moving on.",
                "non_punitive": True,
            }
        if support_choice == 1:
            if behaviour_category == "possible_frustration" or difficulty_choice == 1:
                return {
                    "action_id": "break_into_steps",
                    "label": "Break the concept into smaller steps",
                    "guidance": "Walk through one small step at a time with AI Tutor or the lesson outline.",
                    "non_punitive": True,
                }
            return {
                "action_id": "explain_differently",
                "label": "Explain the concept differently",
                "guidance": "Try an alternative explanation or analogy in the AI Tutor sidebar.",
                "non_punitive": True,
            }
        if support_choice == 2:
            return {
                "action_id": "summarize_section",
                "label": "Summarize the previous section",
                "guidance": "Review a concise recap of the key idea covered so far.",
                "non_punitive": True,
            }
        if support_choice == 3:
            if understanding_correct is True and difficulty_choice == 3:
                return {
                    "action_id": "continue_lesson",
                    "label": "Continue the lesson",
                    "guidance": "You are ready to continue watching at your own pace.",
                    "non_punitive": True,
                }
            return {
                "action_id": "practice_question",
                "label": "Offer a short practice question",
                "guidance": "Try one quick practice question to reinforce what you just covered.",
                "non_punitive": True,
            }

        # 2. If Q3 was skipped, adapt gently without assuming skipped Q1 means poor understanding
        if understanding_correct is False:
            if behaviour_category == "possible_frustration":
                return {
                    "action_id": "break_into_steps",
                    "label": "Break the concept into smaller steps",
                    "guidance": "Let us take this one small step at a time.",
                    "non_punitive": True,
                }
            if behaviour_category == "possible_distraction":
                return {
                    "action_id": "summarize_section",
                    "label": "Summarize the previous section",
                    "guidance": "A quick recap of the main idea can help reconnect with the lesson.",
                    "non_punitive": True,
                }
            if behaviour_category == "possible_boredom":
                return {
                    "action_id": "show_example",
                    "label": "Show a practical example",
                    "guidance": "See how this concept applies in a real scenario.",
                    "non_punitive": True,
                }
            return {
                "action_id": "explain_differently",
                "label": "Explain the concept differently",
                "guidance": "Explore an alternative explanation before continuing.",
                "non_punitive": True,
            }

        return {
            "action_id": "continue_lesson",
            "label": "Continue the lesson",
            "guidance": "Continue the lesson whenever you feel ready.",
            "non_punitive": True,
        }

    @classmethod
    def complete(
        cls,
        db: Session,
        student_id: int,
        session_uuid: str,
        answers: List[Optional[int]],
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = _as_utc(now) if now is not None else datetime.now(timezone.utc)
        sess = (
            db.query(AdaptiveCheckinSession)
            .filter(AdaptiveCheckinSession.session_uuid == session_uuid)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Check-in session not found.")
        if sess.student_id != student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this check-in.")

        if sess.expires_at and now > _as_utc(sess.expires_at) and sess.status in ACTIVE_CHECKIN_STATUSES:
            db.query(AdaptiveCheckinSession).filter(
                AdaptiveCheckinSession.session_uuid == session_uuid,
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
            ).update(
                {"status": "EXPIRED", "cooldown_until": now + timedelta(seconds=COOLDOWN_SECONDS)},
                synchronize_session=False,
            )
            db.commit()
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Check-in session has expired.")

        if not sess.can_transition_to("COMPLETED"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Invalid lifecycle transition from {sess.status} to COMPLETED.",
            )

        questions = sess.questions_json or []
        if not isinstance(answers, list) or len(answers) != len(questions):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Expected {len(questions)} answers, got {len(answers) if isinstance(answers, list) else 'invalid'}.",
            )

        correct_count = 0
        graded_answered_count = 0
        skipped_count = 0
        feedback_items = []
        understanding_correct: Optional[bool] = None
        difficulty_choice: Optional[int] = None
        support_choice: Optional[int] = None

        for idx, q in enumerate(questions):
            chosen = answers[idx]
            opts = q.get("options") or []
            is_skipped = chosen is None
            if not is_skipped:
                if isinstance(chosen, bool) or not isinstance(chosen, int) or chosen < 0 or chosen >= len(opts):
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                        detail=f"Answer index at position {idx} is out of bounds for {len(opts)} options.",
                    )
            else:
                skipped_count += 1

            q_type = q.get("question_type") or ("understanding_check" if idx == 0 else "check")
            is_graded = bool(q.get("is_graded", idx == 0))
            correct_idx = int(q.get("correct_option_index", 0))

            if is_skipped:
                is_correct: Optional[bool] = None
            elif is_graded:
                graded_answered_count += 1
                is_correct = chosen == correct_idx
                if is_correct:
                    correct_count += 1
            else:
                is_correct = True  # Diagnostic/preference items are never graded wrong

            if q_type == "understanding_check" and not is_skipped:
                understanding_correct = bool(is_correct)
            elif q_type == "difficulty_check" and not is_skipped:
                difficulty_choice = chosen
            elif q_type == "preferred_support" and not is_skipped:
                support_choice = chosen

            feedback_items.append(
                {
                    "index": idx,
                    "question_type": q_type,
                    "is_graded": is_graded,
                    "skipped": is_skipped,
                    "question": q["question"],
                    "chosen_index": None if is_skipped else chosen,
                    "correct_option_index": correct_idx if is_graded else None,
                    "is_correct": is_correct,
                    "explanation": "Skipped without penalty." if is_skipped else q["explanation"],
                }
            )

        score_pct = (
            round((correct_count / graded_answered_count) * 100.0, 1)
            if graded_answered_count > 0
            else None
        )
        behaviour_category = str((sess.evidence_summary or {}).get("behaviour_estimate") or "possible_confusion")
        next_action_details = cls._select_next_learning_action(
            behaviour_category=behaviour_category,
            understanding_correct=understanding_correct,
            difficulty_choice=difficulty_choice,
            support_choice=support_choice,
        )
        playback_pos = (sess.evidence_summary or {}).get("playback_position_seconds")
        next_action_details["jump_back_timestamp_seconds"] = cls._resolve_jump_back_timestamp(
            db=db,
            module_id=sess.module_id,
            playback_position_seconds=playback_pos,
        )

        updated = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.session_uuid == session_uuid,
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.status == "ACCEPTED",
            )
            .update(
                {
                    "status": "COMPLETED",
                    "responses_json": {
                        "answers": answers,
                        "feedback": feedback_items,
                        "next_action": next_action_details,
                    },
                    "score_percentage": score_pct,
                    "completed_at": now,
                    "cooldown_until": now + timedelta(seconds=COOLDOWN_SECONDS),
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if updated != 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Check-in session was already completed or expired.",
            )

        return {
            "session_id": sess.session_uuid,
            "status": "COMPLETED",
            "correct_count": correct_count,
            "graded_count": graded_answered_count,
            "skipped_count": skipped_count,
            "total_questions": len(questions),
            "score_percentage": score_pct,
            "behaviour_estimate": behaviour_category,
            "recommended_next_action": next_action_details["action_id"],
            "next_action_details": next_action_details,
            "feedback": feedback_items,
            "cooldown_seconds": COOLDOWN_SECONDS,
            "formal_assessment_impact": False,
            "mastery_impact": False,
        }

    @classmethod
    def get_active_session(
        cls,
        db: Session,
        student_id: int,
        course_id: int,
        module_id: Optional[int] = None,
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Recover an active OFFERED or ACCEPTED check-in session after page refresh."""
        now = _as_utc(now) if now is not None else datetime.now(timezone.utc)
        enrollment = (
            db.query(Enrollment)
            .filter(Enrollment.student_id == student_id, Enrollment.course_id == course_id)
            .first()
        )
        if not enrollment:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not enrolled in this course.",
            )

        cls._expire_stale_sessions(db, student_id, course_id, now)
        sess = (
            db.query(AdaptiveCheckinSession)
            .filter(
                AdaptiveCheckinSession.student_id == student_id,
                AdaptiveCheckinSession.course_id == course_id,
                AdaptiveCheckinSession.status.in_(ACTIVE_CHECKIN_STATUSES),
            )
            .first()
        )
        if not sess:
            return {"active": False}
        if module_id is not None and sess.module_id != module_id:
            return {
                "active": False,
                "other_module_active": True,
                "active_module_id": sess.module_id,
                "status": sess.status,
            }
        out: Dict[str, Any] = {
            "active": True,
            "session_id": sess.session_uuid,
            "status": sess.status,
            "module_id": sess.module_id,
            "expires_at": sess.expires_at.isoformat() if sess.expires_at else None,
        }
        if sess.status == "OFFERED":
            out.update(
                {
                    "prompt_title": "Quick learning check-in",
                    "prompt_message": "Would you like to answer three short questions about what you just learned?",
                    "question_count": CHECKIN_QUESTION_COUNT,
                }
            )
        elif sess.status == "ACCEPTED":
            out["questions"] = cls._sanitize_questions_for_student(sess.questions_json or [])
        return out

    @staticmethod
    def _resolve_jump_back_timestamp(
        db: Session,
        module_id: Optional[int],
        playback_position_seconds: Optional[float],
    ) -> Optional[float]:
        """Return the most relevant reached LessonKnowledgeSegment start_seconds, or None."""
        if not module_id:
            return None
        segments = (
            db.query(LessonKnowledgeSegment)
            .filter(
                LessonKnowledgeSegment.module_id == module_id,
                LessonKnowledgeSegment.is_timestamped.is_(True),
                LessonKnowledgeSegment.start_seconds.isnot(None),
            )
            .order_by(LessonKnowledgeSegment.segment_index.asc())
            .all()
        )
        if not segments:
            return None
        if playback_position_seconds is not None and playback_position_seconds > 0:
            reached = [s for s in segments if float(s.start_seconds) <= float(playback_position_seconds)]
            if reached:
                return float(reached[-1].start_seconds)
            if float(segments[0].start_seconds) <= float(playback_position_seconds) + 5.0:
                return float(segments[0].start_seconds)
            return None
        return float(segments[0].start_seconds)

    @classmethod
    def _build_deterministic_support(
        cls,
        action_id: str,
        module: Module,
        course: Course,
        lesson_ctx: Dict[str, Any],
        prior_q_texts: List[str],
    ) -> Dict[str, Any]:
        """Build deterministic, strictly grounded support content for any of the 6 actions."""
        knowledge = lesson_ctx.get("knowledge") or {}
        topic = str(knowledge.get("topic") or module.title or course.title)
        concepts: List[str] = list(lesson_ctx.get("concepts") or [])
        points: List[str] = list(lesson_ctx.get("important_points") or [])
        definitions: Dict[str, str] = dict(knowledge.get("definitions") or {})
        ev_list: List[str] = list(lesson_ctx.get("source_evidence_list") or [])
        reached_segments = lesson_ctx.get("reached_segments") or []
        reached_sections: List[str] = list(lesson_ctx.get("reached_sections") or [])
        unreached_sections: List[str] = list(lesson_ctx.get("unreached_sections") or [])
        reached_transcript = str(lesson_ctx.get("reached_transcript") or "").strip()
        has_grounded = bool(
            lesson_ctx.get("has_sufficient_context") or reached_segments or reached_transcript
        )

        limitation_note: Optional[str] = None
        if not has_grounded:
            limitation_note = (
                f"No transcript or lesson segments are available yet for '{module.title}'. "
                "Guidance is limited to the module title and description."
            )

        primary_evidence = (
            ev_list[-1]
            if ev_list
            else (
                points[0]
                if points
                else (
                    reached_transcript[:240]
                    if reached_transcript
                    else (module.description or "").strip() or f"Core ideas of {topic}"
                )
            )
        )
        concept_label = ", ".join(concepts[:3]) if concepts else topic
        steps: List[str] = []
        practice_question: Optional[Dict[str, Any]] = None

        if action_id == "show_example":
            content = (
                f"Worked example for {topic} ({concept_label}):\n"
                f"Based on the lesson so far: \"{primary_evidence}\"\n"
                f"Walkthrough: Start by identifying {concepts[0] if concepts else topic}, "
                f"apply the rule described in this section, and verify the result against {primary_evidence[:120]}."
            )
        elif action_id == "explain_differently":
            if definitions:
                first_term, first_def = next(iter(definitions.items()))
                alt_core = f"{first_term} simply means {first_def}"
            elif points:
                alt_core = points[0]
            else:
                alt_core = primary_evidence
            content = (
                f"Another way to look at {topic}: {alt_core}\n"
                f"In plain terms, focus on how {concept_label} connects together before moving forward."
            )
        elif action_id == "break_into_steps":
            raw_items: List[str] = []
            for p in points[:3]:
                raw_items.append(p)
            if len(raw_items) < 3:
                for seg in reached_segments[:3]:
                    seg_title = str(getattr(seg, "title", "") or "").strip()
                    seg_ev = str(getattr(seg, "source_evidence", "") or "").strip()
                    if seg_title and seg_ev:
                        raw_items.append(f"{seg_title}: {seg_ev[:120]}")
            if len(raw_items) < 3:
                for c in concepts[:3]:
                    raw_items.append(f"Review the core idea behind {c}.")
            while len(raw_items) < 3:
                if len(raw_items) == 0:
                    raw_items.append(f"Identify the main goal of {topic}.")
                elif len(raw_items) == 1:
                    raw_items.append(f"Trace the key mechanism: {primary_evidence[:100]}")
                else:
                    raw_items.append(f"Check your understanding of {concept_label} before resuming.")
            steps = [f"{idx + 1}. {item}" for idx, item in enumerate(raw_items[:4])]
            content = f"Step-by-step breakdown for {topic}:\n" + "\n".join(steps)
        elif action_id == "summarize_section":
            sec_summary = ", ".join(reached_sections) if reached_sections else topic
            point_summary = " ".join(points[:2]) if points else primary_evidence
            content = (
                f"Recap of {sec_summary}:\n"
                f"Key concepts: {concept_label}.\n"
                f"Main takeaway: {point_summary}"
            )
        elif action_id == "practice_question":
            if has_grounded:
                quiz_data = QuizAgent.generate_adaptive_quiz(
                    topic=topic,
                    target_affect="CONFUSION",
                    num_questions=3,
                    course_id=course.id,
                    module_id=module.id,
                    context=lesson_ctx.get("context_text") or primary_evidence,
                    video_knowledge=knowledge,
                    exclude_question_ids=prior_q_texts,
                )
                for cand in quiz_data.get("questions", []):
                    q_text = str(cand.get("question") or cand.get("text") or "").strip()
                    expl = str(cand.get("explanation") or primary_evidence).strip()
                    opts = [str(o) for o in (cand.get("options") or [])]
                    if (
                        q_text
                        and len(opts) == 4
                        and q_text.lower() not in prior_q_texts
                        and cls._is_question_grounded(
                            q_text, expl, topic, course.title, lesson_ctx.get("context_text", ""), unreached_sections
                        )
                    ):
                        c_idx = int(cand.get("correct_index", cand.get("correct_answer", cand.get("correct", 0))))
                        if c_idx < 0 or c_idx >= 4:
                            c_idx = 0
                        practice_question = {
                            "question": q_text,
                            "options": opts,
                            "correct_index": c_idx,
                            "explanation": expl,
                        }
                        break

            if practice_question is None:
                focus_concept = concepts[0] if concepts else topic
                q_candidate = f"Practice check on {topic}: which statement best reflects '{focus_concept}' from this lesson?"
                if q_candidate.lower() in prior_q_texts:
                    q_candidate = f"Follow-up practice on {topic}: based on what you covered so far, what is accurate about {focus_concept}?"
                correct_opt = (points[0] if points else primary_evidence)[:160]
                practice_question = {
                    "question": q_candidate,
                    "options": [
                        correct_opt,
                        f"It is unrelated to {topic} and requires skipping {course.title}.",
                        f"It only applies when ignoring {focus_concept} completely.",
                        "None of the concepts in this lesson segment connect to each other.",
                    ],
                    "correct_index": 0,
                    "explanation": f"Grounded in the reached lesson content: {primary_evidence[:180]}",
                }
            content = f"Here is a quick, ungraded practice question on {topic}:"
        else:  # continue_lesson
            sec_note = f" ({reached_sections[-1]})" if reached_sections else ""
            content = (
                f"You are ready to continue {topic}{sec_note}. "
                f"Keep {concept_label} in mind as you resume the video at your own pace."
            )

        return {
            "used_ai": False,
            "content": content,
            "steps": steps,
            "practice_question": practice_question,
            "limitation_note": limitation_note,
        }

    @classmethod
    def _enrich_support_with_gemini(
        cls,
        action_id: str,
        module: Module,
        course: Course,
        lesson_ctx: Dict[str, Any],
        prior_q_texts: List[str],
    ) -> Optional[Dict[str, Any]]:
        """Optionally enrich support content using GeminiKeyManager, strictly scoped to reached context."""
        if not lesson_ctx.get("has_sufficient_context"):
            return None

        client, key_id = GeminiKeyManager.get_client_and_id()
        if client is None:
            return None

        knowledge = lesson_ctx.get("knowledge") or {}
        unreached_sections: List[str] = list(lesson_ctx.get("unreached_sections") or [])
        reached_segments = lesson_ctx.get("reached_segments") or []
        seg_lines = [
            f"- {getattr(s, 'title', 'Section')}: {getattr(s, 'source_evidence', '')}"
            for s in reached_segments
        ]
        reached_ctx_str = "\n".join(
            [
                f"Module: {module.title}",
                f"Concepts: {', '.join(lesson_ctx.get('concepts') or [])}",
                f"Important points: {'; '.join(lesson_ctx.get('important_points') or [])}",
                f"Definitions: {json.dumps(knowledge.get('definitions') or {})}",
                "Reached segments:\n" + ("\n".join(seg_lines) if seg_lines else (lesson_ctx.get("reached_transcript") or "")[:800]),
            ]
        )

        prompt = (
            "You are an adaptive learning tutor. STRICT RULES:\n"
            "1. Use ONLY facts present in <reached_lesson_context>.\n"
            "2. NEVER invent facts or reference unreached/future sections.\n"
            f"3. Target action: {action_id}.\n"
            + (f"4. Do NOT repeat any of these prior questions: {json.dumps(prior_q_texts)}\n" if action_id == "practice_question" else "")
            + "Return valid JSON with keys: content (string), steps (array of strings, 3-4 items for break_into_steps else []), "
            "practice_question (object with question, options[4], correct_index[0-3], explanation for practice_question else null).\n"
            f"<reached_lesson_context>\n{reached_ctx_str}\n</reached_lesson_context>"
        )

        model_name = getattr(settings, "GEMINI_MODEL", None) or "gemini-3-flash-preview"
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config={"response_mime_type": "application/json"},
            )
            raw_text = (getattr(response, "text", None) or "").strip()
            if not raw_text:
                return None
            parsed = json.loads(raw_text)
            if not isinstance(parsed, dict) or not str(parsed.get("content") or "").strip():
                return None

            combined_text = json.dumps(parsed).lower()
            for u in unreached_sections:
                u_clean = (u or "").strip().lower()
                if len(u_clean) >= 4 and u_clean in combined_text:
                    return None

            pq = parsed.get("practice_question")
            if action_id == "practice_question":
                if not isinstance(pq, dict):
                    return None
                opts = pq.get("options") or []
                q_txt = str(pq.get("question") or "").strip()
                if len(opts) != 4 or not q_txt or q_txt.lower() in prior_q_texts:
                    return None
                c_idx = int(pq.get("correct_index", 0))
                if c_idx < 0 or c_idx >= 4:
                    c_idx = 0
                pq = {
                    "question": q_txt,
                    "options": [str(o) for o in opts],
                    "correct_index": c_idx,
                    "explanation": str(pq.get("explanation") or "").strip(),
                }
            else:
                pq = None

            return {
                "used_ai": True,
                "content": str(parsed["content"]).strip(),
                "steps": [str(s).strip() for s in (parsed.get("steps") or []) if str(s).strip()],
                "practice_question": pq,
                "limitation_note": None,
            }
        except Exception as err:
            if key_id:
                GeminiKeyManager.report_error(key_id, err)
            logger.warning("Gemini support enrichment failed, falling back to deterministic synthesis: %s", type(err).__name__)
            return None

    @classmethod
    def generate_support_content(
        cls,
        db: Session,
        student_id: int,
        session_uuid: str,
        action_id: Optional[str] = None,
        playback_position_seconds: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Generate grounded support content tailored to the check-in's recommended action."""
        sess = (
            db.query(AdaptiveCheckinSession)
            .filter(AdaptiveCheckinSession.session_uuid == session_uuid)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Check-in session not found.")
        if sess.student_id != student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this check-in.")

        responses_data = sess.responses_json if isinstance(sess.responses_json, dict) else {}
        default_action = (responses_data.get("next_action") or {}).get("action_id") or "explain_differently"
        target_action = (action_id or default_action).strip()
        if target_action not in VALID_SUPPORT_ACTIONS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Invalid action_id '{target_action}'.",
            )

        course = db.query(Course).filter(Course.id == sess.course_id).first()
        module = db.query(Module).filter(Module.id == sess.module_id, Module.course_id == sess.course_id).first()
        if not course or not module:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course or module not found.")

        ev_summary = sess.evidence_summary if isinstance(sess.evidence_summary, dict) else {}
        pos = (
            playback_position_seconds
            if playback_position_seconds is not None
            else ev_summary.get("playback_position_seconds")
        )
        dur = ev_summary.get("video_duration_seconds")

        lesson_ctx = cls._extract_reached_lesson_context(
            db=db,
            course=course,
            module=module,
            playback_position_seconds=pos,
            video_duration_seconds=dur,
        )

        reached_segments = lesson_ctx.get("reached_segments") or []
        segments_used = [
            {
                "title": getattr(seg, "title", None),
                "start_seconds": getattr(seg, "start_seconds", None),
                "end_seconds": getattr(seg, "end_seconds", None),
                "source_evidence": getattr(seg, "source_evidence", None),
            }
            for seg in reached_segments
        ]
        has_grounded_content = bool(
            lesson_ctx.get("has_sufficient_context")
            or segments_used
            or (lesson_ctx.get("reached_transcript") or "").strip()
        )

        prior_q_texts = [
            str(q.get("question") or "").strip().lower()
            for q in (sess.questions_json or [])
            if q.get("question")
        ]

        ai_elaboration = cls._enrich_support_with_gemini(
            action_id=target_action,
            module=module,
            course=course,
            lesson_ctx=lesson_ctx,
            prior_q_texts=prior_q_texts,
        )
        if ai_elaboration is None:
            ai_elaboration = cls._build_deterministic_support(
                action_id=target_action,
                module=module,
                course=course,
                lesson_ctx=lesson_ctx,
                prior_q_texts=prior_q_texts,
            )

        jump_back_ts = cls._resolve_jump_back_timestamp(
            db=db,
            module_id=module.id,
            playback_position_seconds=pos,
        )

        return {
            "session_id": sess.session_uuid,
            "action_id": target_action,
            "module_id": module.id,
            "module_title": module.title,
            "playback_position_seconds": pos,
            "jump_back_timestamp_seconds": jump_back_ts,
            "transcript_grounded": {
                "has_grounded_content": has_grounded_content,
                "grounding_mode": lesson_ctx.get("grounding_mode", "untimestamped_approximate"),
                "segments_used": segments_used,
            },
            "ai_elaboration": ai_elaboration,
            "formal_assessment_impact": False,
            "mastery_impact": False,
        }

    @classmethod
    def record_action_outcome(
        cls,
        db: Session,
        student_id: int,
        session_uuid: str,
        action_id: str,
        outcome: str,
        now: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Record student completion or dismissal of a support action idempotently."""
        now = _as_utc(now) if now is not None else datetime.now(timezone.utc)
        sess = (
            db.query(AdaptiveCheckinSession)
            .filter(AdaptiveCheckinSession.session_uuid == session_uuid)
            .first()
        )
        if not sess:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Check-in session not found.")
        if sess.student_id != student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this check-in.")

        act = (action_id or "").strip()
        if act not in VALID_SUPPORT_ACTIONS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Invalid action_id '{act}'.",
            )
        out_val = (outcome or "").strip().lower()
        if out_val not in VALID_ACTION_OUTCOMES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="outcome must be 'completed' or 'dismissed'.",
            )

        responses = dict(sess.responses_json or {})
        existing = responses.get("action_outcome")
        if (
            isinstance(existing, dict)
            and existing.get("action_id") == act
            and existing.get("outcome") == "completed"
            and out_val == "completed"
        ):
            return {
                "session_id": sess.session_uuid,
                "action_id": act,
                "outcome": "completed",
                "duplicate_prevented": True,
                "activity_logged": False,
                "recorded_at": existing.get("recorded_at"),
                "formal_assessment_impact": False,
                "mastery_impact": False,
            }

        recorded_at_iso = now.isoformat()
        responses["action_outcome"] = {
            "action_id": act,
            "outcome": out_val,
            "recorded_at": recorded_at_iso,
        }
        sess.responses_json = responses
        db.commit()

        activity_logged = False
        if out_val == "completed":
            ev = ActivityService.log_event(
                db=db,
                student_id=student_id,
                event_type="ADAPTIVE_SUPPORT_COMPLETED",
                title=f"Completed adaptive support: {act.replace('_', ' ')}",
                description=f"Check-in session {sess.session_uuid}",
                course_id=sess.course_id,
                module_id=sess.module_id,
                xp_earned=0,
            )
            activity_logged = ev is not None

        return {
            "session_id": sess.session_uuid,
            "action_id": act,
            "outcome": out_val,
            "duplicate_prevented": False,
            "activity_logged": activity_logged,
            "recorded_at": recorded_at_iso,
            "formal_assessment_impact": False,
            "mastery_impact": False,
        }
