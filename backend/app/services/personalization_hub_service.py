"""
PERSONALIZATION HUB SERVICE (Phase 5, Stage 4)
================================================
Aggregates the complete personalized learning experience for students:
1. Unified Recommendations (deduplicated across prerequisites, revisions, practice, and paths)
2. Prerequisite-grounded Learning Paths
3. Spaced Revision Planner & Tasks
4. Personalized AI Practice & History
5. Intervention Outcome Evaluations
6. Learner Profile Digital Twin Summary

Strictly reuses existing Stage 1-3 services. Performs zero DB mutations on read.
"""

import logging
from typing import Any, Dict, List, Optional, Set
from sqlalchemy.orm import Session

from app.models.course import Course, Enrollment, Module
from app.models.revision_task import AdaptiveRevisionTask
from app.models.practice import AdaptivePracticeSession
from app.models.learner_profile import LearnerProfile
from app.models.learning_signals import AdaptiveDecisionLog
from app.services.learning_path_service import LearningPathService
from app.services.spaced_revision_service import SpacedRevisionService, PRIORITY_ORDER
from app.services.adaptive_practice_service import AdaptivePracticeService
from app.services.intervention_outcome_service import InterventionOutcomeService
from app.services.learning_profile_service import (
    LearningProfileService,
    MASTERY_STRONG_THRESHOLD,
    MASTERY_WEAK_THRESHOLD
)

logger = logging.getLogger(__name__)


