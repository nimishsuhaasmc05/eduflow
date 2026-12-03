# Ablation Studies

![Subject Variance and Ablation](figures/fig5_subject_variance_and_ablation.png)

All findings below are **Experimental Results** from [ablation_comparison.csv](../ml/experiments/candidate_b_frozen_effnet/temporal/ablation_comparison.csv), [final_evaluation_metrics.json](../ml/experiments/candidate_b_frozen_effnet/final_evaluation/final_evaluation_metrics.json), and [milestone3_final_report.md](../ml/experiments/candidate_b_frozen_effnet/milestone3_nested_cv/milestone3_final_report.md).

---

## 1. Modality & Architecture Ablation (`Exp A–H`, `32/7/7` Split, 5 Seeds)

| Experiment | Modality / Architecture | Binary Boredom BAcc | Binary Boredom MF1 | 4-Class Boredom BAcc | 4-Class Boredom MF1 |
|---|---|---:|---:|---:|---:|
| `Exp A` | Static EffNet MLP | `0.6131 ± 0.0229` | `0.4908 ± 0.0594` | `0.3531 ± 0.0425` | `0.2908 ± 0.0424` |
| `Exp B` | Static MediaPipe MLP | `0.5553 ± 0.0222` | `0.5346 ± 0.0303` | `0.3554 ± 0.0280` | `0.2912 ± 0.0148` |
| `Exp C` | Static Feature Fusion MLP | `0.6077 ± 0.0194` | `0.4669 ± 0.0354` | `0.3231 ± 0.0222` | `0.2603 ± 0.0123` |
| `Exp D` | Candidate C MediaPipe Bi-GRU | `0.5742 ± 0.0159` | `0.5496 ± 0.0322` | `0.3755 ± 0.0330` | `0.3225 ± 0.0233` |
| `Exp E` | EffNet Bi-GRU | `0.6184 ± 0.0246` | `0.5219 ± 0.0484` | `0.3643 ± 0.0276` | `0.2894 ± 0.0169` |
| `Exp F` | MediaPipe Bi-GRU | `0.5609 ± 0.0143` | `0.5386 ± 0.0266` | `0.3382 ± 0.0279` | `0.3076 ± 0.0389` |
| **`Exp G`** | **Multimodal Bi-GRU (Masked Mean Pool)** | **`0.6316 ± 0.0130`** | **`0.5463 ± 0.0475`** | `0.3783 ± 0.0256` | **`0.3209 ± 0.0291`** |
| `Exp H` | `Exp G` + Additive Temporal Attention | `0.6006 ± 0.0202` | `0.5110 ± 0.0305` | **`0.3841 ± 0.0511`** | `0.3121 ± 0.0382` |

- **Takeaway 1 (Multimodal Fusion Helps):** Combining EfficientNet (`1280->64`) and MediaPipe (`12->32`) in `Exp G` outperforms both single-modality Bi-GRUs (`Exp E` `+1.32 pp`, `Exp F` `+7.07 pp` Binary BAcc).
- **Takeaway 2 (Additive Attention Overfits):** `Exp H` drops Binary BAcc by `-3.10 pp` (`0.6006` vs `0.6316`) and MF1 by `-3.53 pp` (`0.5110` vs `0.5463`).

---

## 2. Frozen-Model Robustness & Subsampling Ablation (`Exp G`, `n = 495`)

Tabulated in [robustness_ablation_binary_boredom.csv](tables/robustness_ablation_binary_boredom.csv):
- **Subsampling `50%` (`2.5 Hz`, `25` frames):** Binary BAcc `0.6316 ± 0.0150` (`0.00 pp` drop); 4-Class BAcc `0.3769 ± 0.0305` (`-0.14 pp`).
- **Subsampling `20%` (`1.0 Hz`, `10` frames):** Binary BAcc `0.6212 ± 0.0127` (`-1.04 pp`); 4-Class BAcc `0.3755 ± 0.0294` (`-0.28 pp`).
- **Zeroed MediaPipe (EffNet-only on frozen `Exp G`):** Binary BAcc drops `-2.91 pp` to `0.6025 ± 0.0436`.
- **Zeroed EffNet (MediaPipe-only on frozen `Exp G`):** Binary BAcc drops `-9.83 pp` to `0.5333 ± 0.0204`.

---

## 3. Embedding Normalization & Centering Ablations (Milestones 3 & 5B, `46` Subjects)

- **Milestone 3 (`G-Delta-Causal` vs `G-ClipCenter-Oracle` vs `G-Raw`):**
  - `G-Delta-Causal` reduced `between_subj_std(mean_p1)` to `0.0520` (vs `0.1494` for M3 `G-Raw`) and `ECE` to `0.0308`, **but** subtracting the `2.0 s` opening-prefix mean + first-order deltas stripped sustained affective cues, dropping Binary BAcc by `-3.50 pp` (`0.5712` vs `0.6062`) and 4-Class BAcc by `-8.40 pp` (`0.2964` vs `0.3804`).
  - Even `G-ClipCenter-Oracle` (non-causal) underperformed `G-Raw` (`0.5929` Binary BAcc, `0.3295` 4-Class BAcc).
- **Milestone 5B (`G-CausalL2` vs `G-Raw`):** Per-frame L2 normalization did not reduce between-subject `mean_p1` variance (`0.0978` vs `0.0971`) and trailed `G-Raw` on OOF BAcc (`0.5924` vs `0.5995`) and MF1 (`0.5934` vs `0.5990`).
