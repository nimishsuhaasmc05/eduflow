# EduFlow Multimodal Learner-State XGBoost Machine Learning Pipeline

## 1. Overview & Architecture
EduFlow implements a privacy-first, edge-efficient machine learning pipeline for real-time learner-state classification. Instead of transmitting raw camera video to computationally heavy neural networks (CNNs/LSTMs), EduFlow extracts **17 engineered temporal features** from MediaPipe 3D face mesh landmarks and browser interaction events on the client device, and performs classification using an optimized gradient-boosted decision tree classifier (**XGBoost**).

```
RAW WEBCAM (Client Memory Only)
   ↓
MediaPipe 3D Face Mesh (478 Landmarks)
   ↓
Frame-Level Geometric Features (EAR, MAR, Gaze, Head Pose)
   ↓
Temporal Window Aggregation (5–15s Sliding Buffer)
   ↓
17 Engineered Feature Vector
   ↓
XGBoost Multiclass Classifier
   ↓
Learner State + Probability Distribution
   ↓
Centralized Closed-Loop Intervention Engine
```

---

## 2. Feature Schema (17 Engineered Features)

The feature vector is strictly ordered according to [`ml/feature_schema.py`](../ml/feature_schema.py):

| Index | Feature Name | Range | Description |
| :---: | :--- | :---: | :--- |
| **0** | `mean_ear` | $[0.0, 1.0]$ | Mean Eye Aspect Ratio across the temporal window. |
| **1** | `ear_variance` | $[0.0, 0.1]$ | Variance of EAR (detects eyelid fluttering vs blinks). |
| **2** | `blink_rate` | $[0.0, 60.0]$ | Estimated blinks per minute (normal baseline: 12–20 bpm). |
| **3** | `prolonged_closure_ratio`| $[0.0, 1.0]$ | Proportion of window where eyes remained closed $> 500\text{ms}$. |
| **4** | `gaze_center_ratio` | $[0.0, 1.0]$ | Proportion of window where gaze vector was centered on screen. |
| **5** | `gaze_away_duration_sec`| $[0.0, 60.0]$ | Cumulative seconds gaze deviated from learning content. |
| **6** | `head_yaw_mean` | $[-90^{\circ}, 90^{\circ}]$ | Mean horizontal head rotation in degrees. |
| **7** | `head_pitch_mean` | $[-90^{\circ}, 90^{\circ}]$ | Mean vertical head tilt (e.g. nodding/drooping). |
| **8** | `head_roll_mean` | $[-90^{\circ}, 90^{\circ}]$ | Mean lateral head tilt. |
| **9** | `head_stability_score` | $[0.0, 1.0]$ | Stability metric derived from variance of Euler angles ($1.0 = \text{steady}$). |
| **10**| `mouth_open_ratio` | $[0.0, 1.0]$ | Proportion of window with Mouth Aspect Ratio (MAR) $\ge 0.40$. |
| **11**| `yawn_frequency_cpm` | $[0.0, 10.0]$ | Confirmed yawn events per minute ($\text{MAR} \ge 0.60$ for $\ge 1.5\text{s} + \text{closure}$). |
| **12**| `face_presence_ratio` | $[0.0, 1.0]$ | Proportion of window where face mesh was successfully tracked. |
| **13**| `interaction_rate_cpm` | $[0.0, 120.0]$ | User interactions (mouse clicks, keys, video controls) per minute. |
| **14**| `video_active_ratio` | $[0.0, 1.0]$ | Proportion of window lecture video was in playing state. |
| **15**| `recent_quiz_score` | $[0.0, 1.0]$ | Accuracy of most recent quiz attempt ($1.0$ if none attempted). |
| **16**| `time_since_interaction_sec` | $[0.0, 3600.0]$ | Elapsed seconds since last meaningful user interaction. |

---

## 3. Learner States (8 Classes)

1. **`FOCUSED`**: Normal EAR ($0.24 - 0.34$), high gaze centering ($>80\%$), stable head pose, normal interaction rate, good academic performance.
2. **`ENGAGED`**: Interactive lecture activity, moderate head movements, good engagement score.
3. **`LOW_ENGAGEMENT`**: Prolonged closures, elevated blink rate, head drooping, yawning, low interaction.
4. **`DISTRACTION`**: Sustained gaze away ($>6\text{s}$), head turned sideways ($>20^{\circ}$), low screen attention.
5. **`POSSIBLE_MIND_WANDERING`**: Video playing actively, eyes open but fixed/blank stare, 0 interaction for prolonged window ($>60\text{s}$). Treated as a behavioural proxy, not a psychological diagnosis.
6. **`NEEDS_SUPPORT`**: High physical attention (eyes open, gaze center) but struggling academically (quiz accuracy $< 50\%$).
7. **`FACE_NOT_DETECTED`**: Face absent or camera obstructed ($>3\text{s}$). Distinct from disengagement.
8. **`INACTIVE`**: User idle, video paused, no interaction for $> 5\text{min}$.

---

## 4. Real-Data Import & Preprocessing Pipeline

### Directory Structure
```
ml/
├── data/
│   ├── raw/                 # Manually placed research datasets (DAiSEE, YawDD, In-the-Wild, etc.)
│   ├── processed/           # Standardized 17-feature tabular CSVs
│   └── learner_state_features.csv # Benchmark development dataset
├── preprocessing/
│   ├── media_pipe_extractor.py   # Frame-level EAR, MAR, Gaze, Head Pose extraction
│   ├── temporal_features.py      # Sliding window aggregation & state machines
│   └── dataset_converter.py      # Research dataset conversion & zero-leakage subject splitting
├── training/
│   ├── benchmark_generator.py    # Synthetic benchmark generator for CI/CD testing
│   └── train_xgboost.py          # Production training pipeline with subject splitting
├── evaluation/
│   └── evaluate_xgboost.py       # Empirical model evaluation & confusion matrix
├── inference/
│   ├── learner_state_predictor.py # Production inference engine
│   └── inference.py              # Facade maintaining backwards compatibility
└── models/
    ├── xgboost_learner_state.joblib
    ├── xgboost_learner_state.json
    └── model_metadata.json
```

### Subject-Level Splitting (Zero Data Leakage)
To prevent cross-frame data leakage between subjects:
- Unique subjects in the dataset are partitioned into **Train (~70%)**, **Validation (~15%)**, and **Test (~15%)**.
- No subject appears in more than one partition ($\text{Train} \cap \text{Test} = \emptyset$).

---

## 5. Training, Evaluation & Benchmarks

### Running Training
```bash
python -m ml.training.train_xgboost
```

### Running Model Evaluation
```bash
python -m ml.evaluation.evaluate_xgboost
```

### Synthetic Benchmark vs. Real Dataset Distinction
- **Synthetic Benchmark**: Used for development, unit testing, and continuous integration to verify pipeline mechanics and numerical consistency. It is clearly identified in `model_metadata.json` under `dataset_source: "synthetic_benchmark_v1"`.
- **Real Research Datasets**: When developer places raw/processed files in `ml/data/raw/` or `ml/data/processed/`, the pipeline automatically detects them, executes subject-level splitting, and trains on empirical features.

---

## 6. Privacy & Safety Commitments
1. **Zero Raw Video Transmission**: Raw webcam frames are processed strictly in browser memory and immediately discarded.
2. **No Biometric Identification**: No facial recognition, identity vectors, or biometric templates are stored.
3. **Non-Medical Terminology**: Uses *"Possible Off-Task Behaviour"* and *"Needs Support"*; makes no claims of definitive neurological mind reading.
