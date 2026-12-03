/**
 * In-Memory Shadow Challenger QA Diagnostics Store
 *
 * Strictly browser-local and session-scoped:
 * - Never uploads or stores raw webcam frames, video, face crops, or embeddings.
 * - Never sends predictions to analytics, backend APIs, or third-party services.
 * - Increments `sessionId` on reset so stale async callbacks are ignored.
 */

import type { CandidateATarget } from './candidateAService';
import type { CandidateCPrediction } from './candidateCService';
import type { CandidateEPrediction } from './candidateEService';
import type { MLModelStatus } from './visionEngine';
import type { WebcamStatus } from '../types';

export const QA_TARGETS: readonly CandidateATarget[] = [
  'Engagement',
  'Boredom',
  'Confusion',
  'Frustration',
] as const;

export interface LatencyStats {
  count: number;
  sumMs: number;
  meanMs: number;
  maxMs: number;
  lastMs: number;
}

export type Histogram4 = [number, number, number, number];

export interface ShadowLifecycleEvent {
  timestampMs: number;
  type:
    | 'SESSION_RESET'
    | 'CAMERA_CONNECTED'
    | 'CAMERA_OFFLINE'
    | 'PERMISSION_DENIED'
    | 'CAMERA_ERROR'
    | 'FACE_DETECTED'
    | 'FACE_LOST'
    | 'TAB_HIDDEN'
    | 'TAB_RESTORED'
    | 'MODEL_ERROR';
  detail: string;
}

export interface ShadowQaSnapshot {
  sessionId: number;
  startedAtMs: number;
  modelVersions: {
    candidateCExpanded: string | null;
    candidateEExpanded: string | null;
  };
  validInferenceWindows: {
    production: number;
    candidateCExpanded: number;
    candidateEExpanded: number;
  };
  insufficientDataWindows: {
    candidateCExpanded: number;
    candidateEExpanded: number;
  };
  oodWindows: {
    candidateCExpanded: number;
    candidateEExpanded: number;
  };
  consecutiveFlips: {
    candidateCExpanded: number;
    candidateEExpanded: number;
  };
  abstention: {
    candidateEAnyUncertainWindows: number;
    candidateEAllUncertainWindows: number;
  };
  faceLossEvents: number;
  inferenceErrors: {
    candidateCExpanded: number;
    candidateEExpanded: number;
    affectNet: number;
    camera: number;
    lastError: string | null;
  };
  comparison: {
    comparedWindows: number;
    anyDimensionDisagreements: number;
    perTargetDisagreements: Record<CandidateATarget, number>;
  };
  latency: {
    candidateCExpanded: LatencyStats;
    candidateEExpanded: LatencyStats;
  };
  distributions: {
    candidateCExpanded: Record<CandidateATarget, Histogram4>;
    candidateEExpanded: Record<CandidateATarget, Histogram4>;
    candidateEUncertainCounts: Record<CandidateATarget, number>;
  };
  lifecycleEvents: ShadowLifecycleEvent[];
}

export interface ShadowQaObservationInput {
  sessionId?: number;
  webcamStatus: WebcamStatus;
  faceDetected: boolean;
  isTabHidden: boolean;
  errorMessage: string | null;
  productionHasMeasurement: boolean;
  affectNetStatus: MLModelStatus;
  candidateCExpandedStatus: MLModelStatus;
  candidateEExpandedStatus: MLModelStatus;
  candidateCExpanded: CandidateCPrediction | null;
  candidateEExpanded: CandidateEPrediction | null;
}

function emptyLatency(): LatencyStats {
  return { count: 0, sumMs: 0, meanMs: 0, maxMs: 0, lastMs: 0 };
}

function emptyDistributions(): Record<CandidateATarget, Histogram4> {
  return {
    Engagement: [0, 0, 0, 0],
    Boredom: [0, 0, 0, 0],
    Confusion: [0, 0, 0, 0],
    Frustration: [0, 0, 0, 0],
  };
}

function emptyTargetCounts(): Record<CandidateATarget, number> {
  return {
    Engagement: 0,
    Boredom: 0,
    Confusion: 0,
    Frustration: 0,
  };
}

const MAX_LIFECYCLE_EVENTS = 50;

