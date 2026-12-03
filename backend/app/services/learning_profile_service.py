"""
LEARNING PROFILE SERVICE  (Phase 3 – Part 2)
=============================================
Manages the student's persistent concept-level learning profile.
Extends the existing LearnerProfile model with new JSON columns via ALTER TABLE.

Design rules:
  - Mastery scores ONLY computed from actual evidence (quiz, questions, feedback).
  - Missing webcam data never lowers mastery.
  - No synthetic / fake data in production logic.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_json(value, default):
    """Return value if it's the right type, else default."""
    if isinstance(value, type(default)):
        return value
    return default


# ---------------------------------------------------------------------------
# EVIDENCE WEIGHTS & PEDAGOGICAL MASTERY CALCULATION POLICY
# ---------------------------------------------------------------------------
# Principles:
# 1. Mastery scores change ONLY when meaningful learning evidence is available
#    (demonstrated quiz performance or explicit student comprehension feedback).
# 2. Behavioral actions like replaying a video or asking questions represent
#    curiosity and active engagement; they MUST NOT penalize concept mastery.
# 3. Missing webcam or telemetry data MUST NOT reduce concept mastery scores.
# 4. Each adjustment delta is bounded between MIN_MASTERY (0.0) and MAX_MASTERY (1.0).
# ---------------------------------------------------------------------------
EVIDENCE_WEIGHTS = {
    # Direct Assessment Evidence (strongest objective proof of concept application)
    "quiz_correct":           +0.12,   # Correct answer on a concept-grounded question
    "quiz_wrong":             -0.08,   # Incorrect answer demonstrating knowledge gap
    "quiz_partial":           +0.04,   # Partial credit on multi-step concept checks

    # Explicit Self-Reported Comprehension Feedback (direct student signal)
    "comprehension_got_it":   +0.07,   # Student explicitly confirmed understanding ("Got it")
    "comprehension_confused": -0.06,   # Student explicitly signaled difficulty ("Still confused")
    "comprehension_example":   0.00,   # Requesting an example is exploratory; zero penalty

    # Engagement & Interaction Signals (Difficulty indicators, NOT mastery deductions)
    # Repeated replays trigger adaptive explanations/scaffolding in AdaptiveDecisionEngine,
    # but do NOT lower the student's mathematical concept mastery index.
    "video_replay":            0.00,   # Replaying a section does NOT decrease concept mastery
    "question_asked":          0.00,   # Asking a question/doubt does NOT penalize mastery
    "video_completed":        +0.02,   # Full video completion bonus for unit engagement
}

MASTERY_STRONG_THRESHOLD = 0.75
MASTERY_WEAK_THRESHOLD   = 0.40
MAX_MASTERY              = 1.0
MIN_MASTERY              = 0.0
MAX_ADAPTATION_HISTORY   = 20


