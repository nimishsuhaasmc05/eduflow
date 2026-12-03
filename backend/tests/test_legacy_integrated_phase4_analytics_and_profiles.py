import os
import sys
import unittest
from datetime import datetime
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.learner_profile import LearnerProfile
from app.models.learning_signals import (
    LearningSignalEvent, ComprehensionFeedback, AdaptiveDecisionLog
)
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt
from app.core.security import create_access_token, get_password_hash
from app.services.learning_profile_service import LearningProfileService
from main import app

class Phase4AnalyticsAndProfilesTest(unittest.TestCase):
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

        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)

        db = cls.SessionTesting()

        # Users
        cls.admin_id = 1001
        cls.teacher_id = 1002
        cls.other_teacher_id = 1003
        cls.student_id = 1004
        cls.student_two_id = 1005
        cls.student_empty_id = 1006

        admin_user = User(
            id=cls.admin_id,
            email="admin_phase4@eduflow.test",
            username="admin_phase4",
            full_name="Admin Phase4",
            role="admin",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )
        teacher_user = User(
            id=cls.teacher_id,
            email="teacher_phase4@eduflow.test",
            username="teacher_phase4",
            full_name="Teacher Phase4",
            role="teacher",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )
        other_teacher_user = User(
            id=cls.other_teacher_id,
            email="other_teacher@eduflow.test",
            username="other_teacher",
            full_name="Other Teacher",
            role="teacher",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )
        student_user = User(
            id=cls.student_id,
            email="student_phase4@eduflow.test",
            username="student_phase4",
            full_name="Student Phase4",
            role="student",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )
        student_two = User(
            id=cls.student_two_id,
            email="student_two@eduflow.test",
            username="student_two",
            full_name="Student Two",
            role="student",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )
        student_empty = User(
            id=cls.student_empty_id,
            email="student_empty@eduflow.test",
            username="student_empty",
            full_name="Student Empty",
            role="student",
            hashed_password=get_password_hash("pass123"),
            is_active=True,
            is_verified=True
        )

        db.add_all([admin_user, teacher_user, other_teacher_user, student_user, student_two, student_empty])
        db.commit()

        # Courses
        cls.course_id = 2001
        cls.other_course_id = 2002

        course1 = Course(
            id=cls.course_id,
            title="Neural Networks & Deep Learning",
            description="Deep learning fundamentals",
            teacher_id=cls.teacher_id,
            status="published"
        )
        course2 = Course(
            id=cls.other_course_id,
            title="Database Architecture",
            description="PostgreSQL and Distributed DBs",
            teacher_id=cls.other_teacher_id,
            status="published"
        )
        db.add_all([course1, course2])
        db.commit()

        # Course Module
        module1 = Module(
            id=3001,
            course_id=cls.course_id,
            title="Introduction to Backpropagation",
            description="Gradient descent and chain rule",
            order=1
        )
        db.add(module1)
        db.commit()

        # Enrollments
        enrollment1 = Enrollment(
            student_id=cls.student_id,
            course_id=cls.course_id,
            progress_percentage=85.0,
            is_completed=True
        )
        enrollment2 = Enrollment(
            student_id=cls.student_two_id,
            course_id=cls.course_id,
            progress_percentage=40.0,
            is_completed=False
        )
        db.add_all([enrollment1, enrollment2])
        db.commit()

        # Seed LearnerProfile for student 1
        profile1 = LearnerProfile(
            user_id=cls.student_id,
            preferred_explanation_style="step_by_step",
            learning_pace="Adaptive",
            concept_mastery={
                "backpropagation": {"score": 0.35, "attempts": 2, "last_updated": "2026-11-24T10:00:00Z"},
                "activation functions": {"score": 0.88, "attempts": 4, "last_updated": "2026-11-24T10:00:00Z"},
                "gradient descent": {"score": 0.65, "attempts": 3, "last_updated": "2026-11-24T10:00:00Z"}
            },
            misunderstood_concepts=["backpropagation"],
            learning_difficulties=["chain rule application in backpropagation"],
            revision_required=["backpropagation"],
            avg_quiz_score=75.0,
            total_quizzes_completed=2
        )
        # Seed LearnerProfile for student 2 (also struggling with backpropagation)
        profile2 = LearnerProfile(
            user_id=cls.student_two_id,
            preferred_explanation_style="practical_examples",
            learning_pace="Adaptive",
            concept_mastery={
                "backpropagation": {"score": 0.30, "attempts": 2, "last_updated": "2026-11-24T10:00:00Z"},
                "gradient descent": {"score": 0.50, "attempts": 1, "last_updated": "2026-11-24T10:00:00Z"}
            },
            misunderstood_concepts=["backpropagation"],
            learning_difficulties=["matrix dimensions in backward pass"],
            revision_required=["backpropagation"],
            avg_quiz_score=50.0,
            total_quizzes_completed=1
        )
        db.add_all([profile1, profile2])
        db.commit()

        # Seed ComprehensionFeedback & AdaptiveDecisionLog for preferences and evidence
        feedback1 = ComprehensionFeedback(
            student_id=cls.student_id,
            course_id=cls.course_id,
            module_id=3001,
            feedback_type="need_example",
            concept="backpropagation"
        )
        feedback2 = ComprehensionFeedback(
            student_id=cls.student_id,
            course_id=cls.course_id,
            module_id=3001,
            feedback_type="understood",
            concept="activation functions"
        )
        db.add_all([feedback1, feedback2])

        decision1 = AdaptiveDecisionLog(
            student_id=cls.student_id,
            course_id=cls.course_id,
            module_id=3001,
            decision_type="give_example",
            concept="backpropagation",
            rationale="Student requested example for chain rule",
            confidence=0.85,
            recommended_action="Provide concrete numerical backpropagation walkthrough"
        )
        db.add(decision1)

        # Seed Quiz & Attempts
        quiz = Quiz(id=4001, course_id=cls.course_id, module_id=3001, title="Backprop & Descent Quiz")
        db.add(quiz)
        db.commit()

        attempt1 = QuizAttempt(
            quiz_id=4001,
            student_id=cls.student_id,
            score_percentage=60.0,
            total_questions=5,
            correct_answers=3
        )
        attempt2 = QuizAttempt(
            quiz_id=4001,
            student_id=cls.student_id,
            score_percentage=85.0,
            total_questions=5,
            correct_answers=4
        )
        db.add_all([attempt1, attempt2])
        db.commit()

        db.close()

        # Auth Tokens
        cls.admin_token = create_access_token("admin_phase4@eduflow.test", role="admin")
        cls.teacher_token = create_access_token("teacher_phase4@eduflow.test", role="teacher")
        cls.other_teacher_token = create_access_token("other_teacher@eduflow.test", role="teacher")
        cls.student_token = create_access_token("student_phase4@eduflow.test", role="student")
        cls.student_two_token = create_access_token("student_two@eduflow.test", role="student")
        cls.student_empty_token = create_access_token("student_empty@eduflow.test", role="student")

    def test_01_student_analytics_self(self):
        """Student should retrieve their own comprehensive learning intelligence."""
        res = self.client.get(
            "/api/v1/adaptive/student-analytics",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["student_id"], self.student_id)
        self.assertIn("concept_mastery_breakdown", data)
        self.assertIn("observed_learning_preferences", data)
        self.assertIn("learning_difficulties", data)
        self.assertIn("revision_recommendations", data)
        self.assertIn("narrative_summary", data)

        # Check concept breakdown structure
        concepts = {c["concept"]: c for c in data["concept_mastery_breakdown"]["all_concepts"]}
        self.assertIn("backpropagation", concepts)
        self.assertEqual(concepts["backpropagation"]["status"], "weak")
        self.assertIn("activation functions", concepts)
        self.assertEqual(concepts["activation functions"]["status"], "mastered")

        # Check revision recommendations prioritize struggling concept
        rec_concepts = [r["concept"] for r in data["revision_recommendations"]]
        self.assertIn("backpropagation", rec_concepts)
        backprop_rec = next(r for r in data["revision_recommendations"] if r["concept"] == "backpropagation")
        self.assertIn(backprop_rec["urgency"], ["high", "medium"])

    def test_02_student_analytics_empty_state_grounding(self):
        """Student with no prior learning telemetry should get grounded 'Not enough learning data yet.' response."""
        res = self.client.get(
            "/api/v1/adaptive/student-analytics",
            headers={"Authorization": f"Bearer {self.student_empty_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["student_id"], self.student_empty_id)
        self.assertEqual(data["concept_mastery_breakdown"]["all_concepts"], [])
        self.assertEqual(data["revision_recommendations"], [])
        self.assertEqual(data["narrative_summary"], "Not enough learning data yet.")

    def test_03_student_isolation_rbac(self):
        """A student cannot access another student's learning analytics."""
        res = self.client.get(
            f"/api/v1/adaptive/student-analytics/{self.student_id}",
            headers={"Authorization": f"Bearer {self.student_two_token}"}
        )
        self.assertEqual(res.status_code, 403)
        self.assertIn("own learning analytics", res.json()["detail"])

    def test_04_teacher_class_intelligence_ownership_enforcement(self):
        """Teacher can only access class intelligence for courses they teach."""
        # Own course -> 200 OK
        res = self.client.get(
            f"/api/v1/adaptive/class-intelligence/{self.course_id}",
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["course_id"], self.course_id)
        self.assertEqual(data["total_enrolled"], 2)
        self.assertIn("concept_mastery_distribution", data)
        self.assertIn("class_confusion_hotspots", data)
        self.assertIn("teaching_recommendations", data)
        self.assertIn("student_roster", data)

        # Other teacher's course -> 403 Forbidden
        res_other = self.client.get(
            f"/api/v1/adaptive/class-intelligence/{self.course_id}",
            headers={"Authorization": f"Bearer {self.other_teacher_token}"}
        )
        self.assertEqual(res_other.status_code, 403)

        # Student attempting to access class intelligence -> 403 Forbidden
        res_student = self.client.get(
            f"/api/v1/adaptive/class-intelligence/{self.course_id}",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_student.status_code, 403)

    def test_05_admin_platform_analytics(self):
        """Administrator platform analytics must aggregate metrics without exposing student personal concept data."""
        # Admin access -> 200 OK
        res = self.client.get(
            "/api/v1/admin/platform-analytics",
            headers={"Authorization": f"Bearer {self.admin_token}"}
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()

        self.assertIn("user_distribution", data)
        self.assertIn("course_metrics", data)
        self.assertIn("platform_activity", data)

        # Ensure no student personal concept data leaked in admin response
        self.assertNotIn("concept_breakdown", str(data))
        self.assertNotIn("misconceptions", str(data))

        # Check course performance comparison
        courses = {c["course_id"]: c for c in data["course_metrics"]["course_comparisons"]}
        self.assertIn(self.course_id, courses)
        self.assertEqual(courses[self.course_id]["total_enrolled"], 2)

        # Teacher / Student access to platform analytics -> 403 Forbidden
        res_t = self.client.get(
            "/api/v1/admin/platform-analytics",
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res_t.status_code, 403)

        res_s = self.client.get(
            "/api/v1/admin/platform-analytics",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_s.status_code, 403)

    def test_06_video_replay_never_decrements_mastery(self):
        """Verify video replay or asking a question does not decrement concept mastery."""
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_id)
        mastery_map = profile.concept_mastery or {}
        initial_score = float(mastery_map.get("backpropagation", {}).get("score", 0.5))

        # Replay evidence
        res = LearningProfileService.update_concept_mastery(
            db,
            student_id=self.student_id,
            concept="backpropagation",
            evidence_type="video_replay"
        )
        self.assertEqual(res["score"], initial_score)

        # Question asked evidence
        res2 = LearningProfileService.update_concept_mastery(
            db,
            student_id=self.student_id,
            concept="backpropagation",
            evidence_type="question_asked"
        )
        self.assertEqual(res2["score"], initial_score)
        db.close()

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.pop(get_db, None)

if __name__ == "__main__":
    unittest.main()
