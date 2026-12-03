from concurrent.futures import ThreadPoolExecutor
import uuid
import pytest
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from main import app
from app.core.database import SessionLocal
from app.models.user import User
from app.models.course import Course, Enrollment
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt, ProctoringEvent, ProctoringRetryApproval
from app.core.security import create_access_token, get_password_hash

client = TestClient(app)


@pytest.fixture(scope="module")
def db():
    session = SessionLocal()
    yield session
    session.close()


def _get_or_create_user(db: Session, email: str, role: str, full_name: str) -> User:
    user = db.query(User).filter(User.email == email).first()
    if not user:
        user = User(
            email=email,
            username=email.split("@")[0],
            hashed_password=get_password_hash("TestPass123!"),
            full_name=full_name,
            role=role,
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


@pytest.fixture(scope="module")
def users_and_headers(db: Session):
    teacher_owner = _get_or_create_user(db, "teacher@eduflow.ai", "teacher", "Owner Teacher")
    other_teacher = _get_or_create_user(db, "other_proctor_teacher@eduflow.ai", "teacher", "Other Teacher")
    student_a = _get_or_create_user(db, "proctor_student_a@eduflow.ai", "student", "Proctor Student A")
    student_b = _get_or_create_user(db, "proctor_student_b@eduflow.ai", "student", "Proctor Student B")
    admin_user = _get_or_create_user(db, "admin@eduflow.ai", "admin", "Admin User")

    def hdr(u: User):
        return {
            "Authorization": f"Bearer {create_access_token(u.id, u.role)}",
            "Content-Type": "application/json",
        }

    return {
        "teacher_owner": teacher_owner,
        "other_teacher": other_teacher,
        "student_a": student_a,
        "student_b": student_b,
        "admin": admin_user,
        "owner_h": hdr(teacher_owner),
        "other_h": hdr(other_teacher),
        "student_a_h": hdr(student_a),
        "student_b_h": hdr(student_b),
        "admin_h": hdr(admin_user),
    }


@pytest.fixture(scope="module")
def proctored_course(db: Session, users_and_headers):
    owner = users_and_headers["teacher_owner"]
    course = Course(
        title=f"Proctored Assessment Test Course {uuid.uuid4().hex[:8]}",
        description="Isolated course for proctoring integration tests.",
        category="Computer Science",
        difficulty="Intermediate",
        duration_hours=4.0,
        teacher_id=owner.id,
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    # Configure final assessment with proctoring_required=True
    payload = {
        "title": "Proctored Final Exam",
        "passing_score_percentage": 70.0,
        "max_retakes": 3,
        "time_limit_minutes": 30,
        "proctoring_required": True,
        "questions": [
            {
                "question_text": "What is 2 + 2?",
                "options": ["3", "4", "5", "6"],
                "correct_option_index": 1,
                "explanation": "2 + 2 = 4",
                "difficulty_level": "Easy",
            },
            {
                "question_text": "Which HTTP status code means Forbidden?",
                "options": ["200", "401", "403", "404"],
                "correct_option_index": 2,
                "explanation": "403 is Forbidden.",
                "difficulty_level": "Easy",
            },
        ],
    }
    resp = client.post(
        f"/api/v1/courses/{course.id}/final-assessment",
        json=payload,
        headers=users_and_headers["owner_h"],
    )
    assert resp.status_code == 200

    # Enroll both students cleanly & reset any prior test attempts for isolation
    quiz = db.query(Quiz).filter(Quiz.course_id == course.id, Quiz.is_final_assessment == True).first()
    for stu_key in ("student_a", "student_b"):
        stu = users_and_headers[stu_key]
        enr = db.query(Enrollment).filter(Enrollment.student_id == stu.id, Enrollment.course_id == course.id).first()
        if not enr:
            enr = Enrollment(
                student_id=stu.id,
                course_id=course.id,
                progress_percentage=100.0,
                is_completed=False,
                final_assessment_passed=False,
                final_assessment_attempt_count=0,
            )
            db.add(enr)
        else:
            enr.progress_percentage = 100.0
            enr.is_completed = False
            enr.final_assessment_passed = False
            enr.final_assessment_score = None
            enr.final_assessment_attempt_count = 0

        if quiz:
            old_attempts = db.query(QuizAttempt).filter(
                QuizAttempt.student_id == stu.id,
                QuizAttempt.quiz_id == quiz.id,
            ).all()
            db.query(ProctoringRetryApproval).filter(
                ProctoringRetryApproval.student_id == stu.id,
                ProctoringRetryApproval.quiz_id == quiz.id,
            ).update({ProctoringRetryApproval.consumed_by_attempt_id: None})
            for oa in old_attempts:
                oa.retry_approval_id = None
                db.flush()
                db.query(ProctoringEvent).filter(ProctoringEvent.attempt_id == oa.id).delete()
                db.delete(oa)
            db.query(ProctoringRetryApproval).filter(
                ProctoringRetryApproval.student_id == stu.id,
                ProctoringRetryApproval.quiz_id == quiz.id,
            ).delete()

    db.commit()
    return course


def test_start_requires_explicit_consent(users_and_headers, proctored_course):
    resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": False, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_a_h"],
    )
    assert resp.status_code == 400


