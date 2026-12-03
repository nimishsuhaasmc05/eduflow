import os
import sys
import unittest
from datetime import datetime, timedelta
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment, VideoKnowledge
from app.models.learner_profile import LearnerProfile
from app.models.prerequisite import CourseConceptPrerequisite
from app.models.revision_task import AdaptiveRevisionTask
from app.models.practice import AdaptivePracticeSession, StudentQuestionHistory, InterventionOutcomeEvaluation
from app.core.security import create_access_token, get_password_hash
from app.services.personalization_hub_service import PersonalizationHubService
from app.services.learning_path_service import LearningPathService
from app.services.spaced_revision_service import SpacedRevisionService
from app.services.adaptive_practice_service import AdaptivePracticeService
from app.services.intervention_outcome_service import InterventionOutcomeService
from app.services.learning_profile_service import LearningProfileService
from main import app


class Phase5Stage4PersonalizationHubTest(unittest.TestCase):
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
        cls.admin_id = 4101
        cls.teacher_id = 4102
        cls.other_teacher_id = 4103
        cls.student_1_id = 4104
        cls.student_2_id = 4105
        cls.student_blank_id = 4106

        admin = User(
            id=cls.admin_id, email="admin_hub@eduflow.test", username="admin_hub",
            full_name="Admin Hub", role="admin", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        teacher = User(
            id=cls.teacher_id, email="teacher_hub@eduflow.test", username="teacher_hub",
            full_name="Teacher Hub", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        other_teacher = User(
            id=cls.other_teacher_id, email="other_t_hub@eduflow.test", username="other_t_hub",
            full_name="Other Teacher Hub", role="teacher", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_1 = User(
            id=cls.student_1_id, email="student_hub1@eduflow.test", username="student_hub1",
            full_name="Student Hub One", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_2 = User(
            id=cls.student_2_id, email="student_hub2@eduflow.test", username="student_hub2",
            full_name="Student Hub Two", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        student_blank = User(
            id=cls.student_blank_id, email="student_blank@eduflow.test", username="student_blank",
            full_name="Student Blank", role="student", hashed_password=get_password_hash("pass"),
            is_active=True, is_verified=True
        )
        db.add_all([admin, teacher, other_teacher, student_1, student_2, student_blank])

        # Courses
        cls.course_1_id = 4201
        cls.course_2_id = 4202

        c1 = Course(
            id=cls.course_1_id, title="Algorithms Masterclass",
            description="Deep dive into computational complexity, graph theory, and dynamic programming.",
            teacher_id=cls.teacher_id
        )
        c2 = Course(
            id=cls.course_2_id, title="Distributed Systems",
            description="Consensus algorithms, Raft, Paxos, and distributed storage engines.",
            teacher_id=cls.other_teacher_id
        )
        db.add_all([c1, c2])

        # Modules for Course 1
        cls.mod_1_id = 4301
        cls.mod_2_id = 4302
        m1 = Module(
            id=cls.mod_1_id, course_id=cls.course_1_id, title="Graph Fundamentals",
            description="Vertices, edges, representations using adjacency lists and matrices.",
            transcript="Graph data structures model pairwise relationships between objects using vertices and edges.",
            order=1
        )
        m2 = Module(
            id=cls.mod_2_id, course_id=cls.course_1_id, title="Shortest Paths (Dijkstra)",
            description="Greedy single-source shortest path algorithm using priority queues.",
            transcript="Dijkstra's algorithm finds the shortest path between nodes in a graph with non-negative edge weights.",
            order=2
        )
        db.add_all([m1, m2])

        # VideoKnowledge for Course 1
        vk1 = VideoKnowledge(
            id=4501, course_id=cls.course_1_id, module_id=cls.mod_1_id,
            video_url="https://example.com/graphs.mp4",
            detected_topic="Graph Data Structures",
            summary="Graph representations and connectivity.",
            concepts=["Graph Representation", "Adjacency List"]
        )
        vk2 = VideoKnowledge(
            id=4502, course_id=cls.course_1_id, module_id=cls.mod_2_id,
            video_url="https://example.com/dijkstra.mp4",
            detected_topic="Shortest Path Algorithms",
            summary="Dijkstra priority queue implementations.",
            concepts=["Dijkstra Algorithm", "Priority Queue"]
        )
        db.add_all([vk1, vk2])

        # Modules and VideoKnowledge for Course 2 (Distributed Systems - other teacher)
        cls.mod_3_id = 4303
        m3 = Module(
            id=cls.mod_3_id, course_id=cls.course_2_id, title="Consensus Protocols",
            description="Consensus protocols in distributed systems including Raft.",
            transcript="Raft is a consensus algorithm designed as an alternative to Paxos.",
            order=1
        )
        db.add(m3)

        vk3 = VideoKnowledge(
            id=4503, course_id=cls.course_2_id, module_id=cls.mod_3_id,
            video_url="https://example.com/raft.mp4",
            detected_topic="Raft Protocol",
            summary="Raft leader election and log replication.",
            concepts=["Raft Consensus", "Paxos Algorithm"]
        )
        db.add(vk3)

        # Prerequisite: Dijkstra requires Graph Representation
        prereq = CourseConceptPrerequisite(
            id=4601, course_id=cls.course_1_id,
            concept="Dijkstra Algorithm",
            prerequisite_concept="Graph Representation",
            module_id=cls.mod_2_id,
            prerequisite_module_id=cls.mod_1_id
        )
        db.add(prereq)

        # Enrollments
        enr1 = Enrollment(id=4401, student_id=cls.student_1_id, course_id=cls.course_1_id, progress_percentage=10.0)
        enr2 = Enrollment(id=4402, student_id=cls.student_2_id, course_id=cls.course_1_id, progress_percentage=50.0)
        enr3 = Enrollment(id=4403, student_id=cls.student_1_id, course_id=cls.course_2_id, progress_percentage=30.0)
        db.add_all([enr1, enr2, enr3])

        db.commit()
        db.close()

        # Auth tokens
        cls.admin_token = create_access_token("admin_hub@eduflow.test", role="admin")
        cls.teacher_token = create_access_token("teacher_hub@eduflow.test", role="teacher")
        cls.other_teacher_token = create_access_token("other_t_hub@eduflow.test", role="teacher")
        cls.student_1_token = create_access_token("student_hub1@eduflow.test", role="student")
        cls.student_2_token = create_access_token("student_hub2@eduflow.test", role="student")
        cls.student_blank_token = create_access_token("student_blank@eduflow.test", role="student")

        cls.auth_admin = {"Authorization": f"Bearer {cls.admin_token}"}
        cls.auth_teacher = {"Authorization": f"Bearer {cls.teacher_token}"}
        cls.auth_other_teacher = {"Authorization": f"Bearer {cls.other_teacher_token}"}
        cls.auth_s1 = {"Authorization": f"Bearer {cls.student_1_token}"}
        cls.auth_s2 = {"Authorization": f"Bearer {cls.student_2_token}"}
        cls.auth_blank = {"Authorization": f"Bearer {cls.student_blank_token}"}

    def test_01_student_can_access_own_personalization_hub(self):
        """1. Student can access their own Personalization Hub view."""
        resp = self.client.get("/api/v1/adaptive/personalization-hub", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["student_id"], self.student_1_id)
        self.assertIn("unified_recommendations", data)
        self.assertIn("learning_path", data)
        self.assertIn("revision_plan", data)
        self.assertIn("practice_history", data)
        self.assertIn("learner_profile", data)
        self.assertGreaterEqual(len(data["enrolled_courses"]), 1)

    def test_02_student_cannot_access_another_students_learning_information(self):
        """2. Student cannot access another student's personalization hub data."""
        resp = self.client.get(
            f"/api/v1/adaptive/personalization-hub?student_id={self.student_2_id}",
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("only access their own", resp.json()["detail"].lower())

    def test_03_learning_path_correctly_reflects_prerequisites_and_mastery(self):
        """3. Learning path in hub reflects prerequisites and marks locked/ready modules."""
        from sqlalchemy.orm.attributes import flag_modified
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        # Graph Representation is weak (0.25) -> blocks Dijkstra Module 2
        profile.concept_mastery = {"graph representation": {"score": 0.25, "attempts": 2}}
        flag_modified(profile, "concept_mastery")
        db.commit()
        db.close()

        resp = self.client.get(
            f"/api/v1/adaptive/personalization-hub?course_id={self.course_1_id}",
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        lp = resp.json()["learning_path"]
        self.assertIsNotNone(lp)
        blocked_items = [m for m in lp.get("learning_path", []) if m.get("status") == "blocked"]
        self.assertGreaterEqual(len(blocked_items), 1)
        blocked_mod = blocked_items[0]
        self.assertEqual(blocked_mod["module_id"], self.mod_2_id)
        prereqs = blocked_mod.get("missing_prerequisites") or blocked_mod.get("unmet_prerequisites")
        self.assertGreaterEqual(len(prereqs), 1)
        self.assertEqual(prereqs[0]["prerequisite_concept"].strip().lower(), "graph representation")

    def test_04_revision_tasks_display_correct_statuses(self):
        """4. Revision tasks in hub display accurate statuses and sequence numbers."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Graph Representation", sequence_number=1, force_reschedule=True
        )
        task_id = task.id
        db.close()

        resp = self.client.get("/api/v1/adaptive/personalization-hub", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        rev_plan = resp.json()["revision_plan"]
        self.assertGreaterEqual(rev_plan["total_tasks"], 1)
        found_task = next((t for t in rev_plan["tasks"] if t["id"] == task_id), None)
        self.assertIsNotNone(found_task)
        self.assertEqual(found_task["concept"], "Graph Representation")
        self.assertEqual(found_task["status"], "pending")
        self.assertEqual(found_task["sequence_number"], 1)

    def test_05_revision_actions_use_existing_lifecycle_apis(self):
        """5. Starting and completing revision tasks updates status via existing APIs."""
        db = self.SessionTesting()
        task = SpacedRevisionService.schedule_revision_task(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Lifecycle Action Test", sequence_number=1, force_reschedule=True
        )
        t_id = task.id
        db.close()

        # Start task
        start_resp = self.client.post(f"/api/v1/adaptive/revision-tasks/{t_id}/start", headers=self.auth_s1)
        self.assertEqual(start_resp.status_code, 200)
        self.assertEqual(start_resp.json()["status"], "in_progress")

        # Complete task
        comp_resp = self.client.post(f"/api/v1/adaptive/revision-tasks/{t_id}/complete", headers=self.auth_s1)
        self.assertEqual(comp_resp.status_code, 200)
        self.assertEqual(comp_resp.json()["status"], "completed")

    def test_06_practice_generation_uses_existing_personalized_practice_service(self):
        """6. Practice generation uses existing AdaptivePracticeService with grounded questions."""
        resp = self.client.post(
            "/api/v1/adaptive/practice/generate",
            json={"course_id": self.course_1_id, "concept": "Graph Representation", "num_questions": 2},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 201)
        data = resp.json()
        self.assertEqual(data["concept"], "Graph Representation")
        self.assertEqual(len(data["questions"]), 2)
        self.assertIsNotNone(data["questions"][0]["source_reference"])

    def test_07_practice_submissions_update_displayed_results_correctly(self):
        """7. Practice submission updates scoring results, explanations, and mastery."""
        db = self.SessionTesting()
        session = AdaptivePracticeService.generate_practice_session(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Graph Representation", num_questions=2
        )
        s_id = session.id
        c0 = session.questions_data[0]["correct_option_index"]
        c1 = session.questions_data[1]["correct_option_index"]
        db.close()

        resp = self.client.post(
            f"/api/v1/adaptive/practice/{s_id}/submit",
            json={"answers": [c0, c1]},
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["score_percentage"], 100.0)
        self.assertEqual(data["correct_answers"], 2)
        self.assertIn("explanation", data["results"][0])

    def test_08_recommendations_are_prioritized_and_do_not_duplicate_one_another(self):
        """8. Unified recommendations are prioritized and avoid duplicate items for the same concept."""
        db = self.SessionTesting()
        # Create an overdue revision task for 'Graph Representation'
        past = datetime.utcnow() - timedelta(days=3)
        overdue_task = AdaptiveRevisionTask(
            student_id=self.student_1_id, course_id=self.course_1_id,
            concept="Graph Representation", priority="urgent", scheduled_date=past,
            status="pending", sequence_number=1, created_at=past - timedelta(days=1)
        )
        db.add(overdue_task)
        # Set profile weak concept on same concept
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.concept_mastery = {"graph representation": {"score": 0.30, "attempts": 2}}
        db.commit()
        db.close()

        resp = self.client.get("/api/v1/adaptive/personalization-hub", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        recs = resp.json()["unified_recommendations"]
        self.assertGreaterEqual(len(recs), 1)

        # Check priority order
        priority_rank = {"urgent": 1, "high": 2, "medium": 3, "low": 4}
        ranks = [priority_rank.get(r["priority"], 9) for r in recs]
        self.assertEqual(ranks, sorted(ranks))

        # Check deduplication: 'graph representation' should appear in top urgent revision recommendation,
        # but NOT duplicate as an identical separate practice card
        graph_recs = [r for r in recs if r.get("concept") and "graph representation" in r.get("concept", "").lower()]
        self.assertEqual(len(graph_recs), 1)
        self.assertEqual(graph_recs[0]["priority"], "urgent")

    def test_09_insufficient_evidence_is_handled_honestly(self):
        """9. Outcomes with insufficient evidence honestly report 'Not enough data to evaluate improvement.'"""
        db = self.SessionTesting()
        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept="Unpracticed Topic"
        )
        self.assertFalse(eval_res["sufficient_data"])
        self.assertEqual(eval_res["outcome_summary"], "Not enough data to evaluate improvement.")
        db.close()

    def test_10_empty_courses_and_students_with_no_learning_history_display_correctly(self):
        """10. Students with no learning history or enrollments return clean empty structures."""
        resp = self.client.get("/api/v1/adaptive/personalization-hub", headers=self.auth_blank)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["student_id"], self.student_blank_id)
        self.assertEqual(data["enrolled_courses"], [])
        self.assertEqual(data["unified_recommendations"], [])
        self.assertIsNone(data["learning_path"])

    def test_11_api_failures_produce_useful_ui_error_states(self):
        """11. Querying non-enrolled courses returns HTTP 403 error for students."""
        resp = self.client.get(
            f"/api/v1/adaptive/personalization-hub?course_id=99999",
            headers=self.auth_s1
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("not enrolled", resp.json()["detail"].lower())

    def test_12_teacher_and_admin_access_restrictions_remain_intact(self):
        """12. Teacher cannot access student personalization hub; admin retains global access."""
        # Teachers are prohibited from querying individual student personalization hubs
        resp_teacher_hub = self.client.get(
            f"/api/v1/adaptive/personalization-hub?course_id={self.course_1_id}&student_id={self.student_1_id}",
            headers=self.auth_teacher
        )
        self.assertEqual(resp_teacher_hub.status_code, 403)
        self.assertIn("student-facing", resp_teacher_hub.json()["detail"].lower())

        # Admin queries Course 2 for student 1 -> allowed
        resp_admin = self.client.get(
            f"/api/v1/adaptive/personalization-hub?course_id={self.course_2_id}&student_id={self.student_1_id}",
            headers=self.auth_admin
        )
        self.assertEqual(resp_admin.status_code, 200)

    def test_13_existing_analyticspage_and_dashboards_continue_working(self):
        """13. Existing analytics and profile endpoints continue functioning seamlessly."""
        resp_prof = self.client.get("/api/v1/adaptive/profile/me", headers=self.auth_s1)
        self.assertEqual(resp_prof.status_code, 200)

        # Teacher's aggregated class intelligence continues working
        resp_class = self.client.get(f"/api/v1/adaptive/class-intelligence/{self.course_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp_class.status_code, 200)
        self.assertIn("concept_mastery_distribution", resp_class.json())

    def test_14_mobile_and_desktop_layouts_work_correctly(self):
        """14. Hub payload provides all necessary sections for responsive multi-tab layouts."""
        resp = self.client.get("/api/v1/adaptive/personalization-hub", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        required_keys = [
            "unified_recommendations", "learning_path", "revision_plan",
            "practice_history", "intervention_outcomes", "learner_profile"
        ]
        for k in required_keys:
            self.assertIn(k, data)

    def test_15_comparable_assessments_measure_same_concept_and_succeed(self):
        """15. Same concept and compatible assessment types can be compared with honest wording."""
        from datetime import timedelta
        from app.models.practice import AdaptivePracticeSession
        from app.services.intervention_outcome_service import InterventionOutcomeService

        db = self.SessionTesting()
        concept = "Dynamic Programming"
        s_pre = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=3, total_questions=3, score_percentage=40.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow() - timedelta(days=2)
        )
        s_post = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=3, total_questions=3, score_percentage=80.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow()
        )
        db.add_all([s_pre, s_post])
        db.commit()

        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept=concept
        )
        db.close()

        self.assertTrue(eval_res["sufficient_data"])
        self.assertEqual(eval_res["pre_score"], 40.0)
        self.assertEqual(eval_res["post_score"], 80.0)
        self.assertEqual(eval_res["score_delta"], 40.0)
        self.assertIsNone(eval_res["pre_mastery"])
        self.assertIsNone(eval_res["mastery_delta"])
        self.assertIn("historical mastery delta unavailable", eval_res["outcome_summary"].lower())

    def test_16_incompatible_concepts_cannot_be_compared(self):
        """16. Different concepts cannot be compared and produce insufficient-data response."""
        from app.services.intervention_outcome_service import InterventionOutcomeService

        db = self.SessionTesting()
        # Querying an outcome for a concept with only 1 session or mismatched concept
        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept="Completely Unrelated Concept"
        )
        db.close()

        self.assertFalse(eval_res["sufficient_data"])
        self.assertEqual(eval_res["outcome_summary"], "Not enough data to evaluate improvement.")
        self.assertIsNone(eval_res["score_delta"])

    def test_17_incompatible_difficulty_disparities_are_rejected(self):
        """17. Incompatible difficulty metadata (e.g. Easy baseline vs Hard post-test) is rejected."""
        from datetime import timedelta
        from app.models.practice import AdaptivePracticeSession
        from app.services.intervention_outcome_service import InterventionOutcomeService

        db = self.SessionTesting()
        concept = "Shortest Paths Disparate"
        s_easy = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Easy", num_questions=3, total_questions=3, score_percentage=50.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow() - timedelta(days=2)
        )
        s_hard = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Hard", num_questions=3, total_questions=3, score_percentage=90.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow()
        )
        db.add_all([s_easy, s_hard])
        db.commit()

        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept=concept
        )
        db.close()

        # Comparability check must reject Easy vs Hard disparity
        self.assertFalse(eval_res["sufficient_data"])
        self.assertEqual(eval_res["outcome_summary"], "Not enough data to evaluate improvement.")
        self.assertIsNone(eval_res["score_delta"])

    def test_18_incompatible_question_counts_are_rejected(self):
        """18. Incompatible question counts (e.g. 0 questions) produce insufficient-data response."""
        from datetime import timedelta
        from app.models.practice import AdaptivePracticeSession
        from app.services.intervention_outcome_service import InterventionOutcomeService

        db = self.SessionTesting()
        concept = "Zero Question Concept"
        s1 = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=0, total_questions=0, score_percentage=50.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow() - timedelta(days=2)
        )
        s2 = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=3, total_questions=3, score_percentage=75.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow()
        )
        db.add_all([s1, s2])
        db.commit()

        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept=concept
        )
        db.close()

        self.assertFalse(eval_res["sufficient_data"])
        self.assertEqual(eval_res["outcome_summary"], "Not enough data to evaluate improvement.")

    def test_19_teacher_cannot_access_unrelated_student_records(self):
        """19. Teacher cannot access practice history or outcomes for students not enrolled in their course."""
        # student_blank is not enrolled in course_1
        resp_hist = self.client.get(
            f"/api/v1/adaptive/practice/history?course_id={self.course_1_id}&student_id={self.student_blank_id}",
            headers=self.auth_teacher
        )
        self.assertEqual(resp_hist.status_code, 403)
        self.assertIn("not enrolled", resp_hist.json()["detail"].lower())

        resp_outcomes = self.client.get(
            f"/api/v1/adaptive/interventions/outcomes?course_id={self.course_1_id}&student_id={self.student_blank_id}&concept=Graph",
            headers=self.auth_teacher
        )
        self.assertEqual(resp_outcomes.status_code, 403)
        self.assertIn("not enrolled", resp_outcomes.json()["detail"].lower())


    def test_20_no_historical_mastery_snapshot_leaves_mastery_deltas_none(self):
        """20. Valid score delta calculated but pre_mastery and mastery_delta are None when historical mastery is unrecorded."""
        db = self.SessionTesting()
        concept = "Priority Queue Analysis"
        s_pre = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=4, total_questions=4, score_percentage=35.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow() - timedelta(days=2)
        )
        s_post = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_1_id, concept=concept,
            difficulty="Medium", num_questions=4, total_questions=4, score_percentage=75.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow()
        )
        db.add_all([s_pre, s_post])
        db.commit()

        eval_res = InterventionOutcomeService.evaluate_intervention_outcome(
            db=db, student_id=self.student_1_id, course_id=self.course_1_id, concept=concept
        )
        db.close()

        self.assertTrue(eval_res["sufficient_data"])
        self.assertEqual(eval_res["pre_score"], 35.0)
        self.assertEqual(eval_res["post_score"], 75.0)
        self.assertEqual(eval_res["score_delta"], 40.0)
        self.assertIsNone(eval_res["pre_mastery"])
        self.assertIsNone(eval_res["mastery_delta"])
        self.assertIn("historical mastery delta unavailable", eval_res["outcome_summary"].lower())

    def test_21_missing_pre_assessment_difficulty_returns_insufficient_data(self):
        """21. Missing pre-assessment difficulty (pre_difficulty=None) yields sufficient_data: False."""
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty=None, post_difficulty="Medium",
            pre_question_count=5, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))

    def test_22_missing_post_assessment_difficulty_returns_insufficient_data(self):
        """22. Missing post-assessment difficulty (post_difficulty=None) yields sufficient_data: False."""
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty="Medium", post_difficulty=None,
            pre_question_count=5, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))

    def test_23_missing_pre_assessment_question_count_returns_insufficient_data(self):
        """23. Missing pre-assessment question count (pre_question_count=None or <= 0) yields sufficient_data: False."""
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=None, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=0, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))

    def test_24_missing_post_assessment_question_count_returns_insufficient_data(self):
        """24. Missing post-assessment question count (post_question_count=None or <= 0) yields sufficient_data: False."""
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=5, post_question_count=None,
            pre_score=50.0, post_score=80.0
        ))
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=5, post_question_count=0,
            pre_score=50.0, post_score=80.0
        ))

    def test_25_incompatible_assessment_type_pairs_rejected(self):
        """25. Incompatible assessment-type pairs (e.g. adaptive_practice vs quiz_attempt) are rejected."""
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_assessment_type="adaptive_practice", post_assessment_type="quiz_attempt",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=5, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))
        self.assertFalse(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_assessment_type="revision_reassessment", post_assessment_type="quiz_attempt",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=5, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))

    def test_26_compatible_assessment_pair_calculates_score_delta_correctly(self):
        """26. Compatible assessment pair (adaptive_practice vs adaptive_practice) calculates score delta correctly."""
        self.assertTrue(InterventionOutcomeService.check_assessment_comparability(
            pre_concept="Recursion", post_concept="Recursion",
            pre_assessment_type="adaptive_practice", post_assessment_type="adaptive_practice",
            pre_difficulty="Medium", post_difficulty="Medium",
            pre_question_count=5, post_question_count=5,
            pre_score=50.0, post_score=80.0
        ))

    def test_27_teacher_cannot_see_concepts_or_misconceptions_belonging_only_to_course_b(self):
        """27. Teacher of Course A cannot see concepts or gaps belonging strictly to Course B."""
        from sqlalchemy.orm.attributes import flag_modified
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.concept_mastery = {
            "graph representation": {"score": 0.40, "attempts": 2},
            "raft consensus": {"score": 0.20, "attempts": 3}
        }
        profile.weak_topics = ["graph representation", "raft consensus"]
        profile.misunderstood_concepts = ["raft consensus"]
        flag_modified(profile, "concept_mastery")
        flag_modified(profile, "weak_topics")
        flag_modified(profile, "misunderstood_concepts")
        db.commit()

        scoped_intelligence = LearningProfileService.get_student_learning_intelligence(
            db, self.student_1_id, course_ids=[self.course_1_id]
        )
        db.close()

        all_concepts = [c["concept"].lower() for c in scoped_intelligence["concept_mastery_breakdown"]["all_concepts"]]
        self.assertIn("graph representation", all_concepts)
        self.assertNotIn("raft consensus", all_concepts)
        gaps = [g.lower() for g in scoped_intelligence.get("learning_difficulties", {}).get("confirmed_misunderstandings", [])]
        self.assertNotIn("raft consensus", gaps)

    def test_28_teacher_profile_endpoint_returns_only_course_a_scoped_information(self):
        """28. Teacher querying /profile/{student_id} receives only their course's concepts."""
        resp = self.client.get(f"/api/v1/adaptive/profile/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        mastery_keys = [k.lower() for k in data.get("concept_mastery", {}).keys()]
        self.assertIn("graph representation", mastery_keys)
        self.assertNotIn("raft consensus", mastery_keys)
        weak_topics = [t.lower() for t in data.get("weak_topics", [])]
        self.assertNotIn("raft consensus", weak_topics)
        misunderstood = [m.lower() for m in data.get("misunderstood_concepts", [])]
        self.assertNotIn("raft consensus", misunderstood)

    def test_29_teacher_student_analytics_endpoint_returns_only_course_a_scoped_information(self):
        """29. Teacher querying /student-analytics/{student_id} receives only Course A information."""
        resp = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        all_concepts = [c["concept"].lower() for c in data.get("concept_mastery_breakdown", {}).get("all_concepts", [])]
        self.assertIn("graph representation", all_concepts)
        self.assertNotIn("raft consensus", all_concepts)

    def test_30_student_receives_complete_unscoped_profile(self):
        """30. Student querying own profile receives complete unscoped learning profile across all courses."""
        resp = self.client.get("/api/v1/adaptive/profile/me", headers=self.auth_s1)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        mastery_keys = [k.lower() for k in data.get("concept_mastery", {}).keys()]
        self.assertIn("graph representation", mastery_keys)
        self.assertIn("raft consensus", mastery_keys)

        resp_analytics = self.client.get("/api/v1/adaptive/student-analytics", headers=self.auth_s1)
        self.assertEqual(resp_analytics.status_code, 200)
        all_concepts = [c["concept"].lower() for c in resp_analytics.json().get("concept_mastery_breakdown", {}).get("all_concepts", [])]
        self.assertIn("graph representation", all_concepts)
        self.assertIn("raft consensus", all_concepts)

    def test_31_admin_receives_full_unscoped_profile(self):
        """31. Admin querying student profile receives full unscoped learning profile."""
        resp_prof = self.client.get(f"/api/v1/adaptive/profile/{self.student_1_id}", headers=self.auth_admin)
        self.assertEqual(resp_prof.status_code, 200)
        prof_keys = [k.lower() for k in resp_prof.json().get("concept_mastery", {}).keys()]
        self.assertIn("graph representation", prof_keys)
        self.assertIn("raft consensus", prof_keys)

        resp_analytics = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_1_id}", headers=self.auth_admin)
        self.assertEqual(resp_analytics.status_code, 200)
        all_concepts = [c["concept"].lower() for c in resp_analytics.json().get("concept_mastery_breakdown", {}).get("all_concepts", [])]
        self.assertIn("graph representation", all_concepts)
        self.assertIn("raft consensus", all_concepts)

    def test_32_existing_class_intelligence_remains_intact_and_excludes_course_b_concepts(self):
        """32. Existing class intelligence endpoint (/class-intelligence/{course_id}) excludes Course B concepts."""
        resp = self.client.get(f"/api/v1/adaptive/class-intelligence/{self.course_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["course_id"], self.course_1_id)
        self.assertIn("concept_mastery_distribution", data)
        self.assertIn("class_confusion_hotspots", data)
        self.assertIn("teaching_recommendations", data)
        self.assertIn("student_roster", data)

        # Strict cross-course isolation check: Course B concept ('raft consensus') must be absent from all fields
        distribution_keys = [k.lower() for k in data["concept_mastery_distribution"].keys()]
        self.assertIn("graph representation", distribution_keys)
        self.assertNotIn("raft consensus", distribution_keys)

        hotspot_concepts = [h.get("concept", "").lower() for h in data["class_confusion_hotspots"]]
        self.assertNotIn("raft consensus", hotspot_concepts)

        rec_concepts = [r.get("concept", "").lower() for r in data["teaching_recommendations"]]
        self.assertNotIn("raft consensus", rec_concepts)

        # Check roster for student 1
        s1_roster = next((s for s in data["student_roster"] if s["student_id"] == self.student_1_id), None)
        self.assertIsNotNone(s1_roster)
        weak_topics = [t.lower() for t in s1_roster.get("weak_topics", [])]
        self.assertNotIn("raft consensus", weak_topics)
        misunderstood = [m.lower() for m in s1_roster.get("misunderstood_concepts", [])]
        self.assertNotIn("raft consensus", misunderstood)
        revision_req = [r.lower() for r in s1_roster.get("revision_required", [])]
        self.assertNotIn("raft consensus", revision_req)

    def test_33_course_b_adaptation_history_never_appears_in_course_a_teacher_profile(self):
        """33. Teacher of Course A cannot see adaptation history entries belonging to Course B."""
        from sqlalchemy.orm.attributes import flag_modified
        from app.models.learning_signals import AdaptiveDecisionLog
        db = self.SessionTesting()
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.adaptation_history = [
            {
                "timestamp": "2026-11-24T10:00:00",
                "decision_type": "simplify",
                "concept": "graph representation",
                "rationale": "Pacing adjustment for graphs",
                "course_id": self.course_1_id
            },
            {
                "timestamp": "2026-11-24T11:00:00",
                "decision_type": "give_example",
                "concept": "raft consensus",
                "rationale": "Consensus breakdown example in Course B",
                "course_id": self.course_2_id
            }
        ]
        flag_modified(profile, "adaptation_history")
        db.commit()
        db.close()

        # Teacher A queries student 1 profile
        resp_teacher = self.client.get(f"/api/v1/adaptive/profile/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp_teacher.status_code, 200)
        t_history = resp_teacher.json().get("adaptation_history", [])
        t_concepts = [e.get("concept", "").lower() for e in t_history]
        self.assertIn("graph representation", t_concepts)
        self.assertNotIn("raft consensus", t_concepts)

        # Student self-access retains global adaptation history
        resp_student = self.client.get("/api/v1/adaptive/profile/me", headers=self.auth_s1)
        self.assertEqual(resp_student.status_code, 200)
        s_history = resp_student.json().get("adaptation_history", [])
        s_concepts = [e.get("concept", "").lower() for e in s_history]
        self.assertIn("graph representation", s_concepts)
        self.assertIn("raft consensus", s_concepts)

    def test_34_course_b_interventions_never_appear_in_course_a_student_analytics(self):
        """34. Teacher of Course A cannot see recent interventions belonging to Course B."""
        from app.models.learning_signals import AdaptiveDecisionLog
        db = self.SessionTesting()
        log_a = AdaptiveDecisionLog(
            student_id=self.student_1_id, course_id=self.course_1_id,
            decision_type="simplify", concept="graph representation",
            rationale="Course A graph rationale", created_at=datetime.utcnow() - timedelta(hours=1)
        )
        log_b = AdaptiveDecisionLog(
            student_id=self.student_1_id, course_id=self.course_2_id,
            decision_type="give_example", concept="raft consensus",
            rationale="Course B consensus rationale", created_at=datetime.utcnow()
        )
        db.add_all([log_a, log_b])
        db.commit()
        db.close()

        # Teacher A queries student analytics
        resp_teacher = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp_teacher.status_code, 200)
        interventions = resp_teacher.json().get("recent_interventions", [])
        interv_concepts = [i.get("concept", "").lower() for i in interventions]
        self.assertIn("graph representation", interv_concepts)
        self.assertNotIn("raft consensus", interv_concepts)

        # Student queries own analytics -> retains all
        resp_student = self.client.get("/api/v1/adaptive/student-analytics", headers=self.auth_s1)
        self.assertEqual(resp_student.status_code, 200)
        s_interventions = resp_student.json().get("recent_interventions", [])
        s_interv_concepts = [i.get("concept", "").lower() for i in s_interventions]
        self.assertIn("graph representation", s_interv_concepts)
        self.assertIn("raft consensus", s_interv_concepts)

    def test_35_missing_learner_profile_returns_valid_empty_response(self):
        """35. Enrolled student without a LearnerProfile row returns HTTP 200 with clean default structure."""
        db = self.SessionTesting()
        # Enroll student_blank in course 1 so teacher is authorized to inspect
        enr_blank = Enrollment(id=4499, student_id=self.student_blank_id, course_id=self.course_1_id, progress_percentage=0.0)
        db.add(enr_blank)
        db.commit()
        db.close()

        resp = self.client.get(f"/api/v1/adaptive/profile/{self.student_blank_id}", headers=self.auth_teacher)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["student_id"], self.student_blank_id)
        self.assertEqual(data["concept_mastery"], {})
        self.assertEqual(data["strong_topics"], [])
        self.assertEqual(data["weak_topics"], [])
        self.assertEqual(data["misunderstood_concepts"], [])
        self.assertEqual(data["adaptation_history"], [])
        self.assertEqual(data["total_quizzes_completed"], 0)

    def test_36_course_b_quiz_attempts_never_appear_in_course_a_quiz_trends(self):
        """36. Teacher of Course A only sees quiz trends belonging to Course A."""
        from app.models.quiz import Quiz, QuizAttempt
        db = self.SessionTesting()
        q1 = Quiz(id=4701, course_id=self.course_1_id, title="Algorithms Quiz 1")
        q2 = Quiz(id=4702, course_id=self.course_2_id, title="Distributed Systems Quiz 2")
        db.add_all([q1, q2])

        att1 = QuizAttempt(
            id=4801, student_id=self.student_1_id, quiz_id=4701,
            score_percentage=92.0, completed_at=datetime.utcnow() - timedelta(days=2)
        )
        att2 = QuizAttempt(
            id=4802, student_id=self.student_1_id, quiz_id=4702,
            score_percentage=55.0, completed_at=datetime.utcnow() - timedelta(days=1)
        )
        db.add_all([att1, att2])
        db.commit()
        db.close()

        # Teacher A queries student analytics
        resp_teacher = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp_teacher.status_code, 200)
        trends = resp_teacher.json().get("quiz_performance_trends", [])
        attempt_ids = [t["attempt_id"] for t in trends]
        self.assertIn(4801, attempt_ids)
        self.assertNotIn(4802, attempt_ids)

        # Student queries own analytics -> sees all attempts
        resp_student = self.client.get("/api/v1/adaptive/student-analytics", headers=self.auth_s1)
        self.assertEqual(resp_student.status_code, 200)
        s_trends = resp_student.json().get("quiz_performance_trends", [])
        s_attempt_ids = [t["attempt_id"] for t in s_trends]
        self.assertIn(4801, s_attempt_ids)
        self.assertIn(4802, s_attempt_ids)

    def test_37_ambiguous_mastery_is_not_falsely_attributed_to_teacher_course(self):
        """37. Ambiguous concept shared across courses with evidence only in Course B is excluded from Course A teacher."""
        from sqlalchemy.orm.attributes import flag_modified
        from app.models.course import VideoKnowledge
        from app.models.practice import AdaptivePracticeSession
        db = self.SessionTesting()
        # Add shared concept "Recursion" to Course 1 and Course 2
        vk_shared_1 = VideoKnowledge(
            id=4591, course_id=self.course_1_id, module_id=self.mod_1_id,
            video_url="https://example.com/rec1.mp4", detected_topic="Recursion",
            concepts=["Recursion"]
        )
        vk_shared_2 = VideoKnowledge(
            id=4592, course_id=self.course_2_id, module_id=self.mod_3_id,
            video_url="https://example.com/rec2.mp4", detected_topic="Recursion",
            concepts=["Recursion"]
        )
        db.add_all([vk_shared_1, vk_shared_2])

        # Student only practiced "Recursion" in Course 2 (NOT Course 1)
        prac_b = AdaptivePracticeSession(
            student_id=self.student_1_id, course_id=self.course_2_id, concept="Recursion",
            difficulty="Medium", num_questions=3, total_questions=3, score_percentage=30.0,
            status="completed", questions_data=[], completed_at=datetime.utcnow()
        )
        db.add(prac_b)

        # Global profile has recursion
        profile = LearningProfileService.get_or_create_profile(db, self.student_1_id)
        profile.concept_mastery["recursion"] = {"score": 0.30, "attempts": 2}
        flag_modified(profile, "concept_mastery")
        db.commit()
        db.close()

        # Teacher A queries student profile
        resp_teacher = self.client.get(f"/api/v1/adaptive/profile/{self.student_1_id}", headers=self.auth_teacher)
        self.assertEqual(resp_teacher.status_code, 200)
        t_mastery = resp_teacher.json().get("concept_mastery", {})
        # "recursion" must NOT be falsely attributed to Course 1 because student had evidence only in Course 2
        self.assertNotIn("recursion", t_mastery)

        # Student self-access retains global "recursion"
        resp_student = self.client.get("/api/v1/adaptive/profile/me", headers=self.auth_s1)
        self.assertEqual(resp_student.status_code, 200)
        s_mastery = resp_student.json().get("concept_mastery", {})
        self.assertIn("recursion", s_mastery)

    def test_38_student_and_admin_retain_full_global_profiles_and_rbacs_hold(self):
        """38. Student self-access and admin global access are preserved; cross-student access is denied."""
        # Student cannot query another student's profile
        resp_cross_prof = self.client.get(f"/api/v1/adaptive/profile/{self.student_2_id}", headers=self.auth_s1)
        self.assertEqual(resp_cross_prof.status_code, 403)

        # Student cannot query another student's analytics
        resp_cross_analytics = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_2_id}", headers=self.auth_s1)
        self.assertEqual(resp_cross_analytics.status_code, 403)

        # Admin retains access to all students
        resp_admin_prof = self.client.get(f"/api/v1/adaptive/profile/{self.student_2_id}", headers=self.auth_admin)
        self.assertEqual(resp_admin_prof.status_code, 200)

        resp_admin_analytics = self.client.get(f"/api/v1/adaptive/student-analytics/{self.student_2_id}", headers=self.auth_admin)
        self.assertEqual(resp_admin_analytics.status_code, 200)


    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.pop(get_db, None)

if __name__ == "__main__":
    unittest.main()
