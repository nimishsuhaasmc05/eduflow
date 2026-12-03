# Model Architecture

## 1. Candidate Architectures Compared

### 1.1 Candidate A: Tabular XGBoost (`ml/experiments/candidate_a_xgboost/`)
- **Existing Baseline:** `XGBClassifier` (`n_estimators=100`, `max_depth=4`, `learning_rate=0.05`, `subsample=0.8`, `colsample_bytree=0.8`, `objective="multi:softprob"`, `num_class=4`) over `13` clip-level MediaPipe summary features.

### 1.2 Candidate C: Kinematic Bi-GRU (`ml/experiments/candidate_c_temporal_gru/`)
- **Existing Baseline:** Single-layer bidirectional GRU over `50 × 12` MediaPipe sequences, evaluated in `simple_gru`, `regularized_gru`, and `class_weighted_gru` variants, and as `Exp D` (`5` seeds) in Milestone 2C.

### 1.3 Candidate B: Multimodal Packed Bi-GRU (`Exp G` / `G-Raw` / `G-CausalL2`)
Implemented in `run_temporal_efg.py` (`PackedTemporalBiGRU`) and `run_milestone5b.py` (`MultimodalPackedBiGRU`):

```
xa: (B, 50, 1280) EffNet ──▶ Linear(1280, 64) ─▶ LayerNorm(64) ─▶ GELU ─▶ Dropout(0.4) ──┐
                                                                                           ├─▶ Concat(96)
xb: (B, 50, 12) MediaPipe ─▶ Linear(12, 32)   ─▶ LayerNorm(32) ─▶ GELU ─▶ Dropout(0.2) ──┘
                                                                                           │
                                                                                           ▼
logits: (B, C) ◀── Linear(64, C) ◀── Dropout(0.3) ◀── Masked Mean Pool ◀── Packed Bi-GRU(96, 32, bidir=True)
```

- **Parameter Count (`Exp G` / `G-Raw` / `G-CausalL2`):**
  - Binary (`C = 2`): **`107,682`** parameters (`~438 KB` `.pt` state_dict).
  - 4-Class (`C = 4`): **`107,812`** parameters (`~441 KB` `.pt` state_dict).
- **Ablation Variants (`Exp A–H`):**
  - `Exp A` (`effnet_only` MLP) & `Exp B` (`mediapipe_only` MLP) & `Exp C` (static `feature_fusion` MLP).
  - `Exp E` (`effnet_bigru`, `64`-d input to Bi-GRU) & `Exp F` (`mediapipe_bigru`, `32`-d input to Bi-GRU).
  - `Exp H` (`Exp G` + Masked Additive Temporal Attention: `Linear(64, 32) -> Tanh -> Linear(32, 1)`, `masked_fill(~valid_mask, -1e9) -> Softmax`).

---

## 2. Export-Safe Architecture (`MultimodalExportBiGRU`)

- **New Implementation (`milestone5b_full_inner_oof/export_recovery/export_model.py`):**
  - **Problem Solved:** `nn.utils.rnn.pack_padded_sequence` produces `TracerWarning` / `PackPadded` ops in TorchScript ONNX export, while a naive zero-masked `nn.GRU` accumulates reverse-pass bias drift (`max |bias_hh_l0_reverse| = 0.2180`, `max |bias_ih_l0_reverse| = 0.1945`) over trailing zeroed timesteps (`t = L..49`), causing `0.013018966` logit divergence for `L < 50`.
  - **Solution:** `MultimodalExportBiGRU` loads the exact `MultimodalPackedBiGRU` `state_dict` and unrolls explicit masked forward (`t = 0..49`) and backward (`t = 49..0`) GRU cell gate steps (`_gru_cell_step`) using `torch.where(m_t, h_next, h_prev)`.
  - **Exported Graph:** `opset_version=17`, `dynamo=False`, dynamic `batch` axis, `898,839` bytes (`877.8 KB`), `0.0` PyTorch difference vs. `MultimodalPackedBiGRU`, and `<= 9.54e-7` max abs logit error in ONNX Runtime `CPUExecutionProvider`.
