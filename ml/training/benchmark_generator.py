"""
Synthetic Benchmark Generator for Development & CI/CD Pipeline Verification.
Generates controlled, reproducible synthetic feature distributions for the 8 learner states
to verify ML pipeline mechanics and integration tests.

IMPORTANT:
This module is for development, unit testing, and continuous integration ONLY.
It must NEVER be claimed or presented as real-world empirical model evaluation.
"""

import numpy as np
import pandas as pd
from typing import Dict, Any

from ml.feature_schema import FEATURE_NAMES, LABEL_NAMES, LABEL_TO_ID


def generate_benchmark_dataset(
    samples_per_class: int = 800,
    num_subjects: int = 40,
    random_seed: int = 42
) -> pd.DataFrame:
    """
    Generates a deterministic synthetic benchmark dataset with realistic subject assignments
    for pipeline verification.
    """
    np.random.seed(random_seed)
    rows = []

    subjects_pool = [f"synth_sub_{i:03d}" for i in range(num_subjects)]

    for label in LABEL_NAMES:
        for i in range(samples_per_class):
            subject_id = subjects_pool[(i + LABEL_TO_ID[label] * 5) % num_subjects]

            if label == "FOCUSED":
                mean_ear = np.random.uniform(0.24, 0.34)
                ear_var = np.random.uniform(0.0002, 0.004)
                blink_rate = np.random.normal(16.0, 4.0)
                prolonged_closure = np.random.uniform(0.0, 0.02)
                gaze_center = np.random.uniform(0.80, 0.99)
                gaze_away_dur = np.random.uniform(0.0, 2.0)
                head_yaw = np.random.normal(0.0, 5.0)
                head_pitch = np.random.normal(0.0, 4.0)
                head_roll = np.random.normal(0.0, 3.0)
                head_stability = np.random.uniform(0.80, 0.99)
                mouth_open = np.random.uniform(0.0, 0.10)
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.92, 1.0)
                interaction_rate = np.random.uniform(2.0, 15.0)
                video_active = np.random.uniform(0.70, 1.0)
                recent_quiz = np.random.uniform(0.65, 1.0)
                time_since_inter = np.random.uniform(1.0, 35.0)

            elif label == "ENGAGED":
                mean_ear = np.random.uniform(0.24, 0.34)
                ear_var = np.random.uniform(0.0005, 0.005)
                blink_rate = np.random.normal(18.0, 5.0)
                prolonged_closure = np.random.uniform(0.0, 0.03)
                gaze_center = np.random.uniform(0.70, 0.92)
                gaze_away_dur = np.random.uniform(0.5, 3.5)
                head_yaw = np.random.normal(0.0, 8.0)
                head_pitch = np.random.normal(0.0, 6.0)
                head_roll = np.random.normal(0.0, 4.0)
                head_stability = np.random.uniform(0.70, 0.92)
                mouth_open = np.random.uniform(0.02, 0.20)
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.90, 1.0)
                interaction_rate = np.random.uniform(8.0, 35.0)
                video_active = np.random.uniform(0.70, 1.0)
                recent_quiz = np.random.uniform(0.60, 0.95)
                time_since_inter = np.random.uniform(0.5, 25.0)

            elif label == "LOW_ENGAGEMENT":
                mean_ear = np.random.uniform(0.14, 0.22)
                ear_var = np.random.uniform(0.002, 0.008)
                blink_rate = np.random.normal(28.0, 7.0)
                prolonged_closure = np.random.uniform(0.08, 0.40)
                gaze_center = np.random.uniform(0.25, 0.60)
                gaze_away_dur = np.random.uniform(4.0, 10.0)
                head_yaw = np.random.normal(12.0, 8.0)
                head_pitch = np.random.normal(-12.0, 6.0)
                head_roll = np.random.normal(6.0, 4.0)
                head_stability = np.random.uniform(0.35, 0.65)
                mouth_open = np.random.uniform(0.15, 0.60)
                yawn_freq = np.random.choice([0.0, 1.0, 2.0], p=[0.3, 0.4, 0.3])
                face_presence = np.random.uniform(0.85, 1.0)
                interaction_rate = np.random.uniform(0.0, 1.5)
                video_active = np.random.uniform(0.60, 1.0)
                recent_quiz = np.random.uniform(0.40, 0.80)
                time_since_inter = np.random.uniform(45.0, 180.0)

            elif label == "DISTRACTION":
                mean_ear = np.random.uniform(0.24, 0.34)
                ear_var = np.random.uniform(0.0005, 0.003)
                blink_rate = np.random.normal(15.0, 4.0)
                prolonged_closure = np.random.uniform(0.0, 0.02)
                gaze_center = np.random.uniform(0.05, 0.35)
                gaze_away_dur = np.random.uniform(7.0, 14.0)
                head_yaw = np.random.choice([-1, 1]) * np.random.uniform(22.0, 45.0)
                head_pitch = np.random.normal(0.0, 8.0)
                head_roll = np.random.normal(0.0, 5.0)
                head_stability = np.random.uniform(0.55, 0.85)
                mouth_open = np.random.uniform(0.0, 0.10)
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.80, 0.98)
                interaction_rate = np.random.uniform(0.0, 0.8)
                video_active = np.random.uniform(0.60, 1.0)
                recent_quiz = np.random.uniform(0.30, 0.80)
                time_since_inter = np.random.uniform(60.0, 240.0)

            elif label == "POSSIBLE_MIND_WANDERING":
                mean_ear = np.random.uniform(0.24, 0.32)
                ear_var = np.random.uniform(0.0001, 0.0008)
                blink_rate = np.random.uniform(4.0, 10.0)
                prolonged_closure = np.random.uniform(0.0, 0.01)
                gaze_center = np.random.uniform(0.40, 0.70)
                gaze_away_dur = np.random.uniform(4.5, 9.0)
                head_yaw = np.random.normal(2.0, 3.0)
                head_pitch = np.random.normal(0.0, 2.0)
                head_roll = np.random.normal(0.0, 2.0)
                head_stability = np.random.uniform(0.92, 0.99)
                mouth_open = np.random.uniform(0.0, 0.05)
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.95, 1.0)
                interaction_rate = 0.0
                video_active = np.random.uniform(0.85, 1.0)
                recent_quiz = np.random.uniform(0.40, 0.75)
                time_since_inter = np.random.uniform(75.0, 300.0)

            elif label == "NEEDS_SUPPORT":
                mean_ear = np.random.uniform(0.24, 0.34)
                ear_var = np.random.uniform(0.0005, 0.003)
                blink_rate = np.random.normal(17.0, 4.0)
                prolonged_closure = np.random.uniform(0.0, 0.02)
                gaze_center = np.random.uniform(0.80, 0.98)
                gaze_away_dur = np.random.uniform(0.0, 2.0)
                head_yaw = np.random.normal(0.0, 5.0)
                head_pitch = np.random.normal(0.0, 4.0)
                head_roll = np.random.normal(0.0, 3.0)
                head_stability = np.random.uniform(0.75, 0.95)
                mouth_open = np.random.uniform(0.0, 0.08)
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.92, 1.0)
                interaction_rate = np.random.uniform(2.0, 10.0)
                video_active = np.random.uniform(0.40, 0.90)
                recent_quiz = np.random.uniform(0.05, 0.45)
                time_since_inter = np.random.uniform(2.0, 30.0)

            elif label == "FACE_NOT_DETECTED":
                mean_ear = 0.0
                ear_var = 0.0
                blink_rate = 0.0
                prolonged_closure = 0.0
                gaze_center = 0.0
                gaze_away_dur = 15.0
                head_yaw = 0.0
                head_pitch = 0.0
                head_roll = 0.0
                head_stability = 0.0
                mouth_open = 0.0
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.0, 0.15)
                interaction_rate = np.random.uniform(0.0, 1.0)
                video_active = np.random.uniform(0.0, 1.0)
                recent_quiz = np.random.uniform(0.50, 1.0)
                time_since_inter = np.random.uniform(10.0, 120.0)

            elif label == "INACTIVE":
                mean_ear = np.random.uniform(0.15, 0.25)
                ear_var = 0.0
                blink_rate = 0.0
                prolonged_closure = np.random.uniform(0.30, 0.80)
                gaze_center = 0.0
                gaze_away_dur = 15.0
                head_yaw = 0.0
                head_pitch = 0.0
                head_roll = 0.0
                head_stability = 0.0
                mouth_open = 0.0
                yawn_freq = 0.0
                face_presence = np.random.uniform(0.0, 0.50)
                interaction_rate = 0.0
                video_active = 0.0
                recent_quiz = np.random.uniform(0.50, 1.0)
                time_since_inter = np.random.uniform(300.0, 1800.0)

            features = {
                "source_dataset": "synthetic_benchmark_v1",
                "source_subject_id": subject_id,
                "mean_ear": np.clip(mean_ear, 0.0, 1.0),
                "ear_variance": np.clip(ear_var, 0.0, 0.1),
                "blink_rate": np.clip(blink_rate, 0.0, 60.0),
                "prolonged_closure_ratio": np.clip(prolonged_closure, 0.0, 1.0),
                "gaze_center_ratio": np.clip(gaze_center, 0.0, 1.0),
                "gaze_away_duration_sec": np.clip(gaze_away_dur, 0.0, 60.0),
                "head_yaw_mean": np.clip(head_yaw, -90.0, 90.0),
                "head_pitch_mean": np.clip(head_pitch, -90.0, 90.0),
                "head_roll_mean": np.clip(head_roll, -90.0, 90.0),
                "head_stability_score": np.clip(head_stability, 0.0, 1.0),
                "mouth_open_ratio": np.clip(mouth_open, 0.0, 1.0),
                "yawn_frequency_cpm": np.clip(yawn_freq, 0.0, 10.0),
                "face_presence_ratio": np.clip(face_presence, 0.0, 1.0),
                "interaction_rate_cpm": np.clip(interaction_rate, 0.0, 120.0),
                "video_active_ratio": np.clip(video_active, 0.0, 1.0),
                "recent_quiz_score": np.clip(recent_quiz, 0.0, 1.0),
                "time_since_interaction_sec": np.clip(time_since_inter, 0.0, 3600.0),
                "label": label,
                "label_id": LABEL_TO_ID[label]
            }
            rows.append(features)

    df = pd.DataFrame(rows)
    return df
