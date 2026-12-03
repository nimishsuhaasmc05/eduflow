"""Regression tests for course/module entitlement in submit_attention_activity."""
import os
import sys
import uuid

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import create_access_token, get_password_hash  # noqa: E402
from app.models.course import ActivityEvent, Course, Enrollment, Module  # noqa: E402
from app.models.user import User  # noqa: E402


@pytest.fixture()
def entitlement_data():
    db = SessionLocal()
    try:
        uid = uuid.uuid4().hex[:8]
        teacher = User(
            email=f"teach_qe_{uid}@eduflow.ai",
            username=f"teach_qe_{uid}",
            full_name="Teacher QE",
            hashed_password=get_password_hash("Pass123!"),
            role="teacher",
            is_active=True,
            is_verified=True,
        )
        enrolled_student = User(
            email=f"enrolled_qe_{uid}@eduflow.ai",
            username=f"enrolled_qe_{uid}",
            full_name="Enrolled Student QE",
            hashed_password=get_password_hash("Pass123!"),
            role="student",
            is_active=True,
            is_verified=True,
            total_xp=100,
        )
        outsider_student = User(
            email=f"outsider_qe_{uid}@eduflow.ai",
            username=f"outsider_qe_{uid}",
            full_name="Outsider Student QE",
            hashed_password=get_password_hash("Pass123!"),
            role="student",
            is_active=True,
            is_verified=True,
            total_xp=100,
        )
        admin = User(
            email=f"admin_qe_{uid}@eduflow.ai",
            username=f"admin_qe_{uid}",
            full_name="Admin QE",
            hashed_password=get_password_hash("Pass123!"),
            role="admin",
            is_active=True,
            is_verified=True,
        )
        db.add_all([teacher, enrolled_student, outsider_student, admin])
        db.flush()

        course = Course(
            title=f"Premium Course {uid}",
            description="Entitlement test course",
            teacher_id=teacher.id,
            status="published",
            is_premium=True,
        )
        db.add(course)
        db.flush()

        module = Module(
            course_id=course.id,
            title=f"Premium Module {uid}",
            description="Entitlement test module",
            order=1,
        )
        db.add(module)
        db.flush()

        enrollment = Enrollment(
            student_id=enrolled_student.id,
            course_id=course.id,
            progress_percentage=0.0,
        )
        db.add(enrollment)
        db.commit()

        return {
            "teacher_id": teacher.id,
            "enrolled_id": enrolled_student.id,
            "outsider_id": outsider_student.id,
            "admin_id": admin.id,
            "course_id": course.id,
            "module_id": module.id,
            "teacher_headers": {"Authorization": f"Bearer {create_access_token(teacher.id, role='teacher')}"},
            "enrolled_headers": {"Authorization": f"Bearer {create_access_token(enrolled_student.id, role='student')}"},
            "outsider_headers": {"Authorization": f"Bearer {create_access_token(outsider_student.id, role='student')}"},
            "admin_headers": {"Authorization": f"Bearer {create_access_token(admin.id, role='admin')}"},
        }
    finally:
        db.close()


def test_unenrolled_student_rejected_for_course_id_without_xp_or_activity_write(entitlement_data):
    client = TestClient(app)
    resp = client.post(
        f"{settings.API_V1_STR}/quizzes/attention-activity/submit",
        headers=entitlement_data["outsider_headers"],
        json={
            "activity_id": "act-course-deny",
            "activity_type": "micro_quiz",
            "completed": True,
            "time_spent_seconds": 25.0,
            "course_id": entitlement_data["course_id"],
        },
    )
    assert resp.status_code == 403

    db = SessionLocal()
    try:
        outsider = db.query(User).filter(User.id == entitlement_data["outsider_id"]).first()
        assert outsider.total_xp == 100
        events = (
            db.query(ActivityEvent)
            .filter(
                ActivityEvent.student_id == entitlement_data["outsider_id"],
                ActivityEvent.event_type == "ATTENTION_ACTIVITY_COMPLETED",
            )
            .all()
        )
        assert len(events) == 0
    finally:
        db.close()


def test_unenrolled_student_rejected_for_module_id_without_xp_or_activity_write(entitlement_data):
    client = TestClient(app)
    resp = client.post(
        f"{settings.API_V1_STR}/quizzes/attention-activity/submit",
        headers=entitlement_data["outsider_headers"],
        json={
            "activity_id": "act-module-deny",
            "activity_type": "micro_quiz",
            "completed": True,
            "time_spent_seconds": 20.0,
            "module_id": entitlement_data["module_id"],
        },
    )
    assert resp.status_code == 403

    db = SessionLocal()
    try:
        outsider = db.query(User).filter(User.id == entitlement_data["outsider_id"]).first()
        assert outsider.total_xp == 100
        events = (
            db.query(ActivityEvent)
            .filter(
                ActivityEvent.student_id == entitlement_data["outsider_id"],
                ActivityEvent.event_type == "ATTENTION_ACTIVITY_COMPLETED",
            )
            .all()
        )
        assert len(events) == 0
    finally:
        db.close()


def test_enrolled_student_allowed_for_course_and_module(entitlement_data):
    client = TestClient(app)
    resp = client.post(
        f"{settings.API_V1_STR}/quizzes/attention-activity/submit",
        headers=entitlement_data["enrolled_headers"],
        json={
            "activity_id": "act-enrolled-ok",
            "activity_type": "focus_sprint",
            "completed": True,
            "time_spent_seconds": 30.0,
            "course_id": entitlement_data["course_id"],
            "module_id": entitlement_data["module_id"],
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["xp_earned"] == 30

    db = SessionLocal()
    try:
        enrolled = db.query(User).filter(User.id == entitlement_data["enrolled_id"]).first()
        assert enrolled.total_xp == 130
        events = (
            db.query(ActivityEvent)
            .filter(
                ActivityEvent.student_id == entitlement_data["enrolled_id"],
                ActivityEvent.event_type == "ATTENTION_ACTIVITY_COMPLETED",
            )
            .all()
        )
        assert len(events) == 1
    finally:
        db.close()


def test_teacher_and_admin_allowed_for_course_attention_activity(entitlement_data):
    client = TestClient(app)
    for hdr_key in ("teacher_headers", "admin_headers"):
        resp = client.post(
            f"{settings.API_V1_STR}/quizzes/attention-activity/submit",
            headers=entitlement_data[hdr_key],
            json={
                "activity_id": f"act-{hdr_key}",
                "activity_type": "micro_quiz",
                "completed": False,
                "time_spent_seconds": 15.0,
                "course_id": entitlement_data["course_id"],
            },
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["xp_earned"] == 10


def test_student_allowed_without_course_or_module_id(entitlement_data):
    client = TestClient(app)
    resp = client.post(
        f"{settings.API_V1_STR}/quizzes/attention-activity/submit",
        headers=entitlement_data["outsider_headers"],
        json={
            "activity_id": "act-standalone",
            "activity_type": "focus_sprint",
            "completed": True,
            "time_spent_seconds": 18.0,
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["xp_earned"] == 30
