"""Phase 10 Workstream A — IDOR and Resource Authorization Audit regression tests.

Runs against an isolated in-memory SQLite database so existing user data is never modified.
"""
import io
import os
import sys
import uuid
from datetime import datetime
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
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import create_access_token, get_password_hash
from app.models.ai_video import AIGeneratedVideo
from app.models.course import Course, Enrollment, Module
from app.models.intervention_log import InterventionLog
from app.models.practice import AdaptivePracticeSession
from app.models.quiz import Quiz, QuizQuestion
from app.models.revision_task import AdaptiveRevisionTask
from app.models.user import User
from app.services.intervention_engine import InterventionEngine
from app.services.rate_limit import rate_limiter


@pytest.fixture(autouse=True)
def _reset_state():
    rate_limiter.reset()
    InterventionEngine._student_history.clear()
    InterventionEngine._db_loaded.clear()
    InterventionEngine._ineffective_quiz_counts.clear()
    yield
    rate_limiter.reset()
    InterventionEngine._student_history.clear()
    InterventionEngine._db_loaded.clear()
    InterventionEngine._ineffective_quiz_counts.clear()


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


def _create_course(db, *, teacher_id: int, is_premium: bool = False, title: str = "Test Course") -> Course:
    course = Course(
        title=title,
        description="Course description",
        category="Computer Science",
        difficulty="Intermediate",
        teacher_id=teacher_id,
        status="published",
        is_premium=is_premium,
    )
    db.add(course)
    db.commit()
    db.refresh(course)
    return course


# =============================================================================
# 1. AI Video IDOR & Authorization Tests
# =============================================================================
def test_ai_video_idor_and_entitlement_controls(isolated_client):
    client, db = isolated_client
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    student_enrolled = _create_user(db, role="student")
    student_unenrolled = _create_user(db, role="student")
    admin = _create_user(db, role="admin")

    course_a = _create_course(db, teacher_id=teacher_a.id, is_premium=True, title="Teacher A Premium")
    course_b = _create_course(db, teacher_id=teacher_b.id, is_premium=True, title="Teacher B Premium")

    db.add(Enrollment(student_id=student_enrolled.id, course_id=course_a.id, progress_percentage=0.0))
    db.commit()

    # Teacher A cannot attach a new AI video to Teacher B's course
    create_other_course = client.post(
        f"{settings.API_V1_STR}/ai-video/create",
        json={"topic": "Binary Search", "course_id": course_b.id},
        headers=_auth_headers(teacher_a),
    )
    assert create_other_course.status_code == 403

    # Seed an unpublished AI video owned by Teacher A
    draft_video = AIGeneratedVideo(
        teacher_id=teacher_a.id,
        title="Draft Lesson",
        topic="Recursion",
        script_text="Secret draft script",
        scenes=[{"scene_number": 1, "title": "Intro", "narration": "Hello", "duration_seconds": 15}],
        knowledge_checks=[{"question": "Q1", "options": ["A", "B"], "correct_answer": "A"}],
        status="ready_for_review",
    )
    db.add(draft_video)
    db.commit()
    db.refresh(draft_video)

    # Student and Teacher B cannot view unpublished video
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(student_enrolled)).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(teacher_b)).status_code == 403

    # Owner and admin can view unpublished video
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(teacher_a)).status_code == 200
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(admin)).status_code == 200

    # Teacher B cannot edit, regenerate, review, or publish Teacher A's video
    assert client.put(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/edit",
        json={"title": "Hijacked"},
        headers=_auth_headers(teacher_b),
    ).status_code == 403
    assert client.post(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/regenerate-scene",
        json={"scene_number": 1},
        headers=_auth_headers(teacher_b),
    ).status_code == 403
    assert client.post(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/review",
        json={"approved": True},
        headers=_auth_headers(teacher_b),
    ).status_code == 403
    assert client.post(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/publish",
        json={"course_id": course_b.id},
        headers=_auth_headers(teacher_b),
    ).status_code == 403

    # Teacher A approves and publishes to course_a
    assert client.post(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/review",
        json={"approved": True},
        headers=_auth_headers(teacher_a),
    ).status_code == 200
    assert client.post(
        f"{settings.API_V1_STR}/ai-video/{draft_video.id}/publish",
        json={"course_id": course_a.id},
        headers=_auth_headers(teacher_a),
    ).status_code == 200

    # Published video linked to premium course: unenrolled student is blocked, enrolled student succeeds
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(student_unenrolled)).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/ai-video/{draft_video.id}", headers=_auth_headers(student_enrolled)).status_code == 200


