from typing import Dict, Any, List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.multimodal_adaptive import AdaptiveLearningReport
from app.services.multimodal_adaptive_service import MultimodalAdaptiveService

router = APIRouter(prefix="/adaptive", tags=["Multimodal Adaptive Engine & Profiles"])

class AdaptiveSnapshotRequest(BaseModel):
    course_id: Optional[int] = None
    module_id: Optional[int] = None
    video_pauses: Optional[int] = 0
    video_rewinds: Optional[int] = 0
    video_progress_percentage: Optional[float] = 0.0

class AdaptiveReportRequest(BaseModel):
    student_id: Optional[int] = None
    course_id: Optional[int] = None

class LearningSignalRequest(BaseModel):
    course_id: Optional[int] = None
    module_id: Optional[int] = None
    signal_type: str
    concept: Optional[str] = None
    payload: Optional[Dict[str, Any]] = None
    timestamp_seconds: Optional[float] = None

class ComprehensionFeedbackRequest(BaseModel):
    course_id: Optional[int] = None
    module_id: Optional[int] = None
    timestamp_seconds: Optional[float] = None
    feedback_type: str  # understood | confused | need_example | need_simpler
    concept: Optional[str] = None

class AdaptiveEvaluateRequest(BaseModel):
    course_id: Optional[int] = None
    module_id: Optional[int] = None
    recent_quiz_score: Optional[float] = None
    quiz_concept: Optional[str] = None
    video_replay_count: Optional[int] = 0
    video_section_concept: Optional[str] = None
    comprehension_confused_count: Optional[int] = 0
    comprehension_concept: Optional[str] = None
    questions_asked_count: Optional[int] = 0
    question_concept: Optional[str] = None
    attention_score: Optional[float] = None

