"""Regression tests for Firebase verification hardening, deps RBAC/verification, and SMTP outbox return."""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import Base
from app.core.security import get_password_hash, verify_firebase_id_token
from app.models.user import User
from app.services.auth_service import verify_firebase_user
from app.services.email_service import EmailService


def _gen_rsa():
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv_pem = priv.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    pub_pem = priv.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return priv_pem, pub_pem


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSession()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


def test_verify_firebase_id_token_rejects_mismatched_issuer_and_missing_exp():
    priv_pem, pub_pem = _gen_rsa()
    now = datetime.now(timezone.utc)

    bad_iss_token = jwt.encode(
        {
            "iss": "https://securetoken.google.com/attacker-other-project",
            "aud": "eduflow-d3196",
            "sub": "uid-1",
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=10)).timestamp()),
            "email": "user@eduflow.ai",
            "email_verified": True,
        },
        priv_pem,
        algorithm="RS256",
        headers={"kid": "kid-1"},
    )
    no_exp_token = jwt.encode(
        {
            "iss": "https://securetoken.google.com/eduflow-d3196",
            "aud": "eduflow-d3196",
            "sub": "uid-1",
            "iat": int(now.timestamp()),
            "email": "user@eduflow.ai",
            "email_verified": True,
        },
        priv_pem,
        algorithm="RS256",
        headers={"kid": "kid-1"},
    )

    with patch("app.core.security.get_firebase_admin_app", return_value=None), patch(
        "app.core.security.get_google_public_certs", return_value={"kid-1": pub_pem}
    ):
        assert verify_firebase_id_token(bad_iss_token) is None
        assert verify_firebase_id_token(no_exp_token) is None


def test_verify_firebase_user_requires_strict_boolean_email_verified(db_session):
    email = f"strict_{uuid.uuid4().hex[:8]}@eduflow.ai"
    user = User(
        email=email,
        username=f"strict_{uuid.uuid4().hex[:8]}",
        full_name="Strict Test",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=False,
    )
    db_session.add(user)
    db_session.commit()

    with patch(
        "app.services.auth_service.verify_firebase_id_token",
        return_value={"email": email, "email_verified": "true"},
    ):
        with pytest.raises(HTTPException) as exc:
            verify_firebase_user(db_session, email, "valid.rs256.token")
        assert exc.value.status_code == 403

    db_session.refresh(user)
    assert user.is_verified is False


def test_deps_get_current_user_blocks_unverified_firebase_token(db_session):
    email = f"unv_{uuid.uuid4().hex[:8]}@eduflow.ai"
    user = User(
        email=email,
        username=f"unv_{uuid.uuid4().hex[:8]}",
        full_name="Unverified User",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=False,
    )
    db_session.add(user)
    db_session.commit()

    with patch("app.api.deps.decode_token", return_value=None), patch(
        "app.api.deps.verify_firebase_id_token",
        return_value={"email": email, "email_verified": False},
    ):
        with pytest.raises(HTTPException) as exc:
            get_current_user(db=db_session, token="firebase.rs256.token")
        assert exc.value.status_code == 403


def test_send_verification_email_returns_after_smtp_success_without_outbox(tmp_path):
    EmailService.test_outbox.clear()
    fake_smtp = MagicMock()
    with patch.object(settings, "SMTP_HOST", "smtp.example.com"), patch.object(
        settings, "SMTP_USER", "mailer"
    ), patch.object(settings, "SMTP_PASSWORD", "app-pass"), patch.object(
        settings, "SMTP_TLS", True
    ), patch.object(
        settings, "EMAIL_DEV_OUTBOX_DIR", str(tmp_path)
    ), patch(
        "smtplib.SMTP", return_value=fake_smtp
    ):
        record = EmailService.send_verification_email("user@eduflow.ai", "User", "tok123")

    assert record["delivered"] is True
    assert record["method"] == "smtp"
    assert len(EmailService.test_outbox) == 0
    assert list(tmp_path.iterdir()) == []
