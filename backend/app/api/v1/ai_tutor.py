from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.schemas.ai import AITutorQuery, AITutorResponse, LibraryActionRequest, LibraryActionResponse, GeminiTopicRequest, GeminiTopicResponse
from app.services.ai_tutor_service import AITutorService
from app.services.course_security import CourseSecurityService
from app.services.gemini_service import GeminiService
from app.services.rate_limit import rate_limit_dependency
from app.api.deps import get_current_user, get_db
from app.models.course import Course, Module
from app.models.user import User

router = APIRouter(prefix="/ai-tutor", tags=["AI Tutor & RAG"])

_tutor_rate_limit = rate_limit_dependency(
    scope="tutor",
    limit_attr="RATE_LIMIT_TUTOR_REQUESTS",
    window_attr="RATE_LIMIT_TUTOR_WINDOW_SECONDS",
)


def resolve_and_verify_tutor_context(db: Session, current_user: User, query: AITutorQuery) -> None:
    """Enforce course entitlement when DB records exist and prefer authoritative DB metadata."""
    mod = None
    if query.module_id is not None:
        mod = db.query(Module).filter(Module.id == query.module_id).first()
        if mod is not None:
            CourseSecurityService.verify_course_entitlement(db, current_user, mod.course_id)
            if query.course_id is not None and query.course_id != mod.course_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Module does not belong to the specified course.",
                )
            if mod.title:
                query.module_title = mod.title
            if mod.description:
                query.module_description = mod.description
            if mod.video_url:
                query.video_url = mod.video_url
            if mod.transcript:
                query.transcript = mod.transcript

    resolved_course_id = mod.course_id if mod is not None else query.course_id
    if resolved_course_id is not None:
        course = db.query(Course).filter(Course.id == resolved_course_id).first()
        if course is not None:
            CourseSecurityService.verify_course_entitlement(db, current_user, course.id)
            if course.title:
                query.course_title = course.title


@router.post("/query", response_model=AITutorResponse, dependencies=[Depends(_tutor_rate_limit)])
def ask_ai_tutor(
    query: AITutorQuery,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    resolve_and_verify_tutor_context(db, current_user, query)
    resp = AITutorService.generate_response(query, db=db)
    
    # Log real learning activity event in PostgreSQL
    from app.services.activity_service import ActivityService
    user_q = (query.question or query.query or "Concept Inquiry").strip()
    topic = query.module_title or query.video_topic or "Course Topic"
    ActivityService.log_event(
        db=db,
        student_id=current_user.id,
        event_type="AI_TUTOR_USED",
        title=f"Consulted AI Socratic Tutor on {topic}",
        description=f"Inquiry: '{user_q[:80]}...'",
        course_id=query.course_id,
        module_id=query.module_id,
        xp_earned=15
    )
    try:
        from app.models.learning_signals import LearningSignalEvent
        db.add(LearningSignalEvent(
            student_id=current_user.id,
            course_id=query.course_id,
            module_id=query.module_id,
            signal_type="question_asked",
            timestamp_seconds=query.current_timestamp,
            payload={"source": "ai_tutor"},
        ))
        db.commit()
    except Exception:
        db.rollback()
    return resp

@router.post("/library/action", response_model=LibraryActionResponse, dependencies=[Depends(_tutor_rate_limit)])
def execute_library_action(req: LibraryActionRequest, current_user: User = Depends(get_current_user)):
    return GeminiService.generate_library_assistant_response(req)

@router.post("/library/ask", response_model=LibraryActionResponse, dependencies=[Depends(_tutor_rate_limit)])
def ask_library_assistant(req: LibraryActionRequest, current_user: User = Depends(get_current_user)):
    return GeminiService.generate_library_assistant_response(req)

@router.post("/library/ask-gemini", response_model=GeminiTopicResponse, dependencies=[Depends(_tutor_rate_limit)])
def ask_gemini_topic(req: GeminiTopicRequest, current_user: User = Depends(get_current_user)):
    return GeminiService.generate_topic_breakdown(req)
