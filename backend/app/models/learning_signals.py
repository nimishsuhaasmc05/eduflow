"""
LEARNING SIGNAL MODELS  (Phase 3 – Part 3)
==========================================
Two new tables for fine-grained signal capture:

  learning_signal_events      – general learning events (video replay, comprehension, etc.)
  comprehension_feedback      – in-video "Got it / Confused / Show example" buttons
"""

from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, JSON
from app.core.database import Base


class LearningSignalEvent(Base):
    """
    Captures any discrete learning signal from the student during a session.
    signal_type examples:
      video_replay | video_completed | question_asked | quiz_submitted |
      comprehension_got_it | comprehension_confused | comprehension_example |
      video_paused | video_seeked
    """
    __tablename__ = "learning_signal_events"

    id           = Column(Integer, primary_key=True, index=True)
    student_id   = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id    = Column(Integer, ForeignKey("courses.id"), nullable=True)
    module_id    = Column(Integer, ForeignKey("course_modules.id"), nullable=True)

    signal_type  = Column(String(64), nullable=False, index=True)
    concept      = Column(String(256), nullable=True)      # associated concept if known
    payload      = Column(JSON, nullable=True)             # arbitrary extra data
    timestamp_seconds = Column(Float, nullable=True)       # video timestamp if applicable

    created_at   = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)


class ComprehensionFeedback(Base):
    """
    Explicit in-video comprehension check submitted by the student
    via the AI Tutor Sidebar comprehension buttons.
    feedback_type: "understood" | "confused" | "need_example" | "need_simpler"
    """
    __tablename__ = "comprehension_feedback"

    id           = Column(Integer, primary_key=True, index=True)
    student_id   = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    module_id    = Column(Integer, ForeignKey("course_modules.id"), nullable=True)
    course_id    = Column(Integer, ForeignKey("courses.id"), nullable=True)

    timestamp_seconds = Column(Float, nullable=True)       # video position
    feedback_type     = Column(String(32), nullable=False) # understood | confused | need_example | need_simpler
    concept           = Column(String(256), nullable=True)

    created_at   = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)


class AdaptiveDecisionLog(Base):
    """
    Records every adaptive decision made by the AdaptiveDecisionEngine.
    Enables teacher analytics and system self-improvement.
    """
    __tablename__ = "adaptive_decision_logs"

    id              = Column(Integer, primary_key=True, index=True)
    student_id      = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id       = Column(Integer, ForeignKey("courses.id"), nullable=True)
    module_id       = Column(Integer, ForeignKey("course_modules.id"), nullable=True)

    decision_type   = Column(String(64), nullable=False)   # simplify | give_example | ...
    concept         = Column(String(256), nullable=True)
    rationale       = Column(Text, nullable=True)
    signals_used    = Column(JSON, nullable=True)           # list of signal names
    confidence      = Column(Float, default=0.5)
    recommended_action = Column(Text, nullable=True)

    created_at      = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)
