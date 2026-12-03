from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, JSON
from app.core.database import Base

class AIGeneratedVideo(Base):
    """
    Stores AI-generated educational video lessons, including storyboard scenes,
    visual layout specifications, narration scripts, knowledge-checks, and video assembly artifacts.
    """
    __tablename__ = "ai_generated_videos"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=True, index=True)
    module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=True, index=True)
    
    title = Column(String, nullable=False)
    topic = Column(String, nullable=False)
    subject = Column(String, default="Computer Science")
    difficulty = Column(String, default="Intermediate")  # Beginner, Intermediate, Advanced
    description = Column(Text, nullable=True)
    summary = Column(Text, nullable=True)
    
    learning_objectives = Column(JSON, nullable=True)     # List[str]
    target_duration_seconds = Column(Integer, default=60)
    
    # AI Script & Storyboard
    script_text = Column(Text, nullable=True)             # Full written script with intro, concepts, summary
    scenes = Column(JSON, nullable=False)                 # List of structured scene dictionaries
    knowledge_checks = Column(JSON, nullable=True)        # Multiple-choice comprehension questions
    
    # Assembled Media
    video_url = Column(String, nullable=True)             # File path or URL to assembled MP4
    subtitles_vtt = Column(Text, nullable=True)           # WebVTT subtitle track
    
    total_duration_seconds = Column(Integer, default=60)
    status = Column(String, default="draft", index=True)  # draft, scripting, storyboarding, generating, ready_for_review, approved, published, rejected
    rejection_reason = Column(Text, nullable=True)
    
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
