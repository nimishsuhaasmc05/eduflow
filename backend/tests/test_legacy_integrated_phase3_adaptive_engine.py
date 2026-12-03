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
import app.models  # ensure all models registered
from app.models.user import User
from app.models.course import Course, Module, VideoKnowledge, Enrollment
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt
from app.models.learner_profile import LearnerProfile
from app.models.learning_signals import LearningSignalEvent, ComprehensionFeedback, AdaptiveDecisionLog
from app.models.ai_video import AIGeneratedVideo
from app.core.security import create_access_token, get_password_hash
from app.services.learning_profile_service import LearningProfileService
from app.services.adaptive_decision_engine import AdaptiveDecisionEngine
from app.core.gemini_key_manager import GeminiKeyManager, _KeyState
from app.schemas.ai import VideoExplainerQuery
from app.services.video_explainer_service import VideoExplainerService
from app.services.ai_video_service import AIVideoService
from main import app

class Phase3AdaptiveEngineTest(unittest.TestCase):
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

        # Seed Users
        db = cls.SessionTesting()
        cls.teacher_id = 101
        cls.student_id = 201
        cls.student_id_2 = 202

        teacher = User(
            id=cls.teacher_id,
            email="teacher_turing@eduflow.test",
            username="alan_turing",
            full_name="Alan Turing",
            role="teacher",
            hashed_password=get_password_hash("securepass123"),
            is_active=True,
            is_verified=True
        )
        student1 = User(
            id=cls.student_id,
            email="student_ada@eduflow.test",
            username="ada_lovelace",
            full_name="Ada Lovelace",
            role="student",
            hashed_password=get_password_hash("securepass123"),
            is_active=True,
            is_verified=True
        )
        student2 = User(
            id=cls.student_id_2,
            email="student_grace@eduflow.test",
            username="grace_hopper",
            full_name="Grace Hopper",
            role="student",
            hashed_password=get_password_hash("securepass123"),
            is_active=True,
            is_verified=True
        )
        db.add_all([teacher, student1, student2])

        # Seed Course & Module
        cls.course_id = 301
        cls.module_id = 401
        course = Course(
            id=cls.course_id,
            title="Advanced Algorithms & Data Structures",
            description="Comprehensive guide to algorithmic reasoning",
            teacher_id=cls.teacher_id,
            status="published"
        )
        module = Module(
            id=cls.module_id,
            course_id=cls.course_id,
            title="Binary Search Invariants",
            description="Divide and conquer logarithmic searching",
            video_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            source_type="youtube",
            transcript="00:00 Welcome to binary search. 01:00 We establish loop invariants. 02:00 Calculating mid index safely."
        )
        enrollment = Enrollment(student_id=cls.student_id, course_id=cls.course_id)
        db.add_all([course, module, enrollment])
        db.commit()
        db.close()

        cls.teacher_token = create_access_token(str(cls.teacher_id), role="teacher")
        cls.student_token = create_access_token(str(cls.student_id), role="student")
        cls.student2_token = create_access_token(str(cls.student_id_2), role="student")

    # --------------------------------------------------------------------------
    # Scenario 1: Learning profile creation
    # --------------------------------------------------------------------------
    def test_01_learning_profile_creation(self):
        db = self.SessionTesting()
        try:
            profile = LearningProfileService.get_or_create_profile(db, self.student_id)
            self.assertIsNotNone(profile)
            self.assertEqual(profile.user_id, self.student_id)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 2: Profile update
    # --------------------------------------------------------------------------
    def test_02_profile_update(self):
        db = self.SessionTesting()
        try:
            LearningProfileService.update_preferred_style(db, self.student_id, "Visual/Step-by-Step")
            profile = LearningProfileService.get_or_create_profile(db, self.student_id)
            self.assertEqual(profile.preferred_explanation_style, "Visual/Step-by-Step")
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 3: Concept mastery calculation (from quiz evidence)
    # --------------------------------------------------------------------------
    def test_03_concept_mastery_calculation(self):
        db = self.SessionTesting()
        try:
            attempt = {
                "questions": [
                    {"concept": "binary search", "correct": True, "partial": False},
                    {"concept": "binary search", "correct": True, "partial": False},
                    {"concept": "recursion", "correct": False, "partial": False}
                ],
                "score_percent": 66.7
            }
            res = LearningProfileService.calculate_mastery_from_quiz(db, self.student_id, attempt)
            self.assertIn("binary search", res["updated_concepts"])
            self.assertIn("recursion", res["updated_concepts"])

            summary = LearningProfileService.get_student_summary(db, self.student_id)
            self.assertIn("binary search", summary["concept_mastery"])
            # binary search had 2 correct answers → score > 0.5
            self.assertGreater(summary["concept_mastery"]["binary search"], 50)
            # recursion had wrong answer → score < 0.5
            self.assertLess(summary["concept_mastery"]["recursion"], 50)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 4: Quiz-based adaptation (Scenario A)
    # --------------------------------------------------------------------------
    def test_04_quiz_based_adaptation(self):
        db = self.SessionTesting()
        try:
            context = {
                "course_id": self.course_id,
                "module_id": self.module_id,
                "recent_quiz_score": 0.35,  # 35% < 50%
                "quiz_concept": "recursion"
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertEqual(decision.decision_type, "revision")
            self.assertEqual(decision.concept, "recursion")
            self.assertIn("quiz_low_score", decision.signals_used)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 5: Video replay signal processing (Scenario B)
    # --------------------------------------------------------------------------
    def test_05_video_replay_signal_processing(self):
        # 1. API endpoint call
        res = self.client.post(
            "/api/v1/adaptive/signal",
            headers={"Authorization": f"Bearer {self.student_token}"},
            json={
                "course_id": self.course_id,
                "module_id": self.module_id,
                "signal_type": "video_replay",
                "concept": "loop invariants",
                "timestamp_seconds": 60.0
            }
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "success")

        # 2. Decision engine evaluation
        db = self.SessionTesting()
        try:
            context = {
                "video_replay_count": 3,
                "video_section_concept": "loop invariants"
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertEqual(decision.decision_type, "slow_down")
            self.assertIn("video_replay_multiple", decision.signals_used)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 6: Comprehension feedback handling (Scenario C)
    # --------------------------------------------------------------------------
    def test_06_comprehension_feedback_handling(self):
        # 1. Post comprehension feedback
        res = self.client.post(
            "/api/v1/adaptive/comprehension-feedback",
            headers={"Authorization": f"Bearer {self.student_token}"},
            json={
                "course_id": self.course_id,
                "module_id": self.module_id,
                "feedback_type": "confused",
                "concept": "dynamic programming",
                "timestamp_seconds": 120.0
            }
        )
        self.assertEqual(res.status_code, 200)

        # 2. Check adaptation on multiple confused feedbacks
        db = self.SessionTesting()
        try:
            context = {
                "comprehension_confused_count": 2,
                "comprehension_concept": "dynamic programming"
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertIn(decision.decision_type, ["simplify", "step_by_step"])
            self.assertEqual(decision.concept, "dynamic programming")
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 7: Repeated questions detection (Scenario D)
    # --------------------------------------------------------------------------
    def test_07_repeated_questions_detection(self):
        db = self.SessionTesting()
        try:
            context = {
                "questions_asked_count": 3,
                "question_concept": "midpoint overflow"
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertEqual(decision.decision_type, "give_example")
            self.assertEqual(decision.concept, "midpoint overflow")
            self.assertIn("repeated_questions", decision.signals_used)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 8: Combined signal interpretation
    # --------------------------------------------------------------------------
    def test_08_combined_signal_interpretation(self):
        res = self.client.post(
            "/api/v1/adaptive/evaluate",
            headers={"Authorization": f"Bearer {self.student_token}"},
            json={
                "course_id": self.course_id,
                "module_id": self.module_id,
                "video_replay_count": 3,
                "video_section_concept": "asymptotic bounds",
                "comprehension_confused_count": 2,
                "comprehension_concept": "asymptotic bounds"
            }
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("decision_type", data)
        self.assertIn("signals_used", data)
        self.assertTrue(len(data["signals_used"]) > 0)

    # --------------------------------------------------------------------------
    # Scenario 9: Adaptive decision generation (Scenario E - High Mastery)
    # --------------------------------------------------------------------------
    def test_09_high_mastery_adaptive_decision(self):
        db = self.SessionTesting()
        try:
            context = {
                "student_profile": {
                    "concept_mastery": {"arrays": 90, "sorting": 92, "search": 88},
                    "strong_topics": ["arrays", "sorting", "search"],
                    "weak_topics": [],
                    "avg_quiz_score": 90.0,
                    "preferred_explanation_style": "balanced"
                }
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertEqual(decision.decision_type, "increase_difficulty")
            self.assertIn("high_mastery", decision.signals_used)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 10: Adaptive explanation style injection
    # --------------------------------------------------------------------------
    def test_10_adaptive_explanation_style_injection(self):
        db = self.SessionTesting()
        try:
            profile = LearningProfileService.get_student_summary(db, self.student_id)
            self.assertIn("preferred_explanation_style", profile)
            self.assertIn("overall_mastery_percent", profile)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 11: Revision activity recommendation
    # --------------------------------------------------------------------------
    def test_11_revision_activity_recommendation(self):
        db = self.SessionTesting()
        try:
            LearningProfileService.update_concept_mastery(db, self.student_id, "graphs", "quiz_wrong", extra_delta=-0.3)
            profile = LearningProfileService.get_student_summary(db, self.student_id)
            self.assertIn("graphs", profile["revision_required"])
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 12: Adaptive quiz generation
    # --------------------------------------------------------------------------
    def test_12_adaptive_quiz_generation(self):
        res = self.client.post(
            "/api/v1/quizzes/generate",
            headers={"Authorization": f"Bearer {self.student_token}"},
            json={
                "topic": "Binary Search Invariants",
                "course_id": self.course_id,
                "module_id": self.module_id,
                "target_affect": "CONFUSION",
                "num_questions": 2
            }
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("quiz_id", data)
        self.assertIn("questions", data)
        self.assertGreater(len(data["questions"]), 0)

    # --------------------------------------------------------------------------
    # Scenario 13: Student data isolation
    # --------------------------------------------------------------------------
    def test_13_student_data_isolation(self):
        # Student 1 cannot view Student 2's profile
        res = self.client.get(
            f"/api/v1/adaptive/profile/{self.student_id_2}",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res.status_code, 403)

        # Student 1 CAN view their own profile
        res_self = self.client.get(
            "/api/v1/adaptive/profile/me",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_self.status_code, 200)

    # --------------------------------------------------------------------------
    # Scenario 14: Teacher access permissions
    # --------------------------------------------------------------------------
    def test_14_teacher_access_permissions(self):
        # Teacher CAN view Student 1's profile
        res_prof = self.client.get(
            f"/api/v1/adaptive/profile/{self.student_id}",
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res_prof.status_code, 200)

        # Teacher CAN view class analytics
        res_analytics = self.client.get(
            f"/api/v1/adaptive/class-analytics/{self.course_id}",
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res_analytics.status_code, 200)
        data = res_analytics.json()
        self.assertIn("most_confused_concepts", data)
        self.assertIn("students_needing_support", data)

        # Student CANNOT view class analytics
        res_forbidden = self.client.get(
            f"/api/v1/adaptive/class-analytics/{self.course_id}",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_forbidden.status_code, 403)

    # --------------------------------------------------------------------------
    # Scenario 15: Gemini key rotation (mock key failure → fallback to next key)
    # --------------------------------------------------------------------------
    def test_15_gemini_key_rotation(self):
        # Manually register test keys into GeminiKeyManager
        GeminiKeyManager._keys = [
            _KeyState(key_id="test_key_1", key="AIzaSyDummyKey1111111111111111111", display="AIzaSyDu..."),
            _KeyState(key_id="test_key_2", key="AIzaSyDummyKey2222222222222222222", display="AIzaSyDu2...")
        ]
        GeminiKeyManager._index = 0
        GeminiKeyManager._initialized = True

        # First key fails with 429
        GeminiKeyManager.report_error("test_key_1", Exception("429 Resource Exhausted"))
        summary = GeminiKeyManager.status_summary()
        key1 = next(s for s in summary if s["key_id"] == "test_key_1")
        self.assertEqual(key1["status"], "RATE_LIMITED")

        # Next active key should be key 2
        active = GeminiKeyManager._next_active_state()
        self.assertIsNotNone(active)
        self.assertEqual(active.key_id, "test_key_2")

    # --------------------------------------------------------------------------
    # Scenario 16: All keys unavailable (graceful degradation)
    # --------------------------------------------------------------------------
    def test_16_all_keys_unavailable_graceful_degradation(self):
        # Mark all keys FAILED
        for k in GeminiKeyManager._keys:
            k.status = "FAILED"

        client = GeminiKeyManager.get_client()
        self.assertIsNone(client)

        # Service still produces safe local fallback without crashing
        from app.services.ai_provider import GeminiProvider
        provider = GeminiProvider()
        ans = provider._fallback_answer("How does binary search work?", "Binary Search")
        self.assertIn("answer", ans)
        self.assertIn("simplified_explanation", ans)

    # --------------------------------------------------------------------------
    # Scenario 17: Phase 1 AI Explainer regression
    # --------------------------------------------------------------------------
    def test_17_phase1_ai_explainer_regression(self):
        db = self.SessionTesting()
        try:
            req = VideoExplainerQuery(
                course_id=self.course_id,
                module_id=self.module_id,
                question="What is the loop invariant at this moment?",
                timestamp_seconds=60.0
            )
            resp = VideoExplainerService.explain_at_timestamp(db, self.student_id, req)
            self.assertIsNotNone(resp.answer)
            self.assertIsNotNone(resp.timestamp_label)
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 18: Phase 2 AI Video Creator regression
    # --------------------------------------------------------------------------
    def test_18_phase2_ai_video_creator_regression(self):
        headers = {"Authorization": f"Bearer {self.teacher_token}"}
        payload = {
            "topic": "Asymptotic Notation",
            "description": "Regression Check: Asymptotic Growth",
            "target_duration_seconds": 30,
            "course_id": self.course_id
        }
        res = self.client.post("/api/v1/ai-video/create", json=payload, headers=headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "SUCCESS")
        self.assertEqual(data["job_status"], "ready_for_review")

    # --------------------------------------------------------------------------
    # Scenario 19: Existing uploaded video playback
    # --------------------------------------------------------------------------
    def test_19_existing_uploaded_video_playback(self):
        db = self.SessionTesting()
        try:
            upload_mod = Module(
                id=402,
                course_id=self.course_id,
                title="Local MP4 Lecture",
                video_url="/media/videos/lecture1.mp4",
                source_type="file"
            )
            db.add(upload_mod)
            db.commit()

            fetched = db.query(Module).filter(Module.id == 402).first()
            self.assertEqual(fetched.source_type, "file")
            self.assertTrue(fetched.video_url.endswith(".mp4"))
        finally:
            db.close()

    # --------------------------------------------------------------------------
    # Scenario 20: Existing YouTube lesson playback
    # --------------------------------------------------------------------------
    def test_20_existing_youtube_lesson_playback(self):
        db = self.SessionTesting()
        try:
            yt_mod = db.query(Module).filter(Module.id == self.module_id).first()
            self.assertEqual(yt_mod.source_type, "youtube")
            self.assertIn("youtube.com", yt_mod.video_url)
        finally:
            db.close()

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.pop(get_db, None)

if __name__ == "__main__":
    unittest.main()
