# EduFlow 2.0 — Affective & Engagement Research Evidence Package

**Status:** `RESEARCH_CANDIDATE` (`Promising but insufficiently validated` — **NOT production-ready**)  
**Primary Dataset:** DAiSEE `Train/` (`3,633` 10-second video clips across `46` unique subjects)  
**Primary Target:** `binary_boredom` (`{0,1}` Low Boredom vs `{2,3}` High Boredom)  
**Secondary / Exploratory Targets:** `four_class_boredom` (`{0,1,2,3}`), `four_class_engagement` (`{0,1,2,3}`), `Confusion`, `Frustration`

---

## Package Structure

| Document | Scope |
|---|---|
| [problem_statement.md](problem_statement.md) | Research problem, affective proxy vs. pedagogical state distinction, failure modes of heuristic baselines |
| [related_work.md](related_work.md) | Literature framing and explicit `[CITATION NEEDED]` placeholders (zero fabricated DOIs/citations) |
| [methodology.md](methodology.md) | End-to-end research methodology across Candidates A, B, and C, Nested CV, and causal normalization |
| [dataset_documentation.md](dataset_documentation.md) | DAiSEE `3,633`-clip / `46`-subject statistics, class imbalance, `32/7/7` vs 5-fold `StratifiedGroupKFold` |
| [preprocessing.md](preprocessing.md) | `5.0 Hz` (`50`-frame) extraction, MediaPipe 12-d kinematics, frozen EfficientNet-B0 `1280`-d embeddings, scaling |
| [model_architecture.md](model_architecture.md) | Candidate A (XGBoost), Candidate C (Bi-GRU), Candidate B (`Exp A–H`, `G-Raw`, `G-CausalL2`, `MultimodalExportBiGRU`) |
| [experimental_setup.md](experimental_setup.md) | Hardware/software environment, hyperparameters, seeds, loss functions, calibration & threshold protocols |
| [evaluation_results.md](evaluation_results.md) | Quantitative results, confusion matrices, calibration (ECE/Brier), and 46-subject generalization audit |
| [ablation_studies.md](ablation_studies.md) | Modality ablations, temporal attention (`Exp H`), frame subsampling (`5.0 -> 1.0 Hz`), embedding centering |
| [system_integration.md](system_integration.md) | EduFlow browser architecture (`affectNetService.ts`, `visionEngine.ts`), shadow-mode boundary, ONNX export parity |
| [limitations.md](limitations.md) | Six explicit scientific/empirical limitations blocking production deployment |
| [reproducibility.md](reproducibility.md) | Exact commands, SHA256 manifests, snapshotted configs/logs, and artifact generation script |

---

## Evidence Provenance & Epistemic Labels

Throughout this package, every claim is explicitly tagged into one of four categories:
- **Existing Implementation:** Code, models, or browser services already present in the repository prior to this research package.
- **New Implementation:** Research scripts, export recovery wrappers, and artifact-generation scripts created during the ML research milestones or this package.
- **Experimental Result:** Quantitative metrics directly measured and saved in `.json`, `.csv`, `.npz`, or `.jsonl` experiment artifacts.
- **Unverified Hypothesis:** Proposed explanations or future research directions not yet tested on held-out or external data.

---

## Key Snapshots

- **Figures:** `research/figures/fig1_*.png` through `fig6_*.png` (generated from saved artifacts via `scratch/generate_research_artifacts.py`)
- **Tables:** `research/tables/*.csv` and `*.json`
- **Configs:** `research/experiment_configs/`
- **Logs:** `research/experiment_logs/`
