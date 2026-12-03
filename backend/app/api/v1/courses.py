from typing import List, Optional
from datetime import datetime, timedelta, timezone
import math
import uuid
from fastapi import APIRouter, Depends, HTTPException, status, Query, Body
from sqlalchemy import inspect, text, func
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from app.core.database import get_db
from app.api.deps import get_current_user, get_optional_current_user
from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.analytics import AuditLog
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt, ProctoringEvent, ProctoringRetryApproval
from app.schemas.course import (
    CourseCreate,
    CourseUpdate,
    CourseResponse,
    ModuleCreate,
    ModuleUpdate,
    ModuleResponse,
    ModuleReorderRequest,
    EnrollmentResponse,
    ProgressUpdate,
    FinalAssessmentConfigureRequest,
    FinalAssessmentStudentView,
    FinalAssessmentQuestionOut,
    FinalAssessmentSubmissionRequest,
    FinalAssessmentSubmissionResponse,
    FinalAssessmentStartRequest,
    FinalAssessmentStartResponse,
    ProctoringEventCreateRequest,
    ProctoringEventOut,
    ProctoringAttemptSummary,
    StudentProctoringSummaryResponse,
    TeacherProctoringReportResponse,
    ProctoringRetryApprovalRequest,
)
from app.core.rbac import allow_teacher, allow_student

router = APIRouter(prefix="/courses", tags=["Courses"])

from app.services.course_security import CourseSecurityService

@router.get("", response_model=List[CourseResponse])
@router.get("/", response_model=List[CourseResponse])
def list_courses(
    teacher_id: Optional[int] = Query(None),
    status: Optional[str] = Query(None),
    mine: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_current_user),
):
    query = db.query(Course)
    if mine:
        if not current_user:
            raise HTTPException(status_code=401, detail="Authentication required")
        query = query.filter(Course.teacher_id == current_user.id)
    elif teacher_id is not None:
        query = query.filter(Course.teacher_id == teacher_id)

    role = (current_user.role or "").strip().lower() if current_user else ""
    if status is not None:
        if status.strip().lower() != "published" and not mine and role not in ["admin", "teacher", "instructor", "educator"]:
            raise HTTPException(status_code=403, detail="Only instructors and admins can view non-published courses")
        query = query.filter(Course.status == status)
    elif not mine and role not in ["admin", "teacher", "instructor", "educator"]:
        query = query.filter(Course.status == "published")

    courses = query.all()
    course_ids = [c.id for c in courses]
    final_course_ids = set()
    module_counts = {}
    instructor_names = {}
    enrolled_ids = set()

    if course_ids:
        final_course_ids = {
            row[0]
            for row in db.query(Quiz.course_id)
            .filter(Quiz.course_id.in_(course_ids), Quiz.is_final_assessment == True)
            .all()
        }
        module_counts = {
            row[0]: int(row[1])
            for row in db.query(Module.course_id, func.count(Module.id))
            .filter(Module.course_id.in_(course_ids))
            .group_by(Module.course_id)
            .all()
        }
        teacher_ids = list({c.teacher_id for c in courses if c.teacher_id is not None})
        if teacher_ids:
            instructor_names = {
                row[0]: row[1]
                for row in db.query(User.id, User.full_name)
                .filter(User.id.in_(teacher_ids))
                .all()
            }
        if current_user is not None:
            enrolled_ids = {
                row[0]
                for row in db.query(Enrollment.course_id)
                .filter(Enrollment.student_id == current_user.id, Enrollment.course_id.in_(course_ids))
                .all()
            }

    result = []
    for c in courses:
        # Public listing contains safe metadata only - modules stripped to prevent data leakage
        c.modules = []
        c.is_enrolled = c.id in enrolled_ids
        c.has_final_assessment = c.id in final_course_ids
        c.module_count = module_counts.get(c.id, 0)
        c.instructor_name = instructor_names.get(c.teacher_id)
        result.append(c)
    return result

