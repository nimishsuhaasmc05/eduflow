"""Tests for Alembic migration h8i9j0k1l2m3 (explainer remediation, scenes nullability, and indexes)."""
import io
import json
from pathlib import Path
from unittest.mock import patch

import pytest
from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.util import CommandError
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.models.ai_video import AIGeneratedVideo
from app.models.explainer import VideoExplainerInteraction


BACKEND_DIR = Path(__file__).resolve().parent.parent


def _make_alembic_cfg(output_buffer=None) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"), stdout=output_buffer)
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return cfg


def _seed_legacy_pre_remediation_schema(engine) -> None:
    """Create a populated legacy schema matching pre-h8i9j0k1l2m3 state (at g7h8i9j0k1l2)."""
    ddl_statements = [
        """
        CREATE TABLE alembic_version (
            version_num VARCHAR(32) NOT NULL PRIMARY KEY
        )
        """,
        "INSERT INTO alembic_version (version_num) VALUES ('g7h8i9j0k1l2')",
        """
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            email VARCHAR NOT NULL UNIQUE,
            username VARCHAR NOT NULL UNIQUE,
            full_name VARCHAR NOT NULL,
            hashed_password VARCHAR NOT NULL,
            role VARCHAR NOT NULL,
            is_active BOOLEAN,
            is_verified BOOLEAN NOT NULL DEFAULT 0,
            verification_token_hash VARCHAR,
            verification_token_expires_at DATETIME,
            verification_sent_at DATETIME,
            created_at DATETIME,
            learning_style VARCHAR,
            cognitive_pace VARCHAR,
            total_xp INTEGER,
            streak_days INTEGER,
            avg_attention_score FLOAT,
            avatar_url VARCHAR
        )
        """,
        """
        CREATE TABLE courses (
            id INTEGER PRIMARY KEY,
            title VARCHAR NOT NULL,
            description TEXT NOT NULL,
            category VARCHAR,
            difficulty VARCHAR,
            thumbnail_url VARCHAR,
            status VARCHAR DEFAULT 'published',
            learning_objectives TEXT,
            duration_hours FLOAT DEFAULT 5.0,
            rating FLOAT DEFAULT 4.8,
            teacher_id INTEGER NOT NULL REFERENCES users(id),
            is_premium BOOLEAN NOT NULL DEFAULT 0,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE course_modules (
            id INTEGER PRIMARY KEY,
            course_id INTEGER NOT NULL REFERENCES courses(id),
            title VARCHAR NOT NULL,
            description TEXT,
            "order" INTEGER,
            duration_minutes INTEGER,
            video_url VARCHAR,
            source_type VARCHAR DEFAULT 'url',
            transcript TEXT,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE quizzes (
            id INTEGER PRIMARY KEY,
            course_id INTEGER NOT NULL REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            title VARCHAR NOT NULL,
            target_affect_state VARCHAR,
            is_final_assessment BOOLEAN NOT NULL DEFAULT 0,
            passing_score_percentage FLOAT NOT NULL DEFAULT 70.0,
            max_retakes INTEGER,
            time_limit_minutes INTEGER,
            proctoring_required BOOLEAN NOT NULL DEFAULT 0,
            config_version INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE quiz_attempts (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id),
            quiz_id INTEGER NOT NULL REFERENCES quizzes(id),
            score_percentage FLOAT NOT NULL,
            total_questions INTEGER,
            correct_answers INTEGER,
            affective_state_before VARCHAR,
            affective_state_after VARCHAR,
            is_final_assessment BOOLEAN NOT NULL DEFAULT 0,
            status VARCHAR NOT NULL DEFAULT 'submitted',
            started_at DATETIME,
            proctoring_consent_at DATETIME,
            proctoring_technical_status VARCHAR,
            quiz_config_version INTEGER,
            abandon_reason VARCHAR,
            retry_approval_id INTEGER,
            completed_at DATETIME
        )
        """,
        """
        CREATE TABLE proctoring_events (
            id INTEGER PRIMARY KEY,
            attempt_id INTEGER NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
            student_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER NOT NULL REFERENCES courses(id),
            event_type VARCHAR NOT NULL,
            event_timestamp DATETIME NOT NULL,
            duration_seconds FLOAT,
            event_count INTEGER NOT NULL DEFAULT 1,
            technical_status VARCHAR NOT NULL DEFAULT 'OK',
            created_at DATETIME NOT NULL
        )
        """,
        """
        CREATE TABLE proctoring_retry_approvals (
            id INTEGER PRIMARY KEY,
            approval_token VARCHAR NOT NULL UNIQUE,
            course_id INTEGER NOT NULL REFERENCES courses(id),
            quiz_id INTEGER NOT NULL REFERENCES quizzes(id),
            student_id INTEGER NOT NULL REFERENCES users(id),
            approved_by_user_id INTEGER NOT NULL REFERENCES users(id),
            reason TEXT,
            status VARCHAR NOT NULL DEFAULT 'AVAILABLE',
            consumed_by_attempt_id INTEGER REFERENCES quiz_attempts(id),
            created_at DATETIME NOT NULL,
            consumed_at DATETIME
        )
        """,
        """
        CREATE TABLE adaptive_revision_tasks (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
            concept VARCHAR(255) NOT NULL,
            module_id INTEGER REFERENCES course_modules(id) ON DELETE SET NULL,
            priority VARCHAR(32) NOT NULL DEFAULT 'medium',
            scheduled_date DATETIME NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            sequence_number INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME NOT NULL,
            completed_at DATETIME,
            reassessment_quiz_id INTEGER REFERENCES quizzes(id) ON DELETE SET NULL,
            reassessment_required BOOLEAN NOT NULL DEFAULT 1,
            reassessment_score FLOAT,
            reassessment_completed_at DATETIME,
            reason TEXT,
            suggested_activity TEXT
        )
        """,
        """
        CREATE TABLE adaptive_practice_sessions (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
            module_id INTEGER REFERENCES course_modules(id) ON DELETE SET NULL,
            concept VARCHAR(255),
            difficulty VARCHAR(32) NOT NULL DEFAULT 'Medium',
            num_questions INTEGER NOT NULL DEFAULT 3,
            revision_task_id INTEGER REFERENCES adaptive_revision_tasks(id) ON DELETE SET NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'generated',
            score_percentage FLOAT,
            correct_answers INTEGER,
            total_questions INTEGER,
            questions_data JSON NOT NULL,
            submitted_answers JSON,
            created_at DATETIME NOT NULL,
            completed_at DATETIME
        )
        """,
        """
        CREATE TABLE ai_generated_videos (
            id INTEGER PRIMARY KEY,
            teacher_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            title VARCHAR NOT NULL,
            topic VARCHAR NOT NULL,
            subject VARCHAR DEFAULT 'Computer Science',
            difficulty VARCHAR DEFAULT 'Intermediate',
            description TEXT,
            summary TEXT,
            learning_objectives JSON,
            target_duration_seconds INTEGER DEFAULT 60,
            script_text TEXT,
            scenes JSON NULL,
            knowledge_checks JSON,
            total_duration_seconds INTEGER DEFAULT 60,
            video_url VARCHAR,
            subtitles_vtt TEXT,
            status VARCHAR DEFAULT 'ready_for_review',
            rejection_reason TEXT,
            created_at DATETIME,
            updated_at DATETIME
        )
        """,
        """
        CREATE TABLE video_explainer_interactions (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            video_url VARCHAR,
            timestamp_seconds FLOAT NOT NULL,
            timestamp_label VARCHAR,
            question TEXT NOT NULL,
            answer TEXT NOT NULL,
            simplified_explanation TEXT,
            analogies JSON,
            relevant_section_title VARCHAR,
            jump_back_timestamp_seconds FLOAT,
            jump_back_label VARCHAR,
            grounding_type VARCHAR DEFAULT 'VIDEO_GROUNDED',
            created_at DATETIME,
            video_timestamp_seconds FLOAT NOT NULL DEFAULT 0.0,
            video_timestamp_label VARCHAR,
            grounded_transcript_segment TEXT,
            resolved_confusion BOOLEAN DEFAULT 1
        )
        """,
        # Pre-existing g7h8 tables created without their indexes to test index remediation
        """
        CREATE TABLE certificates (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER NOT NULL REFERENCES courses(id),
            certificate_code VARCHAR NOT NULL UNIQUE,
            issued_at DATETIME
        )
        """,
        """
        CREATE TABLE activity_events (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            event_type VARCHAR NOT NULL,
            title VARCHAR NOT NULL,
            description TEXT,
            xp_earned INTEGER DEFAULT 0,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE intervention_logs (
            id INTEGER PRIMARY KEY,
            student_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            intervention_id VARCHAR NOT NULL UNIQUE,
            intervention_type VARCHAR NOT NULL,
            escalation_level INTEGER DEFAULT 1,
            pre_state VARCHAR NOT NULL,
            pre_attention FLOAT,
            pre_confusion FLOAT,
            pre_engagement FLOAT,
            post_state VARCHAR,
            post_attention FLOAT,
            post_confusion FLOAT,
            post_engagement FLOAT,
            quiz_score FLOAT,
            success BOOLEAN,
            dismissed BOOLEAN DEFAULT 0,
            created_at DATETIME,
            resolved_at DATETIME
        )
        """,
        """
        CREATE TABLE live_classes (
            id INTEGER PRIMARY KEY,
            teacher_id INTEGER NOT NULL REFERENCES users(id),
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            title VARCHAR NOT NULL,
            description TEXT,
            class_code VARCHAR(20) NOT NULL UNIQUE,
            join_token VARCHAR(64) NOT NULL UNIQUE,
            scheduled_at DATETIME,
            started_at DATETIME,
            ended_at DATETIME,
            status VARCHAR(20),
            zoom_meeting_id VARCHAR(50),
            zoom_passcode VARCHAR(20),
            zoom_join_url VARCHAR(255),
            zoom_start_url VARCHAR(255),
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE live_class_participants (
            id INTEGER PRIMARY KEY,
            class_id INTEGER NOT NULL REFERENCES live_classes(id),
            student_id INTEGER NOT NULL REFERENCES users(id),
            joined_at DATETIME,
            left_at DATETIME,
            attendance_duration_seconds FLOAT DEFAULT 0.0,
            connection_status VARCHAR(20)
        )
        """,
        """
        CREATE TABLE class_engagement_samples (
            id INTEGER PRIMARY KEY,
            class_id INTEGER NOT NULL REFERENCES live_classes(id),
            student_id INTEGER NOT NULL REFERENCES users(id),
            timestamp_seconds FLOAT,
            focus_score FLOAT,
            confusion_score FLOAT,
            distraction_score FLOAT,
            cognitive_load_score FLOAT,
            engagement_score FLOAT,
            primary_state VARCHAR(30),
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE class_events (
            id INTEGER PRIMARY KEY,
            class_id INTEGER NOT NULL REFERENCES live_classes(id),
            student_id INTEGER REFERENCES users(id),
            event_type VARCHAR(50) NOT NULL,
            metadata_json JSON,
            timestamp DATETIME
        )
        """,
        """
        CREATE TABLE class_quizzes (
            id INTEGER PRIMARY KEY,
            class_id INTEGER NOT NULL REFERENCES live_classes(id),
            topic VARCHAR(255) NOT NULL,
            difficulty VARCHAR(20),
            questions_json JSON NOT NULL,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE class_quiz_attempts (
            id INTEGER PRIMARY KEY,
            quiz_id INTEGER NOT NULL REFERENCES class_quizzes(id),
            student_id INTEGER NOT NULL REFERENCES users(id),
            score_percentage FLOAT,
            answers_json JSON,
            submitted_at DATETIME
        )
        """,
        """
        CREATE TABLE class_reports (
            id INTEGER PRIMARY KEY,
            class_id INTEGER NOT NULL UNIQUE REFERENCES live_classes(id),
            summary TEXT NOT NULL,
            total_enrolled INTEGER,
            attended_count INTEGER,
            average_attendance_pct FLOAT,
            average_engagement FLOAT,
            average_focus FLOAT,
            average_confusion FLOAT,
            average_distraction FLOAT,
            average_cognitive_load FLOAT,
            topic_analysis_json JSON,
            difficult_sections_json JSON,
            quiz_performance_json JSON,
            ai_recommendations_json JSON,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE rag_chunks (
            id INTEGER PRIMARY KEY,
            course_id INTEGER NOT NULL REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            chunk_text TEXT NOT NULL,
            chunk_index INTEGER,
            source_type VARCHAR,
            metadata_json JSON,
            created_at DATETIME
        )
        """,
        """
        CREATE TABLE video_knowledge (
            id INTEGER PRIMARY KEY,
            video_id VARCHAR,
            video_url VARCHAR NOT NULL,
            course_id INTEGER REFERENCES courses(id),
            module_id INTEGER REFERENCES course_modules(id),
            title VARCHAR,
            detected_topic VARCHAR NOT NULL,
            topic VARCHAR,
            subject VARCHAR,
            summary TEXT,
            learning_objectives TEXT,
            concepts JSON,
            definitions JSON,
            important_points JSON,
            examples JSON,
            procedures JSON,
            formulas JSON,
            timestamps JSON,
            transcript TEXT,
            source_type VARCHAR,
            confidence FLOAT,
            analysis_model VARCHAR,
            analysis_version VARCHAR,
            created_at DATETIME,
            updated_at DATETIME
        )
        """,
    ]

    with engine.begin() as conn:
        for stmt in ddl_statements:
            conn.execute(text(stmt))

        conn.execute(
            text(
                "INSERT INTO users (id, email, username, full_name, hashed_password, role, is_active, is_verified) "
                "VALUES (1, 'teacher@test.ai', 'teacher1', 'Teacher One', 'hash', 'teacher', 1, 1), "
                "(2, 'student@test.ai', 'student1', 'Student One', 'hash', 'student', 1, 1)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO courses (id, title, description, teacher_id, is_premium) "
                "VALUES (1, 'Algorithms 101', 'Core algorithms', 1, 0)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO course_modules (id, course_id, title, \"order\") "
                "VALUES (10, 1, 'Binary Search', 1)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO ai_generated_videos (id, teacher_id, course_id, module_id, title, topic, scenes, status) "
                "VALUES (1, 1, 1, 10, 'Null Scenes Video', 'Recursion', NULL, 'draft'), "
                "(2, 1, 1, 10, 'Populated Scenes Video', 'Sorting', :scenes_json, 'ready_for_review')"
            ),
            {"scenes_json": json.dumps([{"scene_number": 1, "title": "Intro"}])},
        )
        # Row 1: Legacy-only row whose video_timestamp_seconds defaulted to 0.0 during g7h8
        # Row 2: New-format row with valid video_timestamp_seconds=42.5 even though legacy differs
        # Row 3: New-format row with valid video_timestamp_seconds=42.5 and NULL video_timestamp_label
        # Row 4: Legacy zero timestamp row (remains 0.0)
        conn.execute(
            text(
                "INSERT INTO video_explainer_interactions "
                "(id, student_id, course_id, module_id, video_url, timestamp_seconds, timestamp_label, "
                "question, answer, jump_back_label, grounding_type, video_timestamp_seconds, video_timestamp_label) "
                "VALUES "
                "(1, 2, 1, 10, 'https://youtu.be/legacy', 125.5, '02:05', 'Q1', 'A1', '01:00', 'VIDEO_GROUNDED', 0.0, NULL), "
                "(2, 2, 1, 10, 'https://youtu.be/new', 999.0, '16:39', 'Q2', 'A2', '00:15', 'VIDEO_GROUNDED', 42.5, '00:42'), "
                "(3, 2, 1, 10, 'https://youtu.be/lbl', 18.0, '00:43', 'Q3', 'A3', NULL, 'VIDEO_GROUNDED', 42.5, NULL), "
                "(4, 2, 1, 10, 'https://youtu.be/zero', 0.0, NULL, 'Q4', 'A4', NULL, 'VIDEO_GROUNDED', 0.0, NULL)"
            )
        )


