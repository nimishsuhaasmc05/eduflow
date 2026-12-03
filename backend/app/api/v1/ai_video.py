from typing import Dict, Any, List, Optional
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_user
from app.core.rbac import allow_teacher
from app.models.user import User
from app.models.course import Course
from app.models.ai_video import AIGeneratedVideo
from app.services.ai_video_service import AIVideoService
from app.services.course_security import CourseSecurityService

router = APIRouter(prefix="/ai-video", tags=["AI Educational Video Creator"])


def _is_admin(user: User) -> bool:
    return (user.role or "").strip().lower() == "admin"


def _get_owned_ai_video(db: Session, current_user: User, video_id: int) -> AIGeneratedVideo:
    v = db.query(AIGeneratedVideo).filter(AIGeneratedVideo.id == video_id).first()
    if not v:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="AI Video not found.")
    if not _is_admin(current_user) and v.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access or modify this AI video.",
        )
    return v

class AIVideoScriptRequest(BaseModel):
    topic: str
    description: Optional[str] = None
    learning_objectives: Optional[List[str]] = None
    difficulty: Optional[str] = "Intermediate"
    target_duration_seconds: Optional[int] = 60
    num_scenes: Optional[int] = 4

class AIVideoCreateRequest(BaseModel):
    topic: str
    description: Optional[str] = None
    learning_objectives: Optional[List[str]] = None
    difficulty: Optional[str] = "Intermediate"
    target_duration_seconds: Optional[int] = 60
    course_id: Optional[int] = None

class AIVideoEditRequest(BaseModel):
    title: Optional[str] = None
    script_text: Optional[str] = None
    scenes: Optional[List[Dict[str, Any]]] = None
    knowledge_checks: Optional[List[Dict[str, Any]]] = None

class AIVideoRegenerateSceneRequest(BaseModel):
    scene_number: int
    specific_instruction: Optional[str] = None

class AIVideoReviewRequest(BaseModel):
    approved: bool
    rejection_reason: Optional[str] = None

class AIVideoPublishRequest(BaseModel):
    course_id: int

@router.post("/generate-script", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def generate_ai_video_script(
    req: AIVideoScriptRequest,
    current_user: User = Depends(get_current_user)
):
    """
    Generates an educational video storyboard, narration script, and visual layout
    powered by Gemini without immediately persisting.
    """
    if not req.topic or len(req.topic.strip()) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid educational topic is required."
        )

    return AIVideoService.generate_educational_video_script(
        topic=req.topic.strip(),
        description=req.description,
        learning_objectives=req.learning_objectives,
        difficulty=req.difficulty or "Intermediate",
        target_duration_seconds=req.target_duration_seconds or 60,
        num_scenes=min(6, max(3, req.num_scenes or 4))
    )

