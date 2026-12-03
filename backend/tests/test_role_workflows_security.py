"""Role workflow, ownership, security boundary, and admin operation tests."""
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from main import app
from app.api.deps import get_db
from app.core.database import Base
from app.core.security import create_access_token, create_refresh_token, get_password_hash
from app.models.course import Course, Enrollment, Module
from app.models.quiz import Quiz, QuizAttempt, QuizQuestion
from app.models.user import User


@pytest.fixture()
def workflow_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()

    admin = User(
        email="admin_wf@example.com",
        username="admin_wf",
        full_name="Admin User",
        hashed_password=get_password_hash("AdminPass123!"),
        role="admin",
        is_active=True,
        is_verified=True,
    )
    teacher_a = User(
        email="teachera_wf@example.com",
        username="teachera_wf",
        full_name="Teacher Alpha",
        hashed_password=get_password_hash("TeachPass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    teacher_b = User(
        email="teacherb_wf@example.com",
        username="teacherb_wf",
        full_name="Teacher Beta",
        hashed_password=get_password_hash("TeachPass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    student = User(
        email="student_wf@example.com",
        username="student_wf",
        full_name="Student One",
        hashed_password=get_password_hash("StudPass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add_all([admin, teacher_a, teacher_b, student])
    db.commit()
    for u in (admin, teacher_a, teacher_b, student):
        db.refresh(u)

    pub_course = Course(
        title="Published Python Course",
        description="Public course",
        category="Programming",
        difficulty="Beginner",
        status="published",
        teacher_id=teacher_a.id,
        is_premium=False,
    )
    draft_course = Course(
        title="Beta Private Draft",
        description="Unpublished draft",
        category="Programming",
        difficulty="Advanced",
        status="draft",
        teacher_id=teacher_b.id,
        is_premium=True,
    )
    db.add_all([pub_course, draft_course])
    db.commit()
    db.refresh(pub_course)
    db.refresh(draft_course)

    mod_pub = Module(
        course_id=pub_course.id,
        title="Intro Module",
        description="Intro",
        order=1,
        duration_minutes=15,
        video_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        transcript="Sample transcript",
    )
    mod_draft = Module(
        course_id=draft_course.id,
        title="Secret Draft Module",
        description="Secret",
        order=1,
        duration_minutes=20,
        video_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        transcript="Draft transcript",
    )
    db.add_all([mod_pub, mod_draft])
    db.commit()
    db.refresh(mod_pub)
    db.refresh(mod_draft)

    enrollment = Enrollment(
        student_id=student.id,
        course_id=pub_course.id,
        progress_percentage=50.0,
        is_completed=False,
    )
    db.add(enrollment)
    db.commit()

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)

    yield {
        "client": client,
        "db": db,
        "admin": admin,
        "teacher_a": teacher_a,
        "teacher_b": teacher_b,
        "student": student,
        "pub_course": pub_course,
        "draft_course": draft_course,
        "mod_pub": mod_pub,
        "mod_draft": mod_draft,
    }

    app.dependency_overrides.clear()
    db.close()
    engine.dispose()


def _auth(user: User) -> dict:
    token = create_access_token(user.id, user.role)
    return {"Authorization": f"Bearer {token}"}


def test_refresh_token_rejected_as_access_token(workflow_env):
    client = workflow_env["client"]
    student = workflow_env["student"]
    refresh = create_refresh_token(student.id, student.role)
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {refresh}"})
    assert res.status_code == 401


def test_teacher_cross_ownership_and_student_video_analyze_blocked(workflow_env):
    client = workflow_env["client"]
    teacher_a = workflow_env["teacher_a"]
    student = workflow_env["student"]
    draft_course = workflow_env["draft_course"]

    # Teacher A cannot read Teacher B's private/draft course modules or prerequisites
    res_mods = client.get(f"/api/v1/courses/{draft_course.id}/modules", headers=_auth(teacher_a))
    assert res_mods.status_code == 403

    res_prereq = client.get(f"/api/v1/adaptive/courses/{draft_course.id}/prerequisites", headers=_auth(teacher_a))
    assert res_prereq.status_code == 403

    # Student cannot invoke POST /videos/analyze
    res_analyze = client.post(
        "/api/v1/videos/analyze",
        json={"video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "course_id": workflow_env["pub_course"].id},
        headers=_auth(student),
    )
    assert res_analyze.status_code == 403


def test_course_listing_visibility_and_teacher_mine_filter(workflow_env):
    client = workflow_env["client"]
    student = workflow_env["student"]
    teacher_b = workflow_env["teacher_b"]

    # Student sees only published courses with accurate is_enrolled + module_count + instructor_name
    res_stud = client.get("/api/v1/courses", headers=_auth(student))
    assert res_stud.status_code == 200
    items = res_stud.json()
    assert len(items) == 1
    assert items[0]["id"] == workflow_env["pub_course"].id
    assert items[0]["is_enrolled"] is True
    assert items[0]["module_count"] == 1
    assert items[0]["instructor_name"] == "Teacher Alpha"

    # Teacher B with mine=true sees their own draft course
    res_mine = client.get("/api/v1/courses?mine=true", headers=_auth(teacher_b))
    assert res_mine.status_code == 200
    mine_items = res_mine.json()
    assert len(mine_items) == 1
    assert mine_items[0]["id"] == workflow_env["draft_course"].id


def test_delete_final_assessment_lifecycle(workflow_env):
    client = workflow_env["client"]
    db = workflow_env["db"]
    teacher_a = workflow_env["teacher_a"]
    teacher_b = workflow_env["teacher_b"]
    student = workflow_env["student"]
    pub_course = workflow_env["pub_course"]

    payload = {
        "title": "Final Exam",
        "passing_score_percentage": 70.0,
        "max_retakes": 2,
        "questions": [
            {
                "question_text": "Q1?",
                "options": ["A", "B", "C", "D"],
                "correct_option_index": 0,
                "explanation": "A is correct",
                "difficulty_level": "Easy",
            }
        ],
    }
    res_cfg = client.post(f"/api/v1/courses/{pub_course.id}/final-assessment", json=payload, headers=_auth(teacher_a))
    assert res_cfg.status_code == 200

    # Teacher B cannot delete Teacher A's final assessment
    assert client.delete(f"/api/v1/courses/{pub_course.id}/final-assessment", headers=_auth(teacher_b)).status_code == 403

    # Teacher A can delete before attempts exist
    res_del = client.delete(f"/api/v1/courses/{pub_course.id}/final-assessment", headers=_auth(teacher_a))
    assert res_del.status_code == 200

    # Recreate with an attempt -> deletion blocked with 400
    assert client.post(f"/api/v1/courses/{pub_course.id}/final-assessment", json=payload, headers=_auth(teacher_a)).status_code == 200
    quiz = db.query(Quiz).filter(Quiz.course_id == pub_course.id, Quiz.is_final_assessment == True).first()
    db.add(QuizAttempt(quiz_id=quiz.id, student_id=student.id, score_percentage=80.0, total_questions=1, correct_answers=1))
    db.commit()
    res_blocked = client.delete(f"/api/v1/courses/{pub_course.id}/final-assessment", headers=_auth(teacher_a))
    assert res_blocked.status_code == 400


def test_admin_course_status_enrollments_system_and_role_guards(workflow_env):
    client = workflow_env["client"]
    admin = workflow_env["admin"]
    student = workflow_env["student"]
    draft_course = workflow_env["draft_course"]
    pub_course = workflow_env["pub_course"]

    # Student cannot access admin endpoints
    assert client.get("/api/v1/admin/courses", headers=_auth(student)).status_code == 403

    # Admin updates draft course to published -> audited
    res_status = client.post(
        f"/api/v1/admin/courses/{draft_course.id}/status",
        json={"status": "published"},
        headers=_auth(admin),
    )
    assert res_status.status_code == 200
    assert res_status.json()["status"] == "published"

    # Admin inspects enrollments
    res_enr = client.get(f"/api/v1/admin/courses/{pub_course.id}/enrollments", headers=_auth(admin))
    assert res_enr.status_code == 200
    assert res_enr.json()["total_enrollments"] == 1
    assert res_enr.json()["enrollments"][0]["email"] == student.email

    # Admin system & metrics probes work
    assert client.get("/api/v1/admin/system", headers=_auth(admin)).status_code == 200
    res_metrics = client.get("/api/v1/admin/system-metrics", headers=_auth(admin))
    assert res_metrics.status_code == 200
    assert res_metrics.json()["total_users"] == 4

    # Admin cannot self-demote via /users/{id}/role
    res_demote = client.put(f"/api/v1/users/{admin.id}/role?role=student", headers=_auth(admin))
    assert res_demote.status_code == 400

    # Audit log filter finds COURSE_STATUS_CHANGE
    res_logs = client.get("/api/v1/admin/audit-logs?action=COURSE_STATUS_CHANGE", headers=_auth(admin))
    assert res_logs.status_code == 200
    assert len(res_logs.json()) >= 1


def test_maintenance_mode_and_default_registration_role_and_student_isolation(workflow_env):
    client = workflow_env["client"]
    admin = workflow_env["admin"]
    student = workflow_env["student"]
    db = workflow_env["db"]

    other_student = User(
        email="student2_wf@example.com",
        username="student2_wf",
        full_name="Student Two",
        hashed_password=get_password_hash("StudPass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add(other_student)
    db.commit()
    db.refresh(other_student)

    # Cross-student private profile isolation
    res_cross = client.get(f"/api/v1/adaptive/profile/{student.id}", headers=_auth(other_student))
    assert res_cross.status_code == 403

    # Save original admin settings and restore in finally
    orig_settings = client.get("/api/v1/admin/settings", headers=_auth(admin)).json()
    try:
        # 1. Test default_user_role enforcement when role is omitted on register
        res_set = client.put(
            "/api/v1/admin/settings",
            json={"default_user_role": "teacher"},
            headers=_auth(admin),
        )
        assert res_set.status_code == 200
        res_reg = client.post(
            "/api/v1/auth/register",
            json={
                "email": "defaultrole_wf@example.com",
                "username": "defaultrole_wf",
                "full_name": "Default Role User",
                "password": "StrongPass123!",
            },
        )
        assert res_reg.status_code in (200, 201)
        assert res_reg.json()["role"] == "teacher"

        # 2. Test maintenance_mode enforcement (blocks student courses, allows admin & login)
        res_maint = client.put(
            "/api/v1/admin/settings",
            json={"maintenance_mode": True},
            headers=_auth(admin),
        )
        assert res_maint.status_code == 200
        assert client.get("/api/v1/courses", headers=_auth(student)).status_code == 503
        assert client.get("/api/v1/admin/dashboard", headers=_auth(admin)).status_code == 200
        assert client.get("/api/v1/courses", headers=_auth(admin)).status_code == 200
        assert client.get("/health").status_code == 200
    finally:
        client.put(
            "/api/v1/admin/settings",
            json={
                "maintenance_mode": orig_settings.get("maintenance_mode", False),
                "default_user_role": orig_settings.get("default_user_role", "student"),
            },
            headers=_auth(admin),
        )


def test_cannot_publish_empty_zero_module_course(workflow_env):
    client = workflow_env["client"]
    db = workflow_env["db"]
    admin = workflow_env["admin"]
    teacher_a = workflow_env["teacher_a"]

    empty_course = Course(
        title="Empty Draft Shell",
        description="No modules yet",
        category="Programming",
        difficulty="Beginner",
        status="draft",
        teacher_id=teacher_a.id,
    )
    db.add(empty_course)
    db.commit()
    db.refresh(empty_course)

    res_teacher = client.put(
        f"/api/v1/courses/{empty_course.id}",
        json={"status": "published"},
        headers=_auth(teacher_a),
    )
    assert res_teacher.status_code == 400

    res_admin = client.post(
        f"/api/v1/admin/courses/{empty_course.id}/status",
        json={"status": "published"},
        headers=_auth(admin),
    )
    assert res_admin.status_code == 400


def test_pytest_isolated_from_postgresql():
    import app.core.database as db_mod
    assert db_mod.engine.dialect.name == "sqlite"
    assert "postgres" not in str(db_mod.engine.url).lower()

