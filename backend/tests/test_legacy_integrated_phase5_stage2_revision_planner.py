import os
import sys
import unittest
from pathlib import Path
from datetime import datetime, timedelta, timezone
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient
from alembic.config import Config
from alembic import command
import tempfile

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Ensure backend root is on sys.path
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.learner_profile import LearnerProfile
from app.models.revision_task import AdaptiveRevisionTask
from app.models.learning_signals import LearningSignalEvent, ComprehensionFeedback
from app.core.security import create_access_token, get_password_hash
from app.services.spaced_revision_service import SpacedRevisionService
from app.services.learning_profile_service import LearningProfileService
from main import app


class Phase5Stage2RevisionPlannerTest(unittest.TestCase):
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
        cls.admin_id = 2101
        cls.teacher_id = 2102
        cls.other_teacher_id = 2103
        cls.student_1_id = 2104
        cls.student_2_id = 2105

        admin = User(
            id=cls.admin_id, email="admin_rev@eduflow.test", username="admin_rev",
            full_name="Admin Rev", role="admin", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        teacher = User(
            id=cls.teacher_id, email="teacher_rev@eduflow.test", username="teacher_rev",
            full_name="Teacher Rev", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        other_teacher = User(
            id=cls.other_teacher_id, email="other_t_rev@eduflow.test", username="other_t_rev",
            full_name="Other Teacher Rev", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_1 = User(
            id=cls.student_1_id, email="student_rev1@eduflow.test", username="student_rev1",
            full_name="Student Rev One", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_2 = User(
            id=cls.student_2_id, email="student_rev2@eduflow.test", username="student_rev2",
            full_name="Student Rev Two", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        db.add_all([admin, teacher, other_teacher, student_1, student_2])

        # Courses
        cls.course_1_id = 2201
        cls.course_2_id = 2202

        c1 = Course(id=cls.course_1_id, title="Algorithms & Structures", description="CS", teacher_id=cls.teacher_id)
        c2 = Course(id=cls.course_2_id, title="Database Systems", description="DB", teacher_id=cls.other_teacher_id)
        db.add_all([c1, c2])

        # Modules
        cls.mod_1_id = 2301
        cls.mod_2_id = 2302
        m1 = Module(id=cls.mod_1_id, course_id=cls.course_1_id, title="Recursion & Trees", order=1)
        m2 = Module(id=cls.mod_2_id, course_id=cls.course_1_id, title="Dynamic Programming", order=2)
        db.add_all([m1, m2])

        # Enrollments
        enr1 = Enrollment(id=2401, student_id=cls.student_1_id, course_id=cls.course_1_id, progress_percentage=20.0)
        enr2 = Enrollment(id=2402, student_id=cls.student_2_id, course_id=cls.course_1_id, progress_percentage=40.0)
        db.add_all([enr1, enr2])

        db.commit()
        db.close()

        # Auth headers
        cls.admin_token = create_access_token("admin_rev@eduflow.test", role="admin")
        cls.teacher_token = create_access_token("teacher_rev@eduflow.test", role="teacher")
        cls.other_teacher_token = create_access_token("other_t_rev@eduflow.test", role="teacher")
        cls.student_1_token = create_access_token("student_rev1@eduflow.test", role="student")
        cls.student_2_token = create_access_token("student_rev2@eduflow.test", role="student")

        cls.auth_admin = {"Authorization": f"Bearer {cls.admin_token}"}
        cls.auth_teacher = {"Authorization": f"Bearer {cls.teacher_token}"}
        cls.auth_other_teacher = {"Authorization": f"Bearer {cls.other_teacher_token}"}
        cls.auth_s1 = {"Authorization": f"Bearer {cls.student_1_token}"}
        cls.auth_s2 = {"Authorization": f"Bearer {cls.student_2_token}"}

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "_prev_get_db_override", None) is not None:
            app.dependency_overrides[get_db] = cls._prev_get_db_override
        else:
            app.dependency_overrides.pop(get_db, None)
        if getattr(cls, "engine", None) is not None:
            cls.engine.dispose()

    def test_01_weak_concept_creates_revision_task(self):
        """1. Weak concept (mastery <= 0.40) creates a revision task."""
        db = self.SessionTesting()
        # Set concept 'recursion' to 0.30 in profile
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.concept_mastery = {"recursion": {"score": 0.30, "attempts": 2}}
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db,
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="recursion",
            module_id=self.mod_1_id
        )
        self.assertIsNotNone(task)
        self.assertEqual(task.concept, "recursion")
        self.assertEqual(task.status, "pending")
        self.assertEqual(task.sequence_number, 1)
        self.assertIn("Critical knowledge gap" if task.priority == "high" else "below proficiency", task.reason)
        db.close()

    def test_02_mastered_concept_does_not_receive_unnecessary_revision(self):
        """2. Mastered concept (mastery >= 0.75) does not receive unnecessary revision."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["binary search"] = {"score": 0.90, "attempts": 4}
        profile.concept_mastery = current_map
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db,
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="binary search",
            module_id=self.mod_1_id
        )
        # Should be None because concept is thoroughly mastered
        self.assertIsNone(task)
        db.close()

    def test_03_explicit_confusion_increases_revision_priority(self):
        """3. Explicit confusion increases revision priority (e.g. from medium to high/urgent)."""
        db = self.SessionTesting()
        # Register a concept with moderate mastery (0.35)
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["dynamic programming"] = {"score": 0.35, "attempts": 2}
        profile.concept_mastery = current_map
        db.commit()

        # Add explicit confusion signals
        cf1 = ComprehensionFeedback(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="dynamic programming",
            feedback_type="confused"
        )
        cf2 = ComprehensionFeedback(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="dynamic programming",
            feedback_type="need_simpler"
        )
        db.add_all([cf1, cf2])
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db,
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="dynamic programming",
            module_id=self.mod_2_id,
            force_reschedule=True
        )
        self.assertIsNotNone(task)
        # Explicit confusion should escalate priority to urgent
        self.assertEqual(task.priority, "urgent")
        self.assertIn("explicit confusion feedback signal", task.reason)
        db.close()

    def test_04_video_replay_alone_does_not_reduce_mastery(self):
        """4. Video replay alone does not reduce concept mastery."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        initial_score = 0.60
        current_map["graph traversal"] = {"score": initial_score, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        # Emit video replay signal via API
        resp = self.client.post(
            "/api/v1/adaptive/signal",
            json={
                "course_id": self.course_1_id,
                "module_id": self.mod_1_id,
                "signal_type": "video_replay",
                "concept": "graph traversal",
                "timestamp_seconds": 120.5
            },
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)

        db.refresh(profile)
        updated_entry = profile.concept_mastery.get("graph traversal", {})
        # Mastery score must NOT have decreased
        self.assertGreaterEqual(float(updated_entry.get("score", 0)), initial_score)
        db.close()

    def test_05_duplicate_task_generation_is_prevented(self):
        """5. Duplicate active task generation is strictly prevented."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["hashing"] = {"score": 0.30, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        task1 = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept="hashing"
        )
        task2 = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept="hashing"
        )
        self.assertIsNotNone(task1)
        self.assertIsNotNone(task2)
        self.assertEqual(task1.id, task2.id)

        # Count active tasks for hashing in DB
        active_count = db.query(AdaptiveRevisionTask).filter(
            AdaptiveRevisionTask.student_id == self.student_1_id,
            AdaptiveRevisionTask.course_id == self.course_1_id,
            AdaptiveRevisionTask.concept == "hashing",
            AdaptiveRevisionTask.status.in_(["pending", "in_progress", "overdue"])
        ).count()
        self.assertEqual(active_count, 1)
        db.close()

    def test_06_scheduling_intervals_are_correct(self):
        """6. Scheduling intervals are correct: seq 1 = 1 day, seq 2 = 3 days, seq 3 = 7 days."""
        self.assertEqual(SpacedRevisionService.get_interval_for_sequence(1), 1)
        self.assertEqual(SpacedRevisionService.get_interval_for_sequence(2), 3)
        self.assertEqual(SpacedRevisionService.get_interval_for_sequence(3), 7)

        db = self.SessionTesting()
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        task_seq1 = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="interval_test_seq1", sequence_number=1, force_reschedule=True
        )
        self.assertAlmostEqual((task_seq1.scheduled_date - now).total_seconds() / 86400, 1.0, delta=0.1)

        task_seq2 = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="interval_test_seq2", sequence_number=2, force_reschedule=True
        )
        self.assertAlmostEqual((task_seq2.scheduled_date - now).total_seconds() / 86400, 3.0, delta=0.1)

        task_seq3 = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="interval_test_seq3", sequence_number=3, force_reschedule=True
        )
        self.assertAlmostEqual((task_seq3.scheduled_date - now).total_seconds() / 86400, 7.0, delta=0.1)
        db.close()

    def test_07_starting_a_task_updates_its_status(self):
        """7. Starting a task updates its status to 'in_progress'."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="start_test", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        resp = self.client.post(f"/api/v1/adaptive/revision-tasks/{task_id}/start", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "in_progress")

        db = self.SessionTesting()
        reloaded = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        self.assertEqual(reloaded.status, "in_progress")
        db.close()

    def test_08_completing_a_task_does_not_automatically_increase_mastery(self):
        """8. Completing a task does NOT automatically increase mastery."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["complete_no_boost"] = {"score": 0.35, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="complete_no_boost", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        # Complete task via API
        resp = self.client.post(f"/api/v1/adaptive/revision-tasks/{task_id}/complete", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "completed")

        # Check mastery in DB
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        score_after = float(profile.concept_mastery["complete_no_boost"]["score"])
        # Mastery must remain strictly unchanged at 0.35
        self.assertEqual(score_after, 0.35)
        db.close()

    def test_09_reassessment_updates_mastery_through_existing_service(self):
        """9. Reassessment updates mastery through LearningProfileService."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        initial_score = 0.30
        current_map["reassess_test"] = {"score": initial_score, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="reassess_test", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        # Submit reassessment with 85% score
        resp = self.client.post(
            f"/api/v1/adaptive/revision-tasks/{task_id}/reassess",
            json={"score_percentage": 85.0},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["reassessment_score"], 85.0)

        # Confirm mastery was updated through LearningProfileService (+0.12 for quiz_correct)
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        new_score = float(profile.concept_mastery["reassess_test"]["score"])
        self.assertAlmostEqual(new_score, initial_score + 0.12, places=3)
        db.close()

    def test_10_failed_reassessment_schedules_another_revision_appropriately(self):
        """10. Failed reassessment (< 75%) schedules another revision at the next sequence."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["fail_reassess"] = {"score": 0.20, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="fail_reassess", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/revision-tasks/{task_id}/reassess",
            json={"score_percentage": 40.0},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["next_revision_scheduled"])

        db = self.SessionTesting()
        next_task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == data["next_revision_task_id"]).first()
        self.assertIsNotNone(next_task)
        self.assertEqual(next_task.sequence_number, 2)
        self.assertEqual(next_task.priority, "high")
        db.close()

    def test_11_successful_reassessment_updates_next_revision_schedule_appropriately(self):
        """11. Successful reassessment updates schedule with low priority retention reinforcement."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["pass_reassess"] = {"score": 0.70, "attempts": 2}
        profile.concept_mastery = current_map
        db.commit()

        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="pass_reassess", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/revision-tasks/{task_id}/reassess",
            json={"score_percentage": 95.0},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        db = self.SessionTesting()
        next_task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == data["next_revision_task_id"]).first()
        if next_task:
            self.assertEqual(next_task.sequence_number, 2)
            self.assertEqual(next_task.priority, "low")
        db.close()

    def test_12_cancelled_tasks_do_not_remain_active(self):
        """12. Cancelled tasks do not remain active and permit rescheduling."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="cancel_test", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        resp = self.client.post(f"/api/v1/adaptive/revision-tasks/{task_id}/cancel", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "cancelled")

        db = self.SessionTesting()
        # Verify no active task remains for cancel_test
        active = SpacedRevisionService.get_active_task(db, self.student_1_id, self.course_1_id, "cancel_test")
        self.assertIsNone(active)
        db.close()

    def test_13_overdue_tasks_are_identified_correctly(self):
        """13. Overdue tasks (scheduled_date < now) are identified and marked 'overdue'."""
        db = self.SessionTesting()
        past_date = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=2)
        task = AdaptiveRevisionTask(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="overdue_concept",
            priority="medium",
            scheduled_date=past_date,
            status="pending",
            sequence_number=1,
            created_at=past_date - timedelta(days=1)
        )
        db.add(task)
        db.commit()
        db.refresh(task)
        task_id = task.id
        db.close()

        # Query revision plan via API, which dynamically calculates overdue without mutating DB
        resp = self.client.get("/api/v1/adaptive/revision-plan", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertGreaterEqual(data["overdue_count"], 1)
        overdue_in_resp = next((t for t in data["tasks"] if t["id"] == task_id), None)
        self.assertIsNotNone(overdue_in_resp)
        self.assertEqual(overdue_in_resp["status"], "overdue")

        # Background process / sweeper explicitly updates DB
        db = self.SessionTesting()
        SpacedRevisionService.update_overdue_tasks(db)
        reloaded = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        self.assertEqual(reloaded.status, "overdue")
        db.close()

    def test_14_students_cannot_access_another_students_tasks(self):
        """14. Students cannot access or mutate another student's revision tasks."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="rbac_task", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        # Student 2 attempts to start Student 1's task -> 403 Forbidden
        resp1 = self.client.post(f"/api/v1/adaptive/revision-tasks/{task_id}/start", headers=self.auth_s2)
        self.assertEqual(resp1.status_code, 403)

        # Student 2 attempts to complete Student 1's task -> 403 Forbidden
        resp2 = self.client.post(f"/api/v1/adaptive/revision-tasks/{task_id}/complete", headers=self.auth_s2)
        self.assertEqual(resp2.status_code, 403)

        # Student 2 attempts to reassess Student 1's task -> 403 Forbidden
        resp3 = self.client.post(
            f"/api/v1/adaptive/revision-tasks/{task_id}/reassess",
            json={"score_percentage": 90.0},
            headers=self.auth_s2
        )
        self.assertEqual(resp3.status_code, 403)

        # Student 2 attempts to view Student 1's revision plan -> 403 Forbidden
        resp4 = self.client.get(f"/api/v1/adaptive/revision-plan?student_id={self.student_1_id}", headers=self.auth_s2)
        self.assertEqual(resp4.status_code, 403)

    def test_15_teachers_cannot_access_unauthorized_course_revision_data(self):
        """15. Teachers cannot access revision data for courses they do not teach."""
        # Teacher Rev teaches Course 1, but NOT Course 2
        resp = self.client.get(
            f"/api/v1/adaptive/revision-plan?course_id={self.course_2_id}&student_id={self.student_1_id}",
            headers=self.auth_teacher
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("not authorized", resp.json()["detail"].lower())

    def test_16_migration_upgrade_and_downgrade_preserve_existing_data(self):
        """16. Migration upgrade and downgrade preserve existing data."""
        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
            temp_db = tf.name

        eng = None
        try:
            db_uri = f"sqlite:///{temp_db.replace(os.sep, '/')}"
            cfg = Config(str(BACKEND_DIR / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
            cfg.set_main_option("sqlalchemy.url", db_uri)

            # 1. Upgrade to Stage 1 revision 8b9f0a1c2d3e
            command.upgrade(cfg, "8b9f0a1c2d3e")

            # Seed pre-existing records
            eng = create_engine(db_uri)
            with eng.begin() as conn:
                conn.execute(text(
                    "INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active) "
                    "VALUES (8001, 'rev_mig_user@eduflow.test', 'rev_user', 'Rev User', 'hash', 'student', 1)"
                ))
                conn.execute(text(
                    "INSERT INTO courses (id, title, description, teacher_id) "
                    "VALUES (9001, 'Migration Test Course', 'Desc', 8001)"
                ))

            # 2. Upgrade to Phase 5 Stage 2 revision 9c0a1b2c3d4e
            command.upgrade(cfg, "9c0a1b2c3d4e")

            # Check that adaptive_revision_tasks exists and existing data is intact
            with eng.begin() as conn:
                user_res = conn.execute(text("SELECT email FROM users WHERE id = 8001")).scalar()
                self.assertEqual(user_res, "rev_mig_user@eduflow.test")
                course_res = conn.execute(text("SELECT title FROM courses WHERE id = 9001")).scalar()
                self.assertEqual(course_res, "Migration Test Course")

                # Insert a revision task into the newly created table
                conn.execute(text(
                    "INSERT INTO adaptive_revision_tasks (id, student_id, course_id, concept, priority, scheduled_date, status, sequence_number, created_at, reassessment_required) "
                    "VALUES (1, 8001, 9001, 'Binary Search', 'medium', '2026-11-25 00:00:00', 'pending', 1, '2026-11-24 00:00:00', 1)"
                ))
                task_concept = conn.execute(text("SELECT concept FROM adaptive_revision_tasks WHERE id = 1")).scalar()
                self.assertEqual(task_concept, "Binary Search")

            # 3. Downgrade back to 8b9f0a1c2d3e
            command.downgrade(cfg, "8b9f0a1c2d3e")

            insp = inspect(eng)
            tables = insp.get_table_names()
            self.assertNotIn("adaptive_revision_tasks", tables)
            self.assertIn("course_concept_prerequisites", tables)
            self.assertIn("courses", tables)
            self.assertIn("users", tables)

            # Check that user and course survived downgrade
            with eng.begin() as conn:
                user_survived = conn.execute(text("SELECT email FROM users WHERE id = 8001")).scalar()
                self.assertEqual(user_survived, "rev_mig_user@eduflow.test")

        finally:
            if eng is not None:
                eng.dispose()
            if os.path.exists(temp_db):
                try:
                    os.remove(temp_db)
                except Exception:
                    pass


if __name__ == "__main__":
    unittest.main()
