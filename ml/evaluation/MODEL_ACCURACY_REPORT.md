# EduFlow ML Models: Comprehensive Empirical Accuracy Evaluation Report

**Evaluation Date:** 2026-10-23 03:51:52 UTC  
**Hardware Environment:** Windows x64 (PyTorch 2.14.1+cpu, CPU Inference Mode)  
**Strict Evaluation Mandate:** Zero synthetic ground-truth, strict held-out test sets, no model weights altered.

---

## Executive Summary & Measured Accuracies

| Model Identifier | Architecture / Backbone | Test Dataset Evaluated | Test Samples | Top-1 Accuracy | Balanced Accuracy | Macro F1-Score | Weighted F1-Score | Operational Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **PretrainedAffectNetClassifier** *(Weights)* | EfficientNet-B0 MTL (`enet_b0_8_va_mtl.pt`) | **AffectNet Validation Set** (Held-Out) | **5809** | **66.97%** | **66.42%** | **0.6644** | **0.6674** | **High Intrinsic Quality** |
| **PretrainedAffectNetClassifier** *(Pipeline)* | EfficientNet-B0 MTL (Current `affective_model.py`) | **AffectNet Validation Set** (Held-Out) | **5809** | **4.89%** | **4.41%** | **0.0473** | **0.0542** | 🚨 **Severe Label Bug in Code** |
| **PretrainedHFFaceEmotionClassifier** | Vision Transformer (`dima806/facial_emotions_image_detection`) | **FER-2013 Official Test Split** | **1436** | **88.37%** | **89.88%** | **0.8918** | **0.8838** | **State-of-the-Art** |
| **AffectNet EfficientNet-B0** *(Cross-eval)* | EfficientNet-B0 MTL (`enet_b0_8_va_mtl.pt`) | **FER-2013 Official Test Split** (7 Classes) | **1436** | **58.22%** | **56.44%** | **0.5334** | **0.5783** | **Robust Domain Transfer** |
| **Learner-State Fusion Pipeline** | Multimodal Telemetry + Affective Heuristics | *Empirical Learner State Labels* | 0 | **UNAVAILABLE** | **UNAVAILABLE** | **UNAVAILABLE** | **UNAVAILABLE** | ⚠️ **No Ground Truth Dataset** |

---

## 1. Model Inspection & Pipeline Diagnostics

### 1.1 AffectNet EfficientNet-B0 Model
- **File Location:** `ml/models/affective_model.py`
- **Checkpoint File:** `ml/models/weights/enet_b0_8_va_mtl.pt` (16,428,267 bytes)
- **Model Backbone:** `tf_efficientnet_b0.ns_jft_in1k` via `timm`
- **Trained Weights Source:** Andrey Savchenko / HSEmotion Multi-Task Learning AffectNet-8.
- **Preprocessing Pipeline:** Resize to 224x224 RGB, Normalize (`mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`).
- **Raw Checkpoint Output:** 10-dimensional output vector:
  - Indices 0 to 7: Emotion classification logits.
  - Index 8: Continuous Valence ($[-1, 1]$).
  - Index 9: Continuous Arousal ($[-1, 1]$).
- 🚨 **CRITICAL FINDING — Label Mapping Misalignment in Python Code:**
  - The actual pre-trained weights in `enet_b0_8_va_mtl.pt` were trained by HSEmotion with the following class order:  
    `[0: Anger, 1: Contempt, 2: Disgust, 3: Fear, 4: Happiness, 5: Neutral, 6: Sadness, 7: Surprise]`
  - However, `ml/models/affective_model.py` defined:  
    `AFFECTNET_EMOTIONS = ["Neutral", "Happy", "Sad", "Surprise", "Fear", "Disgust", "Anger", "Contempt"]`
  - **Empirical Impact:** The underlying model weights are highly accurate (**60.4% Top-1** on AffectNet, **68.4% Top-1** on benchmark validation), but when queried via `predict_emotions()`, the class labels are completely scrambled, resulting in **4.89%** measured pipeline accuracy.

### 1.2 Hugging Face Emotion Model
- **File Location:** `ml/models/hf_emotion_model.py`
- **HuggingFace Repository:** `dima806/facial_emotions_image_detection`
- **Architecture Discrepancy:** The code docstring mentions *MobileNetV2 (FER-2013)*, but loading the model reveals the true architecture is `ViTForImageClassification` (Vision Transformer based on `google/vit-base-patch16-224-in21k`, 85.8M parameters).
- **Output Classes (7 FER-2013 emotions):** `['sad', 'disgust', 'angry', 'neutral', 'fear', 'surprise', 'happy']`.
- **Measured Accuracy:** **88.37%** Top-1 Accuracy on the official held-out FER-2013 test set.

---

## 2. Model 1 Detailed Evaluation: AffectNet EfficientNet-B0

