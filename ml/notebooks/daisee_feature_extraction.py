"""
DAiSEE Multimodal Feature Extraction Script for Google Colab & Edge Environments.
Extracts 13 visual temporal features from raw DAiSEE video clips using MediaPipe Tasks FaceLandmarker
and sliding window aggregation.

Implements checkpointing, progress tracking, batch saving, validation, and multi-core processing.
Zero raw video is stored or transmitted.
"""

import os
import sys
import time
import glob
import json
import math
import argparse
from datetime import datetime, timezone
from collections import deque
import concurrent.futures
import numpy as np
import pandas as pd
from typing import List, Dict, Any, Tuple, Optional

# Add repository root to sys.path if available
_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Standard 13 visual features from EduFlow schema
VISUAL_FEATURE_NAMES = [
    "mean_ear",
    "ear_variance",
    "blink_rate",
    "prolonged_closure_ratio",
    "gaze_center_ratio",
    "gaze_away_duration_sec",
    "head_yaw_mean",
    "head_pitch_mean",
    "head_roll_mean",
    "head_stability_score",
    "mouth_open_ratio",
    "yawn_frequency_cpm",
    "face_presence_ratio"
]

# DAiSEE Engagement to EduFlow Operational Learner State Mapping
DAISEE_ENGAGEMENT_MAP = {
    0: "LOW_ENGAGEMENT",   # Very Low
    1: "LOW_ENGAGEMENT",   # Low
    2: "ENGAGED",          # High
    3: "FOCUSED"           # Very High
}

LEFT_EYE_LANDMARKS = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_LANDMARKS = [362, 385, 387, 263, 373, 380]
LEFT_IRIS_CENTER = 468
RIGHT_IRIS_CENTER = 473
UPPER_LIP = 13
LOWER_LIP = 14
MOUTH_LEFT = 61
MOUTH_RIGHT = 291
NOSE_TIP = 1
CHIN = 152
LEFT_TEMPLE = 234
RIGHT_TEMPLE = 454


