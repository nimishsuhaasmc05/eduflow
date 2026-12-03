import os
import sys
import uuid
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import create_access_token, get_password_hash
from app.models.user import User

client = TestClient(app)

EXPECTED_SAFE_KEYS = {
    "id",
    "username",
    "full_name",
    "avatar_url",
    "total_xp",
    "streak_days",
    "avg_attention_score",
}

FORBIDDEN_PII_KEYS = {
    "email",
    "role",
    "is_active",
    "is_verified",
    "hashed_password",
    "verification_token_hash",
    "verification_token_expires_at",
    "verification_sent_at",
    "verification_url",
    "email_delivered",
    "delivery_method",
    "created_at",
    "learning_style",
    "cognitive_pace",
}


@pytest.fixture
def db():
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def _create_user(
    db,
    *,
    role: str = "student",
    total_xp: int = 100,
    streak_days: int = 3,
    is_active: bool = True,
) -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"lb_{role}_{uid}@testflow.ai",
        username=f"lb_{role}_{uid}",
        full_name=f"Leaderboard {role.title()} {uid}",
        hashed_password=get_password_hash("SecurePass123!"),
        role=role,
        is_active=is_active,
        is_verified=True,
        total_xp=total_xp,
        streak_days=streak_days,
        avg_attention_score=0.91,
        avatar_url=f"/media/avatars/test_{uid}.png",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _auth_headers(user: User) -> dict:
    token = create_access_token(subject=user.id, role=user.role)
    return {"Authorization": f"Bearer {token}"}


def test_leaderboard_requires_authentication():
    unauth_resp = client.get(f"{settings.API_V1_STR}/users/leaderboard")
    assert unauth_resp.status_code == 401

    invalid_resp = client.get(
        f"{settings.API_V1_STR}/users/leaderboard",
        headers={"Authorization": "Bearer invalid.jwt.token"},
    )
    assert invalid_resp.status_code == 401


@pytest.mark.parametrize("caller_role", ["student", "teacher", "admin"])
def test_leaderboard_returns_safe_fields_without_pii(db, caller_role: str):
    caller = _create_user(db, role=caller_role, total_xp=420, streak_days=5)
    top_learner = _create_user(db, role="student", total_xp=999999, streak_days=14)
    inactive_user = _create_user(
        db, role="student", total_xp=888888, streak_days=9, is_active=False
    )

    resp = client.get(
        f"{settings.API_V1_STR}/users/leaderboard",
        headers=_auth_headers(caller),
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert isinstance(payload, list)
    assert len(payload) >= 2

    returned_ids = [entry["id"] for entry in payload]
    assert caller.id in returned_ids
    assert top_learner.id in returned_ids
    assert inactive_user.id not in returned_ids

    # Verify descending XP ordering
    xp_values = [entry["total_xp"] for entry in payload]
    assert xp_values == sorted(xp_values, reverse=True)

    for entry in payload:
        entry_keys = set(entry.keys())
        assert entry_keys == EXPECTED_SAFE_KEYS
        assert entry_keys.isdisjoint(FORBIDDEN_PII_KEYS)

    top_entry = next(entry for entry in payload if entry["id"] == top_learner.id)
    assert top_entry["username"] == top_learner.username
    assert top_entry["full_name"] == top_learner.full_name
    assert top_entry["avatar_url"] == top_learner.avatar_url
    assert top_entry["total_xp"] == 999999
    assert top_entry["streak_days"] == 14
    assert top_entry["avg_attention_score"] == pytest.approx(0.91)


def test_other_user_endpoints_reject_unauthenticated_requests():
    assert client.get(f"{settings.API_V1_STR}/users/").status_code == 401
    assert client.get(f"{settings.API_V1_STR}/users/me").status_code == 401
    assert client.get(f"{settings.API_V1_STR}/users/profile").status_code == 401
    assert client.get(f"{settings.API_V1_STR}/users/me/activities").status_code == 401
    assert client.put(f"{settings.API_V1_STR}/users/1/role?role=admin").status_code == 401
