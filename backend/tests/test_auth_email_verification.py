import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

# Ensure backend root is in sys.path
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.user import User
from app.core.security import get_password_hash, generate_verification_token, hash_verification_token
from app.services.email_service import email_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_outbox():
    """Clear the test email outbox before each test run."""
    email_service.clear_test_outbox()
    yield
    email_service.clear_test_outbox()


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def test_registration_requires_verification_and_sends_email(db):
    """
    Test 1: When a new student registers, an unverified account is created,
    a single-use token is hashed and saved, and a verification email is dispatched.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"student_{unique_id}@testflow.ai"
    username = f"std_{unique_id}"
    password = "StrongPassword123!"

    response = client.post(
        f"{settings.API_V1_STR}/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": "Test Student",
            "password": password,
            "role": "student"
        }
    )

    assert response.status_code == 201, f"Registration failed: {response.text}"
    data = response.json()
    assert data["email"] == email
    assert data["is_verified"] is False

    # Check user record in database
    user = db.query(User).filter(User.email == email).first()
    assert user is not None
    assert user.is_verified is False
    assert user.verification_token_hash is not None
    assert user.verification_token_expires_at is not None
    assert user.verification_sent_at is not None

    # Check that verification email was delivered to the test outbox
    outbox = email_service.get_test_outbox()
    assert len(outbox) >= 1
    sent_mail = outbox[-1]
    assert sent_mail["to_email"] == email
    assert sent_mail["token"] is not None
    assert "verify-email?token=" in sent_mail["verification_url"]


def test_unverified_user_cannot_login(db):
    """
    Test 2: Unverified accounts must be rejected at login with 403 Forbidden.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"unverified_{unique_id}@testflow.ai"
    raw_token = generate_verification_token()

    user = User(
        email=email,
        username=f"unver_{unique_id}",
        hashed_password=get_password_hash("Password123!"),
        full_name="Unverified User",
        role="student",
        is_active=True,
        is_verified=False,
        verification_token_hash=hash_verification_token(raw_token),
        verification_token_expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=24),
        verification_sent_at=datetime.now(timezone.utc).replace(tzinfo=None)
    )
    db.add(user)
    db.commit()

    response = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": email, "password": "Password123!"}
    )
    assert response.status_code == 403
    assert "not verified" in response.json()["detail"].lower()


def test_successful_email_verification_and_single_use(db):
    """
    Test 3: Providing a valid, unexpired token sets is_verified=True and clears the token hash.
    Reusing the same token subsequently fails.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"verify_me_{unique_id}@testflow.ai"
    raw_token = generate_verification_token()

    user = User(
        email=email,
        username=f"ver_{unique_id}",
        hashed_password=get_password_hash("Password123!"),
        full_name="Verify Me",
        role="student",
        is_active=True,
        is_verified=False,
        verification_token_hash=hash_verification_token(raw_token),
        verification_token_expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=24),
        verification_sent_at=datetime.now(timezone.utc).replace(tzinfo=None)
    )
    db.add(user)
    db.commit()

    # Verify with correct token
    res = client.post(
        f"{settings.API_V1_STR}/auth/verify-email",
        json={"token": raw_token}
    )
    assert res.status_code == 200
    assert "verified successfully" in res.json()["message"].lower()

    # Check DB state
    db.refresh(user)
    assert user.is_verified is True
    assert user.verification_token_hash is None
    assert user.verification_token_expires_at is None

    # Test 4: Attempting to reuse the exact same token must fail
    reuse_res = client.post(
        f"{settings.API_V1_STR}/auth/verify-email",
        json={"token": raw_token}
    )
    assert reuse_res.status_code == 400
    assert "invalid" in reuse_res.json()["detail"].lower()


def test_invalid_token_rejected():
    """
    Test 5: An arbitrary invalid token is rejected.
    """
    res = client.post(
        f"{settings.API_V1_STR}/auth/verify-email",
        json={"token": "completely_bogus_token_1234567890"}
    )
    assert res.status_code == 400
    assert "invalid" in res.json()["detail"].lower()


def test_expired_token_rejected(db):
    """
    Test 6: Expired tokens are rejected.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"expired_{unique_id}@testflow.ai"
    raw_token = generate_verification_token()

    user = User(
        email=email,
        username=f"exp_{unique_id}",
        hashed_password=get_password_hash("Password123!"),
        full_name="Expired User",
        role="student",
        is_active=True,
        is_verified=False,
        verification_token_hash=hash_verification_token(raw_token),
        # Expired 2 hours ago
        verification_token_expires_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=2),
        verification_sent_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=3)
    )
    db.add(user)
    db.commit()

    res = client.post(
        f"{settings.API_V1_STR}/auth/verify-email",
        json={"token": raw_token}
    )
    assert res.status_code == 400
    assert "expired" in res.json()["detail"].lower()


