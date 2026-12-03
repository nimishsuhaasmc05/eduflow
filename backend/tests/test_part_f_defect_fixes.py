import os
import tempfile
from pathlib import Path
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

os.environ.setdefault("ALLOW_SQLITE_FALLBACK", "1")
os.environ.setdefault("SECRET_KEY", "test_secret_key_for_part_f_fixes")

from main import app
from app.core.database import Base, get_db
from app.core.security import get_password_hash, create_access_token
from app.models.user import User
from app.models.course import Course, Module, Enrollment, RAGChunk
from app.models.quiz import Quiz
import app.api.v1.admin as admin_module


def _setup_test_db():
    db_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    db_path = db_file.name
    db_file.close()
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    return engine, TestingSessionLocal, db_path


def test_delete_course_cascades_rag_chunks_and_child_rows():
    engine, TestingSessionLocal, db_path = _setup_test_db()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        db = TestingSessionLocal()
        teacher = User(
            email="teacher_del@eduflow.ai",
            username="teacher_del",
            full_name="Teacher Delete",
            hashed_password=get_password_hash("Pass123!"),
            role="teacher",
            is_active=True,
            is_verified=True,
        )
        student = User(
            email="student_del@eduflow.ai",
            username="student_del",
            full_name="Student Delete",
            hashed_password=get_password_hash("Pass123!"),
            role="student",
            is_active=True,
            is_verified=True,
        )
        db.add_all([teacher, student])
        db.commit()
        db.refresh(teacher)
        db.refresh(student)

        course = Course(
            title="Course With RAG & Quiz",
            description="Test cascade delete",
            category="CS",
            difficulty="Beginner",
            teacher_id=teacher.id,
        )
        db.add(course)
        db.commit()
        db.refresh(course)

        mod = Module(
            course_id=course.id,
            title="Mod 1",
            order=1,
            duration_minutes=10,
            video_url="https://example.com/v.mp4",
        )
        db.add(mod)
        db.commit()
        db.refresh(mod)

        db.add(
            RAGChunk(
                course_id=course.id,
                module_id=mod.id,
                chunk_text="Chunk text",
            )
        )
        db.add(Enrollment(student_id=student.id, course_id=course.id, progress_percentage=50.0))
        db.add(Quiz(course_id=course.id, module_id=mod.id, title="Final", is_final_assessment=True))
        db.commit()
        course_id = course.id
        teacher_email = teacher.email
        db.close()

        token = create_access_token(teacher_email, "teacher")
        client = TestClient(app)

        list_res = client.get("/api/v1/courses/")
        assert list_res.status_code == 200
        listed = [c for c in list_res.json() if c["id"] == course_id]
        assert len(listed) == 1
        assert listed[0]["has_final_assessment"] is True

        del_res = client.delete(
            f"/api/v1/courses/{course_id}",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert del_res.status_code == 200, del_res.text

        db = TestingSessionLocal()
        assert db.query(Course).filter(Course.id == course_id).first() is None
        assert db.query(Module).filter(Module.course_id == course_id).count() == 0
        assert db.query(RAGChunk).filter(RAGChunk.course_id == course_id).count() == 0
        db.close()
    finally:
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
        try:
            os.remove(db_path)
        except OSError:
            pass


def test_admin_settings_put_persists_and_enforces_rbac():
    engine, TestingSessionLocal, db_path = _setup_test_db()
    tmp_settings = Path(tempfile.gettempdir()) / "test_admin_settings_part_f.json"
    if tmp_settings.exists():
        tmp_settings.unlink()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    orig_path = admin_module._ADMIN_SETTINGS_PATH
    admin_module._ADMIN_SETTINGS_PATH = tmp_settings
    app.dependency_overrides[get_db] = override_get_db
    try:
        db = TestingSessionLocal()
        admin = User(
            email="admin_cfg@eduflow.ai",
            username="admin_cfg",
            full_name="Admin Config",
            hashed_password=get_password_hash("Pass123!"),
            role="admin",
            is_active=True,
            is_verified=True,
        )
        student = User(
            email="student_cfg@eduflow.ai",
            username="student_cfg",
            full_name="Student Config",
            hashed_password=get_password_hash("Pass123!"),
            role="student",
            is_active=True,
            is_verified=True,
        )
        db.add_all([admin, student])
        db.commit()
        db.refresh(admin)
        db.refresh(student)
        admin_email = admin.email
        student_email = student.email
        db.close()

        admin_token = create_access_token(admin_email, "admin")
        student_token = create_access_token(student_email, "student")
        client = TestClient(app)

        forbidden = client.put(
            "/api/v1/admin/settings",
            json={"platform_name": "Hacked"},
            headers={"Authorization": f"Bearer {student_token}"},
        )
        assert forbidden.status_code == 403

        bad_role = client.put(
            "/api/v1/admin/settings",
            json={"default_user_role": "admin"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert bad_role.status_code == 422

        put_res = client.put(
            "/api/v1/admin/settings",
            json={"platform_name": "EduFlow Verified Academy", "default_user_role": "teacher"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert put_res.status_code == 200
        assert put_res.json()["platform_name"] == "EduFlow Verified Academy"

        get_res = client.get(
            "/api/v1/admin/settings",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert get_res.status_code == 200
        assert get_res.json()["platform_name"] == "EduFlow Verified Academy"
        assert get_res.json()["default_user_role"] == "teacher"
    finally:
        admin_module._ADMIN_SETTINGS_PATH = orig_path
        app.dependency_overrides.clear()
        if tmp_settings.exists():
            tmp_settings.unlink()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
        try:
            os.remove(db_path)
        except OSError:
            pass