@router.post("/create", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def create_video_job(
    req: AIVideoCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Creates a new AI Video generation job, writes storyboard,
    assembles preview video, and sets status to 'ready_for_review'.
    """
    if not req.topic or len(req.topic.strip()) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid educational topic is required."
        )

    if req.course_id is not None:
        course = db.query(Course).filter(Course.id == req.course_id).first()
        if not course:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target course not found.")
        if not _is_admin(current_user) and course.teacher_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to attach AI videos to this course.",
            )

    video = AIVideoService.create_video_generation_job(
        db=db,
        teacher_id=current_user.id,
        topic=req.topic.strip(),
        description=req.description,
        learning_objectives=req.learning_objectives,
        difficulty=req.difficulty or "Intermediate",
        target_duration_seconds=req.target_duration_seconds or 60,
        course_id=req.course_id
    )

    return {
        "status": "SUCCESS",
        "video_id": video.id,
        "title": video.title,
        "topic": video.topic,
        "difficulty": video.difficulty,
        "job_status": video.status,
        "video_url": video.video_url,
        "total_duration_seconds": video.total_duration_seconds,
        "scenes_count": len(video.scenes) if isinstance(video.scenes, list) else 0,
        "message": "AI educational video generated and ready for teacher review."
    }

@router.put("/{video_id}/edit", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def edit_video_script_or_scenes(
    video_id: int,
    req: AIVideoEditRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Allows teacher to edit title, script text, scenes, or knowledge check questions.
    """
    video = _get_owned_ai_video(db, current_user, video_id)
    try:
        updated = AIVideoService.edit_script_or_scenes(
            db=db,
            teacher_id=video.teacher_id,
            video_id=video_id,
            title=req.title,
            script_text=req.script_text,
            scenes=req.scenes,
            knowledge_checks=req.knowledge_checks
        )
        return {
            "status": "SUCCESS",
            "video_id": updated.id,
            "title": updated.title,
            "job_status": updated.status,
            "video_url": updated.video_url,
            "scenes": updated.scenes,
            "script_text": updated.script_text,
            "message": "Video script and storyboard updated successfully."
        }
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid video update request.")

@router.post("/{video_id}/regenerate-scene", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def regenerate_scene(
    video_id: int,
    req: AIVideoRegenerateSceneRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Regenerates a single scene in the video while preserving all others.
    """
    video = _get_owned_ai_video(db, current_user, video_id)
    try:
        updated = AIVideoService.regenerate_single_scene(
            db=db,
            teacher_id=video.teacher_id,
            video_id=video_id,
            scene_number=req.scene_number,
            specific_instruction=req.specific_instruction
        )
        return {
            "status": "SUCCESS",
            "video_id": updated.id,
            "scenes": updated.scenes,
            "message": f"Scene #{req.scene_number} regenerated successfully."
        }
    except ValueError as ve:
        detail = str(ve) if "Scene #" in str(ve) else "Unable to regenerate requested scene."
        raise HTTPException(status_code=400, detail=detail)

@router.post("/{video_id}/review", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def review_video(
    video_id: int,
    req: AIVideoReviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Teacher approves or rejects the video. Only approved videos can be published to students.
    """
    video = _get_owned_ai_video(db, current_user, video_id)
    try:
        updated = AIVideoService.approve_or_reject_video(
            db=db,
            teacher_id=video.teacher_id,
            video_id=video_id,
            approved=req.approved,
            rejection_reason=req.rejection_reason
        )
        return {
            "status": "SUCCESS",
            "video_id": updated.id,
            "job_status": updated.status,
            "rejection_reason": updated.rejection_reason,
            "message": f"Video status is now '{updated.status}'."
        }
    except ValueError:
        raise HTTPException(status_code=400, detail="Unable to review this AI video.")

@router.post("/{video_id}/publish", response_model=Dict[str, Any], dependencies=[Depends(allow_teacher)])
def publish_video(
    video_id: int,
    req: AIVideoPublishRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Publishes an approved video to a course.
    Makes it immediately playable by enrolled students and activates the Phase 1 AI Explainer.
    """
    video = _get_owned_ai_video(db, current_user, video_id)
    course = db.query(Course).filter(Course.id == req.course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Target course not found.")

    if not _is_admin(current_user) and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to publish modules to this course."
        )

    try:
        return AIVideoService.publish_approved_video(
            db=db,
            teacher_id=video.teacher_id,
            video_id=video_id,
            course_id=req.course_id
        )
    except ValueError as ve:
        detail = (
            "Video cannot be published in its current status. Please approve it first."
            if "status" in str(ve).lower()
            else "Unable to publish AI video to the target course."
        )
        raise HTTPException(status_code=400, detail=detail)

@router.get("/my-videos", response_model=List[Dict[str, Any]], dependencies=[Depends(allow_teacher)])
def get_my_ai_videos(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Returns list of AI videos generated by the current teacher.
    """
    videos = db.query(AIGeneratedVideo).filter(
        AIGeneratedVideo.teacher_id == current_user.id
    ).order_by(AIGeneratedVideo.created_at.desc()).all()

    return [
        {
            "id": v.id,
            "title": v.title,
            "topic": v.topic,
            "subject": v.subject,
            "difficulty": v.difficulty,
            "description": v.description or v.summary,
            "course_id": v.course_id,
            "module_id": v.module_id,
            "total_duration_seconds": v.total_duration_seconds,
            "scenes_count": len(v.scenes) if isinstance(v.scenes, list) else 0,
            "status": v.status,
            "video_url": v.video_url,
            "created_at": v.created_at.isoformat() if v.created_at else None
        }
        for v in videos
    ]

@router.get("/{video_id}", response_model=Dict[str, Any])
def get_ai_video_by_id(
    video_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves full scene breakdown, script, and playback data for an AI-generated video.
    """
    v = db.query(AIGeneratedVideo).filter(AIGeneratedVideo.id == video_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="AI Video not found.")

    if v.status != "published":
        if not _is_admin(current_user) and v.teacher_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to access this AI video.",
            )
    elif v.course_id is not None:
        CourseSecurityService.verify_course_entitlement(db, current_user, v.course_id)
    elif not _is_admin(current_user) and v.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this AI video.",
        )

    return {
        "id": v.id,
        "title": v.title,
        "topic": v.topic,
        "subject": v.subject,
        "difficulty": v.difficulty,
        "description": v.description or v.summary,
        "summary": v.summary,
        "learning_objectives": v.learning_objectives,
        "script_text": v.script_text,
        "scenes": v.scenes,
        "knowledge_checks": v.knowledge_checks,
        "video_url": v.video_url,
        "subtitles_vtt": v.subtitles_vtt,
        "total_duration_seconds": v.total_duration_seconds,
        "course_id": v.course_id,
        "module_id": v.module_id,
        "status": v.status,
        "rejection_reason": v.rejection_reason,
        "created_at": v.created_at.isoformat() if v.created_at else None
    }
