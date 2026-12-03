import uuid
import random
import string
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any, Optional
from sqlalchemy.orm import Session
from app.models.live_class import (
    LiveClass, LiveClassParticipant, ClassEngagementSample,
    ClassEvent, ClassQuiz, ClassQuizAttempt, ClassReport
)
from app.models.user import User
from app.models.course import Course, Module
from app.schemas.live_class import CreateLiveClassRequest, ClassTelemetrySample

logger = logging.getLogger(__name__)

def generate_class_code() -> str:
    prefix = "".join(random.choices(string.ascii_uppercase, k=2))
    nums = "".join(random.choices(string.digits, k=4))
    suffix = random.choice(string.ascii_uppercase)
    return f"{prefix}{nums}{suffix}"

from app.services.zoom_service import ZoomService

def _as_utc(dt: datetime) -> datetime:
    """Normalize a naive (SQLite) or aware datetime to UTC-aware."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


class LiveClassService:
    @staticmethod
    def get_class_mode(live_class: LiveClass) -> str:
        """Return 'zoom' only when a real Zoom join URL is attached; otherwise 'webrtc'."""
        if live_class.zoom_join_url and live_class.zoom_meeting_id:
            return "zoom"
        return "webrtc"

    @staticmethod
    def create_class(
        db: Session,
        teacher_id: int,
        req: CreateLiveClassRequest,
        mode: Optional[str] = None,
    ) -> LiveClass:
        requested_mode = (mode or "webrtc").strip().lower()
        if requested_mode not in ("webrtc", "zoom"):
            raise ValueError("Invalid live class mode. Must be 'webrtc' or 'zoom'.")

        zoom_meeting_id = None
        zoom_passcode = None
        zoom_join_url = None
        zoom_start_url = None

        if requested_mode == "zoom":
            zoom_data = ZoomService.create_zoom_meeting(req.title)
            if not zoom_data.get("available"):
                raise ValueError(
                    zoom_data.get("error")
                    or "Zoom mode is unavailable because Zoom credentials are not configured."
                )
            zoom_meeting_id = zoom_data.get("zoom_meeting_id")
            zoom_passcode = zoom_data.get("zoom_passcode")
            zoom_join_url = zoom_data.get("zoom_join_url")
            zoom_start_url = zoom_data.get("zoom_start_url")

        code = generate_class_code()
        token = uuid.uuid4().hex

        new_class = LiveClass(
            teacher_id=teacher_id,
            course_id=req.course_id,
            module_id=req.module_id,
            title=req.title,
            description=req.description,
            class_code=code,
            join_token=token,
            scheduled_at=req.scheduled_at or datetime.now(timezone.utc),
            started_at=datetime.now(timezone.utc) if req.start_now else None,
            status="LIVE" if req.start_now else "SCHEDULED",
            zoom_meeting_id=zoom_meeting_id,
            zoom_passcode=zoom_passcode,
            zoom_join_url=zoom_join_url,
            zoom_start_url=zoom_start_url,
        )
        db.add(new_class)
        db.commit()
        db.refresh(new_class)
        return new_class

    @staticmethod
    def validate_join_token_or_code(db: Session, token_or_code: str, user: Optional[User] = None) -> Dict[str, Any]:
        trimmed = token_or_code.strip()
        live_class = db.query(LiveClass).filter(
            (LiveClass.join_token == trimmed) | (LiveClass.class_code == trimmed.upper())
        ).first()

        if not live_class:
            return {"valid": False, "error_message": "Class code or join link not found."}

        if live_class.status == "ENDED":
            return {"valid": False, "error_message": "This live class has already ended."}

        if live_class.status == "CANCELLED":
            return {"valid": False, "error_message": "This live class was cancelled."}

        # Admin Restriction: Admin cannot join live classes as participants
        if user and (user.role or "").strip().lower() == "admin":
            return {
                "valid": False,
                "error_message": "Administrators cannot join live classes as student participants. Use the Admin Dashboard to monitor live classes."
            }

        # Course Entitlement Verification: Class code or join token cannot bypass enrollment
        if user and live_class.course_id:
            from app.services.course_security import CourseSecurityService
            if not CourseSecurityService.is_user_entitled_to_course(db, user, live_class.course_id):
                return {
                    "valid": False,
                    "error_message": "You do not have access to the course associated with this live class."
                }

        teacher = db.query(User).filter(User.id == live_class.teacher_id).first()
        teacher_name = teacher.full_name if teacher else "Instructor"
        
        course_title = "General Lecture"
        if live_class.course_id:
            c = db.query(Course).filter(Course.id == live_class.course_id).first()
            if c:
                course_title = c.title

        module_title = "Module Content"
        if live_class.module_id:
            m = db.query(Module).filter(Module.id == live_class.module_id).first()
            if m:
                module_title = m.title

        # Check if an active ClassQuiz exists for this class
        active_quiz_data = None
        from app.models.live_class import ClassQuiz
        latest_quiz = db.query(ClassQuiz).filter(ClassQuiz.class_id == live_class.id).order_by(ClassQuiz.id.desc()).first()
        if latest_quiz:
            active_quiz_data = {
                "quiz_id": latest_quiz.id,
                "topic": latest_quiz.topic,
                "difficulty": latest_quiz.difficulty,
                "questions": latest_quiz.questions_json or []
            }

        return {
            "valid": True,
            "class_id": live_class.id,
            "join_token": live_class.join_token,
            "class_code": live_class.class_code,
            "title": live_class.title,
            "teacher_name": teacher_name,
            "course_title": course_title,
            "module_title": module_title,
            "status": live_class.status,
            "mode": LiveClassService.get_class_mode(live_class),
            "zoom_available": bool(live_class.zoom_join_url),
            "zoom_meeting_id": live_class.zoom_meeting_id,
            "zoom_join_url": live_class.zoom_join_url,
            "active_quiz": active_quiz_data
        }

    @staticmethod
    def join_class_session(db: Session, student: User, class_id: int) -> LiveClassParticipant:
        from fastapi import HTTPException, status

        if (student.role or "").strip().lower() == "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrators cannot join live classes as student participants. Use Admin Live Class Monitoring."
            )

        live_class = db.query(LiveClass).filter(LiveClass.id == class_id).first()
        if not live_class:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Live class not found.")

        if (live_class.status or "").upper() in ("ENDED", "CANCELLED"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot join a live class that has already ended or been cancelled."
            )

        participant = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == class_id,
            LiveClassParticipant.student_id == student.id
        ).first()

        now = datetime.now(timezone.utc)
        if not participant:
            participant = LiveClassParticipant(
                class_id=class_id,
                student_id=student.id,
                joined_at=now,
                connection_status="CONNECTED"
            )
            db.add(participant)
        else:
            if participant.connection_status != "CONNECTED":
                participant.joined_at = now
                participant.left_at = None
            elif not participant.joined_at:
                participant.joined_at = now
            participant.connection_status = "CONNECTED"

        event = ClassEvent(
            class_id=class_id,
            student_id=student.id,
            event_type="JOIN",
            metadata_json={"student_name": student.full_name, "email": student.email}
        )
        db.add(event)
        db.commit()
        db.refresh(participant)
        return participant

    @staticmethod
    def leave_class_session(db: Session, user: User, class_id: int) -> Optional[LiveClassParticipant]:
        participant = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == class_id,
            LiveClassParticipant.student_id == user.id
        ).first()

        if not participant:
            return None

        now = datetime.now(timezone.utc)
        if participant.connection_status == "CONNECTED" and participant.joined_at:
            session_seconds = max(0.0, (now - _as_utc(participant.joined_at)).total_seconds())
            participant.attendance_duration_seconds = round(
                (participant.attendance_duration_seconds or 0.0) + session_seconds, 2
            )
        participant.connection_status = "DISCONNECTED"
        participant.left_at = now

        event = ClassEvent(
            class_id=class_id,
            student_id=user.id,
            event_type="LEAVE",
            metadata_json={"student_name": user.full_name, "email": user.email}
        )
        db.add(event)
        db.commit()
        db.refresh(participant)
        return participant

    @staticmethod
    def record_telemetry_sample(db: Session, student_id: int, sample: ClassTelemetrySample):
        # Infer primary state
        primary = sample.primary_state
        if not sample.webcam_active:
            primary = "UNKNOWN"

        focus = getattr(sample, "focus_score", getattr(sample, "attention", 0.85))
        confusion = getattr(sample, "confusion_score", getattr(sample, "confusion", 0.15))
        distraction = getattr(sample, "distraction_score", getattr(sample, "distraction", 0.05))
        cognitive_load = getattr(sample, "cognitive_load_score", getattr(sample, "cognitive_load", 0.40))
        engagement = getattr(sample, "engagement_score", getattr(sample, "engagement", 0.85))

        record = ClassEngagementSample(
            class_id=sample.class_id,
            student_id=student_id,
            timestamp_seconds=sample.timestamp_seconds,
            focus_score=focus,
            confusion_score=confusion,
            distraction_score=distraction,
            cognitive_load_score=cognitive_load,
            engagement_score=engagement,
            primary_state=primary
        )
        db.add(record)
        db.commit()

    @staticmethod
    def get_teacher_analytics(db: Session, class_id: int) -> Dict[str, Any]:
        live_class = db.query(LiveClass).filter(LiveClass.id == class_id).first()
        if not live_class:
            return {}

        participants = db.query(LiveClassParticipant).filter(LiveClassParticipant.class_id == class_id).all()
        samples = db.query(ClassEngagementSample).filter(ClassEngagementSample.class_id == class_id).all()
        events = db.query(ClassEvent).filter(ClassEvent.class_id == class_id).all()

        total_part = len(participants)
        active_cams = len(set(s.student_id for s in samples if s.primary_state != "UNKNOWN"))

        has_telemetry = len(samples) > 0
        if has_telemetry:
            avg_eng = round(sum(s.engagement_score for s in samples) / len(samples) * 100, 1)
            avg_foc = round(sum(s.focus_score for s in samples) / len(samples) * 100, 1)
            avg_conf = round(sum(s.confusion_score for s in samples) / len(samples) * 100, 1)
            avg_dist = round(sum(s.distraction_score for s in samples) / len(samples) * 100, 1)
            avg_cog = round(sum(s.cognitive_load_score for s in samples) / len(samples) * 100, 1)
        else:
            avg_eng = avg_foc = avg_conf = avg_dist = avg_cog = None

        # Build timeline chart strictly from persisted telemetry samples
        timeline = []
        if has_telemetry:
            max_ts = max(s.timestamp_seconds for s in samples)
            max_minute = max(5, int(max_ts // 60) + 5)
            for minute in range(0, min(max_minute, 120), 5):
                minute_samples = [s for s in samples if minute * 60 <= s.timestamp_seconds < (minute + 5) * 60]
                if minute_samples:
                    eng_val = round(sum(s.engagement_score for s in minute_samples) / len(minute_samples) * 100, 1)
                    conf_val = round(sum(s.confusion_score for s in minute_samples) / len(minute_samples) * 100, 1)
                    timeline.append({"time": f"{10 + (minute // 60):02d}:{minute % 60:02d}", "engagement": eng_val, "confusion": conf_val})

        # Build student cards
        student_cards = []
        for p in participants:
            st = db.query(User).filter(User.id == p.student_id).first()
            if not st:
                continue
            st_samples = [s for s in samples if s.student_id == st.id]
            if st_samples:
                st_eng = round(sum(s.engagement_score for s in st_samples) / len(st_samples) * 100, 1)
                st_foc = round(sum(s.focus_score for s in st_samples) / len(st_samples) * 100, 1)
                st_conf = round(sum(s.confusion_score for s in st_samples) / len(st_samples) * 100, 1)
                st_cog = round(sum(s.cognitive_load_score for s in st_samples) / len(st_samples) * 100, 1)
                st_state = st_samples[-1].primary_state
            else:
                st_eng = st_foc = st_conf = st_cog = None
                st_state = "NO_TELEMETRY"
            
            student_cards.append({
                "student_id": st.id,
                "name": st.full_name,
                "email": st.email,
                "role": st.role,
                "attendance_status": "Present" if (p.connection_status or "CONNECTED") == "CONNECTED" else "Left",
                "connection_status": p.connection_status or "CONNECTED",
                "joined_at": p.joined_at.isoformat() if p.joined_at else None,
                "has_telemetry": len(st_samples) > 0,
                "engagement_score": st_eng,
                "focus_score": st_foc,
                "confusion_score": st_conf,
                "cognitive_load_score": st_cog,
                "state": st_state
            })

        confusion_hotspot = (
            has_telemetry
            and ((avg_conf is not None and avg_conf >= 40.0) or sum(1 for s in samples if s.confusion_score >= 0.55) >= 3)
        )

        recent_evs = []
        for e in events[-5:]:
            st_user = db.query(User).filter(User.id == e.student_id).first() if e.student_id else None
            recent_evs.append({
                "type": e.event_type,
                "student": st_user.full_name if st_user else "System",
                "details": e.metadata_json or {},
                "timestamp": e.timestamp.strftime("%H:%M:%S")
            })

        active_count = len([c for c in student_cards if c.get("connection_status") == "CONNECTED"])
        return {
            "class_id": class_id,
            "status": live_class.status,
            "total_participants": active_count,
            "camera_active_count": len([c for c in student_cards if c["state"] not in ("UNKNOWN", "NO_TELEMETRY")]),
            "has_telemetry": has_telemetry,
            "avg_engagement": avg_eng,
            "avg_focus": avg_foc,
            "avg_confusion": avg_conf,
            "avg_distraction": avg_dist,
            "avg_cognitive_load": avg_cog,
            "engagement_timeline": timeline,
            "heatmap_timeline": timeline,
            "student_cards": student_cards,
            "recent_events": recent_evs,
            "confusion_hotspot_detected": confusion_hotspot,
            "recommended_intervention": "Re-explain key concept with an analogy or launch a quick micro-quiz." if confusion_hotspot else None
        }

    @staticmethod
    def start_live_class(db: Session, teacher_id: int, class_id: int) -> LiveClass:
        live_class = db.query(LiveClass).filter(LiveClass.id == class_id).first()
        if not live_class:
            raise ValueError("Live class not found.")

        if live_class.teacher_id != teacher_id:
            raise ValueError("Unauthorized to start this class.")

        live_class.status = "LIVE"
        if not live_class.started_at:
            live_class.started_at = datetime.now(timezone.utc)

        db.commit()
        db.refresh(live_class)
        return live_class

    @staticmethod
    def end_live_class(
        db: Session,
        teacher_id: int,
        class_id: int,
        actor_role: Optional[str] = None,
    ) -> ClassReport:
        live_class = db.query(LiveClass).filter(LiveClass.id == class_id).first()
        if not live_class:
            raise ValueError("Live class not found.")

        is_admin = (actor_role or "").strip().lower() == "admin"
        if live_class.teacher_id != teacher_id and not is_admin:
            raise ValueError("Unauthorized to end this live class.")

        now = datetime.now(timezone.utc)
        live_class.status = "ENDED"
        live_class.ended_at = now

        # Compute attendance duration and mark all participants disconnected
        participants = db.query(LiveClassParticipant).filter(LiveClassParticipant.class_id == class_id).all()
        for p in participants:
            if p.connection_status == "CONNECTED" and p.joined_at:
                session_seconds = max(0.0, (now - _as_utc(p.joined_at)).total_seconds())
                p.attendance_duration_seconds = round(
                    (p.attendance_duration_seconds or 0.0) + session_seconds, 2
                )
            if not p.left_at or p.connection_status == "CONNECTED":
                p.left_at = now
            p.connection_status = "DISCONNECTED"

        db.add(ClassEvent(
            class_id=class_id,
            student_id=teacher_id,
            event_type="CLASS_ENDED",
            metadata_json={"ended_by_id": teacher_id, "ended_by_role": actor_role or "teacher"},
        ))

        # Build post-class report strictly from persisted attendance, telemetry & quiz evidence
        analytics = LiveClassService.get_teacher_analytics(db, class_id)
        attended_count = len(participants)
        if live_class.course_id:
            from app.models.course import Enrollment
            enrolled_count = db.query(Enrollment).filter(Enrollment.course_id == live_class.course_id).count()
        else:
            enrolled_count = attended_count

        avg_attendance_pct = round((attended_count / enrolled_count) * 100, 1) if enrolled_count > 0 else 0.0
        has_telemetry = bool(analytics.get("has_telemetry"))

        class_quizzes = db.query(ClassQuiz).filter(ClassQuiz.class_id == class_id).all()
        quiz_ids = [q.id for q in class_quizzes]
        quiz_attempts = (
            db.query(ClassQuizAttempt).filter(ClassQuizAttempt.quiz_id.in_(quiz_ids)).all()
            if quiz_ids else []
        )
        avg_quiz_pct = (
            round(sum(a.score_percentage for a in quiz_attempts) / len(quiz_attempts), 1)
            if quiz_attempts else None
        )

        if attended_count == 0:
            summary = f"Post-Class Report for '{live_class.title}'. No students attended this session; no attendance or behavioral telemetry was recorded."
        elif not has_telemetry:
            summary = f"Post-Class Report for '{live_class.title}'. {attended_count} student(s) attended; no webcam behavioral telemetry was recorded."
        else:
            summary = (
                f"Post-Class Report for '{live_class.title}'. {attended_count} student(s) attended "
                f"with {analytics.get('avg_engagement')}% average engagement."
            )

        difficult_sections = []
        if analytics.get("confusion_hotspot_detected"):
            difficult_sections.append(f"Confusion hotspot detected during '{live_class.title}' telemetry window.")

        ai_recommendations = []
        if analytics.get("recommended_intervention"):
            ai_recommendations.append(analytics["recommended_intervention"])
        if avg_quiz_pct is not None and avg_quiz_pct < 70.0:
            ai_recommendations.append(f"In-class quiz average was {avg_quiz_pct}% — review missed questions in the next session.")

        report = db.query(ClassReport).filter(ClassReport.class_id == class_id).first()
        if not report:
            report = ClassReport(
                class_id=class_id,
                summary=summary,
                total_enrolled=enrolled_count,
                attended_count=attended_count,
                average_attendance_pct=avg_attendance_pct,
                average_engagement=analytics.get("avg_engagement"),
                average_focus=analytics.get("avg_focus"),
                average_confusion=analytics.get("avg_confusion"),
                average_distraction=analytics.get("avg_distraction"),
                average_cognitive_load=analytics.get("avg_cognitive_load"),
                topic_analysis_json=[],
                difficult_sections_json=difficult_sections,
                quiz_performance_json={
                    "average_score_pct": avg_quiz_pct,
                    "quizzes_launched": len(class_quizzes),
                    "attempts_count": len(quiz_attempts),
                },
                ai_recommendations_json=ai_recommendations,
            )
            db.add(report)

        db.commit()
        db.refresh(report)
        return report

    @staticmethod
    def get_individual_student_report(db: Session, class_id: int, student_id: int) -> Dict[str, Any]:
        student = db.query(User).filter(User.id == student_id).first()
        live_class = db.query(LiveClass).filter(LiveClass.id == class_id).first()
        if not student or not live_class:
            return {}

        participant = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == class_id,
            LiveClassParticipant.student_id == student_id
        ).first()

        samples = db.query(ClassEngagementSample).filter(
            ClassEngagementSample.class_id == class_id,
            ClassEngagementSample.student_id == student_id
        ).all()

        events = db.query(ClassEvent).filter(
            ClassEvent.class_id == class_id,
            ClassEvent.student_id == student_id
        ).all()

        attempts = db.query(ClassQuizAttempt).filter(
            ClassQuizAttempt.student_id == student_id,
            ClassQuizAttempt.quiz_id.in_(
                db.query(ClassQuiz.id).filter(ClassQuiz.class_id == class_id)
            )
        ).all()

        active_samples = [s for s in samples if s.primary_state != "UNKNOWN"]
        webcam_available = len(active_samples) > 0

        if webcam_available:
            avg_eng = round(sum(s.engagement_score for s in active_samples) / len(active_samples) * 100, 1)
            avg_foc = round(sum(s.focus_score for s in active_samples) / len(active_samples) * 100, 1)
            avg_conf = round(sum(s.confusion_score for s in active_samples) / len(active_samples) * 100, 1)
            avg_dist = round(sum(s.distraction_score for s in active_samples) / len(active_samples) * 100, 1)
            avg_cog = round(sum(s.cognitive_load_score for s in active_samples) / len(active_samples) * 100, 1)
            conf_events = sum(1 for s in active_samples if s.confusion_score >= 0.50)
            high_cog_events = sum(1 for s in active_samples if s.cognitive_load_score >= 0.65)
        else:
            avg_eng = avg_foc = avg_conf = avg_dist = avg_cog = None
            conf_events, high_cog_events = 0, 0

        duration_sec = float(participant.attendance_duration_seconds) if (participant and participant.attendance_duration_seconds is not None) else 0.0
        duration_min = int(duration_sec // 60)
        attendance_str = f"{duration_min} min" if participant else "Not attended"

        quiz_score_pct = round(sum(a.score_percentage for a in attempts) / len(attempts), 1) if attempts else None
        quiz_score_str = f"{quiz_score_pct}%" if quiz_score_pct is not None else "No quiz attempts"

        questions_asked_count = sum(1 for e in events if e.event_type == "QUESTION")
        interventions_count = sum(1 for e in events if e.event_type == "INTERVENTION")

        course_title = "General Lecture"
        if live_class.course_id:
            c = db.query(Course).filter(Course.id == live_class.course_id).first()
            if c:
                course_title = c.title

        module_title = "Module Content"
        if live_class.module_id:
            m = db.query(Module).filter(Module.id == live_class.module_id).first()
            if m:
                module_title = m.title

        topic_analysis = []
        recommendations = []
        if conf_events > 0:
            recommendations.append("Follow up on moments where confusion telemetry peaked during the session.")
        if quiz_score_pct is not None and quiz_score_pct < 70.0:
            recommendations.append(f"Review in-class quiz concepts (scored {quiz_score_pct}%).")

        return {
            "student_id": student.id,
            "student_name": student.full_name,
            "email": student.email,
            "class_id": class_id,
            "class_title": live_class.title,
            "course_title": course_title,
            "module_title": module_title,
            "attendance": attendance_str,
            "webcam_status": "ACTIVE" if webcam_available else "UNAVAILABLE (Camera OFF)",
            "average_engagement_pct": avg_eng,
            "average_focus_pct": avg_foc,
            "average_confusion_pct": avg_conf,
            "average_distraction_pct": avg_dist,
            "average_cognitive_load_pct": avg_cog,
            "confusion_events_count": conf_events,
            "high_cognitive_load_events_count": high_cog_events,
            "quiz_score": quiz_score_str,
            "questions_asked": questions_asked_count,
            "interventions_received": interventions_count,
            "recovery_status": (
                "GOOD_RECOVERY" if (quiz_score_pct is not None and quiz_score_pct >= 70.0)
                else ("NEEDS_REVIEW" if quiz_score_pct is not None else "NO_QUIZ_DATA")
            ),
            "topic_analysis": topic_analysis,
            "recommendations": recommendations,
        }