def test_verified_user_can_login(db):
    """
    Test 7: Once verified, the user can successfully log in and receive an access token.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"active_{unique_id}@testflow.ai"
    password = "CorrectPassword123!"

    user = User(
        email=email,
        username=f"act_{unique_id}",
        hashed_password=get_password_hash(password),
        full_name="Active User",
        role="student",
        is_active=True,
        is_verified=True
    )
    db.add(user)
    db.commit()

    res = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": email, "password": password}
    )
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"
    assert data["user"]["is_verified"] is True


def test_resend_verification_rate_limiting(db):
    """
    Test 8: Resending verification within the cooldown window is throttled with HTTP 429.
    """
    unique_id = uuid.uuid4().hex[:8]
    email = f"resend_{unique_id}@testflow.ai"

    user = User(
        email=email,
        username=f"res_{unique_id}",
        hashed_password=get_password_hash("Password123!"),
        full_name="Resend User",
        role="student",
        is_active=True,
        is_verified=False,
        verification_sent_at=None
    )
    db.add(user)
    db.commit()

    # First resend: should succeed
    res1 = client.post(
        f"{settings.API_V1_STR}/auth/resend-verification",
        json={"email": email}
    )
    assert res1.status_code == 200
    assert res1.json()["cooldown_seconds"] > 0

    # Immediate second resend: should be rate-limited (HTTP 429)
    res2 = client.post(
        f"{settings.API_V1_STR}/auth/resend-verification",
        json={"email": email}
    )
    assert res2.status_code == 429
    assert "wait" in res2.json()["detail"].lower()


def test_resend_anti_enumeration():
    """
    Test 9: Requesting resend for an unknown email returns 200 with an ambiguous response
    to prevent email address harvesting/enumeration.
    """
    res = client.post(
        f"{settings.API_V1_STR}/auth/resend-verification",
        json={"email": "non_existent_account_xyz999@testflow.ai"}
    )
    assert res.status_code == 200
    assert "if an account" in res.json()["message"].lower()


def test_disallow_privilege_escalation_on_registration():
    """
    Test 10: Users cannot register themselves as admin.
    """
    unique_id = uuid.uuid4().hex[:8]
    res = client.post(
        f"{settings.API_V1_STR}/auth/register",
        json={
            "email": f"hacker_{unique_id}@testflow.ai",
            "username": f"hacker_{unique_id}",
            "full_name": "Privilege Escalator",
            "password": "Password123!",
            "role": "admin"
        }
    )
    assert res.status_code == 400
    assert "cannot register as admin" in res.json()["detail"].lower()


def test_preexisting_grandfathered_users_can_login(db):
    """
    Test 11: Pre-existing grandfathered users (e.g. student@eduflow.ai)
    have is_verified=True and can log in without issue.
    """
    # Check if student@eduflow.ai exists, or create a grandfathered user
    grandfathered = db.query(User).filter(User.email == "student@eduflow.ai").first()
    if not grandfathered:
        grandfathered = User(
            email="student@eduflow.ai",
            username="student_demo",
            hashed_password=get_password_hash("student123"),
            full_name="Grandfathered Student",
            role="student",
            is_active=True,
            is_verified=True
        )
        db.add(grandfathered)
        db.commit()

    assert grandfathered.is_verified is True

    res = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": "student@eduflow.ai", "password": "student123"}
    )
    assert res.status_code == 200
    assert "access_token" in res.json()


def test_firebase_verification_sync_enables_login(db):
    """
    Test 12: An unverified user who verifies their email in Firebase can sync
    verification via /auth/verify-firebase, updating PostgreSQL is_verified=True
    and immediately obtaining valid session tokens.
    """
    uid = uuid.uuid4().hex[:8]
    email = f"fb_user_{uid}@testflow.ai"
    user = User(
        email=email,
        username=f"fb_{uid}",
        hashed_password=get_password_hash("Password123!"),
        full_name="Firebase User",
        role="student",
        is_active=True,
        is_verified=False
    )
    db.add(user)
    db.commit()

    # Prior to verification, login is blocked
    res_unverified = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": email, "password": "Password123!"}
    )
    assert res_unverified.status_code == 403
    assert "not verified" in res_unverified.json()["detail"].lower()

    # Call Firebase sync endpoint with a verified Firebase ID token
    with patch(
        "app.services.auth_service.verify_firebase_id_token",
        return_value={"email": email, "email_verified": True, "sub": f"fb_{uid}"},
    ):
        res_sync = client.post(
            f"{settings.API_V1_STR}/auth/verify-firebase",
            json={"email": email, "id_token": "valid-firebase-id-token"},
        )
    assert res_sync.status_code == 200
    data = res_sync.json()
    assert "access_token" in data
    assert data["user"]["is_verified"] is True

    # User in database is now marked verified
    db.refresh(user)
    assert user.is_verified is True

    # Subsequent login succeeds
    res_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": email, "password": "Password123!"}
    )
    assert res_login.status_code == 200
    assert "access_token" in res_login.json()