def test_proctoring_event_lifecycle_and_privacy_rejection(users_and_headers, proctored_course):
    # 1. Start attempt with explicit consent
    start_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_a_h"],
    )
    assert start_resp.status_code == 200
    attempt_id = start_resp.json()["attempt_id"]
    assert start_resp.json()["status"] == "in_progress"

    # 2. Privacy: reject raw frames / screenshots / extra fields
    raw_frame_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": attempt_id,
            "event_type": "FACE_NOT_VISIBLE",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
            "raw_frame_base64": "data:image/jpeg;base64,AAAA",
        },
        headers=users_and_headers["student_a_h"],
    )
    assert raw_frame_resp.status_code == 422

    # 3. Reject invalid event type
    bad_type_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": attempt_id,
            "event_type": "EMOTION_CONFUSED",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers=users_and_headers["student_a_h"],
    )
    assert bad_type_resp.status_code == 422

    # 4. Reject future timestamp
    future_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": attempt_id,
            "event_type": "TAB_HIDDEN",
            "event_timestamp": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
        },
        headers=users_and_headers["student_a_h"],
    )
    assert future_resp.status_code == 400

    # 5. Record all 6 structured event types
    now = datetime.now(timezone.utc)
    events_payloads = [
        ("FACE_NOT_VISIBLE", 5.5, "CAMERA_ACTIVE"),
        ("MULTIPLE_FACES", 2.5, "CAMERA_ACTIVE"),
        ("CAMERA_INTERRUPTED", None, "TRACK_ENDED"),
        ("TAB_HIDDEN", 3.0, "BROWSER_VISIBILITY"),
        ("WINDOW_FOCUS_LOST", None, "BROWSER_FOCUS"),
        ("FULLSCREEN_EXITED", None, "FULLSCREEN_WATCH"),
    ]
    for ev_type, dur, tech in events_payloads:
        r = client.post(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
            json={
                "attempt_id": attempt_id,
                "event_type": ev_type,
                "event_timestamp": now.isoformat(),
                "duration_seconds": dur,
                "event_count": 1,
                "technical_status": tech,
            },
            headers=users_and_headers["student_a_h"],
        )
        assert r.status_code == 201, r.text

    # 6. Cross-student isolation: Student B cannot submit events for Student A's attempt
    cross_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": attempt_id,
            "event_type": "TAB_HIDDEN",
            "event_timestamp": now.isoformat(),
        },
        headers=users_and_headers["student_b_h"],
    )
    assert cross_resp.status_code == 403

    # 7. Student cannot modify or delete submitted event records
    del_resp = client.delete(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        headers=users_and_headers["student_a_h"],
    )
    assert del_resp.status_code in (404, 405)

    # 8. Submit assessment & verify grading + attempt finalization
    submit_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
        json={"answers": [1, 2], "attempt_id": attempt_id},
        headers=users_and_headers["student_a_h"],
    )
    assert submit_resp.status_code == 200
    s_data = submit_resp.json()
    assert s_data["attempt_id"] == attempt_id
    assert s_data["passed"] is True
    assert s_data["score_percentage"] == 100.0

    # 9. Submitted attempt no longer accepts new proctoring events
    post_submit_ev = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": attempt_id,
            "event_type": "TAB_HIDDEN",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers=users_and_headers["student_a_h"],
    )
    assert post_submit_ev.status_code == 400