export class ShadowQaDiagnosticsStore {
  private sessionId = 1;
  private startedAtMs = Date.now();
  private modelVersions = {
    candidateCExpanded: null as string | null,
    candidateEExpanded: null as string | null,
  };
  private validInferenceWindows = { production: 0, candidateCExpanded: 0, candidateEExpanded: 0 };
  private insufficientDataWindows = { candidateCExpanded: 0, candidateEExpanded: 0 };
  private oodWindows = { candidateCExpanded: 0, candidateEExpanded: 0 };
  private consecutiveFlips = { candidateCExpanded: 0, candidateEExpanded: 0 };
  private abstention = { candidateEAnyUncertainWindows: 0, candidateEAllUncertainWindows: 0 };
  private faceLossEvents = 0;
  private inferenceErrors = {
    candidateCExpanded: 0,
    candidateEExpanded: 0,
    affectNet: 0,
    camera: 0,
    lastError: null as string | null,
  };
  private comparison = {
    comparedWindows: 0,
    anyDimensionDisagreements: 0,
    perTargetDisagreements: emptyTargetCounts(),
  };
  private latency = {
    candidateCExpanded: emptyLatency(),
    candidateEExpanded: emptyLatency(),
  };
  private distributions = {
    candidateCExpanded: emptyDistributions(),
    candidateEExpanded: emptyDistributions(),
    candidateEUncertainCounts: emptyTargetCounts(),
  };
  private lifecycleEvents: ShadowLifecycleEvent[] = [];

  private prevWebcamStatus: WebcamStatus = 'OFFLINE';
  private prevFaceDetected = false;
  private prevTabHidden = false;
  private lastCTimestamp = -1;
  private lastETimestamp = -1;
  private lastProdSampleMs = -1;
  private prevCLevels: number[] | null = null;
  private prevELevels: number[] | null = null;
  private prevCStatus: MLModelStatus = 'UNINITIALIZED';
  private prevEStatus: MLModelStatus = 'UNINITIALIZED';
  private prevAffectNetStatus: MLModelStatus = 'UNINITIALIZED';

  public getSessionId(): number {
    return this.sessionId;
  }

  public resetSession(nowMs: number = Date.now()): ShadowQaSnapshot {
    this.sessionId += 1;
    this.startedAtMs = nowMs;
    this.modelVersions = { candidateCExpanded: null, candidateEExpanded: null };
    this.validInferenceWindows = { production: 0, candidateCExpanded: 0, candidateEExpanded: 0 };
    this.insufficientDataWindows = { candidateCExpanded: 0, candidateEExpanded: 0 };
    this.oodWindows = { candidateCExpanded: 0, candidateEExpanded: 0 };
    this.consecutiveFlips = { candidateCExpanded: 0, candidateEExpanded: 0 };
    this.abstention = { candidateEAnyUncertainWindows: 0, candidateEAllUncertainWindows: 0 };
    this.faceLossEvents = 0;
    this.inferenceErrors = {
      candidateCExpanded: 0,
      candidateEExpanded: 0,
      affectNet: 0,
      camera: 0,
      lastError: null,
    };
    this.comparison = {
      comparedWindows: 0,
      anyDimensionDisagreements: 0,
      perTargetDisagreements: emptyTargetCounts(),
    };
    this.latency = {
      candidateCExpanded: emptyLatency(),
      candidateEExpanded: emptyLatency(),
    };
    this.distributions = {
      candidateCExpanded: emptyDistributions(),
      candidateEExpanded: emptyDistributions(),
      candidateEUncertainCounts: emptyTargetCounts(),
    };
    this.lifecycleEvents = [];
    this.prevWebcamStatus = 'OFFLINE';
    this.prevFaceDetected = false;
    this.prevTabHidden = false;
    this.lastCTimestamp = -1;
    this.lastETimestamp = -1;
    this.lastProdSampleMs = -1;
    this.prevCLevels = null;
    this.prevELevels = null;
    this.prevCStatus = 'UNINITIALIZED';
    this.prevEStatus = 'UNINITIALIZED';
    this.prevAffectNetStatus = 'UNINITIALIZED';
    this.pushEvent(nowMs, 'SESSION_RESET', `QA session #${this.sessionId} started (in-memory only)`);
    return this.getSnapshot();
  }

  private pushEvent(timestampMs: number, type: ShadowLifecycleEvent['type'], detail: string): void {
    this.lifecycleEvents.unshift({ timestampMs, type, detail });
    if (this.lifecycleEvents.length > MAX_LIFECYCLE_EVENTS) {
      this.lifecycleEvents.length = MAX_LIFECYCLE_EVENTS;
    }
  }

  private recordLatency(bucket: LatencyStats, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    bucket.count += 1;
    bucket.sumMs += ms;
    bucket.meanMs = bucket.sumMs / bucket.count;
    bucket.maxMs = Math.max(bucket.maxMs, ms);
    bucket.lastMs = ms;
  }