@router.post("/signal", response_model=Dict[str, Any])
def record_learning_signal(
    req: LearningSignalRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Records an explicit learning signal (video replay, question asked, quiz submitted)
    and updates the student's concept mastery profile.
    """
    from app.models.learning_signals import LearningSignalEvent
    from app.services.learning_profile_service import LearningProfileService

    event = LearningSignalEvent(
        student_id=current_user.id,
        course_id=req.course_id,
        module_id=req.module_id,
        signal_type=req.signal_type,
        concept=req.concept,
        payload=req.payload,
        timestamp_seconds=req.timestamp_seconds
    )
    db.add(event)
    db.commit()

    # Update concept mastery if concept is given
    updated_mastery = {}
    if req.concept:
        updated_mastery = LearningProfileService.update_concept_mastery(
            db=db,
            student_id=current_user.id,
            concept=req.concept,
            evidence_type=req.signal_type
        )

    return {
        "status": "success",
        "signal_id": event.id,
        "signal_type": req.signal_type,
        "concept": req.concept,
        "updated_mastery": updated_mastery
    }

@router.post("/comprehension-feedback", response_model=Dict[str, Any])
def submit_comprehension_feedback(
    req: ComprehensionFeedbackRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Records in-video comprehension feedback (Got it / Confused / Need example / Need simpler)
    and adjusts student's concept mastery profile.
    """
    from app.models.learning_signals import ComprehensionFeedback
    from app.services.learning_profile_service import LearningProfileService

    fb = ComprehensionFeedback(
        student_id=current_user.id,
        module_id=req.module_id,
        course_id=req.course_id,
        timestamp_seconds=req.timestamp_seconds,
        feedback_type=req.feedback_type,
        concept=req.concept
    )
    db.add(fb)
    db.commit()

    # Update concept mastery based on feedback type
    evidence_type = "comprehension_got_it" if req.feedback_type == "understood" else (
        "comprehension_confused" if req.feedback_type == "confused" else "comprehension_example"
    )
    updated_mastery = {}
    if req.concept:
        updated_mastery = LearningProfileService.update_concept_mastery(
            db=db,
            student_id=current_user.id,
            concept=req.concept,
            evidence_type=evidence_type
        )

    return {
        "status": "success",
        "feedback_id": fb.id,
        "feedback_type": req.feedback_type,
        "concept": req.concept,
        "updated_mastery": updated_mastery
    }

@router.post("/evaluate", response_model=Dict[str, Any])
def evaluate_adaptive_decision(
    req: AdaptiveEvaluateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Executes the AdaptiveDecisionEngine combining all real-time and historical signals.
    """
    from app.services.adaptive_decision_engine import AdaptiveDecisionEngine
    from app.services.learning_profile_service import LearningProfileService

    profile = LearningProfileService.get_student_summary(db, current_user.id)
    ctx = req.model_dump()
    ctx["student_profile"] = profile

    decision = AdaptiveDecisionEngine.evaluate(
        db=db,
        student_id=current_user.id,
        context=ctx
    )

    # Record adaptation decision to profile
    LearningProfileService.record_adaptation(
        db=db,
        student_id=current_user.id,
        adaptation={
            "decision_type": decision.decision_type,
            "concept": decision.concept,
            "rationale": decision.rationale
        }
    )

    return {
        "decision_type": decision.decision_type,
        "concept": decision.concept,
        "rationale": decision.rationale,
        "signals_used": decision.signals_used,
        "recommended_action": decision.recommended_action,
        "confidence": decision.confidence
    }

@router.get("/class-analytics/{course_id}", response_model=Dict[str, Any])
def get_class_adaptive_analytics(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Teacher and admin class-level adaptive analytics.
    Aggregates confused concepts, struggling students, and recent interventions.
    """
    if current_user.role not in ["teacher", "admin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Class analytics are restricted to teachers and administrators."
        )

    from app.models.learner_profile import LearnerProfile
    from app.models.learning_signals import ComprehensionFeedback, AdaptiveDecisionLog
    from app.models.course import Course, Enrollment

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")

    if (current_user.role or "").strip().lower() != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to view analytics for courses you do not teach."
        )

    # Get enrolled student IDs
    enrollments = db.query(Enrollment).filter(Enrollment.course_id == course_id).all()
    student_ids = [e.student_id for e in enrollments]

    # Aggregate weak topics & confused concepts
    profiles = db.query(LearnerProfile).filter(LearnerProfile.user_id.in_(student_ids)).all() if student_ids else []
    concept_confusion_counts: Dict[str, int] = {}
    students_needing_support: List[Dict[str, Any]] = []

    for p in profiles:
        u = db.query(User).filter(User.id == p.user_id).first()
        weaks = p.weak_topics or []
        for w in weaks:
            concept_confusion_counts[w] = concept_confusion_counts.get(w, 0) + 1

        if len(weaks) > 0 or (p.avg_quiz_score and p.avg_quiz_score < 60.0):
            students_needing_support.append({
                "student_id": p.user_id,
                "name": u.full_name if u else f"Student #{p.user_id}",
                "weak_concepts_count": len(weaks),
                "weak_topics": weaks,
                "avg_quiz_score": p.avg_quiz_score or 50.0
            })

    # Sort most confused concepts
    most_confused = sorted(
        [{"concept": c, "struggling_students_count": cnt} for c, cnt in concept_confusion_counts.items()],
        key=lambda x: x["struggling_students_count"],
        reverse=True
    )

    # Recent class adaptations
    recent_logs = db.query(AdaptiveDecisionLog).filter(
        AdaptiveDecisionLog.course_id == course_id
    ).order_by(AdaptiveDecisionLog.created_at.desc()).limit(10).all()

    return {
        "course_id": course_id,
        "total_students": len(student_ids),
        "most_confused_concepts": most_confused[:5],
        "students_needing_support": sorted(students_needing_support, key=lambda s: s["weak_concepts_count"], reverse=True)[:10],
        "recent_interventions": [
            {
                "id": log.id,
                "student_id": log.student_id,
                "decision_type": log.decision_type,
                "concept": log.concept,
                "rationale": log.rationale,
                "created_at": log.created_at.isoformat() if log.created_at else None
            }
            for log in recent_logs
        ]
    }

@router.post("/snapshot", response_model=Dict[str, Any])
def compute_adaptive_snapshot(
    req: AdaptiveSnapshotRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Computes a multimodal learning snapshot combining behavioral telemetry,
    quiz performance, video interactions, and student inquiries.
    """
    return MultimodalAdaptiveService.compute_student_snapshot(
        db=db,
        student_id=current_user.id,
        course_id=req.course_id,
        module_id=req.module_id,
        video_pauses=req.video_pauses or 0,
        video_rewinds=req.video_rewinds or 0,
        video_progress_pct=req.video_progress_percentage or 0.0
    )

@router.get("/profile/me", response_model=Dict[str, Any])
def get_my_adaptive_profile(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves the authenticated student's holistic adaptive profile, radar metrics,
    mastery index, and conceptual recommendations.
    """
    return MultimodalAdaptiveService.get_student_learning_profile(
        db=db,
        student_id=current_user.id
    )

@router.get("/profile/{student_id}", response_model=Dict[str, Any])
def get_student_adaptive_profile(
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves a student's adaptive profile (for teachers/admins or self).
    """
    role = (current_user.role or "").strip().lower()
    if role == "student" and current_user.id != student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only view your own learning profile."
        )
    teacher_course_ids = None
    if role == "teacher" and current_user.id != student_id:
        from app.models.course import Course, Enrollment
        teacher_courses = db.query(Course.id).filter(Course.teacher_id == current_user.id).all()
        teacher_course_ids = [c[0] for c in teacher_courses]
        is_enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id.in_(teacher_course_ids)
        ).first()
        if not is_enrolled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Student is not enrolled in any course you teach."
            )
    elif role not in ("student", "teacher", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Unauthorized role."
        )

    return MultimodalAdaptiveService.get_student_learning_profile(
        db=db,
        student_id=student_id,
        course_ids=teacher_course_ids
    )

@router.post("/report/generate", response_model=Dict[str, Any])
def generate_adaptive_learning_report(
    req: AdaptiveReportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Generates a personalized, comprehensive Adaptive Learning Report using Gemini.
    """
    target_student_id = current_user.id
    if req.student_id and req.student_id != current_user.id:
        role = (current_user.role or "").strip().lower()
        if role == "admin":
            target_student_id = req.student_id
        elif role == "teacher":
            from app.models.course import Course, Enrollment
            teacher_course_ids = [c[0] for c in db.query(Course.id).filter(Course.teacher_id == current_user.id).all()]
            is_enrolled = False
            if teacher_course_ids:
                is_enrolled = db.query(Enrollment).filter(
                    Enrollment.student_id == req.student_id,
                    Enrollment.course_id.in_(teacher_course_ids)
                ).first() is not None
            if not is_enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: You can only generate adaptive reports for students enrolled in your courses."
                )
            target_student_id = req.student_id
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only generate their own adaptive learning reports."
            )

    return MultimodalAdaptiveService.generate_adaptive_learning_report(
        db=db,
        student_id=target_student_id,
        course_id=req.course_id
    )

@router.get("/reports/my", response_model=List[Dict[str, Any]])
def get_my_adaptive_reports(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Lists past generated adaptive learning reports for the student.
    """
    reports = db.query(AdaptiveLearningReport).filter(
        AdaptiveLearningReport.student_id == current_user.id
    ).order_by(AdaptiveLearningReport.created_at.desc()).all()

    return [
        {
            "id": r.id,
            "title": r.title,
            "executive_summary": r.executive_summary,
            "mastery_score": r.mastery_score,
            "attention_average": r.attention_average,
            "strengths": r.strengths,
            "areas_for_growth": r.areas_for_growth,
            "recommended_actions": r.recommended_actions,
            "created_at": r.created_at.isoformat() if r.created_at else None
        }
        for r in reports
    ]

# =========================================================================
# PHASE 4: STUDENT LEARNING INTELLIGENCE & ANALYTICS
# =========================================================================
@router.get("/student-analytics", response_model=Dict[str, Any])
def get_student_learning_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Returns the student's complete Phase 4 Learning Intelligence & Analytics:
    concept mastery breakdown, quiz trends, learning preferences, difficulties,
    and evidence-grounded revision recommendations.
    """
    from app.services.learning_profile_service import LearningProfileService
    return LearningProfileService.get_student_learning_intelligence(db, current_user.id)

@router.get("/student-analytics/{student_id}", response_model=Dict[str, Any])
def get_target_student_learning_analytics(
    student_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Returns learning intelligence for a specific student (with strict RBAC).
    Students can only view their own; teachers/admins can view enrolled students.
    """
    role = (current_user.role or "").strip().lower()
    if role == "student" and current_user.id != student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only view your own learning analytics."
        )
    teacher_course_ids = None
    if role == "teacher" and current_user.id != student_id:
        from app.models.course import Course, Enrollment
        teacher_courses = db.query(Course.id).filter(Course.teacher_id == current_user.id).all()
        teacher_course_ids = [c[0] for c in teacher_courses]
        is_enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id.in_(teacher_course_ids)
        ).first()
        if not is_enrolled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Student is not enrolled in any course you teach."
            )
    elif role not in ("student", "teacher", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Unauthorized role."
        )

    from app.services.learning_profile_service import LearningProfileService
    return LearningProfileService.get_student_learning_intelligence(
        db,
        student_id,
        course_ids=teacher_course_ids
    )

# =========================================================================
# PHASE 4: TEACHER CLASS INTELLIGENCE & COHORT CONFUSION HOTSPOTS
# =========================================================================
@router.get("/class-intelligence/{course_id}", response_model=Dict[str, Any])
def get_teacher_class_intelligence(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Phase 4 Teacher Class Intelligence:
    1. Course Completion & Cohort Mastery distribution.
    2. Class Confusion Analysis (identifies topics where multiple students struggle).
    3. Evidence-based teaching recommendations.
    4. Enrolled student roster drilldown with mastery tags.
    Strictly verifies teacher ownership of the course.
    """
    from app.models.course import Course, Enrollment
    from app.models.learner_profile import LearnerProfile
    from app.models.quiz import QuizAttempt
    from app.models.learning_signals import ComprehensionFeedback, AdaptiveDecisionLog

    # Check course and authorization
    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to view intelligence for courses you do not teach."
        )

    enrollments = db.query(Enrollment).filter(Enrollment.course_id == course_id).all()
    total_enrolled = len(enrollments)
    student_ids = [e.student_id for e in enrollments]

    if total_enrolled == 0:
        return {
            "course_id": course_id,
            "course_title": course.title,
            "total_enrolled": 0,
            "avg_completion_rate": 0.0,
            "avg_cohort_quiz_score": 0.0,
            "concept_mastery_distribution": {},
            "class_confusion_hotspots": [],
            "teaching_recommendations": [
                {
                    "type": "enrollment",
                    "priority": "low",
                    "suggestion": "No students are currently enrolled in this course."
                }
            ],
            "student_roster": []
        }

    avg_completion = round(sum(e.progress_percentage for e in enrollments) / total_enrolled, 1)

    # 1. Gather all student profiles and quiz attempts in one query batch
    profiles = db.query(LearnerProfile).filter(LearnerProfile.user_id.in_(student_ids)).all()
    profile_map = {p.user_id: p for p in profiles}

    users = db.query(User).filter(User.id.in_(student_ids)).all()
    user_map = {u.id: u for u in users}

    from app.services.learning_profile_service import LearningProfileService
    from app.models.quiz import Quiz, QuizAttempt
    scoped_concepts = LearningProfileService.get_course_scoped_concepts(db, [course_id])

    # Concept aggregation across cohort strictly within course concepts
    concept_scores: Dict[str, List[float]] = {}
    misunderstood_counts: Dict[str, int] = {}
    cohort_quiz_scores = []

    student_roster = []
    for s_id in student_ids:
        u = user_map.get(s_id)
        p = profile_map.get(s_id)
        if not u:
            continue

        c_mastery = p.concept_mastery if (p and isinstance(p.concept_mastery, dict)) else {}
        strong_list = p.strong_topics if (p and isinstance(p.strong_topics, list)) else []
        weak_list = p.weak_topics if (p and isinstance(p.weak_topics, list)) else []
        misunderstood_list = p.misunderstood_concepts if (p and isinstance(p.misunderstood_concepts, list)) else []
        
        # Scoped to this course
        filtered_mastery = {
            c: data for c, data in c_mastery.items()
            if c.strip().lower() in scoped_concepts
        }
        filtered_strong = [t for t in strong_list if str(t).strip().lower() in scoped_concepts]
        filtered_weak = [t for t in weak_list if str(t).strip().lower() in scoped_concepts]
        filtered_misunderstood = [m for m in misunderstood_list if str(m).strip().lower() in scoped_concepts]

        # Course-scoped quiz score strictly from actual QuizAttempt rows for this course
        course_attempts = db.query(QuizAttempt.score_percentage).join(
            Quiz, QuizAttempt.quiz_id == Quiz.id
        ).filter(
            QuizAttempt.student_id == s_id,
            Quiz.course_id == course_id
        ).all()
        if course_attempts:
            q_avg = round(sum(float(a[0]) for a in course_attempts) / len(course_attempts), 1)
            cohort_quiz_scores.append(q_avg)
        else:
            q_avg = None

        for c, data in filtered_mastery.items():
            sc = float(data.get("score", 0.5)) if isinstance(data, dict) else float(data)
            concept_scores.setdefault(c, []).append(sc)

        for m in filtered_misunderstood:
            misunderstood_counts[m] = misunderstood_counts.get(m, 0) + 1

        student_roster.append({
            "student_id": s_id,
            "full_name": u.full_name,
            "email": u.email,
            "progress_percentage": next((e.progress_percentage for e in enrollments if e.student_id == s_id), 0.0),
            "avg_quiz_score": q_avg,
            "strong_topics": filtered_strong,
            "weak_topics": filtered_weak,
            "misunderstood_concepts": filtered_misunderstood,
            "revision_required": filtered_weak
        })

    avg_cohort_quiz = round(sum(cohort_quiz_scores) / len(cohort_quiz_scores), 1) if cohort_quiz_scores else 0.0

    # 2. Concept Mastery Distribution (% proficient >= 70% vs struggling <= 40%)
    concept_distribution = {}
    class_confusion_hotspots = []
    for c, scores in concept_scores.items():
        avg_c_score = sum(scores) / len(scores)
        struggling_count = sum(1 for s in scores if s <= 0.40)
        proficient_count = sum(1 for s in scores if s >= 0.70)
        pct_struggling = round((struggling_count / total_enrolled) * 100, 1)

        concept_distribution[c] = {
            "average_mastery_percentage": round(avg_c_score * 100, 1),
            "proficient_students": proficient_count,
            "struggling_students": struggling_count,
            "struggling_percentage": pct_struggling
        }

        # Hotspot condition: > 20% of class struggling or multiple explicit misunderstandings
        m_count = misunderstood_counts.get(c, 0)
        if pct_struggling >= 20.0 or m_count >= 2:
            class_confusion_hotspots.append({
                "concept": c,
                "struggling_students_count": max(struggling_count, m_count),
                "total_enrolled": total_enrolled,
                "severity": "high" if pct_struggling >= 40.0 else "medium",
                "evidence": f"{max(struggling_count, m_count)} out of {total_enrolled} students demonstrate difficulty or persistent confusion with '{c}'."
            })

    # Sort hotspots by count descending
    class_confusion_hotspots.sort(key=lambda x: x["struggling_students_count"], reverse=True)

    # 3. Evidence-Based Teaching Recommendations
    teaching_recommendations = []
    for hotspot in class_confusion_hotspots[:3]:
        c_name = hotspot["concept"]
        teaching_recommendations.append({
            "type": "re_explanation",
            "priority": hotspot["severity"],
            "concept": c_name,
            "suggestion": f"Re-explain '{c_name}' in class or add practical illustrative examples. {hotspot['evidence']}",
            "action_type": "add_video_lesson"
        })

    if avg_cohort_quiz < 70.0 and total_enrolled > 0:
        teaching_recommendations.append({
            "type": "quiz_reinforcement",
            "priority": "medium",
            "concept": "Core Concepts",
            "suggestion": f"Cohort average quiz score is {avg_cohort_quiz}%. Consider launching a short diagnostic review quiz to reinforce basics.",
            "action_type": "create_quiz"
        })

    if not teaching_recommendations:
        teaching_recommendations.append({
            "type": "pacing",
            "priority": "low",
            "concept": "General",
            "suggestion": "Class is pacing optimally with strong conceptual retention across modules. Ready for advanced coursework.",
            "action_type": "continue"
        })

    return {
        "course_id": course_id,
        "course_title": course.title,
        "total_enrolled": total_enrolled,
        "avg_completion_rate": avg_completion,
        "avg_cohort_quiz_score": avg_cohort_quiz,
        "concept_mastery_distribution": concept_distribution,
        "class_confusion_hotspots": class_confusion_hotspots,
        "teaching_recommendations": teaching_recommendations,
        "student_roster": student_roster
    }

# =========================================================================
# PHASE 5 STAGE 1: PERSONALIZED LEARNING PATHS & PREREQUISITES
# =========================================================================
@router.get("/learning-path/{course_id}", response_model=Dict[str, Any])
def get_personalized_learning_path(
    course_id: int,
    student_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Returns the student's personalized, prerequisite-aware learning path for a course.
    - Evaluates concept mastery from LearnerProfile.
    - Evaluates prerequisite completion across modules.
    - Recommends the optimal next lesson with clear evidence-backed explanations.
    """
    from app.models.course import Course
    from app.services.learning_path_service import LearningPathService

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    target_student_id = current_user.id
    if student_id is not None and student_id != current_user.id:
        role = (current_user.role or "").strip().lower()
        if role == "student":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only view their own learning path."
            )
        elif role == "teacher":
            if course.teacher_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not authorized to view learning paths for courses you do not teach."
                )
            if student_id is not None and student_id != current_user.id:
                enrolled = db.query(Enrollment).filter(
                    Enrollment.student_id == student_id,
                    Enrollment.course_id == course_id
                ).first()
                if not enrolled:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: Student is not enrolled in this course."
                    )
        elif role != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Unauthorized role."
            )
        target_student_id = student_id

    return LearningPathService.generate_learning_path(
        db=db,
        student_id=target_student_id,
        course_id=course_id
    )

@router.post("/courses/{course_id}/prerequisites", status_code=status.HTTP_201_CREATED)
def create_course_prerequisite(
    course_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Adds a new concept/module prerequisite rule to a course.
    Restricted strictly to the course instructor or system administrators.
    Enforces DAG integrity, prevents duplicate relationships, self-loops, and cycles.
    """
    from app.models.course import Course
    from app.services.learning_path_service import LearningPathService, PrerequisiteValidationError

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to manage prerequisites for courses you do not teach."
        )

    concept = payload.get("concept", "")
    prerequisite_concept = payload.get("prerequisite_concept", "")
    module_id = payload.get("module_id")
    prerequisite_module_id = payload.get("prerequisite_module_id")

    try:
        rule = LearningPathService.validate_and_add_prerequisite(
            db=db,
            course_id=course_id,
            concept=concept,
            prerequisite_concept=prerequisite_concept,
            module_id=module_id,
            prerequisite_module_id=prerequisite_module_id
        )
        return {
            "id": rule.id,
            "course_id": rule.course_id,
            "concept": rule.concept,
            "prerequisite_concept": rule.prerequisite_concept,
            "module_id": rule.module_id,
            "prerequisite_module_id": rule.prerequisite_module_id,
            "created_at": rule.created_at.isoformat() if rule.created_at else None
        }
    except PrerequisiteValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

@router.get("/courses/{course_id}/prerequisites")
def list_course_prerequisites(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Lists all prerequisite rules established for a course.
    """
    from app.models.course import Course
    from app.services.learning_path_service import LearningPathService
    from app.services.course_security import CourseSecurityService

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    CourseSecurityService.verify_course_entitlement(db, current_user, course_id)
    return LearningPathService.get_course_prerequisites(db, course_id)

@router.delete("/courses/{course_id}/prerequisites/{prerequisite_id}")
def delete_course_prerequisite(
    course_id: int,
    prerequisite_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Deletes an existing course prerequisite rule.
    Restricted strictly to the course instructor or system administrators.
    """
    from app.models.course import Course
    from app.services.learning_path_service import LearningPathService

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    if current_user.role != "admin" and course.teacher_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to delete prerequisites for courses you do not teach."
        )

    deleted = LearningPathService.delete_prerequisite(db, course_id, prerequisite_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prerequisite rule not found.")

    return {"message": "Prerequisite relationship successfully removed.", "id": prerequisite_id}


# ===========================================================================
# PHASE 5 STAGE 2: INTELLIGENT SPACED REVISION PLANNER & LIFECYCLE
# ===========================================================================

@router.get("/revision-plan")
def get_revision_plan(
    course_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    student_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves the personalized revision plan with scheduled spaced revision tasks.
    Enforces student isolation and teacher course ownership.
    """
    from app.models.course import Course, Enrollment
    from app.services.spaced_revision_service import SpacedRevisionService

    if current_user.role == "student":
        if student_id is not None and student_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only view their own revision plan."
            )
        target_student_id = current_user.id
        if course_id:
            enrolled = db.query(Enrollment).filter(
                Enrollment.student_id == current_user.id,
                Enrollment.course_id == course_id
            ).first()
            if not enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: You are not enrolled in this course."
                )
    elif current_user.role == "teacher":
        if course_id is not None:
            course = db.query(Course).filter(Course.id == course_id).first()
            if not course or course.teacher_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not authorized to view revision data for courses you do not teach."
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Teachers must specify a course_id."
            )
        if student_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Teachers must specify a student_id to view their revision plan."
            )
        # Validate that the requested student is enrolled in the teacher's course
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Student is not enrolled in this course."
            )
        target_student_id = student_id
    elif current_user.role == "admin":
        target_student_id = student_id if student_id is not None else current_user.id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    return SpacedRevisionService.get_revision_plan(
        db=db,
        student_id=target_student_id,
        course_id=course_id,
        status_filter=status_filter
    )


@router.post("/revision-tasks/{task_id}/start")
def start_revision_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Transitions a revision task to in_progress. Validates student ownership.
    """
    from app.models.revision_task import AdaptiveRevisionTask
    from app.services.spaced_revision_service import SpacedRevisionService

    task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision task not found")
    if (current_user.role or "").strip().lower() != "admin" and task.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this revision task")

    try:
        updated = SpacedRevisionService.start_revision_task(db, task_id, task.student_id)
        return {"id": updated.id, "status": updated.status, "message": "Revision task started"}
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.post("/revision-tasks/{task_id}/complete")
def complete_revision_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Completes the revision task activity without automatically altering mastery.
    """
    from app.models.revision_task import AdaptiveRevisionTask
    from app.services.spaced_revision_service import SpacedRevisionService

    task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision task not found")
    if (current_user.role or "").strip().lower() != "admin" and task.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this revision task")

    try:
        updated = SpacedRevisionService.complete_revision_task(db, task_id, task.student_id)
        return {
            "id": updated.id,
            "status": updated.status,
            "completed_at": updated.completed_at.isoformat() if updated.completed_at else None,
            "message": "Revision activity completed. Reassessment is recommended to evaluate mastery."
        }
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.post("/revision-tasks/{task_id}/cancel")
def cancel_revision_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Cancels a revision task.
    """
    from app.models.revision_task import AdaptiveRevisionTask
    from app.services.spaced_revision_service import SpacedRevisionService

    task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision task not found")
    if (current_user.role or "").strip().lower() != "admin" and task.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this revision task")

    try:
        updated = SpacedRevisionService.cancel_revision_task(db, task_id, task.student_id)
        return {"id": updated.id, "status": updated.status, "message": "Revision task cancelled"}
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.post("/revision-tasks/{task_id}/reassess")
def submit_reassessment(
    task_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submits reassessment performance, updates concept mastery strictly via LearningProfileService,
    and updates the spaced revision schedule accordingly.
    """
    from app.models.revision_task import AdaptiveRevisionTask
    from app.services.spaced_revision_service import SpacedRevisionService

    task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision task not found")
    if (current_user.role or "").strip().lower() != "admin" and task.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this revision task")

    try:
        score_pct = float(payload.get("score_percentage", 0.0))
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="score_percentage must be a valid number")
    quiz_id = payload.get("quiz_id")

    try:
        res = SpacedRevisionService.record_reassessment_result(
            db=db,
            task_id=task_id,
            student_id=task.student_id,
            score_percentage=score_pct,
            quiz_id=quiz_id
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.post("/revision-tasks/schedule", status_code=status.HTTP_201_CREATED)
def schedule_manual_revision_task(
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Manually triggers a revision task schedule for a concept in a course.
    """
    from app.models.course import Course, Enrollment
    from app.services.spaced_revision_service import SpacedRevisionService

    course_id = payload.get("course_id")
    concept = payload.get("concept")
    module_id = payload.get("module_id")
    try:
        sequence_number = int(payload.get("sequence_number", 1))
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="sequence_number must be an integer")

    if not course_id or not concept:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="course_id and concept are required.")

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")

    role = (current_user.role or "").strip().lower()
    target_student_id = current_user.id
    raw_student_id = payload.get("student_id")
    parsed_student_id = None
    if raw_student_id is not None and raw_student_id != "":
        try:
            parsed_student_id = int(raw_student_id)
        except (TypeError, ValueError):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="student_id must be an integer")
    if role == "teacher":
        if course.teacher_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to schedule revision tasks for courses you do not teach."
            )
        if parsed_student_id is not None:
            target_student_id = parsed_student_id
            enrolled = db.query(Enrollment).filter(
                Enrollment.student_id == target_student_id,
                Enrollment.course_id == course_id
            ).first()
            if not enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: Student is not enrolled in this course."
                )
    elif role == "admin":
        if parsed_student_id is not None:
            target_student_id = parsed_student_id
    elif role == "student":
        if parsed_student_id is not None and parsed_student_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only schedule their own revision tasks."
            )
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == current_user.id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not enrolled in this course."
            )
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    task = SpacedRevisionService.schedule_revision_task(
        db=db,
        student_id=target_student_id,
        course_id=course_id,
        concept=concept,
        module_id=module_id,
        sequence_number=sequence_number,
        force_reschedule=bool(payload.get("force", False))
    )
    if not task:
        return {"status": "skipped", "message": "Concept is mastered; no unnecessary revision scheduled."}

    return {
        "id": task.id,
        "student_id": task.student_id,
        "course_id": task.course_id,
        "concept": task.concept,
        "priority": task.priority,
        "scheduled_date": task.scheduled_date.isoformat(),
        "status": task.status,
        "sequence_number": task.sequence_number,
        "reason": task.reason,
        "suggested_activity": task.suggested_activity
    }