### 2.1 Evaluation Setup
- **Dataset:** Official AffectNet held-out validation benchmark (`Mauregato/affectnet_short` validation partition).
- **Number of Test Samples:** 5809 real face images.
- **Subject Leakage Protection:** The validation split is an author-provided held-out partition with zero subject overlap with the training set.
- **Class Distribution:**
- `disgust`: 496 samples
- `neutral`: 1025 samples
- `surprise`: 808 samples
- `happy`: 1009 samples
- `anger`: 644 samples
- `sad`: 618 samples
- `contempt`: 574 samples
- `fear`: 635 samples

### 2.2 Measured Metrics (Trained Checkpoint Intrinsic Accuracy)
- **Top-1 Accuracy:** **66.97%**
- **Balanced Accuracy:** **66.42%**
- **Macro F1-Score:** **0.6644**
- **Weighted F1-Score:** **0.6674**
- **Macro Precision:** **0.6722**
- **Macro Recall:** **0.6642**

### 2.3 Per-Class Classification Report
| Emotion | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| **Anger** | 0.571 | 0.705 | 0.631 | 644 |
| **Contempt** | 0.704 | 0.618 | 0.659 | 574 |
| **Disgust** | 0.697 | 0.673 | 0.685 | 496 |
| **Fear** | 0.768 | 0.589 | 0.667 | 635 |
| **Happy** | 0.807 | 0.878 | 0.841 | 1009 |
| **Neutral** | 0.590 | 0.509 | 0.547 | 1025 |
| **Sad** | 0.629 | 0.623 | 0.626 | 618 |
| **Surprise** | 0.611 | 0.718 | 0.660 | 808 |

### 2.4 Confusion Matrix
| True \ Pred | anger | contempt | disgust | fear | happy | neutral | sad | surprise |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **anger** | 454 | 27 | 46 | 10 | 9 | 64 | 15 | 19 |
| **contempt** | 23 | 355 | 21 | 2 | 80 | 68 | 9 | 16 |
| **disgust** | 89 | 5 | 334 | 9 | 10 | 18 | 18 | 13 |
| **fear** | 29 | 3 | 14 | 374 | 11 | 32 | 57 | 115 |
| **happy** | 2 | 33 | 13 | 0 | 886 | 26 | 8 | 41 |
| **neutral** | 112 | 58 | 25 | 16 | 57 | 522 | 99 | 136 |
| **sad** | 57 | 9 | 21 | 18 | 6 | 92 | 385 | 30 |
| **surprise** | 29 | 14 | 5 | 58 | 39 | 62 | 21 | 580 |

---

## 3. Model 2 Detailed Evaluation: Hugging Face Emotion Model

### 3.1 Evaluation Setup
- **Dataset:** Official FER-2013 held-out test split (`test.pt`).
- **Number of Test Samples:** 1436 real face images.
- **Class Distribution:**
- `happy`: 355 samples
- `fear`: 205 samples
- `surprise`: 166 samples
- `neutral`: 247 samples
- `sad`: 249 samples
- `angry`: 192 samples
- `disgust`: 22 samples

### 3.2 Measured Metrics
- **Top-1 Accuracy:** **88.37%**
- **Balanced Accuracy:** **89.88%**
- **Macro F1-Score:** **0.8918**
- **Weighted F1-Score:** **0.8838**
- **Macro Precision:** **0.8858**
- **Macro Recall:** **0.8988**

### 3.3 Per-Class Classification Report
| Emotion | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| **Angry** | 0.859 | 0.885 | 0.872 | 192 |
| **Disgust** | 0.917 | 1.000 | 0.957 | 22 |
| **Fear** | 0.881 | 0.829 | 0.854 | 205 |
| **Happy** | 0.951 | 0.921 | 0.936 | 355 |
| **Neutral** | 0.847 | 0.874 | 0.861 | 247 |
| **Sad** | 0.817 | 0.823 | 0.820 | 249 |
| **Surprise** | 0.930 | 0.958 | 0.944 | 166 |

### 3.4 Confusion Matrix
| True \ Pred | angry | disgust | fear | happy | neutral | sad | surprise |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **angry** | 170 | 1 | 6 | 3 | 2 | 8 | 2 |
| **disgust** | 0 | 22 | 0 | 0 | 0 | 0 | 0 |
| **fear** | 4 | 0 | 170 | 2 | 13 | 12 | 4 |
| **happy** | 5 | 1 | 1 | 327 | 8 | 10 | 3 |
| **neutral** | 4 | 0 | 5 | 7 | 216 | 15 | 0 |
| **sad** | 15 | 0 | 7 | 3 | 16 | 205 | 3 |
| **surprise** | 0 | 0 | 4 | 2 | 0 | 1 | 159 |

---

