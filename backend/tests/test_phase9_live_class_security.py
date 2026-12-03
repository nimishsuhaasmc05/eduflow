"""Targeted security & authorization tests for Phase 9 Workstream C — Live-Class Authorization & WebSocket Security."""
import os
import sys
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from starlette.websockets import WebSocketDisconnect

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash
from app.models.course import Course, Enrollment
from app.models.live_class import LiveClass, LiveClassParticipant
from app.models.user import User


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


def _seed_live_class_scenario(db):
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    admin = _create_user(db, role="admin")
    enrolled_student = _create_user(db, role="student")
    outsider_student = _create_user(db, role="student")

    # Note: is_premium=False intentionally to verify course_id enrollment is still enforced for live classes
    course_a = Course(
        title="Course A",
        description="Owned by Teacher A",
        teacher_id=teacher_a.id,
        is_premium=False,
    )
    course_b = Course(
        title="Course B",
        description="Owned by Teacher B",
        teacher_id=teacher_b.id,
        is_premium=True,
    )
    db.add_all([course_a, course_b])
    db.commit()
    db.refresh(course_a)
    db.refresh(course_b)

    db.add(Enrollment(student_id=enrolled_student.id, course_id=course_a.id))
    db.commit()

    lc_a = LiveClass(
        title="Teacher A Course Class",
        teacher_id=teacher_a.id,
        course_id=course_a.id,
        class_code="AAA111A",
        join_token="token_a_" + uuid.uuid4().hex[:8],
        status="LIVE",
        zoom_join_url="https://zoom.us/j/secret_a",
        zoom_meeting_id="111",
    )
    lc_b = LiveClass(
        title="Teacher B Private Class",
        teacher_id=teacher_b.id,
        course_id=course_b.id,
        class_code="BBB222B",
        join_token="token_b_" + uuid.uuid4().hex[:8],
        status="LIVE",
        zoom_join_url="https://zoom.us/j/secret_b",
        zoom_meeting_id="222",
    )
    lc_open = LiveClass(
        title="Open General Lecture",
        teacher_id=teacher_a.id,
        course_id=None,
        class_code="OPN333C",
        join_token="token_open_" + uuid.uuid4().hex[:8],
        status="LIVE",
    )
    db.add_all([lc_a, lc_b, lc_open])
    db.commit()
    for lc in (lc_a, lc_b, lc_open):
        db.refresh(lc)

    return {
        "teacher_a": teacher_a,
        "teacher_b": teacher_b,
        "admin": admin,
        "enrolled_student": enrolled_student,
        "outsider_student": outsider_student,
        "course_a": course_a,
        "course_b": course_b,
        "lc_a": lc_a,
        "lc_b": lc_b,
        "lc_open": lc_open,
    }


def test_list_and_get_live_classes_filter_by_role_and_enrollment(isolated_client):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)

    # Unauthenticated -> 401
    assert client.get(f"{settings.API_V1_STR}/live-classes").status_code == 401

    # Admin sees all 3 classes
    admin_list = client.get(f"{settings.API_V1_STR}/live-classes", headers=_auth_headers(s["admin"]))
    assert admin_list.status_code == 200
    assert {c["id"] for c in admin_list.json()} == {s["lc_a"].id, s["lc_b"].id, s["lc_open"].id}

    # Teacher A sees only Teacher A's classes (lc_a, lc_open), not lc_b
    ta_list = client.get(f"{settings.API_V1_STR}/live-classes", headers=_auth_headers(s["teacher_a"]))
    assert ta_list.status_code == 200
    assert {c["id"] for c in ta_list.json()} == {s["lc_a"].id, s["lc_open"].id}

    # Teacher B sees only lc_b
    tb_list = client.get(f"{settings.API_V1_STR}/live-classes", headers=_auth_headers(s["teacher_b"]))
    assert tb_list.status_code == 200
    assert {c["id"] for c in tb_list.json()} == {s["lc_b"].id}

    # Enrolled student sees lc_a (enrolled) + lc_open (no course_id), NOT lc_b
    st_list = client.get(f"{settings.API_V1_STR}/live-classes", headers=_auth_headers(s["enrolled_student"]))
    assert st_list.status_code == 200
    assert {c["id"] for c in st_list.json()} == {s["lc_a"].id, s["lc_open"].id}

    # Outsider student sees ONLY lc_open; neither lc_a nor lc_b (nor their join_token/zoom_join_url) is exposed
    out_list = client.get(f"{settings.API_V1_STR}/live-classes", headers=_auth_headers(s["outsider_student"]))
    assert out_list.status_code == 200
    assert [c["id"] for c in out_list.json()] == [s["lc_open"].id]

    # GET /{class_id} boundaries
    assert client.get(f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}", headers=_auth_headers(s["teacher_b"])).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}", headers=_auth_headers(s["outsider_student"])).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}", headers=_auth_headers(s["enrolled_student"])).status_code == 200
    assert client.get(f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}", headers=_auth_headers(s["admin"])).status_code == 200