  public recordObservation(obs: ShadowQaObservationInput, nowMs: number = Date.now()): ShadowQaSnapshot {
    if (obs.sessionId !== undefined && obs.sessionId !== this.sessionId) {
      return this.getSnapshot();
    }

    // Lifecycle transitions
    if (obs.webcamStatus !== this.prevWebcamStatus) {
      if (obs.webcamStatus === 'CONNECTED') {
        this.pushEvent(nowMs, 'CAMERA_CONNECTED', 'Webcam stream connected');
      } else if (obs.webcamStatus === 'PERMISSION_DENIED') {
        this.inferenceErrors.camera += 1;
        this.inferenceErrors.lastError = obs.errorMessage || 'Camera permission denied';
        this.pushEvent(nowMs, 'PERMISSION_DENIED', this.inferenceErrors.lastError);
      } else if (obs.webcamStatus === 'ERROR' || obs.webcamStatus === 'INSECURE_CONTEXT') {
        this.inferenceErrors.camera += 1;
        this.inferenceErrors.lastError = obs.errorMessage || `Camera ${obs.webcamStatus}`;
        this.pushEvent(nowMs, 'CAMERA_ERROR', this.inferenceErrors.lastError);
      } else if (obs.webcamStatus === 'OFFLINE' && this.prevWebcamStatus === 'CONNECTED') {
        this.pushEvent(nowMs, 'CAMERA_OFFLINE', obs.errorMessage || 'Webcam stopped/disconnected');
      }
      this.prevWebcamStatus = obs.webcamStatus;
    }

    if (obs.isTabHidden !== this.prevTabHidden) {
      this.pushEvent(
        nowMs,
        obs.isTabHidden ? 'TAB_HIDDEN' : 'TAB_RESTORED',
        obs.isTabHidden ? 'Tab hidden; shadow inference suspended' : 'Tab restored'
      );
      this.prevTabHidden = obs.isTabHidden;
    }

    if (obs.webcamStatus === 'CONNECTED' && !obs.isTabHidden) {
      if (!obs.faceDetected && this.prevFaceDetected) {
        this.faceLossEvents += 1;
        this.pushEvent(nowMs, 'FACE_LOST', 'Face temporarily lost during active session');
      } else if (obs.faceDetected && !this.prevFaceDetected) {
        this.pushEvent(nowMs, 'FACE_DETECTED', 'Face landmarks detected');
      }
      this.prevFaceDetected = obs.faceDetected;

      if (obs.productionHasMeasurement && (this.lastProdSampleMs < 0 || nowMs - this.lastProdSampleMs >= 180)) {
        this.lastProdSampleMs = nowMs;
        this.validInferenceWindows.production += 1;
      }
    } else {
      this.prevFaceDetected = false;
    }

    // Model loading errors
    if (obs.affectNetStatus === 'ERROR' && this.prevAffectNetStatus !== 'ERROR') {
      this.inferenceErrors.affectNet += 1;
      this.inferenceErrors.lastError = 'AffectNet backbone initialization/inference error';
      this.pushEvent(nowMs, 'MODEL_ERROR', this.inferenceErrors.lastError);
    }
    this.prevAffectNetStatus = obs.affectNetStatus;

    if (obs.candidateCExpandedStatus === 'ERROR' && this.prevCStatus !== 'ERROR') {
      this.inferenceErrors.candidateCExpanded += 1;
      this.inferenceErrors.lastError = 'Candidate C v2a Expanded load error';
      this.pushEvent(nowMs, 'MODEL_ERROR', this.inferenceErrors.lastError);
    }
    this.prevCStatus = obs.candidateCExpandedStatus;

    if (obs.candidateEExpandedStatus === 'ERROR' && this.prevEStatus !== 'ERROR') {
      this.inferenceErrors.candidateEExpanded += 1;
      this.inferenceErrors.lastError = 'Candidate E Smooth Ord Expanded load error';
      this.pushEvent(nowMs, 'MODEL_ERROR', this.inferenceErrors.lastError);
    }
    this.prevEStatus = obs.candidateEExpandedStatus;

    // Candidate C window observation (deduped by timestamp)
    const predC = obs.candidateCExpanded;
    let newCSuccess = false;
    if (predC?.model_version) {
      this.modelVersions.candidateCExpanded = predC.model_version;
    }
    if (predC && predC.timestamp !== this.lastCTimestamp) {
      this.lastCTimestamp = predC.timestamp;
      if (predC.status === 'SUCCESS') {
        this.validInferenceWindows.candidateCExpanded += 1;
        if (predC.is_ood) {
          this.oodWindows.candidateCExpanded += 1;
        }
        this.recordLatency(this.latency.candidateCExpanded, predC.latency_ms);
        const curLevels: number[] = [];
        for (const t of QA_TARGETS) {
          const lvl = predC.states[t]?.level ?? 0;
          curLevels.push(lvl);
          if (lvl >= 0 && lvl <= 3) {
            this.distributions.candidateCExpanded[t][lvl] += 1;
          }
        }
        if (this.prevCLevels && curLevels.some((l, i) => l !== this.prevCLevels![i])) {
          this.consecutiveFlips.candidateCExpanded += 1;
        }
        this.prevCLevels = curLevels;
        newCSuccess = true;
      } else if (predC.status === 'ERROR') {
        this.inferenceErrors.candidateCExpanded += 1;
        this.inferenceErrors.lastError = predC.error || 'Candidate C inference error';
      } else {
        this.insufficientDataWindows.candidateCExpanded += 1;
      }
    }

    // Candidate E window observation (deduped by timestamp)
    const predE = obs.candidateEExpanded;
    let newESuccess = false;
    if (predE?.model_version) {
      this.modelVersions.candidateEExpanded = predE.model_version;
    }
    if (predE && predE.timestamp !== this.lastETimestamp) {
      this.lastETimestamp = predE.timestamp;
      if (predE.status === 'SUCCESS') {
        this.validInferenceWindows.candidateEExpanded += 1;
        if (predE.is_ood) {
          this.oodWindows.candidateEExpanded += 1;
        }
        if (predE.uncertain_count > 0) {
          this.abstention.candidateEAnyUncertainWindows += 1;
        }
        if (predE.uncertain_count >= 4) {
          this.abstention.candidateEAllUncertainWindows += 1;
        }
        this.recordLatency(this.latency.candidateEExpanded, predE.latency_ms);
        const curLevels: number[] = [];
        for (const t of QA_TARGETS) {
          const st = predE.states[t];
          const lvl = st?.level ?? 0;
          curLevels.push(lvl);
          if (lvl >= 0 && lvl <= 3) {
            this.distributions.candidateEExpanded[t][lvl] += 1;
          }
          if (st?.isUncertain) {
            this.distributions.candidateEUncertainCounts[t] += 1;
          }
        }
        if (this.prevELevels && curLevels.some((l, i) => l !== this.prevELevels![i])) {
          this.consecutiveFlips.candidateEExpanded += 1;
        }
        this.prevELevels = curLevels;
        newESuccess = true;
      } else if (predE.status === 'ERROR') {
        this.inferenceErrors.candidateEExpanded += 1;
        this.inferenceErrors.lastError = predE.error || 'Candidate E inference error';
      } else {
        this.insufficientDataWindows.candidateEExpanded += 1;
      }
    }

    // Disagreement tracking when both challengers have valid SUCCESS predictions
    if ((newCSuccess || newESuccess) && predC?.status === 'SUCCESS' && predE?.status === 'SUCCESS') {
      this.comparison.comparedWindows += 1;
      let anyDiff = false;
      for (const t of QA_TARGETS) {
        if (predC.states[t].level !== predE.states[t].level) {
          this.comparison.perTargetDisagreements[t] += 1;
          anyDiff = true;
        }
      }
      if (anyDiff) {
        this.comparison.anyDimensionDisagreements += 1;
      }
    }

    return this.getSnapshot();
  }

