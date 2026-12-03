"""Final Integrated Product QA: Complete Student & Teacher E2E Workflows (isolated test DB)."""
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
import pytest

from main import app
from app.api.deps import get_db
from app.core.database import Base
from app.core.security import create_access_token, get_password_hash
from app.models.course import Course, Enrollment, LessonKnowledgeSegment, Module, VideoKnowledge
from app.models.user import User


@pytest.fixture()
def qa_env():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()

    teacher_a = User(
        email="qa_teacher_a@example.com",
        username="qa_teacher_a",
        full_name="QA Teacher A",
        hashed_password=get_password_hash("TeacherPass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    teacher_b = User(
        email="qa_teacher_b@example.com",
        username="qa_teacher_b",
        full_name="QA Teacher B",
        hashed_password=get_password_hash("TeacherPass123!"),
        role="teacher",
        is_active=True,
        is_verified=True,
    )
    student = User(
        email="qa_student@example.com",
        username="qa_student",
        full_name="QA Student",
        hashed_password=get_password_hash("StudentPass123!"),
        role="student",
        is_active=True,
        is_verified=True,
    )
    db.add_all([teacher_a, teacher_b, student])
    db.commit()
    for u in (teacher_a, teacher_b, student):
        db.refresh(u)

    def override_get_db():
        try:
            yield db
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)

    yield {
        "client": client,
        "db": db,
        "teacher_a": teacher_a,
        "teacher_b": teacher_b,
        "student": student,
    }

    app.dependency_overrides.clear()
    db.close()
    engine.dispose()


def _hdr(user: User) -> dict:
    return {"Authorization": f"Bearer {create_access_token(user.id, user.role)}"}