def test_join_and_validate_join_enforce_course_enrollment(isolated_client):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)

    # Outsider student cannot join lc_a (even though course_a has is_premium=False)
    out_join = client.post(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/join",
        headers=_auth_headers(s["outsider_student"]),
    )
    assert out_join.status_code == 403

    out_val = client.post(
        f"{settings.API_V1_STR}/live-classes/validate-join",
        json={"token_or_code": s["lc_a"].join_token},
        headers=_auth_headers(s["outsider_student"]),
    )
    assert out_val.status_code == 200
    assert out_val.json()["valid"] is False
    assert out_val.json().get("join_token") is None
    assert out_val.json().get("zoom_join_url") is None

    # Non-owner teacher cannot join or validate another teacher's class
    tb_join = client.post(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/join",
        headers=_auth_headers(s["teacher_b"]),
    )
    assert tb_join.status_code == 403

    tb_val = client.get(
        f"{settings.API_V1_STR}/live-classes/join/{s['lc_a'].class_code}",
        headers=_auth_headers(s["teacher_b"]),
    )
    assert tb_val.status_code == 200
    assert tb_val.json()["valid"] is False

    # Enrolled student can join lc_a, and any student can join open class lc_open
    ok_join = client.post(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/join",
        headers=_auth_headers(s["enrolled_student"]),
    )
    assert ok_join.status_code == 200
    assert ok_join.json()["connection_status"] == "CONNECTED"

    open_join = client.post(
        f"{settings.API_V1_STR}/live-classes/{s['lc_open'].id}/join",
        headers=_auth_headers(s["outsider_student"]),
    )
    assert open_join.status_code == 200


def test_participants_endpoint_authorization_and_pii_minimization(isolated_client):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)

    # Enrolled student joins lc_a
    assert client.post(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/join",
        headers=_auth_headers(s["enrolled_student"]),
    ).status_code == 200

    # Outsider student & non-owner teacher -> 403
    assert client.get(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/participants",
        headers=_auth_headers(s["outsider_student"]),
    ).status_code == 403
    assert client.get(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/participants",
        headers=_auth_headers(s["teacher_b"]),
    ).status_code == 403

    # Enrolled student -> 200, email omitted (PII minimized)
    stu_resp = client.get(
        f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/participants",
        headers=_auth_headers(s["enrolled_student"]),
    )
    assert stu_resp.status_code == 200
    assert len(stu_resp.json()) == 1
    assert "email" not in stu_resp.json()[0]

    # Host teacher & admin -> 200, email included
    for privileged in (s["teacher_a"], s["admin"]):
        priv_resp = client.get(
            f"{settings.API_V1_STR}/live-classes/{s['lc_a'].id}/participants",
            headers=_auth_headers(privileged),
        )
        assert priv_resp.status_code == 200
        assert priv_resp.json()[0]["email"] == s["enrolled_student"].email


def test_teacher_analytics_ask_ai_export_csv_and_lifecycle_boundaries(isolated_client):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)
    cid = s["lc_a"].id

    # Enrolled student and non-owner teacher blocked (403) on analytics, ask-ai, export-csv, start, end, quiz/launch
    for unauthorized in (s["enrolled_student"], s["outsider_student"], s["teacher_b"]):
        hdrs = _auth_headers(unauthorized)
        assert client.get(f"{settings.API_V1_STR}/live-classes/{cid}/analytics", headers=hdrs).status_code == 403
        assert client.post(
            f"{settings.API_V1_STR}/live-classes/{cid}/ask-ai",
            json={"class_id": cid, "question": "Who is confused?"},
            headers=hdrs,
        ).status_code == 403
        assert client.get(f"{settings.API_V1_STR}/live-classes/{cid}/export-csv", headers=hdrs).status_code == 403
        assert client.post(f"{settings.API_V1_STR}/live-classes/{cid}/start", headers=hdrs).status_code == 403
        assert client.post(f"{settings.API_V1_STR}/live-classes/{cid}/end", headers=hdrs).status_code == 403
        assert client.post(
            f"{settings.API_V1_STR}/live-classes/{cid}/quiz/launch",
            json={"topic": "AI", "num_questions": 2},
            headers=hdrs,
        ).status_code == 403

    # Host teacher & admin allowed (200)
    for authorized in (s["teacher_a"], s["admin"]):
        hdrs = _auth_headers(authorized)
        assert client.get(f"{settings.API_V1_STR}/live-classes/{cid}/analytics", headers=hdrs).status_code == 200
        assert client.post(
            f"{settings.API_V1_STR}/live-classes/{cid}/ask-ai",
            json={"class_id": cid, "question": "Summarize engagement"},
            headers=hdrs,
        ).status_code == 200
        csv_resp = client.get(f"{settings.API_V1_STR}/live-classes/{cid}/export-csv", headers=hdrs)
        assert csv_resp.status_code == 200
        assert "text/csv" in csv_resp.headers["content-type"]

    # Host teacher can end class (200)
    assert client.post(
        f"{settings.API_V1_STR}/live-classes/{cid}/end",
        headers=_auth_headers(s["teacher_a"]),
    ).status_code == 200


