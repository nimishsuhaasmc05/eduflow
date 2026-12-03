"""Database persistence model for optional, non-blocking Adaptive AI Check-In sessions."""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, Float, String, DateTime, ForeignKey, JSON, Index, text
from app.core.database import Base


VALID_CHECKIN_TRANSITIONS = {
    "OFFERED": {"ACCEPTED", "DISMISSED", "EXPIRED"},
    "ACCEPTED": {"COMPLETED", "EXPIRED"},
    "DISMISSED": set(),
    "COMPLETED": set(),
    "EXPIRED": set(),
}

ACTIVE_CHECKIN_STATUSES = ("OFFERED", "ACCEPTED")


class AdaptiveCheckinSession(Base):
    """Tracks isolated 3-question adaptive check-in lifecycle without touching QuizAttempt."""

    __tablename__ = "adaptive_checkin_sessions"

    id = Column(Integer, primary_key=True, index=True)
    session_uuid = Column(String(64), unique=True, nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False, index=True)
    module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=False, index=True)

    status = Column(String(24), nullable=False, default="OFFERED", index=True)
    confidence = Column(Float, nullable=False, default=0.0)
    evidence_summary = Column(JSON, nullable=False, default=dict)

    questions_json = Column(JSON, nullable=True)
    responses_json = Column(JSON, nullable=True)
    score_percentage = Column(Float, nullable=True)

    offered_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    responded_at = Column(DateTime, nullable=True)
    expires_at = Column(DateTime, nullable=True)
    cooldown_until = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)

    __table_args__ = (
        Index(
            "uq_adaptive_checkin_active_student_course",
            "student_id",
            "course_id",
            unique=True,
            postgresql_where=text("status IN ('OFFERED', 'ACCEPTED')"),
            sqlite_where=text("status IN ('OFFERED', 'ACCEPTED')"),
        ),
        Index(
            "ix_adaptive_checkin_cooldown",
            "student_id",
            "course_id",
            "module_id",
            "cooldown_until",
        ),
    )

    def can_transition_to(self, next_status: str) -> bool:
        return next_status in VALID_CHECKIN_TRANSITIONS.get(self.status, set())
