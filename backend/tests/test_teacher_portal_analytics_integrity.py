import pytest
from datetime import datetime, timezone
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash
from app.models.user import User
from app.models.course import Course, Enrollment
from app.models.quiz import Quiz, QuizAttempt
from app.models.learner_profile import LearnerProfile
from app.models.live_class import LiveClass


@pytest.fixture
def analytics_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db_session = TestingSessionLocal()

    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db

    t1 = User(
        email="teacher_a_integrity@eduflow.test",
        username="teacher_a_integrity",
        full_name="Teacher A",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    t2 = User(
        email="teacher_b_integrity@eduflow.test",
        username="teacher_b_integrity",
        full_name="Teacher B",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    s1 = User(
        email="student_1_integrity@eduflow.test",
        username="student_1_integrity",
        full_name="Student One",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    s2 = User(
        email="student_2_integrity@eduflow.test",
        username="student_2_integrity",
        full_name="Student Two",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db_session.add_all([t1, t2, s1, s2])
    db_session.commit()
    for u in (t1, t2, s1, s2):
        db_session.refresh(u)

    c1 = Course(title="Course A", description="A", teacher_id=t1.id)
    c2 = Course(title="Course B", description="B", teacher_id=t2.id)
    db_session.add_all([c1, c2])
    db_session.commit()
    db_session.refresh(c1)
    db_session.refresh(c2)

    db_session.add(Enrollment(student_id=s1.id, course_id=c1.id, progress_percentage=40.0))
    db_session.add(Enrollment(student_id=s2.id, course_id=c2.id, progress_percentage=60.0))
    db_session.commit()

    client = TestClient(app)
    yield {
        "client": client,
        "db": db_session,
        "t1": t1,
        "t2": t2,
        "s1": s1,
        "s2": s2,
        "c1": c1,
        "c2": c2,
        "h_t1": {"Authorization": f"Bearer {create_access_token(t1.id, role=t1.role)}"},
        "h_t2": {"Authorization": f"Bearer {create_access_token(t2.id, role=t2.role)}"},
        "h_s1": {"Authorization": f"Bearer {create_access_token(s1.id, role=s1.role)}"},
    }
    app.dependency_overrides.clear()
    db_session.close()
    engine.dispose()


def test_student_analytics_zero_and_multiple_quiz_attempts(analytics_env):
    client = analytics_env["client"]
    db = analytics_env["db"]
    s1 = analytics_env["s1"]
    c1 = analytics_env["c1"]
    h_s1 = analytics_env["h_s1"]

    # 0 attempts -> avg_quiz_score is None (never fabricated 85% or 50%), count is 0
    resp0 = client.get("/api/v1/adaptive/student-analytics", headers=h_s1)
    assert resp0.status_code == 200
    d0 = resp0.json()
    assert d0["total_quizzes_completed"] == 0
    assert d0["avg_quiz_score"] is None
    assert d0["narrative_summary"] == "Not enough learning data yet."

    # Add 2 quiz attempts -> exact mean (70 + 90) / 2 = 80.0
    q = Quiz(course_id=c1.id, title="Check 1")
    db.add(q)
    db.commit()
    db.refresh(q)
    db.add_all([
        QuizAttempt(quiz_id=q.id, student_id=s1.id, score_percentage=70.0, completed_at=datetime.now(timezone.utc)),
        QuizAttempt(quiz_id=q.id, student_id=s1.id, score_percentage=90.0, completed_at=datetime.now(timezone.utc)),
    ])
    db.commit()

    resp2 = client.get("/api/v1/adaptive/student-analytics", headers=h_s1)
    assert resp2.status_code == 200
    d2 = resp2.json()
    assert d2["total_quizzes_completed"] == 2
    assert d2["avg_quiz_score"] == 80.0


def test_live_class_empty_session_analytics_report_and_csv(analytics_env):
    client = analytics_env["client"]
    db = analytics_env["db"]
    t1 = analytics_env["t1"]
    c1 = analytics_env["c1"]
    h_t1 = analytics_env["h_t1"]

    lc = LiveClass(
        course_id=c1.id,
        teacher_id=t1.id,
        title="Empty Session",
        class_code="EMPTY01",
        join_token="empty-tok-1",
        status="LIVE",
    )
    db.add(lc)
    db.commit()
    db.refresh(lc)

    # Live analytics with 0 students -> no fabricated 82/85/12/38
    a_resp = client.get(f"/api/v1/live-classes/{lc.id}/analytics", headers=h_t1)
    assert a_resp.status_code == 200
    a = a_resp.json()
    assert a["total_participants"] == 0
    assert a["has_telemetry"] is False
    assert a["avg_engagement"] is None
    assert a["avg_focus"] is None
    assert a["avg_confusion"] is None
    assert a["engagement_timeline"] == []
    assert a["student_cards"] == []

    # CSV export -> no 92.5% or 82% fabricated values, no student rows
    csv_resp = client.get(f"/api/v1/live-classes/{lc.id}/export-csv", headers=h_t1)
    assert csv_resp.status_code == 200
    assert "92.5%" not in csv_resp.text
    assert "82.0%" not in csv_resp.text
    assert "No telemetry" in csv_resp.text

    # End class -> post-class report has 0% attendance, None telemetry, empty lists
    end_resp = client.post(f"/api/v1/live-classes/{lc.id}/end", headers=h_t1)
    assert end_resp.status_code == 200
    rep_resp = client.get(f"/api/v1/live-classes/{lc.id}/report", headers=h_t1)
    assert rep_resp.status_code == 200
    rep = rep_resp.json()
    assert rep["attended_count"] == 0
    assert rep["average_attendance_pct"] == 0.0
    assert rep["average_engagement"] is None
    assert rep["difficult_sections"] == []
    assert rep["ai_recommendations"] == []


def test_teacher_analytics_rbac_boundaries(analytics_env):
    client = analytics_env["client"]
    s1, s2 = analytics_env["s1"], analytics_env["s2"]
    c1, c2 = analytics_env["c1"], analytics_env["c2"]
    h_t1, h_t2 = analytics_env["h_t1"], analytics_env["h_t2"]

    # Teacher 1 cannot view Student 2 (enrolled only in Teacher 2's course)
    r_cross_student = client.get(f"/api/v1/adaptive/student-analytics/{s2.id}", headers=h_t1)
    assert r_cross_student.status_code == 403

    # Teacher 2 cannot view Course 1 intelligence
    r_cross_course = client.get(f"/api/v1/adaptive/class-intelligence/{c1.id}", headers=h_t2)
    assert r_cross_course.status_code == 403

    # Teacher 1 can view Student 1 (enrolled in Course 1)
    r_own = client.get(f"/api/v1/adaptive/student-analytics/{s1.id}", headers=h_t1)
    assert r_own.status_code == 200