# ---------------------------------------------------------------------------
class LearningProfileService:
    """
    Provides concept-level mastery tracking and profile summarisation.
    All methods require a live SQLAlchemy Session.
    """

    # ------------------------------------------------------------------
    @staticmethod
    def get_or_create_profile(db: Session, student_id: int):
        """Return the LearnerProfile for student_id, creating it if absent."""
        from app.models.learner_profile import LearnerProfile
        profile = db.query(LearnerProfile).filter(
            LearnerProfile.user_id == student_id
        ).first()
        if not profile:
            profile = LearnerProfile(user_id=student_id)
            db.add(profile)
            db.commit()
            db.refresh(profile)
        return profile

    # ------------------------------------------------------------------
    @staticmethod
    def update_concept_mastery(
        db: Session,
        student_id: int,
        concept: str,
        evidence_type: str,     # one of EVIDENCE_WEIGHTS keys
        extra_delta: float = 0.0
    ) -> Dict[str, Any]:
        """
        Update mastery for a single concept based on evidence.
        Returns the updated mastery record for that concept.
        """
        from app.models.learner_profile import LearnerProfile

        if not concept or not concept.strip():
            return {}

        concept = concept.strip().lower()

        profile = LearningProfileService.get_or_create_profile(db, student_id)

        # --- concept_mastery ---
        mastery_map: Dict[str, Any] = _safe_json(profile.concept_mastery, {})
        if concept not in mastery_map:
            mastery_map[concept] = {"score": 0.5, "attempts": 0, "last_updated": _now_iso()}

        entry = mastery_map[concept]
        delta = EVIDENCE_WEIGHTS.get(evidence_type, 0.0) + extra_delta
        old_score = float(entry.get("score", 0.5))
        new_score = max(MIN_MASTERY, min(MAX_MASTERY, old_score + delta))
        entry["score"] = round(new_score, 4)
        entry["attempts"] = int(entry.get("attempts", 0)) + 1
        entry["last_updated"] = _now_iso()
        mastery_map[concept] = entry
        profile.concept_mastery = dict(mastery_map)
        flag_modified(profile, "concept_mastery")

        # --- re-derive strong / weak / misunderstood ---
        strong, weak, misunderstood = [], [], []
        for c, e in mastery_map.items():
            s = float(e.get("score", 0.5))
            if s >= MASTERY_STRONG_THRESHOLD:
                strong.append(c)
            elif s <= MASTERY_WEAK_THRESHOLD:
                weak.append(c)
            if s <= 0.30 and int(e.get("attempts", 0)) >= 2:
                misunderstood.append(c)

        profile.strong_topics = list(strong)
        profile.weak_topics = list(weak)
        profile.misunderstood_concepts = list(misunderstood)
        flag_modified(profile, "strong_topics")
        flag_modified(profile, "weak_topics")
        flag_modified(profile, "misunderstood_concepts")

        # --- revision_required ---
        profile.revision_required = [
            c for c, e in mastery_map.items()
            if float(e.get("score", 0.5)) < MASTERY_WEAK_THRESHOLD
        ]
        flag_modified(profile, "revision_required")

        profile.updated_at = datetime.now(timezone.utc)
        try:
            db.commit()
        except Exception as e:
            logger.error("LearningProfileService.update_concept_mastery commit error: %s", e)
            db.rollback()

        return entry

    # ------------------------------------------------------------------
    @staticmethod
    def calculate_mastery_from_quiz(
        db: Session,
        student_id: int,
        quiz_attempt: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Process a quiz attempt dict and update concept mastery for each question.
        Expected shape:
          {
            "questions": [
              {"concept": "...", "correct": true/false, "partial": false},
              ...
            ],
            "score_percent": 75.0
          }
        Returns summary dict.
        """
        from app.models.learner_profile import LearnerProfile

        questions = quiz_attempt.get("questions", [])
        updated_concepts: List[str] = []

        for q in questions:
            concept = str(q.get("concept", q.get("topic", "general"))).strip().lower()
            if not concept:
                continue
            correct  = bool(q.get("correct", False))
            partial  = bool(q.get("partial", False))

            if correct:
                evidence = "quiz_correct"
            elif partial:
                evidence = "quiz_partial"
            else:
                evidence = "quiz_wrong"

            LearningProfileService.update_concept_mastery(db, student_id, concept, evidence)
            updated_concepts.append(concept)

        # Update avg_quiz_score rolling average on the profile
        try:
            profile = LearningProfileService.get_or_create_profile(db, student_id)
            score_pct = float(quiz_attempt.get("score_percent", 0.0))
            old_avg = float(profile.avg_quiz_score or 0.0)
            n = int(profile.total_quizzes_completed or 0)
            new_avg = (old_avg * n + score_pct) / (n + 1) if n > 0 else score_pct
            profile.avg_quiz_score = round(new_avg, 2)
            profile.total_quizzes_completed = n + 1
            db.commit()
        except Exception as e:
            logger.error("LearningProfileService quiz rolling avg error: %s", e)
            db.rollback()

        return {"updated_concepts": updated_concepts, "total_questions": len(questions)}

    # ------------------------------------------------------------------
    @staticmethod
    def get_student_summary(db: Session, student_id: int) -> Dict[str, Any]:
        """
        Return a structured profile dict suitable for Gemini prompt injection
        and frontend display.
        """
        profile = LearningProfileService.get_or_create_profile(db, student_id)

        mastery_map  = _safe_json(profile.concept_mastery, {})
        strong       = _safe_json(profile.strong_topics, [])
        weak         = _safe_json(profile.weak_topics, [])
        misunderstood = _safe_json(profile.misunderstood_concepts, [])
        revision     = _safe_json(profile.revision_required, [])
        adapt_hist   = _safe_json(profile.adaptation_history, [])
        difficulties = _safe_json(profile.learning_difficulties, [])

        # Derive concept mastery table (concept → percent int)
        concept_mastery_table = {
            c: round(float(e.get("score", 0.5)) * 100)
            for c, e in mastery_map.items()
        }

        # Overall mastery index from quiz score
        overall_mastery = float(profile.avg_quiz_score or 50.0)

        return {
            "student_id": student_id,
            "overall_mastery_percent": round(overall_mastery, 1),
            "concept_mastery": concept_mastery_table,
            "strong_topics": strong,
            "weak_topics": weak,
            "misunderstood_concepts": misunderstood,
            "revision_required": revision,
            "preferred_explanation_style": profile.preferred_explanation_style or "balanced",
            "learning_difficulties": difficulties,
            "adaptation_history": adapt_hist[-5:],   # last 5 decisions
            "avg_quiz_score": float(profile.avg_quiz_score or 50.0),
            "total_quizzes_completed": int(profile.total_quizzes_completed or 0),
            "focus_trend": _safe_json(profile.focus_score_trend, [])[-10:],
            "confusion_trend": _safe_json(profile.confusion_trend, [])[-10:],
        }

    # ------------------------------------------------------------------
    @staticmethod
    def record_adaptation(db: Session, student_id: int, adaptation: Dict[str, Any]) -> None:
        """Append a lightweight adaptation record to the profile history."""
        from app.models.learner_profile import LearnerProfile
        try:
            profile = LearningProfileService.get_or_create_profile(db, student_id)
            hist = _safe_json(profile.adaptation_history, [])
            hist.append({
                "timestamp": _now_iso(),
                "decision_type": adaptation.get("decision_type", "unknown"),
                "concept": adaptation.get("concept", ""),
                "rationale": adaptation.get("rationale", ""),
            })
            # Keep only the most recent N
            profile.adaptation_history = hist[-MAX_ADAPTATION_HISTORY:]
            flag_modified(profile, "adaptation_history")
            profile.updated_at = datetime.now(timezone.utc)
            db.commit()
        except Exception as e:
            logger.error("LearningProfileService.record_adaptation error: %s", e)
            db.rollback()

    # ------------------------------------------------------------------
    @staticmethod
    def get_course_scoped_concepts(
        db: Session,
        course_ids: List[int],
        student_id: Optional[int] = None
    ) -> Set[str]:
        """
        Discovers all normalized concepts associated with the specified course IDs
        through VideoKnowledge, Modules, CourseConceptPrerequisites, Quizzes,
        AdaptivePracticeSessions, and AdaptiveRevisionTasks.
        If student_id is provided, checks for ambiguous concepts shared with other courses
        the student is enrolled in; concepts lacking reliable course-attributed evidence
        in course_ids are excluded from teacher-facing analytics.
        """
        if not course_ids:
            return set()

        concepts: Set[str] = set()

        # 1. VideoKnowledge
        from app.models.course import VideoKnowledge, Module, Enrollment
        vks = db.query(VideoKnowledge).filter(VideoKnowledge.course_id.in_(course_ids)).all()
        for vk in vks:
            if vk.concepts and isinstance(vk.concepts, list):
                for c in vk.concepts:
                    if c and str(c).strip():
                        concepts.add(str(c).strip().lower())
            if vk.detected_topic and vk.detected_topic.strip():
                concepts.add(vk.detected_topic.strip().lower())

        # 2. Module titles
        mods = db.query(Module).filter(Module.course_id.in_(course_ids)).all()
        for m in mods:
            if m.title and m.title.strip():
                concepts.add(m.title.strip().lower())

        # 3. Prerequisites
        from app.models.prerequisite import CourseConceptPrerequisite
        prereqs = db.query(CourseConceptPrerequisite).filter(CourseConceptPrerequisite.course_id.in_(course_ids)).all()
        for p in prereqs:
            if p.concept:
                concepts.add(p.concept.strip().lower())
            if p.prerequisite_concept:
                concepts.add(p.prerequisite_concept.strip().lower())

        # 4. Adaptive Practice Sessions & Revision Tasks
        from app.models.practice import AdaptivePracticeSession
        from app.models.revision_task import AdaptiveRevisionTask
        from app.models.learning_signals import AdaptiveDecisionLog, ComprehensionFeedback
        practices = db.query(AdaptivePracticeSession.concept).filter(AdaptivePracticeSession.course_id.in_(course_ids)).all()
        for pr in practices:
            if pr[0]:
                concepts.add(pr[0].strip().lower())

        revisions = db.query(AdaptiveRevisionTask.concept).filter(AdaptiveRevisionTask.course_id.in_(course_ids)).all()
        for rv in revisions:
            if rv[0]:
                concepts.add(rv[0].strip().lower())

        # 5. Handle ambiguous concept names shared with other enrolled courses
        if student_id is not None:
            other_enrs = db.query(Enrollment.course_id).filter(
                Enrollment.student_id == student_id,
                ~Enrollment.course_id.in_(course_ids)
            ).all()
            other_cids = [e[0] for e in other_enrs]
            if other_cids:
                other_concepts = LearningProfileService.get_course_scoped_concepts(db, other_cids)
                overlapping = concepts.intersection(other_concepts)
                for oc in overlapping:
                    # Check if student has verified course-attributed evidence for oc in course_ids
                    has_evidence = db.query(AdaptivePracticeSession.id).filter(
                        AdaptivePracticeSession.student_id == student_id,
                        AdaptivePracticeSession.course_id.in_(course_ids),
                        AdaptivePracticeSession.concept.ilike(oc)
                    ).first() is not None
                    if not has_evidence:
                        has_evidence = db.query(AdaptiveRevisionTask.id).filter(
                            AdaptiveRevisionTask.student_id == student_id,
                            AdaptiveRevisionTask.course_id.in_(course_ids),
                            AdaptiveRevisionTask.concept.ilike(oc)
                        ).first() is not None
                    if not has_evidence:
                        has_evidence = db.query(AdaptiveDecisionLog.id).filter(
                            AdaptiveDecisionLog.student_id == student_id,
                            AdaptiveDecisionLog.course_id.in_(course_ids),
                            AdaptiveDecisionLog.concept.ilike(oc)
                        ).first() is not None
                    if not has_evidence:
                        has_evidence = db.query(ComprehensionFeedback.id).filter(
                            ComprehensionFeedback.student_id == student_id,
                            ComprehensionFeedback.course_id.in_(course_ids),
                            ComprehensionFeedback.concept.ilike(oc)
                        ).first() is not None
                    if not has_evidence:
                        # Unattributable ambiguous concept: discard from course-scoped concepts
                        concepts.discard(oc)

        return concepts

    # ------------------------------------------------------------------
    @staticmethod
    def get_student_learning_intelligence(
        db: Session,
        student_id: int,
        course_ids: Optional[List[int]] = None
    ) -> Dict[str, Any]:
        """
        Phase 4 Comprehensive Student Learning Intelligence:
        1. Concept Mastery: mastered, in_progress, weak, revision_required with evidence counts.
        2. Inferred Learning Preferences: derived from interaction patterns and comprehension feedback.
        3. Learning Difficulties: observed difficulty (replays/questions) vs confirmed gaps (low quiz scores).
        4. Evidence-Grounded Revision Recommendations: prioritised by urgency and error frequency.
        5. Grounded Narrative Summary: actionable educational prose or 'Not enough learning data yet.'
        When course_ids is supplied (e.g. for teacher access), results are strictly scoped to concepts
        belonging to those courses to eliminate cross-course data leakage.
        """
        from app.models.learning_signals import LearningSignalEvent, ComprehensionFeedback, AdaptiveDecisionLog
        from app.models.quiz import QuizAttempt
        from app.models.course import Enrollment, Course

        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_map: Dict[str, Any] = _safe_json(profile.concept_mastery, {})

        # Course-scoping for teacher privacy
        scoped_concepts: Optional[Set[str]] = None
        if course_ids is not None:
            scoped_concepts = LearningProfileService.get_course_scoped_concepts(db, course_ids, student_id=student_id)
            mastery_map = {c: data for c, data in mastery_map.items() if c in scoped_concepts}

        # 1. Concept Mastery Breakdown
        mastered_concepts = []
        learning_concepts = []
        weak_concepts = []
        revision_concepts = []
        all_concept_items = []

        for c, data in mastery_map.items():
            score = float(data.get("score", 0.5))
            score_pct = round(score * 100, 1)
            attempts = int(data.get("attempts", 0))
            last_up = data.get("last_updated", "")
            
            status_label = "mastered" if score >= MASTERY_STRONG_THRESHOLD else ("weak" if score <= MASTERY_WEAK_THRESHOLD else "in_progress")
            concept_obj = {
                "concept": c,
                "score": score,
                "score_percentage": score_pct,
                "attempts": attempts,
                "status": status_label,
                "last_updated": last_up
            }
            all_concept_items.append(concept_obj)

            if score >= MASTERY_STRONG_THRESHOLD:
                mastered_concepts.append(c)
            elif score <= MASTERY_WEAK_THRESHOLD:
                weak_concepts.append(c)
                revision_concepts.append(concept_obj)
            else:
                learning_concepts.append(c)

        # 2. Inferred Learning Preferences (from explicit feedback & tutor interaction signals)
        fb_q = db.query(ComprehensionFeedback).filter(ComprehensionFeedback.student_id == student_id)
        if course_ids is not None:
            fb_q = fb_q.filter(ComprehensionFeedback.course_id.in_(course_ids))
        fb_records = fb_q.all()
        
        pref_counts = {"example": 0, "simpler": 0, "visual": 0, "practice": 0, "slower": 0}
        for fb in fb_records:
            fbt = (fb.feedback_type or "").lower()
            if "example" in fbt:
                pref_counts["example"] += 1
            elif "simpler" in fbt or "step" in fbt:
                pref_counts["simpler"] += 1
            elif "visual" in fbt or "diagram" in fbt:
                pref_counts["visual"] += 1

        # Check adaptive decision history for pace adjustments (strictly course-scoped if course_ids provided)
        adapt_q = db.query(AdaptiveDecisionLog).filter(AdaptiveDecisionLog.student_id == student_id)
        if course_ids is not None:
            adapt_q = adapt_q.filter(AdaptiveDecisionLog.course_id.in_(course_ids))
        adapt_logs = adapt_q.all()
        for al in adapt_logs:
            dt = (al.decision_type or "").lower()
            if "slow" in dt or "pacing" in dt:
                pref_counts["slower"] += 1
            elif "step" in dt:
                pref_counts["simpler"] += 1
            elif "practice" in dt:
                pref_counts["practice"] += 1

        total_signals = sum(pref_counts.values())
        observed_preferences = []
        if total_signals >= 2:
            if pref_counts["example"] >= max(1, total_signals * 0.3):
                observed_preferences.append("Practical Examples & Real-world Analogies")
            if pref_counts["simpler"] >= max(1, total_signals * 0.3):
                observed_preferences.append("Step-by-step Modular Explanations")
            if pref_counts["slower"] >= max(1, total_signals * 0.25):
                observed_preferences.append("Slower Explanation Pace")
            if pref_counts["visual"] >= max(1, total_signals * 0.2):
                observed_preferences.append("Visual & Diagrammatic Aids")
            if pref_counts["practice"] >= max(1, total_signals * 0.2):
                observed_preferences.append("Interactive Practice-First Learning")
        
        if not observed_preferences:
            observed_preferences.append(profile.preferred_explanation_style.title() if profile.preferred_explanation_style else "Balanced Interactive")

        # 3. Learning Difficulties: Distinguish observed pacing/exploration from confirmed misconceptions
        # Replays and inquiries count as "Observed Difficulty / High Cognitive Load"
        replay_q = db.query(LearningSignalEvent).filter(
            LearningSignalEvent.student_id == student_id,
            LearningSignalEvent.signal_type.in_(["video_replay", "question_asked"])
        )
        if course_ids is not None:
            replay_q = replay_q.filter(LearningSignalEvent.course_id.in_(course_ids))
        replay_signals = replay_q.all()
        observed_difficulties_set = set()
        for rs in replay_signals:
            if rs.concept:
                c_norm = rs.concept.strip().lower()
                if scoped_concepts is None or c_norm in scoped_concepts:
                    observed_difficulties_set.add(c_norm)

        # Low quiz scores or repeated confused feedback count as "Confirmed Knowledge Gaps"
        raw_gaps = list(set(_safe_json(profile.misunderstood_concepts, []) + weak_concepts))
        if scoped_concepts is not None:
            confirmed_gaps = [c for c in raw_gaps if c.strip().lower() in scoped_concepts]
        else:
            confirmed_gaps = raw_gaps

        # 4. Evidence-Grounded Revision Recommendations
        revision_recommendations = []
        for rc in sorted(revision_concepts, key=lambda x: x["score"]):
            c_name = rc["concept"]
            is_confirmed = c_name in confirmed_gaps
            urgency = "high" if rc["score"] <= 0.30 else "medium"
            reason = (
                f"Quiz performance on '{c_name}' indicates gaps (mastery: {rc['score_percentage']}%). Additional practice recommended."
                if is_confirmed else
                f"Concept '{c_name}' requires reinforcement (mastery: {rc['score_percentage']}%)."
            )
            revision_recommendations.append({
                "concept": c_name,
                "urgency": urgency,
                "current_mastery_percentage": rc["score_percentage"],
                "reason": reason,
                "suggested_action": "Take targeted practice quiz or review AI Explainer notes."
            })

        # 5. Quiz Performance Trends & Accuracy (strictly from valid QuizAttempt rows, scoped to course_ids if provided)
        from app.models.quiz import Quiz
        quiz_q = db.query(QuizAttempt).filter(QuizAttempt.student_id == student_id)
        if course_ids is not None:
            quiz_q = quiz_q.join(Quiz, QuizAttempt.quiz_id == Quiz.id).filter(Quiz.course_id.in_(course_ids))
        all_quiz_attempts = quiz_q.order_by(QuizAttempt.completed_at.asc()).all()
        evaluated_quiz_count = len(all_quiz_attempts)
        computed_avg_quiz = (
            round(sum(float(qa.score_percentage) for qa in all_quiz_attempts) / evaluated_quiz_count, 1)
            if evaluated_quiz_count > 0
            else None
        )
        quiz_attempts = all_quiz_attempts[-15:]
        
        quiz_trends = [
            {
                "attempt_id": qa.id,
                "score_percentage": round(float(qa.score_percentage), 1),
                "completed_at": qa.completed_at.isoformat() if qa.completed_at else None
            }
            for qa in quiz_attempts
        ]

        # 6. Overall Progress & Narrative Generation
        enrollments = db.query(Enrollment).filter(Enrollment.student_id == student_id).all()
        if course_ids is not None:
            enrollments = [e for e in enrollments if e.course_id in course_ids]
        total_courses = len(enrollments)
        avg_progress = round(sum(float(e.progress_percentage or 0.0) for e in enrollments) / total_courses, 1) if total_courses > 0 else 0.0

        # Construct evidence-grounded prose
        has_sufficient_evidence = len(mastery_map) > 0 or evaluated_quiz_count > 0
        if not has_sufficient_evidence:
            narrative = "Not enough learning data yet."
        elif course_ids is not None and len(mastery_map) == 0 and evaluated_quiz_count == 0:
            narrative = "Not enough learning data yet for your courses."
        else:
            narrative_parts = []
            if mastered_concepts:
                narrative_parts.append(f"Strong understanding demonstrated in {', '.join(mastered_concepts[:2])}.")
            if weak_concepts:
                narrative_parts.append(f"{', '.join(weak_concepts[:2]).title()} still requires additional practice.")
            elif learning_concepts:
                narrative_parts.append(f"Steady progress is being made on {', '.join(learning_concepts[:2])}.")
            elif computed_avg_quiz is not None:
                narrative_parts.append(f"Completed {evaluated_quiz_count} quiz attempt(s) with an average accuracy of {computed_avg_quiz}%.")
            narrative = " ".join(narrative_parts) if narrative_parts else "Keep exploring modules and completing quizzes to build your learning profile."

        return {
            "student_id": student_id,
            "overall_course_progress": avg_progress,
            "total_courses_enrolled": total_courses,
            "avg_quiz_score": computed_avg_quiz,
            "total_quizzes_completed": evaluated_quiz_count,
            "concept_mastery_breakdown": {
                "all_concepts": all_concept_items,
                "mastered": mastered_concepts,
                "in_progress": learning_concepts,
                "weak": weak_concepts
            },
            "observed_learning_preferences": observed_preferences,
            "learning_difficulties": {
                "confirmed_misunderstandings": confirmed_gaps,
                "observed_inquiry_topics": list(observed_difficulties_set)
            },
            "revision_recommendations": revision_recommendations,
            "quiz_performance_trends": quiz_trends,
            "recent_interventions": [
                {
                    "decision_type": al.decision_type,
                    "concept": al.concept,
                    "rationale": al.rationale,
                    "created_at": al.created_at.isoformat() if al.created_at else None
                }
                for al in adapt_logs[-5:]
            ],
            "narrative_summary": narrative
        }

    # ------------------------------------------------------------------
    @staticmethod
    def update_preferred_style(db: Session, student_id: int, style: str) -> None:
        """Update the student's preferred explanation style."""
        try:
            profile = LearningProfileService.get_or_create_profile(db, student_id)
            profile.preferred_explanation_style = style
            profile.updated_at = datetime.now(timezone.utc)
            db.commit()
        except Exception as e:
            logger.error("LearningProfileService.update_preferred_style error: %s", e)
            db.rollback()
