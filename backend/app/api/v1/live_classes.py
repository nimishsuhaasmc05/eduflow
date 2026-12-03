import json
import logging
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from sqlalchemy.orm import Session

from app.core.database import get_db, SessionLocal
from app.core.security import decode_token
from app.api.deps import get_current_user
from app.api.v1.users import has_active_affective_consent
from app.models.user import User
from app.models.course import Enrollment
from app.models.live_class import LiveClass, LiveClassParticipant, ClassReport, ClassQuiz, ClassQuizAttempt
from app.schemas.live_class import (
    CreateLiveClassRequest, LiveClassResponse, ValidateJoinRequest,
    JoinClassResponse, ClassTelemetrySample, TeacherLiveAnalyticsResponse,
    ClassAIQueryRequest, ClassAIQueryResponse, LaunchClassQuizRequest,
    SubmitClassQuizRequest, ClassQuizResponse, SubmitQuizResultResponse
)
from app.services.live_class_service import LiveClassService
from app.services.zoom_service import ZoomService
from app.services.agents.class_analytics_agent import ClassAnalyticsAgent
from app.services.agents.orchestrator import AgentOrchestrator

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/live-classes", tags=["live-classes"])

TEACHER_ROLES = {"teacher", "instructor", "educator"}


def _normalized_role(user: User) -> str:
    return (user.role or "").strip().lower()


def _is_admin(user: User) -> bool:
    return _normalized_role(user) == "admin"


def _is_host_or_admin(lc: LiveClass, user: User) -> bool:
    role = _normalized_role(user)
    if role == "admin":
        return True
    return role in TEACHER_ROLES and lc.teacher_id == user.id


