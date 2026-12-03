# Dataset Documentation

## 1. Corpus Overview (Experimental Artifact)

- **Source:** DAiSEE `Train/` subset (local preprocessed archives; no external classroom/e-learning dataset tested).
- **Total Clips:** `3,633` 10-second clips (`50` frames per clip at `5.0 Hz`, `0.2 s` interval).
- **Unique Subjects:** `46` subjects (`subject_id`s verified in [outer_folds_manifest.csv](experiment_configs/outer_folds_manifest.csv) and [candidate_a_subject_split_manifest.json](experiment_configs/candidate_a_subject_split_manifest.json)).
- **Face Detection Completeness ([feature_schema.json](experiment_configs/candidate_c_feature_schema.json)):**
  - Mean face presence across all `3,633 × 50 = 181,650` frames: `0.999785` (`99.98%`).
  - Clips with `100%` valid faces (`50/50` frames): `3,625 / 3,633` (`99.78%`).
  - Clips with partial face loss: `8 / 3,633` (`0.22%`).

---

## 2. Subject-Disjoint Splits

### 2.1 Fixed `32 / 7 / 7` Split (Candidates A, C, and B Milestones 2C–2E)
- **Train:** `32` subjects, `2,631` clips (`72.4%`)
- **Validation:** `7` subjects, `507` clips (`14.0%`, Binary Boredom prevalence `36.1%`)
- **Test:** `7` subjects, `495` clips (`13.6%`, Binary Boredom prevalence `12.3%`: `434` Low `{0,1}`, `61` High `{2,3}`)

### 2.2 5-Fold Outer `StratifiedGroupKFold` (Milestones 3 & 5B)
Generated from [daisee_outer_fold_distribution.csv](tables/daisee_outer_fold_distribution.csv) and visualized in [fig1_daisee_class_and_subject_distribution.png](figures/fig1_daisee_class_and_subject_distribution.png):

| Outer Fold | Subjects | Clips | Boredom 0 | Boredom 1 | Boredom 2 | Boredom 3 | Binary Pos (`{2,3}`) | Binary Prev |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0` | `9` | `699` | `261` | `297` | `124` | `17` | `141` | `20.17%` |
| `1` | `10` | `783` | `307` | `322` | `145` | `9` | `154` | `19.67%` |
| `2` | `9` | `723` | `278` | `317` | `119` | `9` | `128` | `17.70%` |
| `3` | `9` | `669` | `238` | `279` | `135` | `17` | `152` | `22.72%` |
| `4` | `9` | `759` | `315` | `282` | `146` | `16` | `162` | `21.34%` |
| **Total** | **`46`** | **`3,633`** | **`1,399`** | **`1,497`** | **`669`** | **`68`** | **`737`** | **`20.29%`** |

---

## 3. Target Definitions & Scarcity

- **`binary_boredom` (Primary):** `{0, 1} -> 0` (Low Boredom, `2,896` clips / `79.71%`), `{2, 3} -> 1` (High Boredom, `737` clips / `20.29%`).
- **4-Class Targets (`32/7/7` Test Support, `n = 495`):**
  - **Boredom:** `[259, 175, 57, 4]` (Class `3` has only `4` test clips).
  - **Engagement:** `[1, 9, 178, 307]` (Class `0` has `0` val clips and `1` test clip; Class `1` has `9` test clips).
  - **Confusion:** `[330, 127, 34, 4]`.
  - **Frustration:** `[410, 80, 4, 1]`.

![DAiSEE Class and Subject Distribution](figures/fig1_daisee_class_and_subject_distribution.png)
