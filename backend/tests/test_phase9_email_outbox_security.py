import json
import os
import sys
import uuid
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from main import app
from app.core.config import Settings, settings
from app.services.email_service import EmailService, email_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_outbox():
    email_service.clear_test_outbox()
    yield
    email_service.clear_test_outbox()


def test_default_dev_outbox_dir_is_outside_media_dir():
    outbox_real = os.path.realpath(os.path.abspath(settings.EMAIL_DEV_OUTBOX_DIR))
    media_real = os.path.realpath(os.path.abspath(settings.MEDIA_DIR))

    assert os.path.commonpath([outbox_real, media_real]) != media_real
    assert not os.path.exists(os.path.join(media_real, "test_emails"))


def test_settings_rejects_outbox_dir_inside_media_dir():
    unsafe_dir = os.path.join(settings.MEDIA_DIR, "test_emails")
    with pytest.raises(ValueError, match="EMAIL_DEV_OUTBOX_DIR"):
        Settings(EMAIL_DEV_OUTBOX_DIR=unsafe_dir)


def test_email_service_refuses_to_write_outbox_inside_media_dir(monkeypatch):
    unsafe_dir = os.path.join(settings.MEDIA_DIR, "test_emails")
    monkeypatch.setattr(settings, "EMAIL_DEV_OUTBOX_DIR", unsafe_dir)
    monkeypatch.setattr(settings, "SMTP_HOST", "")

    uid = uuid.uuid4().hex[:8]
    verify_record = EmailService.send_verification_email(
        email=f"unsafe_{uid}@testflow.ai",
        full_name="Unsafe Test",
        token=f"verify-token-{uid}",
    )
    reset_record = EmailService.send_password_reset_email(
        email=f"unsafe_{uid}@testflow.ai",
        full_name="Unsafe Test",
        token=f"reset-token-{uid}",
    )

    assert verify_record["token"] == f"verify-token-{uid}"
    assert reset_record["token"] == f"reset-token-{uid}"
    assert not os.path.exists(unsafe_dir)


def test_dev_outbox_writes_verify_and_reset_files_to_isolated_dir(tmp_path, monkeypatch):
    outbox_dir = tmp_path / "dev_outbox"
    monkeypatch.setattr(settings, "EMAIL_DEV_OUTBOX_DIR", str(outbox_dir))
    monkeypatch.setattr(settings, "SMTP_HOST", "")

    uid = uuid.uuid4().hex[:8]
    email = f"isolated_{uid}@testflow.ai"
    verify_token = f"vtok_{uid}"
    reset_token = f"rtok_{uid}"

    verify_record = EmailService.send_verification_email(
        email=email,
        full_name="Isolated User",
        token=verify_token,
    )
    reset_record = EmailService.send_password_reset_email(
        email=email,
        full_name="Isolated User",
        token=reset_token,
    )

    assert verify_record["delivered"] is True
    assert reset_record["delivered"] is False
    assert reset_record["method"] == "local_dev_outbox"

    outbox = EmailService.get_test_outbox()
    assert len(outbox) == 2

    files = sorted(f.name for f in outbox_dir.iterdir() if f.is_file())
    verify_files = [f for f in files if f.startswith("verify_") and f.endswith(".json")]
    reset_files = [f for f in files if f.startswith("reset_") and f.endswith(".json")]
    assert len(verify_files) == 1
    assert len(reset_files) == 1

    verify_payload = json.loads((outbox_dir / verify_files[0]).read_text(encoding="utf-8"))
    reset_payload = json.loads((outbox_dir / reset_files[0]).read_text(encoding="utf-8"))
    assert verify_payload["token"] == verify_token
    assert reset_payload["token"] == reset_token


def test_media_test_emails_endpoint_returns_404(tmp_path, monkeypatch):
    outbox_dir = tmp_path / "dev_outbox"
    monkeypatch.setattr(settings, "EMAIL_DEV_OUTBOX_DIR", str(outbox_dir))
    monkeypatch.setattr(settings, "SMTP_HOST", "")

    uid = uuid.uuid4().hex[:8]
    EmailService.send_verification_email(
        email=f"public_{uid}@testflow.ai",
        full_name="Public Check",
        token=f"vtok_{uid}",
    )
    EmailService.send_password_reset_email(
        email=f"public_{uid}@testflow.ai",
        full_name="Public Check",
        token=f"rtok_{uid}",
    )

    written_files = [f.name for f in outbox_dir.iterdir() if f.is_file()]
    assert len(written_files) == 2

    for filename in written_files:
        resp = client.get(f"/media/test_emails/{filename}")
        assert resp.status_code == 404

    assert client.get("/media/test_emails/").status_code == 404
    assert client.get("/media/test_emails/verify_test.json").status_code == 404
    assert client.get("/media/test_emails/reset_test.json").status_code == 404