class MediaPipeFeatureExtractor:
    """
    Self-contained MediaPipe Tasks FaceLandmarker extractor for 478 3D landmarks.
    Strictly raises RuntimeError if initialization fails — NO silent zero fallbacks.
    """
    def __init__(self, model_path: Optional[str] = None):
        if model_path is None:
            base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
            candidate = os.path.join(base_dir, "models", "face_landmarker.task")
            if os.path.exists(candidate):
                model_path = candidate
            else:
                model_path = os.path.abspath("ml/models/face_landmarker.task")

        self.model_path = model_path
        self.landmarker = None
        self._init_landmarker()

    def _init_landmarker(self):
        if not os.path.exists(self.model_path):
            import urllib.request
            os.makedirs(os.path.dirname(self.model_path), exist_ok=True)
            url = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
            print(f"[MediaPipeFeatureExtractor] Downloading face_landmarker.task to {self.model_path}...")
            urllib.request.urlretrieve(url, self.model_path)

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
            raise RuntimeError(f"[MediaPipeFeatureExtractor] CRITICAL: Failed to initialize MediaPipe FaceLandmarker ({e}). Silent zero fallback disabled.")

    def _compute_ear(self, lm, eye_indices):
        p = [lm[i] for i in eye_indices]
        v1 = math.hypot(p[1].x - p[5].x, p[1].y - p[5].y)
        v2 = math.hypot(p[2].x - p[4].x, p[2].y - p[4].y)
        h = math.hypot(p[0].x - p[3].x, p[0].y - p[3].y)
        return (v1 + v2) / (2.0 * max(h, 1e-6))

    def _compute_mar(self, lm):
        top, bottom = lm[UPPER_LIP], lm[LOWER_LIP]
        left, right = lm[MOUTH_LEFT], lm[MOUTH_RIGHT]
        vertical = math.hypot(top.x - bottom.x, top.y - bottom.y)
        horizontal = math.hypot(left.x - right.x, left.y - right.y)
        return vertical / max(horizontal, 1e-6)

    def _compute_gaze_offset(self, lm):
        if len(lm) <= max(LEFT_IRIS_CENTER, RIGHT_IRIS_CENTER):
            return 0.0
        left_iris = lm[LEFT_IRIS_CENTER]
        left_eye_inner = lm[LEFT_EYE_LANDMARKS[3]]
        left_eye_outer = lm[LEFT_EYE_LANDMARKS[0]]
        eye_w = math.hypot(left_eye_outer.x - left_eye_inner.x, left_eye_outer.y - left_eye_inner.y)
        eye_center_x = (left_eye_inner.x + left_eye_outer.x) / 2.0
        offset = abs(left_iris.x - eye_center_x) / max(eye_w, 1e-6)
        return float(np.clip(offset, 0.0, 1.0))

    def _estimate_head_pose(self, lm, frame_w, frame_h):
        import cv2
        model_points = np.array([
            (0.0, 0.0, 0.0),
            (0.0, -330.0, -65.0),
            (-225.0, 170.0, -135.0),
            (225.0, 170.0, -135.0),
            (-150.0, -150.0, -125.0),
            (150.0, -150.0, -125.0)
        ], dtype=np.float64)
        image_points = np.array([
            [lm[NOSE_TIP].x * frame_w, lm[NOSE_TIP].y * frame_h],
            [lm[CHIN].x * frame_w, lm[CHIN].y * frame_h],
            [lm[LEFT_TEMPLE].x * frame_w, lm[LEFT_TEMPLE].y * frame_h],
            [lm[RIGHT_TEMPLE].x * frame_w, lm[RIGHT_TEMPLE].y * frame_h],
            [lm[LEFT_EYE_LANDMARKS[0]].x * frame_w, lm[LEFT_EYE_LANDMARKS[0]].y * frame_h],
            [lm[RIGHT_EYE_LANDMARKS[3]].x * frame_w, lm[RIGHT_EYE_LANDMARKS[3]].y * frame_h]
        ], dtype=np.float64)
        focal_length = frame_w
        center = (frame_w / 2.0, frame_h / 2.0)
        camera_matrix = np.array([
            [focal_length, 0, center[0]],
            [0, focal_length, center[1]],
            [0, 0, 1]
        ], dtype=np.float64)
        dist_coeffs = np.zeros((4, 1))

        # Provide initial guess biased toward frontal pose to avoid 180-degree
        # solvePnP solution ambiguity that causes angle wrapping.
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
        sy = math.sqrt(rmat[0, 0]**2 + rmat[1, 0]**2)
        if sy > 1e-6:
            pitch = math.atan2(rmat[2, 1], rmat[2, 2]) * 180.0 / math.pi
            yaw = math.atan2(-rmat[2, 0], sy) * 180.0 / math.pi
            roll = math.atan2(rmat[1, 0], rmat[0, 0]) * 180.0 / math.pi
        else:
            pitch = math.atan2(-rmat[1, 2], rmat[1, 1]) * 180.0 / math.pi
            yaw = math.atan2(-rmat[2, 0], sy) * 180.0 / math.pi
            roll = 0.0

        # Correct 180-degree ambiguity: for this 3D model configuration,
        # solvePnP can flip pitch by ~180 degrees while yaw and roll remain
        # close to their true values. A detected face must be roughly frontal,
        # so |pitch| should never exceed 90 degrees.
        if abs(pitch) > 90:
            pitch = (pitch - 180.0) if pitch > 0 else (pitch + 180.0)

        # Clamp to valid schema range
        yaw = float(np.clip(yaw, -90.0, 90.0))
        pitch = float(np.clip(pitch, -90.0, 90.0))
        roll = float(np.clip(roll, -90.0, 90.0))
        return yaw, pitch, roll

    def extract_from_frame(self, frame: np.ndarray, timestamp_sec: float) -> Dict[str, Any]:
        import cv2
        import mediapipe as mp

        if self.landmarker is None:
            self._init_landmarker()
        if self.landmarker is None or frame is None:
            return {"face_detected": False, "timestamp_sec": timestamp_sec, "ear": 0.0, "mar": 0.0, "gaze_offset": 1.0, "yaw": 0.0, "pitch": 0.0, "roll": 0.0}

        h, w = frame.shape[:2]
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        result = self.landmarker.detect(mp_img)

        if not result.face_landmarks:
            return {"face_detected": False, "timestamp_sec": timestamp_sec, "ear": 0.0, "mar": 0.0, "gaze_offset": 1.0, "yaw": 0.0, "pitch": 0.0, "roll": 0.0}

        lm = result.face_landmarks[0]
        left_ear = self._compute_ear(lm, LEFT_EYE_LANDMARKS)
        right_ear = self._compute_ear(lm, RIGHT_EYE_LANDMARKS)
        ear = (left_ear + right_ear) / 2.0
        mar = self._compute_mar(lm)
        gaze_offset = self._compute_gaze_offset(lm)
        yaw, pitch, roll = self._estimate_head_pose(lm, w, h)
        return {"face_detected": True, "timestamp_sec": timestamp_sec, "ear": ear, "mar": mar, "gaze_offset": gaze_offset, "yaw": yaw, "pitch": pitch, "roll": roll}