def test_student_summary_and_teacher_authorization(users_and_headers, proctored_course):
    # Student A sees own summary; Student B does NOT see Student A's attempt
    stu_a_sum = client.get(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/my-summary",
        headers=users_and_headers["student_a_h"],
    )
    assert stu_a_sum.status_code == 200
    assert stu_a_sum.json()["total_events"] == 6

    stu_b_sum = client.get(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/my-summary",
        headers=users_and_headers["student_b_h"],
    )
    assert stu_b_sum.status_code == 200
    assert stu_b_sum.json()["total_attempts"] == 0

    # Unauthorized teacher & student get 403 on teacher report
    for bad_hdr in (users_and_headers["other_h"], users_and_headers["student_a_h"]):
        r = client.get(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/report",
            headers=bad_hdr,
        )
        assert r.status_code == 403

    # Owner teacher and admin succeed and see neutral wording
    for good_hdr in (users_and_headers["owner_h"], users_and_headers["admin_h"]):
        r = client.get(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/report",
            headers=good_hdr,
        )
        assert r.status_code == 200
        data = r.json()
        assert data["total_monitoring_events"] == 6
        assert data["event_type_counts"]["FACE_NOT_VISIBLE"] == 1
        assert data["event_type_counts"]["MULTIPLE_FACES"] == 1
        assert data["event_type_counts"]["CAMERA_INTERRUPTED"] == 1
        assert data["event_type_counts"]["TAB_HIDDEN"] == 1
        assert data["event_type_counts"]["WINDOW_FOCUS_LOST"] == 1
        assert data["event_type_counts"]["FULLSCREEN_EXITED"] == 1
        att = data["attempts"][0]
        assert att["review_label"] == "event requiring review"
        assert att["face_absence_duration_seconds"] == 5.5
        assert att["camera_interruptions"] == 1
        assert att["focus_changes"] == 3
        assert len(att["events"]) == 6


def test_abandon_attempt_does_not_consume_retakes(users_and_headers, proctored_course, db: Session):
    # 0. Questions are unavailable before start
    pre_get = client.get(
        f"/api/v1/courses/{proctored_course.id}/final-assessment",
        headers=users_and_headers["student_b_h"],
    )
    assert pre_get.status_code == 200
    assert "questions" not in pre_get.json()
    assert pre_get.json()["question_count"] == 2
    assert pre_get.json()["proctoring_required"] is True

    # 1. Direct submission without attempt_id is rejected (P0)
    direct_sub = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
        json={"answers": [1, 2]},
        headers=users_and_headers["student_b_h"],
    )
    assert direct_sub.status_code == 400

    # 2. Start & abandon 1 (USER_ABANDONED)
    start_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_b_h"],
    )
    assert start_resp.status_code == 200
    assert len(start_resp.json()["questions"]) == 2
    att_id_1 = start_resp.json()["attempt_id"]

    ab_resp = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": att_id_1},
        headers=users_and_headers["student_b_h"],
    )
    assert ab_resp.status_code == 200
    assert ab_resp.json()["abandoned"] is True
    assert ab_resp.json()["abandon_reason"] == "USER_ABANDONED"

    # 3. Submitting an abandoned attempt is rejected
    ab_sub = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
        json={"answers": [1, 2], "attempt_id": att_id_1},
        headers=users_and_headers["student_b_h"],
    )
    assert ab_sub.status_code == 400

    # 4. Verified CAMERA_INTERRUPTED abandonment does NOT count toward the 2-abandon cap
    s_tech = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_b_h"],
    )
    assert s_tech.status_code == 200
    att_tech = s_tech.json()["attempt_id"]
    ev_cam = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": att_tech,
            "event_type": "CAMERA_INTERRUPTED",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
            "technical_status": "TRACK_ENDED",
        },
        headers=users_and_headers["student_b_h"],
    )
    assert ev_cam.status_code == 201
    ab_tech = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": att_tech},
        headers=users_and_headers["student_b_h"],
    )
    assert ab_tech.status_code == 200
    assert ab_tech.json()["abandon_reason"] == "TECHNICAL_FAILURE"

    # 5. Second USER_ABANDONED reaches cap (2) -> 3rd /start blocked with 403
    s2 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_b_h"],
    )
    assert s2.status_code == 200
    ab2 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": s2.json()["attempt_id"]},
        headers=users_and_headers["student_b_h"],
    )
    assert ab2.status_code == 200
    assert ab2.json()["abandon_reason"] == "USER_ABANDONED"

    s3_blocked = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_b_h"],
    )
    assert s3_blocked.status_code == 403

    # 6. Teacher review authorization & retry approval
    stu_b_id = users_and_headers["student_b"].id
    bad_approve = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/approve-retry/{stu_b_id}",
        headers=users_and_headers["other_h"],
    )
    assert bad_approve.status_code == 403

    good_approve = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/approve-retry/{stu_b_id}",
        headers=users_and_headers["owner_h"],
    )
    assert good_approve.status_code == 200

    # Student B can now start again, and attempt_count is still 0
    s3_ok = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=users_and_headers["student_b_h"],
    )
    assert s3_ok.status_code == 200
    att_stale = s3_ok.json()["attempt_id"]

    # 7. Stale attempt invalidation after teacher edits assessment questions
    reconfig = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment",
        json={
            "title": "Proctored Final Exam v2",
            "passing_score_percentage": 70.0,
            "max_retakes": 3,
            "proctoring_required": True,
            "questions": [
                {
                    "question_text": "Updated Question: 3 + 3?",
                    "options": ["5", "6", "7", "8"],
                    "correct_option_index": 1,
                }
            ],
        },
        headers=users_and_headers["owner_h"],
    )
    assert reconfig.status_code == 200

    stale_submit = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
        json={"answers": [1], "attempt_id": att_stale},
        headers=users_and_headers["student_b_h"],
    )
    assert stale_submit.status_code == 400

    # Student A cannot submit Student B's attempt ID either
    cross_sub = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
        json={"answers": [1], "attempt_id": att_stale},
        headers=users_and_headers["student_a_h"],
    )
    assert cross_sub.status_code in (400, 403)


