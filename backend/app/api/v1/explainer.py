from typing import List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.course import Course, Module
from app.models.user import User
from app.schemas.ai import VideoExplainerQuery, VideoExplainerResponse
from app.services.course_security import CourseSecurityService
from app.services.rate_limit import rate_limit_dependency
from app.services.video_explainer_service import VideoExplainerService

router = APIRouter(prefix="/explainer", tags=["In-Video AI Explainer"])

_tutor_rate_limit = rate_limit_dependency(
    scope="tutor",
    limit_attr="RATE_LIMIT_TUTOR_REQUESTS",
    window_attr="RATE_LIMIT_TUTOR_WINDOW_SECONDS",
)

@router.post("/ask", response_model=VideoExplainerResponse, dependencies=[Depends(_tutor_rate_limit)])
def ask_video_explainer(
    query: VideoExplainerQuery,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submits a question about a video at a specific playback timestamp.
    Gemini answers grounded in what is actively being taught at that moment.
    """
    if not query.question or len(query.question.strip()) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid question is required."
        )

    mod = None
    if query.module_id is not None:
        mod = db.query(Module).filter(Module.id == query.module_id).first()
        if mod is not None:
            CourseSecurityService.verify_course_entitlement(db, current_user, mod.course_id)
            if query.course_id is not None and query.course_id != mod.course_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Module does not belong to the specified course."
                )

    resolved_course_id = mod.course_id if mod is not None else query.course_id
    if resolved_course_id is not None:
        course = db.query(Course).filter(Course.id == resolved_course_id).first()
        if course is not None:
            CourseSecurityService.verify_course_entitlement(db, current_user, course.id)

    resp = VideoExplainerService.explain_at_timestamp(
        db=db,
        user_id=current_user.id,
        query=query
    )
    try:
        from app.models.learning_signals import LearningSignalEvent
        db.add(LearningSignalEvent(
            student_id=current_user.id,
            course_id=resolved_course_id,
            module_id=query.module_id,
            signal_type="question_asked",
            timestamp_seconds=query.timestamp_seconds,
            payload={"source": "video_explainer"},
        ))
        db.commit()
    except Exception:
        db.rollback()
    return resp

@router.get("/history/{module_id}", response_model=List[Dict[str, Any]])
def get_module_explainer_history(
    module_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Returns previous questions and explanations asked during this module.
    """
    return VideoExplainerService.get_history(
        db=db,
        user_id=current_user.id,
        module_id=module_id
    )
