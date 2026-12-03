import pytest
from datetime import datetime
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from main import app
from app.core.database import SessionLocal
from app.models.user import User
from app.models.course import Course, Enrollment, Certificate
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt
from app.core.security import create_access_token

client = TestClient(app)

@pytest.fixture(scope="module")
def db():
    session = SessionLocal()
    yield session
    session.close()

@pytest.fixture(scope="module")
def teacher_user(db: Session):
    user = db.query(User).filter(User.email == "teacher@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def student_user(db: Session):
    user = db.query(User).filter(User.email == "student@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def admin_user(db: Session):
    user = db.query(User).filter(User.email == "admin@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def teacher_headers(teacher_user):
    token = create_access_token(teacher_user.id, "teacher")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

@pytest.fixture(scope="module")
def student_headers(student_user):
    token = create_access_token(student_user.id, "student")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

@pytest.fixture(scope="module")
def admin_headers(admin_user):
    token = create_access_token(admin_user.id, "admin")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

@pytest.fixture(scope="module")
def test_course(db: Session, teacher_user):
    """Ensure a dedicated test course owned by teacher exists."""
    course = db.query(Course).filter(Course.title == "Test Final Assessment Course").first()
    if not course:
        course = Course(
            title="Test Final Assessment Course",
            description="Course created specifically for testing mandatory final assessment verification.",
            category="Computer Science",
            difficulty="Intermediate",
            duration_hours=10.0,
            teacher_id=teacher_user.id
        )
        db.add(course)
        db.commit()
        db.refresh(course)
    return course

@pytest.fixture(scope="module")
def legacy_course(db: Session, teacher_user):
    """A course without final assessment to test backward compatibility."""
    course = db.query(Course).filter(Course.title == "Legacy Course Without Assessment").first()
    if not course:
        course = Course(
            title="Legacy Course Without Assessment",
            description="Legacy course without final assessment.",
            category="History",
            difficulty="Beginner",
            duration_hours=5.0,
            teacher_id=teacher_user.id
        )
        db.add(course)
        db.commit()
        db.refresh(course)
    return course


# ============================================================================
# WORKSTREAM B TESTS: Mandatory Final Course Assessment
# ============================================================================

def test_student_cannot_configure_final_assessment(student_headers, test_course):
    """Students are forbidden from configuring course final assessments."""
    payload = {
        "title": "Unauthorized Final Assessment",
        "passing_score_percentage": 70.0,
        "max_retakes": 2,
        "questions": [
            {
                "question_text": "What is 2+2?",
                "options": ["3", "4", "5"],
                "correct_option_index": 1
            }
        ]
    }
    resp = client.post(f"/api/v1/courses/{test_course.id}/final-assessment", json=payload, headers=student_headers)
    assert resp.status_code == 403


def test_teacher_configure_final_assessment_success(teacher_headers, test_course, db: Session):
    """Teacher who owns course can configure the final assessment with questions and thresholds."""
    payload = {
        "title": "Comprehensive Final Exam: Computer Science",
        "passing_score_percentage": 75.0,
        "max_retakes": 2,
        "time_limit_minutes": 45,
        "questions": [
            {
                "question_text": "What is the time complexity of quicksort in the average case?",
                "options": ["O(n)", "O(n log n)", "O(n^2)", "O(log n)"],
                "correct_option_index": 1,
                "explanation": "Average case of quicksort is O(n log n).",
                "difficulty_level": "Medium"
            },
            {
                "question_text": "Which data structure uses LIFO order?",
                "options": ["Queue", "Stack", "Heap", "Tree"],
                "correct_option_index": 1,
                "explanation": "A stack is Last-In, First-Out (LIFO).",
                "difficulty_level": "Easy"
            }
        ]
    }
    resp = client.post(f"/api/v1/courses/{test_course.id}/final-assessment", json=payload, headers=teacher_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["passing_score_percentage"] == 75.0
    assert data["max_retakes"] == 2
    assert data["question_count"] == 2

    # Verify in DB
    quiz = db.query(Quiz).filter(Quiz.course_id == test_course.id, Quiz.is_final_assessment == True).first()
    assert quiz is not None
    assert quiz.passing_score_percentage == 75.0
    assert quiz.max_retakes == 2


def test_unenrolled_student_cannot_view_final_assessment(student_headers, test_course, db: Session, student_user):
    """Unenrolled student cannot access final assessment."""
    # Ensure student is not enrolled
    db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == test_course.id).delete()
    db.commit()

    resp = client.get(f"/api/v1/courses/{test_course.id}/final-assessment", headers=student_headers)
    assert resp.status_code == 403
    assert "enrolled" in resp.json()["detail"].lower()


def test_student_view_final_assessment_masks_answers(student_headers, test_course, student_user, db: Session):
    """Enrolled student gets metadata only on GET /final-assessment; questions appear after /start with answers masked."""
    # Enroll student
    enrollment = Enrollment(
        student_id=student_user.id,
        course_id=test_course.id,
        progress_percentage=50.0,
        is_completed=False,
        final_assessment_passed=False
    )
    db.add(enrollment)
    db.commit()

    resp = client.get(f"/api/v1/courses/{test_course.id}/final-assessment", headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["passing_score_percentage"] == 75.0
    assert data["question_count"] == 2
    assert data["proctoring_required"] is False
    assert "questions" not in data

    # Start non-proctored attempt to retrieve questions with answers masked
    start_resp = client.post(
        f"/api/v1/courses/{test_course.id}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=student_headers,
    )
    assert start_resp.status_code == 200
    start_data = start_resp.json()
    assert len(start_data["questions"]) == 2

    # Strict privacy/integrity check: correct_option_index and explanation MUST NOT be sent to student
    for q in start_data["questions"]:
        assert "correct_option_index" not in q
        assert "explanation" not in q
        assert "options" in q
        assert "question_text" in q


def test_course_progress_100_percent_does_not_complete_without_final_assessment(student_headers, test_course, student_user, db: Session):
    """When a course has a final assessment, setting lesson progress to 100% does NOT mark is_completed=True."""
    payload = {"progress_percentage": 100.0}
    resp = client.post(f"/api/v1/courses/{test_course.id}/progress", json=payload, headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["progress_percentage"] == 100.0
    assert data["is_completed"] is False
    assert data["final_assessment_passed"] is False

    # Verify DB state directly
    enr = db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == test_course.id).first()
    assert enr.is_completed is False
    assert enr.final_assessment_passed is False


def test_claim_certificate_blocked_when_final_assessment_not_passed(student_headers, test_course):
    """Claiming certificate is strictly rejected (403 Forbidden) if final assessment is not passed."""
    resp = client.post(f"/api/v1/courses/{test_course.id}/claim-certificate", headers=student_headers)
    assert resp.status_code == 403
    assert "Certificate issuance blocked: You must pass the mandatory Final Course Assessment" in resp.json()["detail"]


def test_student_submits_failing_final_assessment(student_headers, test_course, db: Session, student_user):
    """Submitting answers below passing threshold fails, records attempt, and keeps is_completed=False."""
    # Questions correct answers are index 1 and 1.
    # 1 correct (index 1), 1 wrong (index 0) -> 50% score (< 75%)
    submission = {
        "answers": [1, 0]
    }
    resp = client.post(f"/api/v1/courses/{test_course.id}/final-assessment/submit", json=submission, headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["passed"] is False
    assert data["score_percentage"] == 50.0
    assert data["attempt_number"] == 1
    assert data["max_retakes"] == 2
    assert data["remaining_retakes"] == 1
    assert data["is_course_completed"] is False
    assert data["certificate_eligible"] is False

    # Check enrollment status
    enr = db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == test_course.id).first()
    assert enr.final_assessment_passed is False
    assert enr.final_assessment_attempt_count == 1
    assert enr.is_completed is False


def test_student_passes_final_assessment_completes_course(student_headers, test_course, db: Session, student_user):
    """Submitting passing answers marks final_assessment_passed=True and completes course since progress=100%."""
    start_resp = client.post(
        f"/api/v1/courses/{test_course.id}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=student_headers,
    )
    assert start_resp.status_code == 200
    attempt_id = start_resp.json()["attempt_id"]

    # Both correct: [1, 1] -> 100% score (>= 75%)
    submission = {
        "answers": [1, 1],
        "attempt_id": attempt_id,
    }
    resp = client.post(f"/api/v1/courses/{test_course.id}/final-assessment/submit", json=submission, headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["passed"] is True
    assert data["score_percentage"] == 100.0
    assert data["attempt_number"] == 2
    assert data["is_course_completed"] is True
    assert data["certificate_eligible"] is True

    # Check DB
    enr = db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == test_course.id).first()
    assert enr.final_assessment_passed is True
    assert enr.is_completed is True


def test_claim_certificate_succeeds_after_passing_final_assessment(student_headers, test_course):
    """Student can now claim certificate after passing final assessment with 100% progress."""
    resp = client.post(f"/api/v1/courses/{test_course.id}/claim-certificate", headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ISSUED"
    assert "EDU-CERT-" in data["certificate_code"]
    assert data["course_title"] == test_course.title


def test_max_retakes_enforcement(teacher_headers, student_headers, db: Session, teacher_user, student_user):
    """When max retakes limit is exhausted on failing attempts, further submissions return 400."""
    # Create single-attempt course
    strict_course = Course(
        title="Strict Assessment Course Unique",
        description="Course with max_retakes=1",
        category="Security",
        teacher_id=teacher_user.id
    )
    db.add(strict_course)
    db.commit()
    db.refresh(strict_course)

    # Configure assessment with max_retakes=1
    payload = {
        "title": "Strict Final Exam",
        "passing_score_percentage": 80.0,
        "max_retakes": 1,
        "questions": [
            {
                "question_text": "Is security important?",
                "options": ["Yes", "No"],
                "correct_option_index": 0
            }
        ]
    }
    resp = client.post(f"/api/v1/courses/{strict_course.id}/final-assessment", json=payload, headers=teacher_headers)
    assert resp.status_code == 200

    # Enroll student
    enr = Enrollment(
        student_id=student_user.id,
        course_id=strict_course.id,
        progress_percentage=100.0,
        is_completed=False,
        final_assessment_passed=False,
        final_assessment_attempt_count=0
    )
    db.add(enr)
    db.commit()

    # Attempt 1: Fail (selected option 1, which is incorrect)
    sub1 = {"answers": [1]}
    resp1 = client.post(f"/api/v1/courses/{strict_course.id}/final-assessment/submit", json=sub1, headers=student_headers)
    assert resp1.status_code == 200
    assert resp1.json()["passed"] is False

    # Attempt 2: Blocked by max retakes
    resp2 = client.post(f"/api/v1/courses/{strict_course.id}/final-assessment/submit", json=sub1, headers=student_headers)
    assert resp2.status_code == 400
    assert "Maximum assessment retake limit reached" in resp2.json()["detail"]


def test_course_without_assessment_cannot_complete_or_claim_certificate(student_headers, legacy_course, student_user, db: Session):
    """No grandfathering: courses without a final assessment cannot complete or issue certificates."""
    db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == legacy_course.id).delete()
    db.commit()

    payload = {"progress_percentage": 100.0}
    resp = client.post(f"/api/v1/courses/{legacy_course.id}/progress", json=payload, headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["progress_percentage"] == 100.0
    assert data["is_completed"] is False

    cert_resp = client.post(f"/api/v1/courses/{legacy_course.id}/claim-certificate", headers=student_headers)
    assert cert_resp.status_code == 403


def test_already_passed_student_cannot_resubmit(student_headers, test_course):
    """Students who already passed cannot resubmit to farm XP."""
    resp = client.post(f"/api/v1/courses/{test_course.id}/final-assessment/submit", json={"answers": [1, 1]}, headers=student_headers)
    assert resp.status_code == 400
    assert "already passed" in resp.json()["detail"].lower()


def test_other_teacher_cannot_view_final_assessment_answers(db: Session, test_course):
    """Non-owner teacher cannot view final assessment answer keys."""
    other_teacher = db.query(User).filter(User.role == "teacher", User.id != test_course.teacher_id).first()
    if other_teacher:
        tok = create_access_token(other_teacher.id, "teacher")
        hdrs = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
        resp = client.get(f"/api/v1/courses/{test_course.id}/final-assessment", headers=hdrs)
        assert resp.status_code == 403