class TemporalFeatureAggregator:
    """
    Sliding window temporal feature aggregator.
    """
    def __init__(self, window_duration_sec: float = 10.0):
        self.window_duration_sec = window_duration_sec
        self.frames = deque()

    def add_frame(self, frame_features: Dict[str, Any]):
        self.frames.append(frame_features)
        t_current = frame_features["timestamp_sec"]
        while self.frames and (t_current - self.frames[0]["timestamp_sec"]) > self.window_duration_sec:
            self.frames.popleft()

    def compute_features(self) -> Dict[str, float]:
        if not self.frames:
            return {f: 0.0 for f in VISUAL_FEATURE_NAMES}
        total_frames = len(self.frames)
        det_frames = [f for f in self.frames if f.get("face_detected", False)]
        face_presence = len(det_frames) / max(total_frames, 1)
        if not det_frames:
            return {
                "mean_ear": 0.0, "ear_variance": 0.0, "blink_rate": 0.0, "prolonged_closure_ratio": 0.0,
                "gaze_center_ratio": 0.0, "gaze_away_duration_sec": float(self.window_duration_sec),
                "head_yaw_mean": 0.0, "head_pitch_mean": 0.0, "head_roll_mean": 0.0,
                "head_stability_score": 0.0, "mouth_open_ratio": 0.0, "yawn_frequency_cpm": 0.0,
                "face_presence_ratio": 0.0
            }
        ears = [f["ear"] for f in det_frames]
        mars = [f["mar"] for f in det_frames]
        gaze_offsets = [f["gaze_offset"] for f in det_frames]
        yaws = [f["yaw"] for f in det_frames]
        pitches = [f["pitch"] for f in det_frames]
        rolls = [f["roll"] for f in det_frames]
        mean_ear = float(np.mean(ears))
        ear_variance = float(np.var(ears))

        # --- BLINK RATE: Transition-based event detection ---
        # Count discrete blink events (open -> closed -> open) using timestamps.
        # A normal blink lasts 0.05-0.50s; closures > 0.50s are prolonged.
        EAR_BLINK_THRESHOLD = 0.20
        MIN_BLINK_SEC = 0.05
        MAX_BLINK_SEC = 0.50
        PROLONGED_CLOSURE_SEC = 0.50

        blink_count = 0
        prolonged_closure_total_sec = 0.0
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
                    if MIN_BLINK_SEC <= closure_dur <= MAX_BLINK_SEC:
                        blink_count += 1
                    if closure_dur > PROLONGED_CLOSURE_SEC:
                        prolonged_closure_total_sec += closure_dur
                    in_closure = False

        # Handle ongoing closure at end of window
        if in_closure and len(det_frames) > 0:
            closure_dur = det_frames[-1]["timestamp_sec"] - closure_start_ts
            if closure_dur > PROLONGED_CLOSURE_SEC:
                prolonged_closure_total_sec += closure_dur

        duration_min = max(self.window_duration_sec / 60.0, 1e-4)
        blink_rate = float(blink_count / duration_min)
        prolonged_closure_ratio = float(min(prolonged_closure_total_sec / self.window_duration_sec, 1.0))

        # --- GAZE ---
        center_frames = sum(1 for g in gaze_offsets if g < 0.25)
        gaze_center_ratio = float(center_frames / max(len(det_frames), 1))
        away_ratio = 1.0 - gaze_center_ratio
        gaze_away_duration = float(away_ratio * self.window_duration_sec)

        # --- HEAD POSE (already corrected at frame level by _estimate_head_pose) ---
        yaw_mean = float(np.mean(yaws))
        pitch_mean = float(np.mean(pitches))
        roll_mean = float(np.mean(rolls))
        pose_std = (np.std(yaws) + np.std(pitches) + np.std(rolls)) / 3.0
        head_stability = float(np.clip(1.0 - (pose_std / 30.0), 0.0, 1.0))

        # --- MOUTH OPEN RATIO ---
        mouth_open = sum(1 for m in mars if m > 0.50)
        mouth_open_ratio = float(mouth_open / max(len(det_frames), 1))

        # --- YAWN FREQUENCY: Sustained-event detection ---
        # A yawn requires MAR >= 0.60 sustained for 1.5-8.0s, with debounce.
        MAR_YAWN_THRESHOLD = 0.60
        MIN_YAWN_SEC = 1.5
        MAX_YAWN_SEC = 8.0
        YAWN_DEBOUNCE_SEC = 2.0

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

        yawn_freq = float(yawn_count / duration_min)
        return {
            "mean_ear": round(mean_ear, 4),
            "ear_variance": round(ear_variance, 6),
            "blink_rate": round(blink_rate, 2),
            "prolonged_closure_ratio": round(prolonged_closure_ratio, 4),
            "gaze_center_ratio": round(gaze_center_ratio, 4),
            "gaze_away_duration_sec": round(gaze_away_duration, 2),
            "head_yaw_mean": round(yaw_mean, 2),
            "head_pitch_mean": round(pitch_mean, 2),
            "head_roll_mean": round(roll_mean, 2),
            "head_stability_score": round(head_stability, 4),
            "mouth_open_ratio": round(mouth_open_ratio, 4),
            "yawn_frequency_cpm": round(yawn_freq, 2),
            "face_presence_ratio": round(face_presence, 4)
        }


