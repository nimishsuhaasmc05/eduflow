"""
MediaPipe Landmark-Based Feature Extractor for EduFlow.
Processes video frames or image arrays to extract real-time frame-level geometric features:
EAR (Eye Aspect Ratio), MAR (Mouth Aspect Ratio), Gaze Vector, Head Pose (Yaw, Pitch, Roll),
and Face Presence indicators.

Zero raw pixel data is retained or transmitted to the backend.
"""

import math
import numpy as np
from typing import Dict, Any, Optional, List, Tuple

# Key 3D facial landmark indices in MediaPipe Face Mesh (468/478 landmarks)
LEFT_EYE_INDICES = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_INDICES = [362, 385, 387, 263, 373, 380]
LEFT_IRIS_CENTER = 468
RIGHT_IRIS_CENTER = 473
MOUTH_INNER_LIP_INDICES = [13, 14, 82, 87, 312, 317, 61, 291]
HEAD_POSE_LANDMARKS = [1, 199, 33, 263, 61, 291] # Nose, Chin, Left Eye, Right Eye, Left Mouth, Right Mouth


class MediaPipeFeatureExtractor:
    """
    Extracts frame-level numerical behavioral features from MediaPipe FaceMesh landmarks.
    """

    def __init__(self, static_image_mode: bool = False, max_num_faces: int = 1, min_detection_confidence: float = 0.5):
        self.static_image_mode = static_image_mode
        self.max_num_faces = max_num_faces
        self.min_detection_confidence = min_detection_confidence
        self._mp_face_mesh = None
        self._face_mesh = None

    def _init_mediapipe(self):
        if self._face_mesh is None:
            try:
                import mediapipe as mp
                if hasattr(mp, "solutions") and hasattr(mp.solutions, "face_mesh"):
                    self._mp_face_mesh = mp.solutions.face_mesh
                    self._face_mesh = self._mp_face_mesh.FaceMesh(
                        static_image_mode=self.static_image_mode,
                        max_num_faces=self.max_num_faces,
                        refine_landmarks=True,
                        min_detection_confidence=self.min_detection_confidence,
                        min_tracking_confidence=0.5
                    )
            except Exception as e:
                self._face_mesh = None


    @staticmethod
    def _dist_2d(p1: Any, p2: Any) -> float:
        """Euclidean distance between two landmarks (2D or 3D)."""
        x1 = getattr(p1, 'x', p1[0] if isinstance(p1, (list, tuple, np.ndarray)) else 0.0)
        y1 = getattr(p1, 'y', p1[1] if isinstance(p1, (list, tuple, np.ndarray)) else 0.0)
        x2 = getattr(p2, 'x', p2[0] if isinstance(p2, (list, tuple, np.ndarray)) else 0.0)
        y2 = getattr(p2, 'y', p2[1] if isinstance(p2, (list, tuple, np.ndarray)) else 0.0)
        return math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2)

    @classmethod
    def calculate_ear(cls, landmarks: Any, eye_indices: List[int]) -> float:
        """
        Calculates Eye Aspect Ratio (EAR) from 6 standard eye landmarks.
        EAR = (||p2 - p6|| + ||p3 - p5||) / (2 * ||p1 - p4||)
        """
        try:
            p1 = landmarks[eye_indices[0]]
            p2 = landmarks[eye_indices[1]]
            p3 = landmarks[eye_indices[2]]
            p4 = landmarks[eye_indices[3]]
            p5 = landmarks[eye_indices[4]]
            p6 = landmarks[eye_indices[5]]

            v1 = cls._dist_2d(p2, p6)
            v2 = cls._dist_2d(p3, p5)
            h = cls._dist_2d(p1, p4)

            if h <= 1e-6:
                return 0.0
            ear = (v1 + v2) / (2.0 * h)
            return float(np.clip(ear, 0.0, 1.0))
        except (IndexError, TypeError, KeyError):
            return 0.0

    @classmethod
    def calculate_mar(cls, landmarks: Any) -> float:
        """
        Calculates Mouth Aspect Ratio (MAR) from inner lip landmarks.
        MAR = (||p13 - p14|| + ||p82 - p87|| + ||p312 - p317||) / (2 * ||p61 - p291||)
        """
        try:
            p13, p14 = landmarks[13], landmarks[14]
            p82, p87 = landmarks[82], landmarks[87]
            p312, p317 = landmarks[312], landmarks[317]
            p61, p291 = landmarks[61], landmarks[291]

            v1 = cls._dist_2d(p13, p14)
            v2 = cls._dist_2d(p82, p87)
            v3 = cls._dist_2d(p312, p317)
            h = cls._dist_2d(p61, p291)

            if h <= 1e-6:
                return 0.0
            mar = (v1 + v2 + v3) / (2.0 * h)
            return float(np.clip(mar, 0.0, 2.0))
        except (IndexError, TypeError, KeyError):
            return 0.0

    @classmethod
    def estimate_gaze(cls, landmarks: Any) -> Tuple[str, float, float]:
        """
        Estimates horizontal/vertical gaze offsets and direction.
        Returns: (direction, offset_x, offset_y)
        """
        try:
            # Check for iris landmark 468 (left iris center)
            if len(landmarks) > 468:
                left_iris = landmarks[468]
                left_inner = landmarks[133]
                left_outer = landmarks[33]

                eye_width = cls._dist_2d(left_outer, left_inner)
                if eye_width > 1e-5:
                    iris_x = getattr(left_iris, 'x', left_iris[0])
                    outer_x = getattr(left_outer, 'x', left_outer[0])
                    ratio_x = (iris_x - outer_x) / eye_width

                    offset_x = (ratio_x - 0.5) * 2.0  # -1.0 (left) to +1.0 (right)
                    offset_y = 0.0

                    if offset_x < -0.35:
                        direction = "LEFT"
                    elif offset_x > 0.35:
                        direction = "RIGHT"
                    else:
                        direction = "CENTER"
                    return direction, float(offset_x), float(offset_y)

            # Fallback: estimate from eye center vs nose
            nose = landmarks[1]
            left_eye = landmarks[33]
            right_eye = landmarks[263]
            mid_x = (getattr(left_eye, 'x', left_eye[0]) + getattr(right_eye, 'x', right_eye[0])) / 2.0
            nose_x = getattr(nose, 'x', nose[0])
            diff = (nose_x - mid_x) * 10.0

            if diff < -0.4:
                return "LEFT", float(diff), 0.0
            elif diff > 0.4:
                return "RIGHT", float(diff), 0.0
            return "CENTER", float(diff), 0.0
        except (IndexError, TypeError, KeyError):
            return "UNKNOWN", 0.0, 0.0

    @classmethod
    def estimate_head_pose(cls, landmarks: Any) -> Tuple[float, float, float]:
        """
        Estimates Euler angles: Yaw, Pitch, Roll in degrees.
        """
        try:
            nose = landmarks[1]
            chin = landmarks[199]
            left_eye = landmarks[33]
            right_eye = landmarks[263]

            nx = getattr(nose, 'x', nose[0])
            ny = getattr(nose, 'y', nose[0])
            nz = getattr(nose, 'z', 0.0) if hasattr(nose, 'z') else (nose[2] if len(nose) > 2 else 0.0)

            lex = getattr(left_eye, 'x', left_eye[0])
            ley = getattr(left_eye, 'y', left_eye[1])
            rex = getattr(right_eye, 'x', right_eye[0])
            rey = getattr(right_eye, 'y', right_eye[1])

            cx = getattr(chin, 'x', chin[0])
            cy = getattr(chin, 'y', chin[1])

            # Roll: angle between left and right eyes
            roll = math.degrees(math.atan2(rey - ley, rex - lex))

            # Yaw: horizontal displacement of nose relative to eye midpoint
            mid_eye_x = (lex + rex) / 2.0
            eye_dist = cls._dist_2d(left_eye, right_eye)
            if eye_dist > 1e-5:
                yaw = math.degrees(math.asin(np.clip((nx - mid_eye_x) / (eye_dist * 0.6), -1.0, 1.0)))
            else:
                yaw = 0.0

            # Pitch: vertical displacement of nose relative to eye-chin line
            mid_eye_y = (ley + rey) / 2.0
            face_height = cls._dist_2d((mid_eye_x, mid_eye_y), (cx, cy))
            if face_height > 1e-5:
                pitch = math.degrees(math.asin(np.clip((ny - mid_eye_y) / (face_height * 0.6) - 0.5, -1.0, 1.0)))
            else:
                pitch = 0.0

            return float(np.clip(yaw, -90.0, 90.0)), float(np.clip(pitch, -90.0, 90.0)), float(np.clip(roll, -90.0, 90.0))
        except (IndexError, TypeError, KeyError):
            return 0.0, 0.0, 0.0

    def extract_from_landmarks(self, landmarks: Any, timestamp_sec: float = 0.0) -> Dict[str, Any]:
        """
        Extracts frame-level features directly from precomputed 3D landmark coordinates.
        """
        if landmarks is None or len(landmarks) < 68:
            return {
                "face_detected": False,
                "timestamp_sec": timestamp_sec,
                "left_ear": 0.0,
                "right_ear": 0.0,
                "mean_ear": 0.0,
                "is_eye_closed": False,
                "mouth_mar": 0.0,
                "is_mouth_open": False,
                "gaze_direction": "UNKNOWN",
                "gaze_offset_x": 0.0,
                "gaze_offset_y": 0.0,
                "head_yaw": 0.0,
                "head_pitch": 0.0,
                "head_roll": 0.0
            }

        left_ear = self.calculate_ear(landmarks, LEFT_EYE_INDICES)
        right_ear = self.calculate_ear(landmarks, RIGHT_EYE_INDICES)
        mean_ear = (left_ear + right_ear) / 2.0

        mar = self.calculate_mar(landmarks)
        gaze_dir, gaze_x, gaze_y = self.estimate_gaze(landmarks)
        yaw, pitch, roll = self.estimate_head_pose(landmarks)

        return {
            "face_detected": True,
            "timestamp_sec": timestamp_sec,
            "left_ear": left_ear,
            "right_ear": right_ear,
            "mean_ear": mean_ear,
            "is_eye_closed": mean_ear < 0.20,
            "mouth_mar": mar,
            "is_mouth_open": mar >= 0.40,
            "gaze_direction": gaze_dir,
            "gaze_offset_x": gaze_x,
            "gaze_offset_y": gaze_y,
            "head_yaw": yaw,
            "head_pitch": pitch,
            "head_roll": roll
        }

    def extract_from_frame(self, frame_bgr: np.ndarray, timestamp_sec: float = 0.0) -> Dict[str, Any]:
        """
        Processes a raw BGR image array using MediaPipe Face Mesh, extracts features,
        and immediately releases raw image memory.
        """
        self._init_mediapipe()
        if self._face_mesh is None or frame_bgr is None:
            return self.extract_from_landmarks(None, timestamp_sec)

        try:
            import cv2
            rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
            results = self._face_mesh.process(rgb)
            del rgb # Immediate disposal

            if results.multi_face_landmarks:
                landmarks = results.multi_face_landmarks[0].landmark
                return self.extract_from_landmarks(landmarks, timestamp_sec)
            else:
                return self.extract_from_landmarks(None, timestamp_sec)
        except Exception:
            return self.extract_from_landmarks(None, timestamp_sec)