# =============================================================================
# 2. Affective Intervention Outcome IDOR Tests
# =============================================================================
def test_affective_intervention_outcome_blocks_cross_student_idor(isolated_client):
    client, db = isolated_client
    student_a = _create_user(db, role="student")
    student_b = _create_user(db, role="student")

    consent_resp = client.put(
        f"{settings.API_V1_STR}/users/me/privacy/consent",
        json={"affective_telemetry_consent": True},
        headers=_auth_headers(student_a),
    )
    assert consent_resp.status_code == 200

    # Student A triggers an intervention via telemetry
    telemetry_resp = client.post(
        f"{settings.API_V1_STR}/affective/telemetry",
        json={
            "attention": 0.2,
            "confusion": 0.4,
            "boredom": 0.3,
            "engagement": 0.2,
            "distraction": 0.85,
            "cognitive_load": 0.5,
            "learner_state": "DISTRACTED",
            "timestamp_seconds": 42.0,
        },
        headers=_auth_headers(student_a),
    )
    assert telemetry_resp.status_code == 200
    intervention_id = telemetry_resp.json()["intervention_id"]
    assert intervention_id is not None

    # Student B tries to resolve Student A's intervention -> 403
    hijack_resp = client.post(
        f"{settings.API_V1_STR}/affective/intervention-outcome",
        json={
            "intervention_id": intervention_id,
            "post_attention": 0.95,
            "post_confusion": 0.05,
            "post_state": "FOCUSED",
            "post_engagement": 0.9,
        },
        headers=_auth_headers(student_b),
    )
    assert hijack_resp.status_code == 403

    # Verify DB record was NOT modified
    log = db.query(InterventionLog).filter(InterventionLog.intervention_id == intervention_id).first()
    assert log is not None
    assert log.student_id == student_a.id
    assert log.resolved_at is None
    assert log.success is None

    # Student A can resolve their own intervention -> 200
    own_resp = client.post(
        f"{settings.API_V1_STR}/affective/intervention-outcome",
        json={
            "intervention_id": intervention_id,
            "post_attention": 0.88,
            "post_confusion": 0.1,
            "post_state": "FOCUSED",
            "post_engagement": 0.85,
        },
        headers=_auth_headers(student_a),
    )
    assert own_resp.status_code == 200
    db.refresh(log)
    assert log.resolved_at is not None


# =============================================================================
# 3. Teacher & Adaptive Class Analytics Cross-Teacher IDOR Tests
# =============================================================================
def test_teacher_and_class_analytics_cross_teacher_isolation(isolated_client):
    client, db = isolated_client
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    student = _create_user(db, role="student")

    course_a = _create_course(db, teacher_id=teacher_a.id, title="Course A")
    db.add(Enrollment(student_id=student.id, course_id=course_a.id, progress_percentage=50.0))
    db.commit()

    # Teacher B cannot access Teacher A's course analytics or student roster
    assert client.get(f"{settings.API_V1_STR}/teacher/courses/{course_a.id}/analytics", headers=_auth_headers(teacher_b)).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/teacher/courses/{course_a.id}/students", headers=_auth_headers(teacher_b)).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/teacher/students?course_id={course_a.id}", headers=_auth_headers(teacher_b)).status_code == 403
    assert client.get(f"{settings.API_V1_STR}/adaptive/class-analytics/{course_a.id}", headers=_auth_headers(teacher_b)).status_code == 403

    # Missing course returns 404
    assert client.get(f"{settings.API_V1_STR}/adaptive/class-analytics/999999", headers=_auth_headers(teacher_a)).status_code == 404

    # Teacher A succeeds
    assert client.get(f"{settings.API_V1_STR}/teacher/courses/{course_a.id}/analytics", headers=_auth_headers(teacher_a)).status_code == 200
    assert client.get(f"{settings.API_V1_STR}/adaptive/class-analytics/{course_a.id}", headers=_auth_headers(teacher_a)).status_code == 200


