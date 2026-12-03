"""
DAiSEE Rich Multimodal Feature Extraction Pipeline for EduFlow.
Extracts an expanded set of statistical, temporal, and dynamic facial features
from raw DAiSEE video clips using MediaPipe Tasks FaceLandmarker (478 3D landmarks).

Official Label Integration:
  - Loads official labels from /content/drive/MyDrive/DAiSEE/Labels/AllLabels.csv (or TrainLabels.csv / specified --labels-csv).
  - Strictly maps DAiSEE Engagement scores (0-3) to EduFlow states:
      0 -> LOW_ENGAGEMENT
      1 -> LOW_ENGAGEMENT
      2 -> ENGAGED
      3 -> FOCUSED
  - STRICT: Never silently defaults unknown/missing clips to ENGAGED.
  - Clips lacking an official label are skipped, logged, and recorded in processing_manifest.csv.

Features extracted per temporal sliding window:
  - EAR Statistics: mean, std, min, max, p10, p90, range, variance
  - Eye Closure & Blinks: eye_closure_ratio, blink_count, blink_rate, blink_interval_mean,
                          blink_interval_std, prolonged_closure_ratio, max_eye_closure_duration_sec
  - Gaze Dynamics: horizontal/vertical gaze mean/std/min/max, gaze_offset mean/std,
                   gaze_center_ratio, gaze_away_ratio, gaze_away_duration_sec
  - Head Pose & Movement: yaw/pitch/roll mean/std/min/max/range, head_stability_score,
                          head_movement_velocity_mean/max/std (deg/s)
  - Mouth & Yawn Dynamics: opening (MAR) mean/std/min/max/range, mouth_open_ratio,
                           yawn_count, yawn_frequency_cpm,
                           mouth_movement_velocity_mean/max/std (MAR/s)
  - Face Presence & Loss: face_presence_ratio, face_loss_count, longest_face_loss_duration_sec

Guarantees:
  1. Temporal features are calculated strictly within the same video clip (clip isolation).
  2. Labels are never used during feature computation.
  3. Subject IDs and clip IDs are preserved for subject-level partitioning.
  4. Strict error handling — no silent zero fallbacks on initialization failure.
  5. Checkpointing via partial CSVs (features_part_*.csv) and processing_manifest.csv.
  6. Configurable video limit for validation (e.g., 5 videos before 1,201 videos).
"""

import os
import sys
import time
import glob
import math
import argparse
from datetime import datetime, timezone
from collections import deque
import concurrent.futures
from typing import List, Dict, Any, Tuple, Optional

import numpy as np
import pandas as pd

# Standardize terminal encoding
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Repository root discovery
_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

# DAiSEE Engagement Score (0-3) to EduFlow Operational Learner State
DAISEE_ENGAGEMENT_MAP = {
    0: "LOW_ENGAGEMENT",   # Very Low (Score 0)
    1: "LOW_ENGAGEMENT",   # Low (Score 1)
    2: "ENGAGED",          # High (Score 2)
    3: "FOCUSED"           # Very High (Score 3)
}

# MediaPipe 3D Landmark Indices (478 landmarks model)
LEFT_EYE_LANDMARKS = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_LANDMARKS = [362, 385, 387, 263, 373, 380]
LEFT_IRIS_CENTER = 468
RIGHT_IRIS_CENTER = 473

UPPER_LIP = 13
LOWER_LIP = 14
MOUTH_LEFT = 61
MOUTH_RIGHT = 291
MOUTH_INNER_LIP_EXTRA = [82, 87, 312, 317]

NOSE_TIP = 1
CHIN = 152
LEFT_TEMPLE = 234
RIGHT_TEMPLE = 454

# Threshold Constants
EAR_BLINK_THRESHOLD = 0.20
MIN_BLINK_SEC = 0.05
MAX_BLINK_SEC = 0.50
PROLONGED_CLOSURE_SEC = 0.50

MAR_OPEN_THRESHOLD = 0.40
MAR_YAWN_THRESHOLD = 0.60
MIN_YAWN_SEC = 1.5
MAX_YAWN_SEC = 8.0
YAWN_DEBOUNCE_SEC = 2.0

GAZE_CENTER_THRESHOLD = 0.25

# Metadata Schema
METADATA_COLUMNS = [
    "source_dataset",
    "source_subject_id",
    "source_clip_id",
    "timestamp_sec",
    "window_id",
    "daisee_engagement_score",
    "label"
]

# Rich Feature Column Schema
RICH_FEATURE_COLUMNS = [
    # EAR statistics
    "ear_mean",
    "ear_std",
    "ear_min",
    "ear_max",
    "ear_p10",
    "ear_p90",
    "ear_range",
    "ear_variance",
    # Eye closure & Blinks
    "eye_closure_ratio",
    "blink_count",
    "blink_rate",
    "blink_interval_mean",
    "blink_interval_std",
    "prolonged_closure_ratio",
    "max_eye_closure_duration_sec",
    # Horizontal and vertical gaze statistics
    "gaze_horizontal_mean",
    "gaze_horizontal_std",
    "gaze_horizontal_min",
    "gaze_horizontal_max",
    "gaze_vertical_mean",
    "gaze_vertical_std",
    "gaze_vertical_min",
    "gaze_vertical_max",
    "gaze_offset_mean",
    "gaze_offset_std",
    "gaze_center_ratio",
    "gaze_away_ratio",
    "gaze_away_duration_sec",
    # Head yaw/pitch/roll & movement statistics
    "head_yaw_mean",
    "head_yaw_std",
    "head_yaw_min",
    "head_yaw_max",
    "head_yaw_range",
    "head_pitch_mean",
    "head_pitch_std",
    "head_pitch_min",
    "head_pitch_max",
    "head_pitch_range",
    "head_roll_mean",
    "head_roll_std",
    "head_roll_min",
    "head_roll_max",
    "head_roll_range",
    "head_stability_score",
    "head_movement_velocity_mean",
    "head_movement_velocity_max",
    "head_movement_velocity_std",
    # Mouth opening & mouth movement statistics
    "mouth_opening_mean",
    "mouth_opening_std",
    "mouth_opening_min",
    "mouth_opening_max",
    "mouth_opening_range",
    "mouth_open_ratio",
    "yawn_count",
    "yawn_frequency_cpm",
    "mouth_movement_velocity_mean",
    "mouth_movement_velocity_max",
    "mouth_movement_velocity_std",
    # Face presence & loss dynamics
    "face_presence_ratio",
    "face_loss_count",
    "longest_face_loss_duration_sec"
]


