import os
import json
import time
import shutil
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.analytics import AuditLog
from app.models.affective import AffectiveTelemetry
from app.models.live_class import ClassEngagementSample
from app.models.intervention_log import InterventionLog
from app.schemas.user import UserResponse
from app.schemas.leaderboard import LeaderboardEntryResponse
from app.core.rbac import allow_admin
from app.services.activity_service import ActivityService

router = APIRouter(prefix="/users", tags=["Users"])

CONSENT_GRANTED_ACTION = "AFFECTIVE_TELEMETRY_CONSENT_GRANTED"
CONSENT_WITHDRAWN_ACTION = "AFFECTIVE_TELEMETRY_CONSENT_WITHDRAWN"
TELEMETRY_ERASED_ACTION = "AFFECTIVE_TELEMETRY_ERASED"
PRIVACY_RETENTION_NOTE = (
    "Optional affective telemetry is only collected when you explicitly opt in. "
    "Retention duration is configurable by the platform owner/administrator under owner-approved policy; "
    "no automated deletion schedule or legal compliance certification is implied."
)


class PrivacyConsentUpdateRequest(BaseModel):
    affective_telemetry_consent: bool


def _to_iso(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def _get_latest_affective_consent_log(db: Session, user_id: int) -> Optional[AuditLog]:
    return (
        db.query(AuditLog)
        .filter(
            AuditLog.user_id == user_id,
            AuditLog.action.in_([CONSENT_GRANTED_ACTION, CONSENT_WITHDRAWN_ACTION]),
        )
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .first()
    )


def has_active_affective_consent(db: Session, user_id: int) -> bool:
    """Return True only when the user's latest affective consent AuditLog entry is GRANTED."""
    latest_consent_log = _get_latest_affective_consent_log(db, user_id)
    return bool(
        latest_consent_log and latest_consent_log.action == CONSENT_GRANTED_ACTION
    )


def _build_privacy_status(db: Session, user_id: int) -> Dict[str, Any]:
    latest_consent_log = _get_latest_affective_consent_log(db, user_id)
    total_records, oldest_at, latest_at = (
        db.query(
            func.count(AffectiveTelemetry.id),
            func.min(AffectiveTelemetry.created_at),
            func.max(AffectiveTelemetry.created_at),
        )
        .filter(AffectiveTelemetry.student_id == user_id)
        .first()
    )
    return {
        "affective_telemetry_consent": bool(
            latest_consent_log and latest_consent_log.action == CONSENT_GRANTED_ACTION
        ),
        "consent_updated_at": _to_iso(latest_consent_log.created_at) if latest_consent_log else None,
        "retention_note": PRIVACY_RETENTION_NOTE,
        "telemetry_summary": {
            "total_records": int(total_records or 0),
            "oldest_record_at": _to_iso(oldest_at),
            "latest_record_at": _to_iso(latest_at),
        },
    }

@router.get("/", response_model=List[UserResponse], dependencies=[Depends(allow_admin)])
def list_users(db: Session = Depends(get_db)):
    return db.query(User).all()

@router.post("/me/avatar", response_model=UserResponse)
def upload_avatar(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    # Validation
    allowed_types = ["image/jpeg", "image/png", "image/webp", "image/gif"]
    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Invalid image format. Supported formats: JPEG, PNG, WEBP, GIF."
        )

    # 5MB size limit check
    file.file.seek(0, os.SEEK_END)
    file_size = file.file.tell()
    file.file.seek(0)
    if file_size > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image size exceeds 5MB limit.")

    # Storage directory: backend/media/avatars
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    media_dir = os.path.join(base_dir, "media", "avatars")
    os.makedirs(media_dir, exist_ok=True)

    # Extension extraction
    ext = os.path.splitext(file.filename or "")[1].lower()
    if not ext or ext not in [".jpg", ".jpeg", ".png", ".webp", ".gif"]:
        ext = ".png"

    filename = f"avatar_u{current_user.id}_{int(time.time())}{ext}"
    filepath = os.path.join(media_dir, filename)

    with open(filepath, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    current_user.avatar_url = f"/media/avatars/{filename}"
    db.commit()
    db.refresh(current_user)
    return current_user

@router.delete("/me/avatar", response_model=UserResponse)
def remove_avatar(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    current_user.avatar_url = None
    db.commit()
    db.refresh(current_user)
    return current_user

@router.get("/me", response_model=UserResponse)
@router.get("/profile", response_model=UserResponse)
def get_user_profile(current_user: User = Depends(get_current_user)):
    return current_user

@router.get("/me/activities")
def get_my_activities(
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return ActivityService.get_user_activities(db, current_user.id, limit=limit)


@router.get("/me/privacy")
def get_my_privacy_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _build_privacy_status(db, current_user.id)


@router.put("/me/privacy/consent")
def update_my_privacy_consent(
    payload: PrivacyConsentUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    action = CONSENT_GRANTED_ACTION if payload.affective_telemetry_consent else CONSENT_WITHDRAWN_ACTION
    db.add(
        AuditLog(
            user_id=current_user.id,
            action=action,
            details=json.dumps(
                {
                    "affective_telemetry_consent": payload.affective_telemetry_consent,
                    "scope": "optional_affective_telemetry",
                }
            ),
            created_at=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return _build_privacy_status(db, current_user.id)


@router.get("/me/privacy/export")
def export_my_privacy_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    privacy_status = _build_privacy_status(db, current_user.id)
    telemetry_rows = (
        db.query(AffectiveTelemetry)
        .filter(AffectiveTelemetry.student_id == current_user.id)
        .order_by(AffectiveTelemetry.created_at.desc(), AffectiveTelemetry.id.desc())
        .all()
    )
    live_sample_rows = (
        db.query(ClassEngagementSample)
        .filter(ClassEngagementSample.student_id == current_user.id)
        .order_by(ClassEngagementSample.created_at.desc(), ClassEngagementSample.id.desc())
        .all()
    )
    intervention_rows = (
        db.query(InterventionLog)
        .filter(InterventionLog.student_id == current_user.id)
        .order_by(InterventionLog.created_at.desc(), InterventionLog.id.desc())
        .all()
    )
    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "profile": {
            "id": current_user.id,
            "username": current_user.username,
            "full_name": current_user.full_name,
            "email": current_user.email,
            "role": current_user.role,
            "is_verified": bool(current_user.is_verified),
            "learning_style": current_user.learning_style,
            "cognitive_pace": current_user.cognitive_pace,
            "total_xp": current_user.total_xp,
            "streak_days": current_user.streak_days,
            "created_at": _to_iso(current_user.created_at),
        },
        "privacy": privacy_status,
        "affective_telemetry_summary": {
            **privacy_status["telemetry_summary"],
            "records": [
                {
                    "id": row.id,
                    "course_id": row.course_id,
                    "module_id": row.module_id,
                    "timestamp_seconds": row.timestamp_seconds,
                    "attention": row.attention,
                    "confusion": row.confusion,
                    "boredom": row.boredom,
                    "engagement": row.engagement,
                    "distraction": row.distraction,
                    "cognitive_load": row.cognitive_load,
                    "primary_state": row.primary_state,
                    "intervention_triggered": row.intervention_triggered,
                    "created_at": _to_iso(row.created_at),
                }
                for row in telemetry_rows
            ],
        },
        "live_class_engagement_samples": [
            {
                "id": row.id,
                "class_id": row.class_id,
                "timestamp_seconds": row.timestamp_seconds,
                "focus_score": row.focus_score,
                "confusion_score": row.confusion_score,
                "distraction_score": row.distraction_score,
                "cognitive_load_score": row.cognitive_load_score,
                "engagement_score": row.engagement_score,
                "primary_state": row.primary_state,
                "created_at": _to_iso(row.created_at),
            }
            for row in live_sample_rows
        ],
        "intervention_logs": [
            {
                "id": row.id,
                "intervention_id": row.intervention_id,
                "course_id": row.course_id,
                "module_id": row.module_id,
                "intervention_type": row.intervention_type,
                "pre_state": row.pre_state,
                "post_state": row.post_state,
                "created_at": _to_iso(row.created_at),
            }
            for row in intervention_rows
        ],
    }


@router.delete("/me/telemetry")
def delete_my_telemetry(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    deleted_count = (
        db.query(AffectiveTelemetry)
        .filter(AffectiveTelemetry.student_id == current_user.id)
        .delete(synchronize_session=False)
    )
    deleted_live_samples = (
        db.query(ClassEngagementSample)
        .filter(ClassEngagementSample.student_id == current_user.id)
        .delete(synchronize_session=False)
    )
    deleted_interventions = (
        db.query(InterventionLog)
        .filter(InterventionLog.student_id == current_user.id)
        .delete(synchronize_session=False)
    )
    audit_details = {"deleted_count": int(deleted_count or 0)}
    if int(deleted_live_samples or 0) > 0:
        audit_details["class_engagement_samples_deleted"] = int(deleted_live_samples)
    if int(deleted_interventions or 0) > 0:
        audit_details["intervention_logs_deleted"] = int(deleted_interventions)
    db.add(
        AuditLog(
            user_id=current_user.id,
            action=TELEMETRY_ERASED_ACTION,
            details=json.dumps(audit_details),
            created_at=datetime.now(timezone.utc),
        )
    )
    db.commit()
    return {
        "deleted_count": int(deleted_count or 0),
        "class_engagement_samples_deleted": int(deleted_live_samples or 0),
        "intervention_logs_deleted": int(deleted_interventions or 0),
        "message": (
            f"Deleted {int(deleted_count or 0)} affective telemetry record(s), "
            f"{int(deleted_live_samples or 0)} live-class engagement sample(s), and "
            f"{int(deleted_interventions or 0)} intervention log(s)."
        ),
    }

@router.get("/leaderboard", response_model=List[LeaderboardEntryResponse])
def get_leaderboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return (
        db.query(User)
        .filter(User.is_active == True)
        .order_by(User.total_xp.desc())
        .all()
    )

@router.put("/{user_id}/role", response_model=UserResponse, dependencies=[Depends(allow_admin)])
def update_user_role(
    user_id: int,
    role: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.models.analytics import AuditLog

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    normalized_role = (role or "").strip().lower()
    if normalized_role not in ["student", "teacher", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role")
    if user.id == current_user.id and normalized_role != "admin":
        raise HTTPException(status_code=400, detail="Admins cannot remove their own admin role.")
    if user.role == "admin" and normalized_role != "admin":
        other_admins = db.query(User).filter(User.role == "admin", User.is_active == True, User.id != user.id).count()
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="Cannot demote the last active admin account.")

    old_role = user.role
    user.role = normalized_role
    db.add(AuditLog(
        user_id=current_user.id,
        action="USER_ROLE_CHANGE",
        details=f"Admin {current_user.email} changed role of {user.email} from {old_role} to {normalized_role}",
    ))
    db.commit()
    db.refresh(user)
    return user
