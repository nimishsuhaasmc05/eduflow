"""Tests for Student Personal Calendar & Reminder API."""
from datetime import date, datetime, timedelta, timezone
import os
import sys
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash, reset_token_revocation_state
from app.models.student_calendar import StudentCalendarEvent
from app.models.user import User
from app.services.rate_limit import rate_limiter


@pytest.fixture(autouse=True)
def reset_security_state():
    rate_limiter.reset()
    reset_token_revocation_state()
    yield
    rate_limiter.reset()
    reset_token_revocation_state()


@pytest.fixture()
def calendar_env():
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
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _create_user(db, *, role: str = "student") -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"cal_{uid}@eduflow.test",
        username=f"cal_{uid}",
        full_name=f"Calendar User {uid}",
        hashed_password=get_password_hash("StrongPass123!"),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _auth_headers(user: User) -> dict:
    token = create_access_token(user.id, user.role)
    return {"Authorization": f"Bearer {token}"}


def test_calendar_requires_authentication(calendar_env):
    client, _, _ = calendar_env
    assert client.get("/api/v1/calendar/events").status_code == 401
    assert client.get("/api/v1/calendar/events/upcoming").status_code == 401
    assert client.post("/api/v1/calendar/events", json={
        "title": "Test",
        "event_date": "2026-12-01",
        "event_time": "10:00",
    }).status_code == 401
    assert client.patch("/api/v1/calendar/events/1", json={"title": "Updated"}).status_code == 401
    assert client.delete("/api/v1/calendar/events/1").status_code == 401
    assert client.get("/api/v1/calendar/reminders/due").status_code == 401
    assert client.post("/api/v1/calendar/reminders/1/acknowledge").status_code == 401


def test_create_list_month_filter_and_persistence(calendar_env):
    client, db, SessionLocal = calendar_env
    student = _create_user(db)
    headers = _auth_headers(student)

    # Attempt to spoof student_id in payload; server must bind to current_user.id
    res1 = client.post(
        "/api/v1/calendar/events",
        headers=headers,
        json={
            "student_id": 999999,
            "title": "  Linear Algebra Review  ",
            "event_date": "2026-12-15",
            "event_time": "14:30",
            "description": "  Chapter 4 eigenvalues  ",
        },
    )
    assert res1.status_code == 201
    ev1 = res1.json()
    assert ev1["student_id"] == student.id
    assert ev1["title"] == "Linear Algebra Review"
    assert ev1["description"] == "Chapter 4 eigenvalues"
    assert ev1["reminded_at"] is None

    res2 = client.post(
        "/api/v1/calendar/events",
        headers=headers,
        json={
            "title": "Morning Warmup",
            "event_date": "2026-12-15",
            "event_time": "08:00",
        },
    )
    assert res2.status_code == 201

    res3 = client.post(
        "/api/v1/calendar/events",
        headers=headers,
        json={
            "title": "January Kickoff",
            "event_date": "2027-01-05",
            "event_time": "09:00",
        },
    )
    assert res3.status_code == 201

    # Ordered by date, then time
    dec_res = client.get("/api/v1/calendar/events?month=2026-12", headers=headers)
    assert dec_res.status_code == 200
    dec_events = dec_res.json()
    assert [e["title"] for e in dec_events] == ["Morning Warmup", "Linear Algebra Review"]

    # Verify persistence in a fresh DB session
    fresh_db = SessionLocal()
    try:
        persisted = (
            fresh_db.query(StudentCalendarEvent)
            .filter(StudentCalendarEvent.student_id == student.id)
            .all()
        )
        assert len(persisted) == 3
    finally:
        fresh_db.close()


def test_calendar_validation_errors(calendar_env):
    client, db, _ = calendar_env
    student = _create_user(db)
    headers = _auth_headers(student)

    invalid_payloads = [
        {"title": "   ", "event_date": "2026-12-01", "event_time": "10:00"},
        {"title": "x" * 121, "event_date": "2026-12-01", "event_time": "10:00"},
        {"title": "Valid", "event_date": "2026-02-30", "event_time": "10:00"},
        {"title": "Valid", "event_date": "2026-12-01", "event_time": "25:00"},
        {"title": "Valid", "event_date": "2026-12-01", "event_time": "9:00"},
        {"title": "Valid", "event_date": "2026-12-01", "event_time": "12:60"},
        {"title": "Valid", "event_date": "2026-12-01", "event_time": "10:00", "description": "d" * 501},
    ]
    for payload in invalid_payloads:
        res = client.post("/api/v1/calendar/events", headers=headers, json=payload)
        assert res.status_code == 422, f"Expected 422 for {payload}, got {res.status_code}"

    # Invalid month query format
    assert client.get("/api/v1/calendar/events?month=2026-13", headers=headers).status_code == 422


