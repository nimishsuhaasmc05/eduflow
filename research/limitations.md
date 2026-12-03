# Limitations & Deployment Blockers

Candidate B (`Exp G` / `G-Raw` / `G-CausalL2`) is classified as **`Promising but insufficiently validated`** and is **NOT ready for production deployment**. Six explicit limitations remain:

1. **Subject-Level Bias & Zero-Positive Subject Failure:**
   - Even with 5-fold Nested CV across `46` subjects (Milestone 5B), `G-Raw` exhibits `subj_FPR_std = 0.3277`, `subj_FNR_std = 0.3696`, and `6/46` subjects receiving **zero positive predictions** (`7/46` for `G-CausalL2`), alongside `1/46` receiving all-positive predictions.
   - Frozen AffectNet embeddings encode static subject appearance, lighting, and camera framing alongside dynamic facial expression. Neither `G-CausalL2` nor `G-Delta-Causal` resolved this without hurting accuracy.

2. **High Minority-Class False Negative Rate & Fold Variance:**
   - In Milestone 5B, `G-Raw` has `R(1) = 0.3760` (`FNR = 0.6240`) and drops to `R(1) = 0.1176` on Outer Fold 4 (`BAcc = 0.5408`).

3. **Minority Class Scarcity in 4-Class Targets:**
   - Engagement levels `0` (`n=1`) and `1` (`n=9`) in the `32/7/7` test split (`val` has `0` class-0 clips) and Boredom level `3` (`n=4` in `32/7/7` test; `68/3,633` overall) prevent reliable 4-class generalization claims on rare states.

4. **Lack of External Dataset Validation:**
   - All `3,633` clips originate from DAiSEE `Train/`. No independent external classroom, MOOC, or EduFlow webcam dataset has been evaluated.

5. **Affective Proxy $\neq$ Pedagogical State:**
   - DAiSEE labels are crowd-annotated perceived affective states of `10`-second clips without task, audio, or quiz-outcome context. They do **not** measure comprehension, attention, intelligence, or learning success.

6. **Unbenchmarked Browser WASM & Ensemble Packaging:**
   - All latency numbers (`4.23–4.48 ms` ONNX head; `2,286.0 ms` upstream CPU extraction) are Python CPU benchmarks. Browser `onnxruntime-web` WASM latency for dual-output `affectnet_enet_b0_dual.onnx` + `candidate_b_g_raw.onnx` at `1.0–5.0 Hz` and multi-fold ensemble packaging remain unverified.
