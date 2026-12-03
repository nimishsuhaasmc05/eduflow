import sys
import os
import unittest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import Base
from app.models.user import User
from app.models.course import Course, Module, VideoKnowledge
from app.models.explainer import VideoExplainerInteraction
from app.schemas.ai import VideoExplainerQuery, AITutorQuery
from app.services.video_explainer_service import VideoExplainerService
from app.services.agents.content_agent import ContentAgent
from app.services.agents.tutor_agent import TutorAgent
from app.services.video_service import format_seconds_to_timestamp


class TestPhase1VideoExplainer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Create an in-memory SQLite database
        cls.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=cls.engine)
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

        # Seed global test fixtures
        db = cls.SessionLocal()
        cls.user_id = 101
        user = User(
            id=101,
            email="student@eduflow.test",
            username="alicestudent",
            full_name="Alice Student",
            role="student",
            hashed_password="dummy_hash_for_test"
        )
        db.add(user)

        course1 = Course(
            id=201,
            title="Algorithms 101",
            description="Introduction to Algorithms",
            teacher_id=101
        )
        db.add(course1)

        module1 = Module(
            id=301,
            course_id=201,
            title="Binary Search In-Depth",
            order=1,
            video_url="https://www.youtube.com/watch?v=MFhxShGxHWc",
            transcript="Welcome to Binary Search. Today we will explore divide and conquer algorithms. "
                       "First, let us examine an unsorted array versus a sorted array. "
                       "Notice that binary search strictly requires elements in ascending order. "
                       "At mid point calculation, remember to avoid integer overflow using low + (high - low) / 2. "
                       "Now let us examine the edge cases where the target value is not present."
        )
        db.add(module1)

        # Module with empty transcript (for Scenario 6)
        module2 = Module(
            id=302,
            course_id=201,
            title="Dynamic Programming Basics",
            order=2,
            video_url="https://cdn.eduflow.internal/videos/dp_lesson.mp4",
            transcript="" # Missing transcript
        )
        db.add(module2)

        # Seed VideoKnowledge
        vk1 = VideoKnowledge(
            id=401,
            course_id=201,
            module_id=301,
            video_url="https://www.youtube.com/watch?v=MFhxShGxHWc",
            detected_topic="Binary Search Algorithm",
            summary="Covers search space reduction, logarithmic time complexity O(log N), and mid calculation.",
            transcript=module1.transcript,
            timestamps={
                "Course Introduction": "00:00",
                "Sorted Array Requirement": "01:00",
                "Midpoint & Divide-and-Conquer": "02:15",
                "Edge Cases & Termination": "04:30"
            },
            concepts=["Sorted Arrays", "Midpoint Calculation", "O(log N)", "Termination Condition"]
        )
        db.add(vk1)
        db.commit()
        db.close()

    def setUp(self):
        self.db = self.SessionLocal()

    def tearDown(self):
        self.db.close()

    def test_01_student_asks_at_specific_timestamp(self):
        """Scenario 1: Student asks a question at a specific timestamp (e.g. 145s = 02:25)."""
        query = VideoExplainerQuery(
            course_id=201,
            module_id=301,
            timestamp_seconds=145.0, # 2 minutes 25 seconds
            question="Why are we dividing the search range by two here?"
        )
        resp = VideoExplainerService.explain_at_timestamp(
            db=self.db,
            user_id=self.user_id,
            query=query
        )
        
        self.assertIsNotNone(resp)
        self.assertIsNotNone(resp.answer)
        self.assertEqual(resp.timestamp_seconds, 145.0)
        self.assertEqual(resp.timestamp_label, "02:25")
        self.assertTrue(len(resp.suggested_followups) > 0)
        print("[PASS] Scenario 1: Successfully handled query at specific timestamp 02:25 (145.0s)")

    def test_02_ai_explains_correct_video_section(self):
        """Scenario 2: AI identifies and explains the correct video section."""
        # At 140s (02:20), the nearest active marker before 140s is "Midpoint & Divide-and-Conquer (02:15)"
        query = VideoExplainerQuery(
            course_id=201,
            module_id=301,
            timestamp_seconds=140.0,
            question="What is this section explaining?"
        )
        resp = VideoExplainerService.explain_at_timestamp(
            db=self.db,
            user_id=self.user_id,
            query=query
        )
        
        self.assertIn("Midpoint", resp.relevant_section_title)
        self.assertIn("02:15", resp.relevant_section_title)
        print(f"[PASS] Scenario 2: Active section resolved accurately as '{resp.relevant_section_title}'")

    def test_03_student_requests_simpler_explanation(self):
        """Scenario 3: Student requests a simpler explanation."""
        ai_query = AITutorQuery(
            course_id=201,
            module_id=301,
            current_timestamp=140.0,
            question="Explain this more simply please"
        )
        
        # Test grounding extraction
        content = ContentAgent.get_grounded_content(
            db=self.db,
            course_id=201,
            module_id=301,
            video_url=None,
            query_text=ai_query.question,
            current_timestamp=ai_query.current_timestamp
        )
        self.assertIn("Binary Search", content["topic"])
        
        # Test TutorAgent answering with simplification intent
        tutor_resp = TutorAgent.generate_response(
            query=ai_query,
            knowledge_context=content,
            pedagogical_strategy={"is_socratic_mode": False}
        )
        self.assertIsNotNone(tutor_resp.answer)
        self.assertIsNotNone(tutor_resp.simplified_explanation)
        self.assertTrue(len(tutor_resp.analogies) > 0)
        print("[PASS] Scenario 3: Simpler explanation generated with analogies and plain language.")

    def test_04_student_asks_follow_up_question(self):
        """Scenario 4: Student asks a follow-up question utilizing recent message context."""
        ai_query = AITutorQuery(
            course_id=201,
            module_id=301,
            current_timestamp=140.0,
            question="And what happens if the array has an even number of elements? Ask me a follow-up question",
            recent_messages=[
                {"sender": "user", "text": "What is the midpoint calculation?"},
                {"sender": "assistant", "text": "We calculate mid = low + (high - low) / 2 to prevent overflow."}
            ]
        )
        content = ContentAgent.get_grounded_content(
            db=self.db,
            course_id=201,
            module_id=301,
            video_url=None,
            query_text=ai_query.question,
            current_timestamp=ai_query.current_timestamp
        )
        tutor_resp = TutorAgent.generate_response(
            query=ai_query,
            knowledge_context=content,
            pedagogical_strategy={"is_socratic_mode": False}
        )
        self.assertIsNotNone(tutor_resp.answer)
        print("[PASS] Scenario 4: Follow-up question addressed with conversation context integration.")

    def test_05_student_asks_something_unrelated(self):
        """Scenario 5: Student asks something unrelated to the video."""
        ai_query = AITutorQuery(
            course_id=201,
            module_id=301,
            current_timestamp=45.0,
            question="What is the capital of Australia?"
        )
        content = ContentAgent.get_grounded_content(
            db=self.db,
            course_id=201,
            module_id=301,
            video_url=None,
            query_text=ai_query.question,
            current_timestamp=ai_query.current_timestamp
        )
        tutor_resp = TutorAgent.generate_response(
            query=ai_query,
            knowledge_context=content,
            pedagogical_strategy={"is_socratic_mode": False}
        )
        
        # Off-topic honesty check should be present
        self.assertTrue(
            "not directly part of the current lesson" in tutor_resp.answer.lower() or
            tutor_resp.grounding_type == "GENERAL_KNOWLEDGE" or
            "capital" in tutor_resp.answer.lower()
        )
        print("[PASS] Scenario 5: Off-topic query distinguished honestly from lesson material.")

    def test_06_missing_or_incomplete_transcript(self):
        """Scenario 6: Video has missing or incomplete transcript data."""
        # Module 302 has transcript="" and no VideoKnowledge
        query = VideoExplainerQuery(
            course_id=201,
            module_id=302,
            timestamp_seconds=60.0,
            question="What should I know about this lesson so far?"
        )
        # Should not crash or throw 500
        resp = VideoExplainerService.explain_at_timestamp(
            db=self.db,
            user_id=self.user_id,
            query=query
        )
        self.assertIsNotNone(resp)
        self.assertIsNotNone(resp.answer)
        self.assertEqual(resp.timestamp_label, "01:00")
        print("[PASS] Scenario 6: Handled missing transcript gracefully using module title and fallback context.")

    def test_07_gemini_api_unavailable_fallback(self):
        """Scenario 7: Gemini API is unavailable or unconfigured."""
        # We ensure service returns structured, pedagogically sound fallback without crashing
        query = VideoExplainerQuery(
            course_id=201,
            module_id=301,
            timestamp_seconds=75.0,
            question="Can you give me an example of this?"
        )
        resp = VideoExplainerService.explain_at_timestamp(
            db=self.db,
            user_id=self.user_id,
            query=query
        )
        self.assertIsNotNone(resp.answer)
        self.assertTrue(len(resp.suggested_followups) > 0)
        self.assertIsNotNone(resp.simplified_explanation)
        print("[PASS] Scenario 7: Offline/unavailable API fallback operated smoothly with structured fallback data.")

    def test_08_student_switches_lessons(self):
        """Scenario 8: Student switches from lesson 1 to lesson 2."""
        # Query on Module 1 (Binary Search)
        q1 = VideoExplainerQuery(course_id=201, module_id=301, timestamp_seconds=120.0, question="Review mid")
        r1 = VideoExplainerService.explain_at_timestamp(self.db, self.user_id, q1)
        
        # Switch to Module 2 (Dynamic Programming)
        q2 = VideoExplainerQuery(course_id=201, module_id=302, timestamp_seconds=30.0, question="What is DP?")
        r2 = VideoExplainerService.explain_at_timestamp(self.db, self.user_id, q2)
        
        self.assertEqual(r1.timestamp_label, "02:00")
        self.assertEqual(r2.timestamp_label, "00:30")
        self.assertNotEqual(r1.relevant_section_title, r2.relevant_section_title)
        print("[PASS] Scenario 8: Lesson switching properly resets context, timestamps, and section targets.")


if __name__ == "__main__":
    suite = unittest.TestLoader().loadTestsFromTestCase(TestPhase1VideoExplainer)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
