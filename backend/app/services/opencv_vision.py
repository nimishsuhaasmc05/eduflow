import logging
import warnings
from typing import Dict, Any, Optional

logger = logging.getLogger(__name__)


class OpenCVVisionEngine:
    """
    DEPRECATED OPENCV VISION ENGINE:
    Server-side OpenCV stub has been deprecated. Returns the offline/unknown
    baseline with `"deprecated": True` instead of fabricating metrics.
    """

    def __init__(self) -> None:
        warnings.warn(
            "OpenCVVisionEngine is deprecated and no longer performs live inference.",
            DeprecationWarning,
            stacklevel=2,
        )

    @staticmethod
    def process_frame(frame_data: Optional[bytes] = None) -> Dict[str, Any]:
        warnings.warn(
            "OpenCVVisionEngine.process_frame is deprecated and returns an offline baseline.",
            DeprecationWarning,
            stacklevel=2,
        )
        return OpenCVVisionEngine._unknown_baseline()

    @staticmethod
    def _unknown_baseline() -> Dict[str, Any]:
        return {
            "webcam_status": "OFFLINE",
            "is_face_detected": False,
            "ear": 0.0,
            "attention_score": 0.0,
            "head_pose": {"yaw": 0.0, "pitch": 0.0, "roll": 0.0},
            "affective_state": "UNKNOWN",
            "processed_fps": 0.0,
            "deprecated": True,
        }
