/**
 * Candidate C (Multimodal Fusion v1) 4-State Shadow Inference Service
 *
 * Combines 50-frame (10s @ 5Hz) EfficientNet-B0 AffectNet embedding pooling
 * (mean + std -> PCA-64) with 61 temporal MediaPipe kinematic statistics
 * (mean, std, p10, p90, half-window trend across 12 channels + valid ratio),
 * scored by four balanced L2-regularized LogisticRegression heads:
 * Engagement, Boredom, Confusion, and Frustration.
 *
 * Strictly browser-local and shadow-only (`shadowOnly: true`,
 * `calibration_status: 'UNCALIBRATED_INDEPENDENT'`).
 */

import type { CandidateAStatePrediction, CandidateATarget } from './candidateAService';

export type CandidateCStatus =
  | 'UNINITIALIZED'
  | 'INITIALIZING'
  | 'INSUFFICIENT_DATA'
  | 'NO_FACE'
  | 'SUCCESS'
  | 'ERROR';

export interface CandidateCBundle {
  version: string;
  name: string;
  source: string;
  shadow_only?: boolean;
  l2_normalize_embeddings?: boolean;
  include_half_delta?: boolean;
  targets: CandidateATarget[];
  classes: number[];
  manifest?: Record<string, unknown>;
  eff_scaler: { mean: number[]; scale: number[] };
  eff_pca: { mean: number[]; components: number[][] };
  temporal_scaler: { mean: number[]; scale: number[] };
  fusion_scaler: { mean: number[]; scale: number[] };
  models: Record<CandidateATarget, { coef: number[][]; intercept: number[] }>;
  val_selective_thresholds?: Record<string, unknown>;
  reference_samples?: Array<{
    eff_mean_std?: number[];
    eff_pooled?: number[];
    temporal_61: number[];
    expected_probs: Record<CandidateATarget, number[]>;
  }>;
}

export interface CandidateCFrameInput {
  embedding: Float32Array | number[] | null;
  mpFeatures: Float32Array | number[];
  faceDetected: boolean;
  timestampMs: number;
}

export interface CandidateCPrediction {
  status: CandidateCStatus;
  model_status: 'RESEARCH_CANDIDATE';
  calibration_status: 'UNCALIBRATED_INDEPENDENT';
  model_version?: string;
  bundle_name?: string;
  ood_z_norm?: number;
  is_ood?: boolean;
  states: Record<CandidateATarget, CandidateAStatePrediction>;
  valid_frames: number;
  window_size: number;
  latency_ms: number;
  timestamp: number;
  error?: string;
}

const DEFAULT_BUNDLE_URL = '/models/candidate_c_multimodal_v2_bundle.json';
const WINDOW_SIZE = 50;
const MIN_VALID_FRAMES = 10;
const SAMPLE_INTERVAL_MS = 200; // 5 Hz matching daisee_sequences_50x12 & effnet npz
const LEVEL_LABELS = ['Very Low', 'Low', 'High', 'Very High'] as const;

function emptyState(): CandidateAStatePrediction {
  return {
    level: 0,
    label: LEVEL_LABELS[0],
    probabilities: [0, 0, 0, 0],
    expectedScore: 0,
    confidence: 0,
  };
}

function emptyStates(): Record<CandidateATarget, CandidateAStatePrediction> {
  return {
    Engagement: emptyState(),
    Boredom: emptyState(),
    Confusion: emptyState(),
    Frustration: emptyState(),
  };
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Pool 61 temporal kinematic features from a window of 12-d frames:
 * for each of 12 channels: mean, std, p10, p90, secondHalfMean - firstHalfMean, plus validRatio.
 */
export function extractTemporal61Features(
  frames: Array<{ mpFeatures: Float32Array | number[]; faceDetected: boolean }>
): Float64Array {
  const d = 12;
  const out = new Float64Array(d * 5 + 1);
  const tLen = frames.length;
  if (tLen === 0) return out;

  const validIndices: number[] = [];
  for (let i = 0; i < tLen; i += 1) {
    if (frames[i].faceDetected) validIndices.push(i);
  }
  out[d * 5] = validIndices.length / tLen;
  if (validIndices.length === 0) return out;

  const half = Math.floor(tLen / 2);
  for (let ch = 0; ch < d; ch += 1) {
    const vals: number[] = [];
    let sum = 0;
    let sum1 = 0;
    let cnt1 = 0;
    let sum2 = 0;
    let cnt2 = 0;

    for (const idx of validIndices) {
      const v = Number(frames[idx].mpFeatures[ch] ?? 0);
      vals.push(v);
      sum += v;
      if (idx < half) {
        sum1 += v;
        cnt1 += 1;
      } else {
        sum2 += v;
        cnt2 += 1;
      }
    }

    const mean = sum / vals.length;
    let sq = 0;
    for (let i = 0; i < vals.length; i += 1) {
      const diff = vals[i] - mean;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / vals.length);
    vals.sort((a, b) => a - b);

    out[ch] = mean;
    out[d + ch] = std;
    out[2 * d + ch] = percentileSorted(vals, 10);
    out[3 * d + ch] = percentileSorted(vals, 90);
    out[4 * d + ch] = cnt1 > 0 && cnt2 > 0 ? sum2 / cnt2 - sum1 / cnt1 : 0;
  }

  return out;
}

function l2NormalizeVec(vec: Float32Array | number[]): Float64Array {
  const out = new Float64Array(vec.length);
  let sq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const v = Number(vec[i]);
    out[i] = v;
    sq += v * v;
  }
  const norm = Math.max(Math.sqrt(sq), 1e-6);
  for (let i = 0; i < out.length; i += 1) out[i] /= norm;
  return out;
}

