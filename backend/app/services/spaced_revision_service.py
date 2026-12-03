"""
SPACED REVISION SERVICE (Phase 5, Stage 2)
===========================================
Intelligent revision planner and lifecycle manager.
Schedules spaced revision activities based on actual learning evidence,
tracks tasks through recommendation -> start -> completion -> reassessment,
and prevents duplicate active tasks.

Schedule Intervals:
  - Sequence 1: 1 day
  - Sequence 2: 3 days
  - Sequence 3: 7 days
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session
from sqlalchemy import and_, or_

from app.models.revision_task import AdaptiveRevisionTask
from app.models.course import Course, Module, Enrollment
from app.models.learner_profile import LearnerProfile
from app.models.learning_signals import LearningSignalEvent, ComprehensionFeedback, AdaptiveDecisionLog
from app.services.learning_profile_service import (
    LearningProfileService,
    MASTERY_STRONG_THRESHOLD,
    MASTERY_WEAK_THRESHOLD
)

logger = logging.getLogger(__name__)

# Configurable spaced repetition intervals in days
REVISION_INTERVALS_DAYS = {
    1: 1,
    2: 3,
    3: 7,
}
DEFAULT_EXTENDED_INTERVAL_DAYS = 7

ACTIVE_STATUSES = ["pending", "in_progress", "overdue"]
PRIORITY_ORDER = {"urgent": 4, "high": 3, "medium": 2, "low": 1}


def _as_utc(dt: datetime) -> datetime:
    """Normalize a naive (SQLite) or aware datetime to UTC-aware."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class SpacedRevisionService:
    """
    Manages the lifecycle of adaptive revision tasks.
    """

    @staticmethod
    def get_interval_for_sequence(sequence_number: int) -> int:
        return REVISION_INTERVALS_DAYS.get(sequence_number, DEFAULT_EXTENDED_INTERVAL_DAYS)

    @staticmethod
    def get_active_task(
        db: Session,
        student_id: int,
        course_id: int,
        concept: str
    ) -> Optional[AdaptiveRevisionTask]:
        """
        Returns any currently active revision task for this student, course, and concept.
        """
        concept_norm = concept.strip().lower()
        return db.query(AdaptiveRevisionTask).filter(
            AdaptiveRevisionTask.student_id == student_id,
            AdaptiveRevisionTask.course_id == course_id,
            AdaptiveRevisionTask.concept.ilike(concept_norm),
            AdaptiveRevisionTask.status.in_(ACTIVE_STATUSES)
        ).first()

    @staticmethod
    def update_overdue_tasks(
        db: Session,
        student_id: Optional[int] = None,
        course_id: Optional[int] = None
    ) -> int:
        """
        Marks pending or in_progress tasks past their scheduled_date as overdue.
        """
        now = datetime.now(timezone.utc)
        query = db.query(AdaptiveRevisionTask).filter(
            AdaptiveRevisionTask.status.in_(["pending", "in_progress"]),
            AdaptiveRevisionTask.scheduled_date < now
        )
        if student_id is not None:
            query = query.filter(AdaptiveRevisionTask.student_id == student_id)
        if course_id is not None:
            query = query.filter(AdaptiveRevisionTask.course_id == course_id)

        overdue_tasks = query.all()
        updated_count = 0
        for task in overdue_tasks:
            task.status = "overdue"
            updated_count += 1

        if updated_count > 0:
            try:
                db.commit()
            except Exception as e:
                logger.error("Error updating overdue tasks: %s", e)
                db.rollback()
        return updated_count

    @staticmethod
    def evaluate_concept_priority_and_reason(
        db: Session,
        student_id: int,
        course_id: int,
        concept: str,
        current_mastery: float
    ) -> Dict[str, Any]:
        """
        Calculates priority and explanatory reason based on learning evidence.
        Considers mastery, explicit comprehension feedback, and recent quiz scores.
        NOTE: Video replays or questions alone NEVER lower mastery or cause high priority.
        """
        concept_norm = concept.strip().lower()

        # Check explicit comprehension confusion
        confused_feedbacks = db.query(ComprehensionFeedback).filter(
            ComprehensionFeedback.student_id == student_id,
            ComprehensionFeedback.course_id == course_id,
            ComprehensionFeedback.concept.ilike(concept_norm),
            ComprehensionFeedback.feedback_type.in_(["confused", "need_simpler", "need_example"])
        ).count()

        # Priority calculation
        priority = "medium"
        reason_parts = []

        if current_mastery <= 0.25:
            priority = "high"
            reason_parts.append(f"Critical knowledge gap detected (mastery {int(current_mastery * 100)}%)")
        elif current_mastery <= MASTERY_WEAK_THRESHOLD:
            priority = "medium"
            reason_parts.append(f"Concept mastery is below proficiency threshold ({int(current_mastery * 100)}%)")

        if confused_feedbacks > 0:
            # Explicit confusion escalates priority
            if priority == "high" or confused_feedbacks >= 2:
                priority = "urgent"
            else:
                priority = "high"
            reason_parts.append(f"{confused_feedbacks} explicit confusion feedback signal(s) recorded")

        if not reason_parts:
            reason_parts.append(f"Spaced reinforcement scheduled to maintain retention (mastery {int(current_mastery * 100)}%)")

        reason = ". ".join(reason_parts) + "."
        suggested_activity = f"Review lesson material on '{concept}' and complete adaptive knowledge check."

        return {
            "priority": priority,
            "reason": reason,
            "suggested_activity": suggested_activity
        }

    @staticmethod
    def schedule_revision_task(
        db: Session,
        student_id: int,
        course_id: int,
        concept: str,
        module_id: Optional[int] = None,
        sequence_number: int = 1,
        force_reschedule: bool = False
    ) -> Optional[AdaptiveRevisionTask]:
        """
        Schedules a revision task for a student if the concept warrants revision.
        - Prevents duplicate active tasks.
        - Mastered concepts (>= 0.75) are NOT scheduled for unnecessary revisions.
        - Video replays or questions alone never mark concepts as weak.
        """
        concept_clean = concept.strip()
        concept_norm = concept_clean.lower()

        # 1. Check existing active task
        existing_active = SpacedRevisionService.get_active_task(db, student_id, course_id, concept_clean)
        if existing_active and not force_reschedule:
            logger.info("Active revision task already exists for student %s on concept '%s'", student_id, concept_clean)
            return existing_active

        # 2. Check concept mastery
        profile = LearningProfileService.get_or_create_profile(db, student_id)
        mastery_map = profile.concept_mastery or {}
        entry = mastery_map.get(concept_norm, {})
        current_mastery = float(entry.get("score", 0.5))

        # Do not schedule unnecessary revision if concept is mastered and no explicit confusion
        if current_mastery >= MASTERY_STRONG_THRESHOLD:
            confused_count = db.query(ComprehensionFeedback).filter(
                ComprehensionFeedback.student_id == student_id,
                ComprehensionFeedback.course_id == course_id,
                ComprehensionFeedback.concept.ilike(concept_norm),
                ComprehensionFeedback.feedback_type.in_(["confused", "need_simpler"])
            ).count()
            if confused_count == 0:
                logger.info("Concept '%s' is mastered (%s); skipping unnecessary revision", concept_clean, current_mastery)
                return None

        # 3. Calculate interval and schedule date
        interval_days = SpacedRevisionService.get_interval_for_sequence(sequence_number)
        scheduled_date = datetime.now(timezone.utc) + timedelta(days=interval_days)

        # 4. Evaluate priority and pedagogical rationale
        eval_meta = SpacedRevisionService.evaluate_concept_priority_and_reason(
            db=db,
            student_id=student_id,
            course_id=course_id,
            concept=concept_clean,
            current_mastery=current_mastery
        )

        task = AdaptiveRevisionTask(
            student_id=student_id,
            course_id=course_id,
            concept=concept_clean,
            module_id=module_id,
            priority=eval_meta["priority"],
            scheduled_date=scheduled_date,
            status="pending",
            sequence_number=sequence_number,
            created_at=datetime.now(timezone.utc),
            reassessment_required=True,
            reason=eval_meta["reason"],
            suggested_activity=eval_meta["suggested_activity"]
        )
        db.add(task)

        # Log decision
        try:
            decision_log = AdaptiveDecisionLog(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                decision_type="schedule_revision",
                concept=concept_clean,
                rationale=eval_meta["reason"],
                confidence=0.85,
                recommended_action=eval_meta["suggested_activity"]
            )
            db.add(decision_log)
            db.commit()
            db.refresh(task)
        except Exception as e:
            logger.error("Failed to commit scheduled revision task: %s", e)
            db.rollback()
            raise

        return task

    @staticmethod
    def start_revision_task(
        db: Session,
        task_id: int,
        student_id: int
    ) -> AdaptiveRevisionTask:
        """
        Transitions a revision task to 'in_progress'. Validates student ownership.
        """
        task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        if not task:
            raise ValueError("Revision task not found.")
        if task.student_id != student_id:
            raise PermissionError("Access denied: You do not own this revision task.")
        if task.status in ["completed", "cancelled"]:
            raise ValueError(f"Cannot start a task with status '{task.status}'.")

        task.status = "in_progress"
        db.commit()
        db.refresh(task)
        return task

    @staticmethod
    def complete_revision_task(
        db: Session,
        task_id: int,
        student_id: int
    ) -> AdaptiveRevisionTask:
        """
        Completes the learning phase of a revision task.
        IMPORTANT: This operation DOES NOT automatically increase mastery.
        Mastery updates must only occur upon valid reassessment or explicit evidence.
        """
        task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        if not task:
            raise ValueError("Revision task not found.")
        if task.student_id != student_id:
            raise PermissionError("Access denied: You do not own this revision task.")

        task.status = "completed"
        task.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(task)
        return task

    @staticmethod
    def cancel_revision_task(
        db: Session,
        task_id: int,
        student_id: int
    ) -> AdaptiveRevisionTask:
        """
        Cancels a revision task. Cancelled tasks no longer count as active.
        """
        task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        if not task:
            raise ValueError("Revision task not found.")
        if task.student_id != student_id:
            raise PermissionError("Access denied: You do not own this revision task.")

        task.status = "cancelled"
        db.commit()
        db.refresh(task)
        return task

    @staticmethod
    def record_reassessment_result(
        db: Session,
        task_id: int,
        student_id: int,
        score_percentage: float,
        quiz_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Records the reassessment outcome for a revision task:
        1. Associates score and timestamp with the task.
        2. Updates mastery strictly through LearningProfileService using valid assessment evidence.
        3. Schedules the next revision sequence if mastery remains deficient, or updates schedule.
        """
        task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        if not task:
            raise ValueError("Revision task not found.")
        if task.student_id != student_id:
            raise PermissionError("Access denied: You do not own this revision task.")

        # Update task fields
        task.reassessment_score = round(float(score_percentage), 2)
        task.reassessment_completed_at = datetime.now(timezone.utc)
        if quiz_id:
            task.reassessment_quiz_id = quiz_id
        if task.status != "completed":
            task.status = "completed"
            task.completed_at = datetime.now(timezone.utc)

        # Update mastery through LearningProfileService
        concept = task.concept
        if score_percentage >= 70.0:
            evidence_type = "quiz_correct"
        elif score_percentage >= 50.0:
            evidence_type = "quiz_partial"
        else:
            evidence_type = "quiz_wrong"

        updated_mastery = LearningProfileService.update_concept_mastery(
            db=db,
            student_id=student_id,
            concept=concept,
            evidence_type=evidence_type
        )

        db.commit()
        db.refresh(task)

        # Check next revision requirement based on reassessment score and updated mastery
        new_score = float(updated_mastery.get("score", 0.5))
        next_task = None

        if score_percentage < 75.0 or new_score < MASTERY_STRONG_THRESHOLD:
            # Deficient: schedule next revision sequence with high priority
            next_seq = task.sequence_number + 1
            next_task = SpacedRevisionService.schedule_revision_task(
                db=db,
                student_id=student_id,
                course_id=task.course_id,
                concept=task.concept,
                module_id=task.module_id,
                sequence_number=next_seq,
                force_reschedule=True
            )
        else:
            # Passed / Mastered: schedule next maintenance interval if sequence is early
            if task.sequence_number < 3:
                next_seq = task.sequence_number + 1
                next_task = SpacedRevisionService.schedule_revision_task(
                    db=db,
                    student_id=student_id,
                    course_id=task.course_id,
                    concept=task.concept,
                    module_id=task.module_id,
                    sequence_number=next_seq,
                    force_reschedule=True
                )
                if next_task:
                    next_task.priority = "low"
                    next_task.reason = f"Concept mastered ({int(new_score * 100)}%). Spaced retention check scheduled."
                    db.commit()

        return {
            "task_id": task.id,
            "status": task.status,
            "reassessment_score": task.reassessment_score,
            "concept": task.concept,
            "updated_mastery": updated_mastery,
            "next_revision_scheduled": next_task is not None,
            "next_revision_task_id": next_task.id if next_task else None
        }

    @staticmethod
    def get_revision_plan(
        db: Session,
        student_id: int,
        course_id: Optional[int] = None,
        status_filter: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Retrieves the student's complete revision plan.
        Read-only query: does NOT mutate database state on GET.
        Dynamically calculates overdue status in memory without database writes.
        """
        now = datetime.now(timezone.utc)

        # Query all existing tasks for this student
        query = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.student_id == student_id)
        if course_id is not None:
            query = query.filter(AdaptiveRevisionTask.course_id == course_id)

        all_tasks = query.all()

        # Evaluate effective status dynamically without mutating database records
        def get_effective_status(t: AdaptiveRevisionTask) -> str:
            if t.status in ["pending", "in_progress"] and _as_utc(t.scheduled_date) < now:
                return "overdue"
            return t.status

        # Filter by status if filter requested
        if status_filter:
            all_tasks = [t for t in all_tasks if get_effective_status(t) == status_filter]

        # Sort tasks: status (overdue first, in_progress, pending, completed, cancelled), then priority, then date
        status_rank = {"overdue": 1, "in_progress": 2, "pending": 3, "completed": 4, "cancelled": 5}
        sorted_tasks = sorted(
            all_tasks,
            key=lambda t: (
                status_rank.get(get_effective_status(t), 9),
                -PRIORITY_ORDER.get(t.priority, 0),
                t.scheduled_date
            )
        )

        # Enrich with course titles and module titles
        course_cache: Dict[int, str] = {}
        module_cache: Dict[int, str] = {}
        task_dtos = []
        overdue_cnt = 0
        pending_cnt = 0
        in_progress_cnt = 0
        completed_cnt = 0

        for t in sorted_tasks:
            eff_status = get_effective_status(t)
            if eff_status == "overdue":
                overdue_cnt += 1
            elif eff_status == "pending":
                pending_cnt += 1
            elif eff_status == "in_progress":
                in_progress_cnt += 1
            elif eff_status == "completed":
                completed_cnt += 1

            if t.course_id not in course_cache:
                c = db.query(Course).filter(Course.id == t.course_id).first()
                course_cache[t.course_id] = c.title if c else f"Course #{t.course_id}"
            c_title = course_cache[t.course_id]

            m_title = None
            if t.module_id:
                if t.module_id not in module_cache:
                    m = db.query(Module).filter(Module.id == t.module_id).first()
                    module_cache[t.module_id] = m.title if m else f"Module #{t.module_id}"
                m_title = module_cache[t.module_id]

            task_dtos.append({
                "id": t.id,
                "student_id": t.student_id,
                "course_id": t.course_id,
                "course_title": c_title,
                "concept": t.concept,
                "module_id": t.module_id,
                "module_title": m_title,
                "priority": t.priority,
                "scheduled_date": t.scheduled_date,
                "status": eff_status,
                "sequence_number": t.sequence_number,
                "created_at": t.created_at,
                "completed_at": t.completed_at,
                "reason": t.reason,
                "suggested_activity": t.suggested_activity,
                "reassessment_required": t.reassessment_required,
                "reassessment_quiz_id": t.reassessment_quiz_id,
                "reassessment_score": t.reassessment_score,
                "reassessment_completed_at": t.reassessment_completed_at,
            })

        summary = (
            f"Active revision plan: {overdue_cnt} overdue, {in_progress_cnt} in progress, "
            f"{pending_cnt} pending, {completed_cnt} completed."
        )

        return {
            "student_id": student_id,
            "total_tasks": len(sorted_tasks),
            "overdue_count": overdue_cnt,
            "pending_count": pending_cnt,
            "in_progress_count": in_progress_cnt,
            "completed_count": completed_cnt,
            "tasks": task_dtos,
            "summary": summary
        }
