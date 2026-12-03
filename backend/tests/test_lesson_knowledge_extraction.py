"""Tests for timestamped lesson knowledge extraction, idempotency, failure handling, and teacher APIs."""
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.core.database import Base, get_db
from app.core.security import create_access_token
from app.models.course import Course, Enrollment, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.user import User
from app.services.video_knowledge_service import VideoKnowledgeService


def _create_test_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    return SessionLocal


def _seed_users_and_course(db):
    teacher = User(
        email="teacher_lke@example.com",
        username="teacher_lke",
        hashed_password="x",
        full_name="Teacher LKE",
        role="teacher",
        is_verified=True,
    )
    other_teacher = User(
        email="other_teacher_lke@example.com",
        username="other_teacher_lke",
        hashed_password="x",
        full_name="Other Teacher",
        role="teacher",
        is_verified=True,
    )
    student = User(
        email="student_lke@example.com",
        username="student_lke",
        hashed_password="x",
        full_name="Student LKE",
        role="student",
        is_verified=True,
    )
    db.add_all([teacher, other_teacher, student])
    db.commit()
    db.refresh(teacher)
    db.refresh(other_teacher)
    db.refresh(student)

    course = Course(
        title="Data Structures",
        description="Trees, graphs, and search algorithms.",
        teacher_id=teacher.id,
        is_premium=False,
    )
    db.add(course)
    db.commit()
    db.refresh(course)

    db.add(Enrollment(student_id=student.id, course_id=course.id))
    db.commit()
    return teacher, other_teacher, student, course


def test_parse_inline_and_srt_vtt_and_validate_segments():
    inline_transcript = (
        "[00:00] Binary Search requires a sorted array and checks the middle element first. "
        "[00:45] If the target is smaller than middle, discard the right half of the array. "
        "[01:30] Time complexity is O(log n) because the search space halves each step. "
        "[02:00] Tiny "
        "[06:00] Out of bounds segment beyond five minute duration."
    )
    cues, is_ts = VideoKnowledgeService.parse_timestamped_cues(inline_transcript, duration_seconds=300.0)
    assert is_ts is True
    assert len(cues) == 5

    segments = VideoKnowledgeService.build_validated_segments(
        cues=cues,
        title="Binary Search",
        description="Searching sorted arrays",
        duration_seconds=300.0,
        is_timestamped=True,
    )
    assert len(segments) >= 2
    prev_end = 0.0
    for seg in segments:
        assert seg["is_timestamped"] is True
        assert seg["start_seconds"] >= 0
        assert seg["start_seconds"] < seg["end_seconds"]
        assert seg["end_seconds"] <= 300.0
        assert seg["start_seconds"] >= prev_end
        assert len(seg["source_evidence"]) >= 15
        prev_end = seg["end_seconds"]
    # Out-of-bounds cue at 06:00 (360s) must be excluded
    assert all("Out of bounds" not in s["source_evidence"] for s in segments)
    # Ultra-short cue ("Tiny") must not appear as a standalone segment
    assert all(s["source_evidence"] != "Tiny" for s in segments)

    srt_transcript = (
        "1\n"
        "00:00:05,000 --> 00:00:40,000\n"
        "Merge Sort divides the unsorted list into n sublists.\n\n"
        "2\n"
        "00:00:35,000 --> 00:01:20,000\n"
        "Conquer phase merges two sorted sublists into a single sorted list.\n\n"
        "3\n"
        "00:01:20,000 --> 00:02:00,000\n"
        "Conquer phase merges two sorted sublists into a single sorted list.\n"
    )
    srt_cues, srt_is_ts = VideoKnowledgeService.parse_timestamped_cues(srt_transcript, duration_seconds=180.0)
    assert srt_is_ts is True
    assert len(srt_cues) == 3

    srt_segments = VideoKnowledgeService.build_validated_segments(
        cues=srt_cues,
        title="Merge Sort",
        description="",
        duration_seconds=180.0,
        is_timestamped=True,
    )
    # Duplicate evidence removed and overlap resolved monotonically
    assert len(srt_segments) == 2
    assert srt_segments[0]["end_seconds"] <= srt_segments[1]["start_seconds"]


