import { AffectiveMetrics, ClosedLoopIntervention } from '../types';
import { affectiveApi } from './api';
import { learnerStateClassifier, LearnerState, LearnerContextState } from './learnerStateClassifier';
import { attentionMonitor } from './attentionMonitor';
import { api } from './api';

export type InterventionListener = (intervention: ClosedLoopIntervention) => void;

export interface LastInterventionRecord {
  interventionId: string;
  type: string;
  triggerReason: string;
  triggerScore: number;
  triggerTimestamp: number;
  resolved: boolean;
}

/**
 * CLOSED-LOOP CONTROLLER
 * ======================
 * Orchestrates the full DETECT → UNDERSTAND → DECIDE → INTERVENE → MEASURE cycle.
 * 
 * Guarantees:
 *   - No duplicate intervention while active intervention is pending
 *   - 60-second minimum cooldown to prevent spam
 *   - Preserves historical trigger context separate from live current attention
 */
export type InterventionLifecycleState =
  | 'IDLE'
  | 'ELIGIBLE'
  | 'REQUESTED'
  | 'GENERATED'
  | 'DISPLAYED'
  | 'ANSWERED'
  | 'SKIPPED'
  | 'FAILED';

export class ClosedLoopController {
  private listeners: InterventionListener[] = [];
  private lastTriggerTime: number = 0;
  private minTriggerIntervalMs: number = 300000; // 300 seconds cooldown between interventions
  private lastTelemetryTime: number = 0;
  private minTelemetryIntervalMs: number = 3000; // Throttle telemetry DB writes to max 1 per 3 seconds

  // Active intervention tracking for outcome measurement
  private activeInterventionId: string | null = null;
  private activeInterventionTime: number = 0;
  private outcomeTimerId: ReturnType<typeof setTimeout> | null = null;
  private lifecycleState: InterventionLifecycleState = 'IDLE';
  private isDestroyed: boolean = false;
  private evaluationGeneration: number = 0;

  // Historical record of most recent intervention (for explainable UI)
  private lastInterventionRecord: LastInterventionRecord | null = null;
  // Track delivered distraction quizzes in session (persisted across mounts/refreshes)
  private deliveredQuizCount: number = 0;
  private currentCourseId: number = 1;
  private currentModuleId: number = 1;

  private getStorageKey(courseId?: number, moduleId?: number): string {
    const c = courseId ?? this.currentCourseId;
    const m = moduleId ?? this.currentModuleId;
    return `eduflow_delivered_quizzes_c${c}_m${m}`;
  }

