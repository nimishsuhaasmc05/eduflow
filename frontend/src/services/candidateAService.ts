/**
 * Candidate A 4-State XGBoost Learner-State Inference Service
 *
 * Runs all four trained Candidate A XGBoost multi:softprob models
 * (Engagement, Boredom, Confusion, Frustration) directly in the browser
 * on the exact 13 MediaPipe aggregate features + StandardScaler from
 * `ml/experiments/candidate_a_xgboost/`.
 *
 * Operational guardrails:
 * 1. Browser-local only: consumes MediaPipe landmarks in-memory, never raw video frames.
 * 2. Explicit status states: UNINITIALIZED / INITIALIZING / INSUFFICIENT_DATA / NO_FACE / SUCCESS / ERROR.
 * 3. Never labels rule-based heuristics or NO_FACE as ML output.
 * 4. Read-only diagnostic summary only: never auto-triggers adaptive check-in quizzes.
 */

import type { FacialPoint } from '../types';
import {
  computeRawEAR,
  computeRawGazeOffset,
  computeRawMAR,
  estimateSolvePnPHeadPose,
} from './candidateBService';

export type CandidateATarget = 'Engagement' | 'Boredom' | 'Confusion' | 'Frustration';
export type CandidateAStatus =
  | 'UNINITIALIZED'
  | 'INITIALIZING'
  | 'INSUFFICIENT_DATA'
  | 'NO_FACE'
  | 'SUCCESS'
  | 'ERROR';

export interface CandidateAXgbTree {
  left_children: number[];
  right_children: number[];
  split_indices: number[];
  split_conditions: number[];
  default_left: number[];
  base_weights: number[];
}

export interface CandidateAXgbModel {
  base_score: number[];
  tree_info: number[];
  trees: CandidateAXgbTree[];
}

export interface CandidateABundle {
  version: string;
  source: string;
  features: string[];
  classes: number[];
  targets: CandidateATarget[];
  scaler: {
    mean: number[];
    scale: number[];
  };
  models: Record<CandidateATarget, CandidateAXgbModel>;
  reference_samples?: Array<{
    raw_features: number[];
    expected_probs: Record<CandidateATarget, number[]>;
  }>;
}

export interface CandidateAFrameSample {
  timestampSec: number;
  faceDetected: boolean;
  ear: number;
  mar: number;
  gazeOffset: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface CandidateAStatePrediction {
  level: 0 | 1 | 2 | 3;
  label: string;
  probabilities: [number, number, number, number];
  expectedScore: number;
  confidence: number;
}

export interface CandidateAPrediction {
  status: CandidateAStatus;
  model_status: 'RESEARCH_CANDIDATE';
  calibration_status: 'UNCALIBRATED_INDEPENDENT';
  states: Record<CandidateATarget, CandidateAStatePrediction>;
  raw_features: Record<string, number> | null;
  buffer_frames: number;
  window_span_sec: number;
  latency_ms: number;
  timestamp: number;
  error?: string;
}

export interface CandidateAAdaptiveDiagnostic {
  shadowOnly: true;
  calibrationStatus: 'UNCALIBRATED_INDEPENDENT';
  status: CandidateAStatus;
  engagementScore: number;
  boredomScore: number;
  confusionScore: number;
  frustrationScore: number;
  timestamp: number;
}

export const CANDIDATE_A_FEATURE_NAMES = [
  'mean_ear',
  'ear_variance',
  'blink_rate',
  'prolonged_closure_ratio',
  'gaze_center_ratio',
  'gaze_away_duration_sec',
  'head_yaw_mean',
  'head_pitch_mean',
  'head_roll_mean',
  'head_stability_score',
  'mouth_open_ratio',
  'yawn_frequency_cpm',
  'face_presence_ratio',
] as const;

const LEVEL_LABELS = ['Very Low', 'Low', 'High', 'Very High'] as const;

// Threshold constants matching ml/daisee_rich_feature_extraction_v2.py
const EAR_BLINK_THRESHOLD = 0.20;
const MIN_BLINK_SEC = 0.05;
const MAX_BLINK_SEC = 0.50;
const PROLONGED_CLOSURE_SEC = 0.50;
const MAR_OPEN_THRESHOLD = 0.40;
const MAR_YAWN_THRESHOLD = 0.60;
const MIN_YAWN_SEC = 1.5;
const MAX_YAWN_SEC = 8.0;
const YAWN_DEBOUNCE_SEC = 2.0;
const GAZE_CENTER_THRESHOLD = 0.25;

const DEFAULT_BUNDLE_URL = '/models/candidate_a_4state_bundle.json';
const DEFAULT_WINDOW_SEC = 10.0;
const MIN_FRAMES_FOR_INFERENCE = 10;
const MIN_SPAN_SEC_FOR_INFERENCE = 2.0;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i += 1) sum += arr[i];
  return sum / arr.length;
}