def test_untimestamped_transcript_fallback_has_no_fake_timestamps():
    SessionLocal = _create_test_session()
    db = SessionLocal()
    try:
        _, _, _, course = _seed_users_and_course(db)
        mod = Module(
            course_id=course.id,
            title="Recursion Basics",
            description="Base cases and recursive calls.",
            duration_minutes=10,
            video_url="https://example.com/recursion.mp4",
            transcript=(
                "Recursion solves a problem by calling the same function on smaller inputs.\n\n"
                "Every recursive function needs a base case to prevent infinite stack growth."
            ),
        )
        db.add(mod)
        db.commit()
        db.refresh(mod)

        vk = VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=mod.transcript,
            duration_minutes=mod.duration_minutes,
        )
        assert vk is not None
        assert vk.extraction_status == "COMPLETED_UNTIMESTAMPED"
        assert vk.is_timestamped is False
        assert vk.timestamps == {}

        segments = (
            db.query(LessonKnowledgeSegment)
            .filter(LessonKnowledgeSegment.video_knowledge_id == vk.id)
            .order_by(LessonKnowledgeSegment.segment_index.asc())
            .all()
        )
        assert len(segments) == 2
        for seg in segments:
            assert seg.is_timestamped is False
            assert seg.start_seconds is None
            assert seg.end_seconds is None
            assert len(seg.source_evidence) >= 15
    finally:
        db.close()


def test_missing_transcript_fallback_safe():
    SessionLocal = _create_test_session()
    db = SessionLocal()
    try:
        _, _, _, course = _seed_users_and_course(db)
        mod = Module(
            course_id=course.id,
            title="Hash Tables",
            description="Constant-time average lookup using hash functions and buckets.",
            duration_minutes=12,
            video_url="https://example.com/hash.mp4",
            transcript=None,
        )
        db.add(mod)
        db.commit()
        db.refresh(mod)

        vk = VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=None,
            duration_minutes=mod.duration_minutes,
        )
        assert vk is not None
        assert vk.extraction_status == "COMPLETED_UNTIMESTAMPED"
        assert vk.is_timestamped is False
        assert vk.source_type == "metadata"
        assert vk.timestamps == {}
    finally:
        db.close()


def test_idempotency_and_force_reanalyze():
    SessionLocal = _create_test_session()
    db = SessionLocal()
    try:
        _, _, _, course = _seed_users_and_course(db)
        transcript_v1 = (
            "[00:00] Stack is a LIFO data structure supporting push and pop operations. "
            "[00:50] Queue is a FIFO data structure supporting enqueue and dequeue operations."
        )
        mod = Module(
            course_id=course.id,
            title="Stacks and Queues",
            description="Linear ADTs.",
            duration_minutes=5,
            video_url="https://example.com/sq.mp4",
            transcript=transcript_v1,
        )
        db.add(mod)
        db.commit()
        db.refresh(mod)

        vk1 = VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=mod.transcript,
            duration_minutes=mod.duration_minutes,
        )
        segs1 = db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.video_knowledge_id == vk1.id).all()
        assert len(segs1) == 2
        seg_ids_1 = [s.id for s in segs1]

        # Second call with identical content must be a no-op (no duplicate rows)
        vk2 = VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=mod.transcript,
            duration_minutes=mod.duration_minutes,
        )
        assert vk2.id == vk1.id
        segs2 = db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.video_knowledge_id == vk2.id).all()
        assert [s.id for s in segs2] == seg_ids_1

        # Force reanalyze replaces segments cleanly
        vk3 = VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=(
                "[00:00] Deque allows insertion and deletion at both front and back ends. "
                "[01:00] Priority Queue serves elements based on priority ordering. "
                "[02:00] Heap implements priority queue in O(log n) time."
            ),
            duration_minutes=mod.duration_minutes,
            force_reanalyze=True,
        )
        segs3 = db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.video_knowledge_id == vk3.id).all()
        assert len(segs3) == 3
        assert any("Deque" in s.source_evidence for s in segs3)
        assert all("LIFO" not in s.source_evidence for s in segs3)
    finally:
        db.close()