export function poolEffNetMeanStd(
  frames: Array<{ embedding: Float32Array | number[] | null; faceDetected: boolean }>,
  opts: { l2Normalize?: boolean; includeDelta?: boolean } = {}
): Float64Array {
  const dim = 1280;
  const includeDelta = Boolean(opts.includeDelta);
  const l2Normalize = Boolean(opts.l2Normalize);
  const out = new Float64Array(includeDelta ? dim * 3 : dim * 2);

  const validEmbeddings: Array<ArrayLike<number>> = [];
  const half = Math.floor(frames.length / 2);
  const h1Embeddings: Array<ArrayLike<number>> = [];
  const h2Embeddings: Array<ArrayLike<number>> = [];

  for (let i = 0; i < frames.length; i += 1) {
    const emb = frames[i].embedding;
    if (frames[i].faceDetected && emb && emb.length === dim) {
      const vec = l2Normalize ? l2NormalizeVec(emb) : emb;
      validEmbeddings.push(vec);
      if (includeDelta) {
        if (i < half) h1Embeddings.push(vec);
        else h2Embeddings.push(vec);
      }
    }
  }
  const n = validEmbeddings.length;
  if (n === 0) return out;

  for (let j = 0; j < dim; j += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += Number(validEmbeddings[i][j]);
    const mean = sum / n;
    let sq = 0;
    for (let i = 0; i < n; i += 1) {
      const d = Number(validEmbeddings[i][j]) - mean;
      sq += d * d;
    }
    out[j] = mean;
    out[dim + j] = Math.sqrt(sq / n);
    if (includeDelta && h1Embeddings.length > 0 && h2Embeddings.length > 0) {
      let s1 = 0;
      for (let i = 0; i < h1Embeddings.length; i += 1) s1 += Number(h1Embeddings[i][j]);
      let s2 = 0;
      for (let i = 0; i < h2Embeddings.length; i += 1) s2 += Number(h2Embeddings[i][j]);
      out[2 * dim + j] = s2 / h2Embeddings.length - s1 / h1Embeddings.length;
    }
  }
  return out;
}

