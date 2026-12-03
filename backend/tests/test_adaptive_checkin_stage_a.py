"""Stage A persistence and DB constraint tests for AdaptiveCheckinSession."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.core.database import Base
from app.models.user import User
from app.models.course import Course, Module
from app.models.adaptive_checkin import AdaptiveCheckinSession


@pytest.fixture()
def db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    session = Session()

    u1 = User(email="s1@test.ai", username="s1", full_name="Student One", hashed_password="x", role="student", is_active=True, is_verified=True)
    t1 = User(email="t1@test.ai", username="t1", full_name="Teacher One", hashed_password="x", role="teacher", is_active=True, is_verified=True)
    session.add_all([u1, t1])
    session.commit()

    c1 = Course(id=1, title="C1", description="d", teacher_id=t1.id)
    c2 = Course(id=2, title="C2", description="d", teacher_id=t1.id)
    session.add_all([c1, c2])
    session.commit()

    m1 = Module(id=10, course_id=1, title="M1", order=1)
    m2 = Module(id=11, course_id=1, title="M2", order=2)
    m3 = Module(id=20, course_id=2, title="M3", order=1)
    session.add_all([m1, m2, m3])
    session.commit()

    yield session
    session.close()


def test_valid_and_invalid_transitions(db):
    s = AdaptiveCheckinSession(
        session_uuid=str(uuid4()),
        student_id=1,
        course_id=1,
        module_id=10,
        status="OFFERED",
        confidence=0.80,
        evidence_summary={"signals": ["sustained_low_attention", "video_replay"]},
    )
    assert s.can_transition_to("ACCEPTED")
    assert s.can_transition_to("DISMISSED")
    assert s.can_transition_to("EXPIRED")
    assert not s.can_transition_to("COMPLETED")

    s.status = "ACCEPTED"
    assert s.can_transition_to("COMPLETED")
    assert s.can_transition_to("EXPIRED")
    assert not s.can_transition_to("DISMISSED")

    for terminal in ("DISMISSED", "COMPLETED", "EXPIRED"):
        s.status = terminal
        assert not s.can_transition_to("OFFERED")
        assert not s.can_transition_to("ACCEPTED")


def test_unique_active_offer_per_student_course_enforced_by_db(db):
    now = datetime.now(timezone.utc)
    s1 = AdaptiveCheckinSession(
        session_uuid=str(uuid4()),
        student_id=1,
        course_id=1,
        module_id=10,
        status="OFFERED",
        confidence=0.78,
        evidence_summary={"sustained_seconds": 95},
        offered_at=now,
    )
    db.add(s1)
    db.commit()

    # Concurrent active offer on same (student_id, course_id) even on different module must fail at DB level
    s_dup = AdaptiveCheckinSession(
        session_uuid=str(uuid4()),
        student_id=1,
        course_id=1,
        module_id=11,
        status="OFFERED",
        confidence=0.82,
        evidence_summary={"sustained_seconds": 95},
        offered_at=now,
    )
    db.add(s_dup)
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

    # Different course for same student IS allowed
    s_other_course = AdaptiveCheckinSession(
        session_uuid=str(uuid4()),
        student_id=1,
        course_id=2,
        module_id=20,
        status="OFFERED",
        confidence=0.79,
        evidence_summary={"sustained_seconds": 92},
        offered_at=now,
    )
    db.add(s_other_course)
    db.commit()

    # After dismissing s1, a new offer on (1, 1) IS allowed
    s1.status = "DISMISSED"
    s1.cooldown_until = now + timedelta(seconds=300)
    db.commit()

    s2 = AdaptiveCheckinSession(
        session_uuid=str(uuid4()),
        student_id=1,
        course_id=1,
        module_id=11,
        status="ACCEPTED",
        confidence=0.81,
        evidence_summary={"sustained_seconds": 100},
        offered_at=now,
    )
    db.add(s2)
    db.commit()
    assert s2.id is not None