def test_failure_handling_does_not_block_course_creation():
    SessionLocal = _create_test_session()
    db = SessionLocal()

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    try:
        teacher, _, _, _ = _seed_users_and_course(db)
        teacher_token = create_access_token(teacher.email, teacher.role)

        with patch.object(
            VideoKnowledgeService,
            "parse_timestamped_cues",
            side_effect=RuntimeError("Simulated parser crash"),
        ):
            client = TestClient(app)
            resp = client.post(
                "/api/v1/courses",
                headers={"Authorization": f"Bearer {teacher_token}"},
                json={
                    "title": "Fault Tolerant Course",
                    "description": "Course creation must survive extraction failures.",
                    "modules": [
                        {
                            "title": "Module One",
                            "description": "First lesson.",
                            "duration_minutes": 10,
                            "video_url": "https://example.com/m1.mp4",
                            "transcript": "[00:00] Intro to fault tolerance in distributed systems.",
                        }
                    ],
                },
            )
            assert resp.status_code == 200, resp.text
            data = resp.json()
            assert len(data["modules"]) == 1
            mod_id = data["modules"][0]["id"]

            vk = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == mod_id).first()
            assert vk is not None
            assert vk.extraction_status == "FAILED"
            assert "Simulated parser crash" in (vk.extraction_error or "")
    finally:
        app.dependency_overrides.clear()
        db.close()


def test_teacher_api_knowledge_status_and_reextract_authorization():
    SessionLocal = _create_test_session()
    db = SessionLocal()

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    try:
        teacher, other_teacher, student, course = _seed_users_and_course(db)
        mod = Module(
            course_id=course.id,
            title="Graph Traversal",
            description="BFS and DFS.",
            duration_minutes=10,
            video_url="https://example.com/graphs.mp4",
            transcript=(
                "[00:00] Breadth-First Search explores neighbors level by level using a queue. "
                "[01:00] Depth-First Search explores as deep as possible using a stack or recursion."
            ),
        )
        db.add(mod)
        db.commit()
        db.refresh(mod)

        VideoKnowledgeService.extract_and_persist_for_module(
            db=db,
            course_id=course.id,
            module_id=mod.id,
            video_url=mod.video_url,
            title=mod.title,
            description=mod.description,
            transcript=mod.transcript,
            duration_minutes=mod.duration_minutes,
        )

        client = TestClient(app)
        teacher_token = create_access_token(teacher.email, teacher.role)
        other_teacher_token = create_access_token(other_teacher.email, other_teacher.role)
        student_token = create_access_token(student.email, student.role)

        # Student can read knowledge-status on entitled course
        status_resp = client.get(
            f"/api/v1/videos/module/{mod.id}/knowledge-status",
            headers={"Authorization": f"Bearer {student_token}"},
        )
        assert status_resp.status_code == 200, status_resp.text
        payload = status_resp.json()
        assert payload["module_id"] == mod.id
        assert payload["course_id"] == course.id
        assert payload["extraction_status"] == "COMPLETED"
        assert payload["is_timestamped"] is True
        assert payload["segment_count"] == 2
        assert len(payload["segments"]) == 2

        # Student cannot trigger reextract
        student_reextract = client.post(
            f"/api/v1/videos/module/{mod.id}/reextract",
            headers={"Authorization": f"Bearer {student_token}"},
        )
        assert student_reextract.status_code == 403

        # Other teacher cannot trigger reextract on someone else's course
        other_reextract = client.post(
            f"/api/v1/videos/module/{mod.id}/reextract",
            headers={"Authorization": f"Bearer {other_teacher_token}"},
        )
        assert other_reextract.status_code == 403

        # Owning teacher can trigger reextract
        teacher_reextract = client.post(
            f"/api/v1/videos/module/{mod.id}/reextract",
            headers={"Authorization": f"Bearer {teacher_token}"},
        )
        assert teacher_reextract.status_code == 200, teacher_reextract.text
        re_data = teacher_reextract.json()
        assert re_data["extraction_status"] == "COMPLETED"
        assert re_data["segment_count"] == 2
    finally:
        app.dependency_overrides.clear()
        db.close()