function variance(arr: number[], avg: number): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i += 1) {
    const d = arr[i] - avg;
    sum += d * d;
  }
  return sum / arr.length;
}

function stdDev(arr: number[], avg: number): number {
  return arr.length > 1 ? Math.sqrt(variance(arr, avg)) : 0;
}

function emptyStatePrediction(): CandidateAStatePrediction {
  return {
    level: 0,
    label: LEVEL_LABELS[0],
    probabilities: [0, 0, 0, 0],
    expectedScore: 0,
    confidence: 0,
  };
}

function emptyStatesRecord(): Record<CandidateATarget, CandidateAStatePrediction> {
  return {
    Engagement: emptyStatePrediction(),
    Boredom: emptyStatePrediction(),
    Confusion: emptyStatePrediction(),
    Frustration: emptyStatePrediction(),
  };
}

/**
 * Extract the 13 exact Candidate A aggregate features from a temporal window
 * of MediaPipe frame samples, matching `daisee_rich_feature_extraction_v2.py`.
 */
export function extractCandidateAFeatures(
  frames: CandidateAFrameSample[],
  windowDurationSec: number = DEFAULT_WINDOW_SEC
): Float64Array {
  const out = new Float64Array(CANDIDATE_A_FEATURE_NAMES.length);
  if (!frames || frames.length === 0) {
    return out;
  }

  const detFrames = frames.filter((f) => f.faceDetected);
  const facePresenceRatio = detFrames.length / Math.max(frames.length, 1);

  if (detFrames.length === 0) {
    out[5] = windowDurationSec; // gaze_away_duration_sec
    out[12] = 0; // face_presence_ratio
    return out;
  }

  const ears = detFrames.map((f) => f.ear);
  const mars = detFrames.map((f) => f.mar);
  const gazeOffsets = detFrames.map((f) => f.gazeOffset);
  const yaws = detFrames.map((f) => f.yaw);
  const pitches = detFrames.map((f) => f.pitch);
  const rolls = detFrames.map((f) => f.roll);

  const earMean = mean(ears);
  const earVar = variance(ears, earMean);

  let blinkCount = 0;
  let prolongedClosureTotalSec = 0;
  let inClosure = false;
  let closureStartTs = 0;

  for (const f of detFrames) {
    if (f.ear < EAR_BLINK_THRESHOLD) {
      if (!inClosure) {
        inClosure = true;
        closureStartTs = f.timestampSec;
      }
    } else if (inClosure) {
      const dur = f.timestampSec - closureStartTs;
      if (dur >= MIN_BLINK_SEC && dur <= MAX_BLINK_SEC) {
        blinkCount += 1;
      }
      if (dur > PROLONGED_CLOSURE_SEC) {
        prolongedClosureTotalSec += dur;
      }
      inClosure = false;
    }
  }
  if (inClosure) {
    const dur = detFrames[detFrames.length - 1].timestampSec - closureStartTs;
    if (dur > PROLONGED_CLOSURE_SEC) {
      prolongedClosureTotalSec += dur;
    }
  }

  const windowMin = Math.max(windowDurationSec / 60.0, 1e-4);
  const blinkRate = blinkCount / windowMin;
  const prolongedClosureRatio = Math.min(prolongedClosureTotalSec / windowDurationSec, 1.0);

  let centerFrames = 0;
  for (const off of gazeOffsets) {
    if (off < GAZE_CENTER_THRESHOLD) centerFrames += 1;
  }
  const gazeCenterRatio = centerFrames / Math.max(detFrames.length, 1);
  const gazeAwayDurationSec = (1.0 - gazeCenterRatio) * windowDurationSec;

  const yawMean = mean(yaws);
  const pitchMean = mean(pitches);
  const rollMean = mean(rolls);
  const yawStd = stdDev(yaws, yawMean);
  const pitchStd = stdDev(pitches, pitchMean);
  const rollStd = stdDev(rolls, rollMean);
  const avgPoseStd = (yawStd + pitchStd + rollStd) / 3.0;
  const headStabilityScore = clamp(1.0 - avgPoseStd / 30.0, 0.0, 1.0);

  let mouthOpenCount = 0;
  for (const m of mars) {
    if (m >= MAR_OPEN_THRESHOLD) mouthOpenCount += 1;
  }
  const mouthOpenRatio = mouthOpenCount / Math.max(detFrames.length, 1);

  let yawnCount = 0;
  let inYawn = false;
  let yawnStartTs = 0;
  let lastYawnEndTs = -999.0;

  for (const f of detFrames) {
    if (f.mar >= MAR_YAWN_THRESHOLD) {
      if (!inYawn) {
        inYawn = true;
        yawnStartTs = f.timestampSec;
      }
    } else if (inYawn) {
      const dur = f.timestampSec - yawnStartTs;
      if (dur >= MIN_YAWN_SEC && dur <= MAX_YAWN_SEC && f.timestampSec - lastYawnEndTs >= YAWN_DEBOUNCE_SEC) {
        yawnCount += 1;
        lastYawnEndTs = f.timestampSec;
      }
      inYawn = false;
    }
  }
  const yawnFrequencyCpm = yawnCount / windowMin;

  out[0] = earMean;
  out[1] = earVar;
  out[2] = blinkRate;
  out[3] = prolongedClosureRatio;
  out[4] = gazeCenterRatio;
  out[5] = gazeAwayDurationSec;
  out[6] = yawMean;
  out[7] = pitchMean;
  out[8] = rollMean;
  out[9] = headStabilityScore;
  out[10] = mouthOpenRatio;
  out[11] = yawnFrequencyCpm;
  out[12] = facePresenceRatio;

  return out;
}

