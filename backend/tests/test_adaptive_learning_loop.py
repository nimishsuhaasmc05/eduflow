"""Tests for adaptive learning loop: support actions, timestamp grounding, isolation, fallback, and outcomes."""
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.api.deps import get_current_user
from app.core.database import Base, get_db
from app.core.security import get_password_hash
from app.models.adaptive_checkin import AdaptiveCheckinSession
from app.models.course import (
    ActivityEvent,
    Course,
    Enrollment,
    LessonKnowledgeSegment,
    Module,
    VideoKnowledge,
)
from app.models.learning_signals import ComprehensionFeedback, LearningSignalEvent
from app.models.user import User
from app.services.adaptive_checkin_service import (
    VALID_SUPPORT_ACTIONS,
    AdaptiveCheckinService,
)
from app.services.agents.content_agent import ContentAgent


@pytest.fixture()
def loop_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()

    teacher = User(
        email="teacher_loop@example.com",
        username="teacher_loop",
        hashed_password=get_password_hash("pw"),
        full_name="Teacher Loop",
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    student = User(
        email="student_loop@example.com",
        username="student_loop",
        hashed_password=get_password_hash("pw"),
        full_name="Student Loop",
        role="student",
        is_active=True,
        is_verified=True,
    )
    other_student = User(
        email="other_loop@example.com",
        username="other_loop",
        hashed_password=get_password_hash("pw"),
        full_name="Other Student",
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add_all([teacher, student, other_student])
    db.commit()
    db.refresh(teacher)
    db.refresh(student)
    db.refresh(other_student)

    c1 = Course(title="Algorithms 101", description="DSA", teacher_id=teacher.id)
    c2 = Course(title="Databases 201", description="SQL & Indexing", teacher_id=teacher.id)
    db.add_all([c1, c2])
    db.commit()
    db.refresh(c1)
    db.refresh(c2)

    m1 = Module(
        course_id=c1.id,
        title="Binary Search",
        description="Searching sorted arrays.",
        order=1,
        transcript=(
            "[00:00] Sorted Array Basics: Binary search requires a sorted array and checks the middle index. "
            "[01:00] Halving Interval: If target is smaller, narrow to the left half. "
            "[03:00] Future B-Tree Balancing: B-trees generalize binary search for disk pages."
        ),
    )
    m2 = Module(
        course_id=c1.id,
        title="Graph Traversal",
        description="BFS and DFS.",
        order=2,
        transcript="",
    )
    m_other_course = Module(
        course_id=c2.id,
        title="B-Tree Indexes",
        description="Database index pages.",
        order=1,
        transcript="[00:00] Clustered index leaf nodes store row data.",
    )
    db.add_all([m1, m2, m_other_course])
    db.commit()
    db.refresh(m1)
    db.refresh(m2)
    db.refresh(m_other_course)

    vk1 = VideoKnowledge(
        course_id=c1.id,
        module_id=m1.id,
        video_url="https://example.com/binary-search",
        topic="Binary Search",
        detected_topic="Binary Search",
        subject="Computer Science",
        summary="Halving a sorted array.",
        concepts=["Sorted Array", "Left Half", "Future B-Tree Balancing"],
        definitions={"Binary Search": "Halves the search space in a sorted array."},
        important_points=[
            "Binary search requires a sorted array.",
            "Future B-Tree Balancing is used in databases.",
        ],
        timestamps={"Sorted Array Basics": 0, "Halving Interval": 60, "Future B-Tree Balancing": 180},
    )
    vk_c2 = VideoKnowledge(
        course_id=c2.id,
        module_id=m_other_course.id,
        video_url="https://example.com/btree",
        topic="B-Tree Indexes",
        detected_topic="B-Tree Indexes",
        subject="Databases",
        summary="Disk-based indexing.",
        concepts=["Clustered Index"],
        definitions={"Clustered Index": "Stores table rows in leaf order."},
        important_points=["Clustered index leaf nodes store row data."],
        timestamps={"Clustered Index": 0},
    )
    db.add_all([vk1, vk_c2])
    db.commit()
    db.refresh(vk1)

    seg0 = LessonKnowledgeSegment(
        video_knowledge_id=vk1.id,
        course_id=c1.id,
        module_id=m1.id,
        segment_index=0,
        start_seconds=0.0,
        end_seconds=59.0,
        title="Sorted Array Basics",
        concepts=["Sorted Array", "Middle Index"],
        important_points=["Binary search requires a sorted array and checks the middle index."],
        terminology={"Middle Index": "The midpoint (low + high) // 2 checked at each step."},
        source_evidence="Binary search requires a sorted array and checks the middle index.",
        is_timestamped=True,
    )
    seg1 = LessonKnowledgeSegment(
        video_knowledge_id=vk1.id,
        course_id=c1.id,
        module_id=m1.id,
        segment_index=1,
        start_seconds=60.0,
        end_seconds=179.0,
        title="Halving Interval",
        concepts=["Left Half"],
        important_points=["If target is smaller, narrow to the left half."],
        terminology={"Left Half": "Subarray indices below the middle index."},
        source_evidence="If target is smaller, narrow to the left half.",
        is_timestamped=True,
    )
    seg2_future = LessonKnowledgeSegment(
        video_knowledge_id=vk1.id,
        course_id=c1.id,
        module_id=m1.id,
        segment_index=2,
        start_seconds=180.0,
        end_seconds=300.0,
        title="Future B-Tree Balancing",
        concepts=["Disk Page Splitting"],
        important_points=["B-trees generalize binary search for disk pages."],
        terminology={"Disk Page Splitting": "Splitting a full B-tree node."},
        source_evidence="B-trees generalize binary search for disk pages.",
        is_timestamped=True,
    )
    db.add_all([seg0, seg1, seg2_future])
    db.add(Enrollment(student_id=student.id, course_id=c1.id, progress_percentage=40.0, is_completed=False))
    db.commit()

    AdaptiveCheckinService.reset_accumulators()

    yield {
        "db": db,
        "SessionLocal": SessionLocal,
        "teacher": teacher,
        "student": student,
        "other_student": other_student,
        "c1": c1,
        "c2": c2,
        "m1": m1,
        "m2": m2,
        "m_other_course": m_other_course,
    }

    app.dependency_overrides.clear()
    db.close()


def _create_completed_session(db, student_id: int, course_id: int, module_id: int, playback_pos: float = 90.0):
    now = datetime.now(timezone.utc)
    # Persist >= 2 independent server-side signals
    db.add(LearningSignalEvent(student_id=student_id, course_id=course_id, module_id=module_id, signal_type="video_replay", created_at=now - timedelta(seconds=20)))
    db.add(LearningSignalEvent(student_id=student_id, course_id=course_id, module_id=module_id, signal_type="video_replay", created_at=now - timedelta(seconds=10)))
    db.add(ComprehensionFeedback(student_id=student_id, course_id=course_id, module_id=module_id, feedback_type="confused", created_at=now - timedelta(seconds=5)))
    db.commit()

    payload = {
        "course_id": course_id,
        "module_id": module_id,
        "playback_position_seconds": playback_pos,
        "video_duration_seconds": 300.0,
    }
    for offset in [0, 15, 32]:
        res = AdaptiveCheckinService.evaluate(db, student_id, payload, now=now + timedelta(seconds=offset))
    assert res["eligible"] is True
    session_id = res["session_id"]

    AdaptiveCheckinService.respond(db, student_id, session_id, "accept", now=now + timedelta(seconds=65))
    comp = AdaptiveCheckinService.complete(db, student_id, session_id, [0, 1, 0], now=now + timedelta(seconds=70))
    return session_id, comp


def test_evaluate_and_complete_metadata_and_jump_back(loop_env):
    db = loop_env["db"]
    student = loop_env["student"]
    c1 = loop_env["c1"]
    m1 = loop_env["m1"]

    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        session_id, comp = _create_completed_session(db, student.id, c1.id, m1.id, playback_pos=90.0)

    sess = db.query(AdaptiveCheckinSession).filter(AdaptiveCheckinSession.session_uuid == session_id).first()
    assert sess.evidence_summary["playback_position_seconds"] == 90.0
    assert sess.evidence_summary["video_duration_seconds"] == 300.0
    assert comp["next_action_details"]["jump_back_timestamp_seconds"] == 60.0
    assert comp["formal_assessment_impact"] is False
    assert comp["mastery_impact"] is False


def test_all_six_support_actions_and_future_segment_exclusion(loop_env):
    db = loop_env["db"]
    student = loop_env["student"]
    c1 = loop_env["c1"]
    m1 = loop_env["m1"]

    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        session_id, _ = _create_completed_session(db, student.id, c1.id, m1.id, playback_pos=90.0)
        sess = db.query(AdaptiveCheckinSession).filter(AdaptiveCheckinSession.session_uuid == session_id).first()
        q1_text = sess.questions_json[0]["question"].strip().lower()

        for action_id in VALID_SUPPORT_ACTIONS:
            res = AdaptiveCheckinService.generate_support_content(
                db=db,
                student_id=student.id,
                session_uuid=session_id,
                action_id=action_id,
                playback_position_seconds=90.0,
            )
            assert res["action_id"] == action_id
            assert res["formal_assessment_impact"] is False
            assert res["mastery_impact"] is False

            tg = res["transcript_grounded"]
            assert tg["has_grounded_content"] is True
            assert tg["grounding_mode"] == "timestamped_segments"
            titles_used = [s["title"] for s in tg["segments_used"]]
            assert "Sorted Array Basics" in titles_used
            assert "Halving Interval" in titles_used
            assert "Future B-Tree Balancing" not in titles_used

            ai = res["ai_elaboration"]
            assert ai["used_ai"] is False
            assert ai["limitation_note"] is None
            assert ai["content"]
            assert "Future B-Tree Balancing" not in ai["content"]
            assert "Disk Page Splitting" not in ai["content"]

            if action_id == "break_into_steps":
                assert 3 <= len(ai["steps"]) <= 4
            if action_id == "practice_question":
                pq = ai["practice_question"]
                assert pq is not None
                assert len(pq["options"]) == 4
                assert 0 <= pq["correct_index"] < 4
                assert pq["explanation"]
                assert pq["question"].strip().lower() != q1_text


def test_content_agent_cross_module_and_timestamp_isolation(loop_env):
    db = loop_env["db"]
    c1 = loop_env["c1"]
    m1 = loop_env["m1"]
    m2 = loop_env["m2"]

    # 1. Cross-module isolation: m2 has NO VideoKnowledge; must NOT leak m1's VideoKnowledge!
    m2_content = ContentAgent.get_grounded_content(
        db=db,
        course_id=c1.id,
        module_id=m2.id,
        video_url=None,
        title=m2.title,
        description=m2.description,
        current_timestamp=30.0,
    )
    assert m2_content["topic"] == "Graph Traversal"
    assert "Sorted Array" not in m2_content["concepts"]
    assert "Binary Search" not in m2_content["definitions"]

    # 2. Timestamp-aware grounding on m1 at t=90s: future segment (180s) must be excluded!
    m1_content = ContentAgent.get_grounded_content(
        db=db,
        course_id=c1.id,
        module_id=m1.id,
        video_url=m1.video_url,
        title=m1.title,
        description=m1.description,
        current_timestamp=90.0,
    )
    assert "Sorted Array" in m1_content["concepts"]
    assert "Left Half" in m1_content["concepts"]
    assert "Disk Page Splitting" not in m1_content["concepts"]
    assert "Future B-Tree Balancing" not in m1_content["timestamps"]
    assert "Sorted Array Basics" in m1_content["timestamps"]
    assert "Halving Interval" in m1_content["timestamps"]
    assert "B-trees generalize binary search" not in (m1_content["active_timestamp_transcript"] or "")
    assert "Middle Index" in m1_content["definitions"]
    assert "Disk Page Splitting" not in m1_content["definitions"]


def test_gemini_failure_fallback_and_missing_transcript_limitation_note(loop_env):
    db = loop_env["db"]
    student = loop_env["student"]
    c1 = loop_env["c1"]
    m1 = loop_env["m1"]
    m2 = loop_env["m2"]

    # 1. Gemini raises an error -> falls back cleanly to deterministic synthesis
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = RuntimeError("429 quota exceeded")
    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(mock_client, "key_1")), \
         patch("app.core.gemini_key_manager.GeminiKeyManager.report_error") as mock_report:
        session_id, _ = _create_completed_session(db, student.id, c1.id, m1.id, playback_pos=90.0)
        res = AdaptiveCheckinService.generate_support_content(
            db=db, student_id=student.id, session_uuid=session_id, action_id="explain_differently"
        )
        assert res["ai_elaboration"]["used_ai"] is False
        assert res["ai_elaboration"]["content"]
        assert mock_report.called

    # 2. Missing transcript/segments on m2 -> limitation_note is clearly set
    AdaptiveCheckinService.reset_accumulators()
    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        session_m2, _ = _create_completed_session(db, student.id, c1.id, m2.id, playback_pos=15.0)
        res_m2 = AdaptiveCheckinService.generate_support_content(
            db=db, student_id=student.id, session_uuid=session_m2, action_id="summarize_section"
        )
        assert res_m2["transcript_grounded"]["has_grounded_content"] is False
        assert res_m2["ai_elaboration"]["limitation_note"] is not None
        assert "No transcript" in res_m2["ai_elaboration"]["limitation_note"]


def test_action_outcome_idempotency_and_api_endpoints(loop_env):
    db = loop_env["db"]
    SessionLocal = loop_env["SessionLocal"]
    student = loop_env["student"]
    teacher = loop_env["teacher"]
    other_student = loop_env["other_student"]
    c1 = loop_env["c1"]
    m1 = loop_env["m1"]

    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        session_id, _ = _create_completed_session(db, student.id, c1.id, m1.id, playback_pos=90.0)

    def override_db():
        s = SessionLocal()
        try:
            yield s
        finally:
            s.close()

    current_actor = {"user": student}
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = lambda: current_actor["user"]
    client = TestClient(app)

    # Student calls /support
    with patch("app.core.gemini_key_manager.GeminiKeyManager.get_client_and_id", return_value=(None, None)):
        r_sup = client.post(
            f"/api/v1/adaptive/interventions/{session_id}/support",
            json={"action_id": "show_example", "playback_position_seconds": 90.0},
        )
    assert r_sup.status_code == 200
    assert r_sup.json()["action_id"] == "show_example"

    # Student records completed -> creates 1 ActivityEvent
    r_out1 = client.post(
        f"/api/v1/adaptive/interventions/{session_id}/action-outcome",
        json={"action_id": "show_example", "outcome": "completed"},
    )
    assert r_out1.status_code == 200
    d1 = r_out1.json()
    assert d1["outcome"] == "completed"
    assert d1["duplicate_prevented"] is False
    assert d1["activity_logged"] is True
    assert d1["formal_assessment_impact"] is False
    assert d1["mastery_impact"] is False

    # Repeat completed -> idempotent, duplicate_prevented=True, no second ActivityEvent
    r_out2 = client.post(
        f"/api/v1/adaptive/interventions/{session_id}/action-outcome",
        json={"action_id": "show_example", "outcome": "completed"},
    )
    assert r_out2.status_code == 200
    d2 = r_out2.json()
    assert d2["duplicate_prevented"] is True
    assert d2["activity_logged"] is False

    events = (
        db.query(ActivityEvent)
        .filter(
            ActivityEvent.student_id == student.id,
            ActivityEvent.event_type == "ADAPTIVE_SUPPORT_COMPLETED",
        )
        .all()
    )
    assert len(events) == 1

    # Dismissed outcome works and logs no ActivityEvent
    r_dis = client.post(
        f"/api/v1/adaptive/interventions/{session_id}/action-outcome",
        json={"action_id": "explain_differently", "outcome": "dismissed"},
    )
    assert r_dis.status_code == 200
    assert r_dis.json()["outcome"] == "dismissed"
    assert r_dis.json()["activity_logged"] is False

    # Teacher blocked (403)
    current_actor["user"] = teacher
    assert client.post(f"/api/v1/adaptive/interventions/{session_id}/support", json={}).status_code == 403
    assert client.post(
        f"/api/v1/adaptive/interventions/{session_id}/action-outcome",
        json={"action_id": "show_example", "outcome": "completed"},
    ).status_code == 403

    # Other student blocked (403)
    current_actor["user"] = other_student
    assert client.post(f"/api/v1/adaptive/interventions/{session_id}/support", json={}).status_code == 403
    assert client.post(
        f"/api/v1/adaptive/interventions/{session_id}/action-outcome",
        json={"action_id": "show_example", "outcome": "completed"},
    ).status_code == 403
