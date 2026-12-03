# Problem Statement

## 1. Research Objective

EduFlow 2.0 aims to investigate whether lightweight, privacy-preserving visual-temporal models operating on browser-compatible facial features can detect **perceived affective states**—specifically **boredom** (`binary_boredom`: Low `{0,1}` vs. High `{2,3}`)—from short (`10 s`) webcam-style video clips of learners, and whether those signals can be calibrated and exported for low-latency CPU/ONNX inference without leaking raw video off-device.

---

## 2. Why Heuristic & Static Baselines Are Insufficient

- **Existing Implementation (`frontend/src/services/affectNetService.ts`, `attentionMonitor.ts`):** EduFlow's browser vision loop currently runs MediaPipe FaceMesh landmarks alongside a shadow-mode AffectNet EfficientNet-B0 ONNX model (`affectnet_enet_b0.onnx`) throttled to `~0.67 Hz` (`1,500 ms` interval), outputting `8` emotion probabilities plus continuous `valence` and `arousal`. These frame-level heuristics are **explicitly decoupled** from mastery calculation and adaptive quiz difficulty.
- **Experimental Result (`Candidate A` & `Candidate C`):**
  - Static clip-aggregated MediaPipe tabular features (`13` features, **Candidate A** `XGBoost`) yield near-chance 4-class balanced accuracy (`0.2691` unweighted / `0.3053` weighted on Boredom; `0.2381` / `0.2789` on Engagement).
  - Temporal modeling of MediaPipe geometric kinematics alone (`12` features @ `5.0 Hz`, **Candidate C** `class_weighted_gru`) improves 4-class Boredom BAcc to `0.3676`, and `Exp D` (5-seed) achieves `0.5742 ± 0.0159` Binary Boredom BAcc, but lacks appearance/expression richness and suffers from high minority-class false-negative rates (`R(1) = 0.348`).

---

## 3. Core Scientific Challenges Addressed

1. **Severe Class Imbalance & Prevalence Shift:** In DAiSEE (`3,633` clips, `46` subjects), High Boredom (`{2,3}`) is a minority class (`~20.3%` overall), and subject-disjoint splits exhibit large prevalence shifts (e.g., `36.1%` in `val` vs `12.3%` in `test` in the `32/7/7` split). Naive class weighting induces severe probability miscalibration (`ECE = 0.2444`).
2. **Subject-Identity Leakage in Frozen Embeddings:** Frozen AffectNet EfficientNet-B0 embeddings (`1280`-d) encode static subject appearance, lighting, and camera framing alongside dynamic facial expression, causing large inter-subject baseline probability shifts (`between_subject_p1_std = 0.2854` in 2D `Exp G`).
3. **Recurrent Padding Leakage & ONNX Export Parity:** Standard unpacked zero-masked bidirectional GRUs integrate reverse-pass bias drift across trailing zeroed frames (`0.013019` logit error for `L < 50`), breaking numerical parity with `pack_padded_sequence` training.
4. **Epistemic Boundary (Affective Proxy $\neq$ Pedagogical State):** DAiSEE labels are crowd-annotated perceived affective states of `10 s` clips without task, audio, or quiz context. They do **not** measure comprehension, intelligence, or learning success.
