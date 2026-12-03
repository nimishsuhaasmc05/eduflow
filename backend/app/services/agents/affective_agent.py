import logging
from typing import Dict, Any, Optional

logger = logging.getLogger(__name__)

class AffectiveAgent:
    """
    AFFECTIVE AGENT: Interprets student telemetry and facial feature signals.
    Outputs academic learner state: FOCUSED, CONFUSED, DISTRACTED, BORED, HIGH_COGNITIVE_LOAD, UNKNOWN.
    Backed by EduFlow's AffectNet & multimodal inference service.
    """
    @staticmethod
    def classify_state(
        attention: float = 0.85,
        confusion: float = 0.10,
        boredom: float = 0.10,
        distraction: float = 0.10,
        cognitive_load: float = 0.40,
        primary_state: str = "ENGAGED"
    ) -> str:
        # 1. Check strong affective metrics first
        if confusion >= 0.60:
            return "CONFUSED"
        if distraction >= 0.65 or attention < 0.30:
            return "DISTRACTED"
        if boredom >= 0.60:
            return "BORED"
        if cognitive_load >= 0.75:
            return "HIGH_COGNITIVE_LOAD"

        # 2. Bridge to authoritative ML inference service if available
        try:
            from ml.inference.inference import inference_service
            if inference_service is not None:
                pred = inference_service.predict({
                    "mean_ear": 0.28 if attention >= 0.5 else 0.18,
                    "gaze_center_ratio": attention,
                    "prolonged_closure_ratio": 0.20 if boredom >= 0.50 else 0.0,
                    "yawn_frequency_cpm": 1.0 if boredom >= 0.60 else 0.0,
                    "face_presence_ratio": 1.0 if attention > 0.0 else 0.1,
                    "recent_quiz_score": 1.0
                })
                res_state = pred.get("predicted_state")
                if res_state and res_state in ("FOCUSED", "ENGAGED", "LOW_ENGAGEMENT", "DISTRACTION", "NEEDS_SUPPORT"):
                    if res_state == "DISTRACTION":
                        return "DISTRACTED"
                    if res_state == "LOW_ENGAGEMENT":
                        return "BORED"
                    if res_state in ("FOCUSED", "ENGAGED"):
                        return "FOCUSED"
        except Exception as e:
            logger.debug(f"AffectiveAgent inference service fallback: {e}")

        if primary_state in ["ENGAGED", "FOCUSED", "OPTIMAL_ENGAGEMENT"]:
            return "FOCUSED"

        return primary_state.upper() if primary_state else "FOCUSED"
