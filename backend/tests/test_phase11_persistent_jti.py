"""Phase 11 — Persistent Refresh-Token JTI Revocation & Migration Rollback Tests."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
import sys
import uuid

from alembic import command
from alembic.config import Config
from jose import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_refresh_token,
    decode_token,
    get_password_hash,
    is_refresh_token_revoked,
    reset_token_revocation_state,
)
from app.models.refresh_session import RevokedRefreshToken, RevokedUserSession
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
    """Provide a FastAPI TestClient backed by a unique per-test SQLite DB."""
    db_file = tmp_path / f"phase11_{uuid.uuid4().hex}.db"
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
        email=f"p11_{uid}@eduflow.ai",
        username=f"p11_{uid}",
        full_name=f"Phase 11 User {uid}",
        hashed_password=get_password_hash(password),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def test_rotated_refresh_token_stays_revoked_after_process_restart(isolated_client):
    client, db = isolated_client
    user = _create_user(db)

    rt1 = create_refresh_token(user.id, role=user.role, db=db)
    jti1 = decode_token(rt1)["jti"]

    first = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": rt1})
    assert first.status_code == 200, first.text
    rt2 = first.json()["refresh_token"]
    assert rt2 != rt1

    # Verify DB persistence of consumed JTI
    assert db.query(RevokedRefreshToken).filter(RevokedRefreshToken.jti == jti1).first() is not None

    # Simulate process restart by clearing all in-memory revocation caches
    reset_token_revocation_state()

    # Replaying rt1 must still be rejected via DB
    replay = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": rt1})
    assert replay.status_code == 401

    # rt2 succeeds once, then after another simulated restart is also rejected
    second = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": rt2})
    assert second.status_code == 200, second.text
    reset_token_revocation_state()

    replay2 = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": rt2})
    assert replay2.status_code == 401


def test_logout_persists_revocation_across_restart_with_and_without_refresh_body(isolated_client):
    client, db = isolated_client
    user = _create_user(db, password="LogoutPersist123!")

    login1 = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "LogoutPersist123!"},
    )
    assert login1.status_code == 200
    access1 = login1.json()["access_token"]
    refresh1 = login1.json()["refresh_token"]

    # Logout without sending refresh_token in body -> user-level revoked_before_ts persisted
    logout_resp = client.post(
        f"{settings.API_V1_STR}/auth/logout",
        headers={"Authorization": f"Bearer {access1}"},
    )
    assert logout_resp.status_code == 200
    assert db.query(RevokedUserSession).filter(RevokedUserSession.user_id == user.id).first() is not None

    # Simulate process restart
    reset_token_revocation_state()

    # Prior refresh token must be rejected via DB revoked_before_ts
    stale = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": refresh1})
    assert stale.status_code == 401

    # Re-login after restart issues a token with iat > revoked_before_ts that works
    login2 = client.post(
        f"{settings.API_V1_STR}/auth/login",
        json={"email": user.email, "password": "LogoutPersist123!"},
    )
    assert login2.status_code == 200
    refresh2 = login2.json()["refresh_token"]

    reset_token_revocation_state()
    ok = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": refresh2})
    assert ok.status_code == 200


def test_password_reset_persists_revocation_across_restart(isolated_client):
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

    # Simulate process restart
    reset_token_revocation_state()

    stale_refresh = client.post(
        f"{settings.API_V1_STR}/auth/refresh",
        json={"refresh_token": old_refresh},
    )
    assert stale_refresh.status_code == 401


def test_backward_compatible_pre_migration_token_accepted_once_then_revoked(isolated_client):
    client, db = isolated_client
    user = _create_user(db)

    # Token minted without any DB session row (simulates pre-migration token)
    legacy_rt = create_refresh_token(user.id, role=user.role)
    payload = decode_token(legacy_rt)
    assert not is_refresh_token_revoked(payload["jti"], user.id, payload["iat"], db=db)

    reset_token_revocation_state()

    first = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": legacy_rt})
    assert first.status_code == 200

    reset_token_revocation_state()
    second = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": legacy_rt})
    assert second.status_code == 401


def test_concurrent_refresh_allows_only_single_winner_with_db(isolated_client):
    client, db = isolated_client
    user = _create_user(db)
    rt = create_refresh_token(user.id, role=user.role, db=db)

    def _attempt(_idx: int) -> int:
        resp = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": rt})
        return resp.status_code

    with ThreadPoolExecutor(max_workers=5) as pool:
        statuses = list(pool.map(_attempt, range(5)))

    assert statuses.count(200) == 1
    assert statuses.count(401) == 4


def test_expired_refresh_token_rejected_without_db_pollution(isolated_client):
    client, db = isolated_client
    user = _create_user(db)

    expired_jti = "expired-jti-test"
    expired_tok = jwt.encode(
        {
            "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
            "iat": (datetime.now(timezone.utc) - timedelta(days=8)).timestamp(),
            "sub": str(user.id),
            "role": user.role,
            "type": "refresh",
            "jti": expired_jti,
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )

    resp = client.post(f"{settings.API_V1_STR}/auth/refresh", json={"refresh_token": expired_tok})
    assert resp.status_code == 401
    assert db.query(RevokedRefreshToken).filter(RevokedRefreshToken.jti == expired_jti).first() is None


def test_alembic_upgrade_head_and_downgrade_rollback(tmp_path):
    db_file = tmp_path / "alembic_phase11_test.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    # Seed minimal pre-Phase-11 schema (at h8i9j0k1l2m3) because earlier SQLite-incompatible
    # ALTER FK migrations prevent running from base on SQLite.
    seed_engine = create_engine(db_url)
    try:
        with seed_engine.begin() as conn:
            conn.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY)"))
            conn.execute(text("INSERT INTO alembic_version (version_num) VALUES ('h8i9j0k1l2m3')"))
            conn.execute(
                text(
                    "CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR NOT NULL UNIQUE, "
                    "username VARCHAR NOT NULL UNIQUE, full_name VARCHAR NOT NULL, hashed_password VARCHAR NOT NULL, "
                    "role VARCHAR NOT NULL)"
                )
            )
    finally:
        seed_engine.dispose()

    cfg = Config(os.path.join(BACKEND_DIR, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND_DIR, "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    engine = create_engine(db_url)
    try:
        tables_after_up = set(inspect(engine).get_table_names())
        assert "revoked_refresh_tokens" in tables_after_up
        assert "revoked_user_sessions" in tables_after_up
    finally:
        engine.dispose()

    command.downgrade(cfg, "h8i9j0k1l2m3")
    engine = create_engine(db_url)
    try:
        tables_after_down = set(inspect(engine).get_table_names())
        assert "revoked_refresh_tokens" not in tables_after_down
        assert "revoked_user_sessions" not in tables_after_down
    finally:
        engine.dispose()

    # Re-upgrade to head cleanly
    command.upgrade(cfg, "head")
    engine = create_engine(db_url)
    try:
        tables_after_reup = set(inspect(engine).get_table_names())
        assert "revoked_refresh_tokens" in tables_after_reup
        assert "revoked_user_sessions" in tables_after_reup
    finally:
        engine.dispose()