@router.get("/enrollments/my", response_model=List[EnrollmentResponse])
def get_my_enrollments(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return db.query(Enrollment).filter(Enrollment.student_id == current_user.id).all()

@router.get("/certificates/my")
def get_my_certificates_top(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    from app.models.course import Certificate
    certs = db.query(Certificate).filter(Certificate.student_id == current_user.id).all()
    results = []
    for cert in certs:
        course = db.query(Course).filter(Course.id == cert.course_id).first()
        results.append({
            "certificate_id": cert.id,
            "certificate_code": cert.certificate_code,
            "course_id": cert.course_id,
            "course_title": course.title if course else "Course Certificate",
            "course_category": course.category if course else "Computer Science",
            "student_name": current_user.full_name,
            "student_email": current_user.email,
            "issued_at": cert.issued_at.isoformat() if cert.issued_at else datetime.now(timezone.utc).replace(tzinfo=None).isoformat(),
            "status": "ISSUED"
        })
    return results

@router.get("/{course_id}", response_model=CourseResponse)
def get_course(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    is_entitled = CourseSecurityService.is_user_entitled_to_course(db, current_user, course.id)
    if is_entitled:
        course.is_enrolled = True
        course.modules = db.query(Module).filter(Module.course_id == course.id).order_by(Module.order).all()
    else:
        course.is_enrolled = False
        # Strip protected modules & lessons for non-entitled users
        course.modules = []

    return course

@router.get("/{course_id}/modules", response_model=List[ModuleResponse])
@router.get("/{course_id}/lessons", response_model=List[ModuleResponse])
def get_course_modules(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    CourseSecurityService.verify_course_entitlement(db, current_user, course_id)
    return db.query(Module).filter(Module.course_id == course_id).order_by(Module.order).all()

from app.services.video_service import auto_fetch_youtube_transcript

@router.post("", response_model=CourseResponse, dependencies=[Depends(allow_teacher)])
@router.post("/", response_model=CourseResponse, dependencies=[Depends(allow_teacher)])
def create_course(
    course_in: CourseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    new_course = Course(
        title=course_in.title,
        description=course_in.description,
        category=course_in.category,
        difficulty=course_in.difficulty,
        thumbnail_url=course_in.thumbnail_url or "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=600&auto=format&fit=crop&q=80",
        status=course_in.status or "published",
        learning_objectives=course_in.learning_objectives,
        duration_hours=course_in.duration_hours or 5.0,
        rating=course_in.rating or 4.8,
        teacher_id=current_user.id
    )
    db.add(new_course)
    db.commit()
    db.refresh(new_course)

    if course_in.modules:
        for idx, m in enumerate(course_in.modules, start=1):
            manual_trans = (m.transcript or "").strip()
            v_url = m.video_url or ""
            final_trans = manual_trans if manual_trans else auto_fetch_youtube_transcript(v_url)
            
            mod = Module(
                course_id=new_course.id,
                title=m.title,
                description=m.description,
                order=m.order or idx,
                duration_minutes=m.duration_minutes or 15,
                video_url=v_url or None,
                source_type=getattr(m, 'source_type', None) or ('uploaded_file' if v_url.startswith('/media/') else 'url'),
                transcript=final_trans
            )
            db.add(mod)
        db.commit()

    # Automatically index course & module text for RAG-based AI Tutor
    try:
        from app.services.rag_service import RAGService
        RAGService.index_course_content(db, new_course.id)
    except Exception:
        pass

    created_modules = db.query(Module).filter(Module.course_id == new_course.id).order_by(Module.order).all()
    try:
        from app.services.video_knowledge_service import VideoKnowledgeService
        for mod in created_modules:
            try:
                VideoKnowledgeService.extract_and_persist_for_module(
                    db=db,
                    course_id=new_course.id,
                    module_id=mod.id,
                    video_url=mod.video_url,
                    title=mod.title or "",
                    description=mod.description or "",
                    transcript=mod.transcript,
                    duration_minutes=mod.duration_minutes,
                )
            except Exception:
                pass
    except Exception:
        pass

    new_course.modules = created_modules
    return new_course

@router.put("/{course_id}", response_model=CourseResponse, dependencies=[Depends(allow_teacher)])
def update_course(
    course_id: int,
    course_in: CourseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    update_data = course_in.model_dump(exclude_unset=True)
    if str(update_data.get("status", "")).strip().lower() == "published":
        mod_count = db.query(Module).filter(Module.course_id == course.id).count()
        if mod_count == 0:
            raise HTTPException(
                status_code=400,
                detail="Cannot publish an empty course with 0 modules. Add at least one lesson module first."
            )
    for field, val in update_data.items():
        setattr(course, field, val)

    if (current_user.role or "").strip().lower() == "admin":
        db.add(AuditLog(
            user_id=current_user.id,
            action="COURSE_UPDATE_ADMIN",
            details=f"Admin updated course {course.id} ({course.title})",
        ))

    db.commit()
    db.refresh(course)
    course.modules = db.query(Module).filter(Module.course_id == course.id).order_by(Module.order).all()
    return course

@router.delete("/{course_id}", status_code=status.HTTP_200_OK, dependencies=[Depends(allow_teacher)])
def delete_course(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to delete this course")

    # Safely delete all dependent child records in dependency order before deleting course
    existing_tables = set(inspect(db.get_bind()).get_table_names())

    if "live_classes" in existing_tables:
        live_class_ids = [
            row[0]
            for row in db.execute(
                text("SELECT id FROM live_classes WHERE course_id = :cid"),
                {"cid": course_id},
            ).fetchall()
        ]
        if live_class_ids:
            if "class_quiz_attempts" in existing_tables and "class_quizzes" in existing_tables:
                for lc_id in live_class_ids:
                    db.execute(
                        text(
                            "DELETE FROM class_quiz_attempts WHERE quiz_id IN "
                            "(SELECT id FROM class_quizzes WHERE class_id = :lc_id)"
                        ),
                        {"lc_id": lc_id},
                    )
            for lc_tbl in (
                "class_engagement_samples",
                "class_events",
                "class_quizzes",
                "class_reports",
                "live_class_participants",
            ):
                if lc_tbl in existing_tables:
                    for lc_id in live_class_ids:
                        db.execute(
                            text(f"DELETE FROM {lc_tbl} WHERE class_id = :lc_id"),
                            {"lc_id": lc_id},
                        )

    if "quizzes" in existing_tables:
        quiz_ids = [
            row[0]
            for row in db.execute(
                text("SELECT id FROM quizzes WHERE course_id = :cid"),
                {"cid": course_id},
            ).fetchall()
        ]
        if quiz_ids:
            if "proctoring_events" in existing_tables:
                db.execute(
                    text("DELETE FROM proctoring_events WHERE course_id = :cid"),
                    {"cid": course_id},
                )
            if "proctoring_retry_approvals" in existing_tables:
                db.execute(
                    text("DELETE FROM proctoring_retry_approvals WHERE course_id = :cid"),
                    {"cid": course_id},
                )
            for qid in quiz_ids:
                if "proctoring_events" in existing_tables:
                    db.execute(
                        text(
                            "DELETE FROM proctoring_events WHERE attempt_id IN "
                            "(SELECT id FROM quiz_attempts WHERE quiz_id = :qid)"
                        ),
                        {"qid": qid},
                    )
                if "proctoring_retry_approvals" in existing_tables:
                    db.execute(
                        text("DELETE FROM proctoring_retry_approvals WHERE quiz_id = :qid"),
                        {"qid": qid},
                    )
                if "adaptive_revision_tasks" in existing_tables:
                    db.execute(
                        text("UPDATE adaptive_revision_tasks SET reassessment_quiz_id = NULL WHERE reassessment_quiz_id = :qid"),
                        {"qid": qid},
                    )
                if "quiz_attempts" in existing_tables:
                    db.execute(
                        text("DELETE FROM quiz_attempts WHERE quiz_id = :qid"),
                        {"qid": qid},
                    )
                if "quiz_questions" in existing_tables:
                    db.execute(
                        text("DELETE FROM quiz_questions WHERE quiz_id = :qid"),
                        {"qid": qid},
                    )

    for tbl in (
        "rag_chunks",
        "video_knowledge",
        "video_explainer_interactions",
        "course_concept_prerequisites",
        "activity_events",
        "adaptive_checkin_sessions",
        "adaptive_decision_logs",
        "adaptive_learning_reports",
        "adaptive_practice_sessions",
        "adaptive_revision_tasks",
        "affective_telemetry",
        "ai_generated_videos",
        "ai_reports",
        "certificates",
        "comprehension_feedback",
        "intervention_outcome_evaluations",
        "intervention_logs",
        "learning_signal_events",
        "live_classes",
        "multimodal_snapshots",
        "proctoring_events",
        "proctoring_retry_approvals",
        "student_question_history",
        "quizzes",
    ):
        if tbl in existing_tables:
            db.execute(text(f"DELETE FROM {tbl} WHERE course_id = :cid"), {"cid": course_id})

    if (current_user.role or "").strip().lower() == "admin":
        db.add(AuditLog(
            user_id=current_user.id,
            action="COURSE_DELETE_ADMIN",
            details=f"Admin deleted course {course.id} ({course.title})",
        ))

    db.query(Module).filter(Module.course_id == course_id).delete()
    db.query(Enrollment).filter(Enrollment.course_id == course_id).delete()
    db.delete(course)
    db.commit()
    return {"detail": f"Course {course_id} deleted successfully"}

# --- Module CRUD Endpoints ---

@router.post("/{course_id}/modules", response_model=ModuleResponse, dependencies=[Depends(allow_teacher)])
def add_module(
    course_id: int,
    module_in: ModuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    existing_count = db.query(Module).filter(Module.course_id == course_id).count()
    
    manual_trans = (module_in.transcript or "").strip()
    v_url = module_in.video_url or ""
    final_trans = manual_trans if manual_trans else auto_fetch_youtube_transcript(v_url)

    new_module = Module(
        course_id=course_id,
        title=module_in.title,
        description=module_in.description,
        order=module_in.order if module_in.order else existing_count + 1,
        duration_minutes=module_in.duration_minutes or 15,
        video_url=v_url or None,
        source_type=getattr(module_in, 'source_type', None) or ('uploaded_file' if v_url.startswith('/media/') else 'url'),
        transcript=final_trans
    )
    db.add(new_module)
    db.commit()
    db.refresh(new_module)

    try:
        from app.services.video_knowledge_service import VideoKnowledgeService
        VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course_id,
            module_id=new_module.id,
            video_url=new_module.video_url,
            title=new_module.title or "",
            description=new_module.description or "",
            transcript=new_module.transcript,
            duration_minutes=new_module.duration_minutes,
        )
    except Exception:
        pass

    return new_module

@router.put("/{course_id}/modules/{module_id}", response_model=ModuleResponse, dependencies=[Depends(allow_teacher)])
def update_module(
    course_id: int,
    module_id: int,
    module_in: ModuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    mod = db.query(Module).filter(Module.id == module_id, Module.course_id == course_id).first()
    if not mod:
        raise HTTPException(status_code=404, detail="Module not found")

    update_data = module_in.model_dump(exclude_unset=True)
    for field, val in update_data.items():
        setattr(mod, field, val)

    # Auto-fetch transcript if video_url is provided and transcript is empty or default placeholder
    manual_trans = (mod.transcript or "").strip()
    if (not manual_trans or manual_trans == "Automated generated transcript for module lesson.") and mod.video_url:
        auto_t = auto_fetch_youtube_transcript(mod.video_url)
        if auto_t:
            mod.transcript = auto_t

    db.commit()
    db.refresh(mod)

    try:
        from app.services.video_knowledge_service import VideoKnowledgeService
        VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course_id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title or "",
            description=mod.description or "",
            transcript=mod.transcript,
            duration_minutes=mod.duration_minutes,
        )
    except Exception:
        pass

    return mod

@router.delete("/{course_id}/modules/{module_id}", status_code=status.HTTP_200_OK, dependencies=[Depends(allow_teacher)])
def delete_module(
    course_id: int,
    module_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    mod = db.query(Module).filter(Module.id == module_id, Module.course_id == course_id).first()
    if not mod:
        raise HTTPException(status_code=404, detail="Module not found")

    existing_tables = set(inspect(db.get_bind()).get_table_names())
    for tbl in ("lesson_knowledge_segments", "video_knowledge", "rag_chunks"):
        if tbl in existing_tables:
            db.execute(text(f"DELETE FROM {tbl} WHERE module_id = :mid"), {"mid": module_id})

    db.delete(mod)
    db.commit()
    return {"detail": f"Module {module_id} deleted successfully"}

@router.post("/{course_id}/modules/reorder", status_code=status.HTTP_200_OK, dependencies=[Depends(allow_teacher)])
def reorder_modules(
    course_id: int,
    req: ModuleReorderRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    for item in req.modules:
        mod = db.query(Module).filter(Module.id == item.id, Module.course_id == course_id).first()
        if mod:
            mod.order = item.order
    db.commit()
    return {"detail": "Modules reordered successfully"}

# --- Student Enrollment & Progress Endpoints ---

@router.post("/{course_id}/enroll", response_model=EnrollmentResponse)
def enroll_course(course_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if (current_user.role or "").strip().lower() == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators cannot enroll in courses. Admins manage courses through the Admin Dashboard."
        )

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    existing = db.query(Enrollment).filter(Enrollment.student_id == current_user.id, Enrollment.course_id == course_id).first()
    if existing:
        return existing
    
    enrollment = Enrollment(
        student_id=current_user.id,
        course_id=course_id,
        progress_percentage=0.0
    )
    db.add(enrollment)
    db.commit()
    db.refresh(enrollment)

    # Log real learning activity event in PostgreSQL
    from app.services.activity_service import ActivityService
    ActivityService.log_event(
        db=db,
        student_id=current_user.id,
        event_type="COURSE_ENROLLED",
        title=f"Enrolled in {course.title}",
        description=f"Enrolled in {course.category} course: {course.title}",
        course_id=course_id,
        xp_earned=50
    )

    return enrollment

@router.post("/{course_id}/progress", response_model=EnrollmentResponse)
def update_course_progress(
    course_id: int,
    payload: ProgressUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    enrollment = db.query(Enrollment).filter(
        Enrollment.student_id == current_user.id,
        Enrollment.course_id == course_id
    ).first()
    
    was_completed = enrollment.is_completed if enrollment else False
    new_progress = min(100.0, max(0.0, payload.progress_percentage))

    # Check if this course has a configured mandatory Final Assessment
    final_assessment = db.query(Quiz).filter(
        Quiz.course_id == course_id,
        Quiz.is_final_assessment == True
    ).first()

    has_final_assessment = final_assessment is not None

    if not enrollment:
        # Mandatory Final Assessment policy (no grandfathering): cannot complete without passing final assessment
        can_complete = False

        enrollment = Enrollment(
            student_id=current_user.id,
            course_id=course_id,
            progress_percentage=new_progress,
            last_accessed_at=datetime.now(timezone.utc).replace(tzinfo=None),
            is_completed=can_complete,
            final_assessment_passed=False,
            final_assessment_score=None,
            final_assessment_attempt_count=0
        )
        db.add(enrollment)
    else:
        enrollment.progress_percentage = max(enrollment.progress_percentage, new_progress)
        enrollment.last_accessed_at = datetime.now(timezone.utc).replace(tzinfo=None)

        # Enforce that course completion strictly requires a configured & passed final assessment (no grandfathering)
        if enrollment.progress_percentage >= 100.0 and has_final_assessment:
            enrollment.is_completed = bool(enrollment.final_assessment_passed)
        else:
            enrollment.is_completed = False
            
    db.commit()
    db.refresh(enrollment)

    # Log completion event if newly completed
    if enrollment.is_completed and not was_completed and course:
        from app.services.activity_service import ActivityService
        ActivityService.log_event(
            db=db,
            student_id=current_user.id,
            event_type="COURSE_COMPLETED",
            title=f"Completed {course.title}",
            description=f"Successfully completed all lessons and final requirements of {course.title}",
            course_id=course_id,
            xp_earned=200
        )

    return enrollment

@router.get("/{course_id}/certificate")
@router.post("/{course_id}/claim-certificate")
def claim_or_get_course_certificate(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    if (current_user.role or "").strip().lower() == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrators manage platform courses and do not claim student certificates."
        )

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found.")

    enrollment = db.query(Enrollment).filter(
        Enrollment.student_id == current_user.id,
        Enrollment.course_id == course_id
    ).first()

    if not enrollment:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Complete the course content and assessments before claiming your certificate. (No active enrollment found)."
        )

    # Mandatory Final Assessment Verification (No grandfathering)
    final_assessment = db.query(Quiz).filter(
        Quiz.course_id == course_id,
        Quiz.is_final_assessment == True
    ).first()

    if not final_assessment:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Certificate issuance blocked: This course requires a mandatory Final Course Assessment, which has not been configured by the instructor yet."
        )

    if not enrollment.final_assessment_passed:
        attempt_info = f"Current attempts: {enrollment.final_assessment_attempt_count}." if enrollment.final_assessment_attempt_count > 0 else "Assessment not yet attempted."
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Certificate issuance blocked: You must pass the mandatory Final Course Assessment with at least {final_assessment.passing_score_percentage}%. ({attempt_info})"
        )

    # Server-Side Lesson Completion Verification
    if enrollment.progress_percentage < 100.0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Complete all course lessons (100%) and mandatory assessments before claiming your certificate. Current progress: {int(enrollment.progress_percentage)}%."
        )

    # Ensure is_completed is set if passed requirements
    if not enrollment.is_completed:
        enrollment.is_completed = True
        db.commit()

    from uuid import uuid4
    from app.models.course import Certificate

    cert = db.query(Certificate).filter(
        Certificate.student_id == current_user.id,
        Certificate.course_id == course_id
    ).first()

    is_new = False
    if not cert:
        cert_code = f"EDU-CERT-{course_id}-{current_user.id}-{str(uuid4())[:8].upper()}"
        cert = Certificate(
            student_id=current_user.id,
            course_id=course_id,
            certificate_code=cert_code,
            issued_at=datetime.now(timezone.utc).replace(tzinfo=None)
        )
        db.add(cert)
        db.commit()
        db.refresh(cert)
        is_new = True

    if is_new:
        from app.services.activity_service import ActivityService
        ActivityService.log_event(
            db=db,
            student_id=current_user.id,
            event_type="CERTIFICATE_CLAIMED",
            title=f"Earned Certificate: {course.title}",
            description=f"Certificate code: {cert.certificate_code}",
            course_id=course_id,
            xp_earned=300
        )

    return {
        "certificate_id": cert.id,
        "certificate_code": cert.certificate_code,
        "student_name": current_user.full_name,
        "student_email": current_user.email,
        "course_title": course.title,
        "course_category": course.category,
        "issued_at": cert.issued_at.isoformat() if cert.issued_at else datetime.now(timezone.utc).replace(tzinfo=None).isoformat(),
        "status": "ISSUED"
    }

# --- Final Assessment Endpoints ---

@router.post("/{course_id}/final-assessment", dependencies=[Depends(allow_teacher)])
def configure_final_assessment(
    course_id: int,
    req: FinalAssessmentConfigureRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Teacher or Admin configures or updates the formal Final Course Assessment.
    Enforces teacher course ownership and validates questions.
    """
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to configure assessment for this course")

    if not req.questions or len(req.questions) < 1:
        raise HTTPException(status_code=400, detail="Final assessment must contain at least 1 question")

    # Find existing final assessment or create fresh
    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()

    if not quiz:
        quiz = Quiz(
            course_id=course_id,
            title=req.title or f"Final Assessment: {course.title}",
            is_final_assessment=True,
            passing_score_percentage=max(1.0, min(100.0, req.passing_score_percentage)),
            max_retakes=req.max_retakes,
            time_limit_minutes=req.time_limit_minutes,
            proctoring_required=bool(req.proctoring_required) if req.proctoring_required is not None else False,
            config_version=1,
        )
        db.add(quiz)
        db.commit()
        db.refresh(quiz)
    else:
        quiz.title = req.title or quiz.title
        quiz.passing_score_percentage = max(1.0, min(100.0, req.passing_score_percentage))
        quiz.max_retakes = req.max_retakes
        quiz.time_limit_minutes = req.time_limit_minutes
        if req.proctoring_required is not None:
            quiz.proctoring_required = bool(req.proctoring_required)
        quiz.config_version = (quiz.config_version or 1) + 1
        # Invalidate any stale in-progress attempts without deleting history
        stale_attempts = (
            db.query(QuizAttempt)
            .filter(
                QuizAttempt.quiz_id == quiz.id,
                QuizAttempt.is_final_assessment == True,
                QuizAttempt.status == "in_progress",
            )
            .all()
        )
        now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
        for sa_att in stale_attempts:
            sa_att.status = "abandoned"
            sa_att.abandon_reason = "STALE_CONFIG_CHANGED"
            sa_att.completed_at = now_utc
        db.commit()

    # Clear old questions and insert new questions
    db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).delete()

    for idx, q in enumerate(req.questions):
        qq = QuizQuestion(
            quiz_id=quiz.id,
            question_text=q.question_text,
            options=q.options,
            correct_option_index=q.correct_option_index,
            explanation=q.explanation or "Course comprehensive knowledge question",
            difficulty_level=q.difficulty_level or "Medium"
        )
        db.add(qq)

    db.commit()

    return {
        "message": "Final assessment configured successfully",
        "quiz_id": quiz.id,
        "course_id": course_id,
        "title": quiz.title,
        "passing_score_percentage": quiz.passing_score_percentage,
        "max_retakes": quiz.max_retakes,
        "time_limit_minutes": quiz.time_limit_minutes,
        "proctoring_required": bool(quiz.proctoring_required),
        "config_version": quiz.config_version,
        "question_count": len(req.questions)
    }

@router.get("/{course_id}/final-assessment")
def get_final_assessment(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get the course final assessment.
    - If Student: Returns questions without answers and displays attempt history / pass status.
    - If Teacher/Admin: Returns full quiz questions with correct answers.
    """
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    questions = db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).order_by(QuizQuestion.id).all()

    # If Teacher (course owner) or Admin, return full inspection view
    role = (current_user.role or "").strip().lower()
    if role == "teacher" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view answer keys for this course"
        )
    if role in ["teacher", "admin"]:
        return {
            "quiz_id": quiz.id,
            "course_id": course_id,
            "title": quiz.title,
            "passing_score_percentage": quiz.passing_score_percentage,
            "max_retakes": quiz.max_retakes,
            "time_limit_minutes": quiz.time_limit_minutes,
            "proctoring_required": bool(quiz.proctoring_required),
            "config_version": quiz.config_version or 1,
            "questions": [
                {
                    "id": q.id,
                    "question_text": q.question_text,
                    "options": q.options,
                    "correct_option_index": q.correct_option_index,
                    "explanation": q.explanation,
                    "difficulty_level": q.difficulty_level
                }
                for q in questions
            ]
        }

    # Student View: Validate enrollment (DO NOT expose questions before /start)
    enrollment = db.query(Enrollment).filter(
        Enrollment.student_id == current_user.id,
        Enrollment.course_id == course_id
    ).first()

    if not enrollment:
        raise HTTPException(status_code=403, detail="You must be enrolled in the course to access the final assessment")

    attempt_count = enrollment.final_assessment_attempt_count or 0
    user_passed = bool(enrollment.final_assessment_passed)
    user_best_score = enrollment.final_assessment_score

    unpenalized_abandon_count = _count_abandons_by_reason(
        db, current_user.id, quiz.id, "USER_ABANDONED"
    )
    technical_failure_count = _count_abandons_by_reason(
        db, current_user.id, quiz.id, "TECHNICAL_FAILURE"
    )

    has_active_attempt = (
        db.query(QuizAttempt)
        .filter(
            QuizAttempt.student_id == current_user.id,
            QuizAttempt.quiz_id == quiz.id,
            QuizAttempt.is_final_assessment == True,
            QuizAttempt.status == "in_progress",
            QuizAttempt.quiz_config_version == (quiz.config_version or 1),
        )
        .first()
        is not None
    )

    has_available_retry_approval = (
        db.query(ProctoringRetryApproval)
        .filter(
            ProctoringRetryApproval.student_id == current_user.id,
            ProctoringRetryApproval.quiz_id == quiz.id,
            ProctoringRetryApproval.course_id == course_id,
            ProctoringRetryApproval.status == "AVAILABLE",
        )
        .first()
        is not None
    )

    limit_reached = (
        unpenalized_abandon_count >= MAX_UNPENALIZED_ABANDONS
        or technical_failure_count >= MAX_TECHNICAL_FAILURES
    )
    teacher_review_required = limit_reached and (not has_available_retry_approval) and (not has_active_attempt)

    can_attempt = True
    if user_passed or teacher_review_required:
        can_attempt = False
    elif quiz.max_retakes is not None and attempt_count >= quiz.max_retakes:
        can_attempt = False

    return {
        "quiz_id": quiz.id,
        "course_id": course_id,
        "title": quiz.title,
        "passing_score_percentage": quiz.passing_score_percentage,
        "max_retakes": quiz.max_retakes,
        "time_limit_minutes": quiz.time_limit_minutes,
        "question_count": len(questions),
        "proctoring_required": bool(quiz.proctoring_required),
        "attempt_count": attempt_count,
        "user_passed": user_passed,
        "user_best_score": user_best_score,
        "can_attempt": can_attempt,
        "unpenalized_abandon_count": unpenalized_abandon_count,
        "technical_failure_count": technical_failure_count,
        "teacher_review_required": teacher_review_required,
        "has_available_retry_approval": has_available_retry_approval,
        "has_active_attempt": has_active_attempt,
    }

@router.delete("/{course_id}/final-assessment", status_code=status.HTTP_200_OK, dependencies=[Depends(allow_teacher)])
def delete_final_assessment(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")
    if (current_user.role or "").strip().lower() != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to modify this course")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    attempt_exists = db.query(QuizAttempt.id).filter(QuizAttempt.quiz_id == quiz.id).first()
    if attempt_exists:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete final assessment after students have submitted attempts."
        )

    db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).delete()
    db.delete(quiz)
    db.commit()
    return {"detail": "Final assessment deleted successfully"}

@router.post("/{course_id}/final-assessment/submit", response_model=FinalAssessmentSubmissionResponse)
def submit_final_assessment(
    course_id: int,
    req: FinalAssessmentSubmissionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submit answers for the mandatory final course assessment.
    Enforces enrollment, validates max retakes, evaluates answers against database keys,
    updates enrollment completion, and unlocks certificate eligibility.
    """
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    enrollment = (
        db.query(Enrollment)
        .filter(
            Enrollment.student_id == current_user.id,
            Enrollment.course_id == course_id,
        )
        .with_for_update()
        .first()
    )

    if not enrollment:
        raise HTTPException(status_code=403, detail="You must be enrolled in the course to submit final assessment")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    attempt_count = enrollment.final_assessment_attempt_count or 0

    if enrollment.final_assessment_passed:
        raise HTTPException(
            status_code=400,
            detail="You have already passed the mandatory Final Course Assessment."
        )

    # Retake Limit Check
    if quiz.max_retakes is not None and attempt_count >= quiz.max_retakes:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum assessment retake limit reached ({quiz.max_retakes} attempts). Contact your instructor for further attempts."
        )

    questions = db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).order_by(QuizQuestion.id).all()
    if not questions:
        raise HTTPException(status_code=500, detail="Final assessment has no questions configured")

    total_q = len(questions)
    submitted_ans = req.answers or []
    correct_cnt = 0

    for i, q in enumerate(questions):
        if i < len(submitted_ans) and submitted_ans[i] == q.correct_option_index:
            correct_cnt += 1

    score_pct = round((correct_cnt / total_q) * 100.0, 1)
    passed = score_pct >= quiz.passing_score_percentage
    attempt_num = attempt_count + 1

    # Record or finalize QuizAttempt with row-level lock
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    attempt = None

    if quiz.proctoring_required:
        if req.attempt_id is None:
            raise HTTPException(
                status_code=400,
                detail="Proctoring is required for this assessment. You must start an active proctored attempt before submitting.",
            )
        attempt = (
            db.query(QuizAttempt)
            .filter(QuizAttempt.id == req.attempt_id)
            .with_for_update()
            .first()
        )
        if not attempt or attempt.quiz_id != quiz.id or not attempt.is_final_assessment:
            raise HTTPException(
                status_code=404,
                detail="Assessment attempt not found for this course.",
            )
        if attempt.student_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You cannot submit an assessment attempt belonging to another student.",
            )
        if attempt.status != "in_progress":
            raise HTTPException(
                status_code=400,
                detail=f"Cannot submit attempt with status '{attempt.status}'. Only active in_progress attempts can be submitted.",
            )
        if attempt.proctoring_consent_at is None:
            raise HTTPException(
                status_code=400,
                detail="Explicit proctoring consent must be recorded before submitting a proctored assessment.",
            )
        if attempt.quiz_config_version != (quiz.config_version or 1):
            attempt.status = "abandoned"
            attempt.abandon_reason = "STALE_CONFIG_CHANGED"
            attempt.completed_at = now_utc
            db.commit()
            raise HTTPException(
                status_code=409,
                detail="Assessment configuration changed while your attempt was in progress. Please start a new attempt.",
            )
    else:
        # Non-proctored assessment: preserve existing direct submission workflow, or finalize active attempt if provided
        if req.attempt_id is not None:
            attempt = (
                db.query(QuizAttempt)
                .filter(QuizAttempt.id == req.attempt_id)
                .with_for_update()
                .first()
            )
            if not attempt or attempt.quiz_id != quiz.id or not attempt.is_final_assessment:
                raise HTTPException(status_code=404, detail="Assessment attempt not found for this course.")
            if attempt.student_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You cannot submit an assessment attempt belonging to another student.",
                )
            if attempt.status != "in_progress":
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot submit attempt with status '{attempt.status}'.",
                )
        else:
            attempt = (
                db.query(QuizAttempt)
                .filter(
                    QuizAttempt.student_id == current_user.id,
                    QuizAttempt.quiz_id == quiz.id,
                    QuizAttempt.is_final_assessment == True,
                    QuizAttempt.status == "in_progress",
                )
                .order_by(QuizAttempt.id.desc())
                .with_for_update()
                .first()
            )

    if attempt:
        if quiz.time_limit_minutes is not None and quiz.time_limit_minutes > 0 and attempt.started_at is not None:
            deadline = attempt.started_at + timedelta(minutes=quiz.time_limit_minutes)
            if now_utc > deadline:
                attempt.status = "abandoned"
                attempt.abandon_reason = "TIME_EXPIRED"
                attempt.completed_at = now_utc
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={
                        "code": "ASSESSMENT_TIME_EXPIRED",
                        "message": f"Assessment time limit ({quiz.time_limit_minutes} minutes) has expired. Late submissions cannot be accepted.",
                        "attempt_id": attempt.id,
                        "expired_at": deadline.replace(tzinfo=timezone.utc).isoformat(),
                        "submitted_at": now_utc.replace(tzinfo=timezone.utc).isoformat(),
                    },
                )
        attempt.score_percentage = score_pct
        attempt.total_questions = total_q
        attempt.correct_answers = correct_cnt
        attempt.status = "submitted"
        attempt.completed_at = now_utc
    else:
        if quiz.time_limit_minutes is not None and quiz.time_limit_minutes > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This timed assessment requires starting an active attempt before submitting.",
            )
        attempt = QuizAttempt(
            student_id=current_user.id,
            quiz_id=quiz.id,
            score_percentage=score_pct,
            total_questions=total_q,
            correct_answers=correct_cnt,
            is_final_assessment=True,
            status="submitted",
            started_at=now_utc,
            completed_at=now_utc,
        )
        db.add(attempt)

    # Update Enrollment State
    enrollment.final_assessment_attempt_count = attempt_num
    enrollment.final_assessment_score = max(enrollment.final_assessment_score or 0.0, score_pct)

    if passed:
        enrollment.final_assessment_passed = True
        # If all lessons completed (100%), mark is_completed True
        if enrollment.progress_percentage >= 100.0:
            enrollment.is_completed = True
    
    db.commit()
    db.refresh(attempt)
    db.refresh(enrollment)

    # Calculate remaining retakes
    remaining_retakes = None
    if quiz.max_retakes is not None:
        remaining_retakes = max(0, quiz.max_retakes - attempt_num)

    is_course_completed = bool(enrollment.is_completed)
    certificate_eligible = is_course_completed and bool(enrollment.final_assessment_passed)

    # Log Activity Event
    from app.services.activity_service import ActivityService
    ActivityService.log_event(
        db=db,
        student_id=current_user.id,
        event_type="FINAL_ASSESSMENT_PASSED" if passed else "FINAL_ASSESSMENT_FAILED",
        title=f"{'Passed' if passed else 'Failed'} Final Assessment: {course.title}",
        description=f"Scored {score_pct}% ({correct_cnt}/{total_q} correct). Required: {quiz.passing_score_percentage}%. Attempt #{attempt_num}.",
        course_id=course_id,
        xp_earned=150 if passed else 25
    )

    feedback_msg = (
        f"Congratulations! You passed the final assessment with {score_pct}%! Your course is ready for certificate issuance."
        if passed else
        f"You scored {score_pct}%, which is below the passing requirement of {quiz.passing_score_percentage}%. Please review the lessons and retake."
    )

    return {
        "quiz_id": quiz.id,
        "course_id": course_id,
        "attempt_id": attempt.id,
        "score_percentage": score_pct,
        "passing_score_percentage": quiz.passing_score_percentage,
        "passed": passed,
        "attempt_number": attempt_num,
        "max_retakes": quiz.max_retakes,
        "remaining_retakes": remaining_retakes,
        "total_questions": total_q,
        "correct_answers": correct_cnt,
        "is_course_completed": is_course_completed,
        "certificate_eligible": certificate_eligible,
        "feedback": feedback_msg
    }


# --- Final Assessment Proctoring Endpoints (Privacy-First Metadata Only) ---

MAX_UNPENALIZED_ABANDONS = 2
MAX_TECHNICAL_FAILURES = 2

PROCTORING_EVENT_CATEGORIES = (
    "FACE_NOT_VISIBLE",
    "MULTIPLE_FACES",
    "CAMERA_INTERRUPTED",
    "TAB_HIDDEN",
    "WINDOW_FOCUS_LOST",
    "FULLSCREEN_EXITED",
)


def _count_abandons_by_reason(
    db: Session,
    student_id: int,
    quiz_id: int,
    reason: str,
) -> int:
    return (
        db.query(QuizAttempt)
        .filter(
            QuizAttempt.student_id == student_id,
            QuizAttempt.quiz_id == quiz_id,
            QuizAttempt.is_final_assessment == True,
            QuizAttempt.status == "abandoned",
            QuizAttempt.abandon_reason == reason,
        )
        .count()
    )


def _to_naive_utc(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _build_proctoring_attempt_summary(
    attempt: QuizAttempt,
    student: Optional[User],
    events: List[ProctoringEvent],
) -> ProctoringAttemptSummary:
    events_by_type: dict[str, int] = {cat: 0 for cat in PROCTORING_EVENT_CATEGORIES}
    total_events = 0
    face_absence_duration = 0.0

    for ev in events:
        count = ev.event_count or 1
        total_events += count
        events_by_type[ev.event_type] = events_by_type.get(ev.event_type, 0) + count
        if ev.event_type == "FACE_NOT_VISIBLE" and ev.duration_seconds:
            face_absence_duration += float(ev.duration_seconds)

    camera_interruptions = events_by_type.get("CAMERA_INTERRUPTED", 0)
    focus_changes = (
        events_by_type.get("TAB_HIDDEN", 0)
        + events_by_type.get("WINDOW_FOCUS_LOST", 0)
        + events_by_type.get("FULLSCREEN_EXITED", 0)
    )
    review_label = (
        "event requiring review" if total_events > 0 else "no monitoring events recorded"
    )

    return ProctoringAttemptSummary(
        attempt_id=attempt.id,
        student_id=attempt.student_id,
        student_name=(student.full_name if student and student.full_name else f"Student #{attempt.student_id}"),
        student_email=(student.email if student else ""),
        status=attempt.status or "submitted",
        started_at=attempt.started_at,
        completed_at=attempt.completed_at,
        score_percentage=attempt.score_percentage if attempt.status == "submitted" else None,
        technical_status=attempt.proctoring_technical_status or "LEGACY_NO_PROCTORING",
        total_events=total_events,
        events_by_type=events_by_type,
        face_absence_duration_seconds=round(face_absence_duration, 1),
        camera_interruptions=camera_interruptions,
        focus_changes=focus_changes,
        review_label=review_label,
        events=[
            ProctoringEventOut(
                id=ev.id,
                attempt_id=ev.attempt_id,
                event_type=ev.event_type,
                event_timestamp=ev.event_timestamp,
                duration_seconds=ev.duration_seconds,
                event_count=ev.event_count,
                technical_status=ev.technical_status,
                created_at=ev.created_at,
            )
            for ev in events
        ],
    )


@router.post("/{course_id}/final-assessment/start", response_model=FinalAssessmentStartResponse)
def start_final_assessment_attempt(
    course_id: int,
    req: FinalAssessmentStartRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Start (or resume) an active final assessment attempt and return the masked question payload.
    Enforces explicit consent when proctoring_required=True, abandonment caps, and stale config invalidation.
    """
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    enrollment = (
        db.query(Enrollment)
        .filter(Enrollment.student_id == current_user.id, Enrollment.course_id == course_id)
        .with_for_update()
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=403, detail="You must be enrolled in the course to start the final assessment")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    if quiz.proctoring_required and not req.consent_given:
        raise HTTPException(
            status_code=400,
            detail="Explicit proctoring consent is required before starting a proctored final assessment.",
        )

    if enrollment.final_assessment_passed:
        raise HTTPException(status_code=400, detail="You have already passed the mandatory Final Course Assessment.")

    attempt_count = enrollment.final_assessment_attempt_count or 0
    if quiz.max_retakes is not None and attempt_count >= quiz.max_retakes:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum assessment retake limit reached ({quiz.max_retakes} attempts).",
        )

    questions = db.query(QuizQuestion).filter(QuizQuestion.quiz_id == quiz.id).order_by(QuizQuestion.id).all()
    if not questions:
        raise HTTPException(status_code=500, detail="Final assessment has no questions configured")

    current_cfg_ver = quiz.config_version or 1
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    # Lock and inspect any existing in_progress attempts
    in_progress_attempts = (
        db.query(QuizAttempt)
        .filter(
            QuizAttempt.student_id == current_user.id,
            QuizAttempt.quiz_id == quiz.id,
            QuizAttempt.is_final_assessment == True,
            QuizAttempt.status == "in_progress",
        )
        .order_by(QuizAttempt.id.desc())
        .with_for_update()
        .all()
    )

    active_attempt = None
    for att in in_progress_attempts:
        is_timed_expired = (
            quiz.time_limit_minutes is not None
            and quiz.time_limit_minutes > 0
            and att.started_at is not None
            and now_utc > att.started_at + timedelta(minutes=quiz.time_limit_minutes)
        )
        if is_timed_expired:
            att.status = "abandoned"
            att.abandon_reason = "TIME_EXPIRED"
            att.completed_at = now_utc
        elif att.quiz_config_version == current_cfg_ver and active_attempt is None:
            active_attempt = att
        else:
            att.status = "abandoned"
            att.abandon_reason = "STALE_CONFIG_CHANGED"
            att.completed_at = now_utc

    if in_progress_attempts:
        db.flush()

    if active_attempt:
        active_attempt.proctoring_technical_status = req.technical_status[:64]
        if req.consent_given and not active_attempt.proctoring_consent_at:
            active_attempt.proctoring_consent_at = now_utc
        db.commit()
        db.refresh(active_attempt)
        attempt = active_attempt
    else:
        # Check historical abandonment & technical-failure limits (never reset)
        unpenalized_abandons = _count_abandons_by_reason(
            db, current_user.id, quiz.id, "USER_ABANDONED"
        )
        technical_failures = _count_abandons_by_reason(
            db, current_user.id, quiz.id, "TECHNICAL_FAILURE"
        )

        approval_to_consume = None
        if unpenalized_abandons >= MAX_UNPENALIZED_ABANDONS or technical_failures >= MAX_TECHNICAL_FAILURES:
            approval_to_consume = (
                db.query(ProctoringRetryApproval)
                .filter(
                    ProctoringRetryApproval.student_id == current_user.id,
                    ProctoringRetryApproval.quiz_id == quiz.id,
                    ProctoringRetryApproval.course_id == course_id,
                    ProctoringRetryApproval.status == "AVAILABLE",
                )
                .with_for_update()
                .first()
            )
            if not approval_to_consume:
                if unpenalized_abandons >= MAX_UNPENALIZED_ABANDONS:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Maximum unpenalized abandonments (2) reached. Instructor review is required before starting another attempt.",
                    )
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Maximum unpenalized technical-failure exemptions (2) reached. Instructor review is required before starting another attempt.",
                )

        attempt = QuizAttempt(
            student_id=current_user.id,
            quiz_id=quiz.id,
            score_percentage=0.0,
            total_questions=len(questions),
            correct_answers=0,
            is_final_assessment=True,
            status="in_progress",
            started_at=now_utc,
            proctoring_consent_at=now_utc if req.consent_given else None,
            proctoring_technical_status=req.technical_status[:64],
            quiz_config_version=current_cfg_ver,
            retry_approval_id=approval_to_consume.id if approval_to_consume else None,
            completed_at=None,
        )
        try:
            db.add(attempt)
            db.flush()
            if approval_to_consume is not None:
                approval_to_consume.status = "CONSUMED"
                approval_to_consume.consumed_by_attempt_id = attempt.id
                approval_to_consume.consumed_at = now_utc
            db.commit()
            db.refresh(attempt)
        except IntegrityError:
            db.rollback()
            existing = (
                db.query(QuizAttempt)
                .filter(
                    QuizAttempt.student_id == current_user.id,
                    QuizAttempt.quiz_id == quiz.id,
                    QuizAttempt.is_final_assessment == True,
                    QuizAttempt.status == "in_progress",
                    QuizAttempt.quiz_config_version == current_cfg_ver,
                )
                .order_by(QuizAttempt.id.desc())
                .first()
            )
            if not existing:
                raise HTTPException(status_code=409, detail="Concurrent attempt conflict; please retry.")
            attempt = existing

    started_at_utc = (attempt.started_at or now_utc).replace(tzinfo=timezone.utc)
    server_now_utc = now_utc.replace(tzinfo=timezone.utc)
    if quiz.time_limit_minutes is not None and quiz.time_limit_minutes > 0:
        expires_at_utc = started_at_utc + timedelta(minutes=quiz.time_limit_minutes)
        remaining_seconds = max(0, math.ceil((expires_at_utc - server_now_utc).total_seconds()))
    else:
        expires_at_utc = None
        remaining_seconds = None

    return FinalAssessmentStartResponse(
        attempt_id=attempt.id,
        quiz_id=quiz.id,
        course_id=course_id,
        status=attempt.status,
        started_at=started_at_utc,
        proctoring_consent_at=attempt.proctoring_consent_at,
        technical_status=attempt.proctoring_technical_status or "CAMERA_VERIFIED",
        proctoring_required=bool(quiz.proctoring_required),
        time_limit_minutes=quiz.time_limit_minutes,
        expires_at=expires_at_utc,
        server_now=server_now_utc,
        remaining_seconds=remaining_seconds,
        questions=[
            FinalAssessmentQuestionOut(
                id=q.id,
                question_text=q.question_text,
                options=q.options,
                difficulty_level=q.difficulty_level or "Medium",
            )
            for q in questions
        ],
    )


@router.post("/{course_id}/final-assessment/abandon")
def abandon_final_assessment_attempt(
    course_id: int,
    attempt_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Mark an active in-progress final assessment attempt as abandoned.
    Server-side verifies whether a CAMERA_INTERRUPTED event was recorded for technical-failure exemption.
    """
    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    q = db.query(QuizAttempt).filter(
        QuizAttempt.student_id == current_user.id,
        QuizAttempt.quiz_id == quiz.id,
        QuizAttempt.is_final_assessment == True,
        QuizAttempt.status == "in_progress",
    )
    if attempt_id is not None:
        q = q.filter(QuizAttempt.id == attempt_id)

    attempt = q.order_by(QuizAttempt.id.desc()).with_for_update().first()
    if not attempt:
        return {"message": "No active attempt to abandon", "abandoned": False}

    # Verify technical failure server-side from recorded ProctoringEvent rows (never trust client status alone)
    has_camera_interruption = (
        db.query(ProctoringEvent)
        .filter(
            ProctoringEvent.attempt_id == attempt.id,
            ProctoringEvent.event_type == "CAMERA_INTERRUPTED",
        )
        .first()
        is not None
    )

    if attempt.retry_approval_id is not None:
        # Approved retries never alter or replenish normal voluntary/technical abandonment allowances
        abandon_reason = (
            "APPROVED_RETRY_TECHNICAL_FAILURE" if has_camera_interruption else "APPROVED_RETRY_ABANDONED"
        )
    else:
        existing_tech_failures = _count_abandons_by_reason(
            db, current_user.id, quiz.id, "TECHNICAL_FAILURE"
        )
        if has_camera_interruption and existing_tech_failures < MAX_TECHNICAL_FAILURES:
            abandon_reason = "TECHNICAL_FAILURE"
        elif has_camera_interruption:
            abandon_reason = "TECHNICAL_FAILURE_LIMIT_REACHED"
        else:
            abandon_reason = "USER_ABANDONED"

    attempt.status = "abandoned"
    attempt.abandon_reason = abandon_reason
    attempt.completed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    return {
        "message": "Assessment attempt abandoned cleanly",
        "attempt_id": attempt.id,
        "abandon_reason": attempt.abandon_reason,
        "abandoned": True,
    }


@router.post("/{course_id}/final-assessment/proctoring/approve-retry/{student_id}")
def approve_student_retry_after_abandonment(
    course_id: int,
    student_id: int,
    req: Optional[ProctoringRetryApprovalRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Authorized teacher (course owner) or admin grants exactly ONE single-use retry approval
    for a student without resetting historical voluntary or technical-failure counts.
    """
    role = (current_user.role or "").strip().lower()
    if role not in ["teacher", "admin"]:
        raise HTTPException(status_code=403, detail="Only authorized teachers or admins can approve retries")

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if role == "teacher" and course.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not have permission to manage this course")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    enrollment = (
        db.query(Enrollment)
        .filter(Enrollment.student_id == student_id, Enrollment.course_id == course_id)
        .with_for_update()
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=404, detail="Student enrollment not found for this course")

    existing_available = (
        db.query(ProctoringRetryApproval)
        .filter(
            ProctoringRetryApproval.student_id == student_id,
            ProctoringRetryApproval.quiz_id == quiz.id,
            ProctoringRetryApproval.status == "AVAILABLE",
        )
        .first()
    )
    if existing_available:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An unused retry approval already exists for this student and assessment.",
        )

    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    reason_text = req.reason.strip() if req and req.reason else None
    approval = ProctoringRetryApproval(
        approval_token=str(uuid.uuid4()),
        course_id=course_id,
        quiz_id=quiz.id,
        student_id=student_id,
        approved_by_user_id=current_user.id,
        reason=reason_text,
        status="AVAILABLE",
        created_at=now_utc,
    )
    try:
        db.add(approval)
        db.flush()

        from app.models.analytics import AuditLog
        db.add(
            AuditLog(
                user_id=current_user.id,
                action="PROCTORING_RETRY_APPROVED",
                details=(
                    f"approval_id={approval.id};approval_token={approval.approval_token};"
                    f"course_id={course_id};quiz_id={quiz.id};student_id={student_id};"
                    f"reason={reason_text or 'N/A'};approved_at={now_utc.isoformat()}"
                ),
            )
        )
        db.commit()
        db.refresh(approval)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An unused retry approval already exists for this student and assessment.",
        )

    return {
        "message": "Single-use student retry approved after instructor review",
        "approval_id": approval.id,
        "approval_token": approval.approval_token,
        "course_id": course_id,
        "quiz_id": quiz.id,
        "student_id": student_id,
        "reason": reason_text,
        "status": approval.status,
        "approved_at": approval.created_at,
    }


