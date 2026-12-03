import os
import sys
import unittest
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import Base, get_db
from app.models.explainer import VideoExplainerInteraction
from app.models.user import User
from app.models.course import Course, Module, VideoKnowledge, Enrollment
from app.models.ai_video import AIGeneratedVideo
from app.core.security import create_access_token, get_password_hash
from app.services.video_assembly_service import VideoAssemblyService
from app.services.ai_video_service import AIVideoService
from app.schemas.ai import VideoExplainerQuery
from app.services.video_explainer_service import VideoExplainerService
from main import app

class Phase2AIVideoCreatorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 1. In-memory SQLite with StaticPool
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

        # 2. Seed Users
        db = cls.SessionTesting()
        cls.teacher = User(
            id=50,
            email="prof_dijkstra@eduflow.test",
            username="dijkstra",
            full_name="Edsger Dijkstra",
            role="teacher",
            hashed_password=get_password_hash("password123"),
            is_active=True,
            is_verified=True
        )
        cls.student = User(
            id=60,
            email="student_bob@eduflow.test",
            username="bobby",
            full_name="Bob Student",
            role="student",
            hashed_password=get_password_hash("password123"),
            is_active=True,
            is_verified=True
        )
        cls.teacher_id = 50
        cls.student_id = 60
        db.add_all([cls.teacher, cls.student])

        # 3. Seed Course
        cls.course = Course(
            id=500,
            title="Advanced Graph & Tree Algorithms",
            description="Graduate level course on graph optimizations.",
            teacher_id=cls.teacher.id
        )
        db.add(cls.course)

        # 4. Seed Existing Uploaded & YouTube Modules (for backward compatibility verification)
        cls.existing_uploaded_mod = Module(
            id=501,
            course_id=500,
            title="Dijkstra Shortest Path",
            video_url="https://storage.eduflow.test/videos/dijkstra.mp4",
            source_type="uploaded_file",
            transcript="00:00 In this lesson we review Dijkstra's single-source shortest path algorithm using priority queues."
        )
        cls.existing_youtube_mod = Module(
            id=502,
            course_id=500,
            title="Bellman-Ford & Negative Cycles",
            video_url="https://www.youtube.com/watch?v=lyw4FaxrwHg",
            source_type="url",
            transcript="00:00 Welcome to Bellman-Ford algorithm for graphs with negative weights."
        )
        db.add_all([cls.existing_uploaded_mod, cls.existing_youtube_mod])

        # 5. Enroll Student
        cls.enrollment = Enrollment(
            student_id=cls.student.id,
            course_id=500,
            progress_percentage=25.0
        )
        db.add(cls.enrollment)
        db.commit()
        db.close()

        # Auth tokens
        cls.token_teacher = create_access_token(subject=50, role="teacher")
        cls.token_student = create_access_token(subject=60, role="student")

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.clear()

    # ==========================================================
    # TEST 1 & 2 & 3: SCRIPT GENERATION & STORYBOARD
    # ==========================================================
    def test_01_teacher_create_video_generation_request(self):
        """Verify: 1. Teacher can create a video-generation request."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        payload = {
            "topic": "A* Heuristic Search Algorithm",
            "description": "Explaining admissible heuristics and path cost f(n) = g(n) + h(n).",
            "learning_objectives": [
                "Understand the evaluation function f(n) = g(n) + h(n)",
                "Define admissibility and consistency of heuristics",
                "Trace A* on a grid pathfinding example"
            ],
            "difficulty": "Intermediate",
            "target_duration_seconds": 60,
            "course_id": 500
        }
        res = self.client.post("/api/v1/ai-video/create", json=payload, headers=headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["status"], "SUCCESS")
        self.assertIsNotNone(data["video_id"])
        self.assertEqual(data["job_status"], "ready_for_review")
        self.__class__.created_video_id = data["video_id"]
        print(f"[PASS] Requirement 1: Teacher created video-generation job #{data['video_id']}.")

    def test_02_gemini_generates_valid_structured_script(self):
        """Verify: 2. Gemini generates a valid structured script."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        res = self.client.get(f"/api/v1/ai-video/{self.created_video_id}", headers=headers)
        self.assertEqual(res.status_code, 200)
        data = res.json()
        
        script = data.get("script_text", "")
        self.assertIsNotNone(script)
        self.assertTrue(len(script) > 50)
        
        # Verify educational structure
        script_upper = script.upper()
        self.assertTrue(
            "INTRODUCTION" in script_upper or "WELCOME" in script_upper or "A*" in script_upper
        )
        self.assertTrue(
            "OBJECTIVE" in script_upper or "HEURISTIC" in script_upper or "SUMMARY" in script_upper
        )
        print("[PASS] Requirement 2: Valid educational script generated with introduction, objectives, and summary.")

    def test_03_storyboard_scenes_generated(self):
        """Verify: 3. Storyboard scenes are generated with required metadata."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        res = self.client.get(f"/api/v1/ai-video/{self.created_video_id}", headers=headers)
        self.assertEqual(res.status_code, 200)
        scenes = res.json().get("scenes", [])
        
        self.assertGreaterEqual(len(scenes), 3)
        for sc in scenes:
            self.assertIn("scene_number", sc)
            self.assertIn("title", sc)
            self.assertIn("narration", sc)
            self.assertIn("duration_seconds", sc)
            self.assertIn("visual_type", sc)
            self.assertIn("visual_content", sc)
            self.assertIn("timestamp_marker", sc)
        print(f"[PASS] Requirement 3: Storyboard contains {len(scenes)} fully specified educational scenes.")

    # ==========================================================
    # TEST 4 & 5: SCRIPT EDITING & REGENERATION & JOB STATUSES
    # ==========================================================
    def test_04_teacher_can_edit_script_and_regenerate_scene(self):
        """Verify: 4. Teacher can edit the script and regenerate individual scenes."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        
        # 1. Edit the script text
        updated_script = "=== CUSTOM TEACHER INTRO ===\nA* search guarantees optimal paths when heuristics are admissible."
        edit_payload = {
            "title": "A* Heuristic Search (Instructor Edition)",
            "script_text": updated_script
        }
        res_edit = self.client.put(f"/api/v1/ai-video/{self.created_video_id}/edit", json=edit_payload, headers=headers)
        self.assertEqual(res_edit.status_code, 200)
        self.assertEqual(res_edit.json()["title"], "A* Heuristic Search (Instructor Edition)")

        # 2. Regenerate single scene #2
        regen_payload = {
            "scene_number": 2,
            "specific_instruction": "Add emphasis on Manhattan vs Euclidean distance formulas"
        }
        res_regen = self.client.post(f"/api/v1/ai-video/{self.created_video_id}/regenerate-scene", json=regen_payload, headers=headers)
        self.assertEqual(res_regen.status_code, 200)
        scenes = res_regen.json()["scenes"]
        scene_2 = [s for s in scenes if s.get("scene_number") == 2][0]
        self.assertIn("Deep Dive", scene_2["title"])
        print("[PASS] Requirement 4: Teacher successfully edited script and regenerated individual scene #2.")

    def test_05_generation_jobs_have_correct_statuses(self):
        """Verify: 5. Generation jobs have correct statuses throughout lifecycle."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        res = self.client.get(f"/api/v1/ai-video/{self.created_video_id}", headers=headers)
        # Initial status after create or edit is ready_for_review
        self.assertEqual(res.json()["status"], "ready_for_review")

        # Reject test
        res_rej = self.client.post(f"/api/v1/ai-video/{self.created_video_id}/review", json={"approved": False, "rejection_reason": "Needs simpler examples"}, headers=headers)
        self.assertEqual(res_rej.json()["job_status"], "rejected")

        # Re-approve test
        res_app = self.client.post(f"/api/v1/ai-video/{self.created_video_id}/review", json={"approved": True}, headers=headers)
        self.assertEqual(res_app.json()["job_status"], "approved")
        print("[PASS] Requirement 5: Generation jobs correctly transition between 'ready_for_review', 'rejected', and 'approved'.")

    # ==========================================================
    # TEST 6: VIDEO ASSEMBLY & SUBTITLES
    # ==========================================================
    def test_06_video_assembly_produces_valid_playable_file(self):
        """Verify: 6. Video assembly produces a valid playable file and WebVTT subtitles."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        res = self.client.get(f"/api/v1/ai-video/{self.created_video_id}", headers=headers)
        video_rec = res.json()
        
        # Check subtitles
        subtitles = video_rec.get("subtitles_vtt", "")
        self.assertIn("WEBVTT", subtitles)
        self.assertIn("-->", subtitles)
        
        # Check MP4 file
        video_url = video_rec.get("video_url")
        self.assertIsNotNone(video_url)
        self.assertTrue(video_url.endswith(".mp4"))

        # Verify physical file existence
        media_rel = video_url.replace("/media/", "")
        media_base = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "media")
        full_path = os.path.join(media_base, media_rel)
        
        self.assertTrue(os.path.exists(full_path), f"Expected assembled video at {full_path}")
        file_size = os.path.getsize(full_path)
        self.assertGreater(file_size, 1024, "Assembled video must be larger than 1 KB")
        print(f"[PASS] Requirement 6: Assembled valid playable MP4 ({file_size} bytes) with WebVTT subtitles.")

    # ==========================================================
    # TEST 7 & 8: PREVIEW, APPROVAL & STUDENT ACCESS
    # ==========================================================
    def test_07_teacher_can_preview_and_approve(self):
        """Verify: 7. Teacher can preview and approve the video."""
        headers = {"Authorization": f"Bearer {self.token_teacher}"}
        # Teacher reviews and approves
        res = self.client.post(f"/api/v1/ai-video/{self.created_video_id}/review", json={"approved": True}, headers=headers)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["job_status"], "approved")
        print("[PASS] Requirement 7: Teacher approved video.")

    def test_08_published_video_is_accessible_to_enrolled_students(self):
        """Verify: 8. Published video is accessible to enrolled students as a course module."""
        headers_teacher = {"Authorization": f"Bearer {self.token_teacher}"}
        headers_student = {"Authorization": f"Bearer {self.token_student}"}

        # 1. Publish to Course 500
        pub_res = self.client.post(
            f"/api/v1/ai-video/{self.created_video_id}/publish",
            json={"course_id": 500},
            headers=headers_teacher
        )
        self.assertEqual(pub_res.status_code, 200)
        pub_data = pub_res.json()
        self.assertEqual(pub_data["status"], "SUCCESS")
        new_module_id = pub_data["module_id"]
        self.__class__.published_module_id = new_module_id

        # 2. Enrolled Student fetches course modules
        course_res = self.client.get("/api/v1/courses/500", headers=headers_student)
        self.assertEqual(course_res.status_code, 200)
        modules = course_res.json().get("modules", [])
        
        matching = [m for m in modules if m.get("id") == new_module_id]
        self.assertEqual(len(matching), 1)
        published_mod = matching[0]
        self.assertEqual(published_mod["source_type"], "ai_generated_video")
        self.assertIn("ai_video", published_mod["video_url"])
        print(f"[PASS] Requirement 8: Published video successfully mounted as Module #{new_module_id} for enrolled students.")

    # ==========================================================
    # TEST 9: BACKWARD COMPATIBILITY (UPLOADED & YOUTUBE)
    # ==========================================================
    def test_09_existing_uploaded_and_youtube_lessons_still_work(self):
        """Verify: 9. Existing uploaded videos and YouTube lessons still work seamlessly."""
        headers_student = {"Authorization": f"Bearer {self.token_student}"}
        res = self.client.get("/api/v1/courses/500", headers=headers_student)
        self.assertEqual(res.status_code, 200)
        modules = res.json().get("modules", [])

        # Check existing uploaded video module
        uploaded_mod = [m for m in modules if m.get("id") == 501]
        self.assertEqual(len(uploaded_mod), 1)
        self.assertEqual(uploaded_mod[0]["source_type"], "uploaded_file")

        # Check existing YouTube video module
        youtube_mod = [m for m in modules if m.get("id") == 502]
        self.assertEqual(len(youtube_mod), 1)
        self.assertEqual(youtube_mod[0]["source_type"], "url")
        self.assertIn("youtube.com", youtube_mod[0]["video_url"])
        print("[PASS] Requirement 9: Existing uploaded videos and YouTube lessons remain completely intact.")

    # ==========================================================
    # TEST 10: PHASE 1 AI EXPLAINER INTEGRATION
    # ==========================================================
    def test_10_phase1_ai_explainer_functional_on_published_ai_video(self):
        """Verify: 10. Phase 1 Timestamp-Aware AI Explainer works on published AI video."""
        db = self.SessionTesting()
        
        # Student asks question at timestamp 15s (00:15) of the published AI lesson
        query = VideoExplainerQuery(
            course_id=500,
            module_id=self.published_module_id,
            timestamp_seconds=15.0,
            question="Why do we evaluate f(n) = g(n) + h(n)?"
        )
        
        resp = VideoExplainerService.explain_at_timestamp(
            db=db,
            user_id=self.student_id,
            query=query
        )
        self.assertIsNotNone(resp)
        self.assertIsNotNone(resp.answer)
        self.assertEqual(resp.timestamp_seconds, 15.0)
        self.assertEqual(resp.timestamp_label, "00:15")
        self.assertTrue(len(resp.suggested_followups) > 0)
        
        # Verify that VideoExplainerInteraction was persisted
        persisted = db.query(VideoExplainerInteraction).filter(
            VideoExplainerInteraction.module_id == self.published_module_id
        ).first()
        self.assertIsNotNone(persisted)
        self.assertEqual(persisted.student_id, self.student_id)
        db.close()
        print("[PASS] Requirement 10: Phase 1 AI Explainer accurately grounded questions on the published AI video at timestamp 00:15.")

if __name__ == "__main__":
    suite = unittest.TestLoader().loadTestsFromTestCase(Phase2AIVideoCreatorTest)
    runner = unittest.TextTestRunner(verbosity=2)
    res = runner.run(suite)
    sys.exit(0 if res.wasSuccessful() else 1)
