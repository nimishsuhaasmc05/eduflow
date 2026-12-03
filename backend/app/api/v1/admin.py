import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Dict, Any, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text

from app.core.database import get_db
from app.core.rbac import allow_admin
from app.api.deps import get_current_user
from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.quiz import Quiz
from app.models.live_class import LiveClass, LiveClassParticipant
from app.models.analytics import AuditLog

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["Admin Control & Metrics"], dependencies=[Depends(allow_admin)])

def log_admin_action(db: Session, current_user: User, action: str, details: str):
    try:
        log_entry = AuditLog(
            user_id=current_user.id,
            action=action,
            details=f"Admin {current_user.email}: {details}",
            created_at=datetime.utcnow()
        )
        db.add(log_entry)
        db.commit()
    except Exception as e:
        logger.warning("AuditLog error: %s", e)

# Pydantic Schemas
class UserStatusUpdateRequest(BaseModel):
    is_active: bool

class UserRoleUpdateRequest(BaseModel):
    role: str

class CourseStatusUpdateRequest(BaseModel):
    status: str

# 1. Admin Dashboard System Overview
@router.get("/dashboard")
@router.get("/profile/overview")
def get_admin_dashboard_metrics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    total_users = db.query(User).count()
    total_students = db.query(User).filter(User.role == "student").count()
    total_teachers = db.query(User).filter(User.role.in_(["teacher", "instructor", "educator"])).count()
    total_admins = db.query(User).filter(User.role == "admin").count()
    active_users = db.query(User).filter(User.is_active == True).count()
    deactivated_users = db.query(User).filter(User.is_active == False).count()

    total_courses = db.query(Course).count()
    active_courses = db.query(Course).filter(Course.status == "published").count()
    premium_courses = db.query(Course).filter(Course.is_premium == True).count()

    total_live_classes = db.query(LiveClass).count()
    active_live_classes = db.query(LiveClass).filter(LiveClass.status == "LIVE").count()
    total_enrollments = db.query(Enrollment).count()

    connected_students = db.query(LiveClassParticipant).filter(
        LiveClassParticipant.connection_status == "CONNECTED"
    ).count()

    # Active Live Classes List
    live_classes_raw = db.query(LiveClass).filter(LiveClass.status == "LIVE").order_by(LiveClass.id.desc()).all()
    active_classes_list = []
    for lc in live_classes_raw:
        t = db.query(User).filter(User.id == lc.teacher_id).first()
        c_count = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == lc.id,
            LiveClassParticipant.connection_status == "CONNECTED"
        ).count()
        active_classes_list.append({
            "id": lc.id,
            "title": lc.title,
            "class_code": lc.class_code,
            "join_token": lc.join_token,
            "teacher_name": t.full_name if t else "Instructor",
            "teacher_email": t.email if t else "",
            "started_at": lc.started_at.isoformat() if lc.started_at else None,
            "connected_count": c_count
        })

    # Recent Audit Activity Logs
    recent_logs_raw = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(10).all()
    recent_activity = []
    for log in recent_logs_raw:
        recent_activity.append({
            "id": log.id,
            "action": log.action,
            "details": log.details,
            "created_at": log.created_at.isoformat() if log.created_at else None
        })

    return {
        "metrics": {
            "total_users": total_users,
            "total_students": total_students,
            "total_teachers": total_teachers,
            "total_admins": total_admins,
            "active_users": active_users,
            "deactivated_users": deactivated_users,
            "total_courses": total_courses,
            "active_courses": active_courses,
            "premium_courses": premium_courses,
            "total_live_classes": total_live_classes,
            "active_live_classes": active_live_classes,
            "total_enrollments": total_enrollments,
            "connected_students": connected_students
        },
        "active_live_classes": active_classes_list,
        "recent_activity": recent_activity,
        "system_health": {
            "status": "HEALTHY",
            "database": "ONLINE",
            "redis_pubsub": "OPERATIONAL",
            "ai_engine": "ACTIVE"
        }
    }

