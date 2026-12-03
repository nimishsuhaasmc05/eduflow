from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, Boolean, JSON
from app.core.database import Base

class Quiz(Base):
    __tablename__ = "quizzes"

    id = Column(Integer, primary_key=True, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False)
    module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=True)
    title = Column(String, nullable=False)
    target_affect_state = Column(String, default="CONFUSION")  # Generated dynamically in response to confusion/boredom
    is_final_assessment = Column(Boolean, default=False, nullable=False)
    passing_score_percentage = Column(Float, default=70.0, nullable=False)
    max_retakes = Column(Integer, nullable=True)  # None = unlimited retakes
    time_limit_minutes = Column(Integer, nullable=True)
    proctoring_required = Column(Boolean, default=False, server_default="false", nullable=False)
    config_version = Column(Integer, default=1, server_default="1", nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class QuizQuestion(Base):
    __tablename__ = "quiz_questions"

    id = Column(Integer, primary_key=True, index=True)
    quiz_id = Column(Integer, ForeignKey("quizzes.id"), nullable=False)
    question_text = Column(Text, nullable=False)
    options = Column(JSON, nullable=False)  # List of strings e.g. ["Option A", "Option B", ...]
    correct_option_index = Column(Integer, nullable=False)
    explanation = Column(Text, nullable=False)
    difficulty_level = Column(String, default="Medium")

class QuizAttempt(Base):
    __tablename__ = "quiz_attempts"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    quiz_id = Column(Integer, ForeignKey("quizzes.id"), nullable=False)
    score_percentage = Column(Float, nullable=False)
    total_questions = Column(Integer, default=5)
    correct_answers = Column(Integer, default=5)
    affective_state_before = Column(String, nullable=True)
    affective_state_after = Column(String, nullable=True)
    is_final_assessment = Column(Boolean, default=False, nullable=False)
    status = Column(String, default="submitted", server_default="submitted", nullable=False)  # in_progress, submitted, abandoned
    started_at = Column(DateTime, nullable=True)
    proctoring_consent_at = Column(DateTime, nullable=True)
    proctoring_technical_status = Column(String, nullable=True)
    quiz_config_version = Column(Integer, nullable=True)
    abandon_reason = Column(String, nullable=True)
    retry_approval_id = Column(Integer, ForeignKey("proctoring_retry_approvals.id"), nullable=True, unique=True)
    completed_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=True)


class ProctoringRetryApproval(Base):
    __tablename__ = "proctoring_retry_approvals"

    id = Column(Integer, primary_key=True, index=True)
    approval_token = Column(String, unique=True, nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False, index=True)
    quiz_id = Column(Integer, ForeignKey("quizzes.id"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    reason = Column(Text, nullable=True)
    status = Column(String, default="AVAILABLE", server_default="AVAILABLE", nullable=False)  # AVAILABLE, CONSUMED
    consumed_by_attempt_id = Column(Integer, ForeignKey("quiz_attempts.id"), nullable=True, unique=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    consumed_at = Column(DateTime, nullable=True)


class ProctoringEvent(Base):
    __tablename__ = "proctoring_events"

    id = Column(Integer, primary_key=True, index=True)
    attempt_id = Column(Integer, ForeignKey("quiz_attempts.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False, index=True)
    event_type = Column(String, nullable=False, index=True)
    event_timestamp = Column(DateTime, nullable=False)
    duration_seconds = Column(Float, nullable=True)
    event_count = Column(Integer, default=1, nullable=False)
    technical_status = Column(String, default="OK", nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