# ===========================================================================
# PHASE 5 STAGE 3: PERSONALIZED AI PRACTICE ENGINE & OUTCOME EVALUATION
# ===========================================================================

@router.post("/practice/generate", status_code=status.HTTP_201_CREATED)
def generate_practice_session(
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Generates an educational, course-grounded practice session targeting
    the student's verified knowledge gaps and difficulty tier with persistent deduplication.
    """
    from app.models.course import Course, Enrollment
    from app.models.revision_task import AdaptiveRevisionTask
    from app.services.adaptive_practice_service import AdaptivePracticeService, InsufficientContentError

    course_id = payload.get("course_id")
    if not course_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="course_id is required.")

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")

    role = (current_user.role or "").strip().lower()
    target_student_id = current_user.id
    if role == "teacher":
        if course.teacher_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to schedule revision tasks for courses you do not teach."
            )
        if payload.get("student_id"):
            target_student_id = int(payload["student_id"])
            enrolled = db.query(Enrollment).filter(
                Enrollment.student_id == target_student_id,
                Enrollment.course_id == course_id
            ).first()
            if not enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: Student is not enrolled in this course."
                )
    elif role == "admin":
        if payload.get("student_id"):
            target_student_id = int(payload["student_id"])
    elif role == "student":
        if payload.get("student_id") and int(payload["student_id"]) != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only schedule their own revision tasks."
            )
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == current_user.id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not enrolled in this course."
            )
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    revision_task_id = payload.get("revision_task_id")
    if revision_task_id:
        task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == revision_task_id).first()
        if not task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Revision task not found.")
        if role != "admin" and task.student_id != target_student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this revision task.")

    concept = payload.get("concept")
    difficulty = payload.get("difficulty")
    try:
        num_questions = int(payload.get("num_questions", 3))
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="num_questions must be an integer")
    module_id = payload.get("module_id")

    try:
        session = AdaptivePracticeService.generate_practice_session(
            db=db,
            student_id=target_student_id,
            course_id=course_id,
            concept=concept,
            difficulty=difficulty,
            num_questions=num_questions,
            module_id=module_id,
            revision_task_id=revision_task_id
        )
        return {
            "practice_id": session.id,
            "student_id": session.student_id,
            "course_id": session.course_id,
            "concept": session.concept,
            "difficulty": session.difficulty,
            "num_questions": session.num_questions,
            "questions": [
                {
                    "id": q.get("id"),
                    "question": q.get("question"),
                    "options": q.get("options", []),
                    "concept": q.get("concept"),
                    "difficulty": q.get("difficulty"),
                    "source_reference": q.get("source_reference")
                }
                for q in (session.questions_data or [])
            ],
            "created_at": session.created_at.isoformat()
        }
    except InsufficientContentError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/practice/{practice_id}/submit")
def submit_practice_session(
    practice_id: int,
    payload: Dict[str, Any],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submits student answers for a practice session, evaluates performance,
    synchronizes persistent question history, and updates concept mastery.
    """
    from app.models.practice import AdaptivePracticeSession
    from app.services.adaptive_practice_service import AdaptivePracticeService

    session = db.query(AdaptivePracticeSession).filter(AdaptivePracticeSession.id == practice_id).first()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Practice session not found.")

    if (current_user.role or "").strip().lower() != "admin" and session.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You do not own this practice session.")

    answers = payload.get("answers", [])
    if not isinstance(answers, list):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="answers must be a list of integer selections.")

    try:
        res = AdaptivePracticeService.submit_practice_session(
            db=db,
            session_id=practice_id,
            student_id=session.student_id,
            submitted_answers=answers
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))


