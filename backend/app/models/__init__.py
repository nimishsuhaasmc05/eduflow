from app.models.user import User
from app.models.course import Course, Module, Enrollment
from app.models.quiz import Quiz, QuizQuestion, QuizAttempt, ProctoringEvent, ProctoringRetryApproval
from app.models.affective import AffectiveTelemetry
from app.models.analytics import AuditLog, AIReport
from app.models.learner_profile import LearnerProfile
from app.models.intervention_log import InterventionLog
from app.models.live_class import (
    LiveClass, LiveClassParticipant, ClassEngagementSample,
    ClassEvent, ClassQuiz, ClassQuizAttempt, ClassReport
)
from app.models.explainer import VideoExplainerInteraction
from app.models.ai_video import AIGeneratedVideo
from app.models.multimodal_adaptive import MultimodalSnapshot, AdaptiveLearningReport
from app.models.learning_signals import LearningSignalEvent, ComprehensionFeedback, AdaptiveDecisionLog
from app.models.prerequisite import CourseConceptPrerequisite
from app.models.revision_task import AdaptiveRevisionTask
from app.models.practice import AdaptivePracticeSession, StudentQuestionHistory, InterventionOutcomeEvaluation
from app.models.adaptive_checkin import AdaptiveCheckinSession
from app.models.refresh_session import RevokedRefreshToken, RevokedUserSession
from app.models.student_calendar import StudentCalendarEvent

