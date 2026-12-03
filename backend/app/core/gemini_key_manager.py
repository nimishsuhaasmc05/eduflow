"""
GEMINI KEY MANAGER
==================
Thread-safe multi-key rotation for Gemini API with unique key identifiers.

Loads GEMINI_API_KEY, GEMINI_API_KEY_1, GEMINI_API_KEY_2, GEMINI_API_KEY_3
from settings and assigns a unique internal identifier (e.g. key_1, key_2) to each.
Keys are rotated on rate-limit / exhaustion errors.

Key states:
  ACTIVE        – ready to use
  RATE_LIMITED  – short cooldown (60s)
  EXHAUSTED     – longer cooldown (300s)
  FAILED        – permanent failure this session (bad credentials)

Usage:
    client, key_id = GeminiKeyManager.get_client_and_id()
    if client is None:
        # all keys failed – use graceful fallback
"""

import logging
import threading
import time
from dataclasses import dataclass
from typing import List, Optional, Tuple

logger = logging.getLogger(__name__)

RATE_LIMIT_COOLDOWN = 60       # seconds – 429 / quota
EXHAUSTED_COOLDOWN  = 300      # seconds – daily limit hit
MAX_RETRIES         = 3        # attempts before giving up per call


def build_genai_client(api_key: str, timeout_ms: Optional[int] = None):
    """
    Create a google.genai.Client, enabling Vertex AI Express Mode when
    settings.GOOGLE_GENAI_USE_VERTEXAI is True or the key starts with 'AQ.'.
    """
    from google import genai
    from google.genai import types
    from app.core.config import settings

    cleaned_key = (api_key or "").strip()
    if not cleaned_key:
        raise ValueError("Gemini API key must not be empty.")

    use_vertexai = bool(getattr(settings, "GOOGLE_GENAI_USE_VERTEXAI", False))
    client_kwargs = {"api_key": cleaned_key}
    if use_vertexai:
        client_kwargs["vertexai"] = True
    if timeout_ms is not None:
        client_kwargs["http_options"] = types.HttpOptions(timeout=timeout_ms)
    return genai.Client(**client_kwargs)


@dataclass
class _KeyState:
    key_id: str                         # Unique internal identifier (e.g. key_1, key_2)
    key: str                            # Raw secret key (never logged)
    display: str                        # Masked display string (first 8 chars + "...")
    status: str = "ACTIVE"              # ACTIVE | RATE_LIMITED | EXHAUSTED | FAILED
    unavailable_until: float = 0.0      # epoch seconds