def _process_video_task(args: Tuple[str, Dict[str, Any], int, float, float, str]) -> Tuple[str, str, Dict[str, Any], List[Dict[str, Any]], float]:
    """Top-level worker function for multiprocessing video processing."""
    video_path, label_info, fps_target, window_sec, step_sec, model_path = args
    filename = os.path.basename(video_path)
    base_id = os.path.splitext(filename)[0]
    subject_id = base_id[:6] if len(base_id) >= 6 and base_id[:6].isdigit() else os.path.basename(os.path.dirname(video_path))

    t0 = time.time()
    try:
        extractor = MediaPipeFeatureExtractor(model_path=model_path)
        import cv2

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            elapsed = round(time.time() - t0, 2)
            return filename, subject_id, label_info, [], elapsed

        video_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        frame_interval = max(int(round(video_fps / fps_target)), 1)

        aggregator = TemporalFeatureAggregator(window_duration_sec=window_sec)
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
                if current_time_sec - last_window_time >= step_sec and current_time_sec >= window_sec - 0.5:
                    w_feats = aggregator.compute_features()
                    row = {
                        "source_dataset": "DAiSEE",
                        "source_subject_id": str(subject_id),
                        "source_clip_id": filename,
                        "timestamp_sec": round(current_time_sec, 2),
                        "window_id": f"{base_id}_w{window_idx:03d}",
                        "daisee_engagement_score": label_info.get("daisee_engagement_score", 2),
                        "label": label_info.get("label", "ENGAGED"),
                        "mean_ear": w_feats["mean_ear"],
                        "ear_variance": w_feats["ear_variance"],
                        "blink_rate": w_feats["blink_rate"],
                        "prolonged_closure_ratio": w_feats["prolonged_closure_ratio"],
                        "gaze_center_ratio": w_feats["gaze_center_ratio"],
                        "gaze_away_duration_sec": w_feats["gaze_away_duration_sec"],
                        "head_yaw_mean": w_feats["head_yaw_mean"],
                        "head_pitch_mean": w_feats["head_pitch_mean"],
                        "head_roll_mean": w_feats["head_roll_mean"],
                        "head_stability_score": w_feats["head_stability_score"],
                        "mouth_open_ratio": w_feats["mouth_open_ratio"],
                        "yawn_frequency_cpm": w_feats["yawn_frequency_cpm"],
                        "face_presence_ratio": w_feats["face_presence_ratio"],
                        "interaction_rate_cpm": np.nan,
                        "video_active_ratio": np.nan,
                        "recent_quiz_score": np.nan,
                        "time_since_interaction_sec": np.nan
                    }
                    windows.append(row)
                    last_window_time = current_time_sec
                    window_idx += 1
            frame_idx += 1

        if not windows and len(aggregator.frames) > 0:
            w_feats = aggregator.compute_features()
            row = {
                "source_dataset": "DAiSEE",
                "source_subject_id": str(subject_id),
                "source_clip_id": filename,
                "timestamp_sec": round(current_time_sec, 2),
                "window_id": f"{base_id}_w{window_idx:03d}",
                "daisee_engagement_score": label_info.get("daisee_engagement_score", 2),
                "label": label_info.get("label", "ENGAGED"),
                "mean_ear": w_feats["mean_ear"],
                "ear_variance": w_feats["ear_variance"],
                "blink_rate": w_feats["blink_rate"],
                "prolonged_closure_ratio": w_feats["prolonged_closure_ratio"],
                "gaze_center_ratio": w_feats["gaze_center_ratio"],
                "gaze_away_duration_sec": w_feats["gaze_away_duration_sec"],
                "head_yaw_mean": w_feats["head_yaw_mean"],
                "head_pitch_mean": w_feats["head_pitch_mean"],
                "head_roll_mean": w_feats["head_roll_mean"],
                "head_stability_score": w_feats["head_stability_score"],
                "mouth_open_ratio": w_feats["mouth_open_ratio"],
                "yawn_frequency_cpm": w_feats["yawn_frequency_cpm"],
                "face_presence_ratio": w_feats["face_presence_ratio"],
                "interaction_rate_cpm": np.nan,
                "video_active_ratio": np.nan,
                "recent_quiz_score": np.nan,
                "time_since_interaction_sec": np.nan
            }
            windows.append(row)

        cap.release()
        elapsed = round(time.time() - t0, 2)
        return filename, subject_id, label_info, windows, elapsed
    except Exception as e:
        elapsed = round(time.time() - t0, 2)
        print(f"[Error Worker] {filename}: {e}")
        return filename, subject_id, label_info, [], elapsed