class MediaPipeFaceMeshExtractor:
    """
    Direct wrapper around MediaPipe Tasks FaceLandmarker for extracting 478 3D landmarks.
    Enforces strict initialization: raises RuntimeError if the model file is missing or invalid.
    """
    def __init__(self, model_path: Optional[str] = None):
        self.model_path = self._resolve_model_path(model_path)
        self.landmarker = None
        self._init_landmarker()

    @staticmethod
    def _resolve_model_path(model_path: Optional[str]) -> str:
        if model_path and os.path.exists(model_path):
            return os.path.abspath(model_path)

        candidates = [
            model_path,
            os.path.join(_REPO_ROOT, "ml", "models", "face_landmarker.task"),
            os.path.join(_REPO_ROOT, "models", "face_landmarker.task"),
            "/content/face_landmarker.task",
            "/content/drive/MyDrive/EduFlow_ML/models/face_landmarker.task",
            os.path.abspath("ml/models/face_landmarker.task")
        ]
        for c in candidates:
            if c and os.path.exists(c):
                return os.path.abspath(c)

        # Default fallback path to download into
        target = model_path or os.path.join(_REPO_ROOT, "ml", "models", "face_landmarker.task")
        os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
        url = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
        print(f"[MediaPipeFaceMeshExtractor] Downloading face_landmarker.task to {target}...")
        try:
            import urllib.request
            urllib.request.urlretrieve(url, target)
            return os.path.abspath(target)
        except Exception as e:
            raise RuntimeError(f"[MediaPipeFaceMeshExtractor] Failed to download model asset from {url}: {e}")

    def _init_landmarker(self):
        if not os.path.exists(self.model_path):
            raise RuntimeError(f"[MediaPipeFaceMeshExtractor] Model file not found at: {self.model_path}")

        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            with open(self.model_path, "rb") as f:
                model_bytes = f.read()

            base_options = mp_python.BaseOptions(model_asset_buffer=model_bytes)
            options = vision.FaceLandmarkerOptions(
                base_options=base_options,
                running_mode=vision.RunningMode.IMAGE,
                num_faces=1,
                min_face_detection_confidence=0.3,
                min_face_presence_confidence=0.3
            )
            self.landmarker = vision.FaceLandmarker.create_from_options(options)
        except Exception as e:
            raise RuntimeError(f"[MediaPipeFaceMeshExtractor] CRITICAL: Failed to initialize MediaPipe FaceLandmarker ({e}).")

    @staticmethod
    def _compute_ear(lm, eye_indices: List[int]) -> float:
        p = [lm[i] for i in eye_indices]
        v1 = math.hypot(p[1].x - p[5].x, p[1].y - p[5].y)
        v2 = math.hypot(p[2].x - p[4].x, p[2].y - p[4].y)
        h = math.hypot(p[0].x - p[3].x, p[0].y - p[3].y)
        if h <= 1e-6:
            return 0.0
        return float(np.clip((v1 + v2) / (2.0 * h), 0.0, 1.0))

    @staticmethod
    def _compute_mar(lm) -> float:
        top, bottom = lm[UPPER_LIP], lm[LOWER_LIP]
        left, right = lm[MOUTH_LEFT], lm[MOUTH_RIGHT]
        p82, p87 = lm[82], lm[87]
        p312, p317 = lm[312], lm[317]

        v1 = math.hypot(top.x - bottom.x, top.y - bottom.y)
        v2 = math.hypot(p82.x - p87.x, p82.y - p87.y)
        v3 = math.hypot(p312.x - p317.x, p312.y - p317.y)
        h = math.hypot(left.x - right.x, left.y - right.y)

        if h <= 1e-6:
            return 0.0
        return float(np.clip((v1 + v2 + v3) / (2.0 * h), 0.0, 2.0))

    @staticmethod
    def _compute_gaze_components(lm) -> Tuple[float, float, float]:
        """
        Calculates normalized horizontal offset, vertical offset, and composite Euclidean offset.
        Returns: (gaze_horizontal, gaze_vertical, gaze_offset)
        """
        if len(lm) <= max(LEFT_IRIS_CENTER, RIGHT_IRIS_CENTER):
            return 0.0, 0.0, 0.0

        # Left eye gaze
        left_iris = lm[LEFT_IRIS_CENTER]
        left_outer = lm[LEFT_EYE_LANDMARKS[0]]  # 33
        left_inner = lm[LEFT_EYE_LANDMARKS[3]]  # 133
        left_top = lm[LEFT_EYE_LANDMARKS[1]]    # 160
        left_bottom = lm[LEFT_EYE_LANDMARKS[4]] # 153

        eye_w_left = math.hypot(left_outer.x - left_inner.x, left_outer.y - left_inner.y)
        eye_h_left = math.hypot(left_top.x - left_bottom.x, left_top.y - left_bottom.y)
        center_x_left = (left_inner.x + left_outer.x) / 2.0
        center_y_left = (left_top.y + left_bottom.y) / 2.0

        h_left = (left_iris.x - center_x_left) / max(eye_w_left / 2.0, 1e-6)
        v_left = (left_iris.y - center_y_left) / max(eye_h_left / 2.0, 1e-6)

        # Right eye gaze
        right_iris = lm[RIGHT_IRIS_CENTER]
        right_inner = lm[RIGHT_EYE_LANDMARKS[0]] # 362
        right_outer = lm[RIGHT_EYE_LANDMARKS[3]] # 263
        right_top = lm[RIGHT_EYE_LANDMARKS[1]]   # 385
        right_bottom = lm[RIGHT_EYE_LANDMARKS[4]]# 373

        eye_w_right = math.hypot(right_outer.x - right_inner.x, right_outer.y - right_inner.y)
        eye_h_right = math.hypot(right_top.x - right_bottom.x, right_top.y - right_bottom.y)
        center_x_right = (right_inner.x + right_outer.x) / 2.0
        center_y_right = (right_top.y + right_bottom.y) / 2.0

        h_right = (right_iris.x - center_x_right) / max(eye_w_right / 2.0, 1e-6)
        v_right = (right_iris.y - center_y_right) / max(eye_h_right / 2.0, 1e-6)

        gaze_h = float(np.clip((h_left + h_right) / 2.0, -1.0, 1.0))
        gaze_v = float(np.clip((v_left + v_right) / 2.0, -1.0, 1.0))
        gaze_offset = float(np.clip(math.hypot(gaze_h, gaze_v), 0.0, 1.414))

        return gaze_h, gaze_v, gaze_offset

    @staticmethod
    def _estimate_head_pose(lm, frame_w: int, frame_h: int) -> Tuple[float, float, float]:
        """
        Estimates head pose (yaw, pitch, roll in degrees) via solvePnP.
        Clamps to [-90, +90] and eliminates 180-degree ambiguity.
        """
        import cv2

        model_points = np.array([
            (0.0, 0.0, 0.0),          # Nose tip
            (0.0, -330.0, -65.0),     # Chin
            (-225.0, 170.0, -135.0),   # Left temple
            (225.0, 170.0, -135.0),    # Right temple
            (-150.0, -150.0, -125.0),  # Left eye outer corner
            (150.0, -150.0, -125.0)    # Right eye outer corner
        ], dtype=np.float64)

        image_points = np.array([
            [lm[NOSE_TIP].x * frame_w, lm[NOSE_TIP].y * frame_h],
            [lm[CHIN].x * frame_w, lm[CHIN].y * frame_h],
            [lm[LEFT_TEMPLE].x * frame_w, lm[LEFT_TEMPLE].y * frame_h],
            [lm[RIGHT_TEMPLE].x * frame_w, lm[RIGHT_TEMPLE].y * frame_h],
            [lm[LEFT_EYE_LANDMARKS[0]].x * frame_w, lm[LEFT_EYE_LANDMARKS[0]].y * frame_h],
            [lm[RIGHT_EYE_LANDMARKS[3]].x * frame_w, lm[RIGHT_EYE_LANDMARKS[3]].y * frame_h]
        ], dtype=np.float64)

        focal_length = float(frame_w)
        center = (frame_w / 2.0, frame_h / 2.0)
        camera_matrix = np.array([
            [focal_length, 0.0, center[0]],
            [0.0, focal_length, center[1]],
            [0.0, 0.0, 1.0]
        ], dtype=np.float64)
        dist_coeffs = np.zeros((4, 1), dtype=np.float64)

        rvec_init = np.zeros((3, 1), dtype=np.float64)
        tvec_init = np.array([[0.0], [0.0], [float(frame_w)]], dtype=np.float64)

        success, rvec, _ = cv2.solvePnP(
            model_points, image_points, camera_matrix, dist_coeffs,
            rvec=rvec_init, tvec=tvec_init, useExtrinsicGuess=True,
            flags=cv2.SOLVEPNP_ITERATIVE
        )

        if not success:
            return 0.0, 0.0, 0.0

        rmat, _ = cv2.Rodrigues(rvec)
        sy = math.sqrt(rmat[0, 0] ** 2 + rmat[1, 0] ** 2)

        if sy > 1e-6:
            pitch = math.atan2(rmat[2, 1], rmat[2, 2]) * 180.0 / math.pi
            yaw = math.atan2(-rmat[2, 0], sy) * 180.0 / math.pi
            roll = math.atan2(rmat[1, 0], rmat[0, 0]) * 180.0 / math.pi
        else:
            pitch = math.atan2(-rmat[1, 2], rmat[1, 1]) * 180.0 / math.pi
            yaw = math.atan2(-rmat[2, 0], sy) * 180.0 / math.pi
            roll = 0.0

        # Disambiguate solvePnP pitch flip
        if abs(pitch) > 90:
            pitch = (pitch - 180.0) if pitch > 0 else (pitch + 180.0)

        yaw = float(np.clip(yaw, -90.0, 90.0))
        pitch = float(np.clip(pitch, -90.0, 90.0))
        roll = float(np.clip(roll, -90.0, 90.0))
        return yaw, pitch, roll

    def extract_from_frame(self, frame: np.ndarray, timestamp_sec: float) -> Dict[str, Any]:
        """Processes a single BGR video frame and returns raw frame-level measurements."""
        import cv2
        import mediapipe as mp

        if self.landmarker is None:
            self._init_landmarker()

        if frame is None or self.landmarker is None:
            return {
                "face_detected": False,
                "timestamp_sec": timestamp_sec,
                "ear": 0.0,
                "mar": 0.0,
                "gaze_h": 0.0,
                "gaze_v": 0.0,
                "gaze_offset": 1.0,
                "yaw": 0.0,
                "pitch": 0.0,
                "roll": 0.0
            }

        h, w = frame.shape[:2]
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = self.landmarker.detect(mp_img)

        if not result.face_landmarks:
            return {
                "face_detected": False,
                "timestamp_sec": timestamp_sec,
                "ear": 0.0,
                "mar": 0.0,
                "gaze_h": 0.0,
                "gaze_v": 0.0,
                "gaze_offset": 1.0,
                "yaw": 0.0,
                "pitch": 0.0,
                "roll": 0.0
            }

        lm = result.face_landmarks[0]
        left_ear = self._compute_ear(lm, LEFT_EYE_LANDMARKS)
        right_ear = self._compute_ear(lm, RIGHT_EYE_LANDMARKS)
        ear = (left_ear + right_ear) / 2.0
        mar = self._compute_mar(lm)
        gaze_h, gaze_v, gaze_offset = self._compute_gaze_components(lm)
        yaw, pitch, roll = self._estimate_head_pose(lm, w, h)

        return {
            "face_detected": True,
            "timestamp_sec": timestamp_sec,
            "ear": float(ear),
            "mar": float(mar),
            "gaze_h": float(gaze_h),
            "gaze_v": float(gaze_v),
            "gaze_offset": float(gaze_offset),
            "yaw": float(yaw),
            "pitch": float(pitch),
            "roll": float(roll)
        }


