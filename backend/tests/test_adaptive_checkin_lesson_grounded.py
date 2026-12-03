"""Tests for intelligent, behaviour-aware, lesson-grounded adaptive check-ins."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.course import Course, Enrollment, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.learning_signals import ComprehensionFeedback, LearningSignalEvent
from app.models.user import User
from app.services.adaptive_checkin_service import (
    CHECKIN_QUESTION_COUNT,
    COOLDOWN_SECONDS,
    MAX_EVIDENCE_GAP_SECONDS,
    MAX_STEP_SECONDS,
    PROVISIONAL_CONFIDENCE_THRESHOLD,
    SUSTAINED_EVIDENCE_SECONDS,
    AdaptiveCheckinService,
)


def _setup_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()

    teacher = User(
        email="teacher_lg@example.com",
        username="teacher_lg",
        hashed_password="x",
        full_name="Teacher",
        role="teacher",
        is_verified=True,
    )
    student = User(
        email="student_lg@example.com",
        username="student_lg",
        hashed_password="x",
        full_name="Student",
        role="student",
        is_verified=True,
    )
    db.add_all([teacher, student])
    db.commit()
    db.refresh(teacher)
    db.refresh(student)

    course = Course(
        title="Algorithms 101",
        description="Core data structures and sorting.",
        teacher_id=teacher.id,
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    module = Module(
        course_id=course.id,
        title="Binary Search",
        description="Dividing a sorted array in half each step.",
        transcript=(
            "[00:00] Binary search requires a sorted array and checks the middle element. "
            "[01:00] If target is smaller, we search the left half. "
            "[03:00] Advanced suffix arrays and B-tree balancing extend beyond basic binary search."
        ),
    )
    module_empty = Module(
        course_id=course.id,
        title="Graph Basics",
        description="",
        transcript="",
    )
    db.add_all([module, module_empty])
    db.commit()
    db.refresh(module)
    db.refresh(module_empty)

    vk = VideoKnowledge(
        course_id=course.id,
        module_id=module.id,
        video_url="https://example.com/binary-search",
        topic="Binary Search",
        detected_topic="Binary Search",
        subject="Computer Science",
        summary="Halving sorted search space.",
        concepts=["Sorted Array", "Middle Element"],
        definitions={"Binary Search": "Halves the search interval in a sorted array."},
        important_points=["Binary search requires a sorted array."],
        timestamps={"Sorted Array Intro": 10, "Left Half Step": 60, "Advanced Suffix Arrays": 180},
    )
    db.add(vk)
    db.add(Enrollment(student_id=student.id, course_id=course.id))
    db.commit()
    return db, student, course, module, module_empty


def _seed_qualifying_signals(db, student_id, course_id, module_id, now, replays=2, confused=1, questions=0):
    for i in range(replays):
        db.add(
            LearningSignalEvent(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                signal_type="video_replay",
                created_at=now - timedelta(seconds=30 - i * 5),
            )
        )
    for i in range(confused):
        db.add(
            ComprehensionFeedback(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                feedback_type="confused",
                created_at=now - timedelta(seconds=20 - i * 5),
            )
        )
    for i in range(questions):
        db.add(
            LearningSignalEvent(
                student_id=student_id,
                course_id=course_id,
                module_id=module_id,
                signal_type="question_asked",
                created_at=now - timedelta(seconds=15 - i * 3),
            )
        )
    db.commit()


def _qualify_60s(db, student_id, course_id, module_id, base_payload, t0):
    res = None
    for step in range(5):
        res = AdaptiveCheckinService.evaluate(
            db,
            student_id,
            base_payload,
            now=t0 + timedelta(seconds=step * 15),
        )
    return res


def test_preserves_safety_thresholds_and_rejects_webcam_only():
    assert SUSTAINED_EVIDENCE_SECONDS == 60.0
    assert COOLDOWN_SECONDS == 300
    assert PROVISIONAL_CONFIDENCE_THRESHOLD == 0.75
    assert CHECKIN_QUESTION_COUNT == 3
    assert MAX_STEP_SECONDS == 15.0
    assert MAX_EVIDENCE_GAP_SECONDS == 45.0

    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module, _ = _setup_db()
    t0 = datetime.now(timezone.utc)
    # Webcam low attention alone with 0 DB signals must NEVER qualify
    res = _qualify_60s(
        db,
        student.id,
        course.id,
        module.id,
        {"course_id": course.id, "module_id": module.id, "webcam_available": True, "attention": 0.1},
        t0,
    )
    assert res["eligible"] is False
    assert res["reason"] == "insufficient_evidence"


def test_behaviour_aware_categories_and_three_question_structure():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module, _ = _setup_db()
    t0 = datetime.now(timezone.utc)
    _seed_qualifying_signals(db, student.id, course.id, module.id, t0, replays=2, confused=1)

    for cat in ("possible_boredom", "possible_distraction", "possible_confusion", "possible_frustration"):
        b = AdaptiveCheckinService._derive_behaviour_estimate(2, 1, 0, 0.3, {"behaviour_estimate": cat})
        assert b["category"] == cat
        qs = AdaptiveCheckinService._build_grounded_questions(
            db, course, module, student_id=student.id, behaviour=b, playback_position_seconds=75.0
        )
        assert len(qs) == 3
        assert [q["question_type"] for q in qs] == ["understanding_check", "difficulty_check", "preferred_support"]
        assert qs[0]["is_graded"] is True
        assert qs[1]["is_graded"] is False
        assert qs[2]["is_graded"] is False
        assert len({q["question"] for q in qs}) == 3


def test_playback_position_excludes_unreached_content_and_rejects_hallucinations():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module, module_empty = _setup_db()

    ctx = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module, playback_position_seconds=75.0, video_duration_seconds=240.0
    )
    assert "Advanced Suffix Arrays" in ctx["unreached_sections"]
    assert "Advanced Suffix Arrays" not in ctx["reached_sections"]
    assert "suffix arrays" not in ctx["reached_transcript"].lower()

    # Reject question referencing unreached section or hallucinated unrelated content
    assert (
        AdaptiveCheckinService._is_question_grounded(
            "How do Advanced Suffix Arrays work?",
            "Advanced Suffix Arrays explanation",
            "Binary Search",
            "Algorithms 101",
            ctx["context_text"],
            ctx["unreached_sections"],
        )
        is False
    )
    assert (
        AdaptiveCheckinService._is_question_grounded(
            "What is photosynthesis in plants?",
            "Chlorophyll absorbs sunlight.",
            "Binary Search",
            "Algorithms 101",
            ctx["context_text"],
            ctx["unreached_sections"],
        )
        is False
    )

    # Mock QuizAgent returning hallucinated unreached question -> safe fallback must be used
    with patch(
        "app.services.adaptive_checkin_service.QuizAgent.generate_adaptive_quiz",
        return_value={
            "questions": [
                {
                    "question": "Explain Advanced Suffix Arrays in detail.",
                    "options": ["A", "B", "C", "D"],
                    "correct_index": 0,
                    "explanation": "Advanced Suffix Arrays.",
                }
            ]
        },
    ):
        qs = AdaptiveCheckinService._build_grounded_questions(
            db, course, module, student_id=student.id, playback_position_seconds=75.0
        )
        assert len(qs) == 3
        assert "suffix arrays" not in qs[0]["question"].lower()
        assert "binary search" in qs[0]["question"].lower()

    # Missing transcript/knowledge -> safe fallback grounded in module title
    qs_empty = AdaptiveCheckinService._build_grounded_questions(
        db, course, module_empty, student_id=student.id
    )
    assert len(qs_empty) == 3
    assert "graph basics" in qs_empty[0]["question"].lower()


def test_skipped_questions_and_post_response_adaptation():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module, _ = _setup_db()
    t0 = datetime.now(timezone.utc)
    _seed_qualifying_signals(db, student.id, course.id, module.id, t0, replays=2, confused=1)

    offer = _qualify_60s(
        db,
        student.id,
        course.id,
        module.id,
        {
            "course_id": course.id,
            "module_id": module.id,
            "webcam_available": False,
            "playback_position_seconds": 75.0,
            "video_duration_seconds": 240.0,
        },
        t0,
    )
    assert offer["eligible"] is True
    sid = offer["session_id"]

    acc = AdaptiveCheckinService.respond(db, student.id, sid, "accept", now=t0 + timedelta(seconds=65))
    assert len(acc["questions"]) == 3
    assert all(q["allow_skip"] is True for q in acc["questions"])

    # Skip Q1 (understanding_check), answer Q2=2, Q3=0 ("Show a practical example")
    comp = AdaptiveCheckinService.complete(
        db, student.id, sid, [None, 2, 0], now=t0 + timedelta(seconds=80)
    )
    assert comp["status"] == "COMPLETED"
    assert comp["skipped_count"] == 1
    assert comp["score_percentage"] is None
    assert comp["formal_assessment_impact"] is False
    assert comp["mastery_impact"] is False
    assert comp["feedback"][0]["skipped"] is True
    assert comp["recommended_next_action"] == "show_example"
    assert comp["next_action_details"]["non_punitive"] is True


def _seed_timestamped_segments(db, course_id, module_id):
    vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == module_id).first()
    if vk is None:
        vk = VideoKnowledge(
            course_id=course_id,
            module_id=module_id,
            video_url=f"https://example.com/mod-{module_id}",
            topic="Segment Module",
            detected_topic="Segment Module",
            is_timestamped=True,
        )
        db.add(vk)
        db.commit()
        db.refresh(vk)

    seg0 = LessonKnowledgeSegment(
        video_knowledge_id=vk.id,
        course_id=course_id,
        module_id=module_id,
        segment_index=0,
        start_seconds=10.0,
        end_seconds=50.0,
        title="Sorted Array Precondition",
        concepts=["Sorted Array", "Middle Index"],
        important_points=["Binary search requires a sorted array before halving."],
        terminology={"Midpoint": "The center index checked in each binary search step."},
        source_evidence="At 00:10, binary search checks the middle index of a sorted array.",
        is_timestamped=True,
    )
    seg1 = LessonKnowledgeSegment(
        video_knowledge_id=vk.id,
        course_id=course_id,
        module_id=module_id,
        segment_index=1,
        start_seconds=60.0,
        end_seconds=110.0,
        title="Left Half Elimination",
        concepts=["Left Half", "Upper Bound"],
        important_points=["When target is smaller than middle, discard the right half."],
        terminology={"Upper Bound": "The highest candidate index remaining."},
        source_evidence="At 01:00, if target is smaller, move the upper bound to search the left half.",
        is_timestamped=True,
    )
    seg2 = LessonKnowledgeSegment(
        video_knowledge_id=vk.id,
        course_id=course_id,
        module_id=module_id,
        segment_index=2,
        start_seconds=180.0,
        end_seconds=240.0,
        title="Red-Black Tree Rotations",
        concepts=["Red-Black Tree", "AVL Balance"],
        important_points=["Self-balancing trees perform rotations in O(log n)."],
        terminology={"AVL Balance": "Height difference constraint in balanced trees."},
        source_evidence="At 03:00, Red-Black Tree rotations rebalance nodes after insertion.",
        is_timestamped=True,
    )
    db.add_all([seg0, seg1, seg2])
    db.commit()
    return [seg0, seg1, seg2]


def test_timestamped_lesson_knowledge_segments_and_source_evidence():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module, _ = _setup_db()
    _seed_timestamped_segments(db, course.id, module.id)

    ctx = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module, playback_position_seconds=75.0, video_duration_seconds=240.0
    )
    assert ctx["grounding_mode"] == "timestamped_segments"
    assert ctx["reached_sections"] == ["Sorted Array Precondition", "Left Half Elimination"]
    assert ctx["unreached_sections"] == ["Red-Black Tree Rotations"]
    assert "Sorted Array" in ctx["concepts"]
    assert "Left Half" in ctx["concepts"]
    assert "Red-Black Tree" not in ctx["concepts"]
    assert "AVL Balance" not in ctx["terminology"]
    assert "Red-Black Tree rotations" not in ctx["source_evidence"]

    qs = AdaptiveCheckinService._build_grounded_questions(
        db, course, module, student_id=student.id, playback_position_seconds=75.0
    )
    assert len(qs) == 3
    assert qs[0]["question_type"] == "understanding_check"
    assert qs[0]["grounding_mode"] == "timestamped_segments"
    assert qs[0]["source_evidence"]
    assert "Red-Black Tree" not in qs[0]["question"]
    assert "Red-Black Tree" not in qs[0]["source_evidence"]

    # Playback position just before first segment (start_seconds=10 <= 6+5): only segment 0 included
    ctx_early = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module, playback_position_seconds=6.0, video_duration_seconds=240.0
    )
    assert ctx_early["grounding_mode"] == "timestamped_segments"
    assert ctx_early["reached_sections"] == ["Sorted Array Precondition"]
    assert "Left Half Elimination" in ctx_early["unreached_sections"]
    assert "Red-Black Tree Rotations" in ctx_early["unreached_sections"]

    # Playback position well before first segment (start_seconds=10 > 2+5): no segments exposed
    ctx_too_early = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module, playback_position_seconds=2.0, video_duration_seconds=240.0
    )
    assert ctx_too_early["grounding_mode"] == "timestamped_segments"
    assert ctx_too_early["reached_sections"] == []
    assert len(ctx_too_early["unreached_sections"]) == 3


def test_multiple_modules_never_leak_segments_across_modules():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, module_a, module_b = _setup_db()
    _seed_timestamped_segments(db, course.id, module_a.id)

    vk_b = VideoKnowledge(
        course_id=course.id,
        module_id=module_b.id,
        video_url="https://example.com/graph-basics",
        topic="Graph Basics",
        detected_topic="Graph Basics",
        is_timestamped=True,
    )
    db.add(vk_b)
    db.commit()
    db.refresh(vk_b)

    seg_b = LessonKnowledgeSegment(
        video_knowledge_id=vk_b.id,
        course_id=course.id,
        module_id=module_b.id,
        segment_index=0,
        start_seconds=5.0,
        end_seconds=45.0,
        title="Adjacency List Representation",
        concepts=["Adjacency List", "Vertices"],
        important_points=["Graphs store neighbors per vertex in an adjacency list."],
        terminology={"Vertex": "A node in a graph."},
        source_evidence="At 00:05, each vertex in an adjacency list stores its connected edges.",
        is_timestamped=True,
    )
    db.add(seg_b)
    db.commit()

    ctx_b = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module_b, playback_position_seconds=30.0
    )
    assert ctx_b["grounding_mode"] == "timestamped_segments"
    assert ctx_b["reached_sections"] == ["Adjacency List Representation"]
    assert "Sorted Array" not in ctx_b["concepts"]
    assert "Left Half" not in ctx_b["concepts"]
    assert "Sorted Array Precondition" not in ctx_b["reached_sections"]

    qs_b = AdaptiveCheckinService._build_grounded_questions(
        db, course, module_b, student_id=student.id, playback_position_seconds=30.0
    )
    assert "adjacency list" in qs_b[0]["source_evidence"].lower()
    assert "binary search" not in qs_b[0]["source_evidence"].lower()


def test_untimestamped_segment_fallback_mode():
    AdaptiveCheckinService.reset_accumulators()
    db, student, course, _, module_b = _setup_db()

    vk_b = VideoKnowledge(
        course_id=course.id,
        module_id=module_b.id,
        video_url="https://example.com/graph-untimestamped",
        topic="Graph Traversal",
        detected_topic="Graph Traversal",
        is_timestamped=False,
    )
    db.add(vk_b)
    db.commit()
    db.refresh(vk_b)

    seg_untimestamped = LessonKnowledgeSegment(
        video_knowledge_id=vk_b.id,
        course_id=course.id,
        module_id=module_b.id,
        segment_index=0,
        start_seconds=None,
        end_seconds=None,
        title="Breadth-First Traversal",
        concepts=["Queue", "Level Order"],
        important_points=["BFS explores neighbors level by level using a queue."],
        terminology={"Queue": "FIFO data structure used in BFS."},
        source_evidence="BFS visits all nodes at distance d before nodes at distance d+1.",
        is_timestamped=False,
    )
    db.add(seg_untimestamped)
    db.commit()

    ctx = AdaptiveCheckinService._extract_reached_lesson_context(
        db, course, module_b, playback_position_seconds=40.0
    )
    assert ctx["grounding_mode"] == "untimestamped_approximate"
    assert "Queue" in ctx["concepts"]
    assert "BFS visits all nodes" in ctx["source_evidence"]

    qs = AdaptiveCheckinService._build_grounded_questions(
        db, course, module_b, student_id=student.id, playback_position_seconds=40.0
    )
    assert len(qs) == 3
    assert qs[0]["grounding_mode"] == "untimestamped_approximate"
    assert "BFS visits all nodes" in qs[0]["source_evidence"]

