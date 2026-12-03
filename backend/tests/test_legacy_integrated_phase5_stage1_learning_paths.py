import os
import sys
import unittest
from pathlib import Path
from datetime import datetime
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Ensure backend root is on sys.path
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment, VideoKnowledge
from app.models.learner_profile import LearnerProfile
from app.models.prerequisite import CourseConceptPrerequisite
from app.core.security import create_access_token, get_password_hash
from app.services.learning_path_service import LearningPathService, PrerequisiteValidationError
from main import app

class Phase5Stage1LearningPathsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool
        )
        Base.metadata.create_all(bind=cls.engine)
        cls.SessionTesting = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

        def override_get_db():
            db = cls.SessionTesting()
            try:
                yield db
            finally:
                db.close()

        cls._prev_get_db_override = app.dependency_overrides.get(get_db)
        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)

        db = cls.SessionTesting()

        # Users
        cls.admin_id = 1101
        cls.teacher_id = 1102
        cls.other_teacher_id = 1103
        cls.student_new_id = 1104
        cls.student_mastered_id = 1105
        cls.student_struggling_id = 1106
        cls.student_other_id = 1107

        admin = User(
            id=cls.admin_id, email="admin_stage1@eduflow.test", username="admin_stage1",
            full_name="Admin Stage1", role="admin", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        teacher = User(
            id=cls.teacher_id, email="teacher_stage1@eduflow.test", username="teacher_stage1",
            full_name="Teacher Stage1", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        other_teacher = User(
            id=cls.other_teacher_id, email="other_teacher_stage1@eduflow.test", username="other_t_stage1",
            full_name="Other Teacher Stage1", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        s_new = User(
            id=cls.student_new_id, email="student_new@eduflow.test", username="student_new",
            full_name="Student New", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        s_mastered = User(
            id=cls.student_mastered_id, email="student_mastered@eduflow.test", username="student_mastered",
            full_name="Student Mastered", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        s_struggling = User(
            id=cls.student_struggling_id, email="student_struggling@eduflow.test", username="student_struggling",
            full_name="Student Struggling", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        s_other = User(
            id=cls.student_other_id, email="student_other@eduflow.test", username="student_other",
            full_name="Student Other", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )

        db.add_all([admin, teacher, other_teacher, s_new, s_mastered, s_struggling, s_other])
        db.commit()

        # Courses
        cls.course_with_prereqs = 3001
        cls.course_no_prereqs = 3002
        cls.other_teacher_course = 3003

        course1 = Course(
            id=cls.course_with_prereqs, title="Advanced Deep Learning",
            description="Deep learning curriculum with prerequisites",
            teacher_id=cls.teacher_id, status="published"
        )
        course2 = Course(
            id=cls.course_no_prereqs, title="Linear Algebra Primer",
            description="Linear introductory course with no prerequisites",
            teacher_id=cls.teacher_id, status="published"
        )
        course3 = Course(
            id=cls.other_teacher_course, title="Compiler Design",
            description="Other teacher's course",
            teacher_id=cls.other_teacher_id, status="published"
        )
        db.add_all([course1, course2, course3])
        db.commit()

        # Modules for Course 1 (Advanced Deep Learning)
        # Module 1: Gradient Descent (order=1) -> teaches gradient descent
        # Module 2: Backpropagation (order=2) -> requires gradient descent
        # Module 3: Convolutional Networks (order=3) -> requires backpropagation
        cls.m1_id = 4001
        cls.m2_id = 4002
        cls.m3_id = 4003

        m1 = Module(id=cls.m1_id, course_id=cls.course_with_prereqs, title="1. Gradient Descent", order=1, duration_minutes=20)
        m2 = Module(id=cls.m2_id, course_id=cls.course_with_prereqs, title="2. Backpropagation", order=2, duration_minutes=25)
        m3 = Module(id=cls.m3_id, course_id=cls.course_with_prereqs, title="3. Convolutional Networks", order=3, duration_minutes=30)
        db.add_all([m1, m2, m3])

        # Modules for Course 2 (Linear Algebra Primer - No Prereqs)
        cls.m2_1_id = 4011
        cls.m2_2_id = 4012
        m2_1 = Module(id=cls.m2_1_id, course_id=cls.course_no_prereqs, title="1. Vectors and Spaces", order=1, duration_minutes=15)
        m2_2 = Module(id=cls.m2_2_id, course_id=cls.course_no_prereqs, title="2. Matrices", order=2, duration_minutes=20)
        db.add_all([m2_1, m2_2])

        # Module for Other Course
        cls.m3_1_id = 4021
        m3_1 = Module(id=cls.m3_1_id, course_id=cls.other_teacher_course, title="1. Lexical Analysis", order=1, duration_minutes=15)
        db.add(m3_1)
        db.commit()

        # VideoKnowledge for Course 1 Modules
        vk1 = VideoKnowledge(
            video_url="https://example.com/m1", course_id=cls.course_with_prereqs, module_id=cls.m1_id,
            detected_topic="Gradient Descent", concepts=["gradient descent"]
        )
        vk2 = VideoKnowledge(
            video_url="https://example.com/m2", course_id=cls.course_with_prereqs, module_id=cls.m2_id,
            detected_topic="Backpropagation", concepts=["backpropagation"]
        )
        vk3 = VideoKnowledge(
            video_url="https://example.com/m3", course_id=cls.course_with_prereqs, module_id=cls.m3_id,
            detected_topic="Convolutional Networks", concepts=["convolutional networks"]
        )
        db.add_all([vk1, vk2, vk3])
        db.commit()

        # Prerequisites for Course 1:
        # 'backpropagation' requires 'gradient descent' (module 2 requires module 1)
        # 'convolutional networks' requires 'backpropagation' (module 3 requires module 2)
        prereq1 = CourseConceptPrerequisite(
            course_id=cls.course_with_prereqs,
            concept="backpropagation",
            prerequisite_concept="gradient descent",
            module_id=cls.m2_id,
            prerequisite_module_id=cls.m1_id
        )
        prereq2 = CourseConceptPrerequisite(
            course_id=cls.course_with_prereqs,
            concept="convolutional networks",
            prerequisite_concept="backpropagation",
            module_id=cls.m3_id,
            prerequisite_module_id=cls.m2_id
        )
        db.add_all([prereq1, prereq2])
        db.commit()

        # Enrollments
        e_new = Enrollment(student_id=cls.student_new_id, course_id=cls.course_with_prereqs, progress_percentage=0.0)
        e_mastered = Enrollment(student_id=cls.student_mastered_id, course_id=cls.course_with_prereqs, progress_percentage=66.6)
        e_struggling = Enrollment(student_id=cls.student_struggling_id, course_id=cls.course_with_prereqs, progress_percentage=33.3)
        e_linear = Enrollment(student_id=cls.student_new_id, course_id=cls.course_no_prereqs, progress_percentage=0.0)
        db.add_all([e_new, e_mastered, e_struggling, e_linear])
        db.commit()

        # Profiles
        # Mastered student: has mastered 'gradient descent' (0.90) and 'backpropagation' (0.85)
        p_mastered = LearnerProfile(
            user_id=cls.student_mastered_id,
            concept_mastery={
                "gradient descent": {"score": 0.90, "attempts": 4, "last_updated": "2026-11-24T12:00:00Z"},
                "backpropagation": {"score": 0.85, "attempts": 3, "last_updated": "2026-11-24T12:00:00Z"}
            },
            strong_topics=["gradient descent", "backpropagation"]
        )
        # Struggling student: weak in 'gradient descent' (0.30, attempts=2)
        p_struggling = LearnerProfile(
            user_id=cls.student_struggling_id,
            concept_mastery={
                "gradient descent": {"score": 0.30, "attempts": 2, "last_updated": "2026-11-24T12:00:00Z"}
            },
            weak_topics=["gradient descent"],
            misunderstood_concepts=["gradient descent"]
        )
        db.add_all([p_mastered, p_struggling])
        db.commit()
        db.close()

        # Tokens
        cls.admin_token = create_access_token("admin_stage1@eduflow.test", role="admin")
        cls.teacher_token = create_access_token("teacher_stage1@eduflow.test", role="teacher")
        cls.other_teacher_token = create_access_token("other_teacher_stage1@eduflow.test", role="teacher")
        cls.student_new_token = create_access_token("student_new@eduflow.test", role="student")
        cls.student_mastered_token = create_access_token("student_mastered@eduflow.test", role="student")
        cls.student_struggling_token = create_access_token("student_struggling@eduflow.test", role="student")
        cls.student_other_token = create_access_token("student_other@eduflow.test", role="student")

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "_prev_get_db_override", None) is not None:
            app.dependency_overrides[get_db] = cls._prev_get_db_override
        else:
            app.dependency_overrides.pop(get_db, None)
        if getattr(cls, "engine", None) is not None:
            cls.engine.dispose()

    def test_01_student_with_no_learning_history(self):
        """1. Student with no learning history receives recommendation for Module 1 with introductory rationale."""
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_new_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["course_id"], self.course_with_prereqs)
        self.assertEqual(data["completed_modules"], 0)
        rec = data["recommended_next_module"]
        self.assertIsNotNone(rec)
        self.assertEqual(rec["module_id"], self.m1_id)
        self.assertEqual(rec["order"], 1)
        self.assertEqual(rec["recommendation_type"], "next_lesson")
        self.assertIn("Start with", rec["rationale"])

    def test_02_student_with_all_prerequisites_mastered(self):
        """2. Student with all prerequisites mastered proceeds to the advanced module (Module 3)."""
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_mastered_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        rec = data["recommended_next_module"]
        self.assertIsNotNone(rec)
        # Modules 1 and 2 are mastered; Module 3 (Convolutional Networks) is recommended next
        self.assertEqual(rec["module_id"], self.m3_id)
        self.assertFalse(data["is_blocked_by_prerequisite"])

    def test_03_student_with_weak_prerequisite(self):
        """3. Student with weak prerequisite has dependent module blocked and is routed to prerequisite lesson."""
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_struggling_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["is_blocked_by_prerequisite"])

        # Check path items: Module 2 (Backpropagation) must be blocked because 'gradient descent' is weak
        m2_item = next(p for p in data["learning_path"] if p["module_id"] == self.m2_id)
        self.assertEqual(m2_item["status"], "blocked")
        self.assertTrue(len(m2_item["missing_prerequisites"]) > 0)
        self.assertEqual(m2_item["missing_prerequisites"][0]["prerequisite_concept"], "gradient descent")

        # Recommendation must point student to review the prerequisite lesson (Module 1)
        rec = data["recommended_next_module"]
        self.assertEqual(rec["recommendation_type"], "prerequisite_remediation")
        self.assertEqual(rec["module_id"], self.m1_id)
        self.assertIn("gradient descent", rec["rationale"])

    def test_04_student_with_in_progress_prerequisite(self):
        """4. Student with in-progress prerequisite (untested or normal progression) is handled gracefully."""
        # Untested student on module 1 is ready to learn module 1
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_new_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        m1_item = next(p for p in data["learning_path"] if p["module_id"] == self.m1_id)
        self.assertEqual(m1_item["status"], "ready")

    def test_05_student_with_already_mastered_concept(self):
        """5. Concepts with score >= 0.75 are marked mastered and satisfy dependent prerequisites."""
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_mastered_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        m1_item = next(p for p in data["learning_path"] if p["module_id"] == self.m1_id)
        gd_concept = next(c for c in m1_item["concepts"] if c["concept"] == "gradient descent")
        self.assertEqual(gd_concept["status"], "mastered")
        self.assertGreaterEqual(gd_concept["score"], 0.75)

    def test_06_course_without_prerequisite_relationships(self):
        """6. Course without prerequisites cleanly falls back to linear module sequence."""
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_no_prereqs}",
            headers={"Authorization": f"Bearer {self.student_new_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["has_prerequisites"])
        self.assertFalse(data["is_blocked_by_prerequisite"])
        self.assertEqual(data["recommended_next_module"]["module_id"], self.m2_1_id)

    def test_07_course_with_multiple_prerequisites(self):
        """7. Course with multiple prerequisites evaluates the complete prerequisite chain."""
        db = self.SessionTesting()
        # Add another prerequisite: 'convolutional networks' also requires 'matrix operations'
        prereq_extra = CourseConceptPrerequisite(
            course_id=self.course_with_prereqs,
            concept="convolutional networks",
            prerequisite_concept="matrix operations",
            module_id=self.m3_id
        )
        db.add(prereq_extra)
        db.commit()

        # Mastered student now lacks 'matrix operations' with low score
        p_mastered = db.query(LearnerProfile).filter(LearnerProfile.user_id == self.student_mastered_id).first()
        updated_map = dict(p_mastered.concept_mastery or {})
        updated_map["matrix operations"] = {"score": 0.20, "attempts": 2, "last_updated": "2026-11-24"}
        p_mastered.concept_mastery = updated_map
        db.commit()

        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}",
            headers={"Authorization": f"Bearer {self.student_mastered_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        m3_item = next(p for p in data["learning_path"] if p["module_id"] == self.m3_id)
        self.assertEqual(m3_item["status"], "blocked")

        # Clean up extra prereq
        db.delete(prereq_extra)
        del updated_map["matrix operations"]
        p_mastered.concept_mastery = dict(updated_map)
        db.commit()
        db.close()

    def test_08_circular_prerequisite_rejection(self):
        """8. Circular prerequisite dependencies are detected and rejected with 400 Bad Request."""
        # Attempting to make 'gradient descent' require 'convolutional networks' forms a cycle:
        # GD -> CNN -> Backprop -> GD
        res = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={"concept": "gradient descent", "prerequisite_concept": "convolutional networks"},
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Circular prerequisite detected", res.json()["detail"])

        # Self-dependency rejection: concept depending on itself
        res_self = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={"concept": "gradient descent", "prerequisite_concept": "gradient descent"},
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res_self.status_code, 400)
        self.assertIn("Self-dependency prohibited", res_self.json()["detail"])

    def test_09_duplicate_prerequisite_rejection(self):
        """9. Duplicate prerequisite relationships are rejected with 400 Bad Request."""
        res = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={"concept": "backpropagation", "prerequisite_concept": "gradient descent"},
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("Duplicate relationship", res.json()["detail"])

    def test_10_cross_course_prerequisite_rejection(self):
        """10. Prerequisite referencing a module from another course is rejected with 400 Bad Request."""
        res = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={
                "concept": "optimizers",
                "prerequisite_concept": "gradient descent",
                "module_id": self.m3_1_id  # Module from other course!
            },
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("does not belong to course", res.json()["detail"])

    def test_11_unauthorized_student_access(self):
        """11. Students cannot access another student's learning path or modify prerequisites."""
        # Querying another student's path -> 403 Forbidden
        res = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}?student_id={self.student_mastered_id}",
            headers={"Authorization": f"Bearer {self.student_struggling_token}"}
        )
        self.assertEqual(res.status_code, 403)
        self.assertIn("Access denied", res.json()["detail"])

        # Student trying to add prerequisite -> 403 Forbidden
        res_add = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={"concept": "test", "prerequisite_concept": "test2"},
            headers={"Authorization": f"Bearer {self.student_new_token}"}
        )
        self.assertEqual(res_add.status_code, 403)

    def test_12_teacher_accessing_unowned_course(self):
        """12. Teacher cannot manage prerequisites or inspect learning paths for courses they do not teach."""
        # Other teacher trying to add prerequisite to Course 1 -> 403 Forbidden
        res = self.client.post(
            f"/api/v1/adaptive/courses/{self.course_with_prereqs}/prerequisites",
            json={"concept": "test", "prerequisite_concept": "test2"},
            headers={"Authorization": f"Bearer {self.other_teacher_token}"}
        )
        self.assertEqual(res.status_code, 403)
        self.assertIn("not authorized", res.json()["detail"])

        # Other teacher trying to query student learning path in Course 1 -> 403 Forbidden
        res_view = self.client.get(
            f"/api/v1/adaptive/learning-path/{self.course_with_prereqs}?student_id={self.student_new_id}",
            headers={"Authorization": f"Bearer {self.other_teacher_token}"}
        )
        self.assertEqual(res_view.status_code, 403)

    def test_13_course_module_ordering_remains_functional(self):
        """13. Existing course module ordering and retrieval remain completely intact."""
        db = self.SessionTesting()
        modules = db.query(Module).filter(Module.course_id == self.course_with_prereqs).order_by(Module.order.asc()).all()
        self.assertEqual(len(modules), 3)
        self.assertEqual([m.order for m in modules], [1, 2, 3])
        self.assertEqual(modules[0].title, "1. Gradient Descent")
        db.close()

    def test_14_migration_upgrade_and_downgrade(self):
        """14. Alembic upgrade to 8b9f0a1c2d3e and downgrade to 7a8e9f1b2c3d preserve existing data."""
        from alembic.config import Config
        from alembic import command
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
            temp_db_path = tf.name

        engine = None
        try:
            db_uri = f"sqlite:///{temp_db_path.replace(os.sep, '/')}"
            cfg = Config(str(BACKEND_DIR / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
            cfg.set_main_option("sqlalchemy.url", db_uri)

            # Upgrade to Phase 3 head: 7a8e9f1b2c3d
            command.upgrade(cfg, "7a8e9f1b2c3d")

            # Seed data
            engine = create_engine(db_uri)
            with engine.begin() as conn:
                conn.execute(text("INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active) VALUES (99, 'mig@eduflow.test', 'mig', 'Mig User', 'h', 'student', 1)"))
                conn.execute(text("INSERT INTO courses (id, title, description, teacher_id) VALUES (88, 'Mig Course', 'Desc', 99)"))

            # Upgrade to Phase 5 Stage 1 head: 8b9f0a1c2d3e
            command.upgrade(cfg, "8b9f0a1c2d3e")

            with engine.begin() as conn:
                # Insert a prerequisite rule in the newly created table
                conn.execute(text("INSERT INTO course_concept_prerequisites (id, course_id, concept, prerequisite_concept) VALUES (1, 88, 'deep learning', 'linear algebra')"))
                row = conn.execute(text("SELECT concept, prerequisite_concept FROM course_concept_prerequisites WHERE id=1")).fetchone()
                self.assertEqual(row[0], 'deep learning')

            # Downgrade back to 7a8e9f1b2c3d
            command.downgrade(cfg, "7a8e9f1b2c3d")

            with engine.begin() as conn:
                # Verify table dropped
                tables = [r[0] for r in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'")).fetchall()]
                self.assertNotIn("course_concept_prerequisites", tables)
                # Verify existing course and user preserved
                user_row = conn.execute(text("SELECT email FROM users WHERE id=99")).fetchone()
                self.assertEqual(user_row[0], 'mig@eduflow.test')
                course_row = conn.execute(text("SELECT title FROM courses WHERE id=88")).fetchone()
                self.assertEqual(course_row[0], 'Mig Course')

            # Re-upgrade to 8b9f0a1c2d3e
            command.upgrade(cfg, "8b9f0a1c2d3e")
            with engine.begin() as conn:
                tables = [r[0] for r in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'")).fetchall()]
                self.assertIn("course_concept_prerequisites", tables)

        finally:
            if engine is not None:
                engine.dispose()
            if os.path.exists(temp_db_path):
                try:
                    os.remove(temp_db_path)
                except Exception:
                    pass

if __name__ == "__main__":
    unittest.main()