class RichTemporalAggregator:
    """
    Computes statistical, temporal, velocity, and event-based metrics over a sliding window
    strictly confined to a single video clip.
    """
    def __init__(self, window_duration_sec: float = 10.0):
        self.window_duration_sec = window_duration_sec
        self.frames: deque = deque()

    def reset(self):
        """Resets the aggregator buffer. MUST be called between distinct video clips."""
        self.frames.clear()

    def add_frame(self, frame_feats: Dict[str, Any]):
        self.frames.append(frame_feats)
        t_current = frame_feats["timestamp_sec"]
        while self.frames and (t_current - self.frames[0]["timestamp_sec"]) > self.window_duration_sec:
            self.frames.popleft()

    def compute_rich_features(self) -> Dict[str, float]:
        """Calculates all rich features across the buffered frames within the current window."""
        if not self.frames:
            return {col: 0.0 for col in RICH_FEATURE_COLUMNS}

        all_frames = list(self.frames)
        total_frames = len(all_frames)
        det_frames = [f for f in all_frames if f.get("face_detected", False)]
        face_presence_ratio = len(det_frames) / max(total_frames, 1)

        # 1. Face Loss Dynamics (computed across all frames in the window)
        face_loss_count = 0
        longest_face_loss_sec = 0.0
        current_loss_start: Optional[float] = None

        for idx, f in enumerate(all_frames):
            detected = f.get("face_detected", False)
            ts = f["timestamp_sec"]
            if not detected:
                if current_loss_start is None:
                    current_loss_start = ts
                    if idx > 0 and all_frames[idx - 1].get("face_detected", False):
                        face_loss_count += 1
            else:
                if current_loss_start is not None:
                    loss_dur = ts - current_loss_start
                    if loss_dur > longest_face_loss_sec:
                        longest_face_loss_sec = loss_dur
                    current_loss_start = None

        if current_loss_start is not None:
            loss_dur = all_frames[-1]["timestamp_sec"] - current_loss_start
            if loss_dur > longest_face_loss_sec:
                longest_face_loss_sec = loss_dur

        if not det_frames:
            # Face completely absent during this window
            empty_res = {col: 0.0 for col in RICH_FEATURE_COLUMNS}
            empty_res["face_presence_ratio"] = 0.0
            empty_res["face_loss_count"] = max(face_loss_count, 1)
            empty_res["longest_face_loss_duration_sec"] = round(float(self.window_duration_sec), 2)
            empty_res["gaze_away_ratio"] = 1.0
            empty_res["gaze_away_duration_sec"] = round(float(self.window_duration_sec), 2)
            return empty_res

        # Extract arrays for detected frames
        ears = np.array([f["ear"] for f in det_frames], dtype=np.float64)
        mars = np.array([f["mar"] for f in det_frames], dtype=np.float64)
        gaze_hs = np.array([f["gaze_h"] for f in det_frames], dtype=np.float64)
        gaze_vs = np.array([f["gaze_v"] for f in det_frames], dtype=np.float64)
        gaze_offsets = np.array([f["gaze_offset"] for f in det_frames], dtype=np.float64)
        yaws = np.array([f["yaw"] for f in det_frames], dtype=np.float64)
        pitches = np.array([f["pitch"] for f in det_frames], dtype=np.float64)
        rolls = np.array([f["roll"] for f in det_frames], dtype=np.float64)
        timestamps = [f["timestamp_sec"] for f in det_frames]

        # 2. EAR Statistics
        ear_mean = float(np.mean(ears))
        ear_std = float(np.std(ears)) if len(ears) > 1 else 0.0
        ear_min = float(np.min(ears))
        ear_max = float(np.max(ears))
        ear_p10 = float(np.percentile(ears, 10))
        ear_p90 = float(np.percentile(ears, 90))
        ear_range = float(ear_max - ear_min)
        ear_variance = float(np.var(ears))

        # 3. Eye Closure, Blinks & Prolonged Closures
        closed_frames_count = sum(1 for e in ears if e < EAR_BLINK_THRESHOLD)
        eye_closure_ratio = closed_frames_count / max(len(det_frames), 1)

        blink_count = 0
        blink_timestamps = []
        prolonged_closure_total_sec = 0.0
        max_eye_closure_sec = 0.0
        in_closure = False
        closure_start_ts = 0.0

        for f in det_frames:
            ear_val = f["ear"]
            ts = f["timestamp_sec"]
            if ear_val < EAR_BLINK_THRESHOLD:
                if not in_closure:
                    in_closure = True
                    closure_start_ts = ts
            else:
                if in_closure:
                    closure_dur = ts - closure_start_ts
                    if closure_dur > max_eye_closure_sec:
                        max_eye_closure_sec = closure_dur
                    if MIN_BLINK_SEC <= closure_dur <= MAX_BLINK_SEC:
                        blink_count += 1
                        blink_timestamps.append(closure_start_ts)
                    if closure_dur > PROLONGED_CLOSURE_SEC:
                        prolonged_closure_total_sec += closure_dur
                    in_closure = False

        if in_closure:
            closure_dur = det_frames[-1]["timestamp_sec"] - closure_start_ts
            if closure_dur > max_eye_closure_sec:
                max_eye_closure_sec = closure_dur
            if closure_dur > PROLONGED_CLOSURE_SEC:
                prolonged_closure_total_sec += closure_dur

        window_min = max(self.window_duration_sec / 60.0, 1e-4)
        blink_rate = float(blink_count / window_min)
        prolonged_closure_ratio = float(min(prolonged_closure_total_sec / self.window_duration_sec, 1.0))

        # Blink intervals
        if len(blink_timestamps) >= 2:
            intervals = np.diff(blink_timestamps)
            blink_interval_mean = float(np.mean(intervals))
            blink_interval_std = float(np.std(intervals))
        else:
            blink_interval_mean = 0.0
            blink_interval_std = 0.0

        # 4. Gaze Statistics
        gaze_h_mean = float(np.mean(gaze_hs))
        gaze_h_std = float(np.std(gaze_hs)) if len(gaze_hs) > 1 else 0.0
        gaze_h_min = float(np.min(gaze_hs))
        gaze_h_max = float(np.max(gaze_hs))

        gaze_v_mean = float(np.mean(gaze_vs))
        gaze_v_std = float(np.std(gaze_vs)) if len(gaze_vs) > 1 else 0.0
        gaze_v_min = float(np.min(gaze_vs))
        gaze_v_max = float(np.max(gaze_vs))

        gaze_offset_mean = float(np.mean(gaze_offsets))
        gaze_offset_std = float(np.std(gaze_offsets)) if len(gaze_offsets) > 1 else 0.0

        center_frames = sum(1 for off in gaze_offsets if off < GAZE_CENTER_THRESHOLD)
        gaze_center_ratio = float(center_frames / max(len(det_frames), 1))
        gaze_away_ratio = float(1.0 - gaze_center_ratio)
        gaze_away_duration_sec = float(gaze_away_ratio * self.window_duration_sec)

        # 5. Head Pose Statistics & Angular Velocity
        yaw_mean = float(np.mean(yaws))
        yaw_std = float(np.std(yaws)) if len(yaws) > 1 else 0.0
        yaw_min = float(np.min(yaws))
        yaw_max = float(np.max(yaws))
        yaw_range = float(yaw_max - yaw_min)

        pitch_mean = float(np.mean(pitches))
        pitch_std = float(np.std(pitches)) if len(pitches) > 1 else 0.0
        pitch_min = float(np.min(pitches))
        pitch_max = float(np.max(pitches))
        pitch_range = float(pitch_max - pitch_min)

        roll_mean = float(np.mean(rolls))
        roll_std = float(np.std(rolls)) if len(rolls) > 1 else 0.0
        roll_min = float(np.min(rolls))
        roll_max = float(np.max(rolls))
        roll_range = float(roll_max - roll_min)

        avg_pose_std = (yaw_std + pitch_std + roll_std) / 3.0
        head_stability_score = float(np.clip(1.0 - (avg_pose_std / 30.0), 0.0, 1.0))

        # Frame-to-frame head movement velocity (deg/s)
        head_velocities = []
        for i in range(len(det_frames) - 1):
            dt = timestamps[i + 1] - timestamps[i]
            if 1e-4 <= dt <= 1.0:
                dyaw = yaws[i + 1] - yaws[i]
                dpitch = pitches[i + 1] - pitches[i]
                droll = rolls[i + 1] - rolls[i]
                dtheta = math.sqrt(dyaw ** 2 + dpitch ** 2 + droll ** 2)
                head_velocities.append(dtheta / dt)

        if head_velocities:
            head_vel_mean = float(np.mean(head_velocities))
            head_vel_max = float(np.max(head_velocities))
            head_vel_std = float(np.std(head_velocities))
        else:
            head_vel_mean = 0.0
            head_vel_max = 0.0
            head_vel_std = 0.0

        # 6. Mouth & Yawn Statistics & Velocity
        mouth_mean = float(np.mean(mars))
        mouth_std = float(np.std(mars)) if len(mars) > 1 else 0.0
        mouth_min = float(np.min(mars))
        mouth_max = float(np.max(mars))
        mouth_range = float(mouth_max - mouth_min)

        mouth_open_count = sum(1 for m in mars if m >= MAR_OPEN_THRESHOLD)
        mouth_open_ratio = float(mouth_open_count / max(len(det_frames), 1))

        # Yawn detection
        yawn_count = 0
        in_yawn = False
        yawn_start_ts = 0.0
        last_yawn_end_ts = -999.0

        for f in det_frames:
            mar_val = f["mar"]
            ts = f["timestamp_sec"]
            if mar_val >= MAR_YAWN_THRESHOLD:
                if not in_yawn:
                    in_yawn = True
                    yawn_start_ts = ts
            else:
                if in_yawn:
                    yawn_dur = ts - yawn_start_ts
                    if MIN_YAWN_SEC <= yawn_dur <= MAX_YAWN_SEC:
                        if (ts - last_yawn_end_ts) >= YAWN_DEBOUNCE_SEC:
                            yawn_count += 1
                            last_yawn_end_ts = ts
                    in_yawn = False

        yawn_frequency_cpm = float(yawn_count / window_min)

        # Mouth movement velocity (|delta_mar| / dt)
        mouth_velocities = []
        for i in range(len(det_frames) - 1):
            dt = timestamps[i + 1] - timestamps[i]
            if 1e-4 <= dt <= 1.0:
                dmar = abs(mars[i + 1] - mars[i])
                mouth_velocities.append(dmar / dt)

        if mouth_velocities:
            mouth_vel_mean = float(np.mean(mouth_velocities))
            mouth_vel_max = float(np.max(mouth_velocities))
            mouth_vel_std = float(np.std(mouth_velocities))
        else:
            mouth_vel_mean = 0.0
            mouth_vel_max = 0.0
            mouth_vel_std = 0.0

        return {
            # EAR statistics
            "ear_mean": round(ear_mean, 4),
            "ear_std": round(ear_std, 4),
            "ear_min": round(ear_min, 4),
            "ear_max": round(ear_max, 4),
            "ear_p10": round(ear_p10, 4),
            "ear_p90": round(ear_p90, 4),
            "ear_range": round(ear_range, 4),
            "ear_variance": round(ear_variance, 6),
            # Eye closure & Blinks
            "eye_closure_ratio": round(eye_closure_ratio, 4),
            "blink_count": int(blink_count),
            "blink_rate": round(blink_rate, 2),
            "blink_interval_mean": round(blink_interval_mean, 3),
            "blink_interval_std": round(blink_interval_std, 3),
            "prolonged_closure_ratio": round(prolonged_closure_ratio, 4),
            "max_eye_closure_duration_sec": round(max_eye_closure_sec, 3),
            # Gaze statistics
            "gaze_horizontal_mean": round(gaze_h_mean, 4),
            "gaze_horizontal_std": round(gaze_h_std, 4),
            "gaze_horizontal_min": round(gaze_h_min, 4),
            "gaze_horizontal_max": round(gaze_h_max, 4),
            "gaze_vertical_mean": round(gaze_v_mean, 4),
            "gaze_vertical_std": round(gaze_v_std, 4),
            "gaze_vertical_min": round(gaze_v_min, 4),
            "gaze_vertical_max": round(gaze_v_max, 4),
            "gaze_offset_mean": round(gaze_offset_mean, 4),
            "gaze_offset_std": round(gaze_offset_std, 4),
            "gaze_center_ratio": round(gaze_center_ratio, 4),
            "gaze_away_ratio": round(gaze_away_ratio, 4),
            "gaze_away_duration_sec": round(gaze_away_duration_sec, 2),
            # Head pose & movement
            "head_yaw_mean": round(yaw_mean, 2),
            "head_yaw_std": round(yaw_std, 2),
            "head_yaw_min": round(yaw_min, 2),
            "head_yaw_max": round(yaw_max, 2),
            "head_yaw_range": round(yaw_range, 2),
            "head_pitch_mean": round(pitch_mean, 2),
            "head_pitch_std": round(pitch_std, 2),
            "head_pitch_min": round(pitch_min, 2),
            "head_pitch_max": round(pitch_max, 2),
            "head_pitch_range": round(pitch_range, 2),
            "head_roll_mean": round(roll_mean, 2),
            "head_roll_std": round(roll_std, 2),
            "head_roll_min": round(roll_min, 2),
            "head_roll_max": round(roll_max, 2),
            "head_roll_range": round(roll_range, 2),
            "head_stability_score": round(head_stability_score, 4),
            "head_movement_velocity_mean": round(head_vel_mean, 2),
            "head_movement_velocity_max": round(head_vel_max, 2),
            "head_movement_velocity_std": round(head_vel_std, 2),
            # Mouth & Yawn
            "mouth_opening_mean": round(mouth_mean, 4),
            "mouth_opening_std": round(mouth_std, 4),
            "mouth_opening_min": round(mouth_min, 4),
            "mouth_opening_max": round(mouth_max, 4),
            "mouth_opening_range": round(mouth_range, 4),
            "mouth_open_ratio": round(mouth_open_ratio, 4),
            "yawn_count": int(yawn_count),
            "yawn_frequency_cpm": round(yawn_frequency_cpm, 2),
            "mouth_movement_velocity_mean": round(mouth_vel_mean, 4),
            "mouth_movement_velocity_max": round(mouth_vel_max, 4),
            "mouth_movement_velocity_std": round(mouth_vel_std, 4),
            # Face presence dynamics
            "face_presence_ratio": round(face_presence_ratio, 4),
            "face_loss_count": int(face_loss_count),
            "longest_face_loss_duration_sec": round(longest_face_loss_sec, 2)
        }