def test_technical_failure_allowance_and_abuse_prevention(users_and_headers, proctored_course, db: Session):
    from app.models.analytics import AuditLog

    tech_stu = _get_or_create_user(db, "proctor_student_tech@eduflow.ai", "student", "Tech Student")
    tech_h = {
        "Authorization": f"Bearer {create_access_token(tech_stu.id, tech_stu.role)}",
        "Content-Type": "application/json",
    }

    # Clean state for tech_stu
    quiz = db.query(Quiz).filter(Quiz.course_id == proctored_course.id, Quiz.is_final_assessment == True).first()
    enr = db.query(Enrollment).filter(Enrollment.student_id == tech_stu.id, Enrollment.course_id == proctored_course.id).first()
    if not enr:
        db.add(Enrollment(student_id=tech_stu.id, course_id=proctored_course.id, progress_percentage=100.0))
    else:
        enr.final_assessment_passed = False
        enr.final_assessment_attempt_count = 0
    db.query(ProctoringRetryApproval).filter(
        ProctoringRetryApproval.student_id == tech_stu.id,
        ProctoringRetryApproval.quiz_id == quiz.id,
    ).update({ProctoringRetryApproval.consumed_by_attempt_id: None})
    for oa in db.query(QuizAttempt).filter(QuizAttempt.student_id == tech_stu.id, QuizAttempt.quiz_id == quiz.id).all():
        oa.retry_approval_id = None
        db.flush()
        db.query(ProctoringEvent).filter(ProctoringEvent.attempt_id == oa.id).delete()
        db.delete(oa)
    db.query(ProctoringRetryApproval).filter(
        ProctoringRetryApproval.student_id == tech_stu.id,
        ProctoringRetryApproval.quiz_id == quiz.id,
    ).delete()
    db.commit()

    stu_a_h = users_and_headers["student_a_h"]

    # 1. First technical-failure exemption (with duplicate CAMERA_INTERRUPTED events on same attempt)
    s1 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=tech_h,
    )
    assert s1.status_code == 200
    att1 = s1.json()["attempt_id"]

    for _ in range(2):
        ev = client.post(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
            json={
                "attempt_id": att1,
                "event_type": "CAMERA_INTERRUPTED",
                "event_timestamp": datetime.now(timezone.utc).isoformat(),
                "technical_status": "TRACK_ENDED",
            },
            headers=tech_h,
        )
        assert ev.status_code == 201

    cross_ev = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": att1,
            "event_type": "CAMERA_INTERRUPTED",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers=stu_a_h,
    )
    assert cross_ev.status_code == 403

    ab1 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": att1},
        headers=tech_h,
    )
    assert ab1.status_code == 200
    assert ab1.json()["abandon_reason"] == "TECHNICAL_FAILURE"

    # 2. Second technical-failure exemption
    s2 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=tech_h,
    )
    assert s2.status_code == 200
    att2 = s2.json()["attempt_id"]

    ev2 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/events",
        json={
            "attempt_id": att2,
            "event_type": "CAMERA_INTERRUPTED",
            "event_timestamp": datetime.now(timezone.utc).isoformat(),
            "technical_status": "TRACK_ENDED",
        },
        headers=tech_h,
    )
    assert ev2.status_code == 201

    ab2 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": att2},
        headers=tech_h,
    )
    assert ab2.status_code == 200
    assert ab2.json()["abandon_reason"] == "TECHNICAL_FAILURE"

    # 3. Third attempt blocked (403) requiring teacher review
    s3_blocked = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=tech_h,
    )
    assert s3_blocked.status_code == 403

    fa_meta = client.get(
        f"/api/v1/courses/{proctored_course.id}/final-assessment",
        headers=tech_h,
    )
    assert fa_meta.status_code == 200
    assert fa_meta.json()["technical_failure_count"] == 2
    assert fa_meta.json()["teacher_review_required"] is True

    # 4. Single-use teacher approval with reason -> AuditLog recorded, duplicate approval blocked (409)
    approve_after = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/approve-retry/{tech_stu.id}",
        json={"reason": "Verified USB webcam dropout with student"},
        headers=users_and_headers["owner_h"],
    )
    assert approve_after.status_code == 200
    assert approve_after.json()["status"] == "AVAILABLE"

    dup_approve = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/approve-retry/{tech_stu.id}",
        json={"reason": "Duplicate click"},
        headers=users_and_headers["owner_h"],
    )
    assert dup_approve.status_code == 409

    audit_entry = (
        db.query(AuditLog)
        .filter(AuditLog.action == "PROCTORING_RETRY_APPROVED")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert audit_entry is not None
    assert "Verified USB webcam dropout with student" in (audit_entry.details or "")

    # 5. Student consumes the 1 approved retry; historical counts are NOT reset
    s3_ok = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=tech_h,
    )
    assert s3_ok.status_code == 200
    att3 = s3_ok.json()["attempt_id"]

    # Abandoning that approved retry consumes it permanently and does not reset historical counts
    ab3 = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
        params={"attempt_id": att3},
        headers=tech_h,
    )
    assert ab3.status_code == 200
    assert ab3.json()["abandon_reason"] == "APPROVED_RETRY_ABANDONED"

    # 4th attempt is blocked again (same approval cannot be consumed twice)
    s4_blocked = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=tech_h,
    )
    assert s4_blocked.status_code == 403

    fa_after = client.get(f"/api/v1/courses/{proctored_course.id}/final-assessment", headers=tech_h)
    assert fa_after.json()["technical_failure_count"] == 2
    assert fa_after.json()["teacher_review_required"] is True

    # 6. Historical attempts and teacher reports remain accessible
    report = client.get(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/proctoring/report",
        headers=users_and_headers["owner_h"],
    )
    assert report.status_code == 200
    assert report.json()["total_attempts"] >= 4

    # 7. Non-proctored assessments reject proctoring events
    non_proc_course = db.query(Course).filter(Course.title == "Test Final Assessment Course").first()
    if non_proc_course:
        if not db.query(Enrollment).filter(Enrollment.student_id == tech_stu.id, Enrollment.course_id == non_proc_course.id).first():
            db.add(Enrollment(student_id=tech_stu.id, course_id=non_proc_course.id, progress_percentage=100.0))
            db.commit()
        s_np = client.post(
            f"/api/v1/courses/{non_proc_course.id}/final-assessment/start",
            json={"consent_given": False, "technical_status": "NON_PROCTORED"},
            headers=tech_h,
        )
        if s_np.status_code == 200:
            np_ev = client.post(
                f"/api/v1/courses/{non_proc_course.id}/final-assessment/proctoring/events",
                json={
                    "attempt_id": s_np.json()["attempt_id"],
                    "event_type": "CAMERA_INTERRUPTED",
                    "event_timestamp": datetime.now(timezone.utc).isoformat(),
                },
                headers=tech_h,
            )
            assert np_ev.status_code == 400