class GeminiKeyManager:
    """
    Singleton-style class – call GeminiKeyManager.get_client() or
    GeminiKeyManager.get_client_and_id() to obtain a google.genai.Client
    backed by the best-available key.
    """

    _lock   = threading.Lock()
    _keys:  List[_KeyState] = []
    _index: int = 0
    _initialized: bool = False

    # ------------------------------------------------------------------ #
    @classmethod
    def _initialize(cls) -> None:
        """Load all configured keys from settings (once) and assign unique key_ids."""
        if cls._initialized:
            return
        from app.core.config import settings
        raw_keys: List[Optional[str]] = [
            settings.GEMINI_API_KEY,
            getattr(settings, "GEMINI_API_KEY_1", None),
            getattr(settings, "GEMINI_API_KEY_2", None),
            getattr(settings, "GEMINI_API_KEY_3", None),
        ]
        seen = set()
        count = 0
        for raw in raw_keys:
            if not raw:
                continue
            key = raw.strip()
            if len(key) < 10 or key.startswith("dummy") or key in seen:
                continue
            seen.add(key)
            count += 1
            key_id = f"key_{count}"
            display = key[:8] + "..."
            cls._keys.append(_KeyState(key_id=key_id, key=key, display=display))
            logger.info("GeminiKeyManager: registered %s", key_id)
        cls._initialized = True
        if not cls._keys:
            logger.warning("GeminiKeyManager: no valid Gemini API keys configured.")

    # ------------------------------------------------------------------ #
    @classmethod
    def _next_active_state(cls) -> Optional[_KeyState]:
        """Return the next ACTIVE / cooled-down key state, or None if all exhausted."""
        now = time.monotonic()
        total = len(cls._keys)
        for i in range(total):
            state = cls._keys[(cls._index + i) % total]
            if state.status == "ACTIVE":
                cls._index = (cls._index + i) % total
                return state
            if state.status in ("RATE_LIMITED", "EXHAUSTED") and now >= state.unavailable_until:
                # Cooldown expired – restore to ACTIVE
                state.status = "ACTIVE"
                cls._index = (cls._index + i) % total
                logger.info("GeminiKeyManager: %s cooldown expired, restored to ACTIVE", state.key_id)
                return state
        return None

    # ------------------------------------------------------------------ #
    @classmethod
    def get_client_and_id(cls) -> Tuple[Optional[object], Optional[str]]:
        """
        Return (client, key_id) for the best available key.
        Returns (None, None) if all keys are unavailable.
        """
        with cls._lock:
            cls._initialize()
            state = cls._next_active_state()
        if state is None:
            logger.warning("GeminiKeyManager: all keys unavailable.")
            return None, None
        try:
            client = build_genai_client(state.key, timeout_ms=15000)
            return client, state.key_id
        except Exception as e:
            logger.error("GeminiKeyManager: failed to create client for %s: %s", state.key_id, type(e).__name__)
            with cls._lock:
                state.status = "FAILED"
            return None, None

    # ------------------------------------------------------------------ #
    @classmethod
    def get_client(cls):
        """
        Convenience wrapper returning only the google.genai.Client.
        Returns None if all keys are unavailable.
        """
        client, _ = cls.get_client_and_id()
        return client

    # ------------------------------------------------------------------ #
    @classmethod
    def report_error(cls, key_id: str, error: Exception) -> None:
        """
        Called after a Gemini API error using strictly the unique internal key_id.
        No partial, prefix, or masked display matching is allowed. Updates matching key status.
        """
        if not key_id:
            return

        err_str = str(error).lower()
        with cls._lock:
            target_state = None
            # Strict exact match on unique internal key_id ONLY
            for state in cls._keys:
                if state.key_id == key_id:
                    target_state = state
                    break

            if target_state is None:
                logger.warning("GeminiKeyManager: report_error called for unknown key_id '%s'", key_id)
                return

            now = time.monotonic()
            if "429" in err_str or "quota" in err_str or "rate" in err_str or "resource_exhausted" in err_str:
                target_state.status = "RATE_LIMITED"
                target_state.unavailable_until = now + RATE_LIMIT_COOLDOWN
                logger.warning("GeminiKeyManager: %s RATE_LIMITED for %ss", target_state.key_id, RATE_LIMIT_COOLDOWN)
            elif "daily" in err_str or "exhausted" in err_str:
                target_state.status = "EXHAUSTED"
                target_state.unavailable_until = now + EXHAUSTED_COOLDOWN
                logger.warning("GeminiKeyManager: %s EXHAUSTED for %ss", target_state.key_id, EXHAUSTED_COOLDOWN)
            elif "api_key_invalid" in err_str or "invalid" in err_str or "401" in err_str or "403" in err_str:
                target_state.status = "FAILED"
                logger.error("GeminiKeyManager: %s marked FAILED (bad credentials)", target_state.key_id)
            else:
                # Transient error – short cooldown
                target_state.status = "RATE_LIMITED"
                target_state.unavailable_until = now + RATE_LIMIT_COOLDOWN

            # Rotate index past this key
            try:
                idx = cls._keys.index(target_state)
                cls._index = (idx + 1) % len(cls._keys)
            except ValueError:
                pass

    # ------------------------------------------------------------------ #
    @classmethod
    def get_client_with_retry(cls, max_retries: int = MAX_RETRIES):
        """
        Convenience wrapper – tries to get a working client up to max_retries times,
        cycling through keys on failure. Returns (client, key_id) or (None, None).
        """
        for _ in range(max_retries):
            client, key_id = cls.get_client_and_id()
            if client is not None:
                return client, key_id
        return None, None

    # ------------------------------------------------------------------ #
    @classmethod
    def status_summary(cls) -> list:
        """Return a list of key status dicts (safe for logging, no raw keys)."""
        with cls._lock:
            cls._initialize()
            return [
                {
                    "key_id": s.key_id,
                    "display": s.display,
                    "status": s.status,
                    "available_in": max(0.0, s.unavailable_until - time.monotonic())
                }
                for s in cls._keys
            ]

    @classmethod
    def validate_credentials(cls, timeout_ms: int = 12000) -> dict:
        """
        Securely probe configured Gemini keys without exposing raw secrets.
        Returns model name, key count, and per-key validation status.
        """
        from app.core.config import settings

        with cls._lock:
            cls._initialize()
            keys_snapshot = [(s.key_id, s.display, s.key) for s in cls._keys]

        results = []
        for key_id, display, raw_key in keys_snapshot:
            try:
                client = build_genai_client(raw_key, timeout_ms=timeout_ms)
                resp = client.models.generate_content(
                    model=settings.GEMINI_MODEL,
                    contents="Reply with OK",
                )
                results.append(
                    {
                        "key_id": key_id,
                        "display": display,
                        "valid": bool(getattr(resp, "text", None)),
                        "status_code": 200,
                        "error_type": None,
                    }
                )
            except Exception as exc:
                results.append(
                    {
                        "key_id": key_id,
                        "display": display,
                        "valid": False,
                        "status_code": getattr(exc, "code", None),
                        "error_type": type(exc).__name__,
                    }
                )

        return {
            "model": settings.GEMINI_MODEL,
            "key_count": len(keys_snapshot),
            "any_valid": any(r["valid"] for r in results),
            "results": results,
        }
