"""Phase 4 — Privacy, Consent, Export, and Telemetry Erasure regression tests.

Runs against an isolated in-memory SQLite database so existing user data is never modified.
"""
import json
import os
import sys
import uuid
from datetime import datetime, timezone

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
from app.core.security import create_access_token, get_password_hash
from app.models.affective import AffectiveTelemetry
from app.models.analytics import AuditLog
from app.models.live_class import ClassEngagementSample, LiveClass, LiveClassParticipant
from app.models.user import User
from app.services.rate_limit import rate_limiter


@pytest.fixture(autouse=True)
def _reset_rate_limiter():
    rate_limiter.reset()
    yield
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
        yield client, db
    finally:
        db.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _create_user(db, *, role: str = "student") -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"{role}_{uid}@eduflow.ai",
        username=f"{role}_{uid}",
        full_name=f"Test {role.title()} {uid}",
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
    token = create_access_token(user.id, role=user.role)
    return {"Authorization": f"Bearer {token}"}


def _add_telemetry(db, *, student_id: int, attention: float = 0.82, state: str = "ENGAGED") -> AffectiveTelemetry:
    row = AffectiveTelemetry(
        student_id=student_id,
        timestamp_seconds=12.5,
        attention=attention,
        confusion=0.15,
        boredom=0.10,
        engagement=0.88,
        distraction=0.08,
        cognitive_load=0.40,
        primary_state=state,
        created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def test_privacy_endpoints_require_authentication(isolated_client):
    client, _ = isolated_client

    assert client.get("/api/v1/users/me/privacy").status_code == 401
    assert client.put("/api/v1/users/me/privacy/consent", json={"affective_telemetry_consent": True}).status_code == 401
    assert client.get("/api/v1/users/me/privacy/export").status_code == 401
    assert client.delete("/api/v1/users/me/telemetry").status_code == 401


def test_privacy_status_default_and_retention_note(isolated_client):
    client, db = isolated_client
    student_a = _create_user(db, role="student")
    student_b = _create_user(db, role="student")

    _add_telemetry(db, student_id=student_a.id, attention=0.81)
    _add_telemetry(db, student_id=student_a.id, attention=0.77)
    _add_telemetry(db, student_id=student_b.id, attention=0.65)

    res = client.get("/api/v1/users/me/privacy", headers=_auth_headers(student_a))
    assert res.status_code == 200
    body = res.json()

    assert body["affective_telemetry_consent"] is False
    assert body["consent_updated_at"] is None
    assert "configurable" in body["retention_note"].lower()
    assert "owner-approved" in body["retention_note"].lower()
    assert "dpdp" not in body["retention_note"].lower()
    assert body["telemetry_summary"]["total_records"] == 2
    assert body["telemetry_summary"]["oldest_record_at"] is not None
    assert body["telemetry_summary"]["latest_record_at"] is not None


def test_consent_grant_and_withdrawal_audit_trail(isolated_client):
    client, db = isolated_client
    student = _create_user(db, role="student")

    # Grant consent
    grant_res = client.put(
        "/api/v1/users/me/privacy/consent",
        json={"affective_telemetry_consent": True},
        headers=_auth_headers(student),
    )
    assert grant_res.status_code == 200
    grant_body = grant_res.json()
    assert grant_body["affective_telemetry_consent"] is True
    assert grant_body["consent_updated_at"] is not None

    # Verify AuditLog entry for grant has no sensitive payload exposure
    grant_log = (
        db.query(AuditLog)
        .filter(AuditLog.user_id == student.id, AuditLog.action == "AFFECTIVE_TELEMETRY_CONSENT_GRANTED")
        .first()
    )
    assert grant_log is not None
    grant_details = json.loads(grant_log.details)
    assert grant_details == {
        "affective_telemetry_consent": True,
        "scope": "optional_affective_telemetry",
    }
    assert student.email not in grant_log.details

    # Withdraw consent
    withdraw_res = client.put(
        "/api/v1/users/me/privacy/consent",
        json={"affective_telemetry_consent": False},
        headers=_auth_headers(student),
    )
    assert withdraw_res.status_code == 200
    withdraw_body = withdraw_res.json()
    assert withdraw_body["affective_telemetry_consent"] is False
    assert withdraw_body["consent_updated_at"] is not None

    # Confirm GET /users/me/privacy reflects withdrawal
    status_res = client.get("/api/v1/users/me/privacy", headers=_auth_headers(student))
    assert status_res.status_code == 200
    assert status_res.json()["affective_telemetry_consent"] is False

    withdraw_log = (
        db.query(AuditLog)
        .filter(AuditLog.user_id == student.id, AuditLog.action == "AFFECTIVE_TELEMETRY_CONSENT_WITHDRAWN")
        .first()
    )
    assert withdraw_log is not None


def test_privacy_export_isolated_and_non_sensitive(isolated_client):
    client, db = isolated_client
    student_a = _create_user(db, role="student")
    student_b = _create_user(db, role="student")

    row_a = _add_telemetry(db, student_id=student_a.id, attention=0.91, state="FOCUSED")
    row_b = _add_telemetry(db, student_id=student_b.id, attention=0.42, state="CONFUSED")

    res = client.get("/api/v1/users/me/privacy/export", headers=_auth_headers(student_a))
    assert res.status_code == 200
    data = res.json()

    assert data["profile"]["id"] == student_a.id
    assert data["profile"]["email"] == student_a.email
    assert "hashed_password" not in data["profile"]
    assert "verification_token_hash" not in data["profile"]

    summary = data["affective_telemetry_summary"]
    assert summary["total_records"] == 1
    assert len(summary["records"]) == 1
    assert summary["records"][0]["id"] == row_a.id
    assert summary["records"][0]["id"] != row_b.id
    assert summary["records"][0]["primary_state"] == "FOCUSED"


def test_delete_my_telemetry_erases_only_own_rows_and_audits(isolated_client):
    client, db = isolated_client
    student_a = _create_user(db, role="student")
    student_b = _create_user(db, role="student")

    _add_telemetry(db, student_id=student_a.id, attention=0.80)
    _add_telemetry(db, student_id=student_a.id, attention=0.75)
    row_b = _add_telemetry(db, student_id=student_b.id, attention=0.60)

    del_res = client.delete("/api/v1/users/me/telemetry", headers=_auth_headers(student_a))
    assert del_res.status_code == 200
    del_body = del_res.json()
    assert del_body["deleted_count"] == 2

    # Student A has 0 rows remaining
    assert db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == student_a.id).count() == 0
    # Student B's telemetry is untouched
    b_rows = db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == student_b.id).all()
    assert len(b_rows) == 1
    assert b_rows[0].id == row_b.id

    # Audit log recorded for erasure
    erase_log = (
        db.query(AuditLog)
        .filter(AuditLog.user_id == student_a.id, AuditLog.action == "AFFECTIVE_TELEMETRY_ERASED")
        .first()
    )
    assert erase_log is not None
    assert json.loads(erase_log.details) == {"deleted_count": 2}


