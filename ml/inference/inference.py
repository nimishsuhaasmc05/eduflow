"""
Inference Module Facade for EduFlow Affective ML Engine.
Exposes LearnerStatePredictor, PretrainedAffectNetClassifier, and PretrainedHFFaceEmotionClassifier
while maintaining complete backwards compatibility with previous callers.
"""

from ml.inference.learner_state_predictor import LearnerStatePredictor, predictor
from ml.models.affective_model import PretrainedAffectNetClassifier
from ml.models.hf_emotion_model import PretrainedHFFaceEmotionClassifier

# Backwards compatible alias for previous XGBoost classifier callers
XGBoostLearnerStateClassifier = LearnerStatePredictor
inference_service = predictor

__all__ = [
    "LearnerStatePredictor",
    "XGBoostLearnerStateClassifier",
    "PretrainedAffectNetClassifier",
    "PretrainedHFFaceEmotionClassifier",
    "predictor",
    "inference_service"
]
