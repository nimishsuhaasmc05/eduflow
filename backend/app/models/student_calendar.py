"""Student personal calendar event model."""
from datetime import datetime, timezone
from sqlalchemy import Column, Date, DateTime, ForeignKey, Index, Integer, String
from app.core.database import Base


class StudentCalendarEvent(Base):
    """Stores personal calendar events and reminder acknowledgement state for a student."""

    __tablename__ = "student_calendar_events"
    __table_args__ = (
        Index("ix_student_calendar_events_student_date", "student_id", "event_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title = Column(String(120), nullable=False)
    event_date = Column(Date, nullable=False, index=True)
    event_time = Column(String(5), nullable=False)
    description = Column(String(500), nullable=True)
    reminded_at = Column(DateTime, nullable=True, index=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(
        DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
