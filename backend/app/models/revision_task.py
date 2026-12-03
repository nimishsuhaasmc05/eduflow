from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, Boolean, Index
from app.core.database import Base


class AdaptiveRevisionTask(Base):
    """
    Tracks an individual concept revision activity scheduled for a student.
    Implements intelligent spaced repetition lifecycle from recommendation
    to completion and reassessment.
    """
    __tablename__ = "adaptive_revision_tasks"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True)
    concept = Column(String(255), nullable=False, index=True)
    module_id = Column(Integer, ForeignKey("course_modules.id", ondelete="SET NULL"), nullable=True, index=True)

    priority = Column(String(32), default="medium", nullable=False)  # "low", "medium", "high", "urgent"
    scheduled_date = Column(DateTime, nullable=False, index=True)
    status = Column(String(32), default="pending", nullable=False, index=True)  # "pending", "in_progress", "completed", "overdue", "cancelled"
    sequence_number = Column(Integer, default=1, nullable=False)  # 1 (1 day), 2 (3 days), 3 (7 days)

    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    completed_at = Column(DateTime, nullable=True)

    # Reassessment integration
    reassessment_quiz_id = Column(Integer, ForeignKey("quizzes.id", ondelete="SET NULL"), nullable=True)
    reassessment_required = Column(Boolean, default=True, nullable=False)
    reassessment_score = Column(Float, nullable=True)
    reassessment_completed_at = Column(DateTime, nullable=True)

    # Pedagogical context
    reason = Column(Text, nullable=True)
    suggested_activity = Column(Text, nullable=True)

    __table_args__ = (
        Index("ix_revision_student_course_concept", "student_id", "course_id", "concept"),
        Index("ix_revision_status_scheduled", "status", "scheduled_date"),
    )