  public getSnapshot(): ShadowQaSnapshot {
    return {
      sessionId: this.sessionId,
      startedAtMs: this.startedAtMs,
      modelVersions: { ...this.modelVersions },
      validInferenceWindows: { ...this.validInferenceWindows },
      insufficientDataWindows: { ...this.insufficientDataWindows },
      oodWindows: { ...this.oodWindows },
      consecutiveFlips: { ...this.consecutiveFlips },
      abstention: { ...this.abstention },
      faceLossEvents: this.faceLossEvents,
      inferenceErrors: { ...this.inferenceErrors },
      comparison: {
        comparedWindows: this.comparison.comparedWindows,
        anyDimensionDisagreements: this.comparison.anyDimensionDisagreements,
        perTargetDisagreements: { ...this.comparison.perTargetDisagreements },
      },
      latency: {
        candidateCExpanded: { ...this.latency.candidateCExpanded },
        candidateEExpanded: { ...this.latency.candidateEExpanded },
      },
      distributions: {
        candidateCExpanded: {
          Engagement: [...this.distributions.candidateCExpanded.Engagement] as Histogram4,
          Boredom: [...this.distributions.candidateCExpanded.Boredom] as Histogram4,
          Confusion: [...this.distributions.candidateCExpanded.Confusion] as Histogram4,
          Frustration: [...this.distributions.candidateCExpanded.Frustration] as Histogram4,
        },
        candidateEExpanded: {
          Engagement: [...this.distributions.candidateEExpanded.Engagement] as Histogram4,
          Boredom: [...this.distributions.candidateEExpanded.Boredom] as Histogram4,
          Confusion: [...this.distributions.candidateEExpanded.Confusion] as Histogram4,
          Frustration: [...this.distributions.candidateEExpanded.Frustration] as Histogram4,
        },
        candidateEUncertainCounts: { ...this.distributions.candidateEUncertainCounts },
      },
      lifecycleEvents: [...this.lifecycleEvents],
    };
  }
}

export const shadowQaDiagnostics = new ShadowQaDiagnosticsStore();
