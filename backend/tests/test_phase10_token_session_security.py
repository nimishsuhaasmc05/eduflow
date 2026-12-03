"""Phase 10 Workstream B — Token and Session Security regression tests."""
from concurrent.futures import ThreadPoolExecutor
import os
import sys
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_password_hash,
    reset_token_revocation_state,
)
from app.models.user import User
from app.services.email_service import email_service
from app.services.rate_limit import rate_limiter


@pytest.fixture(autouse=True)
def reset_security_state():
    rate_limiter.reset()
    reset_token_revocation_state()
    email_service.clear_test_outbox()
    yield
    rate_limiter.reset()
    reset_token_revocation_state()
    email_service.clear_test_outbox()


@pytest.fixture()
def isolated_client(tmp_path):
    """Provide a FastAPI TestClient backed by an isolated per-test SQLite DB."""
    db_file = tmp_path / f"phase10_{uuid.uuid4().hex}.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 30},
        poolclass=NullPool,
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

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


def _create_user(db, *, password: str = "StrongPass123!", role: str = "student") -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        email=f"p10_{uid}@eduflow.ai",
        username=f"p10_{uid}",
        full_name=f"Phase 10 User {uid}",
        hashed_password=get_password_hash(password),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_tokens_include_unique_jti_and_iat_claims():
    a1 = decode_token(create_access_token(1, role="student"))
    a2 = decode_token(create_access_token(1, role="student"))
    r1 = decode_token(create_refresh_token(1, role="student"))
    r2 = decode_token(create_refresh_token(1, role="student"))

    assert a1 is not None and a2 is not None
    assert r1 is not None and r2 is not None
    assert a1["jti"] and a2["jti"] and a1["jti"] != a2["jti"]
    assert r1["jti"] and r2["jti"] and r1["jti"] != r2["jti"]
    assert isinstance(a1.get("iat"), (int, float))
    assert isinstance(r1.get("iat"), (int, float))


def test_refresh_token_rotation_rejects_reused_token(isolated_client):
    client, db = isolated_client
    user = _create_user(db)

    rt1 = create_refresh_token(user.id, role=user.role)
    first = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": rt1},
    )
    assert first.status_code == 200, first.text
    rt2 = first.json()["refresh_token"]
    assert rt2 != rt1

    # Replaying the already-rotated refresh token must be rejected
    replay = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": rt1},
    )
    assert replay.status_code == 401

    # The newly issued rotated refresh token succeeds once, then is also single-use
    second = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": rt2},
    )
    assert second.status_code == 200, second.text
    assert second.json()["refresh_token"] != rt2

    replay_second = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": rt2},
    )
    assert replay_second.status_code == 401


def test_logout_revokes_prior_refresh_tokens_and_allows_subsequent_login(isolated_client):
    client, db = isolated_client
    user = _create_user(db, password="LogoutPass123!")

    login_resp = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "LogoutPass123!"},
    )
    assert login_resp.status_code == 200
    access_tok = login_resp.json()["access_token"]
    refresh_tok = login_resp.json()["refresh_token"]

    logout_resp = client.post(
        f"{settings.API_V1_STR}/auth/logout",
        headers={"Authorization": f"Bearer {access_tok}"},
        json={"refresh_token": refresh_tok},
    )
    assert logout_resp.status_code == 200
    assert logout_resp.json()["success"] is True

    # Refresh token issued before logout must be rejected
    refresh_after_logout = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": refresh_tok},
    )
    assert refresh_after_logout.status_code == 401

    # Logging in again issues a new refresh token that works
    relogin_resp = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "LogoutPass123!"},
    )
    assert relogin_resp.status_code == 200
    new_refresh = relogin_resp.json()["refresh_token"]

    valid_refresh = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": new_refresh},
    )
    assert valid_refresh.status_code == 200


def test_logout_requires_authentication(isolated_client):
    client, _ = isolated_client
    resp = client.post(f"{settings.API_V1_STR}/auth/logout")
    assert resp.status_code == 401


def test_password_reset_revokes_prior_refresh_tokens(isolated_client):
    client, db = isolated_client
    user = _create_user(db, password="OldPassword123!")

    login_resp = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "OldPassword123!"},
    )
    assert login_resp.status_code == 200
    old_refresh = login_resp.json()["refresh_token"]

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

    # Refresh token issued before password reset must be rejected
    stale_refresh = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": old_refresh},
    )
    assert stale_refresh.status_code == 401

    # New login after password reset issues a valid refresh token
    new_login = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "NewPassword456!"},
    )
    assert new_login.status_code == 200
    fresh_refresh = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": new_login.json()["refresh_token"]},
    )
    assert fresh_refresh.status_code == 200


def test_concurrent_refresh_requests_allow_only_single_winner(isolated_client):
    client, db = isolated_client
    user = _create_user(db)
    rt = create_refresh_token(user.id, role=user.role)

    def _attempt_refresh(_idx: int) -> int:
        resp = client.post(
            f"{settings.API_V1_STR}/auth/refresh",
            json={"refresh_token": rt},
        )
        return resp.status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        statuses = list(pool.map(_attempt_refresh, range(5)))

    assert statuses.count(200) == 1
    assert statuses.count(401) == 4


def test_auth_rate_limit_enforced_on_refresh_and_verify_email(isolated_client):
    client, db = isolated_client
    user = _create_user(db)

    orig_limit = settings.RATE_LIMIT_AUTH_REQUESTS
    orig_enabled = settings.RATE_LIMIT_ENABLED
    settings.RATE_LIMIT_ENABLED = True
    settings.RATE_LIMIT_AUTH_REQUESTS = 2
    try:
        r1 = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": "bad-1"})
        r2 = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": "bad-2"})
        r3 = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": "bad-3"})
        assert r1.status_code == 401
        assert r2.status_code == 401
        assert r3.status_code == 429
        assert "retry-after" in {k.lower() for k in r3.headers.keys()}

        rate_limiter.reset()

        v1 = client.post(f"{settings.API_V1_STR}/auth/verify-email", json={"token": "bad-1"})
        v2 = client.post(f"{settings.API_V1_STR}/auth/verify-email", json={"token": "bad-2"})
        v3 = client.post(f"{settings.API_V1_STR}/auth/verify-email", json={"token": "bad-3"})
        assert v1.status_code == 400
        assert v2.status_code == 400
        assert v3.status_code == 429
        assert "retry-after" in {k.lower() for k in v3.headers.keys()}
    finally:
        settings.RATE_LIMIT_AUTH_REQUESTS = orig_limit
        settings.RATE_LIMIT_ENABLED = orig_enabled
