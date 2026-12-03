"""
Global pytest test-database isolation guard for EduFlow 2.0.

Ensures every backend test runs against an isolated temporary SQLite database
and fails fast if any test configuration attempts to connect to the protected
development PostgreSQL database.
"""
import atexit
import os
import tempfile
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

_ISOLATED_PG_URL = (os.environ.get("EDUFLOW_ISOLATED_PG_TEST_URL") or "").strip()
_TEST_DB_FILE = Path(tempfile.gettempdir()) / f"eduflow_pytest_isolated_{os.getpid()}.db"
if _ISOLATED_PG_URL and not _ISOLATED_PG_URL.rstrip("/").endswith("/eduflow"):
    _TEST_DB_URL = _ISOLATED_PG_URL
else:
    _TEST_DB_URL = f"sqlite:///{_TEST_DB_FILE.as_posix()}"

# Set env BEFORE app.core.config / app.core.database are imported
os.environ["DATABASE_URL"] = _TEST_DB_URL
os.environ["AUTO_CREATE_TABLES"] = "true"

from app.core.config import settings  # noqa: E402
import app.core.database as db_mod  # noqa: E402

_is_sqlite = _TEST_DB_URL.startswith("sqlite")
if db_mod.engine.url != _TEST_DB_URL:
    settings.DATABASE_URL = _TEST_DB_URL
    db_mod.engine.dispose()
    db_mod.engine = create_engine(
        _TEST_DB_URL,
        connect_args={"check_same_thread": False} if _is_sqlite else {},
        pool_pre_ping=True,
    )
    db_mod.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=db_mod.engine)

import app.models  # noqa: E402, F401
db_mod.Base.metadata.create_all(bind=db_mod.engine)

# Seed baseline demo users/courses into the isolated SQLite DB once for tests that expect them
try:
    from main import seed_database  # noqa: E402
    seed_database()
    from app.models.user import User  # noqa: E402
    from app.models.course import Course, Enrollment  # noqa: E402
    from app.core.security import get_password_hash  # noqa: E402

    _s = db_mod.SessionLocal()
    try:
        _stu = _s.query(User).filter(User.email == "student@eduflow.ai").first()
        _c1 = _s.query(Course).filter(Course.id == 1).first()
        if _stu and _c1:
            if not _s.query(Enrollment).filter(Enrollment.student_id == _stu.id, Enrollment.course_id == _c1.id).first():
                _s.add(Enrollment(student_id=_stu.id, course_id=_c1.id, progress_percentage=0.0))
            _fcc = _s.query(User).filter(User.email == "curriculum@freecodecamp.org").first()
            if not _fcc:
                _fcc = User(
                    email="curriculum@freecodecamp.org",
                    username="freecodecamp_curriculum",
                    full_name="freeCodeCamp Curriculum",
                    hashed_password=get_password_hash("EduFlow2026!"),
                    role="teacher",
                    is_active=True,
                    is_verified=True,
                )
                _s.add(_fcc)
                _s.flush()
            _c1.teacher_id = _fcc.id
            _s.commit()
    finally:
        _s.close()
except Exception:
    pass


def _assert_isolated_test_db() -> None:
    dialect = db_mod.engine.dialect.name.lower()
    url_str = str(db_mod.engine.url).lower()
    db_name = (db_mod.engine.url.database or "").lower()
    if dialect == "postgresql" or "postgres" in url_str:
        if not (_ISOLATED_PG_URL and db_name and db_name != "eduflow"):
            pytest.exit(
                "ABORTED: Backend tests attempted to connect to protected PostgreSQL database!",
                returncode=1,
            )


def pytest_configure(config):
    _assert_isolated_test_db()


def pytest_runtest_setup(item):
    _assert_isolated_test_db()


def _cleanup_test_db():
    try:
        db_mod.engine.dispose()
    except Exception:
        pass
    try:
        if _TEST_DB_FILE.exists():
            _TEST_DB_FILE.unlink()
    except Exception:
        pass


atexit.register(_cleanup_test_db)
