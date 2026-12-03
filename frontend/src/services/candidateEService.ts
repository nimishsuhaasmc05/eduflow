/**
 * Candidate E (Ordinal + Uncertainty Abstention v1) Shadow Inference Service
 *
 * Uses cumulative Frank & Hall ordinal logistic classifiers (P(y>=1), P(y>=2), P(y>=3))
 * on the L2-normalized EfficientNet-B0 (mean+std+delta PCA-64) + 61-d temporal MediaPipe
 * kinematic feature space, paired with validation-calibrated uncertainty abstention (`cov_75_tau`).
 *
 * Strictly browser-local and shadow-only (`shadowOnly: true`,
 * `calibration_status: 'ORDINAL_UNCERTAIN_SHADOW'`). Never triggers adaptive check-ins.
 */

import type { CandidateAStatePrediction, CandidateATarget } from './candidateAService';
import {
  extractTemporal61Features,
  poolEffNetMeanStd,
  type CandidateCFrameInput,
} from './candidateCService';

export type CandidateEStatus =
  | 'UNINITIALIZED'
  | 'INITIALIZING'
  | 'INSUFFICIENT_DATA'
  | 'NO_FACE'
  | 'SUCCESS'
  | 'ERROR';

export interface CandidateEOrdinalThreshold {
  threshold: 1 | 2 | 3;
  coef: number[];
  intercept: number;
}

export interface CandidateEBundle {
  version: string;
  name: string;
  source: string;
  l2_normalize_embeddings?: boolean;
  include_half_delta?: boolean;
  targets: CandidateATarget[];
  classes: number[];
  eff_scaler: { mean: number[]; scale: number[] };
  eff_pca: { mean: number[]; components: number[][] };
  temporal_scaler: { mean: number[]; scale: number[] };
  fusion_scaler: { mean: number[]; scale: number[] };
  ordinal_models: Record<CandidateATarget, CandidateEOrdinalThreshold[]>;
  abstention_thresholds: Record<CandidateATarget, { cov_75_tau: number; cov_50_tau: number }>;
  reference_samples?: Array<{
    eff_pooled: number[];
    temporal_61: number[];
    expected_probs: Record<CandidateATarget, number[]>;
  }>;
}

export interface CandidateEStatePrediction extends CandidateAStatePrediction {
  cumulativeProbs: [number, number, number]; // [P(y>=1), P(y>=2), P(y>=3)]
  isUncertain: boolean;
  abstentionThreshold: number;
}

export interface CandidateEPrediction {
  status: CandidateEStatus;
  model_status: 'RESEARCH_CANDIDATE';
  calibration_status: 'ORDINAL_UNCERTAIN_SHADOW';
  shadowOnly: true;
  model_version?: string;
  bundle_name?: string;
  ood_z_norm?: number;
  is_ood?: boolean;
  states: Record<CandidateATarget, CandidateEStatePrediction>;
  uncertain_count: number;
  valid_frames: number;
  window_size: number;
  latency_ms: number;
  timestamp: number;
  error?: string;
}

const DEFAULT_BUNDLE_URL = '/models/candidate_e_ordinal_v1_bundle.json';
const WINDOW_SIZE = 50;
const MIN_VALID_FRAMES = 10;
const SAMPLE_INTERVAL_MS = 200;
const LEVEL_LABELS = ['Very Low', 'Low', 'High', 'Very High'] as const;

function emptyState(): CandidateEStatePrediction {
  return {
    level: 0,
    label: LEVEL_LABELS[0],
    probabilities: [0, 0, 0, 0],
    cumulativeProbs: [0, 0, 0],
    expectedScore: 0,
    confidence: 0,
    isUncertain: true,
    abstentionThreshold: 0,
  };
}

function emptyStates(): Record<CandidateATarget, CandidateEStatePrediction> {
  return {
    Engagement: emptyState(),
    Boredom: emptyState(),
    Confusion: emptyState(),
    Frustration: emptyState(),
  };
}

function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1.0 / (1.0 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1.0 + ez);
}

/**
 * Reconstruct valid 4-class simplex [P0, P1, P2, P3] from cumulative ordinal logits
 * enforcing P(y>=1) >= P(y>=2) >= P(y>=3).
 */
export function cumulativeToSimplex(rawGeProbs: [number, number, number]): {
  cumulativeProbs: [number, number, number];
  probabilities: [number, number, number, number];
} {
  const g1 = rawGeProbs[0];
  const g2 = Math.min(g1, rawGeProbs[1]);
  const g3 = Math.min(g2, rawGeProbs[2]);

  const raw: [number, number, number, number] = [
    Math.max(1e-7, 1.0 - g1),
    Math.max(1e-7, g1 - g2),
    Math.max(1e-7, g2 - g3),
    Math.max(1e-7, g3),
  ];
  const sum = raw[0] + raw[1] + raw[2] + raw[3];
  return {
    cumulativeProbs: [g1, g2, g3],
    probabilities: [raw[0] / sum, raw[1] / sum, raw[2] / sum, raw[3] / sum],
  };
}