# =============================================================================
# 4. Adaptive Revision Tasks & Practice Session IDOR Tests
# =============================================================================
def test_adaptive_revision_and_practice_idor(isolated_client):
    client, db = isolated_client
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    student_a = _create_user(db, role="student")
    student_b = _create_user(db, role="student")

    course_a = _create_course(db, teacher_id=teacher_a.id, title="Adaptive Course A")
    db.add(Enrollment(student_id=student_a.id, course_id=course_a.id, progress_percentage=25.0))
    db.commit()

    task = AdaptiveRevisionTask(
        student_id=student_a.id,
        course_id=course_a.id,
        concept="Dynamic Programming",
        scheduled_date=datetime.utcnow(),
        priority="high",
        status="scheduled",
        sequence_number=1,
    )
    db.add(task)

    practice = AdaptivePracticeSession(
        student_id=student_a.id,
        course_id=course_a.id,
        concept="Dynamic Programming",
        difficulty="medium",
        num_questions=1,
        questions_data=[{
            "id": "q1",
            "question": "What is memoization?",
            "options": ["Caching", "Sorting", "Hashing", "Looping"],
            "correct_index": 0,
            "concept": "Dynamic Programming",
        }],
        status="pending",
    )
    db.add(practice)
    db.commit()
    db.refresh(task)
    db.refresh(practice)

    # Neither Student B nor Teacher B can mutate Student A's revision task or practice session
    for actor in (student_b, teacher_b):
        hdrs = _auth_headers(actor)
        assert client.post(f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/start", headers=hdrs).status_code == 403
        assert client.post(f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/complete", headers=hdrs).status_code == 403
        assert client.post(f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/cancel", headers=hdrs).status_code == 403
        assert client.post(
            f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/reassess",
            json={"score_percentage": 100.0},
            headers=hdrs,
        ).status_code == 403
        assert client.post(
            f"{settings.API_V1_STR}/adaptive/practice/{practice.id}/submit",
            json={"answers": [0]},
            headers=hdrs,
        ).status_code == 403

    # Teacher B cannot schedule revision or generate practice for Teacher A's course
    assert client.post(
        f"{settings.API_V1_STR}/adaptive/revision-tasks/schedule",
        json={"course_id": course_a.id, "concept": "Graphs", "student_id": student_a.id},
        headers=_auth_headers(teacher_b),
    ).status_code == 403
    assert client.post(
        f"{settings.API_V1_STR}/adaptive/practice/generate",
        json={"course_id": course_a.id, "concept": "Graphs", "student_id": student_a.id},
        headers=_auth_headers(teacher_b),
    ).status_code == 403

    # Teacher A cannot schedule revision for unenrolled Student B
    assert client.post(
        f"{settings.API_V1_STR}/adaptive/revision-tasks/schedule",
        json={"course_id": course_a.id, "concept": "Graphs", "student_id": student_b.id},
        headers=_auth_headers(teacher_a),
    ).status_code == 403

    # Student A can start and complete their own revision task and submit their own practice
    assert client.post(f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/start", headers=_auth_headers(student_a)).status_code == 200
    assert client.post(f"{settings.API_V1_STR}/adaptive/revision-tasks/{task.id}/complete", headers=_auth_headers(student_a)).status_code == 200
    assert client.post(
        f"{settings.API_V1_STR}/adaptive/practice/{practice.id}/submit",
        json={"answers": [0]},
        headers=_auth_headers(student_a),
    ).status_code == 200


# =============================================================================
# 5. Videos & Quizzes Cross-User / Entitlement IDOR Tests
# =============================================================================
def test_videos_and_quizzes_entitlement_and_ownership(isolated_client):
    client, db = isolated_client
    teacher_a = _create_user(db, role="teacher")
    teacher_b = _create_user(db, role="teacher")
    student_enrolled = _create_user(db, role="student")
    student_unenrolled = _create_user(db, role="student")

    course_a = _create_course(db, teacher_id=teacher_a.id, is_premium=True, title="Premium Course")
    mod_a = Module(
        course_id=course_a.id,
        title="Module 1",
        order=1,
        video_url="https://example.com/v.mp4",
    )
    db.add(mod_a)
    db.add(Enrollment(student_id=student_enrolled.id, course_id=course_a.id, progress_percentage=0.0))
    db.commit()
    db.refresh(mod_a)

    # Teacher B cannot upload a video to Teacher A's module even when omitting course_id
    upload_resp = client.post(
        f"{settings.API_V1_STR}/videos/upload",
        data={"module_id": str(mod_a.id)},
        files={"file": ("lesson.mp4", io.BytesIO(b"fakevideo"), "video/mp4")},
        headers=_auth_headers(teacher_b),
    )
    assert upload_resp.status_code == 403

    # Unenrolled student cannot trigger video analysis on premium module
    analyze_resp = client.post(
        f"{settings.API_V1_STR}/videos/analyze",
        json={"video_url": "https://example.com/v.mp4", "module_id": mod_a.id},
        headers=_auth_headers(student_unenrolled),
    )
    assert analyze_resp.status_code == 403

    # Quiz entitlement checks
    regular_quiz = Quiz(course_id=course_a.id, module_id=mod_a.id, title="Module Quiz", is_final_assessment=False)
    final_quiz = Quiz(course_id=course_a.id, title="Final Exam", is_final_assessment=True)
    db.add_all([regular_quiz, final_quiz])
    db.commit()
    db.refresh(regular_quiz)
    db.refresh(final_quiz)

    db.add(QuizQuestion(
        quiz_id=regular_quiz.id,
        question_text="Q1?",
        options=["A", "B", "C", "D"],
        correct_option_index=0,
        explanation="Because A is correct.",
    ))
    db.commit()

    # Unenrolled student cannot generate or submit quizzes for premium course
    assert client.post(
        f"{settings.API_V1_STR}/quizzes/generate",
        json={"topic": "Algorithms", "course_id": course_a.id, "module_id": mod_a.id},
        headers=_auth_headers(student_unenrolled),
    ).status_code == 403
    assert client.post(
        f"{settings.API_V1_STR}/quizzes/submit",
        json={"quiz_id": regular_quiz.id, "answers": [0]},
        headers=_auth_headers(student_unenrolled),
    ).status_code == 403

    # Final assessment cannot be submitted via /quizzes/submit
    assert client.post(
        f"{settings.API_V1_STR}/quizzes/submit",
        json={"quiz_id": final_quiz.id, "answers": [0]},
        headers=_auth_headers(student_enrolled),
    ).status_code == 403

    # Enrolled student can submit regular quiz
    with patch("app.services.learning_profile_service.LearningProfileService.calculate_mastery_from_quiz"):
        ok_resp = client.post(
            f"{settings.API_V1_STR}/quizzes/submit",
            json={"quiz_id": regular_quiz.id, "answers": [0]},
            headers=_auth_headers(student_enrolled),
        )
        assert ok_resp.status_code == 200
