"""Tests for Final Assessment time-limit enforcement, concurrency, and untimed compatibility."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import uuid
import pytest
from fastapi.testclient import TestClient

from main import app
from app.core.database import SessionLocal
from app.core.security import create_access_token, get_password_hash
from app.models.course import Course, Enrollment
from app.models.quiz import Quiz, QuizAttempt, QuizQuestion
from app.models.user import User

client = TestClient(app)


@pytest.fixture
def timed_env():
    db = SessionLocal()
    tag = uuid.uuid4().hex[:8]
    teacher = User(
        email=f"t_time_{tag}@eduflow.ai",
        username=f"t_time_{tag}",
        full_name="Timed Teacher",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_verified=True,
    )
    student = User(
        email=f"s_time_{tag}@eduflow.ai",
        username=f"s_time_{tag}",
        full_name="Timed Student",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_verified=True,
    )
    db.add_all([teacher, student])
    db.commit()
    db.refresh(teacher)
    db.refresh(student)

    course = Course(
        title=f"Timed Assessment Course {tag}",
        description="Test course for timed assessment enforcement",
        teacher_id=teacher.id,
        status="published",
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    quiz = Quiz(
        course_id=course.id,
        title="Timed Final",
        is_final_assessment=True,
        passing_score_percentage=70.0,
        max_retakes=5,
        time_limit_minutes=10,
        proctoring_required=False,
        config_version=1,
    )
    db.add(quiz)
    db.commit()
    db.refresh(quiz)

    q1 = QuizQuestion(
        quiz_id=quiz.id,
        question_text="2+2?",
        options=["3", "4", "5", "6"],
        correct_option_index=1,
        explanation="2+2=4",
        difficulty_level="Easy",
    )
    db.add(q1)

    enr = Enrollment(
        student_id=student.id,
        course_id=course.id,
        progress_percentage=100.0,
    )
    db.add(enr)
    db.commit()

    stu_hdr = {"Authorization": f"Bearer {create_access_token(subject=student.id, role=student.role)}"}
    tch_hdr = {"Authorization": f"Bearer {create_access_token(subject=teacher.id, role=teacher.role)}"}

    yield {
        "db": db,
        "course": course,
        "quiz": quiz,
        "student": student,
        "stu_hdr": stu_hdr,
        "tch_hdr": tch_hdr,
    }
    db.close()


def test_normal_submission_before_deadline(timed_env):
    cid = timed_env["course"].id
    r_start = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    assert r_start.status_code == 200
    data = r_start.json()
    assert data["time_limit_minutes"] == 10
    assert data["remaining_seconds"] is not None
    assert 590 <= data["remaining_seconds"] <= 600
    assert data["expires_at"] is not None

    r_sub = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [1], "attempt_id": data["attempt_id"]},
        headers=timed_env["stu_hdr"],
    )
    assert r_sub.status_code == 200
    assert r_sub.json()["passed"] is True


def test_submission_exactly_at_deadline_and_after_deadline(timed_env):
    db = timed_env["db"]
    cid = timed_env["course"].id

    # Start attempt 1
    r1 = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    att1_id = r1.json()["attempt_id"]
    att1 = db.query(QuizAttempt).filter(QuizAttempt.id == att1_id).first()
    # Set started_at so deadline is 10 minutes + 1s buffer in future (still <= deadline)
    att1.started_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=10) + timedelta(seconds=2)
    db.commit()

    # Fail intentionally (answer 0) to keep retakes available
    r_sub_ok = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [0], "attempt_id": att1_id},
        headers=timed_env["stu_hdr"],
    )
    assert r_sub_ok.status_code == 200
    assert r_sub_ok.json()["passed"] is False

    # Start attempt 2 and expire it past deadline
    r2 = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    att2_id = r2.json()["attempt_id"]
    att2 = db.query(QuizAttempt).filter(QuizAttempt.id == att2_id).first()
    att2.started_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=11)
    db.commit()

    r_sub_exp = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [1], "attempt_id": att2_id},
        headers=timed_env["stu_hdr"],
    )
    assert r_sub_exp.status_code == 400
    detail = r_sub_exp.json()["detail"]
    assert detail["code"] == "ASSESSMENT_TIME_EXPIRED"

    db.refresh(att2)
    assert att2.status == "abandoned"
    assert att2.abandon_reason == "TIME_EXPIRED"

    # Expired attempt resubmission must fail
    r_resub = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [1], "attempt_id": att2_id},
        headers=timed_env["stu_hdr"],
    )
    assert r_resub.status_code == 400


def test_refresh_preserves_deadline_and_direct_submit_blocked(timed_env):
    db = timed_env["db"]
    cid = timed_env["course"].id

    # Direct submit without /start blocked on timed assessment
    r_direct = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [1]},
        headers=timed_env["stu_hdr"],
    )
    assert r_direct.status_code == 400

    # Start and simulate 4 minutes elapsed before page refresh
    r1 = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    att_id = r1.json()["attempt_id"]
    att = db.query(QuizAttempt).filter(QuizAttempt.id == att_id).first()
    att.started_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=4)
    db.commit()

    # Refresh calls /start again -> resumes same attempt with ~360s remaining
    r2 = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    assert r2.status_code == 200
    assert r2.json()["attempt_id"] == att_id
    assert 350 <= r2.json()["remaining_seconds"] <= 365


def test_duplicate_and_parallel_submissions(timed_env):
    if timed_env["db"].get_bind().dialect.name == "sqlite":
        pytest.skip("Requires PostgreSQL row-level locking (SELECT ... FOR UPDATE)")
    cid = timed_env["course"].id
    r_start = client.post(
        f"/api/v1/courses/{cid}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=timed_env["stu_hdr"],
    )
    att_id = r_start.json()["attempt_id"]

    def do_submit():
        return client.post(
            f"/api/v1/courses/{cid}/final-assessment/submit",
            json={"answers": [1], "attempt_id": att_id},
            headers=timed_env["stu_hdr"],
        ).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        codes = list(pool.map(lambda _: do_submit(), range(4)))

    assert codes.count(200) == 1
    assert codes.count(400) == 3


def test_untimed_assessment_compatibility(timed_env):
    db = timed_env["db"]
    quiz = timed_env["quiz"]
    cid = timed_env["course"].id
    quiz.time_limit_minutes = None
    db.commit()

    # Untimed direct submission without attempt_id remains supported
    r = client.post(
        f"/api/v1/courses/{cid}/final-assessment/submit",
        json={"answers": [1]},
        headers=timed_env["stu_hdr"],
    )
    assert r.status_code == 200
    assert r.json()["passed"] is True
