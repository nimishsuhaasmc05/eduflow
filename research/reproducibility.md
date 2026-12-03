# Reproducibility Guide

## 1. Snapshotted Configs & Logs

- **Configs (`research/experiment_configs/`):**
  - `candidate_a_training_config.json`, `candidate_a_subject_split_manifest.json`
  - `candidate_c_feature_schema.json`
  - `candidate_b_2d_temporal_config.json`
  - `milestone3_config.json`, `outer_folds_manifest.csv`
  - `milestone5b_config.json`
  - `frontend_candidate_b_g_raw_config.json`
- **Logs (`research/experiment_logs/`):**
  - `2d_efg_training_log.jsonl`, `2d_h_training_log.jsonl`
  - `m3_training_log.jsonl`
  - `m5b_inner_training_log.jsonl`

---

## 2. Dataset & Artifact SHA256 Checksums

- `daisee_effnet_b0_50x1280_fp16.npz`: `465,519,252` bytes, SHA256 `9bcc7e011613e53079497a3f33441c935f5d998a7728eb8887948aa501b4d23e`
- `daisee_sequences_50x12.npz`: `7,078,042` bytes, SHA256 `e7666a7b977c4366bb4af2b1607aef92fd3804554fc3a8b0b026a792ebefd33a`
- `milestone5b_sha256_manifest.json`: Covers `377` Milestone 5B files (`120` checkpoints, `120` inner predictions, `40` scalers, `30` outer predictions, `30` inner OOF archives).

---

## 3. Exact Reproduction Commands

### Regenerate All Research Figures & Tables
```powershell
backend\.venv_new\Scripts\python.exe scratch/generate_research_artifacts.py
```

### Re-Run Candidate B Milestone 2D / 2E / Milestone 5B Audits
```powershell
backend\.venv_new\Scripts\python.exe ml/experiments/candidate_b_frozen_effnet/temporal/run_temporal_efg.py
backend\.venv_new\Scripts\python.exe ml/experiments/candidate_b_frozen_effnet/final_evaluation/run_final_evaluation.py
backend\.venv_new\Scripts\python.exe ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/evaluate_milestone5b.py
```

### Re-Run ONNX Export Recovery & ORT Parity Verification
```powershell
backend\.venv_new\Scripts\python.exe ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/export_recovery/export_and_package.py
scratch\.venv_ort\Scripts\python.exe ml/experiments/candidate_b_frozen_effnet/milestone5b_full_inner_oof/export_recovery/verify_ort_parity.py
```