@router.post("/{course_id}/final-assessment/proctoring/events", response_model=ProctoringEventOut, status_code=201)
def record_proctoring_event(
    course_id: int,
    req: ProctoringEventCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Append-only endpoint for students to submit privacy-first proctoring event metadata
    for their own active in-progress final assessment attempt.
    """
    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    if not quiz.proctoring_required:
        raise HTTPException(
            status_code=400,
            detail="Proctoring events are only accepted for assessments with proctoring enabled.",
        )

    attempt = db.query(QuizAttempt).filter(QuizAttempt.id == req.attempt_id).first()
    if not attempt or attempt.quiz_id != quiz.id or not attempt.is_final_assessment:
        raise HTTPException(status_code=404, detail="Assessment attempt not found for this course")

    if attempt.student_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot submit proctoring events for another student's attempt",
        )

    if attempt.status != "in_progress":
        raise HTTPException(
            status_code=400,
            detail=f"Proctoring events can only be recorded for active attempts (current status: {attempt.status})",
        )

    event_ts = _to_naive_utc(req.event_timestamp)
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    if event_ts > now_utc + timedelta(minutes=5):
        raise HTTPException(status_code=400, detail="Event timestamp cannot be in the future")
    if attempt.started_at and event_ts < attempt.started_at - timedelta(seconds=60):
        raise HTTPException(status_code=400, detail="Event timestamp precedes attempt start time")

    ev = ProctoringEvent(
        attempt_id=attempt.id,
        student_id=current_user.id,
        course_id=course_id,
        event_type=req.event_type,
        event_timestamp=event_ts,
        duration_seconds=req.duration_seconds,
        event_count=req.event_count,
        technical_status=req.technical_status,
        created_at=now_utc,
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)

    return ProctoringEventOut(
        id=ev.id,
        attempt_id=ev.attempt_id,
        event_type=ev.event_type,
        event_timestamp=ev.event_timestamp,
        duration_seconds=ev.duration_seconds,
        event_count=ev.event_count,
        technical_status=ev.technical_status,
        created_at=ev.created_at,
    )


@router.get("/{course_id}/final-assessment/proctoring/my-summary", response_model=StudentProctoringSummaryResponse)
def get_my_proctoring_summary(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieve the authenticated student's own assessment monitoring summary for a course.
    """
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    enrollment = (
        db.query(Enrollment)
        .filter(Enrollment.student_id == current_user.id, Enrollment.course_id == course_id)
        .first()
    )
    if not enrollment:
        raise HTTPException(status_code=403, detail="You must be enrolled in this course")

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    attempts = (
        db.query(QuizAttempt)
        .filter(
            QuizAttempt.student_id == current_user.id,
            QuizAttempt.quiz_id == quiz.id,
            QuizAttempt.is_final_assessment == True,
        )
        .order_by(QuizAttempt.id.desc())
        .all()
    )

    attempt_ids = [a.id for a in attempts]
    events_by_attempt: dict[int, List[ProctoringEvent]] = {aid: [] for aid in attempt_ids}
    if attempt_ids:
        all_events = (
            db.query(ProctoringEvent)
            .filter(ProctoringEvent.attempt_id.in_(attempt_ids))
            .order_by(ProctoringEvent.event_timestamp.asc())
            .all()
        )
        for ev in all_events:
            events_by_attempt.setdefault(ev.attempt_id, []).append(ev)

    summaries = [
        _build_proctoring_attempt_summary(a, current_user, events_by_attempt.get(a.id, []))
        for a in attempts
    ]
    total_events = sum(s.total_events for s in summaries)

    return StudentProctoringSummaryResponse(
        course_id=course_id,
        quiz_id=quiz.id,
        total_attempts=len(summaries),
        total_events=total_events,
        attempts=summaries,
    )


@router.get("/{course_id}/final-assessment/proctoring/report", response_model=TeacherProctoringReportResponse)
def get_teacher_proctoring_report(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Retrieve the final assessment proctoring report for authorized course teachers or admins.
    Uses neutral wording ('event requiring review') without automatic disqualification.
    """
    role = (current_user.role or "").strip().lower()
    if role not in ["teacher", "admin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorized teachers or admins can view proctoring reports",
        )

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Course not found")

    if role == "teacher" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view proctoring reports for this course",
        )

    quiz = db.query(Quiz).filter(Quiz.course_id == course_id, Quiz.is_final_assessment == True).first()
    if not quiz:
        raise HTTPException(status_code=404, detail="No final assessment configured for this course")

    attempts = (
        db.query(QuizAttempt)
        .filter(QuizAttempt.quiz_id == quiz.id, QuizAttempt.is_final_assessment == True)
        .order_by(QuizAttempt.id.desc())
        .all()
    )

    student_ids = list({a.student_id for a in attempts})
    students_map = {}
    if student_ids:
        students = db.query(User).filter(User.id.in_(student_ids)).all()
        students_map = {u.id: u for u in students}

    attempt_ids = [a.id for a in attempts]
    events_by_attempt: dict[int, List[ProctoringEvent]] = {aid: [] for aid in attempt_ids}
    if attempt_ids:
        all_events = (
            db.query(ProctoringEvent)
            .filter(ProctoringEvent.attempt_id.in_(attempt_ids))
            .order_by(ProctoringEvent.event_timestamp.asc())
            .all()
        )
        for ev in all_events:
            events_by_attempt.setdefault(ev.attempt_id, []).append(ev)

    summaries = [
        _build_proctoring_attempt_summary(
            a, students_map.get(a.student_id), events_by_attempt.get(a.id, [])
        )
        for a in attempts
    ]

    aggregate_counts: dict[str, int] = {cat: 0 for cat in PROCTORING_EVENT_CATEGORIES}
    total_monitoring_events = 0
    for s in summaries:
        total_monitoring_events += s.total_events
        for cat, cnt in s.events_by_type.items():
            aggregate_counts[cat] = aggregate_counts.get(cat, 0) + cnt

    return TeacherProctoringReportResponse(
        course_id=course_id,
        course_title=course.title,
        quiz_id=quiz.id,
        total_attempts=len(summaries),
        total_monitoring_events=total_monitoring_events,
        event_type_counts=aggregate_counts,
        attempts=summaries,
    )
