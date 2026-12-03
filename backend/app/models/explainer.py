from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, Boolean, JSON
from app.core.database import Base

class VideoExplainerInteraction(Base):
    """
    Tracks student questions asked during video playback linked to specific timestamps.
    Grounds explanations in the video content taught around that moment.
    """
    __tablename__ = "video_explainer_interactions"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=True)
    module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=True, index=True)
    video_timestamp_seconds = Column(Float, nullable=False, default=0.0)
    video_timestamp_label = Column(String, nullable=True)  # e.g., "02:45"
    
    question = Column(Text, nullable=False)
    answer = Column(Text, nullable=False)
    simplified_explanation = Column(Text, nullable=True)
    analogies = Column(JSON, nullable=True)
    
    grounded_transcript_segment = Column(Text, nullable=True)
    relevant_section_title = Column(String, nullable=True)
    jump_back_timestamp_seconds = Column(Float, nullable=True)
    
    resolved_confusion = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), index=True)
