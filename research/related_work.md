# Related Work

> [!IMPORTANT]
> **Citation Integrity Policy:** Per repository research standards, no external DOIs, author lists, publication years, or bibliographic details are invented from memory. Verified primary sources are cited in full below; any remaining unverified background references are explicitly marked `[CITATION NEEDED]`.

---

## 1. Learner Affect & Engagement Recognition Benchmarks

- **DAiSEE Dataset:** The Dataset for Affective States in E-Environments (Gupta et al., 2016) provides `10`-second webcam video clips of learners in e-learning settings annotated by crowd workers across four ordinal levels (`0` = Very Low, `1` = Low, `2` = High, `3` = Very High) for four affective dimensions: **Boredom**, **Engagement**, **Confusion**, and **Frustration**.
- **Affective Dynamics in Complex Learning:** Theoretical and empirical work on affective dynamics during complex learning (D'Mello & Graesser, 2012) models transitions among cognitive-affective states such as engagement, confusion, frustration, and boredom, motivating temporal sequence modeling over isolated frame snapshots.
- **Limitations of Ordinal Affect Labels:** Prior work on DAiSEE has noted severe class imbalance (especially in Engagement `0`/`1` and Frustration `2`/`3`), inter-annotator subjectivity, and the distinction between *perceived* affect in short clips versus *cognitive/pedagogical* engagement (Gupta et al., 2016; D'Mello & Graesser, 2012). `[CITATION NEEDED: additional DAiSEE label-noise benchmark studies]`

---

## 2. Facial Representation Backbones & Kinematic Features

- **AffectNet Pretrained EfficientNet-B0:** EfficientNet-B0 (Tan & Le, 2019) pretrained on the AffectNet facial expression, valence, and arousal database (Mollahosseini et al., 2019) provides `1280`-dimensional penultimate facial expression embeddings alongside `8`-class emotion and valence/arousal predictions. `[CITATION NEEDED: Savchenko, HSEmotion / EfficientNet-B0 AffectNet weights]`
- **MediaPipe FaceMesh Geometric Kinematics:** Real-time monocular facial surface geometry estimation (Kartynnik et al., 2019) enables browser-side extraction of `478` 3D landmarks. Derived geometric metrics—Eye Aspect Ratio (EAR), Mouth Aspect Ratio (MAR), gaze offset, and head pose (yaw, pitch, roll)—provide interpretable, low-dimensional (`12`-d) signals invariant to skin tone and static lighting, though limited in capturing subtle micro-expressions. `[CITATION NEEDED: Soukupova & Cech, EAR blink detection]`

---

## 3. Temporal Modeling & Multimodal Fusion

- **Recurrent Sequence Models (Bi-GRU / LSTM) & Attention:** Bidirectional Gated Recurrent Units aggregate frame-level representations over `10 s` (`50` frames @ `5.0 Hz`) windows. While additive temporal attention is often used to weight salient frames, empirical ablations in this repository (`Exp H` vs `Exp G`) show attention over `50` frames can overfit on small subject counts (`32` training subjects). `[CITATION NEEDED: Cho et al., GRU; Bahdanau et al., additive attention]`

---

## 4. Subject-Independent Evaluation, Calibration, and Identity Bias

- **Group-Stratified Nested Cross-Validation:** Evaluating affective models on random clip-level splits leaks subject identity across train and test sets. Subject-disjoint `StratifiedGroupKFold` nested CV is required to estimate generalization to unseen learners. `[CITATION NEEDED: Subject-independent affective computing evaluation protocols]`
- **Post-Hoc Probability Calibration:** Class-weighted training distorts posterior probabilities under prevalence shift. Platt scaling—fitting a logistic sigmoid on out-of-fold decision scores (Platt, 1999/2000)—and temperature scaling for modern neural networks (Guo et al., 2017) are standard post-hoc calibration remedies.

---

## 5. Verified References

1. D'Mello, S. K., & Graesser, A. C. (2012). *Dynamics of affective states during complex learning*. **Learning and Instruction**, 22(2), 145–157. DOI: `10.1016/j.learninstruc.2011.10.001`.
2. Guo, C., Pleiss, G., Sun, Y., & Weinberger, K. Q. (2017). *On Calibration of Modern Neural Networks*. **ICML 2017 (PMLR)**.
3. Gupta, A., D'Cunha, A., Awasthi, K. N., & Balasubramanian, V. N. (2016). *DAiSEE: Towards User Engagement Recognition in the Wild*. **arXiv:1609.01885**. DOI: `10.48550/arXiv.1609.01885`.
4. Kartynnik, Y., Ablavatski, A., Grishchenko, I., & Grundmann, M. (2019). *Real-time Facial Surface Geometry from Monocular Video on Mobile GPUs*. **arXiv:1907.06724** (CVPR Workshop on CV for AR/VR).
5. Mollahosseini, A., Hasani, B., & Mahoor, M. H. (2019). *AffectNet: A Database for Facial Expression, Valence, and Arousal Computing in the Wild*. **IEEE Transactions on Affective Computing**, 10(1), 18–31. DOI: `10.1109/TAFFC.2017.2740923`.
6. Platt, J. (1999/2000). *Probabilistic Outputs for Support Vector Machines and Comparisons to Regularized Likelihood Methods*. **Advances in Large Margin Classifiers**.
7. Tan, M., & Le, Q. V. (2019). *EfficientNet: Rethinking Model Scaling for Convolutional Neural Networks*. **ICML 2019 (PMLR)**.
