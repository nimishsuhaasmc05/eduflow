"""End-to-end test: 30-second AI Video creation, review, publish (Teacher) and enrollment/playback/explainer (Student)."""
import os
import sys
import uuid
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.api.deps import get_current_user
from app.core.database import Base, get_db
from app.core.security import get_password_hash
from app.models.course import Course, Module
from app.models.user import User


@pytest.fixture()
def e2e_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSession()

    other_teacher = User(
        email=f"other_tch_{uuid.uuid4().hex[:8]}@eduflow.ai",
        username=f"other_tch_{uuid.uuid4().hex[:8]}",
        full_name="Existing Teacher",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    new_teacher = User(
        email=f"new_tch_{uuid.uuid4().hex[:8]}@eduflow.ai",
        username=f"new_tch_{uuid.uuid4().hex[:8]}",
        full_name="New Teacher",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    student = User(
        email=f"stu_{uuid.uuid4().hex[:8]}@eduflow.ai",
        username=f"stu_{uuid.uuid4().hex[:8]}",
        full_name="Student Learner",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add_all([other_teacher, new_teacher, student])
    db.commit()
    db.refresh(other_teacher)
    db.refresh(new_teacher)
    db.refresh(student)

    # Seed course #1 owned by existing teacher (reproduces multi-teacher course ownership boundary)
    other_course = Course(
        title="Existing Teacher Course",
        description="Owned by another teacher",
        category="CS",
        teacher_id=other_teacher.id,
        status="published",
    )
    db.add(other_course)
    db.commit()
    db.refresh(other_course)

    active_user = {"user": new_teacher}

    def override_get_db():
        try:
            yield db
        finally:
            pass

    def override_get_current_user():
        return active_user["user"]

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_current_user

    client = TestClient(app)
    try:
        yield {
            "db": db,
            "client": client,
            "active_user": active_user,
            "other_course": other_course,
            "new_teacher": new_teacher,
            "student": student,
        }
    finally:
        app.dependency_overrides.clear()
        db.close()
        Base.metadata.drop_all(bind=engine)


def test_30s_ai_video_lifecycle_as_teacher_and_student(e2e_env):
    db = e2e_env["db"]
    client = e2e_env["client"]
    active_user = e2e_env["active_user"]
    other_course = e2e_env["other_course"]
    new_teacher = e2e_env["new_teacher"]
    student = e2e_env["student"]

    # 1. As newly registered Teacher: create a new course
    active_user["user"] = new_teacher
    course_resp = client.post(
        "/api/v1/courses",
        json={
            "title": "Introduction to Data Structures",
            "description": "Arrays, linked lists, stacks, and queues.",
            "category": "Computer Science",
            "difficulty": "Intermediate",
            "status": "published",
        },
    )
    assert course_resp.status_code == 200, course_resp.text
    teacher_course = course_resp.json()
    assert teacher_course["id"] != other_course.id
    assert teacher_course["teacher_id"] == new_teacher.id

    # 2. Verify ownership enforcement on another teacher's course (#1)
    forbidden_resp = client.post(
        "/api/v1/ai-video/create",
        json={
            "topic": "Stack Push and Pop",
            "difficulty": "Intermediate",
            "target_duration_seconds": 30,
            "course_id": other_course.id,
        },
    )
    assert forbidden_resp.status_code == 403
    assert forbidden_resp.json()["detail"] == "You do not have permission to attach AI videos to this course."

    # 3. Create a 30-second AI video on the teacher's own course (Gemini offline -> deterministic fallback)
    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        create_resp = client.post(
            "/api/v1/ai-video/create",
            json={
                "topic": "Introduction to Data Structures",
                "description": "Explain arrays, linked lists, stacks, and queues in 30 seconds.",
                "learning_objectives": [
                    "Understand linear vs non-linear structures",
                    "Compare arrays and linked lists",
                ],
                "difficulty": "Intermediate",
                "target_duration_seconds": 30,
                "course_id": teacher_course["id"],
            },
        )
    assert create_resp.status_code == 200, create_resp.text
    created = create_resp.json()
    video_id = created["video_id"]
    assert created["job_status"] == "ready_for_review"
    assert created["scenes_count"] >= 1
    assert created["total_duration_seconds"] > 0

    # 4. Teacher inspects, approves, and publishes the 30s AI video to their course
    detail_resp = client.get(f"/api/v1/ai-video/{video_id}")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["course_id"] == teacher_course["id"]
    assert detail["status"] == "ready_for_review"
    assert len(detail["scenes"]) >= 1

    review_resp = client.post(f"/api/v1/ai-video/{video_id}/review", json={"approved": True})
    assert review_resp.status_code == 200
    assert review_resp.json()["job_status"] == "approved"

    publish_resp = client.post(
        f"/api/v1/ai-video/{video_id}/publish",
        json={"course_id": teacher_course["id"]},
    )
    assert publish_resp.status_code == 200, publish_resp.text
    published = publish_resp.json()
    module_id = published["module_id"]
    assert module_id is not None

    # 5. Switch to Student: verify student cannot access teacher AI video creation/list
    active_user["user"] = student
    stu_create = client.post(
        "/api/v1/ai-video/create",
        json={"topic": "Unauthorized", "target_duration_seconds": 30, "course_id": teacher_course["id"]},
    )
    assert stu_create.status_code == 403

    stu_list = client.get("/api/v1/ai-video/my-videos")
    assert stu_list.status_code == 403

    # 6. Student enrolls in the teacher's course and accesses the published 30s AI video module
    enroll_resp = client.post(f"/api/v1/courses/{teacher_course['id']}/enroll")
    assert enroll_resp.status_code == 200, enroll_resp.text

    modules_resp = client.get(f"/api/v1/courses/{teacher_course['id']}/modules")
    assert modules_resp.status_code == 200, modules_resp.text
    modules = modules_resp.json()
    assert any(m["id"] == module_id for m in modules)

    mod_obj = db.query(Module).filter(Module.id == module_id).first()
    assert mod_obj is not None
    assert mod_obj.video_url

    # 7. Student asks the In-Video Explainer about the published 30s AI video module
    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        explainer_resp = client.post(
            "/api/v1/explainer/ask",
            json={
                "course_id": teacher_course["id"],
                "module_id": module_id,
                "video_url": mod_obj.video_url,
                "timestamp_seconds": 12.0,
                "question": "What are linear data structures?",
            },
        )
    assert explainer_resp.status_code == 200, explainer_resp.text
    exp_data = explainer_resp.json()
    assert exp_data["timestamp_seconds"] == 12.0
    assert len(exp_data["answer"]) > 0
