import os
import sys
import pytest
from pathlib import Path
from unittest.mock import patch
from alembic.config import Config
from alembic.script import ScriptDirectory
from app.core.config import Settings


def test_production_rejects_default_secret_key():
    with pytest.raises(ValueError, match="SECRET_KEY is not permitted when ENVIRONMENT=production"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="eduflow-super-secret-jwt-key-2026-affective-ai-closed-loop",
            DATABASE_URL="postgresql+psycopg://custom_user:secure_prod_pass_9988@prod-db.internal:5432/eduflow_prod"
        )


def test_production_rejects_empty_or_short_secret_key():
    for bad_secret in ["", "   ", "short-secret-key"]:
        with pytest.raises(ValueError, match="SECRET_KEY is not permitted when ENVIRONMENT=production"):
            Settings(
                ENVIRONMENT="production",
                SECRET_KEY=bad_secret,
                DATABASE_URL="postgresql+psycopg://custom_user:secure_prod_pass_9988@prod-db.internal:5432/eduflow_prod"
            )


def test_production_rejects_default_database_url():
    with pytest.raises(ValueError, match="Default or missing database credentials"):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="a" * 32,
            DATABASE_URL="postgresql+psycopg://eduflow_user:eduflow_secure_password_2026@localhost:5432/eduflow"
        )


def test_production_accepts_valid_configuration():
    s = Settings(
        ENVIRONMENT="production",
        SECRET_KEY="x" * 48,
        DATABASE_URL="postgresql+psycopg://prod_app:super_secure_vault_pass@pg.cluster.aws.internal:5432/eduflow_prod",
        ZOOM_SDK_SECRET="prod_zoom_sdk_secret_very_strong_123",
    )
    assert s.ENVIRONMENT == "production"
    assert len(s.SECRET_KEY) == 48


def test_development_allows_default_secrets():
    s = Settings(
        ENVIRONMENT="development",
        SECRET_KEY="eduflow-super-secret-jwt-key-2026-affective-ai-closed-loop",
        DATABASE_URL="postgresql+psycopg://eduflow_user:eduflow_secure_password_2026@localhost:5432/eduflow"
    )
    assert s.ENVIRONMENT == "development"


def test_seed_database_skips_in_production(caplog):
    import logging
    from main import seed_database
    uvicorn_logger = logging.getLogger("uvicorn.error")
    prev_disabled = uvicorn_logger.disabled
    prev_propagate = uvicorn_logger.propagate
    uvicorn_logger.disabled = False
    uvicorn_logger.propagate = True
    try:
        with patch("app.core.config.settings.ENVIRONMENT", "production"):
            with patch.dict(os.environ, {"WEB_CONCURRENCY": "1"}):
                with caplog.at_level(logging.INFO, logger="uvicorn.error"):
                    seed_database()
                assert "Production environment active" in caplog.text
    finally:
        uvicorn_logger.disabled = prev_disabled
        uvicorn_logger.propagate = prev_propagate


def test_multi_worker_env_raises_runtime_error():
    from main import seed_database
    with patch.dict(os.environ, {"WEB_CONCURRENCY": "4", "ALLOW_UNSAFE_MULTI_WORKER": "false"}):
        with pytest.raises(RuntimeError, match="Multi-worker mode detected"):
            seed_database()


def test_multi_worker_cli_flag_raises_runtime_error():
    from main import seed_database
    with patch.dict(os.environ, {"WEB_CONCURRENCY": "1", "ALLOW_UNSAFE_MULTI_WORKER": "false"}):
        with patch.object(sys, "argv", ["uvicorn", "main:app", "--workers", "2"]):
            with pytest.raises(RuntimeError, match="Multi-worker mode detected"):
                seed_database()


def test_alembic_migration_chain_integrity():
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    script = ScriptDirectory.from_config(alembic_cfg)

    heads = script.get_heads()
    bases = script.get_bases()
    assert heads == ["k1l2m3n4o5p6"], f"Expected single head k1l2m3n4o5p6, got {heads}"
    assert bases == ["13ab85ba801a"], f"Expected single base 13ab85ba801a, got {bases}"

    revisions = list(script.walk_revisions(base="base", head="heads"))
    assert len(revisions) == 16
    # Verify no accidental destructive drop_table in any upgrade() function
    for rev in revisions:
        src = Path(rev.path).read_text(encoding="utf-8")
        upgrade_section = src.split("def downgrade()")[0]
        assert "drop_table(" not in upgrade_section, f"Destructive drop_table found in {rev.revision} upgrade()"
