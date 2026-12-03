# System Integration & Inference Performance

## 1. Existing EduFlow Browser Architecture

- **Existing Implementation (`frontend/src/services/visionEngine.ts`, `frontend/src/services/affectNetService.ts`):**
  - `ClientVisionEngine` runs MediaPipe FaceMesh landmarks in the browser and invokes `AffectNetService` (`onnxruntime-web`, single-threaded WASM at `/wasm/`) in **strict shadow mode**.
  - `affectnet_enet_b0.onnx` runs on an offscreen `224×224` canvas crop throttled to `1,500 ms` (`~0.67 Hz`) and outputs `8` emotion probabilities + `valence` and `arousal`.
  - **Privacy & Safety Guarantees:** Raw video frames and face crops never leave client memory; shadow-mode outputs are decoupled from mastery calculation and adaptive quiz difficulty.
- **Browser Integration Gap:** `affectnet_enet_b0.onnx` currently exposes only `10`-d emotion/VA logits at `~0.67 Hz`, whereas Candidate B (`G-Raw` / `G-CausalL2`) requires `1,280`-d penultimate embeddings + `12`-d MediaPipe kinematics at `1.0–5.0 Hz`. Although `frontend/public/models/candidate_b_g_raw.onnx`, `candidate_b_g_raw_config.json`, and `affectnet_enet_b0_dual.onnx` exist as staged artifacts, **browser WASM end-to-end execution of Candidate B has not been benchmarked**.

---

## 2. Measured CPU Inference Latency & Memory

![Inference Latency Profile](figures/fig6_inference_latency_profile.png)

From [inference_latency_profile.csv](tables/inference_latency_profile.csv), [final_evaluation_metrics.json](../ml/experiments/candidate_b_frozen_effnet/final_evaluation/final_evaluation_metrics.json), and [milestone5b_export_recovery_report.md](../ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/export_recovery/milestone5b_export_recovery_report.md):

| Component / Runtime | Mode | Mean (ms/clip) | Notes |
|---|---|---:|---|
| Preprocessing (`StandardScaler` + packing) | PyTorch CPU `B=1` | `0.6568` | — |
| `Exp G` Temporal Head | PyTorch CPU `B=1` | `3.6485` | `p50=3.6427`, `p95=4.7288`, `0.0087 MB` peak |
| `Exp G` Temporal Head | PyTorch CPU `B=32` | `0.2364` | `7.5633 ms/batch`, `0.0041 MB` peak |
| `G-Raw` ONNX (`MultimodalExportBiGRU`) | ORT CPU `B=1` | `4.479` | `898,839` bytes (`877.8 KB`), `opset 17` |
| `G-CausalL2` ONNX (`MultimodalExportBiGRU`) | ORT CPU `B=1` | `4.233` | `898,839` bytes (`877.8 KB`), `opset 17` |
| `G-Raw` / `G-CausalL2` ONNX | ORT CPU `B=32` | `0.244` / `0.296` | `7.810 ms` / `9.485 ms` per batch |
| **Upstream Backbone (Decode + MP + EffNet 50f)** | **Python CPU (M2B)** | **`2,286.0`** | **Dominates end-to-end cost (>99.8%)** |

---

## 3. ONNX Export Numerical Parity (`export_recovery`)

- **PyTorch (`MultimodalPackedBiGRU`) vs. ONNX Runtime `CPUExecutionProvider`:**
  - `G-Raw` (`n = 699` real DAiSEE `outer0` clips): `max_abs_logit_err = 9.54e-07`, `mean_abs_logit_err = 1.13e-07`, `max_abs_prob_err = 1.19e-07`, **`100.0%` class agreement**.
  - `G-CausalL2` (`n = 699` real DAiSEE `outer0` clips): `max_abs_logit_err = 9.54e-07`, `mean_abs_logit_err = 1.07e-07`, `max_abs_prob_err = 5.96e-08`, **`100.0%` class agreement**.
  - Synthetic edge cases (`L=50, 30, 15, 1`, `B=6`, `B=1`, non-contiguous missing frames): **`100.0%` class agreement**, `max_abs_logit_err <= 3.58e-07`.
- **Missing-Webcam Abstention Policy:** When `0` valid frames are present, the vision pipeline must **abstain** and renormalize multimodal fusion over non-visual LMS/quiz signals rather than feeding an all-zero vector.
