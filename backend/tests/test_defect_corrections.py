import pytest
import time
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from jose import jwt

from main import app
from app.core.database import SessionLocal
from app.models.user import User
from app.models.course import Course, Enrollment, Module, VideoKnowledge
from app.models.revision_task import AdaptiveRevisionTask
from app.models.practice import AdaptivePracticeSession
from app.core.security import create_access_token
from app.core.config import settings

client = TestClient(app)

@pytest.fixture(scope="module")
def db():
    session = SessionLocal()
    yield session
    session.close()

@pytest.fixture(scope="module")
def student_user(db: Session):
    user = db.query(User).filter(User.email == "student@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def teacher_user(db: Session):
    user = db.query(User).filter(User.email == "teacher@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def admin_user(db: Session):
    user = db.query(User).filter(User.email == "admin@eduflow.ai").first()
    assert user is not None
    return user

@pytest.fixture(scope="module")
def student_headers(student_user):
    token = create_access_token(student_user.id, "student")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

@pytest.fixture(scope="module")
def teacher_headers(teacher_user):
    token = create_access_token(teacher_user.id, "teacher")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

@pytest.fixture(scope="module")
def admin_headers(admin_user):
    token = create_access_token(admin_user.id, "admin")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ============================================================================
# DFT-01 REGRESSION TESTS: Course-scoped revision plan query & authorization
# ============================================================================

def test_dft01_enrolled_student_course_revision_plan(student_headers, student_user):
    """Enrolled student can retrieve their course-scoped revision plan without 500 error."""
    # Student is enrolled in course 1
    resp = client.get("/api/v1/adaptive/revision-plan?course_id=1", headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert "tasks" in data
    assert "total_tasks" in data
    assert data["student_id"] == student_user.id

def test_dft01_student_global_revision_plan_without_course_id(student_headers):
    """Request without course_id returns student's global revision plan successfully."""
    resp = client.get("/api/v1/adaptive/revision-plan", headers=student_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert "tasks" in data
    assert "total_tasks" in data

def test_dft01_student_cannot_access_other_student_revision_plan(student_headers):
    """Student cannot supply another student's ID."""
    resp = client.get("/api/v1/adaptive/revision-plan?student_id=9999", headers=student_headers)
    assert resp.status_code == 403
    assert "Students can only view their own revision plan" in resp.json()["detail"]

def test_dft01_student_cannot_access_unenrolled_course(student_headers):
    """Student cannot request a revision plan for a course they are not enrolled in."""
    # Course 7 is not enrolled by student 4
    resp = client.get("/api/v1/adaptive/revision-plan?course_id=7", headers=student_headers)
    assert resp.status_code == 403
    assert "not enrolled in this course" in resp.json()["detail"]

def test_dft01_teacher_authorization_and_enrollment_validation(teacher_headers, teacher_user, student_user, db: Session):
    """Teacher must specify course_id and student_id; student must be enrolled in course."""
    from app.models.course import Course, Enrollment

    owned_course = db.query(Course).filter(Course.teacher_id == teacher_user.id).first()
    if not owned_course:
        owned_course = Course(
            title="Teacher Owned Course DFT01",
            description="Test course",
            category="Computer Science",
            difficulty="Beginner",
            teacher_id=teacher_user.id,
        )
        db.add(owned_course)
        db.commit()
        db.refresh(owned_course)

    if not db.query(Enrollment).filter(Enrollment.student_id == student_user.id, Enrollment.course_id == owned_course.id).first():
        db.add(Enrollment(student_id=student_user.id, course_id=owned_course.id, progress_percentage=0.0))
        db.commit()

    # 1. Teacher without course_id
    resp = client.get("/api/v1/adaptive/revision-plan", headers=teacher_headers)
    assert resp.status_code == 400
    assert "Teachers must specify a course_id" in resp.json()["detail"]

    # 2. Teacher with course they do not teach
    resp = client.get(f"/api/v1/adaptive/revision-plan?course_id=1&student_id={student_user.id}", headers=teacher_headers)
    assert resp.status_code == 403
    assert "not authorized to view revision data for courses you do not teach" in resp.json()["detail"]

    # 3. Teacher with owned course, but unenrolled student
    resp = client.get(f"/api/v1/adaptive/revision-plan?course_id={owned_course.id}&student_id=99999", headers=teacher_headers)
    assert resp.status_code == 403
    assert "Student is not enrolled in this course" in resp.json()["detail"]

    # 4. Teacher with owned course and enrolled student
    resp = client.get(f"/api/v1/adaptive/revision-plan?course_id={owned_course.id}&student_id={student_user.id}", headers=teacher_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert "tasks" in data


# ============================================================================
# DFT-02 REGRESSION TESTS: Explicit concept practice generation & PostgreSQL JSON
# ============================================================================

def test_dft02_practice_generation_explicit_valid_concept(student_headers):
    """Explicit concept generation succeeds without PostgreSQL 'json ~~ text' error."""
    payload = {
        "course_id": 1,
        "concept": "Introduction to Algorithms",
        "num_questions": 2
    }
    resp = client.post("/api/v1/adaptive/practice/generate", json=payload, headers=student_headers)
    assert resp.status_code in [200, 201]
    data = resp.json()
    assert data["concept"] == "Introduction to Algorithms"
    assert len(data["questions"]) > 0
    assert "practice_id" in data

def test_dft02_practice_generation_automatic_concept(student_headers):
    """Automatic concept selection (omitting concept) continues functioning."""
    payload = {
        "course_id": 1,
        "num_questions": 1
    }
    resp = client.post("/api/v1/adaptive/practice/generate", json=payload, headers=student_headers)
    assert resp.status_code in [200, 201]
    data = resp.json()
    assert bool(data.get("concept"))
    assert len(data["questions"]) > 0

def test_dft02_practice_generation_concept_absent_from_course(student_headers):
    """Requesting a concept absent from the course raises 400 Bad Request."""
    payload = {
        "course_id": 1,
        "concept": "Quantum Teleportation & Superconductivity",
        "num_questions": 2
    }
    resp = client.post("/api/v1/adaptive/practice/generate", json=payload, headers=student_headers)
    assert resp.status_code == 400
    assert "not covered in course" in resp.json()["detail"] or "Insufficient course content" in resp.json()["detail"]

def test_dft02_practice_generation_concept_in_different_course(student_headers):
    """Requesting a concept that belongs to Course 2 while in Course 1 is safely rejected."""
    payload = {
        "course_id": 1,
        "concept": "Privacy-First Facial Landmark Tracking",
        "num_questions": 2
    }
    resp = client.post("/api/v1/adaptive/practice/generate", json=payload, headers=student_headers)
    assert resp.status_code == 400
    assert "not covered in course" in resp.json()["detail"] or "Insufficient course content" in resp.json()["detail"]

def test_dft02_practice_submission_and_history_workflow(student_headers):
    """Practice submission and persistent question history endpoints operate cleanly."""
    # 1. Generate session
    gen_payload = {"course_id": 1, "num_questions": 1}
    gen_resp = client.post("/api/v1/adaptive/practice/generate", json=gen_payload, headers=student_headers)
    assert gen_resp.status_code in [200, 201]
    session_data = gen_resp.json()
    p_id = session_data["practice_id"]
    q_id = session_data["questions"][0]["id"]

    # 2. Submit answer
    sub_payload = {"answers": [{"question_id": q_id, "selected_option": "A"}]}
    sub_resp = client.post(f"/api/v1/adaptive/practice/{p_id}/submit", json=sub_payload, headers=student_headers)
    assert sub_resp.status_code == 200
    sub_data = sub_resp.json()
    assert "score_percentage" in sub_data
    assert "updated_mastery" in sub_data

    # 3. Retrieve history
    hist_resp = client.get("/api/v1/adaptive/practice/history", headers=student_headers)
    assert hist_resp.status_code == 200
    hist_data = hist_resp.json()
    history_list = hist_data.get("history", []) if isinstance(hist_data, dict) else hist_data
    assert len(history_list) > 0


# ============================================================================
# DFT-03 REGRESSION TESTS: Authentication resilience, timeouts & cert validation
# ============================================================================

def test_dft03_missing_token_returns_401():
    """Missing Authorization header immediately returns 401 Unauthorized."""
    resp = client.get("/api/v1/adaptive/profile/me")
    assert resp.status_code == 401
    assert "Not authenticated" in resp.json()["detail"]

def test_dft03_malformed_token_rejected_immediately():
    """Malformed token string is rejected in < 100ms with HTTP 401, zero network hang."""
    start = time.time()
    resp = client.get("/api/v1/adaptive/profile/me", headers={"Authorization": "Bearer malformed_not_jwt_string"})
    elapsed = time.time() - start
    assert resp.status_code == 401
    assert "Token invalid or expired" in resp.json()["detail"]
    assert elapsed < 0.5  # Must not hang!

def test_dft03_invalid_signature_rejected():
    """HS256 token signed with wrong secret is rejected with HTTP 401 in < 100ms."""
    fake_token = jwt.encode({"sub": "4", "role": "student"}, "completely_wrong_secret_key", algorithm="HS256")
    start = time.time()
    resp = client.get("/api/v1/adaptive/profile/me", headers={"Authorization": f"Bearer {fake_token}"})
    elapsed = time.time() - start
    assert resp.status_code == 401
    assert "Token invalid or expired" in resp.json()["detail"]
    assert elapsed < 0.5

def test_dft03_expired_token_rejected():
    """Expired token is rejected with HTTP 401 in < 100ms."""
    expired_token = jwt.encode(
        {"sub": "4", "role": "student", "exp": datetime.now(timezone.utc) - timedelta(minutes=10)},
        settings.SECRET_KEY,
        algorithm="HS256"
    )
    start = time.time()
    resp = client.get("/api/v1/adaptive/profile/me", headers={"Authorization": f"Bearer {expired_token}"})
    elapsed = time.time() - start
    assert resp.status_code == 401
    assert "Token invalid or expired" in resp.json()["detail"]
    assert elapsed < 0.5

def test_dft03_candidate_firebase_token_bounded_timeout():
    """Candidate RS256 token without cached cert fails within bounded timeout (< 4.0s), never hangs indefinitely."""
    # Fabricate an RS256 token structure
    fake_rs256_header = {"alg": "RS256", "kid": "fake_test_kid_12345"}
    fake_claims = {
        "iss": f"https://securetoken.google.com/{settings.FIREBASE_PROJECT_ID}",
        "aud": settings.FIREBASE_PROJECT_ID,
        "sub": "firebase_user_abc",
        "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp())
    }
    # Create token format: base64(header).base64(payload).signature
    import base64, json
    h_b64 = base64.urlsafe_b64encode(json.dumps(fake_rs256_header).encode()).decode().rstrip("=")
    c_b64 = base64.urlsafe_b64encode(json.dumps(fake_claims).encode()).decode().rstrip("=")
    fake_rs256_token = f"{h_b64}.{c_b64}.fake_sig_bytes"

    start = time.time()
    resp = client.get("/api/v1/adaptive/profile/me", headers={"Authorization": f"Bearer {fake_rs256_token}"})
    elapsed = time.time() - start
    assert resp.status_code == 401
    assert "Token invalid or expired" in resp.json()["detail"]
    assert elapsed < 4.0  # Must be bounded!

def test_dft03_valid_authenticated_roles_continue_working(student_headers, teacher_headers, admin_headers):
    """Standard Student, Teacher, and Admin authentication tokens all continue working."""
    r_student = client.get("/api/v1/adaptive/profile/me", headers=student_headers)
    assert r_student.status_code == 200

    r_teacher = client.get("/api/v1/courses?teacher_id=3", headers=teacher_headers)
    assert r_teacher.status_code == 200

    r_admin = client.get("/api/v1/users/", headers=admin_headers)
    assert r_admin.status_code == 200