class DAiSEEFeatureExtractor:
    """
    Orchestrates batch video reading, MediaPipe facial landmark feature extraction,
    temporal aggregation, multi-core worker execution, and checkpointed CSV persistence.
    """

    def __init__(
        self,
        raw_daisee_dir: str,
        output_dir: str = "EduFlow_ML/daisee_features",
        fps_target: int = 15,
        window_sec: float = 10.0,
        step_sec: float = 5.0,
        save_batch_size: int = 50,
        num_workers: int = 8,
        model_path: Optional[str] = None
    ):
        self.raw_daisee_dir = raw_daisee_dir
        self.output_dir = output_dir
        self.fps_target = fps_target
        self.window_sec = window_sec
        self.step_sec = step_sec
        self.save_batch_size = save_batch_size
        self.num_workers = num_workers

        os.makedirs(self.output_dir, exist_ok=True)
        self.manifest_path = os.path.join(self.output_dir, "processing_manifest.csv")

        self.extractor = MediaPipeFeatureExtractor(model_path=model_path)
        self._extractor = self.extractor

    def load_labels(self) -> Dict[str, Dict[str, Any]]:
        label_files = glob.glob(os.path.join(self.raw_daisee_dir, "**", "*Labels.csv"), recursive=True) + \
                      glob.glob(os.path.join(self.raw_daisee_dir, "**", "labels.csv"), recursive=True)

        if not label_files:
            print(f"[DAiSEEFeatureExtractor] Warning: No DAiSEE label CSV files found under {self.raw_daisee_dir}. Using default engagement score (2/ENGAGED).")
            return {}

        labels_dict = {}
        for lf in label_files:
            try:
                df = pd.read_csv(lf)
                df.columns = [c.strip() for c in df.columns]
                clip_col = [c for c in ["ClipID", "clip_id", "ID", "Clip"] if c in df.columns]
                if not clip_col:
                    continue
                col_name = clip_col[0]

                for _, row in df.iterrows():
                    clip_name = str(row[col_name]).strip()
                    eng = int(row.get("Engagement", 2))
                    boredom = int(row.get("Boredom", 0))
                    confusion = int(row.get("Confusion", 0))
                    frustration = int(row.get("Frustration", 0))

                    base_key = os.path.splitext(clip_name)[0]
                    mapped_label = DAISEE_ENGAGEMENT_MAP.get(eng, "ENGAGED")

                    info = {
                        "clip_id": clip_name,
                        "base_id": base_key,
                        "daisee_engagement_score": eng,
                        "daisee_boredom_score": boredom,
                        "daisee_confusion_score": confusion,
                        "daisee_frustration_score": frustration,
                        "label": mapped_label
                    }
                    labels_dict[clip_name] = info
                    labels_dict[base_key] = info
            except Exception as e:
                print(f"[DAiSEEFeatureExtractor] Warning reading {lf}: {e}")

        print(f"[DAiSEEFeatureExtractor] Loaded annotations for {len(labels_dict)} clips/variants.")
        return labels_dict

    def load_or_create_manifest(self) -> pd.DataFrame:
        if os.path.exists(self.manifest_path):
            manifest_df = pd.read_csv(self.manifest_path)
            print(f"[DAiSEEFeatureExtractor] Resuming from manifest ({len(manifest_df)} clips already recorded).")
            return manifest_df
        else:
            manifest_df = pd.DataFrame(columns=[
                "source_clip_id", "source_subject_id", "status", "windows_extracted",
                "daisee_engagement_score", "label", "processing_time_sec", "timestamp"
            ])
            manifest_df.to_csv(self.manifest_path, index=False)
            return manifest_df

    def process_single_video(
        self,
        video_path: str,
        label_info: Dict[str, Any]
    ) -> List[Dict[str, Any]]:
        task_args = (video_path, label_info, self.fps_target, self.window_sec, self.step_sec, self.extractor.model_path)
        _, _, _, windows, _ = _process_video_task(task_args)
        return windows

    def run_extraction(self, limit_videos: Optional[int] = None) -> pd.DataFrame:
        print("\n" + "=" * 70)
        print("STARTING DAiSEE MULTIMODAL FEATURE EXTRACTION")
        print("=" * 70)

        all_videos = glob.glob(os.path.join(self.raw_daisee_dir, "**", "*.mp4"), recursive=True) + \
                     glob.glob(os.path.join(self.raw_daisee_dir, "**", "*.avi"), recursive=True) + \
                     glob.glob(os.path.join(self.raw_daisee_dir, "**", "*.webm"), recursive=True)

        if not all_videos:
            raise FileNotFoundError(f"No video files found under {self.raw_daisee_dir}")

        total_videos = len(all_videos)
        if limit_videos:
            all_videos = all_videos[:limit_videos]
            print(f"[DAiSEEFeatureExtractor] Running in TEST mode: limited to {len(all_videos)} of {total_videos} videos.")
        else:
            print(f"[DAiSEEFeatureExtractor] Total videos to process: {total_videos}")

        labels_dict = self.load_labels()
        manifest_df = self.load_or_create_manifest()
        processed_set = set(manifest_df["source_clip_id"].dropna().tolist()) if not manifest_df.empty else set()

        unprocessed_videos = []
        for v_path in all_videos:
            filename = os.path.basename(v_path)
            base_name = os.path.splitext(filename)[0]
            if filename not in processed_set and base_name not in processed_set:
                unprocessed_videos.append(v_path)

        skipped_count = len(all_videos) - len(unprocessed_videos)
        print(f"[DAiSEEFeatureExtractor] Unprocessed clips remaining: {len(unprocessed_videos)} (Skipped: {skipped_count})")

        if not unprocessed_videos:
            print("[DAiSEEFeatureExtractor] All videos already processed according to manifest!")
            return self.merge_and_validate_features()

        part_idx = len(glob.glob(os.path.join(self.output_dir, "features_part_*.csv"))) + 1
        current_batch_rows: List[Dict[str, Any]] = []
        manifest_entries: List[Dict[str, Any]] = []

        start_time = time.time()
        successful_count = 0
        failed_count = 0

        tasks = []
        for v_path in unprocessed_videos:
            filename = os.path.basename(v_path)
            base_name = os.path.splitext(filename)[0]
            label_info = labels_dict.get(filename) or labels_dict.get(base_name) or {
                "daisee_engagement_score": 2,
                "label": "ENGAGED"
            }
            tasks.append((v_path, label_info, self.fps_target, self.window_sec, self.step_sec, self.extractor.model_path))

        print(f"[DAiSEEFeatureExtractor] Processing videos with num_workers={self.num_workers}...")

        def _handle_task_result(idx, res, task):
            nonlocal successful_count, failed_count, part_idx, current_batch_rows, manifest_entries
            try:
                filename, subject_id, label_info, windows, elapsed = res
                base_name = os.path.splitext(filename)[0]

                if windows:
                    current_batch_rows.extend(windows)
                    successful_count += 1
                    status = "SUCCESS"
                else:
                    failed_count += 1
                    status = "NO_FACES_DETECTED"

                manifest_entries.append({
                    "source_clip_id": filename,
                    "source_subject_id": windows[0]["source_subject_id"] if windows else base_name[:6],
                    "status": status,
                    "windows_extracted": len(windows),
                    "daisee_engagement_score": label_info.get("daisee_engagement_score", 2),
                    "label": label_info.get("label", "ENGAGED"),
                    "processing_time_sec": elapsed,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })
            except Exception as e:
                filename = os.path.basename(task[0])
                base_name = os.path.splitext(filename)[0]
                label_info = task[1]
                failed_count += 1
                print(f"[Error] Execution error on {filename}: {e}")
                manifest_entries.append({
                    "source_clip_id": filename,
                    "source_subject_id": base_name[:6],
                    "status": f"ERROR: {str(e)[:50]}",
                    "windows_extracted": 0,
                    "daisee_engagement_score": label_info.get("daisee_engagement_score", 2),
                    "label": label_info.get("label", "ENGAGED"),
                    "processing_time_sec": 0.0,
                    "timestamp": datetime.now(timezone.utc).isoformat()
                })

            if len(manifest_entries) >= self.save_batch_size:
                self._save_batch_checkpoint(part_idx, current_batch_rows, manifest_entries)
                part_idx += 1
                current_batch_rows = []
                manifest_entries = []

            processed_total = idx + 1
            if processed_total % max(1, len(unprocessed_videos) // 20) == 0 or processed_total == len(unprocessed_videos):
                pct = processed_total / len(unprocessed_videos) * 100.0
                rate = (time.time() - start_time) / max(processed_total, 1)
                eta_sec = int((len(unprocessed_videos) - processed_total) * rate)
                print(
                    f"Progress: [{processed_total}/{len(unprocessed_videos)}] ({pct:.1f}%) | "
                    f"Success: {successful_count} | Failed: {failed_count} | "
                    f"Skipped: {skipped_count} | ETA: {eta_sec // 60}m {eta_sec % 60}s"
                )

        if self.num_workers <= 1:
            for idx, task in enumerate(tasks):
                res = _process_video_task(task)
                _handle_task_result(idx, res, task)
        else:
            with concurrent.futures.ProcessPoolExecutor(max_workers=min(self.num_workers, len(tasks))) as executor:
                future_to_task = {executor.submit(_process_video_task, task): task for task in tasks}
                for idx, future in enumerate(concurrent.futures.as_completed(future_to_task)):
                    task = future_to_task[future]
                    try:
                        res = future.result()
                        _handle_task_result(idx, res, task)
                    except Exception as e:
                        _handle_task_result(idx, (os.path.basename(task[0]), os.path.basename(task[0])[:6], task[1], [], 0.0), task)

        if manifest_entries:
            self._save_batch_checkpoint(part_idx, current_batch_rows, manifest_entries)

        final_df = self.merge_and_validate_features()
        return final_df

    def _save_batch(self, part_idx: int, batch_rows: List[Dict[str, Any]], manifest_entries: List[Dict[str, Any]]):
        return self._save_batch_checkpoint(part_idx, batch_rows, manifest_entries)

    def _save_batch_checkpoint(
        self,
        part_idx: int,
        batch_rows: List[Dict[str, Any]],
        manifest_entries: List[Dict[str, Any]]
    ):
        if batch_rows:
            part_path = os.path.join(self.output_dir, f"features_part_{part_idx:03d}.csv")
            pd.DataFrame(batch_rows).to_csv(part_path, index=False)
            print(f"[Checkpoint] Saved {len(batch_rows)} windows -> {part_path}")

        if manifest_entries:
            new_manifest_df = pd.DataFrame(manifest_entries)
            if os.path.exists(self.manifest_path):
                new_manifest_df.to_csv(self.manifest_path, mode="a", header=False, index=False)
            else:
                new_manifest_df.to_csv(self.manifest_path, index=False)

    def merge_and_validate(self) -> pd.DataFrame:
        return self.merge_and_validate_features()

    def merge_and_validate_features(self) -> pd.DataFrame:
        print("\n" + "=" * 70)
        print("MERGING & VALIDATING EXTRACTED DAiSEE FEATURES")
        print("=" * 70)

        part_files = glob.glob(os.path.join(self.output_dir, "features_part_*.csv"))
        if not part_files:
            print("[Warning] No feature part files found to merge.")
            return pd.DataFrame()

        dfs = [pd.read_csv(pf) for pf in sorted(part_files)]
        merged_df = pd.concat(dfs, ignore_index=True)

        final_csv_path = os.path.join(self.output_dir, "daisee_visual_features.csv")
        merged_df.to_csv(final_csv_path, index=False)
        print(f"[Merged] Saved complete feature matrix ({len(merged_df)} windows) -> {final_csv_path}")

        nan_visuals = merged_df[VISUAL_FEATURE_NAMES].isna().sum()
        infs = np.isinf(merged_df[VISUAL_FEATURE_NAMES].values).sum()

        unique_subjects = merged_df["source_subject_id"].nunique()
        class_counts = merged_df["label"].value_counts().to_dict()

        print("\nDATASET EXTRACTION VALIDATION REPORT:")
        print(f"  • Total Extracted Windows: {len(merged_df)}")
        print(f"  • Unique Subjects:         {unique_subjects}")
        print(f"  • Visual Features with NaN: {dict(nan_visuals[nan_visuals > 0])}")
        print(f"  • Infinite Values:         {infs}")
        print(f"  • Label Distribution:      {class_counts}")
        print(f"  • Telemetry Features:      Explicitly marked NaN (Visual-Only Dataset)")
        print("=" * 70)

        return merged_df


def main():
    parser = argparse.ArgumentParser(description="DAiSEE Feature Extraction Pipeline")
    parser.add_argument("--raw-dir", type=str, default="ml/data/raw/daisee/DAiSEE", help="Path to raw DAiSEE dataset")
    parser.add_argument("--output-dir", type=str, default="ml/data/processed/daisee_features", help="Output directory")
    parser.add_argument("--limit", type=int, default=None, help="Limit number of videos (for testing)")
    parser.add_argument("--workers", type=int, default=8, help="Number of worker processes")
    args = parser.parse_args()

    extractor = DAiSEEFeatureExtractor(
        raw_daisee_dir=args.raw_dir,
        output_dir=args.output_dir,
        num_workers=args.workers
    )
    extractor.run_extraction(limit_videos=args.limit)


if __name__ == "__main__":
    main()