def test_postgresql_concurrency_start_abandon_submit(users_and_headers, proctored_course, db: Session):
    """Real PostgreSQL concurrency tests using parallel threads."""
    if db.get_bind().dialect.name == "sqlite":
        pytest.skip("Requires PostgreSQL row-level locking (SELECT ... FOR UPDATE)")
    conc_stu = _get_or_create_user(db, "proctor_conc_student@eduflow.ai", "student", "Concurrency Student")
    conc_h = {
        "Authorization": f"Bearer {create_access_token(conc_stu.id, conc_stu.role)}",
        "Content-Type": "application/json",
    }

    quiz = db.query(Quiz).filter(Quiz.course_id == proctored_course.id, Quiz.is_final_assessment == True).first()
    enr = db.query(Enrollment).filter(Enrollment.student_id == conc_stu.id, Enrollment.course_id == proctored_course.id).first()
    if not enr:
        db.add(Enrollment(student_id=conc_stu.id, course_id=proctored_course.id, progress_percentage=100.0))
    else:
        enr.final_assessment_passed = False
        enr.final_assessment_attempt_count = 0
    db.query(ProctoringRetryApproval).filter(
        ProctoringRetryApproval.student_id == conc_stu.id,
        ProctoringRetryApproval.quiz_id == quiz.id,
    ).update({ProctoringRetryApproval.consumed_by_attempt_id: None})
    for oa in db.query(QuizAttempt).filter(QuizAttempt.student_id == conc_stu.id, QuizAttempt.quiz_id == quiz.id).all():
        oa.retry_approval_id = None
        db.flush()
        db.query(ProctoringEvent).filter(ProctoringEvent.attempt_id == oa.id).delete()
        db.delete(oa)
    db.query(ProctoringRetryApproval).filter(
        ProctoringRetryApproval.student_id == conc_stu.id,
        ProctoringRetryApproval.quiz_id == quiz.id,
    ).delete()
    db.commit()

    # 1. Parallel /start requests create at most 1 active in_progress attempt
    def call_start(_):
        return client.post(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
            json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
            headers=conc_h,
        )

    with ThreadPoolExecutor(max_workers=4) as pool:
        start_results = list(pool.map(call_start, range(4)))

    ok_starts = [r for r in start_results if r.status_code == 200]
    assert len(ok_starts) == 4
    attempt_ids = {r.json()["attempt_id"] for r in ok_starts}
    assert len(attempt_ids) == 1
    active_att_id = next(iter(attempt_ids))

    # 2. Parallel /abandon requests classify the attempt only once
    def call_abandon(_):
        return client.post(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/abandon",
            params={"attempt_id": active_att_id},
            headers=conc_h,
        )

    with ThreadPoolExecutor(max_workers=4) as pool:
        abandon_results = list(pool.map(call_abandon, range(4)))

    abandoned_true = [r for r in abandon_results if r.status_code == 200 and r.json().get("abandoned") is True]
    assert len(abandoned_true) == 1

    # 3. Start a fresh attempt and run parallel /submit requests -> attempt_count increments exactly once
    s_fresh = client.post(
        f"/api/v1/courses/{proctored_course.id}/final-assessment/start",
        json={"consent_given": True, "technical_status": "CAMERA_VERIFIED"},
        headers=conc_h,
    )
    assert s_fresh.status_code == 200
    sub_att_id = s_fresh.json()["attempt_id"]

    def call_submit(_):
        return client.post(
            f"/api/v1/courses/{proctored_course.id}/final-assessment/submit",
            json={"answers": [1], "attempt_id": sub_att_id},
            headers=conc_h,
        )

    with ThreadPoolExecutor(max_workers=4) as pool:
        submit_results = list(pool.map(call_submit, range(4)))

    ok_submits = [r for r in submit_results if r.status_code == 200]
    assert len(ok_submits) == 1

    db.expire_all()
    enr_after = db.query(Enrollment).filter(
        Enrollment.student_id == conc_stu.id,
        Enrollment.course_id == proctored_course.id,
    ).first()
    assert enr_after.final_assessment_attempt_count == 1



