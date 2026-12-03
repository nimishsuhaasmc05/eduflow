"""
ADAPTIVE DECISION ENGINE  (Phase 3 – Part 4)
============================================
Combines multiple learning signals and produces an adaptive teaching decision.

Decision types:
  simplify | step_by_step | give_example | visual | slow_down |
  replay_section | revision | practice_quiz | increase_difficulty |
  suggest_prerequisite | continue (no action needed)

Scenario coverage (A–E):
  A. Quiz score < 50% on a concept → revision + practice_quiz
  B. Video replay > 2 on same section → slow_down / replay_section
  C. Multiple "confused" feedback on a concept → simplify / step_by_step
  D. Repeated questions on same topic → give_example / visual
  E. High mastery across all concepts → increase_difficulty
"""

import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
@dataclass
class AdaptiveDecision:
    decision_type:      str
    concept:            str
    rationale:          str
    signals_used:       List[str]
    recommended_action: str
    confidence:         float = 0.5


# ---------------------------------------------------------------------------
class AdaptiveDecisionEngine:
    """
    Stateless evaluation engine – call evaluate() with the current context.
    """

    # Thresholds
    QUIZ_LOW_THRESHOLD        = 0.50   # below → revision needed
    QUIZ_HIGH_THRESHOLD       = 0.80   # above → consider increase difficulty
    REPLAY_COUNT_THRESHOLD    = 2      # ≥ this many replays on same section
    CONFUSION_COUNT_THRESHOLD = 2      # ≥ this many confused feedbacks
    REPEATED_QUESTIONS        = 2      # ≥ this many same-concept questions

    # ------------------------------------------------------------------
    @classmethod
    def evaluate(
        cls,
        db: Session,
        student_id: int,
        context: Dict[str, Any]
    ) -> AdaptiveDecision:
        """
        Evaluate all signals and return the most appropriate AdaptiveDecision.

        context keys (all optional):
          course_id, module_id,
          recent_quiz_score     (0.0 – 1.0),
          quiz_concept          (str),
          video_replay_count    (int),
          video_section_concept (str),
          comprehension_confused_count (int),
          comprehension_concept (str),
          questions_asked_count (int),
          question_concept      (str),
          attention_score       (0.0 – 1.0),
          student_profile       (dict from LearningProfileService.get_student_summary)
        """
        profile         = context.get("student_profile", {})
        mastery         = profile.get("concept_mastery", {})
        weak_topics     = profile.get("weak_topics", [])
        strong_topics   = profile.get("strong_topics", [])
        avg_quiz        = profile.get("avg_quiz_score", 50.0)
        pref_style      = profile.get("preferred_explanation_style", "balanced")

        signals_fired: List[str] = []
        decision: Optional[AdaptiveDecision] = None

        # ----------------------------------------------------------------
        # Scenario A – Recent quiz on a concept was poor
        # ----------------------------------------------------------------
        quiz_score   = context.get("recent_quiz_score")
        quiz_concept = str(context.get("quiz_concept", "")).strip().lower()
        if quiz_score is not None and quiz_score < cls.QUIZ_LOW_THRESHOLD and quiz_concept:
            signals_fired.append("quiz_low_score")
            decision = AdaptiveDecision(
                decision_type="revision",
                concept=quiz_concept,
                rationale=(
                    f"Quiz score {round(quiz_score*100)}% on '{quiz_concept}' "
                    f"is below the {round(cls.QUIZ_LOW_THRESHOLD*100)}% mastery threshold."
                ),
                signals_used=signals_fired[:],
                recommended_action=(
                    f"Present a revision summary of '{quiz_concept}', then offer a "
                    f"practice_quiz targeting '{quiz_concept}' at a simpler difficulty."
                ),
                confidence=0.85,
            )

        # ----------------------------------------------------------------
        # Scenario B – Student replaying video section repeatedly
        # ----------------------------------------------------------------
        # Note: Replaying does NOT reduce concept mastery, but repeated replays
        # (>= REPLAY_COUNT_THRESHOLD) indicate difficulty understanding the current section.
        # The engine triggers pedagogical pacing adjustment (slow_down / step_by_step).
        # ----------------------------------------------------------------
        replay_count   = int(context.get("video_replay_count", 0))
        section_concept = str(context.get("video_section_concept", "")).strip().lower()
        if not decision and replay_count >= cls.REPLAY_COUNT_THRESHOLD:
            signals_fired.append("video_replay_multiple")
            decision = AdaptiveDecision(
                decision_type="slow_down",
                concept=section_concept or "current section",
                rationale=(
                    f"Student replayed this video section {replay_count} times. "
                    f"Pacing difficulty detected — offering step-by-step scaffolding."
                ),
                signals_used=signals_fired[:],
                recommended_action=(
                    "Suggest the AI tutor explain this section step-by-step "
                    "and offer a replay_section intervention with a simplified narration."
                ),
                confidence=0.75,
            )

        # ----------------------------------------------------------------
        # Scenario C – Multiple "confused" feedback on a concept
        # ----------------------------------------------------------------
        confused_count   = int(context.get("comprehension_confused_count", 0))
        confused_concept = str(context.get("comprehension_concept", "")).strip().lower()
        if not decision and confused_count >= cls.CONFUSION_COUNT_THRESHOLD:
            signals_fired.append("comprehension_confused_multiple")
            decision = AdaptiveDecision(
                decision_type="step_by_step" if pref_style in ("visual", "step_by_step") else "simplify",
                concept=confused_concept or "current concept",
                rationale=(
                    f"Student submitted {confused_count} 'confused' feedback signals "
                    f"about '{confused_concept or 'this concept'}'."
                ),
                signals_used=signals_fired[:],
                recommended_action=(
                    f"Break '{confused_concept or 'this concept'}' into smaller sub-steps. "
                    f"Use simpler vocabulary and add a concrete real-world example."
                ),
                confidence=0.80,
            )

        # ----------------------------------------------------------------
        # Scenario D – Repeated questions about same concept
        # ----------------------------------------------------------------
        q_count   = int(context.get("questions_asked_count", 0))
        q_concept = str(context.get("question_concept", "")).strip().lower()
        if not decision and q_count >= cls.REPEATED_QUESTIONS and q_concept:
            signals_fired.append("repeated_questions")
            decision = AdaptiveDecision(
                decision_type="give_example",
                concept=q_concept,
                rationale=(
                    f"Student asked {q_count} questions about '{q_concept}', "
                    f"suggesting the standard explanation is not landing."
                ),
                signals_used=signals_fired[:],
                recommended_action=(
                    f"Provide 2–3 concrete worked examples for '{q_concept}', "
                    f"then follow up with a visual diagram if applicable."
                ),
                confidence=0.72,
            )

        # ----------------------------------------------------------------
        # Scenario E – Student mastery is high across the board
        # ----------------------------------------------------------------
        if not decision:
            avg_mastery = (
                sum(mastery.values()) / len(mastery) if mastery else avg_quiz / 100.0
            )
            # avg_mastery is in % (0–100) if from concept_mastery table
            if isinstance(avg_mastery, float) and avg_mastery > 1.0:
                avg_mastery_norm = avg_mastery / 100.0
            else:
                avg_mastery_norm = avg_mastery

            if avg_mastery_norm >= cls.QUIZ_HIGH_THRESHOLD and len(strong_topics) >= 3:
                signals_fired.append("high_mastery")
                decision = AdaptiveDecision(
                    decision_type="increase_difficulty",
                    concept=", ".join(strong_topics[:3]),
                    rationale=(
                        f"Student shows strong mastery (avg {round(avg_mastery_norm*100)}%) "
                        f"across {len(strong_topics)} concepts. Ready for advanced challenge."
                    ),
                    signals_used=signals_fired[:],
                    recommended_action=(
                        "Recommend advanced extension exercises or the next module. "
                        "Increase quiz difficulty to maintain engagement."
                    ),
                    confidence=0.70,
                )

        # ----------------------------------------------------------------
        # Weak topics from profile → suggest revision if nothing triggered
        # ----------------------------------------------------------------
        if not decision and weak_topics:
            worst = weak_topics[0]
            signals_fired.append("profile_weak_topic")
            decision = AdaptiveDecision(
                decision_type="revision",
                concept=worst,
                rationale=(
                    f"Student profile shows '{worst}' as a weak topic "
                    f"(mastery {mastery.get(worst, 50)}%). Proactive revision recommended."
                ),
                signals_used=signals_fired[:],
                recommended_action=(
                    f"Present a targeted revision card for '{worst}' and offer a practice quiz."
                ),
                confidence=0.60,
            )

        # ----------------------------------------------------------------
        # Attention Telemetry Modulation (Multi-modal Affective Signal)
        # ----------------------------------------------------------------
        # Note: Attention estimates from browser MediaPipe do NOT prove understanding
        # or lack thereof. Missing webcam data (attention_score=None) is completely
        # ignored with ZERO penalty. When attention is low (< 0.40), we recommend a
        # focus nudge or micro-break without lowering concept mastery scores.
        # ----------------------------------------------------------------
        attention_val = context.get("attention_score")
        if not decision and attention_val is not None and float(attention_val) < 0.40:
            signals_fired.append("low_attention_telemetry")
            decision = AdaptiveDecision(
                decision_type="focus_nudge",
                concept=section_concept or q_concept or "current activity",
                rationale=(
                    f"Derived attention estimate ({round(float(attention_val)*100)}%) is low. "
                    "Suggesting a brief interactive micro-check or gentle focus nudge."
                ),
                signals_used=signals_fired[:],
                recommended_action="Present a quick interactive knowledge check or prompt a short stretch break.",
                confidence=0.65,
            )

        # ----------------------------------------------------------------
        # Default – continue learning, no intervention needed
        # ----------------------------------------------------------------
        if not decision:
            decision = AdaptiveDecision(
                decision_type="continue",
                concept="",
                rationale="All signals within normal range. No adaptive intervention needed.",
                signals_used=[],
                recommended_action="Continue current learning path.",
                confidence=1.0,
            )

        # ----------------------------------------------------------------
        # Persist decision log
        # ----------------------------------------------------------------
        cls._persist_decision(db, student_id, context, decision)

        return decision

    # ------------------------------------------------------------------
    @classmethod
    def _persist_decision(
        cls,
        db: Session,
        student_id: int,
        context: Dict[str, Any],
        decision: AdaptiveDecision,
    ) -> None:
        """Save decision to AdaptiveDecisionLog table."""
        try:
            from app.models.learning_signals import AdaptiveDecisionLog
            log = AdaptiveDecisionLog(
                student_id=student_id,
                course_id=context.get("course_id"),
                module_id=context.get("module_id"),
                decision_type=decision.decision_type,
                concept=decision.concept,
                rationale=decision.rationale,
                signals_used=decision.signals_used,
                confidence=decision.confidence,
                recommended_action=decision.recommended_action,
            )
            db.add(log)
            db.commit()
        except Exception as e:
            logger.error("AdaptiveDecisionEngine._persist_decision error: %s", e)
            try:
                db.rollback()
            except Exception:
                pass