def _process_single_video_task(
    args: Tuple[str, Dict[str, Any], int, float, float, str]
) -> Tuple[str, str, Dict[str, Any], List[Dict[str, Any]], float]:
    """
    Worker function executed in parallel across worker processes.
    Reads a single video clip, samples frames at fps_target, aggregates temporal features,
    and returns window rows.
    """
    video_path, label_info, fps_target, window_sec, step_sec, model_path = args
    filename = os.path.basename(video_path)
    base_id = os.path.splitext(filename)[0]

    # Subject ID extraction: first 6 digits of clip ID if numeric, otherwise parent directory name
    if len(base_id) >= 6 and base_id[:6].isdigit():
        subject_id = base_id[:6]
    else:
        parent_dir = os.path.basename(os.path.dirname(video_path))
        subject_id = parent_dir if parent_dir else base_id

    t0 = time.time()
    try:
        import cv2
        extractor = MediaPipeFaceMeshExtractor(model_path=model_path)
        cap = cv2.VideoCapture(video_path)

        if not cap.isOpened():
            elapsed = round(time.time() - t0, 2)
            return filename, str(subject_id), label_info, [], elapsed

        video_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        frame_interval = max(int(round(video_fps / fps_target)), 1)

        # Isolated aggregator instance strictly reset for this clip
        aggregator = RichTemporalAggregator(window_duration_sec=window_sec)
        aggregator.reset()

        frame_idx = 0
        current_time_sec = 0.0
        last_window_time = 0.0
        window_idx = 0
        windows = []

        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break

            if frame_idx % frame_interval == 0:
                current_time_sec = frame_idx / video_fps
                feats = extractor.extract_from_frame(frame, timestamp_sec=current_time_sec)
                aggregator.add_frame(feats)

                # Emit window when stride threshold is reached and window is sufficiently full
                if current_time_sec - last_window_time >= step_sec and current_time_sec >= (window_sec - 0.5):
                    w_feats = aggregator.compute_rich_features()
                    row = {
                        "source_dataset": "DAiSEE",
                        "source_subject_id": str(subject_id),
                        "source_clip_id": filename,
                        "timestamp_sec": round(current_time_sec, 2),
                        "window_id": f"{base_id}_w{window_idx:03d}",
                        "daisee_engagement_score": label_info.get("daisee_engagement_score"),
                        "label": label_info.get("label")
                    }
                    row.update(w_feats)
                    windows.append(row)
                    last_window_time = current_time_sec
                    window_idx += 1

            frame_idx += 1

        # Fallback: if video is short and no sliding window fired, emit full video summary window
        if not windows and len(aggregator.frames) > 0:
            w_feats = aggregator.compute_rich_features()
            row = {
                "source_dataset": "DAiSEE",
                "source_subject_id": str(subject_id),
                "source_clip_id": filename,
                "timestamp_sec": round(current_time_sec, 2),
                "window_id": f"{base_id}_w000",
                "daisee_engagement_score": label_info.get("daisee_engagement_score"),
                "label": label_info.get("label")
            }
            row.update(w_feats)
            windows.append(row)

        cap.release()
        elapsed = round(time.time() - t0, 2)
        return filename, str(subject_id), label_info, windows, elapsed

    except Exception as e:
        elapsed = round(time.time() - t0, 2)
        print(f"[Worker Error] Failed on {filename}: {e}")
        return filename, str(subject_id), label_info, [], elapsed


