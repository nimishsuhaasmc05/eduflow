from typing import List, Optional, Dict, Literal
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime

class ModuleBase(BaseModel):
    title: str
    description: Optional[str] = None
    order: int = 1
    duration_minutes: int = 15
    video_url: Optional[str] = None
    source_type: Optional[str] = "url"
    transcript: Optional[str] = None

class ModuleCreate(ModuleBase):
    pass

class ModuleUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    order: Optional[int] = None
    duration_minutes: Optional[int] = None
    video_url: Optional[str] = None
    source_type: Optional[str] = None
    transcript: Optional[str] = None

class ModuleResponse(ModuleBase):
    id: int
    course_id: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class CourseBase(BaseModel):
    title: str
    description: str
    category: str = "Computer Science"
    difficulty: str = "Intermediate"
    thumbnail_url: Optional[str] = None
    status: Optional[str] = "published"
    learning_objectives: Optional[str] = None
    duration_hours: Optional[float] = 5.0
    rating: Optional[float] = 4.8
    is_premium: Optional[bool] = False

class CourseCreate(CourseBase):
    modules: Optional[List[ModuleCreate]] = []

class CourseUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    difficulty: Optional[str] = None
    thumbnail_url: Optional[str] = None
    status: Optional[str] = None
    learning_objectives: Optional[str] = None
    duration_hours: Optional[float] = None
    rating: Optional[float] = None
    is_premium: Optional[bool] = None

class CourseResponse(CourseBase):
    id: int
    teacher_id: int
    created_at: datetime
    is_premium: bool = False
    is_enrolled: Optional[bool] = False
    has_final_assessment: bool = False
    module_count: Optional[int] = None
    instructor_name: Optional[str] = None
    modules: List[ModuleResponse] = []

    model_config = ConfigDict(from_attributes=True)

class EnrollmentResponse(BaseModel):
    id: int
    student_id: int
    course_id: int
    progress_percentage: float
    is_completed: bool
    last_accessed_at: datetime
    final_assessment_passed: Optional[bool] = False
    final_assessment_score: Optional[float] = None
    final_assessment_attempt_count: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)

class ProgressUpdate(BaseModel):
    progress_percentage: float

class ModuleReorderItem(BaseModel):
    id: int
    order: int

class ModuleReorderRequest(BaseModel):
    modules: List[ModuleReorderItem]

class PrerequisiteCreateRequest(BaseModel):
    concept: str
    prerequisite_concept: str
    module_id: Optional[int] = None
    prerequisite_module_id: Optional[int] = None

class PrerequisiteResponse(BaseModel):
    id: int
    course_id: int
    concept: str
    prerequisite_concept: str
    module_id: Optional[int] = None
    prerequisite_module_id: Optional[int] = None
    created_at: Optional[str] = None

# --- Final Assessment Schemas ---

class FinalAssessmentQuestionIn(BaseModel):
    question_text: str
    options: List[str]
    correct_option_index: int
    explanation: Optional[str] = "Course knowledge validation"
    difficulty_level: Optional[str] = "Medium"

class FinalAssessmentConfigureRequest(BaseModel):
    title: Optional[str] = "Final Course Comprehensive Assessment"
    passing_score_percentage: float = 70.0
    max_retakes: Optional[int] = None
    time_limit_minutes: Optional[int] = None
    proctoring_required: Optional[bool] = None
    questions: List[FinalAssessmentQuestionIn]

class FinalAssessmentQuestionOut(BaseModel):
    id: int
    question_text: str
    options: List[str]
    difficulty_level: str

class FinalAssessmentStudentView(BaseModel):
    quiz_id: int
    course_id: int
    title: str
    passing_score_percentage: float
    max_retakes: Optional[int]
    time_limit_minutes: Optional[int]
    question_count: int
    proctoring_required: bool
    attempt_count: int
    user_passed: bool
    user_best_score: Optional[float]
    can_attempt: bool
    unpenalized_abandon_count: int = 0
    technical_failure_count: int = 0
    teacher_review_required: bool = False
    has_available_retry_approval: bool = False
    has_active_attempt: bool = False

class FinalAssessmentSubmissionRequest(BaseModel):
    answers: List[int]
    attempt_id: Optional[int] = None

class FinalAssessmentSubmissionResponse(BaseModel):
    quiz_id: int
    course_id: int
    attempt_id: Optional[int] = None
    score_percentage: float
    passing_score_percentage: float
    passed: bool
    attempt_number: int
    max_retakes: Optional[int]
    remaining_retakes: Optional[int]
    total_questions: int
    correct_answers: int
    is_course_completed: bool
    certificate_eligible: bool
    feedback: str


# --- Proctoring Schemas (Privacy-First Metadata Only) ---

ProctoringEventType = Literal[
    "FACE_NOT_VISIBLE",
    "MULTIPLE_FACES",
    "CAMERA_INTERRUPTED",
    "TAB_HIDDEN",
    "WINDOW_FOCUS_LOST",
    "FULLSCREEN_EXITED",
]


class FinalAssessmentStartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consent_given: bool
    technical_status: str = "CAMERA_VERIFIED"


class FinalAssessmentStartResponse(BaseModel):
    attempt_id: int
    quiz_id: int
    course_id: int
    status: str
    started_at: datetime
    proctoring_consent_at: Optional[datetime] = None
    technical_status: str
    proctoring_required: bool
    time_limit_minutes: Optional[int] = None
    expires_at: Optional[datetime] = None
    server_now: Optional[datetime] = None
    remaining_seconds: Optional[int] = None
    questions: List[FinalAssessmentQuestionOut]


class ProctoringEventCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: int
    event_type: ProctoringEventType
    event_timestamp: datetime
    duration_seconds: Optional[float] = Field(default=None, ge=0.0, le=86400.0)
    event_count: int = Field(default=1, ge=1, le=100)
    technical_status: str = Field(default="OK", max_length=64)


class ProctoringEventOut(BaseModel):
    id: int
    attempt_id: int
    event_type: str
    event_timestamp: datetime
    duration_seconds: Optional[float] = None
    event_count: int
    technical_status: str
    created_at: datetime


class ProctoringAttemptSummary(BaseModel):
    attempt_id: int
    student_id: int
    student_name: str
    student_email: str
    status: str
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    score_percentage: Optional[float] = None
    technical_status: str
    total_events: int
    events_by_type: Dict[str, int]
    face_absence_duration_seconds: float
    camera_interruptions: int
    focus_changes: int
    review_label: str
    events: List[ProctoringEventOut]


class StudentProctoringSummaryResponse(BaseModel):
    course_id: int
    quiz_id: int
    total_attempts: int
    total_events: int
    attempts: List[ProctoringAttemptSummary]


class TeacherProctoringReportResponse(BaseModel):
    course_id: int
    course_title: str
    quiz_id: int
    total_attempts: int
    total_monitoring_events: int
    event_type_counts: Dict[str, int]
    attempts: List[ProctoringAttemptSummary]


class ProctoringRetryApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Optional[str] = Field(default=None, max_length=500)
