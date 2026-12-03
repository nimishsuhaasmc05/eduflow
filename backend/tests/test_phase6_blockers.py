"""Targeted tests for Phase 6 Workstream A backend critical blockers (A1-A4)."""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app, _ensure_dev_schema
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_password_hash,
)
from app.models.course import Course, Enrollment
from app.models.live_class import LiveClass
from app.models.user import User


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
        yield client, db
    finally:
        db.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _create_user(db, *, role: str = "student", is_active: bool = True, is_verified: bool = True) -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"{role}_{uid}@eduflow.ai",
        username=f"{role}_{uid}",
        full_name=f"Test {role.title()} {uid}",
        hashed_password=get_password_hash("StrongPass123!"),
        role=role,
        is_active=is_active,
        is_verified=is_verified,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


# ---------------------------------------------------------------------------
# A1: POST /api/v1/auth/refresh
# ---------------------------------------------------------------------------

def test_auth_refresh_valid_token_rotates_and_authenticates(isolated_client):
    client, db = isolated_client
    user = _create_user(db, role="student")

    refresh_tok = create_refresh_token(user.id, role=user.role)
    resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": refresh_tok},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    assert data["refresh_token"]

    access_payload = decode_token(data["access_token"])
    refresh_payload = decode_token(data["refresh_token"])
    assert access_payload is not None and access_payload["type"] == "access"
    assert access_payload["sub"] == str(user.id)
    assert access_payload["role"] == "student"
    assert refresh_payload is not None and refresh_payload["type"] == "refresh"

    me_resp = client.get(
        f"{settings.API_V1_STR}/auth/me",
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == user.email


def test_auth_refresh_rejects_expired_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, role="student")

    expired_payload = {
        "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
        "sub": str(user.id),
        "role": user.role,
        "type": "refresh",
    }
    expired_token = jwt.encode(expired_payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": expired_token},
    )
    assert resp.status_code == 401


def test_auth_refresh_rejects_invalid_and_access_tokens(isolated_client):
    client, db = isolated_client
    user = _create_user(db, role="student")

    invalid_resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": "not-a-valid-jwt"},
    )
    assert invalid_resp.status_code == 401

    access_tok = create_access_token(user.id, role=user.role)
    access_as_refresh_resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": access_tok},
    )
    assert access_as_refresh_resp.status_code == 401


def test_auth_refresh_rejects_inactive_user_and_preserves_db_role(isolated_client):
    client, db = isolated_client
    student = _create_user(db, role="student", is_active=True)

    # Even if a refresh token carries a tampered/elevated role claim, DB role must win
    forged_role_token = jwt.encode(
        {
            "exp": datetime.now(timezone.utc) + timedelta(days=1),
            "sub": str(student.id),
            "role": "admin",
            "type": "refresh",
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": forged_role_token},
    )
    assert resp.status_code == 200
    new_access_payload = decode_token(resp.json()["access_token"])
    assert new_access_payload["role"] == "student"

    # Deactivate user -> refresh must fail with 401
    student.is_active = False
    db.commit()
    inactive_resp = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": resp.json()["refresh_token"]},
    )
    assert inactive_resp.status_code == 401


# ---------------------------------------------------------------------------
# A2: Teacher student roster filtering & ownership authorization
# ---------------------------------------------------------------------------

