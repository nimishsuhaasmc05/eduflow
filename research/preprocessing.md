# Preprocessing & Feature Extraction

## 1. Temporal Sampling & Alignment

- **Sampling Rate:** `5.0 Hz` (`0.2 s` per frame), yielding `T = 50` frames per `10`-second DAiSEE clip.
- **Exact Sample Alignment:** Both `daisee_effnet_b0_50x1280_fp16.npz` (`465,519,252` bytes, SHA256 `9bcc7e011613e53079497a3f33441c935f5d998a7728eb8887948aa501b4d23e`) and `daisee_sequences_50x12.npz` (`7,078,042` bytes, SHA256 `e7666a7b977c4366bb4af2b1607aef92fd3804554fc3a8b0b026a792ebefd33a`) were asserted to have identical `clip_ids`, `subject_ids`, `splits`, and `labels` in `run_temporal_efg.py`.
- **Joint Validity Mask:** `joint_mask = eff_mask & mp_mask` (`(N, 50)` boolean). Only frames where both MediaPipe FaceLandmarker and EfficientNet-B0 succeeded are marked `True`.

---

## 2. Modality A: Frozen AffectNet EfficientNet-B0 Embeddings (`1280`-d)

- **Extraction Pipeline:** Video decode $\rightarrow$ MediaPipe `FaceLandmarker` bounding box $\rightarrow$ `224×224` face crop $\rightarrow$ ImageNet normalization (`mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`) $\rightarrow$ batched frozen EfficientNet-B0 penultimate layer (`1280`-d, stored as `float16`).
- **Measured Extraction Cost (Milestone 2B):** `2,286.0 ms/clip` mean on CPU for `50` frames @ `5.0 Hz`.
- **Variant Normalization (Milestones 3 & 5B):**
  - `G-Raw`: Raw `1280`-d embeddings `e_t`.
  - `G-CausalL2`: Per-frame causal L2 normalization `e_t / (||e_t||_2 + 1e-8)` (zero future-frame dependence).
  - `G-Delta-Causal` (M3): Causal opening-prefix centering (`W = 10` frames / `2.0 s`) concatenated with first-order temporal deltas (`2560`-d).
  - `G-ClipCenter-Oracle` (M3): Non-causal full-clip mean centering + first-order deltas (`2560`-d, offline oracle ablation only).

---

## 3. Modality B: MediaPipe Kinematic Features (`12`-d)

Defined in [candidate_c_feature_schema.json](experiment_configs/candidate_c_feature_schema.json):
1. `ear` (Eye Aspect Ratio)
2. `delta_ear`
3. `mar` (Mouth Aspect Ratio)
4. `delta_mar`
5. `gaze_offset`
6. `delta_gaze_offset`
7. `yaw`
8. `pitch`
9. `roll`
10. `v_head` (head velocity)
11. `face_present` (`1.0` if detected, `0.0` if missing)
12. `face_loss_dur` (incrementing duration of missing face)

*(Note: Candidate A `XGBoost` used `13` clip-level summary statistics excluding `4` simulated LMS columns `interaction_rate_cpm`, `video_active_ratio`, `recent_quiz_score`, `time_since_interaction_sec`.)*

---

## 4. Chronological Packing & Fold-Strict Scaling

1. **Chronological Valid-Frame Compaction (`pack_chronological_valid`):** Valid frames (`joint_mask[i] == True`) are gathered chronologically into indices `0..L-1`, with `lengths[i] = max(L, 1)` and trailing positions `L..49` zeroed (`mask[i, L:] = False`).
2. **Train-Only `StandardScaler`:** Fitted exclusively on valid frames of the training split (`arr[fit_idx][mask[fit_idx]]`), applied to all splits, and masked frames re-zeroed (`out[~mask] = 0.0`).