  public getDeliveredQuizCount(courseId?: number, moduleId?: number): number {
    try {
      const key = this.getStorageKey(courseId, moduleId);
      const val = sessionStorage.getItem(key) || localStorage.getItem(key);
      if (val !== null) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed)) return parsed;
      }
    } catch {}
    return this.deliveredQuizCount;
  }

  public setDeliveredQuizCount(count: number, courseId?: number, moduleId?: number) {
    this.deliveredQuizCount = count;
    try {
      const key = this.getStorageKey(courseId, moduleId);
      sessionStorage.setItem(key, String(count));
      localStorage.setItem(key, String(count));
    } catch {}
  }

  public resetEscalationCounter(courseId?: number, moduleId?: number) {
    this.setDeliveredQuizCount(0, courseId, moduleId);
  }

  // Backward compatibility aliases
  public getIneffectiveQuizCount(courseId?: number, moduleId?: number): number {
    return this.getDeliveredQuizCount(courseId, moduleId);
  }

  public setIneffectiveQuizCount(count: number, courseId?: number, moduleId?: number) {
    this.setDeliveredQuizCount(count, courseId, moduleId);
  }

  public resetIneffectiveCounter(courseId?: number, moduleId?: number) {
    this.resetEscalationCounter(courseId, moduleId);
  }

  public subscribe(listener: InterventionListener) {
    this.isDestroyed = false;
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public cleanup(): void {
    this.isDestroyed = true;
    this.evaluationGeneration++;
    if (this.outcomeTimerId !== null) {
      clearTimeout(this.outcomeTimerId);
      this.outcomeTimerId = null;
    }
    this.activeInterventionId = null;
    this.listeners = [];
    learnerStateClassifier.resetObservationTimer();
  }

  public dispose(): void {
    this.cleanup();
  }

  public async evaluateMetrics(
    courseId: number,
    moduleId: number,
    videoTimestamp: number,
    metrics: AffectiveMetrics
  ) {
    if (this.isDestroyed) return;
    if (attentionMonitor.isSimulationActive()) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }

    const gen = this.evaluationGeneration;
    const now = Date.now();

    this.currentCourseId = courseId;
    this.currentModuleId = moduleId;

    // Fetch live perceptual debug info
    const debug = attentionMonitor.getDebugInfo();
    const isFaceDetected =
      debug.calibrationState !== 'NO_FACE' &&
      metrics.primary_state !== 'INSUFFICIENT_DATA' &&
      metrics.attention !== null;
    const headPose = attentionMonitor.getSmoothedPose ? attentionMonitor.getSmoothedPose() : { yaw: 0, pitch: 0, roll: 0 };
    const gazeDirection = attentionMonitor.getGazeDirection ? attentionMonitor.getGazeDirection() : 'CENTER';

    // Classify learner state with 3-Layer Decoupled Architecture
    const stateInfo = learnerStateClassifier.classify(
      metrics,
      debug,
      isFaceDetected,
      gazeDirection,
      headPose.yaw,
      headPose.pitch
    );

    // Exclude unavailable observations from backend telemetry and local intervention triggers.
    // Missing webcam/face-loss must never be converted to 0.0 or trigger false interventions.
    if (
      metrics.primary_state === 'INSUFFICIENT_DATA' ||
      metrics.attention === null ||
      metrics.confusion === null ||
      metrics.boredom === null ||
      metrics.engagement === null ||
      metrics.distraction === null ||
      metrics.cognitive_load === null
    ) {
      return;
    }

    // Throttle HTTP POST calls unless 3 seconds passed
    if (now - this.lastTelemetryTime < this.minTelemetryIntervalMs) {
      return;
    }

    this.lastTelemetryTime = now;

    // Do NOT trigger new intervention if one is already active or in cooldown
    if (this.activeInterventionId) {
      return;
    }

    try {
      // Send telemetry payload to backend with decoupled learner context
      const intervention = await affectiveApi.sendTelemetry({
        course_id: courseId,
        module_id: moduleId,
        timestamp_seconds: videoTimestamp,
        attention: metrics.attention,
        confusion: metrics.confusion,
        boredom: metrics.boredom,
        engagement: metrics.engagement,
        distraction: metrics.distraction,
        cognitive_load: metrics.cognitive_load,
        learner_state: stateInfo.state,
        eye_state: debug.eyeState,
        blink_count: debug.blinkCount,
        recent_quiz_score: stateInfo.context.recentQuizScore ?? undefined,
      });

      if (this.isDestroyed || gen !== this.evaluationGeneration) {
        return;
      }

      if (intervention.action_required && (now - this.lastTriggerTime > this.minTriggerIntervalMs)) {
        this.lastTriggerTime = now;

        const deliveredCount = this.getDeliveredQuizCount(courseId, moduleId);
        const shouldEscalateToActivity = deliveredCount >= 3;

        let itype = intervention.intervention_type || 'MICRO_QUIZ';
        let msg = intervention.message;
        if (shouldEscalateToActivity) {
          itype = 'ATTENTION_ACTIVITY';
          msg = "Let's switch it up for a moment. Ready for a quick focus challenge to bring this idea into focus?";
          intervention.intervention_type = itype;
          intervention.message = msg;
        }

        const interventionId = (intervention as any).intervention_id || `INT-${Date.now().toString().slice(-6)}`;
        this.activeInterventionId = interventionId;
        this.activeInterventionTime = now;
        this.lifecycleState = 'DISPLAYED';

        // Record historical trigger context
        this.lastInterventionRecord = {
          interventionId,
          type: itype,
          triggerReason: shouldEscalateToActivity
            ? 'Level 2 Escalation (3 Delivered Quizzes)'
            : stateInfo.context.offTaskLikelihood === 'HIGH'
            ? 'Sustained Off-Task Behaviour'
            : stateInfo.context.knowledgeState === 'NEEDS_SUPPORT'
            ? 'Academic Knowledge Support'
            : 'Low Engagement',
          triggerScore: Math.round(metrics.attention * 100),
          triggerTimestamp: now,
          resolved: false,
        };

        // Schedule automatic outcome report after 60 seconds
        this.scheduleOutcomeReport(60000);

        // Dispatch via custom event for LearningPlayer
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('eduflow:intervention', {
            detail: {
              ...intervention,
              intervention_id: interventionId,
              timestamp: now,
              triggerScore: Math.round(metrics.attention * 100),
            }
          }));
        }

        this.notify(intervention);
      }
    } catch (err) {
      if (this.isDestroyed || gen !== this.evaluationGeneration) {
        return;
      }
      // Fallback: only trigger local intervention if sustained disengagement confirmed and cooldown met
      if (
        stateInfo.context.offTaskLikelihood === 'HIGH' &&
        stateInfo.context.offTaskDurationMs >= 4000 &&
        (now - this.lastTriggerTime > this.minTriggerIntervalMs) &&
        !this.activeInterventionId
      ) {
        this.lastTriggerTime = now;
        const interventionId = `INT-LOC-${Date.now().toString().slice(-6)}`;
        this.activeInterventionId = interventionId;

        const deliveredCount = this.getDeliveredQuizCount(courseId, moduleId);
        const isAttentionActivity = deliveredCount >= 3;
        const itype = isAttentionActivity ? 'ATTENTION_ACTIVITY' : 'MICRO_QUIZ';
        this.lifecycleState = 'DISPLAYED';

        this.lastInterventionRecord = {
          interventionId,
          type: itype,
          triggerReason: isAttentionActivity ? 'Level 2 Escalation (3 Delivered Quizzes)' : 'Sustained Off-Task Behaviour (4s+)',
          triggerScore: Math.round(metrics.attention * 100),
          triggerTimestamp: now,
          resolved: false,
        };

        const msg = isAttentionActivity
          ? "Let's switch it up for a moment. Ready for a quick focus challenge?"
          : 'Sustained off-task indicators observed. A quick interactive quiz can help re-engage!';

        this.notify({
          action_required: true,
          intervention_type: itype,
          message: msg,
          suggested_content: undefined
        });
      }
    }
  }

  /**
   * Report intervention outcome to backend (MEASURE phase).
   */
  public async reportInterventionOutcome(options?: {
    quizScore?: number;
    dismissed?: boolean;
  }) {
    if (!this.activeInterventionId) {
      // Even if no active intervention, reset observation timers to avoid instant re-trigger
      learnerStateClassifier.resetObservationTimer();
      this.lastTriggerTime = Date.now();
      return;
    }

    const interventionId = this.activeInterventionId;
    const lastType = this.lastInterventionRecord?.type || '';
    this.activeInterventionId = null;
    this.lastTriggerTime = Date.now(); // Start cooldown immediately

    // Reset temporal observation state so noisy frames right after dismissal don't re-trigger
    learnerStateClassifier.resetObservationTimer();

    if (this.outcomeTimerId) {
      clearTimeout(this.outcomeTimerId);
      this.outcomeTimerId = null;
    }

    if (this.lastInterventionRecord && this.lastInterventionRecord.interventionId === interventionId) {
      this.lastInterventionRecord.resolved = true;
    }

    const debug = attentionMonitor.getDebugInfo();
    const currentState = learnerStateClassifier.getCurrentState();
    const postAtt = Math.max(0, Math.min(1, debug.attentionScore / 100));

    // Track genuinely delivered quiz interventions in session
    if (lastType === 'ATTENTION_ACTIVITY') {
      // Completed/dismissed attention activity: reset escalation counter cleanly
      this.resetEscalationCounter(this.currentCourseId, this.currentModuleId);
      this.lifecycleState = options?.dismissed ? 'SKIPPED' : 'ANSWERED';
    } else if (lastType.includes('QUIZ')) {
      // Increment delivered quiz count upon genuine delivery & completion/skip
      const nextCount = this.getDeliveredQuizCount(this.currentCourseId, this.currentModuleId) + 1;
      this.setDeliveredQuizCount(nextCount, this.currentCourseId, this.currentModuleId);
      this.lifecycleState = options?.dismissed ? 'SKIPPED' : 'ANSWERED';
    }

    try {
      await api.post('/affective/intervention-outcome', {
        intervention_id: interventionId,
        post_attention: postAtt,
        post_confusion: 0.15,
        post_state: currentState,
        post_engagement: Math.max(0, Math.min(1, (debug.attentionScore / 100) * 0.9)),
        quiz_score: options?.quizScore ?? null,
      });
    } catch (err) {
      console.warn('[ClosedLoop] Failed to report intervention outcome:', err);
    }
  }

  /**
   * Manually enforce/refresh cooldown (e.g. when learner dismisses quiz or completes activity)
   */
  public resetInterventionCooldown() {
    this.lastTriggerTime = Date.now();
    this.activeInterventionId = null;
    if (this.outcomeTimerId) {
      clearTimeout(this.outcomeTimerId);
      this.outcomeTimerId = null;
    }
    learnerStateClassifier.resetObservationTimer();
  }

  private scheduleOutcomeReport(delayMs: number) {
    if (this.outcomeTimerId) {
      clearTimeout(this.outcomeTimerId);
    }
    this.outcomeTimerId = setTimeout(() => {
      this.reportInterventionOutcome();
    }, delayMs);
  }

  public getActiveInterventionId(): string | null {
    return this.activeInterventionId;
  }

  public getLastInterventionRecord(): LastInterventionRecord | null {
    return this.lastInterventionRecord;
  }

  public getLifecycleState(): InterventionLifecycleState {
    return this.lifecycleState;
  }

  public setLifecycleState(state: InterventionLifecycleState): void {
    this.lifecycleState = state;
  }

  public getDiagnostics() {
    const debug = attentionMonitor.getDebugInfo();
    const state = learnerStateClassifier.getCurrentState();
    return {
      timestamp: Date.now(),
      lifecycleState: this.lifecycleState,
      activeInterventionId: this.activeInterventionId,
      deliveredQuizCount: this.getDeliveredQuizCount(this.currentCourseId, this.currentModuleId),
      escalationStatus: this.getDeliveredQuizCount(this.currentCourseId, this.currentModuleId) >= 3 ? 'ESCALATE_TO_ACTIVITY' : 'QUIZ_INTERVENTION',
      cooldownRemainingMs: Math.max(0, this.minTriggerIntervalMs - (Date.now() - this.lastTriggerTime)),
      lastInterventionRecord: this.lastInterventionRecord,
      attentionScore: debug.attentionScore,
      learnerState: state,
      probableDistractionDurationMs: debug.probableDistractionDurationMs,
      isProbableOffscreenDistraction: debug.isProbableOffscreenDistraction,
      gazeScore: debug.gazeScore,
      headPoseScore: debug.headPoseScore,
      courseId: this.currentCourseId,
      moduleId: this.currentModuleId,
    };
  }

  private notify(intervention: ClosedLoopIntervention) {
    this.listeners.forEach((listener) => listener(intervention));
  }
}

export const closedLoopController = new ClosedLoopController();

if (typeof window !== 'undefined') {
  (window as any).__EDUFLOW_DIAGNOSTICS__ = () => closedLoopController.getDiagnostics();
}