@router.get("/practice/history")
def get_practice_history(
    course_id: Optional[int] = None,
    student_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves history of personalized practice sessions for a student.
    Enforces student isolation and teacher course authorization.
    """
    from app.models.course import Course, Enrollment
    from app.services.adaptive_practice_service import AdaptivePracticeService

    if current_user.role == "student":
        if student_id is not None and student_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Students can only view their own practice history.")
        target_student_id = current_user.id
        if course_id:
            enrolled = db.query(Enrollment).filter(
                Enrollment.student_id == current_user.id,
                Enrollment.course_id == course_id
            ).first()
            if not enrolled:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You are not enrolled in this course.")
    elif current_user.role == "teacher":
        if course_id is not None:
            course = db.query(Course).filter(Course.id == course_id).first()
            if not course or course.teacher_id != current_user.id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not authorized to view practice history for courses you do not teach.")
        else:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Teachers must specify course_id.")
        if student_id is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Teachers must specify student_id.")
        # Verify student is actively enrolled in teacher's course
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Student is not enrolled in this course.")
        target_student_id = student_id
    elif current_user.role == "admin":
        target_student_id = student_id if student_id is not None else current_user.id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    history = AdaptivePracticeService.get_practice_history(
        db=db,
        student_id=target_student_id,
        course_id=course_id
    )
    return {
        "student_id": target_student_id,
        "total_sessions": len(history),
        "history": history
    }


@router.get("/interventions/outcomes")
def get_intervention_outcomes(
    course_id: int,
    concept: str,
    student_id: Optional[int] = None,
    intervention_type: str = "adaptive_practice",
    revision_task_id: Optional[int] = None,
    practice_session_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Evaluates learning gains before and after an educational intervention.
    Compares equivalent assessment evidence and returns evidence-based outcomes.
    """
    from app.models.course import Course, Enrollment
    from app.services.intervention_outcome_service import InterventionOutcomeService

    course = db.query(Course).filter(Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found.")

    if current_user.role == "student":
        if student_id is not None and student_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Students can only view their own outcomes.")
        target_student_id = current_user.id
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == current_user.id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You are not enrolled in this course.")
    elif current_user.role == "teacher":
        if course.teacher_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not authorized to view outcomes for courses you do not teach.")
        if student_id is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Teachers must specify student_id.")
        # Verify student is actively enrolled in teacher's course
        enrolled = db.query(Enrollment).filter(
            Enrollment.student_id == student_id,
            Enrollment.course_id == course_id
        ).first()
        if not enrolled:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Student is not enrolled in this course.")
        target_student_id = student_id
    elif current_user.role == "admin":
        target_student_id = student_id if student_id is not None else current_user.id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    res = InterventionOutcomeService.evaluate_intervention_outcome(
        db=db,
        student_id=target_student_id,
        course_id=course_id,
        concept=concept,
        intervention_type=intervention_type,
        revision_task_id=revision_task_id,
        practice_session_id=practice_session_id
    )
    return res


# ===========================================================================
# PHASE 5 STAGE 4: PERSONALIZATION HUB AGGREGATION
# ===========================================================================

@router.get("/personalization-hub")
def get_personalization_hub(
    course_id: Optional[int] = None,
    student_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Unified Personalization Hub endpoint for students.
    Aggregates learning path, spaced revision tasks, practice sessions,
    intervention outcomes, profile state, and unified recommendations.
    Enforces student isolation and teacher course ownership.
    """
    from app.models.course import Course, Enrollment
    from app.services.personalization_hub_service import PersonalizationHubService

    if current_user.role == "student":
        if student_id is not None and student_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Students can only access their own personalization hub."
            )
        target_student_id = current_user.id
        if course_id:
            enrolled = db.query(Enrollment).filter(
                Enrollment.student_id == current_user.id,
                Enrollment.course_id == course_id
            ).first()
            if not enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: You are not enrolled in this course."
                )
    elif current_user.role == "teacher":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: The Personalization Hub is a student-facing feature. Teachers cannot access individual student personalization records through this endpoint. Please use the class intelligence dashboard for aggregated course insights."
        )
    elif current_user.role == "admin":
        target_student_id = student_id if student_id is not None else current_user.id
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role.")

    return PersonalizationHubService.get_personalization_hub_data(
        db=db,
        student_id=target_student_id,
        course_id=course_id
    )


class CheckinEvaluateRequest(BaseModel):
    course_id: int
    module_id: int
    webcam_available: bool = False
    attention: Optional[float] = None
    is_inactive: bool = False
    video_replay_count: int = 0
    comprehension_confused_count: int = 0
    incorrect_answer_count: int = 0
    questions_asked_count: int = 0
    elapsed_seconds: Optional[float] = None
    playback_position_seconds: Optional[float] = None
    video_duration_seconds: Optional[float] = None
    behaviour_estimate: Optional[str] = None


class CheckinRespondRequest(BaseModel):
    action: str  # "accept" | "dismiss"


class CheckinCompleteRequest(BaseModel):
    answers: List[Optional[int]]


class CheckinSupportRequest(BaseModel):
    action_id: Optional[str] = None
    playback_position_seconds: Optional[float] = None


class CheckinActionOutcomeRequest(BaseModel):
    action_id: str
    outcome: str  # "completed" | "dismissed"


@router.get("/interventions/active", response_model=Dict[str, Any])
def get_active_adaptive_checkin(
    course_id: int,
    module_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Recover an active OFFERED or ACCEPTED check-in session after page refresh."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can access check-ins.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.get_active_session(
        db=db, student_id=current_user.id, course_id=course_id, module_id=module_id
    )


@router.post("/interventions/evaluate", response_model=Dict[str, Any])
def evaluate_adaptive_checkin(
    req: CheckinEvaluateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Evaluate multimodal evidence and optionally offer a non-blocking 3-question check-in."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can evaluate check-ins.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.evaluate(db=db, student_id=current_user.id, payload=req.model_dump())


@router.post("/interventions/{session_id}/respond", response_model=Dict[str, Any])
def respond_adaptive_checkin(
    session_id: str,
    req: CheckinRespondRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Accept or dismiss an offered adaptive check-in."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can respond to check-ins.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.respond(
        db=db, student_id=current_user.id, session_uuid=session_id, action=req.action
    )


@router.post("/interventions/{session_id}/complete", response_model=Dict[str, Any])
def complete_adaptive_checkin(
    session_id: str,
    req: CheckinCompleteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Complete an accepted 3-question check-in without affecting formal QuizAttempt or mastery."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can complete check-ins.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.complete(
        db=db, student_id=current_user.id, session_uuid=session_id, answers=req.answers
    )


@router.post("/interventions/{session_id}/support", response_model=Dict[str, Any])
def get_adaptive_checkin_support(
    session_id: str,
    req: Optional[CheckinSupportRequest] = Body(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate grounded support content for a completed check-in's recommended action."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can access check-in support.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.generate_support_content(
        db=db,
        student_id=current_user.id,
        session_uuid=session_id,
        action_id=req.action_id if req else None,
        playback_position_seconds=req.playback_position_seconds if req else None,
    )


@router.post("/interventions/{session_id}/action-outcome", response_model=Dict[str, Any])
def record_adaptive_checkin_action_outcome(
    session_id: str,
    req: CheckinActionOutcomeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record whether the student completed or dismissed a recommended adaptive support action."""
    if current_user.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can record action outcomes.")
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    return AdaptiveCheckinService.record_action_outcome(
        db=db,
        student_id=current_user.id,
        session_uuid=session_id,
        action_id=req.action_id,
        outcome=req.outcome,
    )