export function scaleCandidateAFeatures(
  rawFeatures: ArrayLike<number>,
  scaler: CandidateABundle['scaler']
): Float64Array {
  const scaled = new Float64Array(rawFeatures.length);
  for (let i = 0; i < rawFeatures.length; i += 1) {
    const scale = scaler.scale[i] && scaler.scale[i] !== 0 ? scaler.scale[i] : 1.0;
    scaled[i] = (rawFeatures[i] - scaler.mean[i]) / scale;
  }
  return scaled;
}

/**
 * Exact XGBoost `multi:softprob` tree-ensemble evaluator matching Python `xgboost.predict_proba`.
 */
export function predictXgbSoftprob(
  model: CandidateAXgbModel,
  xScaled: ArrayLike<number>
): [number, number, number, number] {
  const margins = [
    model.base_score[0] ?? 0,
    model.base_score[1] ?? 0,
    model.base_score[2] ?? 0,
    model.base_score[3] ?? 0,
  ];

  const { trees, tree_info: treeInfo } = model;
  for (let t = 0; t < trees.length; t += 1) {
    const tree = trees[t];
    const cls = treeInfo[t];
    let node = 0;
    while (tree.left_children[node] !== -1) {
      const featIdx = tree.split_indices[node];
      const val = xScaled[featIdx];
      if (Number.isNaN(val)) {
        node = tree.default_left[node] ? tree.left_children[node] : tree.right_children[node];
      } else if (val < tree.split_conditions[node]) {
        node = tree.left_children[node];
      } else {
        node = tree.right_children[node];
      }
    }
    margins[cls] += tree.base_weights[node];
  }

  const maxMargin = Math.max(margins[0], margins[1], margins[2], margins[3]);
  const e0 = Math.exp(margins[0] - maxMargin);
  const e1 = Math.exp(margins[1] - maxMargin);
  const e2 = Math.exp(margins[2] - maxMargin);
  const e3 = Math.exp(margins[3] - maxMargin);
  const sum = e0 + e1 + e2 + e3 || 1;
  return [e0 / sum, e1 / sum, e2 / sum, e3 / sum];
}

function summarizeProbabilities(probs: [number, number, number, number]): CandidateAStatePrediction {
  let bestIdx: 0 | 1 | 2 | 3 = 0;
  let bestProb = probs[0];
  for (let i = 1; i < 4; i += 1) {
    if (probs[i] > bestProb) {
      bestProb = probs[i];
      bestIdx = i as 0 | 1 | 2 | 3;
    }
  }
  const expectedScore = probs[1] + 2 * probs[2] + 3 * probs[3];
  return {
    level: bestIdx,
    label: LEVEL_LABELS[bestIdx],
    probabilities: probs,
    expectedScore,
    confidence: bestProb,
  };
}

