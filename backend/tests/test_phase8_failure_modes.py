"""Phase 8 Workstream C — Real-World Acceptance & Failure-Mode Review tests.

All tests run against isolated temporary or in-memory SQLite databases and
reset in-memory rate limiter / outbox state so existing user data is never modified.
"""
import os
import sys
import uuid
import warnings
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect as sa_inspect
from sqlalchemy.exc import OperationalError, SAWarning
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import main as main_module
from main import app
from app.core import database as db_module
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    get_password_hash,
)
from app.models.course import Course, Enrollment, Module
from app.models.live_class import LiveClass, LiveClassParticipant
from app.models.user import User
from app.services.ai_provider import GeminiProvider
from app.services.email_service import email_service
from app.services.rate_limit import rate_limiter


@pytest.fixture(autouse=True)
def _reset_in_memory_state():
    email_service.clear_test_outbox()
    rate_limiter.reset()
    yield
    email_service.clear_test_outbox()
    rate_limiter.reset()


@pytest.fixture()
def isolated_client():
    """Provide a FastAPI TestClient backed by an isolated in-memory SQLite DB."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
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
        yield client, db, TestingSessionLocal
    finally:
        db.close()
        app.dependency_overrides.clear()
        with warnings.catch_warnings():
            warnings.filterwarnings(
                "ignore",
                message=r"Can't sort tables for DROP.*",
                category=SAWarning,
            )
            Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _create_user(db, *, role: str = "student", password: str = "StrongPass123!") -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"{role}_{uid}@eduflow.ai",
        username=f"{role}_{uid}",
        full_name=f"Test {role.title()} {uid}",
        hashed_password=get_password_hash(password),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _auth_headers(user: User) -> dict:
    token = create_access_token(user.id, role=user.role)
    return {"Authorization": f"Bearer {token}"}


# 1. Fresh application startup (FastAPI lifespan + clean isolated DB)
def test_fresh_application_startup_lifespan_isolated_db(tmp_path):
    db_path = tmp_path / "fresh_startup.db"
    fresh_engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    FreshSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=fresh_engine)

    try:
        with (
            patch.object(main_module, "engine", fresh_engine),
            patch.object(main_module, "SessionLocal", FreshSessionLocal),
            patch.object(db_module, "engine", fresh_engine),
            patch.object(db_module, "SessionLocal", FreshSessionLocal),
        ):
            with TestClient(app) as client:
                health_resp = client.get("/health")
                assert health_resp.status_code == 200
                body = health_resp.json()
                assert body["status"] == "healthy"
                assert body["database"] == "connected"
                assert body["single_worker_enforced"] is True

                v1_health = client.get(f"{settings.API_V1_STR}/health")
                assert v1_health.status_code == 200
                assert v1_health.json()["status"] == "healthy"

            inspector = sa_inspect(fresh_engine)
            assert inspector.has_table("users")
            assert inspector.has_table("courses")

            session = FreshSessionLocal()
            try:
                assert session.query(User).filter(User.email == "admin@eduflow.ai").first() is not None
                assert session.query(User).filter(User.email == "teacher@eduflow.ai").first() is not None
                assert session.query(User).filter(User.email == "student@eduflow.ai").first() is not None
                assert session.query(Course).count() >= 1
            finally:
                session.close()
    finally:
        fresh_engine.dispose()


# 2. Database unavailable or connection interrupted
def test_database_unavailable_returns_503_on_health_and_handles_session_error():
    broken_engine = MagicMock()
    broken_engine.connect.side_effect = OperationalError(
        "SELECT 1", {}, Exception("connection refused")
    )

    def broken_get_db():
        mock_session = MagicMock()
        mock_session.query.side_effect = OperationalError(
            "SELECT 1", {}, Exception("connection lost")
        )
        yield mock_session

    app.dependency_overrides[get_db] = broken_get_db
    try:
        with patch.object(main_module, "engine", broken_engine):
            non_raising_client = TestClient(app, raise_server_exceptions=False)
            health_resp = non_raising_client.get("/health")
            assert health_resp.status_code == 503
            health_data = health_resp.json()
            assert health_data["status"] == "unhealthy"
            assert health_data["database"] == "disconnected"
            assert health_data["error"] == "OperationalError"

            # DB-backed endpoint fails with 500 rather than leaking credentials or hanging
            courses_resp = non_raising_client.post(
                f"{settings.API_V1_STR}/auth/login",
                json={"email": "student@eduflow.ai", "password": "Password123!"},
            )
            assert courses_resp.status_code == 500
    finally:
        app.dependency_overrides.clear()


# 3. Expired access token & refresh flow
def test_expired_access_token_and_refresh_flow(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student")

    expired_access = create_access_token(
        student.id, role=student.role, expires_delta=timedelta(minutes=-5)
    )
    me_expired = client.get(
        f"{settings.API_V1_STR}/auth/me",
        headers={"Authorization": f"Bearer {expired_access}"},
    )
    assert me_expired.status_code == 401

    valid_refresh = create_refresh_token(student.id, role=student.role)
    refresh_resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": valid_refresh},
    )
    assert refresh_resp.status_code == 200
    tokens = refresh_resp.json()
    assert "access_token" in tokens
    assert "refresh_token" in tokens

    me_retried = client.get(
        f"{settings.API_V1_STR}/auth/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me_retried.status_code == 200
    assert me_retried.json()["id"] == student.id

    # Expired, malformed, and wrong-type refresh tokens must all be rejected with 401
    with patch.object(settings, "REFRESH_TOKEN_EXPIRE_DAYS", -1):
        expired_refresh = create_refresh_token(student.id, role=student.role)
    for bad_token in [expired_refresh, "not-a-valid-jwt", tokens["access_token"], ""]:
        bad_resp = client.post(
            f"{settings.API_V1_STR}/auth/refresh",
            json={"refresh_token": bad_token},
        )
        assert bad_resp.status_code == 401


# 4. Invalid credentials (401 without user enumeration)
def test_invalid_credentials_return_uniform_401_without_enumeration(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student", password="CorrectPassword123!")

    unknown_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": f"nonexistent_{uuid.uuid4().hex[:6]}@eduflow.ai", "password": "WrongPassword!"},
    )
    wrong_pw_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": student.email, "password": "WrongPassword!"},
    )

    assert unknown_login.status_code == 401
    assert wrong_pw_login.status_code == 401
    assert unknown_login.json()["detail"] == wrong_pw_login.json()["detail"] == "Incorrect email or password."

    # Forgot-password also returns identical 200 response for unknown vs known email
    forgot_unknown = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": f"missing_{uuid.uuid4().hex[:6]}@eduflow.ai"},
    )
    forgot_known = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": student.email},
    )
    assert forgot_unknown.status_code == 200
    assert forgot_known.status_code == 200
    assert forgot_unknown.json() == forgot_known.json()


# 5. Empty course & missing video metadata
def test_empty_course_and_missing_video_metadata(isolated_client):
    client, db, _ = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    create_resp = client.post(
        f"{settings.API_V1_STR}/courses/",
        json={
            "title": "Empty Course Resilience",
            "description": "Course created without modules initially.",
            "category": "Testing",
            "difficulty": "Beginner",
        },
        headers=_auth_headers(teacher),
    )
    assert create_resp.status_code == 200
    course_id = create_resp.json()["id"]

    enroll_resp = client.post(
        f"{settings.API_V1_STR}/courses/{course_id}/enroll",
        headers=_auth_headers(student),
    )
    assert enroll_resp.status_code == 200

    course_resp = client.get(
        f"{settings.API_V1_STR}/courses/{course_id}",
        headers=_auth_headers(student),
    )
    assert course_resp.status_code == 200
    assert course_resp.json()["modules"] == []

    modules_resp = client.get(
        f"{settings.API_V1_STR}/courses/{course_id}/modules",
        headers=_auth_headers(student),
    )
    assert modules_resp.status_code == 200
    assert modules_resp.json() == []

    # Add module with missing video_url and timestamp metadata
    mod_resp = client.post(
        f"{settings.API_V1_STR}/courses/{course_id}/modules",
        json={
            "title": "Module Without Video Metadata",
            "description": "Text-only or unlinked lesson",
            "video_url": None,
            "duration_minutes": 10,
            "order": 1,
        },
        headers=_auth_headers(teacher),
    )
    assert mod_resp.status_code == 200
    mod_data = mod_resp.json()
    assert mod_data["video_url"] is None
    assert mod_data.get("timestamp_seconds") in (None, 0)

    modules_after = client.get(
        f"{settings.API_V1_STR}/courses/{course_id}/modules",
        headers=_auth_headers(student),
    )
    assert modules_after.status_code == 200
    assert len(modules_after.json()) == 1
    assert modules_after.json()[0]["video_url"] is None


# 6. Video loading failure (backend missing media returns 404; frontend LearningPlayer.tsx inspected)
def test_missing_video_stream_returns_404(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student")

    resp = client.get(
        f"{settings.API_V1_STR}/videos/stream/999999",
        headers=_auth_headers(student),
    )
    assert resp.status_code == 404


# 7. Insufficient affective telemetry / camera unavailable payload handling
def test_affective_telemetry_rejects_null_metrics_and_accepts_zero_baseline(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student")

    consent_resp = client.put(
        f"{settings.API_V1_STR}/users/me/privacy/consent",
        json={"affective_telemetry_consent": True},
        headers=_auth_headers(student),
    )
    assert consent_resp.status_code == 200

    # Null metrics (e.g. when frontend is INSUFFICIENT_DATA) must be rejected with 422 if accidentally posted
    null_resp = client.post(
        f"{settings.API_V1_STR}/affective/telemetry",
        json={
            "course_id": 1,
            "module_id": 1,
            "attention": None,
            "confusion": None,
            "boredom": None,
            "engagement": None,
            "distraction": None,
            "cognitive_load": None,
        },
        headers=_auth_headers(student),
    )
    assert null_resp.status_code == 422

    # Explicit 0.0 baseline telemetry succeeds cleanly without crashing
    zero_resp = client.post(
        f"{settings.API_V1_STR}/affective/telemetry",
        json={
            "course_id": 1,
            "module_id": 1,
            "timestamp_seconds": 0.0,
            "attention": 0.0,
            "confusion": 0.0,
            "boredom": 0.0,
            "engagement": 0.0,
            "distraction": 0.0,
            "cognitive_load": 0.0,
            "learner_state": "INACTIVE",
        },
        headers=_auth_headers(student),
    )
    assert zero_resp.status_code == 200
    assert "intervention_type" in zero_resp.json()


# 8. AI service unavailable or rate limited (429 + deterministic offline fallback)
def test_ai_tutor_offline_fallback_and_rate_limit_429(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student")

    # Simulate Gemini unavailable (no client / no API key)
    with patch.object(GeminiProvider, "__init__", lambda self: setattr(self, "client", None)):
        offline_resp = client.post(
            f"{settings.API_V1_STR}/ai-tutor/query",
            json={
                "question": "What is backpropagation?",
                "module_title": "Neural Networks",
                "course_id": 1,
                "module_id": 1,
            },
            headers=_auth_headers(student),
        )
        assert offline_resp.status_code == 200
        data = offline_resp.json()
        assert isinstance(data.get("answer"), str) and len(data["answer"]) > 10
        assert "suggested_followups" in data
        assert "grounding_type" in data

        # Rate limit enforcement (429 + Retry-After)
        rate_limiter.reset()
        with patch.object(settings, "RATE_LIMIT_ENABLED", True), patch.object(
            settings, "RATE_LIMIT_TUTOR_REQUESTS", 2
        ):
            for _ in range(2):
                ok = client.post(
                    f"{settings.API_V1_STR}/ai-tutor/query",
                    json={"question": "Ping", "module_title": "Topic", "course_id": 1},
                    headers=_auth_headers(student),
                )
                assert ok.status_code == 200

            limited = client.post(
                f"{settings.API_V1_STR}/ai-tutor/query",
                json={"question": "Ping 3", "module_title": "Topic", "course_id": 1},
                headers=_auth_headers(student),
            )
            assert limited.status_code == 429
            assert "Retry-After" in limited.headers


# 9. Live-class disconnect & reconnect + ENDED rejection
def test_live_class_disconnect_reconnect_and_ended_rejection(isolated_client):
    client, db, _ = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    create_resp = client.post(
        f"{settings.API_V1_STR}/live-classes",
        json={"title": "Phase 8 Resilience Live Class", "mode": "webrtc", "start_now": True},
        headers=_auth_headers(teacher),
    )
    assert create_resp.status_code == 200
    lc_data = create_resp.json()
    class_id = lc_data["id"]
    join_token = lc_data["join_token"]
    student_token = create_access_token(student.id, role="student")

    # Connect -> disconnect -> verify DB DISCONNECTED
    with client.websocket_connect(
        f"{settings.API_V1_STR}/live-classes/ws/{join_token}?token={student_token}"
    ) as ws1:
        msg = ws1.receive_json()
        assert msg["type"] == "PARTICIPANT_JOINED"

    db.expire_all()
    participant = (
        db.query(LiveClassParticipant)
        .filter(
            LiveClassParticipant.class_id == class_id,
            LiveClassParticipant.student_id == student.id,
        )
        .first()
    )
    assert participant is not None
    assert participant.connection_status == "DISCONNECTED"
    assert participant.left_at is not None

    # Reconnect -> teacher ends class -> verify CLASS_ENDED + ENDED rejection
    with client.websocket_connect(
        f"{settings.API_V1_STR}/live-classes/ws/{join_token}?token={student_token}"
    ) as ws2:
        _ = ws2.receive_json()
        end_resp = client.post(
            f"{settings.API_V1_STR}/live-classes/{class_id}/end",
            headers=_auth_headers(teacher),
        )
        assert end_resp.status_code == 200
        assert end_resp.json()["status"] == "ENDED"
        ended_msg = ws2.receive_json()
        assert ended_msg["type"] == "CLASS_ENDED"

    join_ended = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/join",
        headers=_auth_headers(student),
    )
    assert join_ended.status_code == 400

    val_ended = client.post(
        f"{settings.API_V1_STR}/live-classes/validate-join",
        json={"token_or_code": join_token},
        headers=_auth_headers(student),
    )
    assert val_ended.status_code == 200
    assert val_ended.json()["valid"] is False


# 10. Empty reports & certificate eligibility (100% completion + final assessment pass)
def test_empty_reports_and_certificate_eligibility_gates(isolated_client):
    client, db, _ = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    course = Course(
        title="Certification Gate Course",
        description="Tests empty analytics and certificate requirements",
        category="CS",
        difficulty="Intermediate",
        teacher_id=teacher.id,
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    mod = Module(
        course_id=course.id,
        title="Only Module",
        description="Module 1",
        duration_minutes=10,
        order=1,
    )
    db.add(mod)
    db.commit()
    db.refresh(mod)

    # Empty analytics & student roster before any enrollments/telemetry
    analytics_resp = client.get(
        f"{settings.API_V1_STR}/teacher/courses/{course.id}/analytics",
        headers=_auth_headers(teacher),
    )
    assert analytics_resp.status_code == 200
    a_data = analytics_resp.json()
    assert a_data["total_enrolled"] == 0
    assert a_data["avg_completion_rate"] == 0.0
    assert a_data["avg_attention_score"] == 0.0
    assert a_data["confusion_hotspots_count"] == 0

    roster_resp = client.get(
        f"{settings.API_V1_STR}/teacher/courses/{course.id}/students",
        headers=_auth_headers(teacher),
    )
    assert roster_resp.status_code == 200
    assert roster_resp.json() == []

    # Enroll student: blocked before completion and before passing final assessment
    enroll_resp = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/enroll",
        headers=_auth_headers(student),
    )
    assert enroll_resp.status_code == 200

    claim_early = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/claim-certificate",
        headers=_auth_headers(student),
    )
    assert claim_early.status_code == 403

    # Configure final assessment
    fa_config = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/final-assessment",
        json={
            "title": "Final Exam",
            "passing_score_percentage": 70.0,
            "time_limit_minutes": 30,
            "questions": [
                {
                    "question_text": "2 + 2 = ?",
                    "options": ["3", "4", "5", "6"],
                    "correct_option_index": 1,
                    "explanation": "Basic arithmetic.",
                }
            ],
        },
        headers=_auth_headers(teacher),
    )
    assert fa_config.status_code == 200

    # Complete 100% of modules, still blocked until final assessment is passed
    prog_resp = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/progress",
        json={"progress_percentage": 100.0},
        headers=_auth_headers(student),
    )
    assert prog_resp.status_code == 200

    claim_no_exam = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/claim-certificate",
        headers=_auth_headers(student),
    )
    assert claim_no_exam.status_code == 403
    assert "Final Course Assessment" in claim_no_exam.json()["detail"]

    # Start & pass final assessment -> certificate claim succeeds
    start_attempt = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/final-assessment/start",
        json={"consent_given": True},
        headers=_auth_headers(student),
    )
    assert start_attempt.status_code == 200
    attempt_id = start_attempt.json()["attempt_id"]

    submit_exam = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/final-assessment/submit",
        json={
            "attempt_id": attempt_id,
            "answers": [1],
        },
        headers=_auth_headers(student),
    )
    assert submit_exam.status_code == 200
    assert submit_exam.json()["passed"] is True
    assert submit_exam.json()["certificate_eligible"] is True

    claim_ok = client.post(
        f"{settings.API_V1_STR}/courses/{course.id}/claim-certificate",
        headers=_auth_headers(student),
    )
    assert claim_ok.status_code == 200
    assert "certificate_code" in claim_ok.json()


# 11. Student / teacher / admin permission boundaries (403 enforcement)
def test_role_permission_boundaries_403_enforcement(isolated_client):
    client, db, _ = isolated_client
    student = _create_user(db, role="student")
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    admin = _create_user(db, role="admin")

    course_b = Course(
        title="Teacher B Course",
        description="Owned by Teacher B",
        category="AI",
        difficulty="Beginner",
        teacher_id=teacher_b.id,
    )
    db.add(course_b)
    db.commit()
    db.refresh(course_b)

    # Student -> teacher/admin endpoints => 403
    assert (
        client.post(
            f"{settings.API_V1_STR}/courses/",
            json={"title": "Illegal", "description": "No", "category": "X", "difficulty": "Beginner"},
            headers=_auth_headers(student),
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"{settings.API_V1_STR}/teacher/courses/{course_b.id}/analytics",
            headers=_auth_headers(student),
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"{settings.API_V1_STR}/admin/dashboard",
            headers=_auth_headers(student),
        ).status_code
        == 403
    )

    # Teacher -> admin endpoints & another teacher's course analytics => 403
    assert (
        client.get(
            f"{settings.API_V1_STR}/admin/dashboard",
            headers=_auth_headers(teacher_a),
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"{settings.API_V1_STR}/teacher/courses/{course_b.id}/analytics",
            headers=_auth_headers(teacher_a),
        ).status_code
        == 403
    )

    # Admin -> can access admin dashboard (200), blocked from claiming student certificates (403)
    assert (
        client.get(
            f"{settings.API_V1_STR}/admin/dashboard",
            headers=_auth_headers(admin),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"{settings.API_V1_STR}/courses/{course_b.id}/claim-certificate",
            headers=_auth_headers(admin),
        ).status_code
        == 403
    )
