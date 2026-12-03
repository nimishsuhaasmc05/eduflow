"""Targeted tests for Phase 14 Workstream A — Security Hardening & Deprecation Cleanup."""
import os
import sys
import warnings
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.core.config import Settings, settings
from app.services.opencv_vision import OpenCVVisionEngine
from app.services.rate_limit import (
    SlidingWindowRateLimiter,
    _extract_client_ip,
    rate_limit_dependency,
    rate_limiter,
)


def _make_request(client_host: str | None, x_forwarded_for: str | None = None):
    headers = {}
    if x_forwarded_for is not None:
        headers["x-forwarded-for"] = x_forwarded_for
    client = SimpleNamespace(host=client_host) if client_host is not None else None
    return SimpleNamespace(client=client, headers=headers)


def test_untrusted_client_cannot_spoof_x_forwarded_for_to_bypass_rate_limit(monkeypatch):
    rate_limiter.reset()
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["127.0.0.1", "::1"])
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH_REQUESTS", 2)
    monkeypatch.setattr(settings, "RATE_LIMIT_AUTH_WINDOW_SECONDS", 60)

    dep = rate_limit_dependency("auth_test", "RATE_LIMIT_AUTH_REQUESTS", "RATE_LIMIT_AUTH_WINDOW_SECONDS")

    # Untrusted client tries to rotate X-Forwarded-For on every request
    req1 = _make_request("198.51.100.42", "1.1.1.1")
    req2 = _make_request("198.51.100.42", "2.2.2.2")
    req3 = _make_request("198.51.100.42", "3.3.3.3")

    assert _extract_client_ip(req1) == "198.51.100.42"
    assert _extract_client_ip(req2) == "198.51.100.42"

    dep(req1)
    dep(req2)
    with pytest.raises(HTTPException) as exc_info:
        dep(req3)
    assert exc_info.value.status_code == 429
    rate_limiter.reset()


def test_trusted_proxy_extracts_client_ip_cleanly(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["127.0.0.1", "::1"])

    # Direct single hop from trusted proxy
    req_single = _make_request("127.0.0.1", "203.0.113.9")
    assert _extract_client_ip(req_single) == "203.0.113.9"

    # Spoofed leftmost hop + real client appended by trusted proxy -> rightmost untrusted hop wins
    req_chain = _make_request("127.0.0.1", "10.0.0.99, 203.0.113.15")
    assert _extract_client_ip(req_chain) == "203.0.113.15"

    # Trusted proxy without X-Forwarded-For falls back to proxy IP
    req_no_xff = _make_request("127.0.0.1", None)
    assert _extract_client_ip(req_no_xff) == "127.0.0.1"

    # Missing client info falls back to "unknown"
    req_none = _make_request(None, "203.0.113.9")
    assert _extract_client_ip(req_none) == "unknown"


def test_sliding_window_rate_limiter_evicts_stale_buckets(monkeypatch):
    limiter = SlidingWindowRateLimiter(max_buckets=5)
    fake_now = [100.0]
    monkeypatch.setattr("app.services.rate_limit.time.monotonic", lambda: fake_now[0])

    for i in range(6):
        allowed, _ = limiter.check(f"old_ip_{i}", limit=5, window_seconds=10)
        assert allowed is True
    assert len(limiter._buckets) == 6

    # Advance past the 10s window so all old_ip_* buckets are stale
    fake_now[0] = 120.0
    allowed, _ = limiter.check("fresh_ip", limit=5, window_seconds=10)
    assert allowed is True

    # Stale buckets should have been evicted, leaving only fresh_ip
    assert list(limiter._buckets.keys()) == ["fresh_ip"]


def test_access_token_expire_minutes_env_override(monkeypatch):
    monkeypatch.setenv("ACCESS_TOKEN_EXPIRE_MINUTES", "45")
    overridden = Settings()
    assert overridden.ACCESS_TOKEN_EXPIRE_MINUTES == 45


def test_opencv_vision_engine_deprecated_returns_unknown_baseline():
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        result = OpenCVVisionEngine.process_frame(b"\xff\xd8\xff\xe0fake-jpeg-bytes")

    assert any(issubclass(w.category, DeprecationWarning) for w in caught)
    assert result["deprecated"] is True
    assert result["webcam_status"] == "OFFLINE"
    assert result["is_face_detected"] is False
    assert result["ear"] == 0.0
    assert result["attention_score"] == 0.0
    assert result["affective_state"] == "UNKNOWN"
    assert result["processed_fps"] == 0.0