export class CandidateAService {
  private bundle: CandidateABundle | null = null;
  private status: CandidateAStatus = 'UNINITIALIZED';
  private initPromise: Promise<boolean> | null = null;
  private lastError: string | null = null;
  private frames: CandidateAFrameSample[] = [];
  private lastPrediction: CandidateAPrediction | null = null;
  private readonly windowDurationSec: number;

  constructor(windowDurationSec: number = DEFAULT_WINDOW_SEC) {
    this.windowDurationSec = windowDurationSec;
  }

  public isReady(): boolean {
    return this.bundle !== null && this.status !== 'ERROR';
  }

  public getStatus(): CandidateAStatus {
    return this.status;
  }

  public getLastPrediction(): CandidateAPrediction | null {
    return this.lastPrediction;
  }

  public getFeatureNames(): readonly string[] {
    return this.bundle?.features ?? CANDIDATE_A_FEATURE_NAMES;
  }

  public async initialize(bundleUrl: string = DEFAULT_BUNDLE_URL): Promise<boolean> {
    if (this.bundle) return true;
    if (this.initPromise) return this.initPromise;

    this.status = 'INITIALIZING';
    this.initPromise = (async () => {
      try {
        const res = await fetch(bundleUrl, { cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`Failed to load Candidate A bundle (${res.status} ${res.statusText})`);
        }
        const parsed = (await res.json()) as CandidateABundle;
        return this.initializeFromBundle(parsed);
      } catch (err) {
        this.status = 'ERROR';
        this.lastError = err instanceof Error ? err.message : String(err);
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  public initializeFromBundle(bundle: CandidateABundle): boolean {
    if (
      !bundle ||
      !bundle.scaler ||
      bundle.scaler.mean?.length !== 13 ||
      bundle.scaler.scale?.length !== 13 ||
      !bundle.models?.Engagement ||
      !bundle.models?.Boredom ||
      !bundle.models?.Confusion ||
      !bundle.models?.Frustration
    ) {
      this.status = 'ERROR';
      this.lastError = 'Invalid Candidate A 4-state bundle schema';
      return false;
    }

    this.bundle = bundle;
    this.status = 'INSUFFICIENT_DATA';
    this.lastError = null;
    return true;
  }

  /**
   * Push a live MediaPipe frame into the 10s sliding window and run 4-state XGBoost inference
   * when enough frames have accumulated.
   */
  public pushLandmarksFrame(params: {
    timestampMs: number;
    faceDetected: boolean;
    landmarks?: FacialPoint[];
    frameWidth?: number;
    frameHeight?: number;
  }): CandidateAPrediction {
    const tsSec = params.timestampMs / 1000.0;

    let sample: CandidateAFrameSample = {
      timestampSec: tsSec,
      faceDetected: false,
      ear: 0,
      mar: 0,
      gazeOffset: 1.0,
      yaw: 0,
      pitch: 0,
      roll: 0,
    };

    if (params.faceDetected && params.landmarks && params.landmarks.length >= 455) {
      const ear = computeRawEAR(params.landmarks) ?? 0.28;
      const mar = computeRawMAR(params.landmarks) ?? 0.15;
      const gazeOffset = computeRawGazeOffset(params.landmarks);
      const pose = estimateSolvePnPHeadPose(
        params.landmarks,
        params.frameWidth ?? 640,
        params.frameHeight ?? 480
      );
      sample = {
        timestampSec: tsSec,
        faceDetected: true,
        ear,
        mar,
        gazeOffset,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll,
      };
    }

    this.frames.push(sample);
    const cutoff = tsSec - this.windowDurationSec;
    while (this.frames.length > 0 && this.frames[0].timestampSec < cutoff) {
      this.frames.shift();
    }

    return this.evaluateWindow(params.faceDetected, params.timestampMs);
  }

  public evaluateWindow(currentFaceDetected: boolean, timestampMs: number = Date.now()): CandidateAPrediction {
    if (!this.bundle) {
      const pred: CandidateAPrediction = {
        status: this.status === 'ERROR' ? 'ERROR' : 'UNINITIALIZED',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStatesRecord(),
        raw_features: null,
        buffer_frames: this.frames.length,
        window_span_sec: 0,
        latency_ms: 0,
        timestamp: timestampMs,
        error: this.lastError ?? undefined,
      };
      this.lastPrediction = pred;
      return pred;
    }

    const spanSec =
      this.frames.length >= 2
        ? this.frames[this.frames.length - 1].timestampSec - this.frames[0].timestampSec
        : 0;
    const detCount = this.frames.reduce((acc, f) => acc + (f.faceDetected ? 1 : 0), 0);

    if (!currentFaceDetected && detCount === 0) {
      this.status = 'NO_FACE';
      const pred: CandidateAPrediction = {
        status: 'NO_FACE',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStatesRecord(),
        raw_features: null,
        buffer_frames: this.frames.length,
        window_span_sec: Number(spanSec.toFixed(2)),
        latency_ms: 0,
        timestamp: timestampMs,
      };
      this.lastPrediction = pred;
      return pred;
    }

    if (this.frames.length < MIN_FRAMES_FOR_INFERENCE || spanSec < MIN_SPAN_SEC_FOR_INFERENCE) {
      this.status = 'INSUFFICIENT_DATA';
      const pred: CandidateAPrediction = {
        status: 'INSUFFICIENT_DATA',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStatesRecord(),
        raw_features: null,
        buffer_frames: this.frames.length,
        window_span_sec: Number(spanSec.toFixed(2)),
        latency_ms: 0,
        timestamp: timestampMs,
      };
      this.lastPrediction = pred;
      return pred;
    }

    const rawVec = extractCandidateAFeatures(this.frames, this.windowDurationSec);
    return this.predictFromRawVector(rawVec, timestampMs, this.frames.length, spanSec);
  }

  public predictFromRawVector(
    rawVec: ArrayLike<number>,
    timestampMs: number = Date.now(),
    bufferFrames: number = this.frames.length,
    windowSpanSec: number = this.windowDurationSec
  ): CandidateAPrediction {
    if (!this.bundle) {
      throw new Error('CandidateAService not initialized');
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scaled = scaleCandidateAFeatures(rawVec, this.bundle.scaler);

    const states: Record<CandidateATarget, CandidateAStatePrediction> = {
      Engagement: summarizeProbabilities(predictXgbSoftprob(this.bundle.models.Engagement, scaled)),
      Boredom: summarizeProbabilities(predictXgbSoftprob(this.bundle.models.Boredom, scaled)),
      Confusion: summarizeProbabilities(predictXgbSoftprob(this.bundle.models.Confusion, scaled)),
      Frustration: summarizeProbabilities(predictXgbSoftprob(this.bundle.models.Frustration, scaled)),
    };

    const latencyMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const rawMap: Record<string, number> = {};
    for (let i = 0; i < CANDIDATE_A_FEATURE_NAMES.length; i += 1) {
      rawMap[CANDIDATE_A_FEATURE_NAMES[i]] = Number(rawVec[i].toFixed(4));
    }

    this.status = 'SUCCESS';
    const pred: CandidateAPrediction = {
      status: 'SUCCESS',
      model_status: 'RESEARCH_CANDIDATE',
      calibration_status: 'UNCALIBRATED_INDEPENDENT',
      states,
      raw_features: rawMap,
      buffer_frames: bufferFrames,
      window_span_sec: Number(windowSpanSec.toFixed(2)),
      latency_ms: Number(latencyMs.toFixed(3)),
      timestamp: timestampMs,
    };
    this.lastPrediction = pred;
    return pred;
  }

  public resetBuffer(): void {
    this.frames = [];
    this.lastPrediction = null;
    if (this.bundle) {
      this.status = 'INSUFFICIENT_DATA';
    }
  }

  public dispose(): void {
    this.frames = [];
    this.lastPrediction = null;
    this.bundle = null;
    this.status = 'UNINITIALIZED';
  }
}

export function toAdaptiveDiagnosticSummary(
  prediction: CandidateAPrediction | null | undefined
): CandidateAAdaptiveDiagnostic | null {
  if (!prediction || prediction.status !== 'SUCCESS') {
    return null;
  }
  return {
    shadowOnly: true,
    calibrationStatus: prediction.calibration_status,
    status: prediction.status,
    engagementScore: Number((prediction.states.Engagement.expectedScore / 3).toFixed(3)),
    boredomScore: Number((prediction.states.Boredom.expectedScore / 3).toFixed(3)),
    confusionScore: Number((prediction.states.Confusion.expectedScore / 3).toFixed(3)),
    frustrationScore: Number((prediction.states.Frustration.expectedScore / 3).toFixed(3)),
    timestamp: prediction.timestamp,
  };
}

export const candidateAService = new CandidateAService();
