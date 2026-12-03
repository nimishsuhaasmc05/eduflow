# Methodology

## 1. Research Progression & Candidate Architecture Comparison

The research pipeline was structured as a controlled, falsifiable progression across three model families on the identical `3,633`-clip (`46`-subject) DAiSEE `Train/` corpus:

1. **Candidate A (Static Tabular Baseline — `ml/experiments/candidate_a_xgboost/`):**
   - **Existing/Baseline Implementation:** `XGBoost` (`n_estimators=100`, `max_depth=4`, `lr=0.05`) trained on `13` clip-level aggregated MediaPipe features (excluding `4` simulated LMS columns to prevent synthetic leakage). Evaluated on 4-class Boredom, Engagement, Confusion, and Frustration.
2. **Candidate C (Kinematic Temporal Baseline — `ml/experiments/candidate_c_temporal_gru/`):**
   - **Existing/Baseline Implementation:** `Bi-GRU` over `50`-frame × `12`-d MediaPipe kinematic sequences sampled at `5.0 Hz`, evaluated in unweighted, regularized, and class-weighted variants, and later benchmarked as `Exp D` (`5` seeds) under identical masked packing.
3. **Candidate B (Multimodal Frozen EfficientNet-B0 + MediaPipe Bi-GRU — `ml/experiments/candidate_b_frozen_effnet/`):**
   - **New Implementation (Milestones 2C–2E):** Controlled ablation suite (`Exp A–H`) isolating static vs. temporal, EfficientNet-only vs. MediaPipe-only vs. multimodal fusion (`Exp G`), and additive temporal attention (`Exp H`) on a `32/7/7` subject-disjoint split (`5` seeds).
   - **New Implementation (Milestone 3):** Scaled evaluation to **5-fold outer / 4-fold inner `StratifiedGroupKFold` Nested CV** across all `46` subjects (`3,633` OOF clips, `3` seeds: `42, 100, 2024`), testing `G-Raw` vs. `G-Delta-Causal` (causal opening-prefix centering + first-order deltas) vs. `G-ClipCenter-Oracle` (non-causal oracle ablation).
   - **New Implementation (Milestone 5B):** Full **4-fold inner-OOF calibration** (`120` inner-fold runs: `2` models × `5` outer folds × `4` inner folds × `3` seeds) comparing `G-Raw` and `G-CausalL2` (frame-wise causal L2 normalization), fitting Platt scaling (`LogisticRegression(C=1.0)`) and Macro-F1 threshold selection strictly on `100%` of outer-train inner-OOF logits, then evaluating frozen 4-inner-model ensembles on untouched outer-test folds.
   - **New Implementation (Milestone 5B Export Recovery):** Isolated ONNX export (`MultimodalExportBiGRU`, `opset 17`) replacing `pack_padded_sequence` with explicit masked GRU gate steps to eliminate reverse-pass bias drift (`0.013019` -> `<= 9.54e-7` max abs logit error) and verify pure NumPy + ONNX Runtime CPU parity.

---

## 2. Leakage-Free Validation & Causality Guarantees

- **Zero Subject Overlap:** Every split (`32/7/7` and 5-fold `StratifiedGroupKFold`) enforces `0` shared `subject_id`s between train, validation, calibration, and test sets.
- **Train-Only Scaling:** `StandardScaler` parameters (`mean_`, `scale_`) are fit exclusively on valid (`mask == True`) training frames per fold and applied to validation/test frames; invalid frames are zeroed after scaling.
- **Strict Causality Verification:** `G-CausalL2` normalizes each frame `e_t / (||e_t||_2 + 1e-8)` independently; perturbing frames `t >= 15` (`eff_pert[:, 15:, :] = 999.0`) produced `0.0` change (`atol=1e-6`) in frames `t < 15`.
- **Test-Blind Calibration:** In Milestone 5B, Platt parameters and decision thresholds (`[0.10, 0.90]`, step `0.01`) are frozen from inner-OOF predictions before touching outer-test clips.
