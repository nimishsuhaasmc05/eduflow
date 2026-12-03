"""Regression tests for final stabilization RBAC, signed video stream, and privacy scope fixes."""
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash
from app.models.affective import AffectiveTelemetry
from app.models.course import Course, Module
from app.models.intervention_log import InterventionLog
from app.models.live_class import ClassEngagementSample, LiveClass
from app.models.user import User


@pytest.fixture()
def isolated_client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    db = TestingSessionLocal()
    try:
        yield client, db
    finally:
        db.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _make_user(db, *, email: str, username: str, role: str) -> User:
    u = User(
        email=email,
        username=username,
        full_name=username,
        hashed_password=get_password_hash("TestPass!123"),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def _auth_header(user: User) -> dict:
    tok = create_access_token(user.id, role=user.role)
    return {"Authorization": f"Bearer {tok}"}


def test_adaptive_instructor_role_cannot_bypass_student_isolation(isolated_client):
    client, db = isolated_client
    student = _make_user(db, email="stud_iso@example.com", username="stud_iso", role="student")
    instructor = _make_user(db, email="inst_iso@example.com", username="inst_iso", role="instructor")
    course = Course(title="RBAC Course", description="desc", teacher_id=instructor.id, status="published")
    db.add(course)
    db.commit()
    db.refresh(course)

    hdrs = _auth_header(instructor)
    assert client.get(f"/api/v1/adaptive/profile/{student.id}", headers=hdrs).status_code == 403
    assert client.get(f"/api/v1/adaptive/student-analytics/{student.id}", headers=hdrs).status_code == 403
    assert client.get(
        f"/api/v1/adaptive/learning-path/{course.id}?student_id={student.id}",
        headers=hdrs,
    ).status_code == 403


def test_adaptive_invalid_numeric_payload_returns_422_not_500(isolated_client):
    client, db = isolated_client
    from app.models.course import Enrollment

    student = _make_user(db, email="stud_num@example.com", username="stud_num", role="student")
    course = Course(title="Num Course", description="desc", teacher_id=student.id, status="published")
    db.add(course)
    db.commit()
    db.refresh(course)
    db.add(Enrollment(student_id=student.id, course_id=course.id, progress_percentage=0.0))
    db.commit()

    hdrs = _auth_header(student)
    r1 = client.post(
        "/api/v1/adaptive/revision-tasks/schedule",
        json={"course_id": course.id, "concept": "Big-O", "sequence_number": "not-an-int"},
        headers=hdrs,
    )
    assert r1.status_code == 422

    r2 = client.post(
        "/api/v1/adaptive/practice/generate",
        json={"course_id": course.id, "concept": "Big-O", "num_questions": "bad"},
        headers=hdrs,
    )
    assert r2.status_code == 422


def test_draft_courses_cannot_be_listed_by_students_or_anon(isolated_client):
    client, db = isolated_client
    teacher = _make_user(db, email="t_draft@example.com", username="t_draft", role="teacher")
    student = _make_user(db, email="s_draft@example.com", username="s_draft", role="student")
    db.add(Course(title="Hidden Draft", description="secret", teacher_id=teacher.id, status="draft"))
    db.commit()

    assert client.get("/api/v1/courses?status=draft").status_code == 403
    assert client.get("/api/v1/courses?status=draft", headers=_auth_header(student)).status_code == 403
    res = client.get("/api/v1/courses?status=draft", headers=_auth_header(teacher))
    assert res.status_code == 200
    assert any(c["title"] == "Hidden Draft" for c in res.json())


def test_signed_stream_token_works_without_bearer_header(isolated_client):
    client, db = isolated_client
    teacher = _make_user(db, email="t_vid@example.com", username="t_vid", role="teacher")
    course = Course(title="Vid Course", description="desc", teacher_id=teacher.id, status="published")
    db.add(course)
    db.commit()
    db.refresh(course)
    mod = Module(
        course_id=course.id,
        title="M1",
        order=1,
        duration_minutes=5,
        video_url="https://www.youtube.com/watch?v=8hly31xKli0",
        source_type="youtube",
    )
    db.add(mod)
    db.commit()
    db.refresh(mod)

    tok_res = client.post(
        "/api/v1/videos/stream-token",
        json={"module_id": mod.id},
        headers=_auth_header(teacher),
    )
    assert tok_res.status_code == 200
    stream_url = tok_res.json()["stream_url"]
    stream_res = client.get(stream_url)
    assert stream_res.status_code == 200
    assert stream_res.json()["status"] == "AUTHORIZED"


def test_privacy_export_and_erase_cover_live_samples_and_interventions(isolated_client):
    client, db = isolated_client
    teacher = _make_user(db, email="t_priv@example.com", username="t_priv", role="teacher")
    student = _make_user(db, email="s_priv@example.com", username="s_priv", role="student")
    course = Course(title="Priv Course", description="desc", teacher_id=teacher.id, status="published")
    db.add(course)
    db.commit()
    db.refresh(course)
    lc = LiveClass(
        course_id=course.id,
        teacher_id=teacher.id,
        title="Live Priv",
        class_code="priv-lc-1",
        join_token="priv-tok-1",
        status="LIVE",
    )
    db.add(lc)
    db.commit()
    db.refresh(lc)

    db.add(AffectiveTelemetry(student_id=student.id, course_id=course.id, attention=0.8, primary_state="ENGAGED"))
    db.add(ClassEngagementSample(class_id=lc.id, student_id=student.id, focus_score=0.75, primary_state="FOCUSED"))
    db.add(
        InterventionLog(
            student_id=student.id,
            course_id=course.id,
            intervention_id="INT-TEST0001",
            intervention_type="MICRO_QUIZ",
            pre_state="CONFUSED",
            created_at=datetime.now(timezone.utc),
        )
    )
    db.commit()

    hdrs = _auth_header(student)
    exp = client.get("/api/v1/users/me/privacy/export", headers=hdrs)
    assert exp.status_code == 200
    data = exp.json()
    assert len(data["affective_telemetry_summary"]["records"]) == 1
    assert len(data["live_class_engagement_samples"]) == 1
    assert len(data["intervention_logs"]) == 1

    er = client.delete("/api/v1/users/me/telemetry", headers=hdrs)
    assert er.status_code == 200
    er_json = er.json()
    assert er_json["deleted_count"] == 1
    assert er_json["class_engagement_samples_deleted"] == 1
    assert er_json["intervention_logs_deleted"] == 1