def _require_host_or_admin(lc: LiveClass, user: User, detail: str) -> None:
    if not _is_host_or_admin(lc, user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def _is_student_enrolled(db: Session, student_id: int, course_id: int) -> bool:
    return (
        db.query(Enrollment)
        .filter(Enrollment.student_id == student_id, Enrollment.course_id == course_id)
        .first()
        is not None
    )


def _is_user_authorized_for_class(db: Session, lc: LiveClass, user: User) -> bool:
    """Return True if user is admin, host teacher, or an entitled student."""
    role = _normalized_role(user)
    if role == "admin":
        return True
    if role in TEACHER_ROLES:
        return lc.teacher_id == user.id
    if role == "student":
        if lc.course_id is None:
            return True
        return _is_student_enrolled(db, user.id, lc.course_id)
    return False

# Active WebRTC Signaling & Classroom WebSocket Connections
class ConnectionManager:
    def __init__(self):
        # class_token -> list of WebSockets
        self.active_connections: Dict[str, List[WebSocket]] = {}
        # id(websocket) -> str(user_id)
        self.connection_users: Dict[int, str] = {}
        # class_token -> { str(user_id) -> list of WebSockets }
        self.room_user_sockets: Dict[str, Dict[str, List[WebSocket]]] = {}

    async def connect(self, websocket: WebSocket, class_token: str, user_id: Optional[Any] = None):
        await websocket.accept()
        if class_token not in self.active_connections:
            self.active_connections[class_token] = []
        self.active_connections[class_token].append(websocket)
        if user_id is not None:
            uid = str(user_id)
            self.connection_users[id(websocket)] = uid
            room_users = self.room_user_sockets.setdefault(class_token, {})
            room_users.setdefault(uid, []).append(websocket)

    def disconnect(self, websocket: WebSocket, class_token: str):
        if class_token in self.active_connections:
            if websocket in self.active_connections[class_token]:
                self.active_connections[class_token].remove(websocket)
            if not self.active_connections[class_token]:
                del self.active_connections[class_token]
        uid = self.connection_users.pop(id(websocket), None)
        if uid is not None and class_token in self.room_user_sockets:
            user_sockets = self.room_user_sockets[class_token].get(uid)
            if user_sockets and websocket in user_sockets:
                user_sockets.remove(websocket)
            if user_sockets is not None and not user_sockets:
                del self.room_user_sockets[class_token][uid]
            if not self.room_user_sockets[class_token]:
                del self.room_user_sockets[class_token]

    def get_active_count(self, *room_keys: Optional[str]) -> int:
        """Count unique active WebSocket connections across room identifier keys."""
        seen_sockets = set()
        for key in room_keys:
            if not key:
                continue
            for ws in self.active_connections.get(key, []):
                seen_sockets.add(id(ws))
        return len(seen_sockets)

    async def send_to_user(
        self,
        message: dict,
        class_token: str,
        target_user_id: Any,
        exclude_websocket: Optional[WebSocket] = None,
    ) -> bool:
        """Send a targeted signaling message to a specific peer user_id in a room."""
        uid = str(target_user_id)
        sockets = list(self.room_user_sockets.get(class_token, {}).get(uid, []))
        delivered = False
        encoded = json.dumps(message)
        for connection in sockets:
            if exclude_websocket is not None and connection is exclude_websocket:
                continue
            try:
                await connection.send_text(encoded)
                delivered = True
            except Exception as e:
                logger.warning("WebSocket targeted send error: %s", e)
        return delivered

    async def broadcast(
        self,
        message: dict,
        class_token: str,
        exclude_websocket: Optional[WebSocket] = None,
    ):
        if class_token in self.active_connections:
            encoded = json.dumps(message)
            for connection in list(self.active_connections[class_token]):
                if exclude_websocket is not None and connection is exclude_websocket:
                    continue
                try:
                    await connection.send_text(encoded)
                except Exception as e:
                    logger.warning("WebSocket send error: %s", e)

manager = ConnectionManager()

def build_live_class_response(lc: LiveClass, db: Session) -> Dict[str, Any]:
    teacher = db.query(User).filter(User.id == lc.teacher_id).first()
    t_name = teacher.full_name if teacher else "Instructor"
    
    course_title = "General Lecture"
    if lc.course_id:
        from app.models.course import Course
        c = db.query(Course).filter(Course.id == lc.course_id).first()
        if c:
            course_title = c.title

    module_title = "Module Content"
    if lc.module_id:
        from app.models.course import Module
        m = db.query(Module).filter(Module.id == lc.module_id).first()
        if m:
            module_title = m.title

    active_quiz_data = None
    latest_quiz = db.query(ClassQuiz).filter(ClassQuiz.class_id == lc.id).order_by(ClassQuiz.id.desc()).first()
    if latest_quiz:
        active_quiz_data = {
            "quiz_id": latest_quiz.id,
            "topic": latest_quiz.topic,
            "difficulty": latest_quiz.difficulty,
            "questions": latest_quiz.questions_json or []
        }

    if (lc.status or "").upper() in ("ENDED", "CANCELLED"):
        active_participants_count = 0
    else:
        ws_count = manager.get_active_count(lc.join_token, lc.class_code)
        db_connected_count = (
            db.query(LiveClassParticipant)
            .filter(
                LiveClassParticipant.class_id == lc.id,
                LiveClassParticipant.connection_status == "CONNECTED",
            )
            .count()
        )
        active_participants_count = max(ws_count, db_connected_count)

    base = LiveClassResponse(
        id=lc.id,
        class_id=lc.id,
        room_id=lc.join_token,
        join_code=lc.class_code,
        teacher_id=lc.teacher_id,
        teacher_name=t_name,
        course_id=lc.course_id,
        course_title=course_title,
        module_id=lc.module_id,
        module_title=module_title,
        title=lc.title,
        description=lc.description,
        class_code=lc.class_code,
        join_token=lc.join_token,
        join_url=f"/live/{lc.join_token}",
        scheduled_at=lc.scheduled_at,
        started_at=lc.started_at,
        ended_at=lc.ended_at,
        status=lc.status,
        active_participants_count=active_participants_count,
        active_quiz=active_quiz_data
    ).model_dump()

    base.update({
        "mode": LiveClassService.get_class_mode(lc),
        "zoom_available": bool(lc.zoom_join_url),
        "zoom_meeting_id": lc.zoom_meeting_id,
        "zoom_join_url": lc.zoom_join_url,
        "zoom_status": ZoomService.get_zoom_status(),
    })
    return base

@router.get("/capabilities")
def get_live_class_capabilities(
    current_user: User = Depends(get_current_user)
):
    return {
        "default_mode": "webrtc",
        "supported_modes": ["webrtc", "zoom"],
        "webrtc": {
            "available": True,
            "label": "Built-in Native WebRTC Classroom",
        },
        "zoom": ZoomService.get_zoom_status(),
    }

@router.post("")
async def create_online_class(
    req: CreateLiveClassRequest,
    request: Request,
    mode: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    role_normalized = (current_user.role or "").strip().lower()
    auth_result = "ALLOWED" if role_normalized in ["teacher", "admin", "instructor", "educator"] else "DENIED"
    logger.info(
        "AUTH DEBUG user_id=%s jwt_sub=%s db_role=%s endpoint=POST /api/v1/live-classes authorization=%s",
        current_user.id, current_user.id, current_user.role, auth_result
    )

    if role_normalized not in ["teacher", "admin", "instructor", "educator"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to start an online class."
        )

    selected_mode = mode
    if not selected_mode:
        try:
            body = await request.json()
            if isinstance(body, dict):
                selected_mode = body.get("mode")
        except Exception:
            selected_mode = None

    try:
        live_class = LiveClassService.create_class(db, current_user.id, req, mode=selected_mode)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    return build_live_class_response(live_class, db)

@router.get("")
def list_live_classes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    role = _normalized_role(current_user)
    if role == "admin":
        classes = db.query(LiveClass).order_by(LiveClass.id.desc()).limit(20).all()
    elif role in TEACHER_ROLES:
        classes = (
            db.query(LiveClass)
            .filter(LiveClass.teacher_id == current_user.id)
            .order_by(LiveClass.id.desc())
            .limit(20)
            .all()
        )
    else:
        all_classes = db.query(LiveClass).order_by(LiveClass.id.desc()).all()
        classes = [c for c in all_classes if _is_user_authorized_for_class(db, c, current_user)][:20]
    return [build_live_class_response(c, db) for c in classes]


@router.get("/{class_id}")
def get_live_class_by_id(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")

    if not _is_user_authorized_for_class(db, lc, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this live class."
        )

    return build_live_class_response(lc, db)

@router.get("/join/{code}")
def get_join_info_by_code(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    res = LiveClassService.validate_join_token_or_code(db, code, user=current_user)
    if res.get("valid") and res.get("class_id"):
        lc = db.query(LiveClass).filter(LiveClass.id == res["class_id"]).first()
        if lc and not _is_user_authorized_for_class(db, lc, current_user):
            res = {"valid": False, "error_message": "You do not have access to this live class."}
    return {**JoinClassResponse(**res).model_dump(), **{
        k: res[k] for k in ("mode", "zoom_available", "zoom_meeting_id", "zoom_join_url") if k in res
    }}

@router.post("/validate-join")
def validate_join(
    req: ValidateJoinRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    res = LiveClassService.validate_join_token_or_code(db, req.token_or_code, user=current_user)
    if res.get("valid") and res.get("class_id"):
        lc = db.query(LiveClass).filter(LiveClass.id == res["class_id"]).first()
        if lc and not _is_user_authorized_for_class(db, lc, current_user):
            res = {"valid": False, "error_message": "You do not have access to this live class."}
    return {**JoinClassResponse(**res).model_dump(), **{
        k: res[k] for k in ("mode", "zoom_available", "zoom_meeting_id", "zoom_join_url") if k in res
    }}

@router.post("/{class_id}/join")
async def join_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")

    if not _is_admin(current_user) and not _is_user_authorized_for_class(db, lc, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must be enrolled in this course to join this live class."
        )

    # Enforce platform max_live_class_participants setting
    max_participants = 200
    try:
        from pathlib import Path
        import json
        settings_path = Path(__file__).resolve().parents[3] / "data" / "admin_settings.json"
        if settings_path.exists():
            stored_settings = json.loads(settings_path.read_text(encoding="utf-8"))
            if isinstance(stored_settings, dict) and isinstance(stored_settings.get("max_live_class_participants"), int):
                max_participants = max(2, stored_settings["max_live_class_participants"])
    except Exception:
        pass

    connected_count = db.query(LiveClassParticipant).filter(
        LiveClassParticipant.class_id == class_id,
        LiveClassParticipant.connection_status == "CONNECTED",
    ).count()
    if connected_count >= max_participants and not _is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Live class has reached the platform participant limit ({max_participants})."
        )
    
    participant = LiveClassService.join_class_session(db, current_user, class_id)
    payload = {
        "type": "PARTICIPANT_JOINED",
        "payload": {"student_id": current_user.id, "name": current_user.full_name},
    }
    await manager.broadcast(payload, lc.join_token)
    if lc.class_code:
        await manager.broadcast(payload, lc.class_code)

    return {
        "message": "Successfully joined class session",
        "class_id": class_id,
        "connection_status": participant.connection_status,
        "joined_at": participant.joined_at,
    }

@router.post("/{class_id}/leave")
async def leave_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    participant = LiveClassService.leave_class_session(db, current_user, class_id)

    if lc:
        payload = {
            "type": "PARTICIPANT_LEAVE",
            "payload": {"student_id": current_user.id, "name": current_user.full_name},
        }
        await manager.broadcast(payload, lc.join_token)
        if lc.class_code:
            await manager.broadcast(payload, lc.class_code)

    return {
        "message": "Successfully left class session",
        "class_id": class_id,
        "connection_status": participant.connection_status if participant else "DISCONNECTED",
        "attendance_duration_seconds": participant.attendance_duration_seconds if participant else 0.0,
    }

@router.get("/{class_id}/participants")
def get_class_participants(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")

    is_privileged = _is_host_or_admin(lc, current_user)
    if not is_privileged:
        has_joined = (
            db.query(LiveClassParticipant)
            .filter(
                LiveClassParticipant.class_id == class_id,
                LiveClassParticipant.student_id == current_user.id,
            )
            .first()
            is not None
        )
        if not (has_joined or _is_user_authorized_for_class(db, lc, current_user)):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to view class participants."
            )

    participants = db.query(LiveClassParticipant).filter(LiveClassParticipant.class_id == class_id).all()
    res = []
    for p in participants:
        st = db.query(User).filter(User.id == p.student_id).first()
        entry: Dict[str, Any] = {
            "participant_id": p.id,
            "student_id": p.student_id,
            "name": st.full_name if st else "Student",
            "joined_at": p.joined_at,
            "left_at": p.left_at,
            "connection_status": p.connection_status,
            "attendance_status": "Present" if (p.connection_status or "") == "CONNECTED" else "Left",
            "attendance_duration_seconds": p.attendance_duration_seconds
        }
        if is_privileged:
            entry["email"] = st.email if st else ""
        res.append(entry)
    return res

@router.post("/{class_id}/telemetry")
def record_telemetry(
    class_id: int,
    sample: ClassTelemetrySample,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    if not _is_user_authorized_for_class(db, lc, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this live class."
        )
    if not has_active_affective_consent(db, current_user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Affective telemetry consent has not been granted or was withdrawn."
        )
    sample.class_id = class_id
    LiveClassService.record_telemetry_sample(db, current_user.id, sample)
    return {"status": "ok"}

@router.get("/{class_id}/analytics", response_model=TeacherLiveAnalyticsResponse)
def get_teacher_analytics(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(
        lc,
        current_user,
        "Analytics and student telemetry details are restricted to the host teacher and administrators.",
    )

    analytics = LiveClassService.get_teacher_analytics(db, class_id)
    if not analytics:
        raise HTTPException(status_code=404, detail="Analytics unavailable.")
    return TeacherLiveAnalyticsResponse(**analytics)

@router.post("/{class_id}/ask-ai", response_model=ClassAIQueryResponse)
def ask_teacher_ai_assistant(
    class_id: int,
    req: ClassAIQueryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(
        lc,
        current_user,
        "AI teaching assistant is restricted to the host teacher and administrators.",
    )
    res = ClassAnalyticsAgent.query_assistant(db, class_id, req.question)
    return ClassAIQueryResponse(answer=res["answer"], cited_analytics=res["cited_analytics"])

@router.post("/{class_id}/quiz/launch", response_model=ClassQuizResponse)
def launch_class_quiz(
    class_id: int,
    req: LaunchClassQuizRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(lc, current_user, "Only the host teacher or an admin can launch class quizzes.")

    from app.schemas.ai import QuizGenerationRequest
    from app.services.gemini_service import GeminiService

    diff_str = (req.difficulty or "MEDIUM").upper()
    topic_prompt = req.topic
    if req.notes_text and len(req.notes_text.strip()) > 10:
        topic_prompt = f"{req.topic}\n\nLECTURE NOTES / TEXTBOOK EXTRACT:\n{req.notes_text.strip()[:3500]}"

    quiz_gen_req = QuizGenerationRequest(
        topic=topic_prompt,
        target_affect="CONFUSION" if diff_str == "ADAPTIVE" else diff_str,
        num_questions=req.num_questions or 3
    )

    quiz_data = GeminiService.generate_quiz(quiz_gen_req)

    new_quiz = ClassQuiz(
        class_id=class_id,
        topic=req.topic,
        difficulty=req.difficulty or "MEDIUM",
        questions_json=quiz_data.get("questions", [])
    )
    db.add(new_quiz)
    db.commit()
    db.refresh(new_quiz)

    # Broadcast QUIZ_LAUNCHED to all connected students
    quiz_payload = {
        "type": "QUIZ_LAUNCHED",
        "payload": {
            "quiz_id": new_quiz.id,
            "topic": new_quiz.topic,
            "difficulty": new_quiz.difficulty,
            "questions": new_quiz.questions_json
        }
    }
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if lc:
        import asyncio
        async def _do_broadcast():
            await manager.broadcast(quiz_payload, lc.join_token)
            room_id = getattr(lc, 'room_id', None)
            if room_id:
                await manager.broadcast(quiz_payload, room_id)

        try:
            loop = asyncio.get_running_loop()
            loop.create_task(_do_broadcast())
        except RuntimeError:
            try:
                asyncio.run(_do_broadcast())
            except Exception as broadcast_err:
                logger.warning("Quiz WebSocket broadcast error: %s", broadcast_err)

    return ClassQuizResponse(
        quiz_id=new_quiz.id,
        topic=new_quiz.topic,
        questions=new_quiz.questions_json
    )

@router.post("/{class_id}/quiz/submit", response_model=SubmitQuizResultResponse)
def submit_class_quiz(
    class_id: int,
    req: SubmitClassQuizRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    if not _is_user_authorized_for_class(db, lc, current_user):
        raise HTTPException(status_code=403, detail="You do not have access to this live class.")

    quiz = db.query(ClassQuiz).filter(ClassQuiz.id == req.quiz_id, ClassQuiz.class_id == class_id).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="Quiz not found.")

    questions = quiz.questions_json or []
    correct = 0
    for idx, q in enumerate(questions):
        correct_idx = q.get("correct_index", 0)
        if idx < len(req.answers) and req.answers[idx] == correct_idx:
            correct += 1

    total = len(questions) if len(questions) > 0 else 1
    pct = round((correct / total) * 100, 1)

    attempt = ClassQuizAttempt(
        quiz_id=quiz.id,
        student_id=current_user.id,
        score_percentage=pct,
        answers_json=req.answers
    )
    db.add(attempt)
    db.commit()

    recovery_status = "OPTIMAL_ENGAGEMENT_RESTORED" if pct >= 50.0 else "ADDITIONAL_EXPLANATION_RECOMMENDED"
    return SubmitQuizResultResponse(score_percentage=pct, affective_recovery_status=recovery_status)

@router.post("/{class_id}/start")
def start_live_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(lc, current_user, "Only the host teacher or an admin can start this class.")

    try:
        actor_id = lc.teacher_id if _is_admin(current_user) else current_user.id
        live_class = LiveClassService.start_live_class(db, actor_id, class_id)
        if _is_admin(current_user):
            from app.models.analytics import AuditLog
            db.add(AuditLog(user_id=current_user.id, action="LIVE_CLASS_START", details=f"Admin started live class {class_id} ({lc.title})"))
            db.commit()
        return {"message": "Class started successfully", "status": live_class.status, "class_id": class_id}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/{class_id}/end")
async def end_live_class(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(lc, current_user, "Only the host teacher or an admin can end this class.")

    role_normalized = _normalized_role(current_user)
    try:
        report = LiveClassService.end_live_class(
            db, current_user.id, class_id, actor_role=role_normalized
        )
        if _is_admin(current_user):
            from app.models.analytics import AuditLog
            db.add(AuditLog(user_id=current_user.id, action="LIVE_CLASS_END", details=f"Admin ended live class {class_id} ({lc.title})"))
            db.commit()
    except ValueError as e:
        raise HTTPException(status_code=403, detail=str(e))

    end_payload = {
        "type": "CLASS_ENDED",
        "payload": {
            "class_id": class_id,
            "status": "ENDED",
            "ended_at": lc.ended_at.isoformat() if lc.ended_at else None,
        },
    }
    await manager.broadcast(end_payload, lc.join_token)
    if lc.class_code:
        await manager.broadcast(end_payload, lc.class_code)

    return {
        "message": "Class ended successfully",
        "status": "ENDED",
        "class_id": class_id,
        "report_id": report.id,
    }

@router.get("/{class_id}/report")
def get_class_report(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(lc, current_user, "Only the host teacher or an admin can view the class report.")

    report = db.query(ClassReport).filter(ClassReport.class_id == class_id).first()
    if not report:
        if lc.status != "ENDED":
            raise HTTPException(status_code=404, detail="Report is not available until the class has ended.")
        report = LiveClassService.end_live_class(db, lc.teacher_id, class_id)

    return {
        "class_id": report.class_id,
        "summary": report.summary,
        "total_enrolled": report.total_enrolled,
        "attended_count": report.attended_count,
        "average_attendance_pct": report.average_attendance_pct,
        "average_engagement": report.average_engagement,
        "average_focus": report.average_focus,
        "average_confusion": report.average_confusion,
        "average_distraction": report.average_distraction,
        "average_cognitive_load": report.average_cognitive_load,
        "topic_analysis": report.topic_analysis_json,
        "difficult_sections": report.difficult_sections_json,
        "quiz_performance": report.quiz_performance_json,
        "ai_recommendations": report.ai_recommendations_json
    }

@router.get("/{class_id}/student-report/{student_id}")
def get_individual_student_report(
    class_id: int,
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    if not (_is_host_or_admin(lc, current_user) or current_user.id == student_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view this student's report."
        )
    report = LiveClassService.get_individual_student_report(db, class_id, student_id)
    if not report:
        raise HTTPException(status_code=404, detail="Student report not found for this class.")
    return report

from fastapi.responses import Response

@router.get("/{class_id}/export-csv")
def export_class_report_csv(
    class_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    if not lc:
        raise HTTPException(status_code=404, detail="Live class not found.")
    _require_host_or_admin(lc, current_user, "Only the host teacher or an admin can export class reports.")

    analytics = LiveClassService.get_teacher_analytics(db, class_id)

    def _fmt_pct(val: Any) -> str:
        return f"{val}%" if val is not None else "No telemetry"

    csv_lines = [
        "Edu-Flow Live Class Student Interest Telemetry Report",
        f"Class ID,{class_id}",
        f"Class Title,{lc.title}",
        f"Total Participants,{analytics.get('total_participants', 0)}",
        f"Average Class Interest %,{_fmt_pct(analytics.get('avg_engagement'))}",
        f"Average Focus %,{_fmt_pct(analytics.get('avg_focus'))}",
        f"Average Confusion %,{_fmt_pct(analytics.get('avg_confusion'))}",
        "",
        "Student ID,Student Name,Email,Interest Score %,State"
    ]

    for st in analytics.get("student_cards", []):
        csv_lines.append(f"{st.get('student_id')},\"{st.get('name')}\",\"{st.get('email')}\",{_fmt_pct(st.get('engagement_score'))},{st.get('state')}")

    csv_content = "\n".join(csv_lines)
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=class_{class_id}_interest_report.csv"}
    )

def _resolve_ws_user(websocket: WebSocket, db: Session) -> Optional[User]:
    token = (websocket.query_params.get("token") or "").strip()
    if not token:
        return None
    payload = decode_token(token)
    if not payload or payload.get("type") != "access" or not payload.get("sub"):
        return None
    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError):
        return None
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        return None
    return user


async def _handle_classroom_ws(websocket: WebSocket, room_key: str, db: Session):
    ws_user = _resolve_ws_user(websocket, db)
    if ws_user is None:
        await websocket.close(code=4001, reason="Authentication required.")
        return

    trimmed = room_key.strip()
    lc = db.query(LiveClass).filter(
        (LiveClass.join_token == trimmed) | (LiveClass.class_code == trimmed.upper())
    ).first()

    if not lc or (lc.status or "").upper() in ("ENDED", "CANCELLED"):
        await websocket.close(code=4003, reason="Live class is ended or unavailable.")
        return

    if not _is_user_authorized_for_class(db, lc, ws_user):
        await websocket.close(code=4003, reason="You are not authorized to join this live class.")
        return

    await manager.connect(websocket, room_key, user_id=ws_user.id)

    if _normalized_role(ws_user) == "student":
        try:
            LiveClassService.join_class_session(db, ws_user, lc.id)
            await manager.broadcast(
                {
                    "type": "PARTICIPANT_JOINED",
                    "payload": {
                        "user_id": str(ws_user.id),
                        "student_id": ws_user.id,
                        "name": ws_user.full_name,
                    },
                },
                room_key,
            )
        except Exception as join_err:
            logger.warning("WS participant join tracking error: %s", join_err)

    try:
        while True:
            data_text = await websocket.receive_text()
            try:
                msg = json.loads(data_text)
                if not isinstance(msg, dict):
                    continue
                msg_type = msg.get("type")
                payload = msg.get("payload")
                if msg_type in ("OFFER", "ANSWER", "ICE_CANDIDATE"):
                    msg["sender_user_id"] = str(ws_user.id)
                    if isinstance(payload, dict):
                        payload["sender_user_id"] = str(ws_user.id)
                    target_user_id = msg.get("target_user_id")
                    if target_user_id is None and isinstance(payload, dict):
                        target_user_id = payload.get("target_user_id")
                    if target_user_id is not None:
                        await manager.send_to_user(
                            msg,
                            room_key,
                            str(target_user_id),
                            exclude_websocket=websocket,
                        )
                    else:
                        await manager.broadcast(msg, room_key, exclude_websocket=websocket)
                else:
                    await manager.broadcast(msg, room_key)
            except Exception as parse_err:
                logger.warning("Invalid WebSocket JSON message: %s", parse_err)
    except WebSocketDisconnect:
        manager.disconnect(websocket, room_key)
        leave_payload: Dict[str, Any] = {
            "type": "PARTICIPANT_LEAVE",
            "payload": {
                "user_id": str(ws_user.id),
                "name": ws_user.full_name,
            },
        }
        if _normalized_role(ws_user) == "student":
            try:
                LiveClassService.leave_class_session(db, ws_user, lc.id)
                leave_payload["payload"]["student_id"] = ws_user.id
            except Exception as leave_err:
                logger.warning("WS participant disconnect tracking error: %s", leave_err)
        await manager.broadcast(leave_payload, room_key, exclude_websocket=websocket)


@router.websocket("/ws/{class_token}")
async def live_class_websocket_signaling(
    websocket: WebSocket,
    class_token: str,
    db: Session = Depends(get_db),
):
    await _handle_classroom_ws(websocket, class_token, db)


@router.websocket("/ws/class/{room_id}")
async def live_class_room_signaling(
    websocket: WebSocket,
    room_id: str,
    db: Session = Depends(get_db),
):
    await _handle_classroom_ws(websocket, room_id, db)