def test_remediation_migration_populated_legacy_upgrade_and_downgrade(tmp_path):
    db_path = tmp_path / "legacy_remediation.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    _seed_legacy_pre_remediation_schema(engine)

    cfg = _make_alembic_cfg()
    with patch.object(settings, "DATABASE_URL", db_url):
        command.upgrade(cfg, "head")

        # Verify data preservation, backfill precedence, and nullable alterations
        with engine.connect() as conn:
            ver = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
            assert ver == "k1l2m3n4o5p6"

            rows = conn.execute(
                text(
                    "SELECT id, timestamp_seconds, timestamp_label, video_url, jump_back_label, "
                    "grounding_type, video_timestamp_seconds, video_timestamp_label "
                    "FROM video_explainer_interactions ORDER BY id"
                )
            ).mappings().all()
            assert len(rows) == 4

            # Row 1: legacy 125.5 repaired 0.0 placeholder, label backfilled, legacy columns intact
            assert rows[0]["video_timestamp_seconds"] == pytest.approx(125.5)
            assert rows[0]["video_timestamp_label"] == "02:05"
            assert rows[0]["timestamp_seconds"] == pytest.approx(125.5)
            assert rows[0]["video_url"] == "https://youtu.be/legacy"
            assert rows[0]["jump_back_label"] == "01:00"
            assert rows[0]["grounding_type"] == "VIDEO_GROUNDED"

            # Row 2: valid new timestamp 42.5 and label '00:42' preserved over differing legacy
            assert rows[1]["video_timestamp_seconds"] == pytest.approx(42.5)
            assert rows[1]["video_timestamp_label"] == "00:42"

            # Row 3: valid new timestamp 42.5 preserved while missing new label backfilled from legacy
            assert rows[2]["video_timestamp_seconds"] == pytest.approx(42.5)
            assert rows[2]["video_timestamp_label"] == "00:43"

            # Row 4: 0.0 remains 0.0
            assert rows[3]["video_timestamp_seconds"] == pytest.approx(0.0)

            # ai_generated_videos.scenes backfilled to [] without touching non-null scenes
            vid_rows = conn.execute(
                text("SELECT id, scenes FROM ai_generated_videos ORDER BY id")
            ).mappings().all()
            parsed_scenes_1 = json.loads(vid_rows[0]["scenes"]) if isinstance(vid_rows[0]["scenes"], str) else vid_rows[0]["scenes"]
            assert parsed_scenes_1 == []
            parsed_scenes_2 = json.loads(vid_rows[1]["scenes"]) if isinstance(vid_rows[1]["scenes"], str) else vid_rows[1]["scenes"]
            assert parsed_scenes_2 == [{"scene_number": 1, "title": "Intro"}]

        insp = inspect(engine)
        vei_cols = {c["name"]: c for c in insp.get_columns("video_explainer_interactions")}
        assert vei_cols["timestamp_seconds"]["nullable"] is True
        for legacy_col in ("timestamp_seconds", "timestamp_label", "video_url", "jump_back_label", "grounding_type"):
            assert legacy_col in vei_cols

        aiv_cols = {c["name"]: c for c in insp.get_columns("ai_generated_videos")}
        assert aiv_cols["scenes"]["nullable"] is False

        # Verify all expected remediation + ensured g7h8 indexes exist
        expected_indexes = {
            "users": {"ix_users_verification_token_hash"},
            "ai_generated_videos": {
                "ix_ai_generated_videos_module_id",
                "ix_ai_generated_videos_course_id",
                "ix_ai_generated_videos_status",
            },
            "video_explainer_interactions": {"ix_video_explainer_interactions_module_id"},
            "adaptive_practice_sessions": {
                "ix_adaptive_practice_sessions_module_id",
                "ix_adaptive_practice_sessions_revision_task_id",
            },
            "adaptive_revision_tasks": {"ix_adaptive_revision_tasks_module_id"},
            "proctoring_events": {"ix_proctoring_events_id"},
            "proctoring_retry_approvals": {"ix_proctoring_retry_approvals_id"},
            "certificates": {"ix_certificates_id"},
            "activity_events": {
                "ix_activity_events_id",
                "ix_activity_events_student_id",
                "ix_activity_events_event_type",
                "ix_activity_events_created_at",
            },
            "intervention_logs": {
                "ix_intervention_logs_id",
                "ix_intervention_logs_student_id",
                "ix_intervention_logs_intervention_id",
            },
            "live_classes": {
                "ix_live_classes_id",
                "ix_live_classes_class_code",
                "ix_live_classes_join_token",
            },
            "live_class_participants": {"ix_live_class_participants_id"},
            "class_engagement_samples": {"ix_class_engagement_samples_id"},
            "class_events": {"ix_class_events_id"},
            "class_quizzes": {"ix_class_quizzes_id"},
            "class_quiz_attempts": {"ix_class_quiz_attempts_id"},
            "class_reports": {"ix_class_reports_id"},
            "rag_chunks": {"ix_rag_chunks_id", "ix_rag_chunks_course_id", "ix_rag_chunks_module_id"},
            "video_knowledge": {
                "ix_video_knowledge_id",
                "ix_video_knowledge_video_id",
                "ix_video_knowledge_video_url",
            },
        }
        for tbl, idx_names in expected_indexes.items():
            actual = {idx["name"] for idx in insp.get_indexes(tbl)}
            missing = idx_names - actual
            assert not missing, f"Missing indexes on {tbl}: {missing}"

        # Verify ORM VideoExplainerInteraction & AIGeneratedVideo inserts + queries succeed
        Session = sessionmaker(bind=engine)
        with Session() as db:
            new_interaction = VideoExplainerInteraction(
                student_id=2,
                course_id=1,
                module_id=10,
                video_timestamp_seconds=88.5,
                video_timestamp_label="01:28",
                question="What is the invariant?",
                answer="Bounds remain sorted.",
                resolved_confusion=True,
            )
            db.add(new_interaction)
            new_video = AIGeneratedVideo(
                teacher_id=1,
                course_id=1,
                module_id=10,
                title="ORM Video",
                topic="Binary Search",
                scenes=[],
            )
            db.add(new_video)
            db.commit()

            fetched = db.query(VideoExplainerInteraction).filter(
                VideoExplainerInteraction.id == new_interaction.id
            ).one()
            assert fetched.video_timestamp_seconds == pytest.approx(88.5)
            assert fetched.video_timestamp_label == "01:28"

        # Verify idempotency when h8i9j0k1l2m3.upgrade() is re-executed directly
        import importlib.util
        mig_path = BACKEND_DIR / "alembic" / "versions" / "h8i9j0k1l2m3_remediate_explainer_and_indexes.py"
        spec = importlib.util.spec_from_file_location("h8i9_mod", mig_path)
        mig_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mig_mod)
        with engine.begin() as conn:
            mc = MigrationContext.configure(conn)
            with Operations.context(mc):
                mig_mod.upgrade()

        # Verify downgrade succeeds safely even with ORM-inserted NULL timestamp_seconds row
        command.downgrade(cfg, "g7h8i9j0k1l2")
        insp_after_down = inspect(engine)
        assert insp_after_down.get_columns("ai_generated_videos")
        aiv_cols_down = {c["name"]: c for c in insp_after_down.get_columns("ai_generated_videos")}
        assert aiv_cols_down["scenes"]["nullable"] is True
        vei_cols_down = {c["name"]: c for c in insp_after_down.get_columns("video_explainer_interactions")}
        assert vei_cols_down["timestamp_seconds"]["nullable"] is True
        user_idxs_down = {idx["name"] for idx in insp_after_down.get_indexes("users")}
        assert "ix_users_verification_token_hash" not in user_idxs_down
        # g7h8 table indexes remain preserved
        cert_idxs_down = {idx["name"] for idx in insp_after_down.get_indexes("certificates")}
        assert "ix_certificates_id" in cert_idxs_down

        # Re-upgrade back to head cleanly
        command.upgrade(cfg, "head")
        insp_reup = inspect(engine)
        user_idxs_reup = {idx["name"] for idx in insp_reup.get_indexes("users")}
        assert "ix_users_verification_token_hash" in user_idxs_reup

    engine.dispose()


def test_remediation_migration_offline_sql_generation(capsys):
    cfg = _make_alembic_cfg()
    with patch.object(settings, "DATABASE_URL", "postgresql+psycopg://postgres:pass@127.0.0.1:5436/offline_test"):
        command.upgrade(cfg, "g7h8i9j0k1l2:h8i9j0k1l2m3", sql=True)
        command.downgrade(cfg, "h8i9j0k1l2m3:g7h8i9j0k1l2", sql=True)
    sql_out = capsys.readouterr().out
    assert "UPDATE video_explainer_interactions" in sql_out
    assert "ALTER TABLE video_explainer_interactions ALTER COLUMN timestamp_seconds DROP NOT NULL" in sql_out
    assert "UPDATE ai_generated_videos SET scenes = '[]' WHERE scenes IS NULL" in sql_out
    assert "ALTER TABLE ai_generated_videos ALTER COLUMN scenes SET NOT NULL" in sql_out
    assert "ix_users_verification_token_hash" in sql_out
    assert "ix_proctoring_retry_approvals_id" in sql_out
    assert "DROP INDEX IF EXISTS ix_users_verification_token_hash" in sql_out
    assert "ALTER TABLE ai_generated_videos ALTER COLUMN scenes DROP NOT NULL" in sql_out