def test_update_delete_and_cross_student_isolation(calendar_env):
    client, db, _ = calendar_env
    student_a = _create_user(db)
    student_b = _create_user(db)
    headers_a = _auth_headers(student_a)
    headers_b = _auth_headers(student_b)

    create_res = client.post(
        "/api/v1/calendar/events",
        headers=headers_a,
        json={
            "title": "Student A Exam",
            "event_date": "2026-12-20",
            "event_time": "11:00",
            "description": "Private notes",
        },
    )
    assert create_res.status_code == 201
    event_id = create_res.json()["id"]

    # Student B cannot see Student A's events
    assert client.get("/api/v1/calendar/events", headers=headers_b).json() == []
    assert client.get("/api/v1/calendar/events/upcoming", headers=headers_b).json() == []

    # Student B gets 403 on PATCH, DELETE, and acknowledge
    assert client.patch(
        f"/api/v1/calendar/events/{event_id}",
        headers=headers_b,
        json={"title": "Hijacked"},
    ).status_code == 403
    assert client.delete(f"/api/v1/calendar/events/{event_id}", headers=headers_b).status_code == 403
    assert client.post(f"/api/v1/calendar/reminders/{event_id}/acknowledge", headers=headers_b).status_code == 403

    # Student A can update
    patch_res = client.patch(
        f"/api/v1/calendar/events/{event_id}",
        headers=headers_a,
        json={"title": "Student A Final Exam", "event_time": "13:15", "description": ""},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["title"] == "Student A Final Exam"
    assert patch_res.json()["event_time"] == "13:15"
    assert patch_res.json()["description"] is None

    # Student A can delete
    del_res = client.delete(f"/api/v1/calendar/events/{event_id}", headers=headers_a)
    assert del_res.status_code == 200
    assert client.patch(
        f"/api/v1/calendar/events/{event_id}",
        headers=headers_a,
        json={"title": "Missing"},
    ).status_code == 404
    assert client.delete(f"/api/v1/calendar/events/{event_id}", headers=headers_a).status_code == 404


def test_upcoming_and_due_reminders_with_acknowledge(calendar_env):
    client, db, _ = calendar_env
    student = _create_user(db)
    headers = _auth_headers(student)

    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    past_dt = now_utc - timedelta(minutes=15)
    future_dt = now_utc + timedelta(days=2)

    due_res = client.post(
        "/api/v1/calendar/events",
        headers=headers,
        json={
            "title": "Due Study Session",
            "event_date": past_dt.date().isoformat(),
            "event_time": past_dt.strftime("%H:%M"),
        },
    )
    assert due_res.status_code == 201
    due_id = due_res.json()["id"]

    future_res = client.post(
        "/api/v1/calendar/events",
        headers=headers,
        json={
            "title": "Future Study Session",
            "event_date": future_dt.date().isoformat(),
            "event_time": future_dt.strftime("%H:%M"),
        },
    )
    assert future_res.status_code == 201

    # Upcoming should only include future event
    upcoming = client.get("/api/v1/calendar/events/upcoming", headers=headers).json()
    assert [e["title"] for e in upcoming] == ["Future Study Session"]

    # Due reminders should include due event, not future event
    due_list = client.get("/api/v1/calendar/reminders/due", headers=headers).json()
    assert [e["id"] for e in due_list] == [due_id]

    # Acknowledge prevents duplicate reminders
    ack_res = client.post(f"/api/v1/calendar/reminders/{due_id}/acknowledge", headers=headers)
    assert ack_res.status_code == 200
    assert ack_res.json()["reminded_at"] is not None

    due_after_ack = client.get("/api/v1/calendar/reminders/due", headers=headers).json()
    assert due_after_ack == []

    # Rescheduling a previously acknowledged event clears reminded_at
    new_past_dt = now_utc - timedelta(minutes=5)
    resched = client.patch(
        f"/api/v1/calendar/events/{due_id}",
        headers=headers,
        json={
            "event_date": new_past_dt.date().isoformat(),
            "event_time": new_past_dt.strftime("%H:%M"),
        },
    )
    assert resched.status_code == 200
    assert resched.json()["reminded_at"] is None
    assert [e["id"] for e in client.get("/api/v1/calendar/reminders/due", headers=headers).json()] == [due_id]