def test_teacher_students_filters_by_ownership_and_course_id(isolated_client):
    client, db = isolated_client
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    admin = _create_user(db, role="admin")
    student_1 = _create_user(db, role="student")
    student_2 = _create_user(db, role="student")

    course_a1 = Course(title="Course A1", description="Desc", teacher_id=teacher_a.id)
    course_a2_empty = Course(title="Course A2 Empty", description="Desc", teacher_id=teacher_a.id)
    course_b1 = Course(title="Course B1", description="Desc", teacher_id=teacher_b.id)
    db.add_all([course_a1, course_a2_empty, course_b1])
    db.commit()
    db.refresh(course_a1)
    db.refresh(course_a2_empty)
    db.refresh(course_b1)

    db.add_all([
        Enrollment(student_id=student_1.id, course_id=course_a1.id, progress_percentage=40.0),
        Enrollment(student_id=student_2.id, course_id=course_b1.id, progress_percentage=60.0),
    ])
    db.commit()

    headers_a = {"Authorization": f"Bearer {create_access_token(teacher_a.id, role='teacher')}"}
    headers_admin = {"Authorization": f"Bearer {create_access_token(admin.id, role='admin')}"}
    headers_student = {"Authorization": f"Bearer {create_access_token(student_1.id, role='student')}"}

    # Teacher A sees only their enrolled student
    resp_all_a = client.get(f"{settings.API_V1_STR}/teacher/students", headers=headers_a)
    assert resp_all_a.status_code == 200
    assert [s["id"] for s in resp_all_a.json()] == [student_1.id]

    # Empty course belonging to Teacher A returns [] (no global student leak)
    resp_empty = client.get(
        f"{settings.API_V1_STR}/teacher/students?course_id={course_a2_empty.id}",
        headers=headers_a,
    )
    assert resp_empty.status_code == 200
    assert resp_empty.json() == []

    # Teacher A requesting Teacher B's course -> 403
    resp_forbidden = client.get(
        f"{settings.API_V1_STR}/teacher/students?course_id={course_b1.id}",
        headers=headers_a,
    )
    assert resp_forbidden.status_code == 403

    resp_roster_forbidden = client.get(
        f"{settings.API_V1_STR}/teacher/courses/{course_b1.id}/students",
        headers=headers_a,
    )
    assert resp_roster_forbidden.status_code == 403

    # Non-existent course -> 404
    resp_missing = client.get(
        f"{settings.API_V1_STR}/teacher/students?course_id=999999",
        headers=headers_a,
    )
    assert resp_missing.status_code == 404

    # Admin override can view all or filter by any course
    resp_admin = client.get(f"{settings.API_V1_STR}/teacher/students", headers=headers_admin)
    assert resp_admin.status_code == 200
    assert {s["id"] for s in resp_admin.json()} == {student_1.id, student_2.id}

    # Student cannot access teacher endpoints
    resp_student = client.get(f"{settings.API_V1_STR}/teacher/students", headers=headers_student)
    assert resp_student.status_code == 403


# ---------------------------------------------------------------------------
# A3: Live class truthful active_participants_count
# ---------------------------------------------------------------------------

def test_live_class_active_participants_count_tracks_connections(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    lc = LiveClass(
        teacher_id=teacher.id,
        title="Truthful Count Lecture",
        class_code="TC1234A",
        join_token="truthful-count-token",
        status="LIVE",
    )
    db.add(lc)
    db.commit()
    db.refresh(lc)

    teacher_headers = {"Authorization": f"Bearer {create_access_token(teacher.id, role='teacher')}"}
    student_headers = {"Authorization": f"Bearer {create_access_token(student.id, role='student')}"}

    # Initially 0
    r0 = client.get(f"{settings.API_V1_STR}/live-classes/{lc.id}", headers=teacher_headers)
    assert r0.status_code == 200
    assert r0.json()["active_participants_count"] == 0

    # Join via REST -> 1 connected participant
    join_resp = client.post(f"{settings.API_V1_STR}/live-classes/{lc.id}/join", headers=student_headers)
    assert join_resp.status_code == 200

    r1 = client.get(f"{settings.API_V1_STR}/live-classes/{lc.id}", headers=teacher_headers)
    assert r1.status_code == 200
    assert r1.json()["active_participants_count"] == 1

    # Leave via REST -> back to 0
    leave_resp = client.post(f"{settings.API_V1_STR}/live-classes/{lc.id}/leave", headers=student_headers)
    assert leave_resp.status_code == 200

    r2 = client.get(f"{settings.API_V1_STR}/live-classes/{lc.id}", headers=teacher_headers)
    assert r2.status_code == 200
    assert r2.json()["active_participants_count"] == 0

    # WebSocket room connection tracked in manager
    from app.api.v1.live_classes import manager
    class _FakeWS:
        pass

    fake_ws = _FakeWS()
    manager.active_connections[lc.join_token] = [fake_ws]
    try:
        r_ws = client.get(f"{settings.API_V1_STR}/live-classes/{lc.id}", headers=teacher_headers)
        assert r_ws.status_code == 200
        assert r_ws.json()["active_participants_count"] == 1
    finally:
        manager.disconnect(fake_ws, lc.join_token)


# ---------------------------------------------------------------------------
# A4: Startup create_all guard respects Alembic and production mode
# ---------------------------------------------------------------------------

def test_ensure_dev_schema_skips_create_all_when_alembic_present_or_production():
    sqlite_engine = create_engine("sqlite:///:memory:")
    with sqlite_engine.connect() as conn:
        conn.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY)"))
        conn.commit()

    with patch("main.engine", sqlite_engine), patch("main.Base.metadata.create_all") as mock_create_all:
        with patch.object(settings, "ENVIRONMENT", "development"), patch.object(settings, "AUTO_CREATE_TABLES", True):
            _ensure_dev_schema()
            mock_create_all.assert_not_called()

        with patch.object(settings, "ENVIRONMENT", "production"), patch.object(settings, "AUTO_CREATE_TABLES", True):
            _ensure_dev_schema()
            mock_create_all.assert_not_called()

    sqlite_engine.dispose()