function summarize(probs: [number, number, number, number]): CandidateAStatePrediction {
  let bestIdx: 0 | 1 | 2 | 3 = 0;
  let bestP = probs[0];
  for (let i = 1; i < 4; i += 1) {
    if (probs[i] > bestP) {
      bestP = probs[i];
      bestIdx = i as 0 | 1 | 2 | 3;
    }
  }
  return {
    level: bestIdx,
    label: LEVEL_LABELS[bestIdx],
    probabilities: probs,
    expectedScore: probs[1] + 2 * probs[2] + 3 * probs[3],
    confidence: bestP,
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

export class CandidateCService {
  private readonly defaultBundleUrl: string;
  private bundle: CandidateCBundle | null = null;
  private status: CandidateCStatus = 'UNINITIALIZED';
  private initPromise: Promise<boolean> | null = null;
  private lastError: string | null = null;
  private buffer: CandidateCFrameInput[] = [];
  private lastSampleMs = 0;
  private lastPrediction: CandidateCPrediction | null = null;

  constructor(defaultBundleUrl: string = DEFAULT_BUNDLE_URL) {
    this.defaultBundleUrl = defaultBundleUrl;
  }

  public isReady(): boolean {
    return this.bundle !== null && this.status !== 'ERROR';
  }

  public getStatus(): CandidateCStatus {
    return this.status;
  }

  public getLastPrediction(): CandidateCPrediction | null {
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
        const parsed = (await res.json()) as CandidateCBundle;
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

  public initializeFromBundle(bundle: CandidateCBundle): boolean {
    if (
      !bundle ||
      !bundle.eff_scaler?.mean ||
      !bundle.eff_pca?.components ||
      !bundle.temporal_scaler?.mean ||
      !bundle.fusion_scaler?.mean ||
      !bundle.models?.Engagement
    ) {
      this.status = 'ERROR';
      this.lastError = 'Invalid Candidate C bundle schema';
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

  public inferWindow(timestampMs: number = Date.now()): CandidateCPrediction {
    if (!this.bundle) {
      const pred: CandidateCPrediction = {
        status: this.status === 'ERROR' ? 'ERROR' : 'UNINITIALIZED',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStates(),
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
      const pred: CandidateCPrediction = {
        status: 'NO_FACE',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStates(),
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
      const pred: CandidateCPrediction = {
        status: 'INSUFFICIENT_DATA',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        states: emptyStates(),
        valid_frames: validWithEmb,
        window_size: WINDOW_SIZE,
        latency_ms: 0,
        timestamp: timestampMs,
      };
      this.lastPrediction = pred;
      return pred;
    }

    try {
      const effMeanStd = poolEffNetMeanStd(this.buffer, {
        l2Normalize: Boolean(this.bundle.l2_normalize_embeddings),
        includeDelta: Boolean(this.bundle.include_half_delta),
      });
      const temporal61 = extractTemporal61Features(this.buffer);
      return this.predictFromPooledVectors(effMeanStd, temporal61, validWithEmb, timestampMs);
    } catch (err) {
      this.status = 'ERROR';
      this.lastError = err instanceof Error ? err.message : String(err);
      const pred: CandidateCPrediction = {
        status: 'ERROR',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        model_version: this.bundle.version,
        bundle_name: this.bundle.name,
        states: emptyStates(),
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
    effMeanStd: ArrayLike<number>,
    temporal61: ArrayLike<number>,
    validFrames: number = WINDOW_SIZE,
    timestampMs: number = Date.now()
  ): CandidateCPrediction {
    if (!this.bundle) throw new Error('CandidateCService not initialized');
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const { eff_scaler, eff_pca, temporal_scaler, fusion_scaler, models } = this.bundle;
    const effDim = eff_scaler.mean.length; // 2560 or 3840
    const nPca = eff_pca.components.length; // 64
    const nTemp = temporal_scaler.mean.length; // 61

    const validEff = effMeanStd && effMeanStd.length === effDim;
    const validTemp = temporal61 && temporal61.length === nTemp;
    let allFinite = validEff && validTemp;
    if (allFinite) {
      for (let j = 0; j < effDim; j += 1) {
        if (!Number.isFinite(effMeanStd[j])) {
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
      const pred: CandidateCPrediction = {
        status: 'ERROR',
        model_status: 'RESEARCH_CANDIDATE',
        calibration_status: 'UNCALIBRATED_INDEPENDENT',
        model_version: this.bundle.version,
        bundle_name: this.bundle.name,
        states: emptyStates(),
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
      const s = eff_scaler.scale[j] || 1;
      const scaled = (effMeanStd[j] - eff_scaler.mean[j]) / s;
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
    for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration'] as const) {
      const { coef, intercept } = models[target];
      const logits = [0, 0, 0, 0];
      for (let c = 0; c < 4; c += 1) {
        let sum = intercept[c];
        const w = coef[c];
        for (let i = 0; i < fused.length; i += 1) sum += fused[i] * w[i];
        logits[c] = sum;
      }
      const m = Math.max(logits[0], logits[1], logits[2], logits[3]);
      const e0 = Math.exp(logits[0] - m);
      const e1 = Math.exp(logits[1] - m);
      const e2 = Math.exp(logits[2] - m);
      const e3 = Math.exp(logits[3] - m);
      const s = e0 + e1 + e2 + e3 || 1;
      states[target] = summarize([e0 / s, e1 / s, e2 / s, e3 / s]);
    }

    const latencyMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.status = 'SUCCESS';
    const pred: CandidateCPrediction = {
      status: 'SUCCESS',
      model_status: 'RESEARCH_CANDIDATE',
      calibration_status: 'UNCALIBRATED_INDEPENDENT',
      model_version: this.bundle.version,
      bundle_name: this.bundle.name,
      ood_z_norm: oodZNorm,
      is_ood: isOod,
      states,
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

export const candidateCService = new CandidateCService();