function sanitizeFloat32(arr: Float32Array | number[]): Float32Array {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

export class CandidateEService {
  private readonly defaultBundleUrl: string;
  private bundle: CandidateEBundle | null = null;
  private status: CandidateEStatus = 'UNINITIALIZED';
  private initPromise: Promise<boolean> | null = null;
  private lastError: string | null = null;
  private buffer: CandidateCFrameInput[] = [];
  private lastSampleMs = 0;
  private lastPrediction: CandidateEPrediction | null = null;

  constructor(defaultBundleUrl: string = DEFAULT_BUNDLE_URL) {
    this.defaultBundleUrl = defaultBundleUrl;
  }

  public isReady(): boolean {
    return this.bundle !== null && this.status !== 'ERROR';
  }

  public getStatus(): CandidateEStatus {
    return this.status;
  }

  public getLastPrediction(): CandidateEPrediction | null {
    return this.lastPrediction;
  }

  public async initialize(url: string = this.defaultBundleUrl): Promise<boolean> {
    if (this.bundle) return true;
    if (this.initPromise) return this.initPromise;
    this.status = 'INITIALIZING';
    this.initPromise = (async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
        const parsed = (await res.json()) as CandidateEBundle;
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

  public initializeFromBundle(bundle: CandidateEBundle): boolean {
    if (
      !bundle ||
      !bundle.eff_scaler?.mean ||
      !bundle.eff_pca?.components ||
      !bundle.temporal_scaler?.mean ||
      !bundle.fusion_scaler?.mean ||
      !bundle.ordinal_models?.Engagement ||
      bundle.ordinal_models.Engagement.length !== 3
    ) {
      this.status = 'ERROR';
      this.lastError = 'Invalid Candidate E ordinal bundle schema';
      return false;
    }
    this.bundle = bundle;
    this.status = 'INSUFFICIENT_DATA';
    this.lastError = null;
    return true;
  }

  public pushFrame(input: CandidateCFrameInput): boolean {
    if (this.lastSampleMs > 0 && input.timestampMs - this.lastSampleMs < SAMPLE_INTERVAL_MS) {
      return false;
    }
    this.lastSampleMs = input.timestampMs;
    this.buffer.push({
      embedding: input.embedding ? sanitizeFloat32(input.embedding) : null,
      mpFeatures: sanitizeFloat32(input.mpFeatures),
      faceDetected: input.faceDetected,
      timestampMs: input.timestampMs,
    });
    if (this.buffer.length > WINDOW_SIZE) {
      this.buffer.shift();
    }
    return true;
  }

  public resetWindow(): void {
    this.buffer = [];
    this.lastSampleMs = 0;
    this.lastPrediction = null;
    if (this.bundle && this.status !== 'ERROR') {
      this.status = 'INSUFFICIENT_DATA';
    }
  }

  public inferWindow(timestampMs: number = Date.now()): CandidateEPrediction {
    if (!this.bundle) {
      const pred: CandidateEPrediction = {
        status: this.status === 'ERROR' ? 'ERROR' : 'UNINITIALIZED',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
        shadowOnly: true,
        states: emptyStates(),
        uncertain_count: 4,
        valid_frames: 0,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
        error: this.lastError ?? undefined,
      };
      this.lastPrediction = pred;
      return pred;
    }

    const validWithEmb = this.buffer.filter(
      (f) => f.faceDetected && f.embedding && f.embedding.length === 1280
    ).length;

    if (validWithEmb === 0) {
      this.status = 'NO_FACE';
      const pred: CandidateEPrediction = {
        status: 'NO_FACE',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
        shadowOnly: true,
        states: emptyStates(),
        uncertain_count: 4,
        valid_frames: 0,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
      };
      this.lastPrediction = pred;
      return pred;
    }

    if (validWithEmb < MIN_VALID_FRAMES) {
      this.status = 'INSUFFICIENT_DATA';
      const pred: CandidateEPrediction = {
        status: 'INSUFFICIENT_DATA',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
        shadowOnly: true,
        states: emptyStates(),
        uncertain_count: 4,
        valid_frames: validWithEmb,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
      };
      this.lastPrediction = pred;
      return pred;
    }

    try {
      const effPooled = poolEffNetMeanStd(this.buffer, {
        l2Normalize: Boolean(this.bundle.l2_normalize_embeddings),
        includeDelta: Boolean(this.bundle.include_half_delta),
      });
      const temporal61 = extractTemporal61Features(this.buffer);
      return this.predictFromPooledVectors(effPooled, temporal61, validWithEmb, timestampMs);
    } catch (err) {
      this.status = 'ERROR';
      this.lastError = err instanceof Error ? err.message : String(err);
      const pred: CandidateEPrediction = {
        status: 'ERROR',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
        shadowOnly: true,
        model_version: this.bundle.version,
        bundle_name: this.bundle.name,
        states: emptyStates(),
        uncertain_count: 4,
        valid_frames: validWithEmb,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
        error: this.lastError,
      };
      this.lastPrediction = pred;
      return pred;
    }
  }

  public predictFromPooledVectors(
    effPooled: ArrayLike<number>,
    temporal61: ArrayLike<number>,
    validFrames: number = WINDOW_SIZE,
    timestampMs: number = Date.now()
  ): CandidateEPrediction {
    if (!this.bundle) throw new Error('CandidateEService not initialized');
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const { eff_scaler, eff_pca, temporal_scaler, fusion_scaler, ordinal_models, abstention_thresholds } = this.bundle;
    const effDim = eff_scaler.mean.length;
    const nPca = eff_pca.components.length;
    const nTemp = temporal_scaler.mean.length;

    const validEff = effPooled && effPooled.length === effDim;
    const validTemp = temporal61 && temporal61.length === nTemp;
    let allFinite = validEff && validTemp;
    if (allFinite) {
      for (let j = 0; j < effDim; j += 1) {
        if (!Number.isFinite(effPooled[j])) {
          allFinite = false;
          break;
        }
      }
    }
    if (allFinite) {
      for (let j = 0; j < nTemp; j += 1) {
        if (!Number.isFinite(temporal61[j])) {
          allFinite = false;
          break;
        }
      }
    }
    if (!allFinite) {
      this.status = 'ERROR';
      this.lastError = 'Invalid or non-finite pooled feature vector';
      const pred: CandidateEPrediction = {
        status: 'ERROR',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
        shadowOnly: true,
        model_version: this.bundle.version,
        bundle_name: this.bundle.name,
        states: emptyStates(),
        uncertain_count: 4,
        valid_frames: validFrames,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
        error: this.lastError,
      };
      this.lastPrediction = pred;
      return pred;
    }

    const effCentered = new Float64Array(effDim);
    for (let j = 0; j < effDim; j += 1) {
      const scaled = (effPooled[j] - eff_scaler.mean[j]) / (eff_scaler.scale[j] || 1);
      effCentered[j] = scaled - eff_pca.mean[j];
    }

    const fused = new Float64Array(nPca + nTemp);

    for (let k = 0; k < nPca; k += 1) {
      const comp = eff_pca.components[k];
      let dot = 0;
      for (let j = 0; j < effDim; j += 1) dot += effCentered[j] * comp[j];
      fused[k] = (dot - fusion_scaler.mean[k]) / (fusion_scaler.scale[k] || 1);
    }
    for (let j = 0; j < nTemp; j += 1) {
      const tScaled = (temporal61[j] - temporal_scaler.mean[j]) / (temporal_scaler.scale[j] || 1);
      fused[nPca + j] = (tScaled - fusion_scaler.mean[nPca + j]) / (fusion_scaler.scale[nPca + j] || 1);
    }

    let sumSq = 0;
    for (let i = 0; i < fused.length; i += 1) {
      sumSq += fused[i] * fused[i];
    }
    const oodZNorm = Number(Math.sqrt(sumSq / Math.max(1, fused.length)).toFixed(3));
    const isOod = oodZNorm > 4.0;

    const states = emptyStates();
    let uncertainCount = 0;
    for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration'] as const) {
      const models = ordinal_models[target];
      const geRaw: [number, number, number] = [0, 0, 0];
      for (let m = 0; m < 3; m += 1) {
        let z = models[m].intercept;
        const w = models[m].coef;
        for (let i = 0; i < fused.length; i += 1) z += fused[i] * w[i];
        geRaw[m] = sigmoid(z);
      }
      const { cumulativeProbs, probabilities } = cumulativeToSimplex(geRaw);
      let bestIdx: 0 | 1 | 2 | 3 = 0;
      let bestP = probabilities[0];
      for (let c = 1; c < 4; c += 1) {
        if (probabilities[c] > bestP) {
          bestP = probabilities[c];
          bestIdx = c as 0 | 1 | 2 | 3;
        }
      }
      const tau = abstention_thresholds?.[target]?.cov_75_tau ?? 0;
      const isUncertain = !Number.isFinite(bestP) || bestP < tau;
      if (isUncertain) uncertainCount += 1;

      states[target] = {
        level: bestIdx,
        label: LEVEL_LABELS[bestIdx],
        probabilities,
        cumulativeProbs,
        expectedScore: probabilities[1] + 2 * probabilities[2] + 3 * probabilities[3],
        confidence: bestP,
        isUncertain,
        abstentionThreshold: tau,
      };
    }

    const latencyMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.status = 'SUCCESS';
    const pred: CandidateEPrediction = {
      status: 'SUCCESS',
      model_status: 'RESEARCH_CANDIDATE',
      calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
      shadowOnly: true,
      model_version: this.bundle.version,
      bundle_name: this.bundle.name,
      ood_z_norm: oodZNorm,
      is_ood: isOod,
      states,
      uncertain_count: uncertainCount,
      valid_frames: validFrames,
      window_size: WINDOW_SIZE,
      latency_ms: Number(latencyMs.toFixed(3)),
      timestamp: timestampMs,
    };
    this.lastPrediction = pred;
    return pred;
  }

  public dispose(): void {
    this.buffer = [];
    this.lastSampleMs = 0;
    this.lastPrediction = null;
    this.bundle = null;
    this.status = 'UNINITIALIZED';
  }
}

export const candidateEService = new CandidateEService();
