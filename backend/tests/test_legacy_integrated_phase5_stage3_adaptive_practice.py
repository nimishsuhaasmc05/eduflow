import os
import sys
import unittest
import tempfile
from pathlib import Path
from datetime import datetime, timedelta, timezone
from sqlalchemy import create_engine, text, inspect
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient
from alembic.config import Config
from alembic import command

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Ensure backend root is on sys.path
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment, VideoKnowledge
from app.models.learner_profile import LearnerProfile
from app.models.revision_task import AdaptiveRevisionTask
from app.models.practice import AdaptivePracticeSession, StudentQuestionHistory, InterventionOutcomeEvaluation
from app.core.security import create_access_token, get_password_hash
from app.services.adaptive_practice_service import AdaptivePracticeService, InsufficientContentError
from app.services.intervention_outcome_service import InterventionOutcomeService
from app.services.learning_profile_service import LearningProfileService
from app.services.spaced_revision_service import SpacedRevisionService
from main import app


class Phase5Stage3AdaptivePracticeTest(unittest.TestCase):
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
        cls.admin_id = 3101
        cls.teacher_id = 3102
        cls.other_teacher_id = 3103
        cls.student_1_id = 3104
        cls.student_2_id = 3105

        admin = User(
            id=cls.admin_id, email="admin_p3@eduflow.test", username="admin_p3",
            full_name="Admin P3", role="admin", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        teacher = User(
            id=cls.teacher_id, email="teacher_p3@eduflow.test", username="teacher_p3",
            full_name="Teacher P3", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        other_teacher = User(
            id=cls.other_teacher_id, email="other_t_p3@eduflow.test", username="other_t_p3",
            full_name="Other Teacher P3", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_1 = User(
            id=cls.student_1_id, email="student_p3_1@eduflow.test", username="student_p3_1",
            full_name="Student P3 One", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_2 = User(
            id=cls.student_2_id, email="student_p3_2@eduflow.test", username="student_p3_2",
            full_name="Student P3 Two", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        db.add_all([admin, teacher, other_teacher, student_1, student_2])

        # Courses
        cls.course_1_id = 3201
        cls.course_2_id = 3202
        cls.course_empty_id = 3203

        c1 = Course(
            id=cls.course_1_id, title="Data Structures and Algorithms",
            description="Comprehensive algorithms course covering recursion, trees, and dynamic programming.",
            teacher_id=cls.teacher_id
        )
        c2 = Course(
            id=cls.course_2_id, title="Operating Systems Internals",
            description="Kernel architecture, memory paging, and concurrency controls.",
            teacher_id=cls.other_teacher_id
        )
        c_empty = Course(
            id=cls.course_empty_id, title="Empty Course",
            description="",  # Completely empty content
            teacher_id=cls.teacher_id
        )
        db.add_all([c1, c2, c_empty])

        # Modules for Course 1
        cls.mod_1_id = 3301
        cls.mod_2_id = 3302
        m1 = Module(
            id=cls.mod_1_id, course_id=cls.course_1_id, title="Recursion & Call Stacks",
            description="Explains call stack frames, base cases, and divide-and-conquer recurrence relations.",
            transcript="In recursion, every function call adds a frame to the execution call stack. Base cases prevent infinite loops.",
            order=1
        )
        m2 = Module(
            id=cls.mod_2_id, course_id=cls.course_1_id, title="Binary Search Trees",
            description="BST invariant: left subtree contains smaller keys, right contains larger keys.",
            transcript="Binary search trees enforce an ordering invariant allowing logarithmic search, insertion, and deletion.",
            order=2
        )
        db.add_all([m1, m2])

        # VideoKnowledge for Module 1
        vk1 = VideoKnowledge(
            id=3501, course_id=cls.course_1_id, module_id=cls.mod_1_id,
            video_url="https://example.com/recursion.mp4",
            detected_topic="Recursion Fundamentals",
            summary="Recursive call frames and base condition mechanics.",
            concepts=["Recursion", "Call Stack"],
            definitions={"Recursion": "A method where the solution depends on solutions to smaller instances of the same problem."}
        )
        db.add(vk1)

        # Enrollments
        enr1 = Enrollment(id=3401, student_id=cls.student_1_id, course_id=cls.course_1_id, progress_percentage=25.0)
        enr2 = Enrollment(id=3402, student_id=cls.student_2_id, course_id=cls.course_1_id, progress_percentage=50.0)
        enr3 = Enrollment(id=3403, student_id=cls.student_1_id, course_id=cls.course_empty_id, progress_percentage=0.0)
        db.add_all([enr1, enr2, enr3])

        db.commit()
        db.close()

        # Auth tokens
        cls.admin_token = create_access_token("admin_p3@eduflow.test", role="admin")
        cls.teacher_token = create_access_token("teacher_p3@eduflow.test", role="teacher")
        cls.other_teacher_token = create_access_token("other_t_p3@eduflow.test", role="teacher")
        cls.student_1_token = create_access_token("student_p3_1@eduflow.test", role="student")
        cls.student_2_token = create_access_token("student_p3_2@eduflow.test", role="student")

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

    def test_01_weak_concepts_receive_appropriate_practice(self):
        """1. Weak concepts (mastery <= 0.40) automatically receive 'Easy' practice."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.concept_mastery = {"recursion": {"score": 0.25, "attempts": 2}}
        db.commit()

        # Generate practice session without specifying difficulty
        diff = AdaptivePracticeService.resolve_difficulty(db, self.student_1_id, self.course_1_id, "recursion")
        self.assertEqual(diff, "Easy")

        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "concept": "recursion"},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertEqual(data["difficulty"], "Easy")
        self.assertEqual(data["concept"], "recursion")
        db.close()

    def test_02_in_progress_concepts_receive_appropriate_difficulty(self):
        """2. In-progress concepts (0.40 < mastery < 0.75) receive 'Medium' practice."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["binary search trees"] = {"score": 0.55, "attempts": 3}
        profile.concept_mastery = current_map
        db.commit()

        diff = AdaptivePracticeService.resolve_difficulty(db, self.student_1_id, self.course_1_id, "binary search trees")
        self.assertEqual(diff, "Medium")

        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "concept": "binary search trees"},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.json()["difficulty"], "Medium")
        db.close()

    def test_03_mastered_concepts_receive_optional_harder_practice(self):
        """3. Mastered concepts (mastery >= 0.75) receive 'Hard' practice."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["call stack"] = {"score": 0.85, "attempts": 5}
        profile.concept_mastery = current_map
        db.commit()

        diff = AdaptivePracticeService.resolve_difficulty(db, self.student_1_id, self.course_1_id, "call stack")
        self.assertEqual(diff, "Hard")

        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "concept": "call stack"},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.json()["difficulty"], "Hard")
        db.close()

    def test_04_question_generation_uses_actual_course_content(self):
        """4. Question generation strictly grounds questions in course content."""
        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "concept": "Recursion", "num_questions": 2},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        questions = data["questions"]
        self.assertEqual(len(questions), 2)
        for q in questions:
            self.assertIsNotNone(q["id"])
            self.assertIn("Recursion", q["concept"])
            self.assertIsNotNone(q["source_reference"])
            self.assertIn("Course #3201", q["source_reference"])

    def test_05_insufficient_source_content_is_handled_safely(self):
        """5. Insufficient course content raises a clear error and rejects question generation."""
        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_empty_id, "concept": "Nonexistent Topic"},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 400)
        detail = resp.json()["detail"].lower()
        self.assertTrue(
            "insufficient course content" in detail
            or ("not covered in course" in detail and "course-grounded content" in detail),
            f"Unexpected 400 error detail: {resp.json()['detail']}",
        )

    def test_06_previously_attempted_questions_are_appropriately_deduplicated(self):
        """6. Previously attempted questions are persistently tracked and deduplicated."""
        db = self.SessionTesting()
        # Seed a persistent question history entry for Student 1
        known_hash = "hash_recursion_q1"
        sqh = StudentQuestionHistory(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="Recursion",
            question_hash=known_hash,
            difficulty="Easy"
        )
        db.add(sqh)
        db.commit()

        seen_hashes = AdaptivePracticeService.get_seen_question_hashes(
            db, self.student_1_id, self.course_1_id, "Recursion"
        )
        self.assertIn(known_hash, seen_hashes)

        # Generate practice: QuizAgent excludes known_hash
        session = AdaptivePracticeService.generate_practice_session(
            db=db,
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="Recursion",
            num_questions=2
        )
        generated_hashes = [q["id"] for q in session.questions_data]
        self.assertNotIn(known_hash, generated_hashes)
        db.close()

    def test_07_different_students_have_isolated_practice_histories(self):
        """7. Different students maintain isolated question histories and sessions."""
        db = self.SessionTesting()
        s1_hashes = AdaptivePracticeService.get_seen_question_hashes(db, self.student_1_id, self.course_1_id)
        s2_hashes = AdaptivePracticeService.get_seen_question_hashes(db, self.student_2_id, self.course_1_id)
        # Student 2 should not have Student 1's seeded hash
        self.assertNotIn("hash_recursion_q1", s2_hashes)
        db.close()

    def test_08_practice_submission_is_evaluated_correctly(self):
        """8. Practice submission accurately evaluates answers and computes scores."""
        db = self.SessionTesting()
        session = AdaptivePracticeService.generate_practice_session(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Recursion", num_questions=2
        )
        s_id = session.id
        q0_correct = session.questions_data[0]["correct_option_index"]
        q1_wrong = (session.questions_data[1]["correct_option_index"] + 1) % 4
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/practice/{s_id}/submit",
            json={"answers": [q0_correct, q1_wrong]},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["total_questions"], 2)
        self.assertEqual(data["correct_answers"], 1)
        self.assertEqual(data["score_percentage"], 50.0)
        self.assertTrue(data["results"][0]["is_correct"])
        self.assertFalse(data["results"][1]["is_correct"])

    def test_09_explanations_are_returned_after_submission(self):
        """9. Question explanations and correct option indices are returned after submission."""
        db = self.SessionTesting()
        session = AdaptivePracticeService.generate_practice_session(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Binary Search Trees", num_questions=1
        )
        s_id = session.id
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/practice/{s_id}/submit",
            json={"answers": [0]},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        results = resp.json()["results"]
        self.assertEqual(len(results), 1)
        self.assertIsNotNone(results[0]["explanation"])
        self.assertIn("correct_option_index", results[0])

    def test_10_practice_attempts_update_the_existing_learner_profile(self):
        """10. Practice attempt updates concept mastery in LearnerProfile strictly via LearningProfileService."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        initial_score = 0.40
        current_map["profile_sync_test"] = {"score": initial_score, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        session = AdaptivePracticeSession(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="profile_sync_test",
            difficulty="Easy",
            num_questions=1,
            questions_data=[{
                "id": "hash_sync_1", "question": "Q1?", "options": ["A", "B"],
                "correct_option_index": 0, "explanation": "Expl"
            }],
            status="generated"
        )
        db.add(session)
        db.commit()
        s_id = session.id
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/practice/{s_id}/submit",
            json={"answers": [0]},  # 100% correct -> quiz_correct (+0.12)
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)

        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        new_score = float(profile.concept_mastery["profile_sync_test"]["score"])
        self.assertAlmostEqual(new_score, initial_score + 0.12, places=3)
        db.close()

    def test_11_revision_tasks_are_correctly_associated_with_practice(self):
        """11. Revision tasks are correctly associated with practice and receive reassessment results."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Recursion", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        # Generate practice associated with this revision task
        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "revision_task_id": task_id, "num_questions": 1},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        p_id = resp.json()["practice_id"]

        # Submit practice with 100% score
        db = self.SessionTesting()
        session = db.query(AdaptivePracticeSession).filter(AdaptivePracticeSession.id == p_id).first()
        c_idx = session.questions_data[0]["correct_option_index"]
        db.close()

        resp_sub = self.client.post(
            f"/api/v1/adaptive/practice/{p_id}/submit",
            json={"answers": [c_idx]},
            headers=self.auth_s1
        )
        self.assertEqual(resp_sub.status_code, 200)
        self.assertEqual(resp_sub.json()["associated_revision_task_id"], task_id)

        db = self.SessionTesting()
        reloaded_task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        self.assertEqual(reloaded_task.reassessment_score, 100.0)
        self.assertEqual(reloaded_task.status, "completed")
        db.close()

    def test_12_difficulty_does_not_increase_after_one_correct_answer(self):
        """12. Difficulty does NOT increase after a single correct answer (requires >= 2 consistent sessions)."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        current_map = dict(profile.concept_mastery or {})
        current_map["difficulty_barrier"] = {"score": 0.35, "attempts": 1}
        profile.concept_mastery = current_map
        db.commit()

        # Add single successful session on Easy
        s1 = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept="difficulty_barrier",
            difficulty="Easy", num_questions=2, score_percentage=100.0, status="completed",
            questions_data=[], completed_at=datetime.now(timezone.utc).replace(tzinfo=None)
        )
        db.add(s1)
        db.commit()

        # Resolve difficulty: should remain 'Easy' because count is 1, not >= 2
        diff = AdaptivePracticeService.resolve_difficulty(db, self.student_1_id, self.course_1_id, "difficulty_barrier")
        self.assertEqual(diff, "Easy")

        # Add second successful session on Easy
        s2 = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept="difficulty_barrier",
            difficulty="Easy", num_questions=2, score_percentage=90.0, status="completed",
            questions_data=[], completed_at=datetime.now(timezone.utc).replace(tzinfo=None)
        )
        db.add(s2)
        db.commit()

        # Resolve difficulty: now with 2 sessions >= 80%, it promotes to 'Medium'
        diff2 = AdaptivePracticeService.resolve_difficulty(db, self.student_1_id, self.course_1_id, "difficulty_barrier")
        self.assertEqual(diff2, "Medium")
        db.close()

    def test_13_invalid_practice_ids_are_rejected(self):
        """13. Invalid practice session IDs return HTTP 404."""
        resp = self.client.post(
            "/api/v1/adaptive/practice/999999/submit",
            json={"answers": [0]},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 404)

    def test_14_students_cannot_submit_another_students_practice(self):
        """14. Student A cannot submit answers for Student B's practice session."""
        db = self.SessionTesting()
        session = AdaptivePracticeService.generate_practice_session(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Recursion", num_questions=1
        )
        s_id = session.id
        db.close()

        # Student 2 attempts to submit Student 1's practice session
        resp = self.client.post(
            f"/api/v1/adaptive/practice/{s_id}/submit",
            json={"answers": [0]},
            headers=self.auth_s2
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("do not own", resp.json()["detail"].lower())

    def test_15_teachers_cannot_access_unauthorized_course_analytics(self):
        """15. Teachers cannot access practice history or outcomes for unauthorized courses."""
        # Teacher Rev teaches Course 1, but NOT Course 2
        resp = self.client.get(
            f"/api/v1/adaptive/practice/history?course_id={self.course_2_id}&student_id={self.student_1_id}",
            headers=self.auth_teacher
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("not authorized", resp.json()["detail"].lower())

    def test_16_comparable_pre_and_post_intervention_scores_are_calculated_correctly(self):
        """16. Comparable pre- and post-intervention scores are calculated correctly with evidence phrasing."""
        db = self.SessionTesting()
        concept = "Paging Invariants"

        # Baseline session: 40%
        s_pre = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=5, score_percentage=40.0, status="completed",
            questions_data=[], completed_at=datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=2)
        )
        # Post-intervention session: 80%
        s_post = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=5, score_percentage=80.0, status="completed",
            questions_data=[], completed_at=datetime.now(timezone.utc).replace(tzinfo=None)
        )
        db.add_all([s_pre, s_post])
        db.commit()

        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept=concept
        )
        self.assertTrue(eval_res["sufficient_data"])
        self.assertEqual(eval_res["pre_score"], 40.0)
        self.assertEqual(eval_res["post_score"], 80.0)
        self.assertEqual(eval_res["score_delta"], 40.0)
        self.assertTrue(eval_res["target_met"])
        self.assertIn("improvement observed after intervention", eval_res["outcome_summary"].lower())
        db.close()

    def test_17_insufficient_evidence_does_not_produce_misleading_improvement_claims(self):
        """17. Insufficient evidence returns 'Not enough data to evaluate improvement.' without false claims."""
        db = self.SessionTesting()
        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept="Completely Untested Concept"
        )
        self.assertFalse(eval_res["sufficient_data"])
        self.assertEqual(eval_res["outcome_summary"], "Not enough data to evaluate improvement.")
        self.assertIsNone(eval_res["score_delta"])
        db.close()

    def test_18_migration_upgrade_and_downgrade_preserve_existing_data(self):
        """18. Migration a1b2c3d4e5f6 upgrade and downgrade preserve existing data."""
        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tf:
            temp_db = tf.name

        eng = None
        try:
            db_uri = f"sqlite:///{temp_db.replace(os.sep, '/')}"
            cfg = Config(str(BACKEND_DIR / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
            cfg.set_main_option("sqlalchemy.url", db_uri)

            # 1. Upgrade to Stage 2 revision 9c0a1b2c3d4e
            command.upgrade(cfg, "9c0a1b2c3d4e")

            # Seed pre-existing records
            eng = create_engine(db_uri)
            with eng.begin() as conn:
                conn.execute(text(
                    "INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active) "
                    "VALUES (9101, 'stage3_mig@eduflow.test', 'stage3_u', 'Stage3 User', 'hash', 'student', 1)"
                ))
                conn.execute(text(
                    "INSERT INTO courses (id, title, description, teacher_id) "
                    "VALUES (9201, 'Stage3 Preservation Course', 'Desc', 9101)"
                ))

            # 2. Upgrade to Phase 5 Stage 3 revision a1b2c3d4e5f6
            command.upgrade(cfg, "a1b2c3d4e5f6")

            # Check that new tables exist and existing data is intact
            with eng.begin() as conn:
                user_res = conn.execute(text("SELECT email FROM users WHERE id = 9101")).scalar()
                self.assertEqual(user_res, "stage3_mig@eduflow.test")
                course_res = conn.execute(text("SELECT title FROM courses WHERE id = 9201")).scalar()
                self.assertEqual(course_res, "Stage3 Preservation Course")

                # Insert into new tables
                conn.execute(text(
                    "INSERT INTO adaptive_practice_sessions (id, student_id, course_id, concept, difficulty, num_questions, status, questions_data) "
                    "VALUES (1, 9101, 9201, 'Recursion', 'Easy', 2, 'generated', '[]')"
                ))
                conn.execute(text(
                    "INSERT INTO student_question_history (id, student_id, course_id, concept, question_hash, difficulty) "
                    "VALUES (1, 9101, 9201, 'Recursion', 'hash_test_123', 'Easy')"
                ))
                conn.execute(text(
                    "INSERT INTO intervention_outcome_evaluations (id, student_id, course_id, concept, intervention_type, outcome_summary) "
                    "VALUES (1, 9101, 9201, 'Recursion', 'adaptive_practice', 'Summary')"
                ))

                session_concept = conn.execute(text("SELECT concept FROM adaptive_practice_sessions WHERE id = 1")).scalar()
                self.assertEqual(session_concept, "Recursion")

            # 3. Downgrade back to 9c0a1b2c3d4e
            command.downgrade(cfg, "9c0a1b2c3d4e")

            insp = inspect(eng)
            tables = insp.get_table_names()
            self.assertNotIn("adaptive_practice_sessions", tables)
            self.assertNotIn("student_question_history", tables)
            self.assertNotIn("intervention_outcome_evaluations", tables)
            self.assertIn("adaptive_revision_tasks", tables)
            self.assertIn("course_concept_prerequisites", tables)
            self.assertIn("courses", tables)
            self.assertIn("users", tables)

            # Check that user and course survived downgrade
            with eng.begin() as conn:
                user_survived = conn.execute(text("SELECT email FROM users WHERE id = 9101")).scalar()
                self.assertEqual(user_survived, "stage3_mig@eduflow.test")

        finally:
            if eng is not None:
                eng.dispose()
            if os.path.exists(temp_db):
                try:
                    os.remove(temp_db)
                except Exception:
                    pass

    def test_19_revision_plan_get_does_not_mutate_database_state(self):
        """19. Section 9 Correction: GET /revision-plan must NOT unexpectedly mutate database records."""
        db = self.SessionTesting()
        # Seed an overdue task in DB with status 'pending' and scheduled_date in the past
        past_date = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=5)
        task = AdaptiveRevisionTask(
            student_id=self.student_1_id,
            course_id=self.course_1_id,
            concept="immutable_read_test",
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
        initial_tasks_count = db.query(AdaptiveRevisionTask).count()
        db.close()

        # Call GET /revision-plan
        resp = self.client.get("/api/v1/adaptive/revision-plan", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        # In response, overdue is dynamically reflected
        self.assertGreaterEqual(data["overdue_count"], 1)

        # In database, the task MUST REMAIN in its original status 'pending' (zero DB mutation on GET)
        db = self.SessionTesting()
        db_task = db.query(AdaptiveRevisionTask).filter(AdaptiveRevisionTask.id == task_id).first()
        self.assertEqual(db_task.status, "pending")

        # Total tasks count in DB must be exactly unchanged (no accidental auto-scheduling on GET)
        after_count = db.query(AdaptiveRevisionTask).count()
        self.assertEqual(initial_tasks_count, after_count)
        db.close()


if __name__ == "__main__":
    unittest.main()
