import os
import sys
import unittest
from pathlib import Path
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent

# Ensure backend root is on sys.path
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import Base, get_db
import app.models
from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.learner_profile import LearnerProfile
from app.core.security import create_access_token, get_password_hash
from app.services.learning_profile_service import LearningProfileService
from app.services.adaptive_decision_engine import AdaptiveDecisionEngine
from app.core.gemini_key_manager import GeminiKeyManager, _KeyState
from main import app

class Phase3QualityAuditTest(unittest.TestCase):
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

        # Seed Users
        db = cls.SessionTesting()
        cls.teacher_id = 901
        cls.student_id = 902
        cls.other_student_id = 903

        teacher = User(
            id=cls.teacher_id,
            email="prof_audit@eduflow.test",
            username="prof_audit",
            full_name="Prof Audit",
            role="teacher",
            hashed_password=get_password_hash("password123"),
            is_active=True,
            is_verified=True
        )
        student1 = User(
            id=cls.student_id,
            email="alice_audit@eduflow.test",
            username="alice_audit",
            full_name="Alice Audit",
            role="student",
            hashed_password=get_password_hash("password123"),
            is_active=True,
            is_verified=True
        )
        student2 = User(
            id=cls.other_student_id,
            email="bob_audit@eduflow.test",
            username="bob_audit",
            full_name="Bob Audit",
            role="student",
            hashed_password=get_password_hash("password123"),
            is_active=True,
            is_verified=True
        )
        course = Course(
            id=910,
            title="Audit Algorithms",
            description="Testing course for quality audit",
            teacher_id=cls.teacher_id,
            status="published"
        )
        module = Module(
            id=920,
            course_id=910,
            title="Audit Invariants",
            description="Audit module",
            video_url="https://www.youtube.com/watch?v=audit123",
            source_type="youtube"
        )
        enrollment = Enrollment(student_id=cls.student_id, course_id=910)
        db.add_all([teacher, student1, student2, course, module, enrollment])
        db.commit()
        db.close()

        cls.teacher_token = create_access_token(str(cls.teacher_id), role="teacher")
        cls.student_token = create_access_token(str(cls.student_id), role="student")
        cls.other_student_token = create_access_token(str(cls.other_student_id), role="student")

    @classmethod
    def tearDownClass(cls):
        GeminiKeyManager._keys = []
        GeminiKeyManager._index = 0
        GeminiKeyManager._initialized = False
        if getattr(cls, "_prev_get_db_override", None) is not None:
            app.dependency_overrides[get_db] = cls._prev_get_db_override
        else:
            app.dependency_overrides.pop(get_db, None)
        if getattr(cls, "engine", None) is not None:
            cls.engine.dispose()

    # =========================================================================
    # AUDIT 1: Video replay must NOT decrease concept mastery
    # =========================================================================
    def test_audit_01_video_replay_does_not_decrease_mastery(self):
        """Verifies that replaying a video section does NOT decrease concept mastery."""
        db = self.SessionTesting()
        try:
            # Baseline mastery: initialize concept at 0.50
            entry_before = LearningProfileService.update_concept_mastery(
                db, self.student_id, "binary search", "comprehension_got_it"
            )
            score_before = entry_before["score"]

            # Replay video section 3 times
            for _ in range(3):
                entry_after = LearningProfileService.update_concept_mastery(
                    db, self.student_id, "binary search", "video_replay"
                )

            # Score MUST NOT have decreased
            self.assertEqual(entry_after["score"], score_before)
            # But attempts / interaction counter should have incremented
            self.assertGreater(entry_after["attempts"], entry_before["attempts"])

            # Verify through API signal endpoint
            res = self.client.post(
                "/api/v1/adaptive/signal",
                headers={"Authorization": f"Bearer {self.student_token}"},
                json={
                    "course_id": 910,
                    "module_id": 920,
                    "signal_type": "video_replay",
                    "concept": "binary search",
                    "timestamp_seconds": 45.0
                }
            )
            self.assertEqual(res.status_code, 200)
            data = res.json()
            self.assertEqual(data["updated_mastery"]["score"], score_before)
        finally:
            db.close()

    # =========================================================================
    # AUDIT 2: Repeated replay triggers scaffolding in AdaptiveDecisionEngine
    # =========================================================================
    def test_audit_02_video_replay_generates_difficulty_signal(self):
        """Verifies that repeated video replays trigger slow_down/step_by_step guidance."""
        db = self.SessionTesting()
        try:
            context = {
                "course_id": 910,
                "module_id": 920,
                "video_replay_count": 3,
                "video_section_concept": "binary search invariants"
            }
            decision = AdaptiveDecisionEngine.evaluate(db, self.student_id, context)
            self.assertEqual(decision.decision_type, "slow_down")
            self.assertIn("video_replay_multiple", decision.signals_used)
            self.assertIn("Pacing difficulty detected", decision.rationale)
        finally:
            db.close()

    # =========================================================================
    # AUDIT 3: Attention telemetry connection & missing webcam non-penalty
    # =========================================================================
    def test_audit_03_attention_telemetry_connection_and_missing_webcam_safety(self):
        """
        Verifies that:
        1. Low attention triggers focus_nudge without lowering mastery.
        2. Missing webcam data (attention=None) does not lower mastery or cause false alarms.
        """
        db = self.SessionTesting()
        try:
            # 1. Low attention triggers focus_nudge
            context_low_att = {
                "attention_score": 0.25,
                "video_section_concept": "proof of correctness"
            }
            decision_low = AdaptiveDecisionEngine.evaluate(db, self.student_id, context_low_att)
            self.assertEqual(decision_low.decision_type, "focus_nudge")
            self.assertIn("low_attention_telemetry", decision_low.signals_used)

            # 2. Missing webcam data (attention is None) -> safely defaults to continue (no penalty)
            context_no_webcam = {
                "attention_score": None,
                "student_profile": {
                    "concept_mastery": {},
                    "strong_topics": [],
                    "weak_topics": [],
                    "avg_quiz_score": 75.0
                }
            }
            decision_none = AdaptiveDecisionEngine.evaluate(db, self.student_id, context_no_webcam)
            self.assertEqual(decision_none.decision_type, "continue")
            self.assertEqual(decision_none.confidence, 1.0)
        finally:
            db.close()

    # =========================================================================
    # AUDIT 4: Gemini Key Rotation, Unique Identifier, and Safe Fallback
    # =========================================================================
    def test_audit_04_gemini_key_rotation_and_safe_fallback(self):
        """Verifies Gemini key rotation on 429, permanent failure on 401/403, and safe fallback."""
        GeminiKeyManager._keys = [
            _KeyState(key_id="key_1", key="AIzaSyKeyOne11111111111111111111111", display="AIzaSyKe1..."),
            _KeyState(key_id="key_2", key="AIzaSyKeyTwo22222222222222222222222", display="AIzaSyKe2..."),
            _KeyState(key_id="key_3", key="AIzaSyKeyThr33333333333333333333333", display="AIzaSyKe3...")
        ]
        GeminiKeyManager._index = 0
        GeminiKeyManager._initialized = True

        # 1. Key 1 receives 429 quota error -> marked RATE_LIMITED
        GeminiKeyManager.report_error("key_1", Exception("429 Resource Exhausted"))
        summary = GeminiKeyManager.status_summary()
        self.assertEqual(summary[0]["status"], "RATE_LIMITED")

        # 2. Key 2 is selected next
        next_state = GeminiKeyManager._next_active_state()
        self.assertEqual(next_state.key_id, "key_2")

        # 3. Key 2 receives 401 Invalid Key -> marked FAILED permanently (no retry)
        GeminiKeyManager.report_error("key_2", Exception("401 API key not valid"))
        summary2 = GeminiKeyManager.status_summary()
        self.assertEqual(summary2[1]["status"], "FAILED")

        # 4. Key 3 is selected next
        next_state3 = GeminiKeyManager._next_active_state()
        self.assertEqual(next_state3.key_id, "key_3")

        # 5. When all keys fail, get_client returns None and safe local fallback works
        for k in GeminiKeyManager._keys:
            k.status = "FAILED"
        self.assertIsNone(GeminiKeyManager.get_client())

        from app.services.ai_provider import GeminiProvider
        provider = GeminiProvider()
        fallback = provider._fallback_answer("What is Big-O?", "Asymptotic Analysis")
        self.assertIn("answer", fallback)
        self.assertIn("simplified_explanation", fallback)

    def test_audit_04b_gemini_key_similar_prefix_unique_identification(self):
        """
        Verifies that two keys with identical masked display strings ("AIzaSyPr...")
        are strictly identified ONLY by their unique internal key_id.
        Passing the masked display string to report_error is rejected and has zero effect.
        """
        # Two distinct keys with identical masked display strings:
        k1 = _KeyState(key_id="key_alpha", key="AIzaSyPrefixA111111111111111111111", display="AIzaSyPr...")
        k2 = _KeyState(key_id="key_beta",  key="AIzaSyPrefixB222222222222222222222", display="AIzaSyPr...")
        GeminiKeyManager._keys = [k1, k2]
        GeminiKeyManager._index = 0
        GeminiKeyManager._initialized = True

        # 1. Attempting to report error using masked display string MUST be ignored (no display matching)
        GeminiKeyManager.report_error("AIzaSyPr...", Exception("429 Quota Exceeded"))
        self.assertEqual(k1.status, "ACTIVE")
        self.assertEqual(k2.status, "ACTIVE")

        # 2. Reporting error using unique key_id="key_beta" affects ONLY key_beta
        GeminiKeyManager.report_error("key_beta", Exception("429 Quota Exceeded"))

        # key_alpha MUST remain ACTIVE, key_beta MUST be RATE_LIMITED
        self.assertEqual(k1.status, "ACTIVE")
        self.assertEqual(k2.status, "RATE_LIMITED")

        # Next active must select key_alpha
        active = GeminiKeyManager._next_active_state()
        self.assertIsNotNone(active)
        self.assertEqual(active.key_id, "key_alpha")

    # =========================================================================
    # AUDIT 4C: Missing webcam telemetry and non-penalty normalization
    # =========================================================================
    def test_audit_04c_multimodal_snapshot_webcam_telemetry_variations(self):
        """
        Verifies multimodal adaptive service behavior across webcam states:
        1. Telemetry present -> attention is included in composite mastery.
        2. Telemetry absent (webcam off / disabled / permission denied) ->
           attention excluded, weights re-normalized to 100%, no penalty.
        """
        from app.services.multimodal_adaptive_service import MultimodalAdaptiveService
        from app.models.affective import AffectiveTelemetry
        from datetime import datetime

        db = self.SessionTesting()
        try:
            # Clean any telemetry for other_student_id
            db.query(AffectiveTelemetry).filter(AffectiveTelemetry.student_id == self.other_student_id).delete()
            db.commit()

            # State 1: No telemetry (webcam disabled or permission denied)
            snap_no_cam = MultimodalAdaptiveService.compute_student_snapshot(
                db, self.other_student_id, course_id=910, video_progress_pct=60.0
            )
            # Attention should be None in radar metrics and attention_score
            self.assertIsNone(snap_no_cam["radar_metrics"]["attention_focus"])
            self.assertIsNone(snap_no_cam["attention_score"])
            # Re-normalized composite score exists and is valid
            self.assertGreater(snap_no_cam["composite_mastery_index"], 0.0)
            self.assertLessEqual(snap_no_cam["composite_mastery_index"], 1.0)

            # State 2: Telemetry present (webcam active)
            t1 = AffectiveTelemetry(
                student_id=self.other_student_id,
                course_id=910,
                attention=0.88,
                confusion=0.10,
                engagement=0.90,
                primary_state="FOCUSED"
            )
            db.add(t1)
            db.commit()

            snap_with_cam = MultimodalAdaptiveService.compute_student_snapshot(
                db, self.other_student_id, course_id=910, video_progress_pct=60.0
            )
            self.assertIsNotNone(snap_with_cam["radar_metrics"]["attention_focus"])
            self.assertEqual(snap_with_cam["radar_metrics"]["attention_focus"], 88.0)
            self.assertEqual(snap_with_cam["attention_score"], 0.88)
        finally:
            db.close()

    # =========================================================================
    # AUDIT 5: Authorization & Data Privacy Verification
    # =========================================================================
    def test_audit_05_authorization_and_data_privacy(self):
        """
        Verifies:
        1. Student cannot access another student's profile.
        2. Student cannot access teacher class analytics.
        3. Teacher can access class analytics.
        4. Keys never appear in profile or analytics payloads.
        """
        # 1. Student A tries to view Student B's profile -> 403 Forbidden
        res_cross = self.client.get(
            f"/api/v1/adaptive/profile/{self.other_student_id}",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_cross.status_code, 403)

        # 2. Student A tries to view class analytics -> 403 Forbidden
        res_class_student = self.client.get(
            "/api/v1/adaptive/class-analytics/910",
            headers={"Authorization": f"Bearer {self.student_token}"}
        )
        self.assertEqual(res_class_student.status_code, 403)

        # 3. Teacher views class analytics -> 200 OK
        res_class_teacher = self.client.get(
            "/api/v1/adaptive/class-analytics/910",
            headers={"Authorization": f"Bearer {self.teacher_token}"}
        )
        self.assertEqual(res_class_teacher.status_code, 200)

        # 4. Verify no API keys in response payloads
        payload_str = str(res_class_teacher.json())
        self.assertNotIn("AIzaSy", payload_str)
        self.assertNotIn("GEMINI_API_KEY", payload_str)

    # =========================================================================
    # AUDIT 6: Alembic Versioned Migration Execution Verification
    # =========================================================================
    def test_audit_06_alembic_migration_graph(self):
        """Verifies that Alembic migration graph has a single linear head k1l2m3n4o5p6 and contains j0k1l2m3n4o5, h8i9j0k1l2m3 & 7a8e9f1b2c3d."""
        from alembic.config import Config
        from alembic.script import ScriptDirectory

        cfg = Config(str(BACKEND_DIR / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
        script = ScriptDirectory.from_config(cfg)
        heads = script.get_heads()
        self.assertEqual(heads, ["k1l2m3n4o5p6"])
        revisions = [rev.revision for rev in script.walk_revisions()]
        self.assertIn("j0k1l2m3n4o5", revisions)
        self.assertIn("h8i9j0k1l2m3", revisions)
        self.assertIn("7a8e9f1b2c3d", revisions)
        self.assertIn("5f5dabde2309", revisions)
        self.assertEqual(revisions[0], "k1l2m3n4o5p6")

    def test_audit_06b_alembic_upgrade_and_downgrade_execution(self):
        """
        Executes real Alembic upgrade to 7a8e9f1b2c3d and downgrade back to 5f5dabde2309
        against a temporary SQLite database, verifying table creation, schema additions,
        and safe rollback.
        """
        import tempfile
        from alembic import command
        from alembic.config import Config
        from sqlalchemy import inspect, text

        temp_db_fd, temp_db_path = tempfile.mkstemp(suffix=".db")
        os.close(temp_db_fd)
        temp_db_uri = f"sqlite:///{temp_db_path.replace(os.sep, '/')}"
        eng = None

        try:
            cfg = Config(str(BACKEND_DIR / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
            cfg.set_main_option("sqlalchemy.url", temp_db_uri)

            # 1. Upgrade to previous head 5f5dabde2309
            command.upgrade(cfg, "5f5dabde2309")
            eng = create_engine(temp_db_uri)
            insp = inspect(eng)
            tables_5f = insp.get_table_names()
            self.assertIn("alembic_version", tables_5f)
            self.assertNotIn("adaptive_decision_logs", tables_5f)
            self.assertNotIn("learning_signal_events", tables_5f)
            self.assertNotIn("multimodal_snapshots", tables_5f)
            self.assertNotIn("comprehension_feedback", tables_5f)

            # 2. Upgrade to 7a8e9f1b2c3d (Phase 3 migration)
            command.upgrade(cfg, "7a8e9f1b2c3d")
            insp = inspect(eng)
            tables_7a = insp.get_table_names()
            self.assertIn("adaptive_decision_logs", tables_7a)
            self.assertIn("learning_signal_events", tables_7a)
            self.assertIn("multimodal_snapshots", tables_7a)
            self.assertIn("comprehension_feedback", tables_7a)
            self.assertIn("adaptive_learning_reports", tables_7a)

            # Verify learner_profiles table columns
            if "learner_profiles" in tables_7a:
                cols = [c["name"] for c in insp.get_columns("learner_profiles")]
                self.assertIn("misunderstood_concepts", cols)
                self.assertIn("revision_required", cols)
                self.assertIn("concept_mastery", cols)

            # 3. Downgrade back to 5f5dabde2309
            command.downgrade(cfg, "5f5dabde2309")
            insp = inspect(eng)
            tables_downgraded = insp.get_table_names()
            self.assertNotIn("adaptive_decision_logs", tables_downgraded)
            self.assertNotIn("learning_signal_events", tables_downgraded)
            self.assertNotIn("multimodal_snapshots", tables_downgraded)
            self.assertNotIn("comprehension_feedback", tables_downgraded)
        finally:
            if eng is not None:
                eng.dispose()
            if os.path.exists(temp_db_path):
                try:
                    os.remove(temp_db_path)
                except Exception:
                    pass

if __name__ == "__main__":
    unittest.main()
