from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, UniqueConstraint, CheckConstraint
from app.core.database import Base

class CourseConceptPrerequisite(Base):
    """
    COURSE CONCEPT PREREQUISITE (Phase 5 - Stage 1)
    Maps conceptual and modular prerequisite relationships within a course.
    Enables the Personalized Learning Path Engine to identify prerequisite blockers
    and recommend appropriate next lessons.
    """
    __tablename__ = "course_concept_prerequisites"

    id = Column(Integer, primary_key=True, index=True)
    course_id = Column(Integer, ForeignKey("courses.id"), nullable=False, index=True)
    concept = Column(String(256), nullable=False, index=True)
    prerequisite_concept = Column(String(256), nullable=False, index=True)
    module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=True, index=True)
    prerequisite_module_id = Column(Integer, ForeignKey("course_modules.id"), nullable=True, index=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("course_id", "concept", "prerequisite_concept", name="uq_course_concept_prerequisite"),
        CheckConstraint("concept != prerequisite_concept", name="chk_no_self_prerequisite"),
    )
