from typing import Optional, List, Dict, Any
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime


class RevisionTaskResponse(BaseModel):
    id: int
    student_id: int
    course_id: int
    course_title: Optional[str] = None
    concept: str
    module_id: Optional[int] = None
    module_title: Optional[str] = None
    priority: str
    scheduled_date: datetime
    status: str
    sequence_number: int
    created_at: datetime
    completed_at: Optional[datetime] = None
    reason: Optional[str] = None
    suggested_activity: Optional[str] = None
    reassessment_required: bool = True
    reassessment_quiz_id: Optional[int] = None
    reassessment_score: Optional[float] = None
    reassessment_completed_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class RevisionPlanResponse(BaseModel):
    student_id: int
    total_tasks: int
    overdue_count: int
    pending_count: int
    in_progress_count: int
    completed_count: int
    tasks: List[RevisionTaskResponse]
    summary: str


class ReassessmentSubmitRequest(BaseModel):
    quiz_id: Optional[int] = None
    score_percentage: float = Field(..., ge=0.0, le=100.0)
    answers: Optional[List[int]] = None
    feedback_notes: Optional[str] = None
