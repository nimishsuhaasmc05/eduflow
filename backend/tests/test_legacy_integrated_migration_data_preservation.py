import os
import sys
import unittest
import tempfile
from pathlib import Path
from sqlalchemy import create_engine, inspect, text
from alembic.config import Config
from alembic import command
import psycopg

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Ensure backend root is on sys.path
sys.path.insert(0, str(BACKEND_DIR))

class MigrationDataPreservationTest(unittest.TestCase):
    """
    Verifies that Alembic migration 7a8e9f1b2c3d:
    1. Preserves existing seeded records (Users, Courses, CourseModules, Enrollments, Telemetry).
    2. Supports Phase 1 (VideoExplainerInteraction) and Phase 2 (AIGeneratedVideo) and Module source_type.
    3. On Phase 3 downgrade to 5f5dabde2309:
       - Phase 1 & Phase 2 records and tables SURVIVE and remain fully accessible.
       - Module source_type information SURVIVES.
       - Only genuinely Phase 3-specific structures (adaptive_decision_logs, multimodal_snapshots,
         comprehension_feedback, learning_signal_events, adaptive_learning_reports, and concept mastery columns)
         are removed.
    4. On re-upgrade to 7a8e9f1b2c3d:
       - Phase 3 tables are restored cleanly with Phase 1 & Phase 2 data preserved.
    Runs separately on SQLite and PostgreSQL.
    """

    def _seed_and_test_database(self, db_uri: str, is_postgres: bool = False):
        cfg = Config(str(BACKEND_DIR / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
        cfg.set_main_option("sqlalchemy.url", db_uri.replace("%", "%%"))

        # 1. Migrate to previous head 5f5dabde2309
        command.upgrade(cfg, "5f5dabde2309")

        engine = create_engine(db_uri)
        try:
            with engine.begin() as conn:
                # Seed Users
                conn.execute(text(
                    "INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active) "
                    "VALUES (101, 'preserv_teacher@eduflow.test', 'p_teacher', 'Prof Preservation', 'hash', 'teacher', true)"
                ))
                conn.execute(text(
                    "INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active) "
                    "VALUES (102, 'preserv_student@eduflow.test', 'p_student', 'Student Preservation', 'hash', 'student', true)"
                ))
                # Seed Courses
                conn.execute(text(
                    "INSERT INTO courses (id, title, description, teacher_id) "
                    "VALUES (201, 'Data Preservation Course', 'Testing migration safety', 101)"
                ))
                # Seed Course Module
                conn.execute(text(
                    "INSERT INTO course_modules (id, course_id, title, duration_minutes, video_url) "
                    "VALUES (301, 201, 'Module 1 - Invariants', 15, 'https://example.com/v.mp4')"
                ))
                # Seed Enrollment
                conn.execute(text(
                    "INSERT INTO enrollments (id, student_id, course_id, progress_percentage) "
                    "VALUES (401, 102, 201, 45.0)"
                ))
                # Seed Existing Learning Records (AffectiveTelemetry)
                conn.execute(text(
                    "INSERT INTO affective_telemetry (id, student_id, course_id, module_id, attention, confusion, boredom, engagement, distraction, cognitive_load, primary_state) "
                    "VALUES (501, 102, 201, 301, 0.85, 0.15, 0.10, 0.90, 0.05, 0.45, 'ENGAGED')"
                ))

            # 2. Upgrade to Phase 3 revision (7a8e9f1b2c3d)
            command.upgrade(cfg, "7a8e9f1b2c3d")

            # 3. Insert Phase 1, Phase 2, and Phase 3 Sample Data
            with engine.begin() as conn:
                # Phase 1: Video Explainer Interaction
                conn.execute(text(
                    "INSERT INTO video_explainer_interactions (id, student_id, course_id, module_id, video_url, timestamp_seconds, timestamp_label, question, answer, grounding_type) "
                    "VALUES (1, 102, 201, 301, 'https://example.com/v.mp4', 45.0, '00:45', 'What is an invariant?', 'An invariant is a property that remains true...', 'VIDEO_GROUNDED')"
                ))
                # Phase 2: AI Generated Video
                conn.execute(text(
                    "INSERT INTO ai_generated_videos (id, teacher_id, course_id, title, topic, status, target_duration_seconds, total_duration_seconds) "
                    "VALUES (1, 101, 201, 'AI Binary Search', 'Binary Search Invariants', 'ready_for_review', 300, 300)"
                ))
                # Module source_type update (Phase 2 generated video reference)
                conn.execute(text(
                    "UPDATE course_modules SET source_type = 'ai_generated' WHERE id = 301"
                ))
                # Phase 3: Adaptive Comprehension Feedback & Decision Log
                conn.execute(text(
                    "INSERT INTO comprehension_feedback (id, student_id, course_id, module_id, timestamp_seconds, feedback_type, concept) "
                    "VALUES (601, 102, 201, 301, 45.0, 'got_it', 'binary search')"
                ))
                conn.execute(text(
                    "INSERT INTO adaptive_decision_logs (id, student_id, course_id, module_id, decision_type, concept, rationale, confidence) "
                    "VALUES (701, 102, 201, 301, 'continue', 'binary search', 'Mastery high', 0.95)"
                ))

            # 4. Perform Phase 3 Downgrade back to 5f5dabde2309
            command.downgrade(cfg, "5f5dabde2309")
            insp_downgrade = inspect(engine)
            table_names_downgrade = insp_downgrade.get_table_names()

            # 5. Verify Phase 3 Downgrade Rollback Safety
            # Phase 3-ONLY tables MUST be removed:
            phase3_only_tables = [
                'adaptive_decision_logs',
                'comprehension_feedback',
                'learning_signal_events',
                'adaptive_learning_reports',
                'multimodal_snapshots'
            ]
            for tbl in phase3_only_tables:
                self.assertNotIn(tbl, table_names_downgrade, f"Phase 3 table '{tbl}' must be removed by downgrade")

            # Phase 1 and Phase 2 tables MUST SURVIVE:
            self.assertIn("video_explainer_interactions", table_names_downgrade, "Phase 1 video_explainer_interactions table MUST survive downgrade")
            self.assertIn("ai_generated_videos", table_names_downgrade, "Phase 2 ai_generated_videos table MUST survive downgrade")

            # Verify Phase 1 and Phase 2 data and schema attributes are preserved:
            with engine.begin() as conn:
                # Phase 1 Explainer data intact:
                p1_count = conn.execute(text("SELECT count(*) FROM video_explainer_interactions WHERE id = 1")).scalar()
                self.assertEqual(p1_count, 1, "Phase 1 explainer interaction record must survive downgrade")

                # Phase 2 Video Creator data intact:
                p2_count = conn.execute(text("SELECT count(*) FROM ai_generated_videos WHERE id = 1")).scalar()
                self.assertEqual(p2_count, 1, "Phase 2 AI video record must survive downgrade")

                # Course Module source_type intact:
                mod_source = conn.execute(text("SELECT source_type FROM course_modules WHERE id = 301")).scalar()
                self.assertEqual(mod_source, "ai_generated", "course_modules.source_type must survive downgrade")

                # Pre-existing Users, Courses, Enrollments, Telemetry intact:
                u_count = conn.execute(text("SELECT count(*) FROM users WHERE id IN (101, 102)")).scalar()
                self.assertEqual(u_count, 2, "Users must survive downgrade")
                c_count = conn.execute(text("SELECT count(*) FROM courses WHERE id = 201")).scalar()
                self.assertEqual(c_count, 1, "Course must survive downgrade")
                t_count = conn.execute(text("SELECT count(*) FROM affective_telemetry WHERE id = 501")).scalar()
                self.assertEqual(t_count, 1, "Telemetry must survive downgrade")

            # 6. Re-upgrade to 7a8e9f1b2c3d and verify Phase 3 functionality is restored
            command.upgrade(cfg, "7a8e9f1b2c3d")
            insp_reup = inspect(engine)
            table_names_reup = insp_reup.get_table_names()
            for tbl in phase3_only_tables:
                self.assertIn(tbl, table_names_reup, f"Phase 3 table '{tbl}' must be restored on re-upgrade")

            # Phase 1 & 2 data STILL intact after re-upgrade:
            with engine.begin() as conn:
                p1_count_after = conn.execute(text("SELECT count(*) FROM video_explainer_interactions WHERE id = 1")).scalar()
                self.assertEqual(p1_count_after, 1, "Phase 1 explainer interaction record must remain intact after re-upgrade")
                p2_count_after = conn.execute(text("SELECT count(*) FROM ai_generated_videos WHERE id = 1")).scalar()
                self.assertEqual(p2_count_after, 1, "Phase 2 AI video record must remain intact after re-upgrade")

                # Insert new Phase 3 record again:
                conn.execute(text(
                    "INSERT INTO comprehension_feedback (id, student_id, course_id, module_id, timestamp_seconds, feedback_type, concept) "
                    "VALUES (602, 102, 201, 301, 50.0, 'confused', 'binary search')"
                ))
                fb_new = conn.execute(text("SELECT count(*) FROM comprehension_feedback WHERE id = 602")).scalar()
                self.assertEqual(fb_new, 1)
        finally:
            engine.dispose()

    def test_01_sqlite_migration_rollback_and_recovery(self):
        """Tests Alembic upgrade/downgrade/recovery on an isolated SQLite database."""
        temp_db_fd, temp_db_path = tempfile.mkstemp(suffix=".db")
        os.close(temp_db_fd)
        temp_db_uri = f"sqlite:///{temp_db_path.replace(os.sep, '/')}"
        try:
            self._seed_and_test_database(temp_db_uri, is_postgres=False)
        finally:
            if os.path.exists(temp_db_path):
                try:
                    os.remove(temp_db_path)
                except Exception:
                    pass

    def test_02_postgresql_migration_rollback_and_recovery(self):
        """Tests Alembic upgrade/downgrade/recovery on an isolated PostgreSQL test database."""
        admin_url = (os.environ.get("TEST_PG_ADMIN_URL") or "").strip()
        if not admin_url:
            self.skipTest("TEST_PG_ADMIN_URL env var not set; skipping isolated PostgreSQL rollback test.")
        test_db_name = "eduflow_iso_test_db"
        test_db_uri = (os.environ.get("EDUFLOW_ISOLATED_PG_TEST_URL") or "").strip()
        if not test_db_uri:
            from urllib.parse import urlparse, urlunparse
            parsed = urlparse(admin_url.replace("postgresql+psycopg://", "postgresql://"))
            test_db_uri = urlunparse(parsed._replace(scheme="postgresql+psycopg", path=f"/{test_db_name}"))

        try:
            with psycopg.connect(admin_url, autocommit=True) as conn:
                with conn.cursor() as cur:
                    cur.execute(f"""
                        SELECT pg_terminate_backend(pid) FROM pg_stat_activity 
                        WHERE datname = '{test_db_name}' AND pid <> pg_backend_pid();
                    """)
                    cur.execute(f"DROP DATABASE IF EXISTS {test_db_name};")
                    cur.execute(f"CREATE DATABASE {test_db_name};")
        except Exception as e:
            self.skipTest(f"PostgreSQL test database could not be created: {e}")

        try:
            self._seed_and_test_database(test_db_uri, is_postgres=True)
        finally:
            try:
                with psycopg.connect(admin_url, autocommit=True) as conn:
                    with conn.cursor() as cur:
                        cur.execute(f"""
                            SELECT pg_terminate_backend(pid) FROM pg_stat_activity 
                            WHERE datname = '{test_db_name}' AND pid <> pg_backend_pid();
                        """)
                        cur.execute(f"DROP DATABASE IF EXISTS {test_db_name};")
            except Exception:
                pass

if __name__ == "__main__":
    unittest.main()