def _telemetry_payload() -> dict:
    return {
        "course_id": None,
        "module_id": None,
        "timestamp_seconds": 15.0,
        "attention": 0.75,
        "confusion": 0.20,
        "boredom": 0.10,
        "engagement": 0.80,
        "distraction": 0.10,
        "cognitive_load": 0.35,
        "learner_state": "FOCUSED",
    }


def test_affective_telemetry_blocked_when_consent_never_granted(isolated_client):
    client, db = isolated_client
    student = _create_user(db, role="student")

    res = client.post(
        "/api/v1/affective/telemetry",
        json=_telemetry_payload(),
        headers=_auth_headers(student),
    )
    assert res.status_code == 403
    assert res.json()["detail"] == "Affective telemetry consent has not been granted or was withdrawn."
    assert db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == student.id).count() == 0


def test_affective_telemetry_allowed_with_consent_and_blocked_after_withdrawal(isolated_client):
    client, db = isolated_client
    student = _create_user(db, role="student")
    headers = _auth_headers(student)

    # Grant consent -> telemetry succeeds and writes 1 row
    grant_res = client.put(
        "/api/v1/users/me/privacy/consent",
        json={"affective_telemetry_consent": True},
        headers=headers,
    )
    assert grant_res.status_code == 200
    assert grant_res.json()["affective_telemetry_consent"] is True

    ok_res = client.post(
        "/api/v1/affective/telemetry",
        json=_telemetry_payload(),
        headers=headers,
    )
    assert ok_res.status_code == 200
    assert db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == student.id).count() == 1

    # Withdraw consent -> telemetry immediately blocked with 403 and 0 additional rows written
    withdraw_res = client.put(
        "/api/v1/users/me/privacy/consent",
        json={"affective_telemetry_consent": False},
        headers=headers,
    )
    assert withdraw_res.status_code == 200
    assert withdraw_res.json()["affective_telemetry_consent"] is False

    blocked_res = client.post(
        "/api/v1/affective/telemetry",
        json=_telemetry_payload(),
        headers=headers,
    )
    assert blocked_res.status_code == 403
    assert blocked_res.json()["detail"] == "Affective telemetry consent has not been granted or was withdrawn."
    assert db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == student.id).count() == 1


def test_live_class_telemetry_requires_active_affective_consent(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    lc = LiveClass(
        teacher_id=teacher.id,
        title="Consent Gated Live Session",
        class_code=f"LC-{uuid.uuid4().hex[:6]}",
        join_token=f"tok-{uuid.uuid4().hex[:10]}",
        status="LIVE",
    )
    db.add(lc)
    db.commit()
    db.refresh(lc)

    db.add(LiveClassParticipant(class_id=lc.id, student_id=student.id, connection_status="CONNECTED"))
    db.commit()

    headers = _auth_headers(student)
    payload = {
        "class_id": lc.id,
        "timestamp_seconds": 12.0,
        "attention": 0.72,
        "confusion": 0.18,
        "boredom": 0.10,
        "engagement": 0.78,
        "distraction": 0.08,
        "cognitive_load": 0.35,
        "webcam_active": True,
        "primary_state": "FOCUSED",
    }

    # Blocked without consent
    res_blocked = client.post(f"/api/v1/live-classes/{lc.id}/telemetry", json=payload, headers=headers)
    assert res_blocked.status_code == 403
    assert res_blocked.json()["detail"] == "Affective telemetry consent has not been granted or was withdrawn."
    assert db.query(ClassEngagementSample).filter(ClassEngagementSample.student_id == student.id).count() == 0

    # Allowed after granting consent
    grant_res = client.put("/api/v1/users/me/privacy/consent", json={"affective_telemetry_consent": True}, headers=headers)
    assert grant_res.status_code == 200

    res_ok = client.post(f"/api/v1/live-classes/{lc.id}/telemetry", json=payload, headers=headers)
    assert res_ok.status_code == 200
    assert db.query(ClassEngagementSample).filter(ClassEngagementSample.student_id == student.id).count() == 1

    # Blocked again after consent withdrawal
    withdraw_res = client.put("/api/v1/users/me/privacy/consent", json={"affective_telemetry_consent": False}, headers=headers)
    assert withdraw_res.status_code == 200

    res_revoked = client.post(f"/api/v1/live-classes/{lc.id}/telemetry", json=payload, headers=headers)
    assert res_revoked.status_code == 403
    assert db.query(ClassEngagementSample).filter(ClassEngagementSample.student_id == student.id).count() == 1
