"""Targeted tests for Phase 7 Workstream D — Live Classes & Zoom/WebRTC (T-06)."""
import io
import json
import os
import sys
import uuid
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash
from app.models.course import Course, Enrollment
from app.models.live_class import ClassEvent, LiveClass, LiveClassParticipant
from app.models.user import User
from app.services.zoom_service import ZoomService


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


def test_zoom_service_honest_unconfigured_state(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")

    with patch.dict(os.environ, {"ZOOM_ACCOUNT_ID": "", "ZOOM_CLIENT_ID": "", "ZOOM_CLIENT_SECRET": ""}, clear=False):
        assert ZoomService.is_zoom_configured() is False
        status_info = ZoomService.get_zoom_status()
        assert status_info["configured"] is False
        assert status_info["available"] is False
        assert status_info["mode"] == "webrtc"

        meeting = ZoomService.create_zoom_meeting("Linear Algebra")
        assert meeting["available"] is False
        assert meeting["mode"] == "webrtc"
        assert meeting["provider"] == "NATIVE_WEBRTC"
        assert meeting["zoom_meeting_id"] is None
        assert meeting["zoom_join_url"] is None
        assert meeting["zoom_start_url"] is None

        cap_resp = client.get(
            f"{settings.API_V1_STR}/live-classes/capabilities",
            headers=_auth_headers(teacher),
        )
        assert cap_resp.status_code == 200
        cap = cap_resp.json()
        assert cap["default_mode"] == "webrtc"
        assert cap["webrtc"]["available"] is True
        assert cap["zoom"]["configured"] is False


def test_create_live_class_webrtc_default_and_zoom_unavailable_rejected(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    with patch.dict(os.environ, {"ZOOM_ACCOUNT_ID": "", "ZOOM_CLIENT_ID": "", "ZOOM_CLIENT_SECRET": ""}, clear=False):
        # Student cannot create
        forbidden = client.post(
            f"{settings.API_V1_STR}/live-classes",
            json={"title": "Unauthorized Class", "start_now": True},
            headers=_auth_headers(student),
        )
        assert forbidden.status_code == 403

        # Default / explicit WebRTC mode succeeds without fake Zoom URLs
        resp = client.post(
            f"{settings.API_V1_STR}/live-classes",
            json={"title": "Neural Networks Live", "mode": "webrtc", "start_now": True},
            headers=_auth_headers(teacher),
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["mode"] == "webrtc"
        assert data["zoom_available"] is False
        assert data["zoom_join_url"] is None
        assert data["zoom_meeting_id"] is None
        assert data["status"] == "LIVE"

        # Explicit Zoom mode fails honestly when unconfigured
        zoom_resp = client.post(
            f"{settings.API_V1_STR}/live-classes",
            json={"title": "Zoom Attempt", "mode": "zoom", "start_now": True},
            headers=_auth_headers(teacher),
        )
        assert zoom_resp.status_code == 400
        assert "Zoom" in zoom_resp.json()["detail"]


def test_create_live_class_zoom_mode_when_configured(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")

    fake_meeting = {
        "id": 9988776655,
        "password": "654321",
        "join_url": "https://zoom.us/j/9988776655?pwd=real",
        "start_url": "https://zoom.us/s/9988776655?zak=real",
        "topic": "Real Zoom Lecture",
    }
    mock_resp = MagicMock()
    mock_resp.__enter__.return_value = io.BytesIO(json.dumps(fake_meeting).encode("utf-8"))
    mock_resp.__exit__.return_value = False

    with (
        patch.dict(
            os.environ,
            {
                "ZOOM_ACCOUNT_ID": "acct_real_123",
                "ZOOM_CLIENT_ID": "client_real_123",
                "ZOOM_CLIENT_SECRET": "secret_real_123",
            },
            clear=False,
        ),
        patch.object(ZoomService, "_fetch_s2s_access_token", return_value="real_s2s_token"),
        patch("app.services.zoom_service.urllib.request.urlopen", return_value=mock_resp),
    ):
        resp = client.post(
            f"{settings.API_V1_STR}/live-classes",
            json={"title": "Real Zoom Lecture", "mode": "zoom", "start_now": True},
            headers=_auth_headers(teacher),
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["mode"] == "zoom"
        assert data["zoom_available"] is True
        assert data["zoom_meeting_id"] == "9988776655"
        assert data["zoom_join_url"] == "https://zoom.us/j/9988776655?pwd=real"


def test_live_class_join_attendance_disconnect_and_rejoin(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    enrolled_student = _create_user(db, role="student")
    outsider_student = _create_user(db, role="student")
    admin_user = _create_user(db, role="admin")

    course = Course(
        title="Affective Computing",
        description="Course for live class entitlement test",
        teacher_id=teacher.id,
        is_premium=True,
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    db.add(Enrollment(student_id=enrolled_student.id, course_id=course.id))
    db.commit()

    create_resp = client.post(
        f"{settings.API_V1_STR}/live-classes",
        json={"title": "Week 1 Live", "course_id": course.id, "mode": "webrtc", "start_now": True},
        headers=_auth_headers(teacher),
    )
    assert create_resp.status_code == 200
    lc_data = create_resp.json()
    class_id = lc_data["id"]

    # Unenrolled student blocked
    outsider_val = client.post(
        f"{settings.API_V1_STR}/live-classes/validate-join",
        json={"token_or_code": lc_data["join_token"]},
        headers=_auth_headers(outsider_student),
    )
    assert outsider_val.status_code == 200
    assert outsider_val.json()["valid"] is False

    # Admin blocked from student participant join
    admin_join = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/join",
        headers=_auth_headers(admin_user),
    )
    assert admin_join.status_code == 403

    # Enrolled student validates & joins
    val_resp = client.post(
        f"{settings.API_V1_STR}/live-classes/validate-join",
        json={"token_or_code": lc_data["class_code"]},
        headers=_auth_headers(enrolled_student),
    )
    assert val_resp.status_code == 200
    assert val_resp.json()["valid"] is True
    assert val_resp.json()["mode"] == "webrtc"

    join_resp = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/join",
        headers=_auth_headers(enrolled_student),
    )
    assert join_resp.status_code == 200
    assert join_resp.json()["connection_status"] == "CONNECTED"

    # Active participant count == 1
    get_resp = client.get(f"{settings.API_V1_STR}/live-classes/{class_id}", headers=_auth_headers(teacher))
    assert get_resp.json()["active_participants_count"] == 1

    # Leave updates DB attendance & sets DISCONNECTED
    leave_resp = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/leave",
        headers=_auth_headers(enrolled_student),
    )
    assert leave_resp.status_code == 200
    assert leave_resp.json()["connection_status"] == "DISCONNECTED"

    participant = db.query(LiveClassParticipant).filter(
        LiveClassParticipant.class_id == class_id,
        LiveClassParticipant.student_id == enrolled_student.id,
    ).first()
    assert participant is not None
    assert participant.connection_status == "DISCONNECTED"
    assert participant.left_at is not None
    assert participant.attendance_duration_seconds >= 0.0

    leave_event = db.query(ClassEvent).filter(
        ClassEvent.class_id == class_id,
        ClassEvent.student_id == enrolled_student.id,
        ClassEvent.event_type == "LEAVE",
    ).first()
    assert leave_event is not None

    # Rejoin restores CONNECTED
    rejoin_resp = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/join",
        headers=_auth_headers(enrolled_student),
    )
    assert rejoin_resp.status_code == 200
    db.refresh(participant)
    assert participant.connection_status == "CONNECTED"
    assert participant.left_at is None


def test_websocket_disconnect_and_teacher_end_session_lifecycle(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    create_resp = client.post(
        f"{settings.API_V1_STR}/live-classes",
        json={"title": "Lifecycle WS Class", "mode": "webrtc", "start_now": True},
        headers=_auth_headers(teacher),
    )
    assert create_resp.status_code == 200
    lc_data = create_resp.json()
    class_id = lc_data["id"]
    join_token = lc_data["join_token"]

    student_token = create_access_token(student.id, role="student")

    # Student connects via WS with JWT -> marked CONNECTED, then disconnects -> marked DISCONNECTED
    with client.websocket_connect(f"{settings.API_V1_STR}/live-classes/ws/{join_token}?token={student_token}") as ws_st:
        joined_msg = ws_st.receive_json()
        assert joined_msg["type"] == "PARTICIPANT_JOINED"

        p = db.query(LiveClassParticipant).filter(
            LiveClassParticipant.class_id == class_id,
            LiveClassParticipant.student_id == student.id,
        ).first()
        assert p is not None
        assert p.connection_status == "CONNECTED"

    db.expire_all()
    p_after_ws_close = db.query(LiveClassParticipant).filter(
        LiveClassParticipant.class_id == class_id,
        LiveClassParticipant.student_id == student.id,
    ).first()
    assert p_after_ws_close.connection_status == "DISCONNECTED"
    assert p_after_ws_close.left_at is not None

    # Reconnect student WS and verify teacher /end broadcasts CLASS_ENDED and updates DB state
    with client.websocket_connect(f"{settings.API_V1_STR}/live-classes/ws/{join_token}?token={student_token}") as ws_st2:
        _ = ws_st2.receive_json()  # PARTICIPANT_JOINED

        end_resp = client.post(
            f"{settings.API_V1_STR}/live-classes/{class_id}/end",
            headers=_auth_headers(teacher),
        )
        assert end_resp.status_code == 200, end_resp.text
        assert end_resp.json()["status"] == "ENDED"

        ended_msg = ws_st2.receive_json()
        assert ended_msg["type"] == "CLASS_ENDED"
        assert ended_msg["payload"]["class_id"] == class_id

    db.expire_all()
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    assert lc.status == "ENDED"
    assert lc.ended_at is not None

    p_final = db.query(LiveClassParticipant).filter(
        LiveClassParticipant.class_id == class_id,
        LiveClassParticipant.student_id == student.id,
    ).first()
    assert p_final.connection_status == "DISCONNECTED"
    assert p_final.left_at is not None

    # Joining or validating ended class is rejected
    val_ended = client.post(
        f"{settings.API_V1_STR}/live-classes/validate-join",
        json={"token_or_code": join_token},
        headers=_auth_headers(student),
    )
    assert val_ended.status_code == 200
    assert val_ended.json()["valid"] is False

    join_ended = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/join",
        headers=_auth_headers(student),
    )
    assert join_ended.status_code == 400


def test_student_cannot_access_or_end_class_via_report_endpoint(isolated_client):
    client, db = isolated_client
    teacher = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    create_res = client.post(
        f"{settings.API_V1_STR}/live-classes",
        json={"title": "Report Auth Guard", "mode": "webrtc", "start_now": True},
        headers=_auth_headers(teacher),
    )
    assert create_res.status_code == 200
    class_id = create_res.json()["id"]

    # Student must be rejected with 403 and must not terminate the live class
    stu_rpt = client.get(
        f"{settings.API_V1_STR}/live-classes/{class_id}/report",
        headers=_auth_headers(student),
    )
    assert stu_rpt.status_code == 403
    lc = db.query(LiveClass).filter(LiveClass.id == class_id).first()
    assert lc.status != "ENDED"

    # Host teacher gets 404 before class ends (GET must not silently terminate)
    tch_rpt_early = client.get(
        f"{settings.API_V1_STR}/live-classes/{class_id}/report",
        headers=_auth_headers(teacher),
    )
    assert tch_rpt_early.status_code == 404

    # After ending, host teacher gets 200
    end_res = client.post(
        f"{settings.API_V1_STR}/live-classes/{class_id}/end",
        headers=_auth_headers(teacher),
    )
    assert end_res.status_code == 200
    tch_rpt = client.get(
        f"{settings.API_V1_STR}/live-classes/{class_id}/report",
        headers=_auth_headers(teacher),
    )
    assert tch_rpt.status_code == 200
    assert tch_rpt.json()["class_id"] == class_id
