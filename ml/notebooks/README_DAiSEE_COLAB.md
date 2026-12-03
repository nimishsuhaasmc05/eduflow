# Google Colab DAiSEE Feature Extraction Guide

This guide describes how to run the cloud-based MediaPipe feature extraction pipeline for the empirical **DAiSEE** dataset using Google Colab.

---

## 1. Overview & Architecture

DAiSEE contains **3,633 video clips** across **114 subjects** and **17,496 annotations** (~14 GB raw video data).
Running feature extraction on Google Colab converts these raw video streams into lightweight tabular temporal feature matrices (`daisee_visual_features.csv`, ~2–5 MB), meaning **zero raw video needs to be permanently stored or versioned in the EduFlow repository**.

---

## 2. Directory Structure on Google Drive

Upload your DAiSEE dataset to Google Drive with the following structure:

```
Google Drive/
└── MyDrive/
    └── DAiSEE/
        ├── Labels/
        │   ├── AllLabels.csv
        │   ├── TrainLabels.csv
        │   ├── ValidationLabels.csv
        │   └── TestLabels.csv
        └── DataSet/
            ├── 110001/
            │   ├── 1100011001/
            │   │   └── 1100011001.avi
            │   └── ...
            └── ...
```

---

## 3. How to Run the Extraction in Google Colab

1. **Open Google Colab**: Navigate to [colab.research.google.com](https://colab.research.google.com).
2. **Upload Notebook**: Upload [`ml/notebooks/daisee_feature_extraction.ipynb`](../../ml/notebooks/daisee_feature_extraction.ipynb).
3. **Mount Google Drive**: Run Cell 1 (`drive.mount('/content/drive')`).
4. **Install Headless Dependencies**: Run Cell 2 (`!pip install -q mediapipe opencv-python-headless pandas numpy tqdm`).
5. **Verify Paths**: Confirm that `DAISEE_RAW_DIR` points to your DAiSEE folder (`/content/drive/MyDrive/DAiSEE`).
6. **Run Small Test**: Run Cell 6 to process **3 sample clips** and verify feature calculation and checkpoint saving.
7. **Run Full Batch**: Uncomment and run Cell 7 to extract features across all 3,633 clips.

---

## 4. Output Artifacts & Checkpoint / Resume

Outputs are saved in real-time to Google Drive at:
```
/content/drive/MyDrive/EduFlow_ML/daisee_features/
├── features_part_001.csv
├── features_part_002.csv
├── ...
├── processing_manifest.csv
└── daisee_visual_features.csv   <-- Final Merged Feature Matrix
```

### Resume Capability
If Colab disconnects or reaches execution limits:
- The script consults `processing_manifest.csv` before processing any video.
- Any clip ID recorded as `SUCCESS` or logged in the manifest is automatically skipped.
- Extraction resumes immediately from the first unprocessed clip without data loss or re-computation.

---

## 5. Label Mapping Specification

DAiSEE provides annotator ratings from $0$ to $3$ across four emotional dimensions: *Engagement*, *Boredom*, *Confusion*, and *Frustration*.

EduFlow maps DAiSEE **Engagement** to the primary learner-state classes using an explicit operational mapping:

| DAiSEE Engagement Score | EduFlow Operational Label | Scientific Justification |
| :--- | :--- | :--- |
| **3** (Very High) | `FOCUSED` | Sustained visual gaze on learning material, upright head pose, minimal yawning. |
| **2** (High) | `ENGAGED` | Active attention and standard interaction postures. |
| **0 / 1** (Very Low / Low) | `LOW_ENGAGEMENT` | Gaze aversion, prolonged eyelid closure, frequent head droop, yawning. |

> [!IMPORTANT]
> **No Fabricated Labels**:
> - Confusion and Frustration are **not** arbitrarily converted to `DISTRACTION`.
> - Unsupported states (`NEEDS_SUPPORT`, `INACTIVE`, `FACE_NOT_DETECTED`, `POSSIBLE_MIND_WANDERING`) are **not** synthesized without direct multimodal ground truth.
> - The raw `daisee_engagement_score` is preserved alongside the mapped `label` for auditing.

---

## 6. Visual vs. Telemetry Feature Handling

The extracted feature schema includes 17 features, separated cleanly into empirical visual features and unavailable platform telemetry:

### 13 Legitimate Visual Features (Extracted via MediaPipe FaceMesh)
1. `mean_ear` (Eye Aspect Ratio)
2. `ear_variance`
3. `blink_rate` (blinks per minute)
4. `prolonged_closure_ratio` (drowsiness indicator)
5. `gaze_center_ratio`
6. `gaze_away_duration_sec`
7. `head_yaw_mean`
8. `head_pitch_mean`
9. `head_roll_mean`
10. `head_stability_score`
11. `mouth_open_ratio` (MAR)
12. `yawn_frequency_cpm` (yawns per minute)
13. `face_presence_ratio`

### 4 EduFlow Browser Telemetry Features (Explicitly marked `NaN`)
- `interaction_rate_cpm`
- `video_active_ratio`
- `recent_quiz_score`
- `time_since_interaction_sec`

**Why these are not fabricated:**
Offline video datasets like DAiSEE do not contain browser click streams, video seek events, or quiz results. Generating synthetic numbers for these fields during empirical dataset training would create spurious statistical correlations that do not hold in real user deployments. XGBoost natively supports missing (`NaN`) values via default split direction learning.

---

## 7. Subject Identity & Zero Leakage

- DAiSEE clip IDs encode subject identities in their first 6 digits (e.g. `1100011002.avi` $\rightarrow$ Subject `110001`).
- The pipeline records `source_subject_id` explicitly for every temporal window.
- When splitting into Train / Validation / Test sets, splits are grouped strictly by `source_subject_id`, ensuring $0\%$ subject leakage.

---

## 8. Final CSV Import to EduFlow

Once Colab finishes processing:
1. Download `daisee_visual_features.csv` from Google Drive.
2. Place it in the EduFlow project at:
   ```
   ml/data/processed/daisee_visual_features.csv
   ```
3. Run the model training pipeline:
   ```bash
   python -m ml.training.train_xgboost
   ```
