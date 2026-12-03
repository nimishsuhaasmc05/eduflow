"""
INTERVENTION OUTCOME EVALUATION SERVICE (Phase 5, Stage 3)
===========================================================
Measures and validates learning progress before and after pedagogical interventions
(revision tasks, personalized practice sessions, tutor explanations).
Strictly compares equivalent/comparable assessment evidence and avoids misleading causal claims.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session
from sqlalchemy import desc

from app.models.practice import AdaptivePracticeSession, InterventionOutcomeEvaluation
from app.models.revision_task import AdaptiveRevisionTask
from app.models.quiz import QuizAttempt
from app.models.learner_profile import LearnerProfile
from app.services.learning_profile_service import LearningProfileService

logger = logging.getLogger(__name__)

INSUFFICIENT_DATA_MESSAGE = "Not enough data to evaluate improvement."


class InterventionOutcomeService:
    """
    Evaluates measurable learning gains following educational interventions.
    """

    @classmethod
    def check_assessment_comparability(
        cls,
        pre_concept: str,
        post_concept: str,
        target_concept: Optional[str] = None,
        pre_type: str = "adaptive_practice",
        post_type: str = "adaptive_practice",
        pre_score: Optional[float] = 50.0,
        post_score: Optional[float] = 80.0,
        pre_difficulty: Optional[str] = None,
        post_difficulty: Optional[str] = None,
        pre_question_count: Optional[int] = None,
        post_question_count: Optional[int] = None,
        **kwargs: Any
    ) -> bool:
        """
        Validates that two assessments are genuinely comparable before calculating outcome deltas:
        1. Both records concern the same normalized concept.
        2. Assessment type PAIR is demonstrably compatible (same validated category).
        3. Score scales are valid numeric floats within [0.0, 100.0].
        4. Difficulty metadata is present, valid, and compatible (rejects Easy vs Hard disparity).
        5. Question counts are present, positive, and statistically compatible (rejects >4x disparity or 1-vs-4+).
        """
        # Allow aliases from kwargs if present
        if "pre_assessment_type" in kwargs:
            pre_type = kwargs["pre_assessment_type"]
        if "post_assessment_type" in kwargs:
            post_type = kwargs["post_assessment_type"]

        if not target_concept:
            target_concept = (post_concept or pre_concept or "").strip()

        # 1. Concept verification
        target_norm = (target_concept or "").strip().lower()
        if not target_norm:
            return False
        if (pre_concept or "").strip().lower() != target_norm:
            return False
        if (post_concept or "").strip().lower() != target_norm:
            return False

        # 2. Score scale and validity
        if pre_score is None or post_score is None:
            return False
        try:
            pre_f = float(pre_score)
            post_f = float(post_score)
        except (ValueError, TypeError):
            return False

        if not (0.0 <= pre_f <= 100.0 and 0.0 <= post_f <= 100.0):
            return False

        # 3. Assessment-type PAIR compatibility (membership in recognized list is not enough;
        # scoring and question-generation methods must be demonstrably compatible)
        COMPATIBLE_PAIRS = {
            ("adaptive_practice", "adaptive_practice"),
            ("revision_reassessment", "revision_reassessment"),
            ("quiz_attempt", "quiz_attempt")
        }
        if (pre_type, post_type) not in COMPATIBLE_PAIRS:
            return False

        # 4. Conservative difficulty compatibility: missing metadata on either assessment makes comparison insufficient
        if not pre_difficulty or not post_difficulty:
            return False
        d_pre = str(pre_difficulty).strip().capitalize()
        d_post = str(post_difficulty).strip().capitalize()
        valid_diffs = {"Easy", "Medium", "Hard"}
        if d_pre not in valid_diffs or d_post not in valid_diffs:
            return False
        # Reject disparate difficulty comparisons (e.g. Easy vs Hard)
        if {d_pre, d_post} == {"Easy", "Hard"}:
            return False

        # 5. Conservative question count compatibility: missing metadata makes comparison insufficient
        if pre_question_count is None or post_question_count is None:
            return False
        try:
            pq = int(pre_question_count)
            postq = int(post_question_count)
        except (ValueError, TypeError):
            return False

        if pq <= 0 or postq <= 0:
            return False
        min_q = min(pq, postq)
        max_q = max(pq, postq)
        if min_q == 1 and max_q >= 4:
            return False
        if (max_q / min_q) > 4.0:
            return False

        return True

    @staticmethod
    def evaluate_intervention_outcome(
        db: Session,
        student_id: int,
        course_id: int,
        concept: str,
        intervention_type: str = "adaptive_practice",
        revision_task_id: Optional[int] = None,
        practice_session_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Evaluates learning evidence before and after an intervention:
        - Compares comparable assessment scores on the same concept.
        - Rejects arbitrary mastery delta fabrication (pre_mastery and mastery_delta are None when unobserved).
        - Uses evidence-based phrasing: 'Assessment score improvement observed: pre=X%, post=Y%. Historical mastery delta unavailable.'
        - If comparability cannot be established, returns 'Not enough data to evaluate improvement.'
        """
        concept_clean = (concept or "").strip()
        concept_norm = concept_clean.lower()
        if not concept_norm:
            return {
                "student_id": student_id,
                "course_id": course_id,
                "concept": concept_clean,
                "intervention_type": intervention_type,
                "sufficient_data": False,
                "outcome_summary": INSUFFICIENT_DATA_MESSAGE,
                "score_delta": None,
                "pre_mastery": None,
                "post_mastery": None,
                "mastery_delta": None,
                "target_met": False
            }

        # 1. Fetch practice sessions for this student, course, and concept
        sessions = db.query(AdaptivePracticeSession).filter(
            AdaptivePracticeSession.student_id == student_id,
            AdaptivePracticeSession.course_id == course_id,
            AdaptivePracticeSession.status == "completed"
        ).order_by(AdaptivePracticeSession.completed_at.asc()).all()

        # Strictly filter sessions by normalized concept
        sessions = [
            s for s in sessions
            if (s.concept or "").strip().lower() == concept_norm
        ]

        # If practice_session_id specified and not among sessions, include it if completed and matching concept
        if practice_session_id and not any(s.id == practice_session_id for s in sessions):
            p = db.query(AdaptivePracticeSession).filter(AdaptivePracticeSession.id == practice_session_id).first()
            if p and p.status == "completed" and (p.concept or "").strip().lower() == concept_norm:
                sessions.append(p)
                sessions.sort(key=lambda s: s.completed_at or s.created_at)

        # Check LearnerProfile current mastery
        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_entry = (profile.concept_mastery or {}).get(concept_norm, {})
        current_mastery = float(mastery_entry.get("score", 0.5))
        attempts = int(mastery_entry.get("attempts", 0))

        # Check evidence sufficiency and establish comparability
        is_comparable = False
        pre_score = 0.0
        post_score = 0.0
        used_intervention_type = intervention_type

        if len(sessions) >= 2:
            s_pre = sessions[0]
            s_post = sessions[-1]
            pre_q = s_pre.total_questions or s_pre.num_questions
            post_q = s_post.total_questions or s_post.num_questions
            pre_score = float(s_pre.score_percentage if s_pre.score_percentage is not None else -1.0)
            post_score = float(s_post.score_percentage if s_post.score_percentage is not None else -1.0)

            is_comparable = InterventionOutcomeService.check_assessment_comparability(
                pre_concept=s_pre.concept,
                post_concept=s_post.concept,
                target_concept=concept_norm,
                pre_type="adaptive_practice",
                post_type="adaptive_practice",
                pre_score=pre_score,
                post_score=post_score,
                pre_difficulty=s_pre.difficulty,
                post_difficulty=s_post.difficulty,
                pre_question_count=pre_q,
                post_question_count=post_q
            )
            used_intervention_type = "adaptive_practice"

        if not is_comparable:
            return {
                "student_id": student_id,
                "course_id": course_id,
                "concept": concept_clean,
                "intervention_type": intervention_type,
                "sufficient_data": False,
                "outcome_summary": INSUFFICIENT_DATA_MESSAGE,
                "score_delta": None,
                "pre_mastery": None,
                "post_mastery": None,
                "mastery_delta": None,
                "target_met": False
            }

        score_delta = round(post_score - pre_score, 2)
        # Historical concept mastery snapshots are not recorded; never fabricate estimated mastery deltas
        pre_mastery = None
        mastery_delta = None
        target_met = post_score >= 75.0 or current_mastery >= 0.75

        if score_delta > 0:
            summary = (
                f"Assessment score improvement observed after intervention on '{concept_clean}': "
                f"Assessment score increased from {pre_score}% to {post_score}% (+{score_delta}%). "
                f"Historical mastery delta unavailable."
            )
        elif score_delta == 0:
            summary = (
                f"Assessment score maintained after intervention on '{concept_clean}': "
                f"Consistent score at {post_score}%. "
                f"Historical mastery delta unavailable."
            )
        else:
            summary = (
                f"Post-intervention assessment score for '{concept_clean}' was {post_score}% "
                f"(previous: {pre_score}%). Additional targeted practice recommended. "
                f"Historical mastery delta unavailable."
            )

        # Store evaluation record
        evaluation = InterventionOutcomeEvaluation(
            student_id=student_id,
            course_id=course_id,
            concept=concept_clean,
            intervention_type=used_intervention_type,
            revision_task_id=revision_task_id,
            practice_session_id=practice_session_id or (sessions[-1].id if sessions else None),
            pre_score=pre_score,
            post_score=post_score,
            score_delta=score_delta,
            pre_mastery=pre_mastery,
            post_mastery=current_mastery,
            mastery_delta=mastery_delta,
            attempts_count=max(attempts, len(sessions)),
            target_met=target_met,
            outcome_summary=summary,
            evaluated_at=datetime.now(timezone.utc)
        )
        db.add(evaluation)
        try:
            db.commit()
            db.refresh(evaluation)
        except Exception as e:
            logger.error("Failed saving intervention outcome: %s", e)
            db.rollback()

        return {
            "evaluation_id": evaluation.id,
            "student_id": student_id,
            "course_id": course_id,
            "concept": concept_clean,
            "intervention_type": intervention_type,
            "sufficient_data": True,
            "pre_score": pre_score,
            "post_score": post_score,
            "score_delta": score_delta,
            "pre_mastery": pre_mastery,
            "post_mastery": current_mastery,
            "mastery_delta": mastery_delta,
            "attempts_count": evaluation.attempts_count,
            "target_met": target_met,
            "outcome_summary": summary,
            "evaluated_at": evaluation.evaluated_at.isoformat()
        }

    @staticmethod
    def get_student_intervention_outcomes(
        db: Session,
        student_id: int,
        course_id: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """
        Retrieves history of intervention outcome evaluations for a student.
        """
        query = db.query(InterventionOutcomeEvaluation).filter(
            InterventionOutcomeEvaluation.student_id == student_id
        )
        if course_id:
            query = query.filter(InterventionOutcomeEvaluation.course_id == course_id)

        records = query.order_by(desc(InterventionOutcomeEvaluation.evaluated_at)).all()
        return [
            {
                "id": r.id,
                "course_id": r.course_id,
                "concept": r.concept,
                "intervention_type": r.intervention_type,
                "pre_score": r.pre_score,
                "post_score": r.post_score,
                "score_delta": r.score_delta,
                "pre_mastery": r.pre_mastery,
                "post_mastery": r.post_mastery,
                "mastery_delta": r.mastery_delta,
                "target_met": r.target_met,
                "outcome_summary": r.outcome_summary,
                "evaluated_at": r.evaluated_at.isoformat()
            }
            for r in records
        ]
