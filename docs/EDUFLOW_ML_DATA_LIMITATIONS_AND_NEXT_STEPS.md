# EduFlow 2.0 — ML Data Bottleneck Investigation & Next Steps

**Date:** 2026-11-30  
**Reference Shadow Model Retained:** **Candidate C v2a** (`frontend/public/models/candidate_c_multimodal_v2_bundle.json`)  
**Evidence Artifacts:** `ml/experiments/candidate_d_ml_improvement/data_bottleneck_analysis.json`, `ordinal_and_uncertainty.json`, `dataset_audit.json`

---

## 1. Current Performance & Data Bottleneck Diagnosis

Further hyperparameter or architecture tuning on the current `3,633`-clip (`46`-subject) DAiSEE subset has hit a **data and label-noise ceiling**. Candidate C v2a achieves `bal_acc = 0.3630` (`5`-fold GroupKFold) and `0.3188` (`7`-subject held-out test), and none of the 11 Candidate D ablations/architectures reliably outperformed it on unseen subjects.

Four structural causes explain this ceiling:

1. **Extreme Minority-Class Subject Concentration:**
   - **Engagement = 0:** `27` clips total, present in only `11/46` subjects; **`3` subjects contribute `62.96%`** of all samples.
   - **Frustration = 3:** `24` clips total, present in only `11/46` subjects; **`3` subjects contribute `66.67%`** of all samples.
   - **Confusion = 3:** `41` clips across `19/46` subjects (`41.46%` from top `3` subjects).
   - **Boredom = 3:** `99` clips across `28/46` subjects (`44.44%` from top `3` subjects).
   When two-thirds of a rare class come from 3 individuals, any classifier learns subject-specific appearance rather than generalizable behaviour.
2. **Severe Inter-Subject Variance:** Out-of-fold `cand_c_v2a` balanced accuracy spans `0.1875` to `0.6250` on Engagement, `0.1306` to `0.6846` on Boredom, and `0.0192` to `0.6685` on Frustration across subjects (`>= 10` clips).
3. **High Temporal Label Noise Across Adjacent 10s Clips:** Within the same subject sorted by clip ID, adjacent 10-second clips share the exact same label only `44.24%` of the time for Boredom (`14.16%` jump by `>= 2` ordinal levels), `53.55%` for Engagement, `56.18%` for Confusion, and `66.13%` for Frustration.
4. **Observation Sensitivity:** Prediction errors correlate negatively with `mean_ear` on Engagement (`r = -0.1607`) and Boredom (`r = -0.1283`) — squinting/downward gaze degrades predictions — and with `head_stability_score` on Frustration (`r = -0.0986`) and `effnet_norm` (`r = +0.1086`).

---

## 2. Per-Class Evidence (Out-of-Fold `46`-Subject `cand_c_v2a`)
- **Engagement** (`MAE = 0.6298`): Strongest separation between Low (`0,1`) and High (`2,3`), with `2` vs `3` boundary accounting for most confusion (`655` true-2 predicted as 3; `547` true-3 predicted as 2).
- **Boredom** (`MAE = 0.8596`): Highest ordinal MAE; class `3` (`99` clips) gets `25/99` (`25.3%`) recall, often confused with `1` (`33`) and `2` (`24`).
- **Confusion** (`MAE = 0.6939`): Class `2` (`246` clips) gets `101/246` (`41.1%`) recall, while `467` true-0 clips are false-alarmed as `2`.
- **Frustration** (`MAE = 0.7247`): Weakest dimension (`25/105` recall on class `2`, `4/24` on class `3`), because `77.87%` of all clips are class `0` and subtle frustration cues are underrepresented.

---

## 3. Dataset Expansion Opportunities & Access Restrictions
| Dataset | Usable Raw Video | Subjects | Behavioural Labels & Compatibility | License & Access Gate |
| :--- | :---: | :---: | :--- | :--- |
| **Remaining DAiSEE** | `~5,292` clips (of `8,925` labeled) | `+66` (`112` total) | Exact match (`0..3` Engagement, Boredom, Confusion, Frustration) | Non-commercial academic agreement form via IIT Hyderabad (`~15 GB`); **manual approval required** |
| **EngageNet (WACV 2024)** | `11,300+` clips | `127` | 4-level Engagement only (compatible with Engagement; lacks Boredom/Confusion/Frustration) | Academic request to authors (`abhinav@iitrpr.ac.in`); **manual approval required** |
| **Kaur (Engagement in the Wild)** | `~200` videos | `~80` | Engagement levels; limited sample count | Academic request / research use |
| **CMOSE (`cwuau/CMOSE`)** | `0` raw videos in HF repo | `102` | `58` JSON rating/text/audio metadata files only under `cc-by-sa-4.0` | **Not usable as raw webcam video training data** |

---

## 4. Targeted Experiments: Ordinal Prediction & Uncertainty Abstention
Tested on the exact `46`-subject 5-fold GroupKFold (`test_ordinal_and_uncertainty.py`):

1. **Ordinal (`y >= 1, y >= 2, y >= 3`) vs. Multiclass `cand_c_v2a`:**
   - Ordinal modeling improved **Spearman rank correlation on all 4 targets** (Engagement `0.2452 → 0.2502`, Boredom `0.2287 → 0.2478`, Confusion `0.2165 → 0.2555`, Frustration `0.1200 → 0.1486`) and reduced **MAE** on Boredom (`0.7826 → 0.7333`), Confusion (`0.7610 → 0.7142`), and Frustration (`0.7830 → 0.7123`).
2. **Selective Prediction (Calibrated Uncertainty Abstention via `max_prob`):**
   - Abstaining on the most uncertain predictions monotonically improves operational binary AUC and accuracy across all 4 dimensions:
     - **Engagement:** `AUC 0.6977` (`100%` coverage) → `0.7432` (`50%`) → **`0.7623`** (`25%` coverage; acc `0.4652 → 0.5523`)
     - **Boredom:** `AUC 0.6648` (`100%`) → `0.6946` (`50%`) → **`0.7193`** (`25%`)
     - **Confusion:** `AUC 0.6507` (`100%`) → `0.6760` (`50%`) → **`0.6887`** (`25%`; acc `0.4988 → 0.5875`)
     - **Frustration:** `AUC 0.6027` (`100%`) → `0.6478` (`50%`) → **`0.6499`** (`25%`; acc `0.4905 → 0.6029`)

---

## 5. Verdict & Realistic Next-Phase Recommendation
- **Is further model tuning justified on the current `46`-subject subset?** **No.** Exhaustive feature ablations and architecture searches (`Candidate C v1/v2` and `Candidate D`) confirm that `46` subjects with `24`–`41` extreme-minority clips cannot support higher 4-class generalization without overfitting.
- **Realistic Expected Gains:**
  - **Without new data:** Adding **confidence-gated abstention** (`UNCERTAIN` when `max_prob` is low) + **ordinal scoring** can raise effective operational AUC on confident windows by `+0.04` to `+0.07` without inflating false alarms.
  - **With full DAiSEE (`112` subjects) + EngageNet (`127` subjects):** Expanding to `> 200` subjects is realistically required to push 4-class balanced accuracy above `0.45–0.50` and operational binary AUC above `0.75–0.80` on Engagement/Boredom.
- **Recommended Next Step:** Obtain manual academic approval for the remaining `5,292` DAiSEE clips and `EngageNet`, re-extract `50×1280` + `50×12` features with identical parity scripts, and evaluate ordinal + uncertainty-calibrated Candidate C v2 on the expanded `112+` subject cohort.
