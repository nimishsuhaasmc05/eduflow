"""Regression tests for recent engagement, 30s check-in, AI tutor, and explainer grounding fixes."""
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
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
from app.models.course import Course, Enrollment, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.learning_signals import LearningSignalEvent
from app.models.user import User
from app.schemas.affective import AffectiveFramePayload
from app.schemas.ai import VideoExplainerQuery
from app.services.adaptive_checkin_service import AdaptiveCheckinService, SUSTAINED_EVIDENCE_SECONDS
from app.services.affective_engine import AffectiveClosedLoopEngine
from app.services.ai_provider import GeminiProvider
from app.services.intervention_engine import InterventionEngine
from app.services.video_explainer_service import VideoExplainerService


@pytest.fixture()
def test_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    db = TestingSession()

    student = User(
        email=f"stu_{uuid.uuid4().hex[:8]}@eduflow.ai",
        username=f"stu_{uuid.uuid4().hex[:8]}",
        full_name="Student One",
        hashed_password=get_password_hash("Pass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    teacher = User(
        email=f"tch_{uuid.uuid4().hex[:8]}@eduflow.ai",
        username=f"tch_{uuid.uuid4().hex[:8]}",
        full_name="Teacher One",
        hashed_password=get_password_hash("Pass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    db.add_all([student, teacher])
    db.commit()
    db.refresh(student)
    db.refresh(teacher)

    course = Course(
        title="Applied Systems",
        description="Systems course",
        teacher_id=teacher.id,
        category="CS",
        status="published",
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    shared_url = "https://www.youtube.com/watch?v=sharedVid01"
    m1 = Module(
        course_id=course.id,
        title="Memory Paging",
        description="Virtual memory paging",
        video_url=shared_url,
        transcript="Virtual memory maps virtual pages to physical frames.",
        duration_minutes=10,
        order=1,
    )
    m2 = Module(
        course_id=course.id,
        title="Disk Scheduling",
        description="Disk I/O scheduling",
        video_url=shared_url,
        transcript="Elevator algorithm scans disk tracks efficiently.",
        duration_minutes=10,
        order=2,
    )
    db.add_all([m1, m2])
    db.commit()
    db.refresh(m1)
    db.refresh(m2)

    db.add(Enrollment(student_id=student.id, course_id=course.id))
    db.commit()

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = lambda: student
    client = TestClient(app)

    try:
        yield {
            "db": db,
            "client": client,
            "student": student,
            "course": course,
            "m1": m1,
            "m2": m2,
        }
    finally:
        app.dependency_overrides.clear()
        db.close()
        Base.metadata.drop_all(bind=engine)


def _reset_intervention_state(student_id: int) -> None:
    InterventionEngine._student_history.pop(student_id, None)
    InterventionEngine._db_loaded.pop(student_id, None)
    InterventionEngine._ineffective_quiz_counts.pop(student_id, None)


def test_affective_engine_preserves_low_engagement_and_triggers_micro_quiz(test_env):
    db, student, course, m1 = test_env["db"], test_env["student"], test_env["course"], test_env["m1"]
    _reset_intervention_state(student.id)

    payload = AffectiveFramePayload(
        course_id=course.id,
        module_id=m1.id,
        timestamp_seconds=10.0,
        confusion=0.10,
        distraction=0.15,
        boredom=0.10,
        attention=0.40,
        engagement=0.35,
        cognitive_load=0.20,
        learner_state="LOW_ENGAGEMENT",
    )
    res = AffectiveClosedLoopEngine.process_telemetry(db, student.id, payload)
    assert res.action_required is True
    assert res.intervention_type == "MICRO_QUIZ"

    # ENGAGED must also be preserved (not overwritten) and trigger NONE
    _reset_intervention_state(student.id)
    engaged_payload = AffectiveFramePayload(
        course_id=course.id,
        module_id=m1.id,
        timestamp_seconds=20.0,
        confusion=0.10,
        distraction=0.10,
        boredom=0.10,
        attention=0.58,
        engagement=0.58,
        cognitive_load=0.20,
        learner_state="ENGAGED",
    )
    res_eng = AffectiveClosedLoopEngine.process_telemetry(db, student.id, engaged_payload)
    assert res_eng.action_required is False
    assert res_eng.intervention_type == "NONE"


def test_adaptive_checkin_uses_30_second_threshold():
    assert SUSTAINED_EVIDENCE_SECONDS == 30.0


def test_ai_tutor_and_explainer_emit_question_asked_signals(test_env):
    db, client, student, course, m1 = (
        test_env["db"],
        test_env["client"],
        test_env["student"],
        test_env["course"],
        test_env["m1"],
    )
    assert db.query(LearningSignalEvent).filter(LearningSignalEvent.student_id == student.id).count() == 0

    with patch("app.api.v1.ai_tutor.AITutorService.generate_response", return_value={
        "answer": "Paging maps virtual pages to frames.",
        "grounding_type": "VIDEO_GROUNDED",
    }):
        r1 = client.post(
            "/api/v1/ai-tutor/query",
            json={"course_id": course.id, "module_id": m1.id, "question": "What is paging?", "current_timestamp": 42.0},
        )
        assert r1.status_code == 200

    with patch("app.api.v1.explainer.VideoExplainerService.explain_at_timestamp", return_value={
        "question": "Explain this",
        "answer": "At 00:42, the instructor explains page tables.",
        "timestamp_seconds": 42.0,
        "timestamp_label": "00:42",
    }):
        r2 = client.post(
            "/api/v1/explainer/ask",
            json={"course_id": course.id, "module_id": m1.id, "timestamp_seconds": 42.0, "question": "Explain this"},
        )
        assert r2.status_code == 200

    signals = (
        db.query(LearningSignalEvent)
        .filter(LearningSignalEvent.student_id == student.id, LearningSignalEvent.signal_type == "question_asked")
        .all()
    )
    assert len(signals) == 2


def test_explainer_isolates_modules_and_uses_lesson_knowledge_segment(test_env):
    db, student, course, m1, m2 = (
        test_env["db"],
        test_env["student"],
        test_env["course"],
        test_env["m1"],
        test_env["m2"],
    )
    # Persist VideoKnowledge ONLY for m1 (even though m2 shares the same video_url)
    vk1 = VideoKnowledge(
        course_id=course.id,
        module_id=m1.id,
        video_id="sharedVid01",
        video_url=m1.video_url,
        detected_topic="Virtual Memory Paging",
        transcript=m1.transcript,
        concepts=["Page Table", "TLB"],
        timestamps={"00:00": "Intro", "01:00": "TLB Lookup"},
        summary="Paging summary",
    )
    db.add(vk1)
    db.flush()
    seg2 = LessonKnowledgeSegment(
        video_knowledge_id=vk1.id,
        course_id=course.id,
        module_id=m2.id,
        segment_index=0,
        start_seconds=60.0,
        end_seconds=120.0,
        title="SCAN Elevator Algorithm",
        source_evidence="At 01:00 the elevator algorithm sweeps across cylinders.",
        is_timestamped=True,
    )
    db.add(seg2)
    db.commit()

    with patch("app.services.video_explainer_service.VideoKnowledgeService.get_or_create_knowledge", return_value=None) as mock_vk, patch(
        "app.services.video_explainer_service.fetch_timestamped_youtube_transcript", return_value=[]
    ), patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        res = VideoExplainerService.explain_at_timestamp(
            db,
            student.id,
            VideoExplainerQuery(
                course_id=course.id,
                module_id=m2.id,
                video_url=m2.video_url,
                timestamp_seconds=75.0,
                question="What is happening here?",
            ),
        )

    assert mock_vk.called
    assert "elevator algorithm sweeps across cylinders" in (res.grounded_transcript_segment or "")
    assert "Virtual Memory Paging" not in (res.grounded_transcript_segment or "")


def test_gemini_fallback_answer_parses_tutor_agent_headers():
    provider = GeminiProvider()
    prompt = (
        "CURRENT LESSON: Disk Scheduling (Course: Applied Systems)\n"
        "RETRIEVED LESSON CONTENT (RAG):\n"
        "- The SCAN algorithm services requests in one direction until the end.\n"
        "LESSON SUMMARY:\n"
        "Disk scheduling reduces seek time.\n"
        "STUDENT QUESTION: How does SCAN work?\n"
    )
    ans = provider._fallback_answer(prompt, "Disk Scheduling")
    assert "SCAN algorithm services requests" in ans["answer"]
    assert "Disk Scheduling" in ans["answer"]