class DAiSEERichFeaturePipeline:
    """
    End-to-end rich feature extraction pipeline with checkpointing,
    resume capability, manifest tracking, and strict official label integration.
    """
    def __init__(
        self,
        raw_daisee_dir: str = "/content/drive/MyDrive/DAiSEE/DataSet/Train",
        labels_csv: Optional[str] = "/content/drive/MyDrive/DAiSEE/Labels/AllLabels.csv",
        output_dir: str = "/content/drive/MyDrive/EduFlow_ML/daisee_features_rich_v1",
        fps_target: int = 15,
        window_sec: float = 10.0,
        step_sec: float = 5.0,
        save_batch_size: int = 25,
        num_workers: int = 4,
        model_path: Optional[str] = None
    ):
        self.raw_daisee_dir = raw_daisee_dir
        self.labels_csv = labels_csv
        self.output_dir = output_dir
        self.fps_target = fps_target
        self.window_sec = window_sec
        self.step_sec = step_sec
        self.save_batch_size = save_batch_size
        self.num_workers = num_workers

        os.makedirs(self.output_dir, exist_ok=True)
        self.manifest_path = os.path.join(self.output_dir, "processing_manifest.csv")

        # Verify MediaPipe initialization eagerly
        self.extractor = MediaPipeFaceMeshExtractor(model_path=model_path)
        self.model_path = self.extractor.model_path

    def load_labels(self) -> Dict[str, Dict[str, Any]]:
        """
        Loads official DAiSEE labels from the specified CSV file or directory.
        Strictly parses ClipID and maps Engagement scores:
          0 -> LOW_ENGAGEMENT
          1 -> LOW_ENGAGEMENT
          2 -> ENGAGED
          3 -> FOCUSED
        """
        candidate_files = []

        # 1. Check explicitly provided labels_csv path
        if self.labels_csv:
            if os.path.isfile(self.labels_csv):
                candidate_files.append(self.labels_csv)
            elif os.path.isdir(self.labels_csv):
                candidate_files.extend(glob.glob(os.path.join(self.labels_csv, "*.csv")))

        # 2. Check standard DAiSEE Labels directory paths
        fallback_dirs = [
            "/content/drive/MyDrive/DAiSEE/Labels",
            os.path.join(os.path.dirname(os.path.normpath(self.raw_daisee_dir)), "Labels"),
            os.path.join(os.path.dirname(os.path.dirname(os.path.normpath(self.raw_daisee_dir))), "Labels"),
            "ml/data/raw/daisee/Labels",
            "ml/data/raw/daisee"
        ]

        for fb in fallback_dirs:
            if os.path.isdir(fb):
                all_lbl = os.path.join(fb, "AllLabels.csv")
                train_lbl = os.path.join(fb, "TrainLabels.csv")
                if os.path.isfile(all_lbl):
                    candidate_files.append(all_lbl)
                elif os.path.isfile(train_lbl):
                    candidate_files.append(train_lbl)
                else:
                    candidate_files.extend(glob.glob(os.path.join(fb, "*Labels*.csv")))
                    candidate_files.extend(glob.glob(os.path.join(fb, "*labels*.csv")))

        candidate_files = list(dict.fromkeys(candidate_files))

        if not candidate_files:
            raise FileNotFoundError(
                f"[DAiSEERichFeaturePipeline] CRITICAL: No official DAiSEE label CSV files found at '{self.labels_csv}' "
                f"or in fallback locations: {fallback_dirs}. Strict mode is active: will NOT fallback to synthetic defaults."
            )

        labels_dict: Dict[str, Dict[str, Any]] = {}
        parsed_files = []

        for lf in candidate_files:
            if not os.path.isfile(lf):
                continue
            try:
                df = pd.read_csv(lf)
                df.columns = [c.strip() for c in df.columns]

                # Identify Clip ID column
                clip_col_candidates = [c for c in ["ClipID", "clip_id", "Clip_ID", "ID", "Clip", "clip"] if c in df.columns]
                if not clip_col_candidates:
                    continue
                clip_col = clip_col_candidates[0]

                # Identify Engagement column
                eng_col_candidates = [c for c in ["Engagement", "engagement", "ENGAGEMENT", "Score"] if c in df.columns]
                if not eng_col_candidates:
                    continue
                eng_col = eng_col_candidates[0]

                file_count = 0
                for _, row in df.iterrows():
                    raw_clip = str(row[clip_col]).strip().strip('"').strip("'")
                    if not raw_clip or raw_clip.lower() == "nan":
                        continue

                    try:
                        eng_score = int(row[eng_col])
                    except (ValueError, TypeError):
                        continue

                    if eng_score not in DAISEE_ENGAGEMENT_MAP:
                        continue

                    mapped_label = DAISEE_ENGAGEMENT_MAP[eng_score]
                    base_id = os.path.splitext(raw_clip)[0]

                    info = {
                        "clip_id": raw_clip,
                        "base_id": base_id,
                        "daisee_engagement_score": eng_score,
                        "label": mapped_label,
                        "label_source_file": os.path.basename(lf)
                    }

                    # Index by multiple key formats for robust lookup
                    labels_dict[raw_clip] = info
                    labels_dict[base_id] = info
                    labels_dict[f"{base_id}.mp4"] = info
                    labels_dict[f"{base_id}.avi"] = info
                    labels_dict[f"{base_id}.webm"] = info
                    labels_dict[raw_clip.lower()] = info
                    labels_dict[base_id.lower()] = info

                    file_count += 1

                parsed_files.append(f"{os.path.basename(lf)} ({file_count} records)")

            except Exception as e:
                print(f"[Pipeline] Warning reading label file {lf}: {e}")

        print(f"[Pipeline] Successfully loaded official DAiSEE labels from: {', '.join(parsed_files)}")
        print(f"[Pipeline] Total indexed label lookup keys: {len(labels_dict)}")
        return labels_dict

    def load_or_create_manifest(self) -> pd.DataFrame:
        if os.path.exists(self.manifest_path):
            manifest_df = pd.read_csv(self.manifest_path)
            print(f"[Pipeline] Resuming from manifest ({len(manifest_df)} records already completed).")
            return manifest_df
        else:
            manifest_df = pd.DataFrame(columns=[
                "source_clip_id", "source_subject_id", "status", "windows_extracted",
                "daisee_engagement_score", "label", "processing_time_sec", "timestamp"
            ])
            manifest_df.to_csv(self.manifest_path, index=False)
            return manifest_df

    def _save_checkpoint_batch(
        self,
        part_idx: int,
        batch_rows: List[Dict[str, Any]],
        manifest_entries: List[Dict[str, Any]]
    ):
        if batch_rows:
            part_path = os.path.join(self.output_dir, f"features_part_{part_idx:04d}.csv")
            pd.DataFrame(batch_rows).to_csv(part_path, index=False)
            print(f"[Checkpoint] Saved {len(batch_rows)} rich feature windows -> {part_path}")

        if manifest_entries:
            new_manifest_df = pd.DataFrame(manifest_entries)
            if os.path.exists(self.manifest_path):
                new_manifest_df.to_csv(self.manifest_path, mode="a", header=False, index=False)
            else:
                new_manifest_df.to_csv(self.manifest_path, index=False)

    def run(self, limit: Optional[int] = None) -> pd.DataFrame:
        """Executes the extraction workflow with official label matching and checkpointing."""
        print("=" * 80)
        print("DAiSEE RICH MULTIMODAL FEATURE EXTRACTION PIPELINE")
        print(f"  • Raw Directory:     {self.raw_daisee_dir}")
        print(f"  • Labels CSV Source: {self.labels_csv}")
        print(f"  • Output Directory:  {self.output_dir}")
        print(f"  • Target FPS:        {self.fps_target}")
        print(f"  • Window / Step:     {self.window_sec}s / {self.step_sec}s")
        print(f"  • Save Batch Size:   {self.save_batch_size} videos")
        print(f"  • Parallel Workers:  {self.num_workers}")
        print(f"  • Model Asset:       {self.model_path}")
        print("=" * 80)

        # Discover video clips
        video_extensions = ["*.mp4", "*.avi", "*.webm", "*.mov", "*.mkv"]
        all_videos = []
        for ext in video_extensions:
            all_videos.extend(glob.glob(os.path.join(self.raw_daisee_dir, "**", ext), recursive=True))
        all_videos = sorted(list(set(all_videos)))

        if not all_videos:
            raise FileNotFoundError(f"No video files found in raw directory: {self.raw_daisee_dir}")

        total_discovered = len(all_videos)
        if limit:
            all_videos = all_videos[:limit]
            print(f"[Pipeline] CONFIGURATION: Limiting run to first {len(all_videos)} of {total_discovered} videos (--limit {limit}).")
        else:
            print(f"[Pipeline] CONFIGURATION: Processing all {total_discovered} discovered videos.")

        # Load official labels strictly
        labels_dict = self.load_labels()
        manifest_df = self.load_or_create_manifest()

        # Check existing successfully processed videos to support resuming
        processed_set = set()
        if not manifest_df.empty and "source_clip_id" in manifest_df.columns:
            for item in manifest_df["source_clip_id"].dropna().tolist():
                processed_set.add(str(item))
                processed_set.add(os.path.splitext(str(item))[0])

        unprocessed_videos = []
        matched_videos = []
        unmatched_videos = []

        for v_path in all_videos:
            fn = os.path.basename(v_path)
            bn = os.path.splitext(fn)[0]

            # Check label match
            label_info = labels_dict.get(fn) or labels_dict.get(bn) or labels_dict.get(fn.lower()) or labels_dict.get(bn.lower())
            if label_info is not None:
                matched_videos.append((v_path, label_info))
                if fn not in processed_set and bn not in processed_set:
                    unprocessed_videos.append((v_path, label_info))
            else:
                unmatched_videos.append(v_path)

        # Print detailed label matching validation report
        matched_labels = [info["label"] for _, info in matched_videos]
        label_dist = pd.Series(matched_labels).value_counts().to_dict() if matched_labels else {}

        print("\n" + "-" * 60)
        print("OFFICIAL LABEL VALIDATION SUMMARY:")
        print(f"  • Total Videos Selected for Run: {len(all_videos)}")
        print(f"  • Videos Matched with Labels:    {len(matched_videos)} ({(len(matched_videos)/max(len(all_videos),1))*100:.1f}%)")
        print(f"  • Videos Missing Official Label: {len(unmatched_videos)}")
        print(f"  • Matched Label Distribution:    {label_dist}")
        print("-" * 60)

        # Handle unmatched videos: record as SKIPPED_NO_LABEL in manifest, do NOT process with fake label
        if unmatched_videos:
            print(f"[Pipeline] WARNING: {len(unmatched_videos)} video(s) have no matching official label. They will be skipped.")
            skipped_entries = []
            for uv in unmatched_videos:
                fn = os.path.basename(uv)
                bn = os.path.splitext(fn)[0]
                subj = bn[:6] if len(bn) >= 6 and bn[:6].isdigit() else os.path.basename(os.path.dirname(uv))
                skipped_entries.append({
                    "source_clip_id": fn,
                    "source_subject_id": str(subj),
                    "status": "SKIPPED_NO_OFFICIAL_LABEL",
                    "windows_extracted": 0,
                    "daisee_engagement_score": np.nan,
                    "label": "UNLABELED",
                    "processing_time_sec": 0.0,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })
            new_manifest_df = pd.DataFrame(skipped_entries)
            if os.path.exists(self.manifest_path):
                new_manifest_df.to_csv(self.manifest_path, mode="a", header=False, index=False)
            else:
                new_manifest_df.to_csv(self.manifest_path, index=False)

        skipped_already_done = len(matched_videos) - len(unprocessed_videos)
        print(f"[Pipeline] Matched clips to process: {len(unprocessed_videos)} (Already completed: {skipped_already_done})")

        if not unprocessed_videos:
            print("[Pipeline] All matched videos have already been processed according to manifest!")
            return self.merge_and_validate_features()

        # Determine next part index from existing files
        existing_parts = glob.glob(os.path.join(self.output_dir, "features_part_*.csv"))
        part_idx = len(existing_parts) + 1

        current_batch_rows: List[Dict[str, Any]] = []
        manifest_entries: List[Dict[str, Any]] = []

        start_time = time.time()
        successful_count = 0
        failed_count = 0

        # Build task list with confirmed official labels
        tasks = []
        for v_path, label_info in unprocessed_videos:
            tasks.append((v_path, label_info, self.fps_target, self.window_sec, self.step_sec, self.model_path))

        def _handle_result(idx: int, res: Tuple[str, str, Dict[str, Any], List[Dict[str, Any]], float], task_item: Tuple):
            nonlocal successful_count, failed_count, part_idx, current_batch_rows, manifest_entries
            try:
                fn, subj_id, lbl_info, windows, elapsed = res
                if windows:
                    current_batch_rows.extend(windows)
                    successful_count += 1
                    status = "SUCCESS"
                else:
                    failed_count += 1
                    status = "NO_FACES_DETECTED"

                manifest_entries.append({
                    "source_clip_id": fn,
                    "source_subject_id": subj_id,
                    "status": status,
                    "windows_extracted": len(windows),
                    "daisee_engagement_score": lbl_info.get("daisee_engagement_score"),
                    "label": lbl_info.get("label"),
                    "processing_time_sec": elapsed,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })
            except Exception as e:
                fn = os.path.basename(task_item[0])
                bn = os.path.splitext(fn)[0]
                lbl_info = task_item[1]
                failed_count += 1
                print(f"[Pipeline Error] Result handling error for {fn}: {e}")
                manifest_entries.append({
                    "source_clip_id": fn,
                    "source_subject_id": bn[:6],
                    "status": f"ERROR: {str(e)[:60]}",
                    "windows_extracted": 0,
                    "daisee_engagement_score": lbl_info.get("daisee_engagement_score"),
                    "label": lbl_info.get("label"),
                    "processing_time_sec": 0.0,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })

            # Checkpoint flush
            if len(manifest_entries) >= self.save_batch_size:
                self._save_checkpoint_batch(part_idx, current_batch_rows, manifest_entries)
                part_idx += 1
                current_batch_rows = []
                manifest_entries = []

            # Progress logging
            processed_total = idx + 1
            if processed_total % max(1, len(unprocessed_videos) // 20) == 0 or processed_total == len(unprocessed_videos):
                pct = (processed_total / len(unprocessed_videos)) * 100.0
                rate = (time.time() - start_time) / max(processed_total, 1)
                eta_sec = int((len(unprocessed_videos) - processed_total) * rate)
                print(
                    f"Progress: [{processed_total}/{len(unprocessed_videos)}] ({pct:.1f}%) | "
                    f"Success: {successful_count} | Failed: {failed_count} | "
                    f"Skipped: {skipped_already_done} | ETA: {eta_sec // 60}m {eta_sec % 60}s"
                )

        if self.num_workers <= 1:
            for idx, task in enumerate(tasks):
                res = _process_single_video_task(task)
                _handle_result(idx, res, task)
        else:
            with concurrent.futures.ProcessPoolExecutor(max_workers=min(self.num_workers, len(tasks))) as executor:
                future_to_task = {executor.submit(_process_single_video_task, task): task for task in tasks}
                for idx, future in enumerate(concurrent.futures.as_completed(future_to_task)):
                    task = future_to_task[future]
                    try:
                        res = future.result()
                        _handle_result(idx, res, task)
                    except Exception as e:
                        fn = os.path.basename(task[0])
                        _handle_result(idx, (fn, fn[:6], task[1], [], 0.0), task)

        # Final flush of remaining batch
        if manifest_entries:
            self._save_checkpoint_batch(part_idx, current_batch_rows, manifest_entries)

        return self.merge_and_validate_features()

    def merge_and_validate_features(self) -> pd.DataFrame:
        """Consolidates all partial CSV checkpoint files, performs checks, and generates dataset summary."""
        print("\n" + "=" * 80)
        print("MERGING & VALIDATING EXTRACTED RICH DAiSEE FEATURES")
        print("=" * 80)

        part_files = sorted(glob.glob(os.path.join(self.output_dir, "features_part_*.csv")))
        if not part_files:
            print("[Pipeline] No feature part files found to merge.")
            return pd.DataFrame()

        dfs = [pd.read_csv(pf) for pf in part_files]
        merged_df = pd.concat(dfs, ignore_index=True)

        final_csv_path = os.path.join(self.output_dir, "daisee_rich_features.csv")
        merged_df.to_csv(final_csv_path, index=False)
        print(f"[Merged] Successfully consolidated {len(merged_df)} rich feature windows -> {final_csv_path}")

        # Quality & Schema Checks
        feature_cols_present = [c for c in RICH_FEATURE_COLUMNS if c in merged_df.columns]
        missing_cols = set(RICH_FEATURE_COLUMNS) - set(feature_cols_present)
        nan_counts = merged_df[feature_cols_present].isna().sum()
        cols_with_nan = dict(nan_counts[nan_counts > 0])
        infs_count = int(np.isinf(merged_df[feature_cols_present].values).sum())

        unique_subjects = merged_df["source_subject_id"].nunique() if "source_subject_id" in merged_df.columns else 0
        unique_clips = merged_df["source_clip_id"].nunique() if "source_clip_id" in merged_df.columns else 0
        label_counts = merged_df["label"].value_counts().to_dict() if "label" in merged_df.columns else {}

        print("\n--- RICH DATASET VALIDATION REPORT ---")
        print(f"  • Total Extracted Windows:    {len(merged_df)}")
        print(f"  • Unique Video Clips:         {unique_clips}")
        print(f"  • Unique Subject IDs:         {unique_subjects}")
        print(f"  • Rich Feature Count:         {len(feature_cols_present)} of {len(RICH_FEATURE_COLUMNS)}")
        print(f"  • Missing Expected Columns:   {list(missing_cols) if missing_cols else 'None (Complete)'}")
        print(f"  • Features with NaN Values:   {cols_with_nan if cols_with_nan else '0 (Clean)'}")
        print(f"  • Total Infinite Values:      {infs_count}")
        print(f"  • Label Distribution:         {label_counts}")
        print("=" * 80 + "\n")

        return merged_df


def parse_args():
    parser = argparse.ArgumentParser(
        description="EduFlow DAiSEE Rich Multimodal Feature Extraction Pipeline"
    )
    parser.add_argument(
        "--raw-dir",
        type=str,
        default="/content/drive/MyDrive/DAiSEE/DataSet/Train",
        help="Path to raw DAiSEE video dataset (e.g., /content/drive/MyDrive/DAiSEE/DataSet/Train)"
    )
    parser.add_argument(
        "--labels-csv",
        type=str,
        default="/content/drive/MyDrive/DAiSEE/Labels/AllLabels.csv",
        help="Path to official DAiSEE label CSV (default: /content/drive/MyDrive/DAiSEE/Labels/AllLabels.csv)"
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default="/content/drive/MyDrive/EduFlow_ML/daisee_features_rich_v1",
        help="Output directory for partial CSVs, manifest, and consolidated dataset"
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Limit number of videos to process (e.g. --limit 5 for initial validation)"
    )
    parser.add_argument(
        "--fps",
        type=int,
        default=15,
        help="Target frame extraction rate per second (default: 15)"
    )
    parser.add_argument(
        "--window-sec",
        type=float,
        default=10.0,
        help="Temporal sliding window size in seconds (default: 10.0)"
    )
    parser.add_argument(
        "--step-sec",
        type=float,
        default=5.0,
        help="Sliding window stride/step in seconds (default: 5.0)"
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=25,
        help="Number of videos per partial CSV checkpoint file (default: 25)"
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=min(os.cpu_count() or 4, 8),
        help="Number of parallel worker processes (default: up to 8)"
    )
    parser.add_argument(
        "--model-path",
        type=str,
        default=None,
        help="Path to face_landmarker.task model file"
    )
    parser.add_argument(
        "--merge-only",
        action="store_true",
        help="Consolidate existing partial CSV files without running extraction"
    )
    return parser.parse_args()


def main():
    args = parse_args()

    pipeline = DAiSEERichFeaturePipeline(
        raw_daisee_dir=args.raw_dir,
        labels_csv=args.labels_csv,
        output_dir=args.output_dir,
        fps_target=args.fps,
        window_sec=args.window_sec,
        step_sec=args.step_sec,
        save_batch_size=args.batch_size,
        num_workers=args.workers,
        model_path=args.model_path
    )

    if args.merge_only:
        pipeline.merge_and_validate_features()
    else:
        pipeline.run(limit=args.limit)


if __name__ == "__main__":
    main()
