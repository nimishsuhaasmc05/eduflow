# Evaluation Results

All metrics below are **Experimental Results** directly computed from saved `.json`, `.csv`, and `.npz` artifacts and tabulated in [model_comparison_summary.csv](tables/model_comparison_summary.csv).

---

## 1. Cross-Candidate Comparison

![Model Comparison](figures/fig2_model_comparison_bacc_mf1.png)

### 1.1 Four-Class Boredom (`32/7/7` Split, `n = 495` Test Clips)
- **Candidate A Majority Baseline:** `BAcc = 0.2500`, `MF1 = 0.1718`
- **Candidate A XGBoost (Unweighted / Weighted):** `BAcc = 0.2691` / `0.3053`, `MF1 = 0.2507` / `0.3060`
- **Candidate C Bi-GRU (Weighted, single run):** `BAcc = 0.3676`, `MF1 = 0.3347` (`Exp D` 5-seed: `0.3755 ± 0.0330` BAcc, `0.3225 ± 0.0233` MF1)
- **Candidate B `Exp G` (Multimodal Bi-GRU, 5-seed):** `BAcc = 0.3783 ± 0.0256`, `MF1 = 0.3209 ± 0.0291`
- **Candidate B `Exp H` (`Exp G` + Attention, 5-seed):** `BAcc = 0.3841 ± 0.0511`, `MF1 = 0.3121 ± 0.0382`
- **Milestone 3 `G-Raw` (5-fold Nested CV, 46 subjects):** `BAcc = 0.3804 ± 0.0272`, `MF1 = 0.3617 ± 0.0193`

### 1.2 Binary Boredom (`{0,1}` vs `{2,3}`)

| Model & Protocol | Acc | BAcc | Macro F1 | P(1) | R(1) | FPR | PR-AUC | ROC-AUC |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `Exp A` EffNet MLP (`32/7/7`, 5-seed) | `0.5810` | `0.6131 ± 0.0229` | `0.4908 ± 0.0594` | `0.183` | `0.656` | `0.4295` | `0.3529` | — |
| `Exp D` Cand C Bi-GRU (`32/7/7`, 5-seed) | `0.7451` | `0.5742 ± 0.0159` | `0.5496 ± 0.0322` | `0.210` | `0.348` | `0.1991` | `0.2772` | — |
| `Exp G` MM Bi-GRU (`32/7/7`, 5-seed) | `0.6776` | **`0.6316 ± 0.0130`** | `0.5463 ± 0.0475` | `0.215` | `0.571` | `0.3074` | `0.3374` | `0.6651` |
| `Exp H` MM+Attn (`32/7/7`, 5-seed) | `0.6307` | `0.6006 ± 0.0202` | `0.5110 ± 0.0305` | `0.182` | `0.561` | `0.3594` | `0.2855` | — |
| **`G-Raw` (M5B 46-Subj OOF, 3-seed)** | **`0.7259 ± 0.0039`** | **`0.5995 ± 0.0020`** | **`0.5990 ± 0.0026`** | **`0.3709`** | **`0.3760`** | **`0.1770`** | `0.3380` | **`0.6767`** |
| `G-CausalL2` (M5B 46-Subj OOF, 3-seed) | `0.7263 ± 0.0100` | `0.5924 ± 0.0092` | `0.5934 ± 0.0101` | `0.3665` | `0.3557` | `0.1709` | **`0.3407`** | `0.6758` |

---

## 2. Confusion Matrices & Calibration Analysis

![Confusion Matrices](figures/fig3_candidate_b_confusion_matrices.png)

![Calibration Reliability Diagram](figures/fig4_calibration_reliability_diagram.png)

- **Class-Weighted Miscalibration (`Exp G` 2D, `32/7/7`):** `3.83:1` class weighting combined with `36.1%` (`val`) $\rightarrow$ `12.3%` (`test`) prevalence shift produced severe over-confidence above `0.20` (`ECE = 0.2444 ± 0.0568`, `Brier = 0.1968 ± 0.0413`; e.g., `0.8385` predicted vs. `0.2959` empirical in `[0.8, 0.9]`).
- **Full Inner-OOF Platt Calibration (M5B, `46` Subjects):** Switching to unweighted CE + 4-fold inner-OOF Platt scaling reduced `ECE` by **>10×** (`0.0248` for `G-Raw`, `0.0231` for `G-CausalL2`; 3-seed ensemble `0.0218` and `0.0205`) and lowered `Brier` to `0.1604` / `0.1603`, with frozen thresholds tightly clustered (`0.260–0.290` for `G-Raw`; `0.257–0.293` for `G-CausalL2`).

---

## 3. Subject-Level Generalization & Paired Comparison

- **2D `Exp G` (`7` Test Subjects):** `between_subject_p1_std = 0.2854`, `between_subject_bacc_std = 0.1006`. Subjects `337021` and `459999` received `0` positive predictions across all `5` seeds (`mean_prob1 = 0.042` and `0.034`), while `210059` generated `396` false positives (`mean_prob1 = 0.595`).
- **M5B (`46` Subjects):** `G-Raw` achieved `between_subj_std(mean_p1) = 0.0971`, `0_pos_subjs = 6/46`, `subj_BAcc = 0.5534 ± 0.0738 (n=42)`, `subj_FPR_std = 0.3277`, `subj_FNR_std = 0.3696`. Paired comparison across `42` subjects with both classes showed `G-Raw` outperformed `G-CausalL2` (`mean_diff = -0.0050 ± 0.0142`, `paired_t p = 0.0297`, `wilcoxon p = 0.0362`).
