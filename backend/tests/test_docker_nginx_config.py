from pathlib import Path
import yaml


ROOT = Path(__file__).resolve().parent.parent.parent


def test_docker_compose_hardening_and_consistency():
    compose_path = ROOT / "docker-compose.yml"
    raw = compose_path.read_text(encoding="utf-8")
    assert "eduflow_secure_password_2026" not in raw, "Hardcoded DB password found in docker-compose.yml"
    assert "eduflow-production-super-secret" not in raw, "Hardcoded JWT secret found in docker-compose.yml"

    data = yaml.safe_load(raw)
    services = data["services"]

    # Backend checks
    backend = services["backend"]
    assert "--workers 1" in backend["command"]
    assert "alembic upgrade head" in backend["command"]
    assert "healthcheck" in backend
    assert "python" in " ".join(backend["healthcheck"]["test"])
    assert "/health" in " ".join(backend["healthcheck"]["test"])
    assert "media_data:/app/media" in backend.get("volumes", [])

    be_env = "\n".join(backend["environment"])
    for req in ("ENVIRONMENT=", "WEB_CONCURRENCY=1", "DATABASE_URL=", "SECRET_KEY=", "AI_PROVIDER=", "GEMINI_API_KEY="):
        assert req in be_env

    # Celery worker receives matching app config & waits for healthy backend/postgres/redis
    celery = services["celery_worker"]
    cel_env = "\n".join(celery["environment"])
    for req in ("ENVIRONMENT=", "DATABASE_URL=", "SECRET_KEY=", "AI_PROVIDER=", "GEMINI_API_KEY="):
        assert req in cel_env
    assert celery["depends_on"]["backend"]["condition"] == "service_healthy"
    assert "media_data:/app/media" in celery.get("volumes", [])

    # Frontend waits for healthy backend
    frontend = services["frontend"]
    assert frontend["depends_on"]["backend"]["condition"] == "service_healthy"

    # Persistent volumes exist
    assert "postgres_data" in data["volumes"]
    assert "media_data" in data["volumes"]


def test_dockerfiles_use_compatible_system_packages_and_reproducible_install():
    be_dockerfile = (ROOT / "backend" / "Dockerfile").read_text(encoding="utf-8")
    assert "libgl1-mesa-glx" not in be_dockerfile
    assert "libgl1" in be_dockerfile
    assert "--workers\", \"1\"" in be_dockerfile

    fe_dockerfile = (ROOT / "frontend" / "Dockerfile").read_text(encoding="utf-8")
    assert "npm ci" in fe_dockerfile


def test_nginx_configurations_in_sync_with_media_and_websocket_routes():
    root_nginx = (ROOT / "nginx.conf").read_text(encoding="utf-8")
    fe_nginx = (ROOT / "frontend" / "nginx.conf").read_text(encoding="utf-8")
    assert root_nginx == fe_nginx, "nginx.conf and frontend/nginx.conf must stay identical"

    # Required proxy blocks and directives
    assert "location /media/" in root_nginx
    assert "proxy_pass http://backend:8000/media/;" in root_nginx
    assert "proxy_set_header Range $http_range;" in root_nginx
    assert "proxy_buffering off;" in root_nginx

    assert "location /ws/" in root_nginx
    assert "proxy_pass http://backend:8000/ws/;" in root_nginx
    assert "location /api/" in root_nginx
    assert "proxy_set_header Upgrade $http_upgrade;" in root_nginx
    assert 'proxy_set_header Connection "upgrade";' in root_nginx
    assert "proxy_read_timeout 3600s;" in root_nginx
    assert "try_files $uri $uri/ /index.html;" in root_nginx