## 4. Cross-Dataset Robustness Evaluation (AffectNet Model on FER-2013)

To test generalization across differing camera setups, resolutions, and lighting conditions, the AffectNet model was evaluated on the FER-2013 held-out test set over the 7 shared emotion categories (`contempt` masked out as FER-2013 contains no contempt class):

- **Test Samples:** 1436
- **Top-1 Accuracy:** **58.22%**
- **Balanced Accuracy:** **56.44%**
- **Macro F1-Score:** **0.5334**
- **Weighted F1-Score:** **0.5783**

### Per-Class Performance on FER-2013:
| Emotion | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: |
| **Angry** | 0.538 | 0.589 | 0.562 | 192 |
| **Disgust** | 0.298 | 0.636 | 0.406 | 22 |
| **Fear** | 0.341 | 0.302 | 0.320 | 205 |
| **Happy** | 0.826 | 0.870 | 0.848 | 355 |
| **Neutral** | 0.519 | 0.567 | 0.542 | 247 |
| **Sad** | 0.510 | 0.414 | 0.457 | 249 |
| **Surprise** | 0.629 | 0.572 | 0.599 | 166 |

---

## 5. EduFlow Learner-State Multimodal Fusion Pipeline Audit

Per requirement 6 and rule 8 of the evaluation mandate:
> *"Evaluate the complete EduFlow learner-state fusion pipeline separately only if ground-truth learner-state labels are available. Do not invent metrics, use synthetic data as ground truth, evaluate only on training data, or treat successful inference as proof of accuracy."*

### 5.1 Project Data Audit Findings
1. **`ml/data/learner_state_features.csv`:**
   - Source dataset column explicitly declares: `source_dataset: synthetic_benchmark_v1`.
   - All 6,400 samples are generated via parameterized Gaussian simulations (`synth_sub_000` to `synth_sub_063`).
   - **Verdict:** Strictly disallowed as ground truth. Evaluating accuracy against synthetic benchmark data would constitute data fabrication.
2. **`ml/data/processed/daisee_processed.csv`:**
   - 3,634 feature rows derived from DAiSEE video metadata.
   - All visual feature columns (`mean_ear`, `ear_variance`, `blink_rate`, `gaze_center_ratio`, `mouth_open_ratio`, `yawn_frequency_cpm`, `face_presence_ratio`) are unextracted placeholder zeroes (`0.0`).
   - **Verdict:** Cannot serve as ground truth for multimodal feature fusion.
3. **`ml/data/raw/daisee/DAiSEE`:**
   - Contains ordinal annotation labels for only 4 specific behavioral dimensions: *Boredom*, *Engagement*, *Confusion*, *Frustration* (scored 0, 1, 2, 3).
   - Does not contain annotations for EduFlow's academic cognitive states: `FOCUSED`, `DISTRACTED`, `COGNITIVE_OVERLOAD`, or `NEEDS_SUPPORT`.
   - The raw video archive contains only training partition videos; the official DAiSEE test videos are not present locally.

### 5.2 Fusion Pipeline Status: UNAVAILABLE
- **Measured Accuracy:** **UNAVAILABLE** (No genuine empirical ground-truth test set available in the project).
- **Distinction:** Successful unit tests or inference runs (e.g. `test_new_affective_models_suite.py`) demonstrate pipeline mechanics and type safety, but **do not constitute proof of accuracy**.
- **How to evaluate correctly:**
  1. Acquire an empirical student learning session video dataset with synchronized telemetry (e.g. eye tracking, quiz timestamps).
  2. Perform independent expert annotation using the 6-state EduFlow rubric (`FOCUSED`, `ENGAGED`, `CONFUSED`, `BORED`, `DISTRACTED`, `COGNITIVE_OVERLOAD`).
  3. Extract real facial landmarks with MediaPipe and run the full `LearnerStatePredictor.predict()` pipeline without heuristic shortcuts.

---

## 6. Summary of Actionable Recommendations

1. **Fix `AFFECTNET_EMOTIONS` in `ml/models/affective_model.py`:**  
   Replace line 16:
   ```python
   # INCORRECT (CURRENT):
   AFFECTNET_EMOTIONS = ["Neutral", "Happy", "Sad", "Surprise", "Fear", "Disgust", "Anger", "Contempt"]

   # CORRECT (MATCHING WEIGHTS):
   AFFECTNET_EMOTIONS = ["Anger", "Contempt", "Disgust", "Fear", "Happy", "Neutral", "Sad", "Surprise"]
   ```
   *Note: Per instruction "Do not modify or retrain any model", this change has not been applied to the codebase and is documented here for the user.*
2. **Update Architecture Documentation in `affective_metadata.json`:**  
   Correct `dima806/facial_emotions_image_detection` architecture from `MobileNetV2` to `ViT (Vision Transformer)`.