# 2. User Management Endpoints
@router.get("/users")
def list_all_users(
    search: Optional[str] = None,
    role: Optional[str] = None,
    is_active: Optional[bool] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(User)
    if search:
        s_term = f"%{search.strip()}%"
        query = query.filter((User.full_name.ilike(s_term)) | (User.email.ilike(s_term)) | (User.username.ilike(s_term)))
    if role and role.strip() and role.lower() != "all":
        query = query.filter(User.role == role.strip().lower())
    if is_active is not None:
        query = query.filter(User.is_active == is_active)

    users = query.order_by(User.id.desc()).all()
    res = []
    for u in users:
        res.append({
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "username": u.username,
            "role": u.role,
            "is_active": u.is_active,
            "created_at": u.created_at.isoformat() if u.created_at else None
        })
    return res

@router.post("/users/{user_id}/status")
def update_user_status(
    user_id: int,
    req: UserStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    if target.id == current_user.id and not req.is_active:
        raise HTTPException(status_code=400, detail="Action prohibited: You cannot deactivate your own admin account.")

    if target.role == "admin" and not req.is_active:
        other_admins = db.query(User).filter(User.role == "admin", User.is_active == True, User.id != target.id).count()
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="Action prohibited: System requires at least one active administrator.")

    target.is_active = req.is_active
    db.commit()

    log_admin_action(db, current_user, "USER_STATUS_CHANGE", f"Updated status of {target.email} (ID={target.id}) to is_active={req.is_active}")
    return {"message": "User status updated successfully", "user_id": target.id, "is_active": target.is_active}

@router.post("/users/{user_id}/role")
def update_user_role(
    user_id: int,
    req: UserRoleUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    new_role = req.role.strip().lower()
    if new_role not in ["student", "teacher", "instructor", "admin"]:
        raise HTTPException(status_code=400, detail="Invalid role specified.")

    if target.id == current_user.id and new_role != "admin":
        raise HTTPException(status_code=400, detail="Action prohibited: You cannot remove admin role from your own account.")

    if target.role == "admin" and new_role != "admin":
        other_admins = db.query(User).filter(User.role == "admin", User.is_active == True, User.id != target.id).count()
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="Action prohibited: System requires at least one active administrator.")

    old_role = target.role
    target.role = new_role
    db.commit()

    log_admin_action(db, current_user, "USER_ROLE_CHANGE", f"Changed role of {target.email} from {old_role} to {new_role}")
    return {"message": "User role updated successfully", "user_id": target.id, "role": target.role}

# 3. Teacher Management Endpoints
@router.get("/teachers")
def list_teachers(
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(User).filter(User.role.in_(["teacher", "instructor", "educator"]))
    if search:
        s_term = f"%{search.strip()}%"
        query = query.filter((User.full_name.ilike(s_term)) | (User.email.ilike(s_term)))

    teachers = query.order_by(User.id.desc()).all()
    res = []
    for t in teachers:
        c_count = db.query(Course).filter(Course.teacher_id == t.id).count()
        lc_count = db.query(LiveClass).filter(LiveClass.teacher_id == t.id).count()
        res.append({
            "id": t.id,
            "full_name": t.full_name,
            "email": t.email,
            "role": t.role,
            "is_active": t.is_active,
            "created_at": t.created_at.isoformat() if t.created_at else None,
            "courses_count": c_count,
            "live_classes_count": lc_count
        })
    return res

# 4. Student Management Endpoints
@router.get("/students")
def list_students(
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(User).filter(User.role == "student")
    if search:
        s_term = f"%{search.strip()}%"
        query = query.filter((User.full_name.ilike(s_term)) | (User.email.ilike(s_term)))

    students = query.order_by(User.id.desc()).all()
    res = []
    for s in students:
        enrolled_count = db.query(Enrollment).filter(Enrollment.student_id == s.id).count()
        joined_count = db.query(LiveClassParticipant).filter(LiveClassParticipant.student_id == s.id).count()
        res.append({
            "id": s.id,
            "full_name": s.full_name,
            "email": s.email,
            "role": s.role,
            "is_active": s.is_active,
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "enrolled_courses_count": enrolled_count,
            "live_classes_joined_count": joined_count
        })
    return res

# 5. Course Management Endpoints
@router.get("/courses")
def list_all_courses(
    search: Optional[str] = None,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Course)
    if search:
        s_term = f"%{search.strip()}%"
        query = query.filter((Course.title.ilike(s_term)) | (Course.description.ilike(s_term)))
    if status:
        query = query.filter(Course.status == status.strip().lower())

    courses = query.order_by(Course.id.desc()).all()
    course_ids = [c.id for c in courses]
    module_counts: Dict[int, int] = {}
    final_assessment_ids = set()
    if course_ids:
        module_counts = {
            row[0]: int(row[1])
            for row in db.query(Module.course_id, func.count(Module.id))
            .filter(Module.course_id.in_(course_ids))
            .group_by(Module.course_id)
            .all()
        }
        final_assessment_ids = {
            row[0]
            for row in db.query(Quiz.course_id)
            .filter(Quiz.course_id.in_(course_ids), Quiz.is_final_assessment == True)
            .all()
        }

    res = []
    for c in courses:
        instructor = db.query(User).filter(User.id == c.teacher_id).first()
        enrollments = db.query(Enrollment).filter(Enrollment.course_id == c.id).count()
        mod_count = module_counts.get(c.id, 0)
        res.append({
            "id": c.id,
            "title": c.title,
            "description": c.description,
            "status": c.status or "published",
            "is_premium": bool(c.is_premium),
            "module_count": mod_count,
            "has_final_assessment": c.id in final_assessment_ids,
            "is_complete": mod_count > 0,
            "instructor_id": c.teacher_id,
            "instructor_name": instructor.full_name if instructor else "Instructor",
            "instructor_email": instructor.email if instructor else "",
            "enrollment_count": enrollments,
            "created_at": c.created_at.isoformat() if c.created_at else None
        })
    return res

@router.post("/courses/{course_id}/status")
def update_course_status(
    course_id: int,
    req: CourseStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    new_status = (req.status or "").strip().lower()
    if new_status not in {"published", "draft", "archived"}:
        raise HTTPException(status_code=400, detail="Status must be 'published', 'draft', or 'archived'")
    if new_status == "published":
        mod_count = db.query(Module).filter(Module.course_id == course.id).count()
        if mod_count == 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot publish an empty course with 0 modules. Add at least one lesson module first."
            )

    old_status = course.status or "published"
    course.status = new_status
    db.commit()
    db.refresh(course)

    log_admin_action(
        db,
        current_user,
        "COURSE_STATUS_CHANGE",
        f"Changed course {course.id} ({course.title}) status from {old_status} to {new_status}"
    )
    return {"id": course.id, "title": course.title, "status": course.status}

@router.get("/courses/{course_id}/enrollments")
def get_course_enrollments_admin(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    enrollments = (
        db.query(Enrollment)
        .filter(Enrollment.course_id == course_id)
        .order_by(Enrollment.last_accessed_at.desc())
        .all()
    )
    res = []
    for e in enrollments:
        student = db.query(User).filter(User.id == e.student_id).first()
        res.append({
            "enrollment_id": e.id,
            "student_id": e.student_id,
            "full_name": student.full_name if student else f"Student #{e.student_id}",
            "email": student.email if student else "",
            "progress_percentage": round(float(e.progress_percentage or 0.0), 1),
            "is_completed": bool(e.is_completed),
            "final_assessment_passed": bool(e.final_assessment_passed),
            "last_accessed_at": e.last_accessed_at.isoformat() if e.last_accessed_at else None,
        })
    return {
        "course_id": course.id,
        "course_title": course.title,
        "status": course.status or "published",
        "total_enrollments": len(res),
        "enrollments": res,
    }

# 6. Live Classes Admin Management
@router.get("/live-classes")
def list_admin_live_classes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    classes = db.query(LiveClass).order_by(LiveClass.id.desc()).all()
    res = []
    for lc in classes:
        teacher = db.query(User).filter(User.id == lc.teacher_id).first()
        
        # Real Participant Roster
        participants_raw = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == lc.id
        ).all()

        roster = []
        connected_count = 0
        for p in participants_raw:
            st = db.query(User).filter(User.id == p.student_id).first()
            if p.connection_status == "CONNECTED":
                connected_count += 1
            if st:
                roster.append({
                    "student_id": st.id,
                    "full_name": st.full_name,
                    "email": st.email,
                    "connection_status": p.connection_status,
                    "joined_at": p.joined_at.isoformat() if p.joined_at else None,
                    "left_at": p.left_at.isoformat() if p.left_at else None
                })

        res.append({
            "id": lc.id,
            "title": lc.title,
            "class_code": lc.class_code,
            "join_token": lc.join_token,
            "teacher_name": teacher.full_name if teacher else "Instructor",
            "teacher_email": teacher.email if teacher else "",
            "status": lc.status,
            "started_at": lc.started_at.isoformat() if lc.started_at else None,
            "ended_at": lc.ended_at.isoformat() if lc.ended_at else None,
            "connected_count": connected_count,
            "roster": roster
        })
    return res

# 7. System Monitoring
@router.get("/system")
def get_system_monitoring(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    db_online = False
    try:
        db.execute(text("SELECT 1"))
        db_online = True
    except Exception:
        db_online = False

    ws_rooms = 0
    try:
        from app.api.v1.live_classes import manager as ws_manager
        ws_rooms = len(getattr(ws_manager, "active_connections", {}))
    except Exception:
        ws_rooms = 0

    ai_status = "UNKNOWN"
    ai_configured: Optional[bool] = None
    ai_total_keys: Optional[int] = None
    ai_active_keys: Optional[int] = None
    try:
        from app.core.gemini_key_manager import GeminiKeyManager

        key_summary = GeminiKeyManager.status_summary()
        if not isinstance(key_summary, list):
            raise TypeError("GeminiKeyManager.status_summary() did not return a list")

        ai_total_keys = len(key_summary)
        ai_configured = ai_total_keys > 0
        ai_active_keys = sum(
            1
            for item in key_summary
            if isinstance(item, dict)
            and (
                item.get("status") == "ACTIVE"
                or (
                    item.get("status") in ("RATE_LIMITED", "EXHAUSTED")
                    and float(item.get("available_in", 1.0)) <= 0.0
                )
            )
        )
        ai_status = "ONLINE" if ai_active_keys > 0 else "UNAVAILABLE"
    except Exception as exc:
        logger.warning(
            "Admin system check failed to query GeminiKeyManager: %s",
            type(exc).__name__,
        )
        ai_status = "UNKNOWN"
        ai_configured = None
        ai_total_keys = None
        ai_active_keys = None

    return {
        "status": "HEALTHY" if db_online else "DEGRADED",
        "timestamp": datetime.utcnow().isoformat(),
        "services": {
            "database": {"status": "ONLINE" if db_online else "OFFLINE", "provider": "PostgreSQL"},
            "redis": {"status": "OPTIONAL_PUBSUB", "provider": "Redis / In-Process"},
            "websocket": {"status": "ONLINE", "active_signaling_rooms": ws_rooms},
            "ai_tutor": {
                "status": ai_status,
                "configured": ai_configured,
                "active_keys": ai_active_keys,
                "total_keys": ai_total_keys,
                "provider": "Gemini & Deterministic Fallback",
            },
        },
        "active_classes_count": db.query(LiveClass).filter(LiveClass.status == "LIVE").count(),
        "connected_participants": db.query(LiveClassParticipant).filter(LiveClassParticipant.connection_status == "CONNECTED").count(),
        "total_registered_users": db.query(User).count()
    }

@router.get("/system-metrics")
def get_system_metrics_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    from app.models.affective import AffectiveTelemetry
    from app.models.explainer import VideoExplainerInteraction
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    return {
        "total_users": db.query(User).count(),
        "active_sessions": db.query(LiveClassParticipant).filter(LiveClassParticipant.connection_status == "CONNECTED").count(),
        "telemetry_events_processed": db.query(AffectiveTelemetry).count(),
        "ai_tokens_consumed": db.query(VideoExplainerInteraction).count(),
        "system_health": "Healthy (PostgreSQL Online)" if db_ok else "Degraded (DB Error)",
    }

# 8. Audit Logs
@router.get("/audit-logs")
def get_audit_logs(
    search: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(AuditLog)
    if action and action.strip():
        query = query.filter(AuditLog.action == action.strip())
    if search and search.strip():
        s_term = f"%{search.strip()}%"
        query = query.filter((AuditLog.action.ilike(s_term)) | (AuditLog.details.ilike(s_term)))

    logs = query.order_by(AuditLog.created_at.desc()).limit(limit).all()
    res = []
    for l in logs:
        u = db.query(User).filter(User.id == l.user_id).first() if l.user_id else None
        res.append({
            "id": l.id,
            "user_id": l.user_id,
            "user_email": u.email if u else (getattr(l, "user_email", None) or "System"),
            "action": l.action,
            "details": l.details,
            "ip_address": getattr(l, "ip_address", None),
            "created_at": l.created_at.isoformat() if l.created_at else None
        })
    return res

# 9. System Settings
_ADMIN_SETTINGS_PATH = Path(__file__).resolve().parents[3] / "data" / "admin_settings.json"
_DEFAULT_ADMIN_SETTINGS: Dict[str, Any] = {
    "platform_name": "Edu-Flow SaaS Platform",
    "maintenance_mode": False,
    "ai_provider": "Gemini / GPT-4 Failover",
    "default_user_role": "student",
    "max_live_class_participants": 200,
    "security_policy": "JWT Bearer Authentication + RBAC",
}


def _load_admin_settings() -> Dict[str, Any]:
    data = dict(_DEFAULT_ADMIN_SETTINGS)
    try:
        if _ADMIN_SETTINGS_PATH.exists():
            stored = json.loads(_ADMIN_SETTINGS_PATH.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                data.update({k: v for k, v in stored.items() if k in _DEFAULT_ADMIN_SETTINGS})
    except Exception as exc:
        logger.warning("Failed to read admin settings file: %s", exc)
    return data


def _save_admin_settings(data: Dict[str, Any]) -> Dict[str, Any]:
    _ADMIN_SETTINGS_PATH.parent.mkdir(parents=True, exist_ok=True)
    merged = dict(_DEFAULT_ADMIN_SETTINGS)
    merged.update({k: v for k, v in data.items() if k in _DEFAULT_ADMIN_SETTINGS})
    _ADMIN_SETTINGS_PATH.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    return merged


class AdminSettingsUpdate(BaseModel):
    platform_name: Optional[str] = None
    maintenance_mode: Optional[bool] = None
    default_user_role: Optional[str] = None
    max_live_class_participants: Optional[int] = None


@router.get("/settings")
def get_admin_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    return _load_admin_settings()


@router.put("/settings")
def update_admin_settings(
    payload: AdminSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    current = _load_admin_settings()
    if payload.platform_name is not None:
        name = payload.platform_name.strip()
        if not name or len(name) > 120:
            raise HTTPException(status_code=422, detail="platform_name must be between 1 and 120 characters")
        current["platform_name"] = name
    if payload.default_user_role is not None:
        role_val = payload.default_user_role.strip().lower()
        if role_val not in {"student", "teacher"}:
            raise HTTPException(status_code=422, detail="default_user_role must be 'student' or 'teacher'")
        current["default_user_role"] = role_val
    if payload.maintenance_mode is not None:
        current["maintenance_mode"] = bool(payload.maintenance_mode)
    if payload.max_live_class_participants is not None:
        if payload.max_live_class_participants < 2 or payload.max_live_class_participants > 1000:
            raise HTTPException(status_code=422, detail="max_live_class_participants must be between 2 and 1000")
        current["max_live_class_participants"] = int(payload.max_live_class_participants)

    saved = _save_admin_settings(current)
    log_admin_action(db, current_user, "UPDATE_PLATFORM_SETTINGS", f"Updated platform settings: {saved['platform_name']}")
    return saved

# =========================================================================
# 10. Phase 4: Platform-Level Analytics
# =========================================================================
@router.get("/platform-analytics")
def get_platform_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Phase 4 Administrator Platform Analytics:
    - User distribution (students, teachers, admins).
    - Enrollment and course completion statistics across the platform.
    - Course performance comparison (highest completion, lowest completion, active learners).
    - Platform-wide activity volume (quizzes completed, AI explainer interactions, AI videos).
    - Privacy-safe: No personal biometric or individual student concept mastery is exposed.
    """
    from app.models.quiz import QuizAttempt
    from app.models.explainer import VideoExplainerInteraction
    from app.models.ai_video import AIGeneratedVideo
    from app.models.learning_signals import LearningSignalEvent

    total_users = db.query(User).count()
    total_students = db.query(User).filter(User.role == "student").count()
    total_teachers = db.query(User).filter(User.role.in_(["teacher", "instructor", "educator"])).count()
    total_admins = db.query(User).filter(User.role == "admin").count()

    total_courses = db.query(Course).count()
    total_enrollments = db.query(Enrollment).count()

    # Course Performance Comparisons
    courses = db.query(Course).all()
    course_comparisons = []
    for c in courses:
        c_enrollments = db.query(Enrollment).filter(Enrollment.course_id == c.id).all()
        c_enrolled = len(c_enrollments)
        c_avg_comp = round(sum(e.progress_percentage for e in c_enrollments) / c_enrolled, 1) if c_enrolled > 0 else 0.0
        c_completed_students = sum(1 for e in c_enrollments if e.progress_percentage >= 100.0)

        course_comparisons.append({
            "course_id": c.id,
            "title": c.title,
            "teacher_id": c.teacher_id,
            "total_enrolled": c_enrolled,
            "avg_completion_rate": c_avg_comp,
            "completed_students": c_completed_students,
            "is_premium": getattr(c, "is_premium", False)
        })

    # Sort courses by enrollment volume
    course_comparisons.sort(key=lambda x: x["total_enrolled"], reverse=True)

    # Activity Metrics
    total_quizzes_taken = db.query(QuizAttempt).count()
    total_explainer_inquiries = db.query(VideoExplainerInteraction).count()
    total_ai_videos_created = db.query(AIGeneratedVideo).count()
    total_learning_signals = db.query(LearningSignalEvent).count()

    # Global Completion Rate
    all_enrollments = db.query(Enrollment).all()
    global_completion_rate = round(sum(e.progress_percentage for e in all_enrollments) / len(all_enrollments), 1) if all_enrollments else 0.0

    return {
        "user_distribution": {
            "total_users": total_users,
            "students": total_students,
            "teachers": total_teachers,
            "admins": total_admins,
            "active_percentage": round((db.query(User).filter(User.is_active == True).count() / total_users * 100), 1) if total_users > 0 else 0.0
        },
        "course_metrics": {
            "total_courses": total_courses,
            "total_enrollments": total_enrollments,
            "global_completion_rate": global_completion_rate,
            "course_comparisons": course_comparisons
        },
        "platform_activity": {
            "total_quizzes_completed": total_quizzes_taken,
            "total_explainer_interactions": total_explainer_inquiries,
            "total_ai_videos_created": total_ai_videos_created,
            "total_learning_signals_recorded": total_learning_signals
        }
    }
