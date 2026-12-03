"""
Tests for AffectNet EfficientNet-B0 Model Wrapper & Checkpoint Parity.
Stage 1 Validation:
1. Canonical 8-class label mapping.
2. Output dimensions (8 emotion probabilities + continuous Valence & Arousal).
3. Probability normalization (sum to 1.0, finite values).
4. PyTorch model weight & architecture integrity.
5. ONNX graph structural & weight parity (164 initializers, 10-dim output).
6. Robustness on invalid and out-of-distribution inputs (None, empty array, non-square BGR).
7. Non-punitive learner-state mapping verification.
"""

import os
import sys
import numpy as np
import pytest

# Ensure root directory is in sys.path
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from ml.models.affective_model import PretrainedAffectNetClassifier, AFFECTNET_EMOTIONS


@pytest.fixture(scope="module")
def classifier():
    clf = PretrainedAffectNetClassifier()
    assert clf.is_loaded, "PretrainedAffectNetClassifier failed to load checkpoint weights."
    return clf


def test_01_canonical_eight_class_label_mapping():
    """Verify exact canonical 8-class ordering matching HSEmotion checkpoint output weights."""
    expected_order = [
        "Anger", "Contempt", "Disgust", "Fear",
        "Happy", "Neutral", "Sad", "Surprise"
    ]
    assert AFFECTNET_EMOTIONS == expected_order, (
        f"AFFECTNET_EMOTIONS mismatch. Expected {expected_order}, got {AFFECTNET_EMOTIONS}"
    )


def test_02_model_output_dimensions_and_keys(classifier):
    """Verify output contains all required keys, exactly 8 emotion classes, and valence/arousal."""
    dummy_face = np.full((224, 224, 3), 128, dtype=np.uint8)
    res = classifier.predict_emotions(dummy_face)

    required_keys = [
        "primary_state", "confusion", "boredom", "engagement",
        "cognitive_load", "valence", "arousal", "raw_emotions"
    ]
    for key in required_keys:
        assert key in res, f"Missing key in prediction result: {key}"

    raw_emotions = res["raw_emotions"]
    assert len(raw_emotions) == 8, f"Expected 8 raw emotions, got {len(raw_emotions)}"
    for emo in AFFECTNET_EMOTIONS:
        assert emo in raw_emotions, f"Missing emotion key: {emo}"


def test_03_probability_normalization_and_finiteness(classifier):
    """Verify probabilities are strictly bounded in [0, 1] and sum to 1.0."""
    dummy_face = np.full((224, 224, 3), 160, dtype=np.uint8)
    res = classifier.predict_emotions(dummy_face)

    raw_emotions = res["raw_emotions"]
    prob_sum = sum(raw_emotions.values())
    assert abs(prob_sum - 1.0) < 1e-4, f"Emotion probabilities do not sum to 1.0: {prob_sum}"

    for emo, prob in raw_emotions.items():
        assert 0.0 <= prob <= 1.0, f"Probability for {emo} out of bounds: {prob}"
        assert np.isfinite(prob), f"Probability for {emo} is not finite: {prob}"

    assert np.isfinite(res["valence"]), "Valence is not finite"
    assert np.isfinite(res["arousal"]), "Arousal is not finite"


def test_04_onnx_weight_and_graph_parity():
    """Verify ONNX export has exact structural and classifier weight parity with PyTorch checkpoint."""
    import onnx
    from onnx import numpy_helper
    import torch

    onnx_path = os.path.join(ROOT_DIR, "ml", "models", "weights", "affectnet_enet_b0.onnx")
    assert os.path.exists(onnx_path), f"ONNX model missing at {onnx_path}"

    m = onnx.load(onnx_path)
    assert m.ir_version == 8, f"Unexpected ONNX IR version: {m.ir_version}"

    # Check input and output dimensions
    inp_dims = [d.dim_value or d.dim_param for d in m.graph.input[0].type.tensor_type.shape.dim]
    out_dims = [d.dim_value or d.dim_param for d in m.graph.output[0].type.tensor_type.shape.dim]
    assert inp_dims[1:] == [3, 224, 224], f"Unexpected ONNX input dimensions: {inp_dims}"
    assert out_dims[1] == 10, f"Expected 10 output dimensions (8 emotions + 2 VA), got {out_dims}"

    # Verify classifier weights are bit-for-bit identical
    pt_path = os.path.join(ROOT_DIR, "ml", "models", "weights", "enet_b0_8_va_mtl.pt")
    pt_model = torch.load(pt_path, map_location="cpu", weights_only=False)
    pt_sd = pt_model.state_dict() if hasattr(pt_model, "state_dict") else pt_model

    onnx_inits = {init.name: numpy_helper.to_array(init) for init in m.graph.initializer}
    assert "classifier.weight" in onnx_inits, "Missing classifier.weight in ONNX"
    assert "classifier.bias" in onnx_inits, "Missing classifier.bias in ONNX"

    pt_w = pt_sd["classifier.weight"].cpu().numpy()
    pt_b = pt_sd["classifier.bias"].cpu().numpy()
    onnx_w = onnx_inits["classifier.weight"]
    onnx_b = onnx_inits["classifier.bias"]

    diff_w = float(abs(pt_w - onnx_w).max())
    diff_b = float(abs(pt_b - onnx_b).max())
    assert diff_w == 0.0, f"Classifier weight mismatch between PyTorch and ONNX: {diff_w}"
    assert diff_b == 0.0, f"Classifier bias mismatch between PyTorch and ONNX: {diff_b}"


def test_05_robustness_on_invalid_inputs(classifier):
    """Verify graceful handling of None, empty, and non-standard image arrays."""
    # None input
    res_none = classifier.predict_emotions(None)
    assert res_none["primary_state"] == "FOCUSED", "None input did not return safe baseline"
    assert len(res_none["raw_emotions"]) == 8

    # Empty array
    res_empty = classifier.predict_emotions(np.zeros((0, 0, 3), dtype=np.uint8))
    assert res_empty["primary_state"] == "FOCUSED", "Empty input did not return safe baseline"

    # Non-square / arbitrary dimensions (e.g. 100x160)
    arb_face = np.full((100, 160, 3), 110, dtype=np.uint8)
    res_arb = classifier.predict_emotions(arb_face)
    assert "raw_emotions" in res_arb
    assert len(res_arb["raw_emotions"]) == 8
    assert abs(sum(res_arb["raw_emotions"].values()) - 1.0) < 1e-4


def test_06_educational_safety_non_punitive_mapping(classifier):
    """Verify that affective predictions do not declare lack of understanding or penalize learners."""
    test_face = np.full((224, 224, 3), 128, dtype=np.uint8)
    res = classifier.predict_emotions(test_face)

    # Allowed affective states per Section IV-C & Table II
    allowed_states = {"FOCUSED", "ENGAGED", "CONFUSED", "BORED", "DISTRACTED", "COGNITIVE_OVERLOAD"}
    assert res["primary_state"] in allowed_states, f"Unknown primary learner state: {res['primary_state']}"

    # Predictions provide supportive metrics only; no mastery score reduction fields exist
    forbidden_penalty_fields = ["mastery_penalty", "deduct_score", "failed_topic", "disqualified"]
    for field in forbidden_penalty_fields:
        assert field not in res, f"Punitive field found in affective output: {field}"
