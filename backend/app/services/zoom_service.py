import base64
import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Optional

from app.core.config import settings

logger = logging.getLogger(__name__)

_PLACEHOLDER_KEYS = {
    "",
    "eduflow_zoom_sdk_key_2026",
    "eduflow_zoom_sdk_secret_2026",
    "your_zoom_sdk_key",
    "your_zoom_sdk_secret",
}


def _clean_credential(value: Optional[str]) -> str:
    cleaned = (value or "").strip()
    if cleaned in _PLACEHOLDER_KEYS:
        return ""
    return cleaned


class ZoomService:
    """
    Zoom Live Meeting Integration Service for Edu-Flow.

    Strictly checks for real Zoom Server-to-Server OAuth credentials
    (`ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`) before
    attempting to create a Zoom meeting. Never fabricates fake Zoom URLs
    or random meeting IDs when unconfigured.
    """

    @staticmethod
    def get_credentials() -> Dict[str, str]:
        account_id = _clean_credential(os.getenv("ZOOM_ACCOUNT_ID") or settings.ZOOM_ACCOUNT_ID)
        client_id = _clean_credential(os.getenv("ZOOM_CLIENT_ID"))
        client_secret = _clean_credential(os.getenv("ZOOM_CLIENT_SECRET"))
        sdk_key = _clean_credential(os.getenv("ZOOM_SDK_KEY") or settings.ZOOM_SDK_KEY)
        sdk_secret = _clean_credential(os.getenv("ZOOM_SDK_SECRET") or settings.ZOOM_SDK_SECRET)
        return {
            "account_id": account_id,
            "client_id": client_id,
            "client_secret": client_secret,
            "sdk_key": sdk_key,
            "sdk_secret": sdk_secret,
        }

    @staticmethod
    def is_zoom_configured() -> bool:
        creds = ZoomService.get_credentials()
        return bool(creds["account_id"] and creds["client_id"] and creds["client_secret"])

    @staticmethod
    def get_zoom_status() -> Dict[str, Any]:
        creds = ZoomService.get_credentials()
        oauth_configured = bool(creds["account_id"] and creds["client_id"] and creds["client_secret"])
        sdk_configured = bool(creds["sdk_key"] and creds["sdk_secret"])

        if oauth_configured:
            return {
                "configured": True,
                "available": True,
                "oauth_configured": True,
                "sdk_configured": sdk_configured,
                "mode": "zoom",
                "reason": "Zoom Server-to-Server OAuth credentials are configured.",
            }

        missing = []
        if not creds["account_id"]:
            missing.append("ZOOM_ACCOUNT_ID")
        if not creds["client_id"]:
            missing.append("ZOOM_CLIENT_ID")
        if not creds["client_secret"]:
            missing.append("ZOOM_CLIENT_SECRET")

        return {
            "configured": False,
            "available": False,
            "oauth_configured": False,
            "sdk_configured": sdk_configured,
            "mode": "webrtc",
            "reason": (
                f"Zoom integration is unavailable (missing {', '.join(missing)}). "
                "Built-in native WebRTC classroom mode is active."
            ),
        }

    @staticmethod
    def _fetch_s2s_access_token(account_id: str, client_id: str, client_secret: str) -> str:
        token_url = (
            "https://zoom.us/oauth/token?"
            + urllib.parse.urlencode({"grant_type": "account_credentials", "account_id": account_id})
        )
        basic_auth = base64.b64encode(f"{client_id}:{client_secret}".encode("utf-8")).decode("ascii")
        req = urllib.request.Request(
            token_url,
            method="POST",
            headers={
                "Authorization": f"Basic {basic_auth}",
                "Content-Type": "application/x-www-form-urlencoded",
            },
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        access_token = payload.get("access_token")
        if not access_token:
            raise RuntimeError("Zoom OAuth response did not include an access_token.")
        return access_token

    @staticmethod
    def create_zoom_meeting(topic: str, duration_minutes: int = 60) -> Dict[str, Any]:
        """Create a real Zoom meeting via S2S OAuth, or return an honest unavailable status."""
        if not ZoomService.is_zoom_configured():
            status_info = ZoomService.get_zoom_status()
            return {
                "available": False,
                "configured": False,
                "mode": "webrtc",
                "provider": "NATIVE_WEBRTC",
                "zoom_meeting_id": None,
                "zoom_passcode": None,
                "zoom_join_url": None,
                "zoom_start_url": None,
                "sdk_key": None,
                "topic": topic,
                "duration_minutes": duration_minutes,
                "error": status_info["reason"],
            }

        creds = ZoomService.get_credentials()
        try:
            access_token = ZoomService._fetch_s2s_access_token(
                creds["account_id"], creds["client_id"], creds["client_secret"]
            )
            body = json.dumps({
                "topic": topic,
                "type": 2,  # Scheduled meeting
                "duration": duration_minutes,
                "settings": {
                    "join_before_host": True,
                    "waiting_room": False,
                    "host_video": True,
                    "participant_video": True,
                },
            }).encode("utf-8")

            req = urllib.request.Request(
                "https://api.zoom.us/v2/users/me/meetings",
                data=body,
                method="POST",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                meeting = json.loads(resp.read().decode("utf-8"))

            return {
                "available": True,
                "configured": True,
                "mode": "zoom",
                "provider": "ZOOM_LIVE",
                "zoom_meeting_id": str(meeting.get("id", "")),
                "zoom_passcode": meeting.get("password"),
                "zoom_join_url": meeting.get("join_url"),
                "zoom_start_url": meeting.get("start_url"),
                "sdk_key": creds["sdk_key"] or None,
                "topic": meeting.get("topic", topic),
                "duration_minutes": duration_minutes,
                "error": None,
            }
        except (urllib.error.URLError, urllib.error.HTTPError, RuntimeError, ValueError) as exc:
            logger.warning("Zoom API meeting creation failed: %s", exc)
            return {
                "available": False,
                "configured": True,
                "mode": "webrtc",
                "provider": "NATIVE_WEBRTC",
                "zoom_meeting_id": None,
                "zoom_passcode": None,
                "zoom_join_url": None,
                "zoom_start_url": None,
                "sdk_key": None,
                "topic": topic,
                "duration_minutes": duration_minutes,
                "error": f"Zoom API request failed: {exc}",
            }
