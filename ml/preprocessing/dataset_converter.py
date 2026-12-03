"""
Dataset Converter, DAiSEE Adapter & Subject-Level Splitter for EduFlow ML Pipeline.
Processes raw research datasets placed in ml/data/raw/, extracts 17 temporal features,
maps labels conservatively, and validates dataset integrity before training.
"""

import os
import sys
import glob
import argparse
import numpy as np
import pandas as pd
from typing import List, Dict, Any, Tuple, Optional

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

from ml.feature_schema import FEATURE_NAMES, LABEL_NAMES, LABEL_TO_ID
from ml.preprocessing.media_pipe_extractor import MediaPipeFeatureExtractor
from ml.preprocessing.temporal_features import TemporalFeatureAggregator


class DatasetConverter:
    """
    Imports, validates, and normalizes public research datasets into EduFlow 17-feature tabular format.
    """

    # Supported DAiSEE Label Mappings (Grounded in Affective E-Learning Definitions)
    # DAiSEE rates affective states from 0 (Very Low) to 3 (Very High).
    DAISEE_ENGAGEMENT_MAP = {
        0: "LOW_ENGAGEMENT",   # Very Low Engagement
        1: "LOW_ENGAGEMENT",   # Low Engagement
        2: "ENGAGED",          # High Engagement
        3: "FOCUSED"           # Very High Engagement
    }

    DAISEE_DISTRACTION_MAP = {
        2: "DISTRACTION",      # High Distraction
        3: "DISTRACTION"       # Very High Distraction
    }

    YAWDD_MAP = {
        "normal": "FOCUSED",
        "talking": "ENGAGED",
        "yawning": "LOW_ENGAGEMENT"
    }

    def __init__(self, raw_dir: str = "ml/data/raw", processed_dir: str = "ml/data/processed"):
        self.raw_dir = raw_dir
        self.processed_dir = processed_dir
        os.makedirs(self.raw_dir, exist_ok=True)
        os.makedirs(self.processed_dir, exist_ok=True)

        self.extractor = MediaPipeFeatureExtractor()

    def discover_raw_datasets(self) -> List[Dict[str, Any]]:
        """
        Inspects ml/data/raw/ and returns available datasets, video files, or CSVs.
        """
        found = []
        if not os.path.exists(self.raw_dir):
            return found

        for entry in os.listdir(self.raw_dir):
            path = os.path.join(self.raw_dir, entry)
            if os.path.isdir(path):
                video_count = len(glob.glob(os.path.join(path, "**", "*.mp4"), recursive=True)) + \
                              len(glob.glob(os.path.join(path, "**", "*.avi"), recursive=True)) + \
                              len(glob.glob(os.path.join(path, "**", "*.webm"), recursive=True))
                csv_count = len(glob.glob(os.path.join(path, "**", "*.csv"), recursive=True))
                found.append({
                    "dataset_name": entry,
                    "path": path,
                    "video_count": video_count,
                    "csv_count": csv_count
                })
        return found

    def validate_daisee(self, daisee_dir: Optional[str] = None) -> Dict[str, Any]:
        """
        Validates the DAiSEE dataset structure in ml/data/raw/daisee/.
        Inspects annotation CSVs, counts video clips, extracts subjects, and reports label distributions.
        """
        target_dir = daisee_dir or os.path.join(self.raw_dir, "daisee")
        os.makedirs(target_dir, exist_ok=True)

        print("\n" + "=" * 70)
        print("DAiSEE DATASET VALIDATION REPORT (ml/data/raw/daisee/)")
        print("=" * 70)

        # 1. Search for Label Files
        label_candidates = [
            os.path.join(target_dir, "Labels", "AllLabels.csv"),
            os.path.join(target_dir, "Labels", "TrainLabels.csv"),
            os.path.join(target_dir, "AllLabels.csv"),
            os.path.join(target_dir, "labels.csv"),
            os.path.join(target_dir, "TrainLabels.csv")
        ]
        label_files = [f for f in label_candidates if os.path.exists(f)]
        if not label_files:
            label_files = glob.glob(os.path.join(target_dir, "**", "*.csv"), recursive=True)

        # 2. Search for Video Files
        video_files = glob.glob(os.path.join(target_dir, "**", "*.mp4"), recursive=True) + \
                      glob.glob(os.path.join(target_dir, "**", "*.avi"), recursive=True) + \
                      glob.glob(os.path.join(target_dir, "**", "*.webm"), recursive=True) + \
                      glob.glob(os.path.join(target_dir, "**", "*.mov"), recursive=True)

        # 3. Check if Dataset Exists
        if not video_files and not label_files:
            print("[STATUS] DAiSEE Dataset: NOT FOUND")
            print("\n" + "!" * 70)
            print("DAiSEE dataset files are not yet present in ml/data/raw/daisee/.")
            print("!" * 70)
            print("\nEXPECTED DIRECTORY STRUCTURE:")
            print("""
ml/data/raw/daisee/
|-- Labels/
|   |-- AllLabels.csv          (Contains: ClipID, Boredom, Engagement, Confusion, Frustration)
|   |-- TrainLabels.csv        (Optional split annotations)
|   |-- ValidationLabels.csv   (Optional)
|   \\-- TestLabels.csv         (Optional)
\\-- DataSet/                   (or Train/, Validation/, Test/ folders)
    |-- 110001/                (Subject ID folder)
    |   \\-- 1100010001/
    |       \\-- 1100010001.mp4 (or .avi)
    |-- 110002/
    |   \\-- 1100020001/
    |       \\-- 1100020001.mp4
    \\-- ...

OR SIMPLIFIED FLAT FORMAT:
ml/data/raw/daisee/
|-- AllLabels.csv
\\-- videos/
    |-- subject_01/
    |   \\-- clip_01.mp4
    \\-- subject_02/
        \\-- clip_02.mp4
""")
            print("=" * 70)
            return {
                "dataset_found": False,
                "video_count": 0,
                "subject_count": 0,
                "label_files": [],
                "ready_for_extraction": False
            }

        # 4. Parse Labels and Subject Metadata
        total_annotations = 0
        subject_set = set()
        label_dist = {"Engagement": {}, "Boredom": {}, "Confusion": {}, "Frustration": {}}
        mapped_states = {}

        for lf in label_files:
            try:
                df_labels = pd.read_csv(lf)
                total_annotations += len(df_labels)

                clip_col = None
                for col in ["ClipID", "clip_id", "video_id", "ID", "Clip"]:
                    if col in df_labels.columns:
                        clip_col = col
                        break

                if clip_col:
                    for val in df_labels[clip_col].dropna():
                        s_str = str(val).strip()
                        sub_id = s_str[:6] if len(s_str) >= 6 and s_str[:6].isdigit() else s_str.split("_")[0]
                        subject_set.add(sub_id)

                for dim in ["Engagement", "Boredom", "Confusion", "Frustration"]:
                    if dim in df_labels.columns:
                        counts = df_labels[dim].value_counts().to_dict()
                        for k, v in counts.items():
                            label_dist[dim][str(k)] = label_dist[dim].get(str(k), 0) + int(v)

                if "Engagement" in df_labels.columns:
                    for score, count in df_labels["Engagement"].value_counts().items():
                        try:
                            score_int = int(score)
                            mapped = self.DAISEE_ENGAGEMENT_MAP.get(score_int, "ENGAGED")
                            mapped_states[mapped] = mapped_states.get(mapped, 0) + int(count)
                        except ValueError:
                            pass

            except Exception as e:
                print(f"[Warning] Error reading label file {lf}: {e}")

        for vf in video_files:
            rel = os.path.relpath(vf, target_dir)
            parts = rel.split(os.sep)
            if len(parts) >= 2:
                subject_set.add(parts[0] if parts[0] not in ["DataSet", "Train", "Validation", "Test", "videos"] else parts[1])

        # 5. Check Video File Readability
        corrupt_files = []
        try:
            import cv2
            sample_videos = video_files[:20]
            for sv in sample_videos:
                cap = cv2.VideoCapture(sv)
                if not cap.isOpened():
                    corrupt_files.append(sv)
                else:
                    ret, _ = cap.read()
                    if not ret:
                        corrupt_files.append(sv)
                cap.release()
        except ImportError:
            pass

        # 6. Print Report Summary
        print(f"[STATUS] DAiSEE Dataset: FOUND")
        print(f"  * Label Files Found:    {len(label_files)} ({', '.join(os.path.basename(f) for f in label_files)})")
        print(f"  * Total Video Clips:    {len(video_files)}")
        print(f"  * Unique Subjects:      {len(subject_set)}")
        print(f"  * Total Annotations:    {total_annotations}")
        print(f"  * Unreadable Clips:     {len(corrupt_files)}")

        if mapped_states:
            print("\nSUPPORTED EDUFLOW LEARNER-STATE MAPPING (from DAiSEE Engagement ratings):")
            for state, count in sorted(mapped_states.items(), key=lambda x: x[1], reverse=True):
                print(f"  - {state:<18}: {count} clips")

        is_ready = len(video_files) > 0 and len(label_files) > 0 and len(corrupt_files) == 0
        print(f"\nReady for feature extraction: {'YES' if is_ready else 'NO (Requires both videos and label CSVs)'}")
        print("=" * 70)

        return {
            "dataset_found": True,
            "video_count": len(video_files),
            "subject_count": len(subject_set),
            "label_files": label_files,
            "corrupt_files": corrupt_files,
            "label_distribution": label_dist,
            "mapped_states": mapped_states,
            "ready_for_extraction": is_ready
        }

    def process_video_file(
        self,
        video_path: str,
        subject_id: str,
        label: str,
        dataset_name: str = "custom",
        fps_target: int = 15,
        window_sec: float = 10.0,
        step_sec: float = 5.0
    ) -> List[Dict[str, Any]]:
        try:
            import cv2
        except ImportError:
            print("[DatasetConverter] OpenCV required for video processing.")
            return []

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return []

        video_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        frame_interval = max(int(round(video_fps / fps_target)), 1)

        aggregator = TemporalFeatureAggregator(window_duration_sec=window_sec)
        frame_idx = 0
        current_time_sec = 0.0
        last_window_time = 0.0
        rows = []

        video_id = os.path.splitext(os.path.basename(video_path))[0]

        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break

            if frame_idx % frame_interval == 0:
                current_time_sec = frame_idx / video_fps
                features = self.extractor.extract_from_frame(frame, timestamp_sec=current_time_sec)
                aggregator.add_frame(features)

                if current_time_sec - last_window_time >= step_sec and current_time_sec >= window_sec:
                    window_features = aggregator.compute_features()
                    row = {
                        "source_dataset": dataset_name,
                        "source_subject_id": str(subject_id),
                        "source_video_id": str(video_id),
                        "source_label": label,
                        "label": label if label in LABEL_NAMES else "ENGAGED",
                        "label_id": LABEL_TO_ID.get(label, 1),
                        "timestamp_sec": current_time_sec,
                        **window_features
                    }
                    rows.append(row)
                    last_window_time = current_time_sec

            frame_idx += 1

        cap.release()
        return rows

    def convert_csv_dataset(
        self,
        csv_path: str,
        dataset_name: str,
        label_column: str,
        subject_column: str,
        label_map: Optional[Dict[Any, str]] = None
    ) -> pd.DataFrame:
        df = pd.read_csv(csv_path)
        rows = []

        for idx, row in df.iterrows():
            raw_label = row.get(label_column, "FOCUSED")
            mapped_label = label_map.get(raw_label, "FOCUSED") if label_map else str(raw_label)
            if mapped_label not in LABEL_NAMES:
                continue

            subject_id = str(row.get(subject_column, f"subject_{idx // 50}"))
            feature_dict = {}
            for feat in FEATURE_NAMES:
                feature_dict[feat] = float(row.get(feat, 0.0))

            rows.append({
                "source_dataset": dataset_name,
                "source_subject_id": subject_id,
                "source_video_id": str(row.get("video_id", f"vid_{idx}")),
                "source_label": str(raw_label),
                "label": mapped_label,
                "label_id": LABEL_TO_ID[mapped_label],
                **feature_dict
            })

        processed_df = pd.DataFrame(rows)
        out_path = os.path.join(self.processed_dir, f"{dataset_name}_processed.csv")
        processed_df.to_csv(out_path, index=False)
        print(f"[DatasetConverter] Processed {len(processed_df)} windows -> {out_path}")
        return processed_df

    @staticmethod
    def subject_level_split(
        df: pd.DataFrame,
        subject_col: str = "source_subject_id",
        test_size: float = 0.15,
        val_size: float = 0.15,
        random_seed: int = 42
    ) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
        if subject_col not in df.columns:
            raise ValueError(f"Subject column '{subject_col}' not found in dataframe!")

        unique_subjects = np.array(list(df[subject_col].unique()))
        np.random.seed(random_seed)
        np.random.shuffle(unique_subjects)

        n_subjects = len(unique_subjects)
        if n_subjects < 3:
            print("[DatasetConverter] Warning: Fewer than 3 subjects. Splitting across windows.")
            train_idx = int(n_subjects * 0.70)
            val_idx = int(n_subjects * 0.85)
            train_df = df.iloc[:train_idx]
            val_df = df.iloc[train_idx:val_idx]
            test_df = df.iloc[val_idx:]
            return train_df, val_df, test_df

        n_test = max(int(n_subjects * test_size), 1)
        n_val = max(int(n_subjects * val_size), 1)

        test_subjects = set(unique_subjects[:n_test])
        val_subjects = set(unique_subjects[n_test:n_test + n_val])
        train_subjects = set(unique_subjects[n_test + n_val:])

        train_df = df[df[subject_col].isin(train_subjects)].copy()
        val_df = df[df[subject_col].isin(val_subjects)].copy()
        test_df = df[df[subject_col].isin(test_subjects)].copy()

        overlap_train_test = train_subjects.intersection(test_subjects)
        overlap_train_val = train_subjects.intersection(val_subjects)
        overlap_val_test = val_subjects.intersection(test_subjects)
        assert len(overlap_train_test) == 0, "Data Leakage: Overlap between Train and Test subjects!"
        assert len(overlap_train_val) == 0, "Data Leakage: Overlap between Train and Val subjects!"
        assert len(overlap_val_test) == 0, "Data Leakage: Overlap between Val and Test subjects!"

        return train_df, val_df, test_df


def main():
    parser = argparse.ArgumentParser(description="EduFlow Dataset Converter & Validator")
    parser.add_argument("--validate-daisee", action="store_true", help="Validate DAiSEE dataset structure in ml/data/raw/daisee/")
    parser.add_argument("--daisee-dir", type=str, default=None, help="Custom path to DAiSEE directory")
    args = parser.parse_args()

    converter = DatasetConverter()

    if args.validate_daisee:
        res = converter.validate_daisee(args.daisee_dir)
        if not res["ready_for_extraction"]:
            sys.exit(1)
        sys.exit(0)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
