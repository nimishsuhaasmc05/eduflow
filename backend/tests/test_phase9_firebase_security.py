"""Regression tests for Phase 9 Workstream A: Firebase Authentication Bypass Remediation."""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_access_token, decode_token, get_password_hash
from app.models.user import User
from app.services.auth_service import verify_firebase_user
from app.services.rate_limit import rate_limiter


def _generate_rsa_keypair():
    """Generate an ephemeral RSA private/public keypair in PEM format for RS256 tests."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return private_pem, public_pem


def _build_firebase_rs256_token(
    private_pem: str,
    *,
    email: str | None,
    email_verified: bool = True,
    exp_delta: timedelta = timedelta(minutes=30),
    kid: str = "test-kid-1",
    project_id: str = "eduflow-d3196",
) -> str:
    now = datetime.now(timezone.utc)
    claims: dict = {
        "iss": f"https://securetoken.google.com/{project_id}",
        "aud": project_id,
        "sub": "firebase-uid-123",
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
        "email_verified": email_verified,
    }
    if email is not None:
        claims["email"] = email
    return jwt.encode(claims, private_pem, algorithm="RS256", headers={"kid": kid})


def _rs256_verifier(public_pem: str, project_id: str = "eduflow-d3196"):
    """Return a side_effect verifier that performs real RS256 JWT verification."""
    def _verify(token: str):
        try:
            return jwt.decode(
                token,
                public_pem,
                algorithms=["RS256"],
                audience=project_id,
                issuer=f"https://securetoken.google.com/{project_id}",
            )
        except Exception:
            return None
    return _verify


@pytest.fixture()
def isolated_client():
    """Provide a FastAPI TestClient backed by an isolated in-memory SQLite DB."""
    rate_limiter.reset()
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
        rate_limiter.reset()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _create_user(
    db,
    *,
    email: str | None = None,
    is_active: bool = True,
    is_verified: bool = False,
) -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=email or f"fb_{uid}@eduflow.ai",
        username=f"fb_{uid}",
        full_name=f"Firebase User {uid}",
        hashed_password=get_password_hash("StrongPass123!"),
        role="student",
        is_active=is_active,
        is_verified=is_verified,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


# ---------------------------------------------------------------------------
# Missing / Null / Empty / Whitespace id_token rejection
# ---------------------------------------------------------------------------

def test_verify_firebase_rejects_missing_id_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email},
    )
    assert resp.status_code == 422, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_null_id_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": None},
    )
    assert resp.status_code == 422, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_empty_id_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": ""},
    )
    assert resp.status_code == 422, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_whitespace_id_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": "   \t\n  "},
    )
    assert resp.status_code == 401, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_service_rejects_empty_inputs_directly(isolated_client):
    _, db = isolated_client
    user = _create_user(db, is_verified=False)

    for bad_token in ("", "   ", None):
        with pytest.raises(HTTPException) as exc_info:
            verify_firebase_user(db, user.email, bad_token)  # type: ignore[arg-type]
        assert exc_info.value.status_code == 401

    db.refresh(user)
    assert user.is_verified is False


# ---------------------------------------------------------------------------
# Malformed / Invalid / Expired / Wrong-key id_token rejection
# ---------------------------------------------------------------------------

def test_verify_firebase_rejects_malformed_id_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": "not.a.valid.jwt"},
    )
    assert resp.status_code == 401, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_local_hs256_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    local_token = create_access_token(user.id, role=user.role)

    resp = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": local_token},
    )
    assert resp.status_code == 401, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_expired_rs256_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()
    expired_token = _build_firebase_rs256_token(
        private_pem,
        email=user.email,
        email_verified=True,
        exp_delta=timedelta(minutes=-10),
    )

    with patch("app.core.security.get_firebase_admin_app", return_value=None), patch(
        "app.core.security.get_google_public_certs", return_value={"test-kid-1": public_pem}
    ):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": expired_token},
        )

    assert resp.status_code == 401, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_invalid_signature_rs256_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    attacker_private_pem, _ = _generate_rsa_keypair()
    _, trusted_public_pem = _generate_rsa_keypair()

    forged_token = _build_firebase_rs256_token(
        attacker_private_pem,
        email=user.email,
        email_verified=True,
    )

    with patch("app.core.security.get_firebase_admin_app", return_value=None), patch(
        "app.core.security.get_google_public_certs", return_value={"test-kid-1": trusted_public_pem}
    ):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": forged_token},
        )

    assert resp.status_code == 401, resp.text
    db.refresh(user)
    assert user.is_verified is False


# ---------------------------------------------------------------------------
# Claim validation: email mismatch, missing email, unverified email, inactive user
# ---------------------------------------------------------------------------

def test_verify_firebase_rejects_email_mismatch(isolated_client):
    client, db = isolated_client
    victim = _create_user(db, email="victim@eduflow.ai", is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()

    attacker_token = _build_firebase_rs256_token(
        private_pem,
        email="attacker@eduflow.ai",
        email_verified=True,
    )

    with patch("app.services.auth_service.verify_firebase_id_token", side_effect=_rs256_verifier(public_pem)):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": victim.email, "id_token": attacker_token},
        )

    assert resp.status_code == 403, resp.text
    assert "does not match" in resp.json()["detail"].lower()
    db.refresh(victim)
    assert victim.is_verified is False


def test_verify_firebase_rejects_token_without_email_claim(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()

    no_email_token = _build_firebase_rs256_token(
        private_pem,
        email=None,
        email_verified=True,
    )

    with patch("app.services.auth_service.verify_firebase_id_token", side_effect=_rs256_verifier(public_pem)):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": no_email_token},
        )

    assert resp.status_code == 403, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_unverified_email_claim(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()

    unverified_token = _build_firebase_rs256_token(
        private_pem,
        email=user.email,
        email_verified=False,
    )

    with patch("app.services.auth_service.verify_firebase_id_token", side_effect=_rs256_verifier(public_pem)):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": unverified_token},
        )

    assert resp.status_code == 403, resp.text
    db.refresh(user)
    assert user.is_verified is False


def test_verify_firebase_rejects_inactive_user(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_active=False, is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()

    valid_token = _build_firebase_rs256_token(
        private_pem,
        email=user.email,
        email_verified=True,
    )

    with patch("app.services.auth_service.verify_firebase_id_token", side_effect=_rs256_verifier(public_pem)):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": valid_token},
        )

    assert resp.status_code == 403, resp.text
    db.refresh(user)
    assert user.is_verified is False


# ---------------------------------------------------------------------------
# Valid RS256 Firebase verification succeeds and issues JWTs
# ---------------------------------------------------------------------------

def test_verify_firebase_valid_rs256_token_verifies_user_and_issues_jwts(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)
    private_pem, public_pem = _generate_rsa_keypair()

    valid_token = _build_firebase_rs256_token(
        private_pem,
        email=user.email,
        email_verified=True,
    )

    with patch("app.services.auth_service.verify_firebase_id_token", side_effect=_rs256_verifier(public_pem)):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email.upper(), "id_token": valid_token},
        )

    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    assert data["refresh_token"]
    assert data["user"]["email"] == user.email
    assert data["user"]["is_verified"] is True

    access_payload = decode_token(data["access_token"])
    refresh_payload = decode_token(data["refresh_token"])
    assert access_payload is not None and access_payload["type"] == "access"
    assert access_payload["sub"] == str(user.id)
    assert refresh_payload is not None and refresh_payload["type"] == "refresh"

    db.refresh(user)
    assert user.is_verified is True

    me_resp = client.get(
        f"{settings.API_V1_STR}/auth/me",
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == user.email


def test_verify_firebase_rate_limited(isolated_client):
    client, db = isolated_client
    user = _create_user(db, is_verified=False)

    limit = settings.RATE_LIMIT_AUTH_REQUESTS
    for _ in range(limit):
        resp = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": user.email, "id_token": "malformed"},
        )
        assert resp.status_code == 401

    throttled = client.post(
        f"{settings.API_V1_STR}/auth/verify-firebase",
        json={"email": user.email, "id_token": "malformed"},
    )
    assert throttled.status_code == 429
