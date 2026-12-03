from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, Boolean, JSON, Index
from app.core.database import Base


class AdaptivePracticeSession(Base):
    """
    Stores an interactive personalized practice session generated for a student
    targeting identified concept gaps, revision tasks, or difficulty tiers.
    """
    __tablename__ = "adaptive_practice_sessions"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    module_id = Column(Integer, ForeignKey("course_modules.id", ondelete="SET NULL"), nullable=True, index=True)
    concept = Column(String(255), nullable=True, index=True)
    difficulty = Column(String(32), default="Medium", nullable=False)  # "Easy", "Medium", "Hard"
    num_questions = Column(Integer, default=3, nullable=False)
    revision_task_id = Column(Integer, ForeignKey("adaptive_revision_tasks.id", ondelete="SET NULL"), nullable=True, index=True)

    status = Column(String(32), default="generated", nullable=False, index=True)  # "generated", "completed", "abandoned"
    score_percentage = Column(Float, nullable=True)
    correct_answers = Column(Integer, nullable=True)
    total_questions = Column(Integer, nullable=True)

    questions_data = Column(JSON, nullable=False, default=list)
    submitted_answers = Column(JSON, nullable=True)

    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    completed_at = Column(DateTime, nullable=True)

    __table_args__ = (
        Index("ix_practice_student_course", "student_id", "course_id"),
        Index("ix_practice_student_status", "student_id", "status"),
    )


class StudentQuestionHistory(Base):
    """
    Persistent question fingerprint ledger across server restarts and workers.
    Tracks questions previously attempted by each student to prevent redundant repeats
    while preserving ability to reassess later.
    """
    __tablename__ = "student_question_history"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    concept = Column(String(255), nullable=False, index=True)
    question_hash = Column(String(64), nullable=False, index=True)
    practice_session_id = Column(Integer, ForeignKey("adaptive_practice_sessions.id", ondelete="CASCADE"), nullable=True)

    is_correct = Column(Boolean, nullable=True)
    difficulty = Column(String(32), default="Medium", nullable=False)
    attempted_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        Index("ix_sqh_student_course_hash", "student_id", "course_id", "question_hash"),
        Index("ix_sqh_student_concept", "student_id", "concept"),
    )


class InterventionOutcomeEvaluation(Base):
    """
    Stores evidence-based evaluation of student learning progress before and after
    revision tasks, personalized practice sessions, or tutor interventions.
    """
    __tablename__ = "intervention_outcome_evaluations"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    concept = Column(String(255), nullable=False, index=True)
    intervention_type = Column(String(64), nullable=False)  # "revision_task", "adaptive_practice", "socratic_tutor"

    revision_task_id = Column(Integer, ForeignKey("adaptive_revision_tasks.id", ondelete="SET NULL"), nullable=True)
    practice_session_id = Column(Integer, ForeignKey("adaptive_practice_sessions.id", ondelete="SET NULL"), nullable=True)

    pre_score = Column(Float, nullable=True)
    post_score = Column(Float, nullable=True)
    score_delta = Column(Float, nullable=True)
    pre_mastery = Column(Float, nullable=True)
    post_mastery = Column(Float, nullable=True)
    mastery_delta = Column(Float, nullable=True)
    attempts_count = Column(Integer, default=1, nullable=False)
    target_met = Column(Boolean, default=False, nullable=False)
    outcome_summary = Column(Text, nullable=False)

    evaluated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        Index("ix_ioe_student_concept", "student_id", "concept"),
    )