class PersonalizationHubService:
    """
    Coordinates and assembles the student Personalization Hub view.
    """

    @staticmethod
    def build_unified_recommendations(
        db: Session,
        student_id: int,
        course_id: Optional[int],
        learning_path_data: Optional[Dict[str, Any]],
        revision_plan_data: Optional[Dict[str, Any]],
        profile_summary: Dict[str, Any]
    ) -> List[Dict[str, Any]]:
        """
        Synthesizes a prioritized, non-duplicative recommendation list from:
        - Overdue/pending revision tasks
        - Blocked prerequisite modules needing remediation
        - Identified weak concepts needing practice
        - Next sequential recommended lessons
        - Advanced enrichment for mastered concepts
        """
        recommendations: List[Dict[str, Any]] = []
        handled_concepts: Set[str] = set()
        handled_modules: Set[int] = set()

        tasks = (revision_plan_data.get("tasks", []) if revision_plan_data else [])

        # 1. Overdue Revision Tasks (Priority: Urgent)
        for t in tasks:
            c_name = t.get("concept", "").strip().lower()
            if t.get("status") == "overdue":
                handled_concepts.add(c_name)
                recommendations.append({
                    "id": f"rev_overdue_{t.get('id')}",
                    "type": "revision_task",
                    "title": f"Overdue Revision: {t.get('concept')}",
                    "concept": t.get("concept"),
                    "course_id": t.get("course_id"),
                    "module_id": t.get("module_id"),
                    "priority": "urgent",
                    "reason": f"Scheduled spaced review is overdue. {t.get('reason') or ''}".strip(),
                    "suggested_action": "start_revision",
                    "action_label": "Start Revision Task",
                    "target_id": t.get("id")
                })

        # 2. Blocked Prerequisite Modules (Priority: High)
        path_items = learning_path_data.get("learning_path", []) if learning_path_data else []
        for b in path_items:
            if b.get("status") == "blocked":
                mod_id = b.get("module_id")
                handled_modules.add(mod_id)
                unmet = b.get("unmet_prerequisites", []) or b.get("missing_prerequisites", [])
                unmet_desc = ", ".join(u.get("prerequisite_concept", "") for u in unmet)
                primary_unmet = unmet[0].get("prerequisite_concept") if unmet else None
                c_norm = (primary_unmet or "").strip().lower()
                if c_norm and c_norm in handled_concepts:
                    # Prerequisite concept is already being handled (e.g. by urgent revision task)
                    continue
                if c_norm:
                    handled_concepts.add(c_norm)
                recommendations.append({
                    "id": f"path_blocked_{mod_id}",
                    "type": "learning_path",
                    "title": f"Prerequisite Blocker: {b.get('title')}",
                    "concept": primary_unmet,
                    "course_id": learning_path_data.get("course_id"),
                    "module_id": mod_id,
                    "priority": "high",
                    "reason": f"Module is blocked until prerequisite mastery is achieved ({unmet_desc}).",
                    "suggested_action": "review_prerequisite",
                    "action_label": "Review Prerequisites First",
                    "target_id": unmet[0].get("prerequisite_module_id") if unmet else mod_id
                })

        # 3. Weak Concepts from Profile without active revision task (Priority: High)
        concept_mastery = profile_summary.get("concept_mastery", {})
        weak_topics = profile_summary.get("weak_topics", [])
        for w in weak_topics:
            w_norm = w.strip().lower()
            if w_norm not in handled_concepts:
                handled_concepts.add(w_norm)
                score_pct = concept_mastery.get(w, 35)
                recommendations.append({
                    "id": f"practice_weak_{w_norm}",
                    "type": "adaptive_practice",
                    "title": f"Practice Needed: {w.title()}",
                    "concept": w,
                    "course_id": course_id,
                    "module_id": None,
                    "priority": "high",
                    "reason": f"Current mastery is at {score_pct}%. Targeted practice is recommended to close this knowledge gap.",
                    "suggested_action": "generate_practice",
                    "action_label": "Launch Adaptive Practice",
                    "target_id": None
                })

        # 4. Due Pending Revision Tasks (Priority: Medium)
        for t in tasks:
            c_name = t.get("concept", "").strip().lower()
            if t.get("status") in ["pending", "in_progress"] and c_name not in handled_concepts:
                handled_concepts.add(c_name)
                recommendations.append({
                    "id": f"rev_pending_{t.get('id')}",
                    "type": "revision_task",
                    "title": f"Revision Review: {t.get('concept')}",
                    "concept": t.get("concept"),
                    "course_id": t.get("course_id"),
                    "module_id": t.get("module_id"),
                    "priority": t.get("priority", "medium"),
                    "reason": t.get("reason") or "Scheduled spaced reinforcement review.",
                    "suggested_action": "start_revision" if t.get("status") == "pending" else "complete_revision",
                    "action_label": "Resume Revision" if t.get("status") == "in_progress" else "Start Revision",
                    "target_id": t.get("id")
                })

        # 5. Ready Next Lesson from Learning Path (Priority: Medium)
        rec_mod = learning_path_data.get("recommended_next_module") if learning_path_data else None
        if rec_mod and rec_mod.get("module_id"):
            rec_mod_id = rec_mod.get("module_id")
            if rec_mod_id not in handled_modules:
                handled_modules.add(rec_mod_id)
                recommendations.append({
                    "id": f"path_next_{rec_mod_id}",
                    "type": "learning_path",
                    "title": f"Next Lesson: {rec_mod.get('title')}",
                    "concept": (rec_mod.get("concepts") or [None])[0] if rec_mod.get("concepts") else None,
                    "course_id": learning_path_data.get("course_id"),
                    "module_id": rec_mod_id,
                    "priority": "medium",
                    "reason": rec_mod.get("rationale") or "Ready to learn based on current mastery and course progression.",
                    "suggested_action": "resume_module",
                    "action_label": "Start Lesson",
                    "target_id": rec_mod_id
                })

        # 6. Mastered Concept Enrichment (Priority: Low)
        strong_topics = profile_summary.get("strong_topics", [])
        for s in strong_topics[:2]:
            s_norm = s.strip().lower()
            if s_norm not in handled_concepts:
                handled_concepts.add(s_norm)
                recommendations.append({
                    "id": f"enrichment_{s_norm}",
                    "type": "enrichment",
                    "title": f"Challenge Practice: {s.title()}",
                    "concept": s,
                    "course_id": course_id,
                    "module_id": None,
                    "priority": "low",
                    "reason": f"You have mastered {s}. Optional hard-tier challenge questions are available.",
                    "suggested_action": "generate_practice",
                    "action_label": "Take Hard Challenge",
                    "target_id": None
                })

        # Sort recommendations by priority order: urgent -> high -> medium -> low
        priority_rank = {"urgent": 1, "high": 2, "medium": 3, "low": 4}
        recommendations.sort(key=lambda r: priority_rank.get(r["priority"], 9))

        return recommendations

    @staticmethod
    def get_personalization_hub_data(
        db: Session,
        student_id: int,
        course_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Assembles all personalized learning data in a single coordinated structure.
        """
        # Fetch enrolled courses (deduplicated by course_id in case legacy duplicate enrollments exist)
        enrollments = db.query(Enrollment).filter(Enrollment.student_id == student_id).all()
        deduped_enrollments: Dict[int, Enrollment] = {}
        for enr in enrollments:
            existing = deduped_enrollments.get(enr.course_id)
            if existing is None or (enr.progress_percentage or 0.0) >= (existing.progress_percentage or 0.0):
                deduped_enrollments[enr.course_id] = enr

        enrolled_course_ids = list(deduped_enrollments.keys())

        course_list = []
        for enr in deduped_enrollments.values():
            c = db.query(Course).filter(Course.id == enr.course_id).first()
            if c:
                course_list.append({
                    "id": c.id,
                    "title": c.title,
                    "description": c.description,
                    "progress_percentage": enr.progress_percentage
                })

        # Select primary course if not specified
        primary_course_id = course_id
        if not primary_course_id and enrolled_course_ids:
            primary_course_id = enrolled_course_ids[0]

        # 1. Learning Path
        learning_path_data = None
        if primary_course_id:
            try:
                learning_path_data = LearningPathService.generate_learning_path(
                    db=db,
                    student_id=student_id,
                    course_id=primary_course_id
                )
            except Exception as e:
                logger.warning("Error generating learning path for hub: %s", e)

        # 2. Revision Plan
        revision_plan_data = SpacedRevisionService.get_revision_plan(
            db=db,
            student_id=student_id,
            course_id=primary_course_id
        )

        # 3. Practice History
        practice_history = AdaptivePracticeService.get_practice_history(
            db=db,
            student_id=student_id,
            course_id=primary_course_id
        )

        # 4. Intervention Outcomes
        intervention_outcomes = InterventionOutcomeService.get_student_intervention_outcomes(
            db=db,
            student_id=student_id,
            course_id=primary_course_id
        )

        # 5. Learner Profile Summary
        profile_summary = LearningProfileService.get_student_summary(db=db, student_id=student_id)

        # 6. Unified Prioritized Recommendations
        unified_recommendations = PersonalizationHubService.build_unified_recommendations(
            db=db,
            student_id=student_id,
            course_id=primary_course_id,
            learning_path_data=learning_path_data,
            revision_plan_data=revision_plan_data,
            profile_summary=profile_summary
        )

        return {
            "student_id": student_id,
            "selected_course_id": primary_course_id,
            "enrolled_courses": course_list,
            "unified_recommendations": unified_recommendations,
            "learning_path": learning_path_data,
            "revision_plan": revision_plan_data,
            "practice_history": practice_history,
            "intervention_outcomes": intervention_outcomes,
            "learner_profile": profile_summary
        }
