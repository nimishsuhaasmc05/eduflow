"""
Temporal Feature Aggregation for EduFlow Multimodal Pipeline.
Aggregates frame-level geometric measurements over a configurable sliding window (default: 10s)
to produce the 17 engineered features consumed by the XGBoost classifier.

Implements temporal state tracking for blinks, yawns, gaze deviations, and head pose smoothing.
"""

import math
import numpy as np
from typing import List, Dict, Any, Optional
from collections import deque

from ml.feature_schema import FEATURE_NAMES


class TemporalFeatureAggregator:
    """
    Sliding window aggregator converting sequences of frame-level measurements into
    feature vectors adhering to the 17-feature XGBoost schema.
    """

    def __init__(self, window_duration_sec: float = 10.0, min_frames_required: int = 10):
        self.window_duration_sec = window_duration_sec
        self.min_frames_required = min_frames_required
        self._frame_buffer: deque = deque()

        # State tracking across frames
        self._blink_start_ts: Optional[float] = None
        self._blink_events: List[Tuple[float, float]] = [] # [(start_ts, duration)]
        self._prolonged_closure_dur: float = 0.0

        self._mouth_open_start_ts: Optional[float] = None
        self._yawn_candidate_start: Optional[float] = None
        self._confirmed_yawns: List[float] = [] # [timestamp]

    def add_frame(self, frame_data: Dict[str, Any]):
        """
        Adds a single frame's measurement dict.
        Expected keys: timestamp_sec, face_detected, mean_ear, is_eye_closed, mouth_mar,
                       is_mouth_open, gaze_direction, head_yaw, head_pitch, head_roll
        """
        ts = float(frame_data.get("timestamp_sec", 0.0))
        self._frame_buffer.append(frame_data)

        # Evict frames older than window_duration_sec
        cutoff = ts - self.window_duration_sec
        while self._frame_buffer and self._frame_buffer[0].get("timestamp_sec", 0.0) < cutoff:
            self._frame_buffer.popleft()

        # Update Blink State Tracking (Normal: 100-500ms; Prolonged: > 500ms)
        is_closed = frame_data.get("is_eye_closed", False)
        if is_closed:
            if self._blink_start_ts is None:
                self._blink_start_ts = ts
        else:
            if self._blink_start_ts is not None:
                duration = ts - self._blink_start_ts
                if 0.08 <= duration <= 0.50:
                    self._blink_events.append((self._blink_start_ts, duration))
                self._blink_start_ts = None

        # Clean old blink events outside the window
        self._blink_events = [b for b in self._blink_events if b[0] >= cutoff]

        # Update Yawn State Tracking (MAR >= 0.60 for >= 1.5s followed by closure MAR < 0.35)
        mar = frame_data.get("mouth_mar", 0.0)
        if mar >= 0.60:
            if self._yawn_candidate_start is None:
                self._yawn_candidate_start = ts
        elif mar < 0.35:
            if self._yawn_candidate_start is not None:
                duration = ts - self._yawn_candidate_start
                if 1.5 <= duration <= 6.0:
                    self._confirmed_yawns.append(ts)
                self._yawn_candidate_start = None
        else:
            # MAR between 0.35 and 0.60: keep candidate active if started
            pass

        # Clean old confirmed yawns
        self._confirmed_yawns = [y for y in self._confirmed_yawns if y >= cutoff]

    def compute_features(self, session_telemetry: Optional[Dict[str, Any]] = None) -> Dict[str, float]:
        """
        Computes the complete 17 engineered features over the current window.
        If session_telemetry is provided, merges interaction & learning context.
        """
        if not self._frame_buffer:
            # Default empty feature vector
            return {name: 0.0 for name in FEATURE_NAMES}

        frames = list(self._frame_buffer)
        n = len(frames)

        # 1. Face presence ratio
        detected_frames = [f for f in frames if f.get("face_detected", False)]
        face_presence_ratio = len(detected_frames) / float(n)

        if not detected_frames:
            # Face entirely absent in window
            result = {
                "mean_ear": 0.0,
                "ear_variance": 0.0,
                "blink_rate": 0.0,
                "prolonged_closure_ratio": 0.0,
                "gaze_center_ratio": 0.0,
                "gaze_away_duration_sec": self.window_duration_sec,
                "head_yaw_mean": 0.0,
                "head_pitch_mean": 0.0,
                "head_roll_mean": 0.0,
                "head_stability_score": 0.0,
                "mouth_open_ratio": 0.0,
                "yawn_frequency_cpm": 0.0,
                "face_presence_ratio": 0.0,
                "interaction_rate_cpm": float(session_telemetry.get("interaction_rate_cpm", 0.0)) if session_telemetry else 0.0,
                "video_active_ratio": float(session_telemetry.get("video_active_ratio", 1.0)) if session_telemetry else 1.0,
                "recent_quiz_score": float(session_telemetry.get("recent_quiz_score", 1.0)) if session_telemetry else 1.0,
                "time_since_interaction_sec": float(session_telemetry.get("time_since_interaction_sec", 0.0)) if session_telemetry else 0.0
            }
            return result

        # 2. Eye Aspect Ratio metrics
        ears = [f.get("mean_ear", 0.0) for f in detected_frames]
        mean_ear = float(np.mean(ears))
        ear_variance = float(np.var(ears))

        # 3. Blink rate (blinks per minute scaled from window)
        window_minutes = max(self.window_duration_sec / 60.0, 0.05)
        blink_rate = float(len(self._blink_events) / window_minutes)

        # 4. Prolonged closure ratio (closed frames duration ratio)
        closed_count = sum(1 for f in detected_frames if f.get("is_eye_closed", False))
        # Exclude normal short blinks from prolonged closures
        prolonged_closure_ratio = float(closed_count / len(detected_frames)) if closed_count > (len(detected_frames) * 0.25) else 0.0

        # 5. Gaze center ratio & away duration
        center_count = sum(1 for f in detected_frames if f.get("gaze_direction", "CENTER") == "CENTER")
        gaze_center_ratio = float(center_count / len(detected_frames))
        gaze_away_duration_sec = float((1.0 - gaze_center_ratio) * self.window_duration_sec)

        # 6. Head Pose metrics
        yaws = [f.get("head_yaw", 0.0) for f in detected_frames]
        pitches = [f.get("head_pitch", 0.0) for f in detected_frames]
        rolls = [f.get("head_roll", 0.0) for f in detected_frames]

        head_yaw_mean = float(np.mean(yaws))
        head_pitch_mean = float(np.mean(pitches))
        head_roll_mean = float(np.mean(rolls))

        # Head stability: 1.0 - normalized variance of Euler angles
        total_var = np.var(yaws) + np.var(pitches) + np.var(rolls)
        head_stability_score = float(np.clip(1.0 - (total_var / 150.0), 0.0, 1.0))

        # 7. Mouth & Yawning metrics
        open_count = sum(1 for f in detected_frames if f.get("mouth_mar", 0.0) >= 0.40)
        mouth_open_ratio = float(open_count / len(detected_frames))
        yawn_frequency_cpm = float(len(self._confirmed_yawns) / window_minutes)

        # 8. EduFlow Session Telemetry (features 14-17)
        if session_telemetry:
            interaction_rate = float(session_telemetry.get("interaction_rate_cpm", 5.0))
            video_active = float(session_telemetry.get("video_active_ratio", 1.0))
            recent_quiz = float(session_telemetry.get("recent_quiz_score", 1.0))
            time_since_interaction = float(session_telemetry.get("time_since_interaction_sec", 10.0))
        else:
            # Default active baseline for visual-only evaluation
            interaction_rate = 5.0
            video_active = 1.0
            recent_quiz = 1.0
            time_since_interaction = 10.0

        features = {
            "mean_ear": np.clip(mean_ear, 0.0, 1.0),
            "ear_variance": np.clip(ear_variance, 0.0, 0.1),
            "blink_rate": np.clip(blink_rate, 0.0, 60.0),
            "prolonged_closure_ratio": np.clip(prolonged_closure_ratio, 0.0, 1.0),
            "gaze_center_ratio": np.clip(gaze_center_ratio, 0.0, 1.0),
            "gaze_away_duration_sec": np.clip(gaze_away_duration_sec, 0.0, 60.0),
            "head_yaw_mean": np.clip(head_yaw_mean, -90.0, 90.0),
            "head_pitch_mean": np.clip(head_pitch_mean, -90.0, 90.0),
            "head_roll_mean": np.clip(head_roll_mean, -90.0, 90.0),
            "head_stability_score": np.clip(head_stability_score, 0.0, 1.0),
            "mouth_open_ratio": np.clip(mouth_open_ratio, 0.0, 1.0),
            "yawn_frequency_cpm": np.clip(yawn_frequency_cpm, 0.0, 10.0),
            "face_presence_ratio": np.clip(face_presence_ratio, 0.0, 1.0),
            "interaction_rate_cpm": np.clip(interaction_rate, 0.0, 120.0),
            "video_active_ratio": np.clip(video_active, 0.0, 1.0),
            "recent_quiz_score": np.clip(recent_quiz, 0.0, 1.0),
            "time_since_interaction_sec": np.clip(time_since_interaction, 0.0, 3600.0)
        }

        return features

    def reset(self):
        """Clears buffer and state tracking."""
        self._frame_buffer.clear()
        self._blink_start_ts = None
        self._blink_events.clear()
        self._yawn_candidate_start = None
        self._confirmed_yawns.clear()
