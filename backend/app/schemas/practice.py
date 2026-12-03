from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field
from datetime import datetime


class PracticeGenerateRequest(BaseModel):
    course_id: int
    concept: Optional[str] = None
    difficulty: Optional[str] = None  # "Easy", "Medium", "Hard", or None for auto-adaptation
    num_questions: Optional[int] = Field(default=3, ge=1, le=10)
    module_id: Optional[int] = None
    revision_task_id: Optional[int] = None


class PracticeQuestionItem(BaseModel):
    id: str
    question: str
    options: List[str]
    concept: str
    difficulty: str
    source_reference: Optional[str] = None


class PracticeGenerateResponse(BaseModel):
    practice_id: int
    student_id: int
    course_id: int
    concept: str
    difficulty: str
    num_questions: int
    questions: List[PracticeQuestionItem]
    created_at: datetime
    source_reference: Optional[str] = None


class PracticeSubmitRequest(BaseModel):
    answers: List[int] = Field(..., description="Selected option index (0-based) for each question")


class QuestionResult(BaseModel):
    question_id: str
    question: str
    options: List[str]
    selected_option_index: int
    correct_option_index: int
    is_correct: bool
    explanation: str
    concept: str


class PracticeSubmitResponse(BaseModel):
    practice_id: int
    student_id: int
    course_id: int
    concept: str
    difficulty: str
    total_questions: int
    correct_answers: int
    score_percentage: float
    results: List[QuestionResult]
    updated_mastery: Dict[str, Any]
    associated_revision_task_id: Optional[int] = None
    learning_feedback: str


class PracticeHistoryItem(BaseModel):
    practice_id: int
    course_id: int
    course_title: Optional[str] = None
    concept: Optional[str] = None
    difficulty: str
    status: str
    total_questions: int
    correct_answers: Optional[int] = None
    score_percentage: Optional[float] = None
    created_at: datetime
    completed_at: Optional[datetime] = None


class PracticeHistoryResponse(BaseModel):
    student_id: int
    total_sessions: int
    history: List[PracticeHistoryItem]
