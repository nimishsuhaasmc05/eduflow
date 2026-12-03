import os
import sys
import uuid
from datetime import timedelta
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import (
    create_access_token,
    create_password_reset_token,
    decode_token,
    get_password_hash,
)
from app.models.user import User
from app.services.ai_tutor_service import AITutorService
from app.services.email_service import email_service
from app.services.rate_limit import rate_limiter

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_state():
    email_service.clear_test_outbox()
    rate_limiter.reset()
    yield
    email_service.clear_test_outbox()
    rate_limiter.reset()


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def _create_verified_user(db, password: str = "InitialPass123!") -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"phase7_{uid}@testflow.ai",
        username=f"p7_{uid}",
        full_name="Phase Seven User",
        hashed_password=get_password_hash(password),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_forgot_password_enumeration_protection_and_local_dev_outbox(db):
    user = _create_verified_user(db)

    unknown_resp = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": f"missing_{uuid.uuid4().hex[:8]}@testflow.ai"},
    )
    assert unknown_resp.status_code == 200
    assert len(email_service.get_test_outbox()) == 0

    known_resp = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": user.email},
    )
    assert known_resp.status_code == 200
    assert known_resp.json() == unknown_resp.json()
    assert "token" not in known_resp.json()

    outbox = email_service.get_test_outbox()
    assert len(outbox) == 1
    mail = outbox[0]
    assert mail["type"] == "password_reset"
    assert mail["to_email"] == user.email
    assert mail["method"] == "local_dev_outbox"
    assert mail["delivered"] is False
    assert "reset-password?token=" in mail["reset_url"]


def test_reset_password_success_and_single_use_rejection(db):
    user = _create_verified_user(db, password="OldPassword123!")

    forgot_resp = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": user.email},
    )
    assert forgot_resp.status_code == 200
    reset_token = email_service.get_test_outbox()[-1]["token"]

    reset_resp = client.post(
        f"{settings.API_V1_STR}/auth/reset-password",
        json={"token": reset_token, "new_password": "NewPassword456!"},
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["success"] is True

    # Old password fails, new password succeeds
    old_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "OldPassword123!"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "NewPassword456!"},
    )
    assert new_login.status_code == 200
    assert "access_token" in new_login.json()

    # Reusing the same reset token must be rejected
    reuse_resp = client.post(
        f"{settings.API_V1_STR}/auth/reset-password",
        json={"token": reset_token, "new_password": "AnotherPassword789!"},
    )
    assert reuse_resp.status_code == 400


def test_reset_password_rejects_expired_tampered_and_short_passwords(db):
    user = _create_verified_user(db)

    expired_token = create_password_reset_token(
        user.id,
        user.hashed_password,
        expires_delta=timedelta(minutes=-5),
    )
    expired_resp = client.post(
        f"{settings.API_V1_STR}/auth/reset-password",
        json={"token": expired_token, "new_password": "ValidPassword123!"},
    )
    assert expired_resp.status_code == 400

    access_token = create_access_token(user.id, role=user.role)
    wrong_type_resp = client.post(
        f"{settings.API_V1_STR}/auth/reset-password",
        json={"token": access_token, "new_password": "ValidPassword123!"},
    )
    assert wrong_type_resp.status_code == 400

    valid_token = create_password_reset_token(user.id, user.hashed_password)
    short_pw_resp = client.post(
        f"{settings.API_V1_STR}/auth/reset-password",
        json={"token": valid_token, "new_password": "123"},
    )
    assert short_pw_resp.status_code == 400


def test_lifespan_startup_and_pydantic_v2_config():
    assert hasattr(settings, "model_config")
    with TestClient(app) as lifespan_client:
        health = lifespan_client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"


def test_auth_endpoints_rate_limiting_returns_429(monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH_REQUESTS", 3)
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH_WINDOW_SECONDS", 60)

    for _ in range(3):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/forgot-password",
            json={"email": "ratelimit@testflow.ai"},
        )
        assert resp.status_code == 200

    blocked = client.post(
        f"{settings.API_V1_STR}/auth/forgot-password",
        json={"email": "ratelimit@testflow.ai"},
    )
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers


def test_tutor_ask_rate_limiting_returns_429(db, monkeypatch):
    user = _create_verified_user(db)
    token = create_access_token(user.id, role=user.role)
    headers = {"Authorization": f"Bearer {token}"}

    monkeypatch.setattr(
        AITutorService,
        "generate_response",
        staticmethod(lambda query, db=None: {"answer": "Mock Socratic hint"}),
    )
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "RATE_LIMIT_TUTOR_REQUESTS", 2)
    monkeypatch.setattr(settings, "RATE_LIMIT_TUTOR_WINDOW_SECONDS", 60)

    payload = {"course_id": 1, "question": "What is backpropagation?"}
    for _ in range(2):
        resp = client.post("/api/v1/tutor/ask", json=payload, headers=headers)
        assert resp.status_code == 200

    blocked = client.post("/api/v1/tutor/ask", json=payload, headers=headers)
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers


def test_rate_limit_can_be_disabled(monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH_REQUESTS", 1)

    for _ in range(3):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/forgot-password",
            json={"email": "nolimit@testflow.ai"},
        )
        assert resp.status_code == 200


def test_jwt_claims_use_utc_timestamps(db):
    user = _create_verified_user(db)
    token = create_password_reset_token(user.id, user.hashed_password)
    payload = decode_token(token)
    assert payload is not None
    assert payload["type"] == "password_reset"
    assert isinstance(payload["exp"], int)
    assert isinstance(payload["iat"], int)