def test_individual_student_report_authorization(isolated_client):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)
    cid = s["lc_a"].id
    target_id = s["enrolled_student"].id

    # Self, host teacher, admin -> 200
    for allowed in (s["enrolled_student"], s["teacher_a"], s["admin"]):
        resp = client.get(
            f"{settings.API_V1_STR}/live-classes/{cid}/student-report/{target_id}",
            headers=_auth_headers(allowed),
        )
        assert resp.status_code == 200
        assert resp.json()["student_id"] == target_id

    # Another student & non-owner teacher -> 403
    for denied in (s["outsider_student"], s["teacher_b"]):
        resp = client.get(
            f"{settings.API_V1_STR}/live-classes/{cid}/student-report/{target_id}",
            headers=_auth_headers(denied),
        )
        assert resp.status_code == 403


@pytest.mark.parametrize(
    "ws_path_template",
    [
        f"{settings.API_V1_STR}/live-classes/ws/{{room}}",
        f"{settings.API_V1_STR}/live-classes/ws/class/{{room}}",
        "/ws/class/{room}",
    ],
)
def test_websocket_rejects_unauthenticated_and_unauthorized_before_connect(isolated_client, ws_path_template):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)
    room = s["lc_a"].join_token
    base_ws = ws_path_template.format(room=room)

    expired_token = create_access_token(
        s["enrolled_student"].id,
        role="student",
        expires_delta=timedelta(minutes=-5),
    )

    # Unauthenticated / invalid / expired tokens must be closed with 4001 before connect
    for bad_qs in ["", "?token=", "?token=not-a-jwt", f"?token={expired_token}"]:
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with client.websocket_connect(f"{base_ws}{bad_qs}"):
                pass
        assert exc_info.value.code == 4001

    # Unenrolled student and non-owner teacher must be closed with 4003 before connect
    for denied_user in (s["outsider_student"], s["teacher_b"]):
        tok = create_access_token(denied_user.id, role=denied_user.role)
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with client.websocket_connect(f"{base_ws}?token={tok}"):
                pass
        assert exc_info.value.code == 4003

    # Verify outsider_student was NOT recorded as a participant
    p_outsider = (
        db.query(LiveClassParticipant)
        .filter(
            LiveClassParticipant.class_id == s["lc_a"].id,
            LiveClassParticipant.student_id == s["outsider_student"].id,
        )
        .first()
    )
    assert p_outsider is None


@pytest.mark.parametrize(
    "ws_path_template",
    [
        f"{settings.API_V1_STR}/live-classes/ws/{{room}}",
        "/ws/class/{room}",
    ],
)
def test_websocket_allows_enrolled_student_and_preserves_disconnect_cleanup(isolated_client, ws_path_template):
    client, db = isolated_client
    s = _seed_live_class_scenario(db)
    room = s["lc_a"].join_token
    base_ws = ws_path_template.format(room=room)
    student_token = create_access_token(s["enrolled_student"].id, role="student")

    with client.websocket_connect(f"{base_ws}?token={student_token}") as ws:
        joined_msg = ws.receive_json()
        assert joined_msg["type"] == "PARTICIPANT_JOINED"
        assert joined_msg["payload"]["student_id"] == s["enrolled_student"].id

        p = (
            db.query(LiveClassParticipant)
            .filter(
                LiveClassParticipant.class_id == s["lc_a"].id,
                LiveClassParticipant.student_id == s["enrolled_student"].id,
            )
            .first()
        )
        assert p is not None
        assert p.connection_status == "CONNECTED"

    db.expire_all()
    p_after = (
        db.query(LiveClassParticipant)
        .filter(
            LiveClassParticipant.class_id == s["lc_a"].id,
            LiveClassParticipant.student_id == s["enrolled_student"].id,
        )
        .first()
    )
    assert p_after is not None
    assert p_after.connection_status == "DISCONNECTED"
    assert p_after.left_at is not None
    assert p_after.attendance_duration_seconds >= 0.0