def test_complete_teacher_and_student_end_to_end_qa_walkthrough(qa_env):
    client = qa_env["client"]
    db = qa_env["db"]
    teacher_a = qa_env["teacher_a"]
    teacher_b = qa_env["teacher_b"]
    student = qa_env["student"]

    # 1. TEACHER WORKFLOW: Create course as draft, verify empty-course publish guard
    res_create = client.post(
        "/api/v1/courses",
        json={
            "title": "QA Python & Algorithms",
            "description": "End-to-end QA course",
            "category": "Computer Science",
            "difficulty": "Beginner",
            "status": "draft",
            "duration_hours": 3.0,
            "learning_objectives": "✓ Master Big-O\n✓ Master Binary Search",
        },
        headers=_hdr(teacher_a),
    )
    assert res_create.status_code in (200, 201)
    course_id = res_create.json()["id"]

    # Empty course cannot be published
    res_pub_empty = client.put(
        f"/api/v1/courses/{course_id}",
        json={"status": "published"},
        headers=_hdr(teacher_a),
    )
    assert res_pub_empty.status_code == 400

    # Add two modules
    m1 = client.post(
        f"/api/v1/courses/{course_id}/modules",
        json={
            "title": "Module 1: Asymptotic Big-O",
            "description": "Time and space complexity",
            "order": 1,
            "duration_minutes": 20,
            "video_url": "https://www.youtube.com/watch?v=8hly31xKli0",
            "transcript": "Big-O notation characterizes asymptotic runtime growth as input size n grows.",
        },
        headers=_hdr(teacher_a),
    )
    assert m1.status_code in (200, 201)
    m1_id = m1.json()["id"]

    m2 = client.post(
        f"/api/v1/courses/{course_id}/modules",
        json={
            "title": "Module 2: Quantum Graph Theory (Future)",
            "description": "Future module content",
            "order": 2,
            "duration_minutes": 25,
            "video_url": "https://www.youtube.com/watch?v=8hly31xKli0",
            "transcript": "Quantum entanglement graphs use unitary eigenvalues.",
        },
        headers=_hdr(teacher_a),
    )
    assert m2.status_code in (200, 201)
    m2_id = m2.json()["id"]

    # Seed reached vs future timestamped segments on Module 1
    vk1 = db.query(VideoKnowledge).filter(VideoKnowledge.module_id == m1_id).first()
    if not vk1:
        vk1 = VideoKnowledge(
            course_id=course_id,
            module_id=m1_id,
            video_id="8hly31xKli0",
            video_url="https://www.youtube.com/watch?v=8hly31xKli0",
            topic="Asymptotic Big-O",
            summary="Big-O notation",
            transcript="Big-O notation characterizes asymptotic runtime growth.",
            extraction_status="COMPLETED",
        )
        db.add(vk1)
        db.commit()
        db.refresh(vk1)
    db.query(LessonKnowledgeSegment).filter(LessonKnowledgeSegment.module_id == m1_id).delete()
    db.add_all([
        LessonKnowledgeSegment(
            video_knowledge_id=vk1.id,
            course_id=course_id,
            module_id=m1_id,
            segment_index=1,
            start_seconds=0.0,
            end_seconds=120.0,
            title="Big-O Basics",
            concepts=["Big-O", "Asymptotic growth"],
            important_points=["Big-O measures worst-case asymptotic growth."],
            source_evidence="Big-O notation characterizes asymptotic runtime growth.",
            is_timestamped=True,
        ),
        LessonKnowledgeSegment(
            video_knowledge_id=vk1.id,
            course_id=course_id,
            module_id=m1_id,
            segment_index=2,
            start_seconds=600.0,
            end_seconds=720.0,
            title="Secret Future Dynamic Programming",
            concepts=["Memoization", "Bellman equation"],
            important_points=["Dynamic programming memoizes overlapping subproblems."],
            source_evidence="Dynamic programming memoizes overlapping subproblems.",
            is_timestamped=True,
        ),
    ])
    db.commit()

    # Reorder & update objectives & publish
    assert client.post(
        f"/api/v1/courses/{course_id}/modules/reorder",
        json={"modules": [{"id": m1_id, "order": 1}, {"id": m2_id, "order": 2}]},
        headers=_hdr(teacher_a),
    ).status_code == 200

    assert client.put(
        f"/api/v1/courses/{course_id}",
        json={"status": "published", "learning_objectives": "✓ Master Big-O\n✓ Apply Binary Search"},
        headers=_hdr(teacher_a),
    ).status_code == 200

    # Cross-teacher ownership check: Teacher B cannot edit or view answer key
    assert client.put(
        f"/api/v1/courses/{course_id}",
        json={"title": "Hijacked"},
        headers=_hdr(teacher_b),
    ).status_code == 403

    # Configure Final Assessment
    assert client.post(
        f"/api/v1/courses/{course_id}/final-assessment",
        json={
            "title": "QA Final Exam",
            "passing_score_percentage": 70.0,
            "max_retakes": 2,
            "questions": [
                {
                    "question_text": "What does Big-O measure?",
                    "options": ["Asymptotic growth", "Disk size", "Font size", "IP port"],
                    "correct_option_index": 0,
                    "explanation": "Big-O measures asymptotic growth.",
                    "difficulty_level": "Easy",
                }
            ],
        },
        headers=_hdr(teacher_a),
    ).status_code == 200
    assert client.get(f"/api/v1/courses/{course_id}/final-assessment", headers=_hdr(teacher_b)).status_code == 403

    # 2. STUDENT WORKFLOW: Catalog, enroll, progress, knowledge, tutor, check-in, exam, certificate
    res_list = client.get("/api/v1/courses", headers=_hdr(student))
    assert res_list.status_code == 200
    assert any(c["id"] == course_id for c in res_list.json())

    assert client.post(f"/api/v1/courses/{course_id}/enroll", headers=_hdr(student)).status_code == 200
    assert client.post(
        f"/api/v1/courses/{course_id}/progress",
        json={"progress_percentage": 50.0},
        headers=_hdr(student),
    ).status_code == 200

    # Future segments must not leak when student is at t=90s
    from app.services.adaptive_checkin_service import AdaptiveCheckinService
    course_obj = db.query(Course).filter(Course.id == course_id).first()
    mod_obj = db.query(Module).filter(Module.id == m1_id).first()
    ctx = AdaptiveCheckinService._extract_reached_lesson_context(
        db=db,
        course=course_obj,
        module=mod_obj,
        playback_position_seconds=90.0,
    )
    assert "Big-O" in str(ctx)
    assert "Bellman equation" not in str(ctx)

    # Certificate locked before 100% progress & passing exam
    assert client.post(f"/api/v1/courses/{course_id}/claim-certificate", headers=_hdr(student)).status_code == 403

    # Complete progress, start & pass final assessment, then claim certificate
    assert client.post(
        f"/api/v1/courses/{course_id}/progress",
        json={"progress_percentage": 100.0},
        headers=_hdr(student),
    ).status_code == 200
    res_start = client.post(
        f"/api/v1/courses/{course_id}/final-assessment/start",
        json={"consent_given": False, "technical_status": "NON_PROCTORED"},
        headers=_hdr(student),
    )
    assert res_start.status_code == 200
    att_id = res_start.json()["attempt_id"]
    res_sub = client.post(
        f"/api/v1/courses/{course_id}/final-assessment/submit",
        json={"answers": [0], "attempt_id": att_id},
        headers=_hdr(student),
    )
    assert res_sub.status_code == 200
    assert res_sub.json()["passed"] is True

    res_cert = client.post(f"/api/v1/courses/{course_id}/claim-certificate", headers=_hdr(student))
    assert res_cert.status_code == 200
    assert "certificate_code" in res_cert.json()
    assert res_cert.json().get("status") == "ISSUED"

    # Teacher inspects enrolled student roster
    res_roster = client.get(f"/api/v1/teacher/courses/{course_id}/students", headers=_hdr(teacher_a))
    assert res_roster.status_code == 200
    assert len(res_roster.json()) == 1
    assert res_roster.json()[0]["progress_percentage"] == 100.0
