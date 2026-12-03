"""Regression tests for /api/v1/admin/system GeminiKeyManager status reporting."""
import json
import os
import sys
import uuid
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token, get_password_hash  # noqa: E402
from app.models.user import User  # noqa: E402


@pytest.fixture()
def admin_headers():
    db = SessionLocal()
    try:
        uid = uuid.uuid4().hex[:8]
        admin = User(
            email=f"admin_gem_{uid}@eduflow.ai",
            username=f"admin_gem_{uid}",
            full_name="Admin Gemini Status",
            hashed_password=get_password_hash("AdminPass123!"),
            role="admin",
            is_active=True,
            is_verified=True,
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)
        token = create_access_token(admin.id, role=admin.role)
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


@pytest.fixture()
def student_headers():
    db = SessionLocal()
    try:
        uid = uuid.uuid4().hex[:8]
        student = User(
            email=f"stu_gem_{uid}@eduflow.ai",
            username=f"stu_gem_{uid}",
            full_name="Student Gemini Status",
            hashed_password=get_password_hash("StudentPass123!"),
            role="student",
            is_active=True,
            is_verified=True,
        )
        db.add(student)
        db.commit()
        db.refresh(student)
        token = create_access_token(student.id, role=student.role)
        return {"Authorization": f"Bearer {token}"}
    finally:
        db.close()


def test_admin_system_gemini_configured_and_active(admin_headers):
    client = TestClient(app)
    fake_summary = [
        {"key_id": "key_1", "display": "AIzaSyAB...", "status": "ACTIVE", "available_in": 0.0}
    ]
    with patch("app.core.gemini_key_manager.GeminiKeyManager.status_summary", return_value=fake_summary):
        resp = client.get(f"{settings.API_V1_STR}/admin/system", headers=admin_headers)

    assert resp.status_code == 200, resp.text
    ai_tutor = resp.json()["services"]["ai_tutor"]
    assert ai_tutor["status"] == "ONLINE"
    assert ai_tutor["configured"] is True
    assert ai_tutor["active_keys"] == 1
    assert ai_tutor["total_keys"] == 1

    serialized = json.dumps(resp.json())
    assert "AIzaSy" not in serialized
    assert "key_1" not in serialized


def test_admin_system_gemini_unconfigured_is_unavailable(admin_headers):
    client = TestClient(app)
    with patch("app.core.gemini_key_manager.GeminiKeyManager.status_summary", return_value=[]):
        resp = client.get(f"{settings.API_V1_STR}/admin/system", headers=admin_headers)

    assert resp.status_code == 200, resp.text
    ai_tutor = resp.json()["services"]["ai_tutor"]
    assert ai_tutor["status"] == "UNAVAILABLE"
    assert ai_tutor["configured"] is False
    assert ai_tutor["active_keys"] == 0
    assert ai_tutor["total_keys"] == 0


def test_admin_system_gemini_all_exhausted_or_failed_is_unavailable(admin_headers):
    client = TestClient(app)
    fake_summary = [
        {"key_id": "key_1", "display": "AIzaSy11...", "status": "RATE_LIMITED", "available_in": 45.0},
        {"key_id": "key_2", "display": "AIzaSy22...", "status": "FAILED", "available_in": 0.0},
    ]
    with patch("app.core.gemini_key_manager.GeminiKeyManager.status_summary", return_value=fake_summary):
        resp = client.get(f"{settings.API_V1_STR}/admin/system", headers=admin_headers)

    assert resp.status_code == 200, resp.text
    ai_tutor = resp.json()["services"]["ai_tutor"]
    assert ai_tutor["status"] == "UNAVAILABLE"
    assert ai_tutor["configured"] is True
    assert ai_tutor["active_keys"] == 0
    assert ai_tutor["total_keys"] == 2


def test_admin_system_gemini_error_reports_unknown_without_leaking_secret(admin_headers):
    client = TestClient(app)
    with patch(
        "app.core.gemini_key_manager.GeminiKeyManager.status_summary",
        side_effect=RuntimeError("secret_key_AIzaSyShouldNotLeak"),
    ):
        resp = client.get(f"{settings.API_V1_STR}/admin/system", headers=admin_headers)

    assert resp.status_code == 200, resp.text
    ai_tutor = resp.json()["services"]["ai_tutor"]
    assert ai_tutor["status"] == "UNKNOWN"
    assert ai_tutor["configured"] is None
    assert ai_tutor["active_keys"] is None
    assert ai_tutor["total_keys"] is None
    assert "AIzaSyShouldNotLeak" not in json.dumps(resp.json())


def test_admin_system_requires_admin_role(student_headers):
    client = TestClient(app)
    resp = client.get(f"{settings.API_V1_STR}/admin/system", headers=student_headers)
    assert resp.status_code == 403
