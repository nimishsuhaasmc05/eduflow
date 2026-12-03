"""
Feature schema for EduFlow Multimodal Learner-State XGBoost Classification.
Defines the 17 engineered features extracted from temporal sliding windows (5-15s) of MediaPipe landmarks and interaction telemetry.
"""

from typing import List, Dict, Any

FEATURE_NAMES: List[str] = [
    "mean_ear",                  # Mean Eye Aspect Ratio across window
    "ear_variance",             # Variance of EAR (blink/stability indicator)
    "blink_rate",               # Blinks per minute
    "prolonged_closure_ratio",  # Fraction of window with eyes closed > 500ms
    "gaze_center_ratio",        # Fraction of window gaze is centered
    "gaze_away_duration_sec",   # Total seconds gaze deviated from center
    "head_yaw_mean",            # Mean head yaw (degrees)
    "head_pitch_mean",          # Mean head pitch (degrees)
    "head_roll_mean",           # Mean head roll (degrees)
    "head_stability_score",     # Head orientation stability (0.0 to 1.0)
    "mouth_open_ratio",         # Fraction of window mouth MAR >= 0.40
    "yawn_frequency_cpm",       # Confirmed yawns per minute
    "face_presence_ratio",      # Fraction of window face landmark mesh tracked
    "interaction_rate_cpm",     # User interactions (clicks, keys, seek) per minute
    "video_active_ratio",       # Fraction of window video is actively playing
    "recent_quiz_score",        # Most recent quiz score (0.0 to 1.0)
    "time_since_interaction_sec"# Seconds since last meaningful user interaction
]

LABEL_NAMES: List[str] = [
    "FOCUSED",
    "ENGAGED",
    "LOW_ENGAGEMENT",
    "DISTRACTION",
    "POSSIBLE_MIND_WANDERING",
    "NEEDS_SUPPORT",
    "FACE_NOT_DETECTED",
    "INACTIVE"
]

LABEL_TO_ID: Dict[str, int] = {name: i for i, name in enumerate(LABEL_NAMES)}
ID_TO_LABEL: Dict[int, str] = {i: name for i, name in enumerate(LABEL_NAMES)}

FEATURE_DEFINITIONS: Dict[str, Dict[str, Any]] = {
    "mean_ear": {
        "description": "Average Eye Aspect Ratio over the temporal window (typically 0.15 - 0.35)",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "ear_variance": {
        "description": "Variance of EAR measurements (elevated during blinks or eyelid fluttering)",
        "type": "float",
        "min": 0.0,
        "max": 0.1
    },
    "blink_rate": {
        "description": "Estimated blinks per minute (normal baseline: 12-20 bpm)",
        "type": "float",
        "min": 0.0,
        "max": 60.0
    },
    "prolonged_closure_ratio": {
        "description": "Proportion of window where eyes remained closed > 500ms (fatigue/nodding proxy)",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "gaze_center_ratio": {
        "description": "Proportion of window where gaze vector was oriented at learning content",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "gaze_away_duration_sec": {
        "description": "Cumulative seconds of gaze deviation outside screen bounds",
        "type": "float",
        "min": 0.0,
        "max": 60.0
    },
    "head_yaw_mean": {
        "description": "Average head horizontal rotation in degrees (-90 to +90)",
        "type": "float",
        "min": -90.0,
        "max": 90.0
    },
    "head_pitch_mean": {
        "description": "Average head vertical tilt in degrees (-90 to +90)",
        "type": "float",
        "min": -90.0,
        "max": 90.0
    },
    "head_roll_mean": {
        "description": "Average head lateral tilt in degrees (-90 to +90)",
        "type": "float",
        "min": -90.0,
        "max": 90.0
    },
    "head_stability_score": {
        "description": "Stability metric derived from variance of Euler angles (1.0 = steady, 0.0 = erratic)",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "mouth_open_ratio": {
        "description": "Proportion of window where Mouth Aspect Ratio (MAR) >= 0.40",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "yawn_frequency_cpm": {
        "description": "Confirmed yawn events per minute (requiring sustained MAR >= 0.60 + closure)",
        "type": "float",
        "min": 0.0,
        "max": 10.0
    },
    "face_presence_ratio": {
        "description": "Proportion of frames in window where face landmarks were detected",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "interaction_rate_cpm": {
        "description": "Active UI interactions (mouse moves, keyboard shortcuts, video controls) per minute",
        "type": "float",
        "min": 0.0,
        "max": 120.0
    },
    "video_active_ratio": {
        "description": "Proportion of window where lecture/lesson video was in playing state",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "recent_quiz_score": {
        "description": "Score of the most recently attempted quiz (0.0 to 1.0, 1.0 if none attempted)",
        "type": "float",
        "min": 0.0,
        "max": 1.0
    },
    "time_since_interaction_sec": {
        "description": "Elapsed seconds since last meaningful interaction event",
        "type": "float",
        "min": 0.0,
        "max": 3600.0
    }
}
