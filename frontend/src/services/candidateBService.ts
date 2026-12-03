/**
 * Candidate B (G-Raw) Temporal Multimodal ONNX Inference Service (Shadow / Research Candidate)
 *
 * Architectural & Safety Guarantees:
 * 1. RESEARCH_CANDIDATE Shadow Telemetry Only: Never auto-diagnoses boredom,
 *    never overrides 90s sustained / 300s cooldown / webcam-optional / INSUFFICIENT_DATA
 *    safeguards, and never triggers interventions directly.
 * 2. Privacy Boundary: Operates strictly in-memory on derived 1280-d embeddings and
 *    12-d MediaPipe kinematics. Raw video frames NEVER leave client memory.
 * 3. Graceful Degradation: Model load failures, missing frames, webcam denial,
 *    or runtime inference errors return safe fallback states without crashing.
 */

import * as ort from 'onnxruntime-web';
import { configureOnnxWasm } from './onnxConfig.ts';
import type { CandidateBPrediction, FacialPoint, HeadPose } from '../types';

export const CANDIDATE_B_MP_FEATURE_NAMES = [
  'ear',
  'delta_ear',
  'mar',
  'delta_mar',
  'gaze_offset',
  'delta_gaze',
  'yaw',
  'pitch',
  'roll',
  'v_head',
  'face_pres',
  'face_loss_dur',
] as const;

export interface CandidateBConfig {
  model_id: string;
  model_status: 'RESEARCH_CANDIDATE';
  task: string;
  sequence_length: number;
  sampling_rate_hz: number;
  eff_dim: number;
  mp_dim: number;
  mp_feature_names: string[];
  calibration: {
    model: string;
    checkpoint: string;
    scaler: string;
    causal_l2: boolean;
    platt_coef: number;
    platt_intercept: number;
    threshold: number;
  };
  scaler: {
    eff_mean: number[];
    eff_scale: number[];
    mp_mean: number[];
    mp_scale: number[];
  };
}

export interface CandidateBFrameInput {
  embedding: Float32Array | number[] | null;
  mpFeatures: Float32Array | number[] | null;
  faceDetected: boolean;
  timestamp?: number;
  forceSample?: boolean;
}

export interface KinematicTrackerState {
  prevEar: number;
  prevMar: number;
  prevGazeOffset: number;
  prevYaw: number;
  prevPitch: number;
  prevRoll: number;
  prevTimestampMs: number;
  lastFaceSeenMs: number;
  hasPrev: boolean;
}

interface BufferedFrame {
  embedding: Float32Array;
  mpFeatures: Float32Array;
  valid: boolean;
  timestamp: number;
}

const DEFAULT_MODEL_PATH = '/models/candidate_b_g_raw.onnx';
const DEFAULT_CONFIG_PATH = '/models/candidate_b_g_raw_config.json';
const MIN_VALID_FRAMES = 10;
const DEFAULT_SEQ_LEN = 50;
const DEFAULT_EFF_DIM = 1280;
const DEFAULT_MP_DIM = 12;
const DEFAULT_STRIDE_MS = 200; // 5 Hz

export function createKinematicTrackerState(nowMs: number = Date.now()): KinematicTrackerState {
  return {
    prevEar: 0,
    prevMar: 0,
    prevGazeOffset: 0,
    prevYaw: 0,
    prevPitch: 0,
    prevRoll: 0,
    prevTimestampMs: nowMs,
    lastFaceSeenMs: nowMs,
    hasPrev: false,
  };
}

const LEFT_EYE_INDICES = [33, 160, 158, 133, 153, 144] as const;
const RIGHT_EYE_INDICES = [362, 385, 387, 263, 373, 380] as const;
const LEFT_IRIS_CENTER = 468;
const RIGHT_IRIS_CENTER = 473;

// Canonical 3D face model points matching ml/daisee_rich_feature_extraction_v2.py:327-334
const SOLVEPNP_MODEL_POINTS: ReadonlyArray<readonly [number, number, number]> = [
  [0.0, 0.0, 0.0], // Nose tip (1)
  [0.0, -330.0, -65.0], // Chin (152)
  [-225.0, 170.0, -135.0], // Left temple (234)
  [225.0, 170.0, -135.0], // Right temple (454)
  [-150.0, -150.0, -125.0], // Left eye outer corner (33)
  [150.0, -150.0, -125.0], // Right eye outer corner (263)
];

function isFinitePoint(pt: FacialPoint | undefined): pt is FacialPoint {
  return Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Rodrigues rotation vector (3) -> 3x3 rotation matrix (row-major flat 9).
 */
function rodriguesToMatrix(rvec: readonly [number, number, number]): number[] {
  const [rx, ry, rz] = rvec;
  const theta = Math.hypot(rx, ry, rz);
  if (theta < 1e-12) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  const kx = rx / theta;
  const ky = ry / theta;
  const kz = rz / theta;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const v = 1 - c;

  return [
    kx * kx * v + c,
    kx * ky * v - kz * s,
    kx * kz * v + ky * s,
    ky * kx * v + kz * s,
    ky * ky * v + c,
    ky * kz * v - kx * s,
    kz * kx * v - ky * s,
    kz * ky * v + kx * s,
    kz * kz * v + c,
  ];
}

/**
 * Solve 6x6 symmetric positive-definite linear system Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinear6x6(A: number[][], b: number[]): number[] | null {
  const n = 6;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-14) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const diag = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / diag;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= M[r][c] * x[c];
    }
    x[r] = sum / M[r][r];
  }
  return x.every((v) => Number.isFinite(v)) ? x : null;
}

/**
 * Estimate head pose (yaw, pitch, roll in degrees) matching Python's
 * `cv2.solvePnP(..., useExtrinsicGuess=True, flags=cv2.SOLVEPNP_ITERATIVE)`
 * + `cv2.Rodrigues` + Euler extraction in `daisee_rich_feature_extraction_v2.py:320-385`.
 */
export function estimateSolvePnPHeadPose(
  landmarks: FacialPoint[],
  frameWidth: number = 640,
  frameHeight: number = 480
): HeadPose {
  if (!landmarks || landmarks.length < 455) {
    return { yaw: 0, pitch: 0, roll: 0 };
  }

  const w = Number.isFinite(frameWidth) && frameWidth > 0 ? frameWidth : 640;
  const h = Number.isFinite(frameHeight) && frameHeight > 0 ? frameHeight : 480;

  const lmIndices = [1, 152, 234, 454, 33, 263];
  const imagePoints: [number, number][] = [];
  for (const idx of lmIndices) {
    const pt = landmarks[idx];
    if (!isFinitePoint(pt)) {
      return { yaw: 0, pitch: 0, roll: 0 };
    }
    imagePoints.push([pt.x * w, pt.y * h]);
  }

  const fx = w;
  const fy = w;
  const cx = w / 2.0;
  const cy = h / 2.0;

  // Initial extrinsic guess matching Python: rvec_init = [0,0,0], tvec_init = [0,0,w]
  const params = [0, 0, 0, 0, 0, w];

  const computeResiduals = (p: number[]): number[] => {
    const R = rodriguesToMatrix([p[0], p[1], p[2]]);
    const tx = p[3];
    const ty = p[4];
    const tz = p[5];
    const res = new Array<number>(12);
    for (let i = 0; i < 6; i++) {
      const [X, Y, Z] = SOLVEPNP_MODEL_POINTS[i];
      const xc = R[0] * X + R[1] * Y + R[2] * Z + tx;
      const yc = R[3] * X + R[4] * Y + R[5] * Z + ty;
      const zc = R[6] * X + R[7] * Y + R[8] * Z + tz;
      const invZ = Math.abs(zc) > 1e-9 ? 1.0 / zc : 1e9;
      const u = fx * xc * invZ + cx;
      const v = fy * yc * invZ + cy;
      res[2 * i] = u - imagePoints[i][0];
      res[2 * i + 1] = v - imagePoints[i][1];
    }
    return res;
  };

  let residuals = computeResiduals(params);
  let cost = residuals.reduce((acc, r) => acc + r * r, 0);
  let lambda = 1e-3;
  const eps = 1e-6;

  for (let iter = 0; iter < 50; iter++) {
    // Numerical Jacobian J (12 x 6)
    const J: number[][] = Array.from({ length: 12 }, () => new Array<number>(6).fill(0));
    for (let j = 0; j < 6; j++) {
      const pPert = [...params];
      const step = eps * Math.max(1.0, Math.abs(params[j]));
      pPert[j] += step;
      const rPert = computeResiduals(pPert);
      for (let i = 0; i < 12; i++) {
        J[i][j] = (rPert[i] - residuals[i]) / step;
      }
    }

    // Normal equations: (J^T J + lambda * diag(J^T J)) delta = -J^T r
    const JtJ: number[][] = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
    const Jtr: number[] = new Array<number>(6).fill(0);
    for (let r = 0; r < 6; r++) {
      for (let c = r; c < 6; c++) {
        let sum = 0;
        for (let i = 0; i < 12; i++) {
          sum += J[i][r] * J[i][c];
        }
        JtJ[r][c] = sum;
        JtJ[c][r] = sum;
      }
      let gSum = 0;
      for (let i = 0; i < 12; i++) {
        gSum += J[i][r] * residuals[i];
      }
      Jtr[r] = -gSum;
    }

    const damped = JtJ.map((row, r) =>
      row.map((val, c) => (r === c ? val + lambda * Math.max(val, 1e-6) : val))
    );
    const delta = solveLinear6x6(damped, Jtr);
    if (!delta) {
      lambda *= 10;
      continue;
    }

    const stepNorm = Math.hypot(...delta);
    if (stepNorm < 1e-8) break;

    const candidate = params.map((v, idx) => v + delta[idx]);
    const candRes = computeResiduals(candidate);
    const candCost = candRes.reduce((acc, r) => acc + r * r, 0);

    if (candCost < cost) {
      for (let idx = 0; idx < 6; idx++) params[idx] = candidate[idx];
      const relImpr = (cost - candCost) / Math.max(cost, 1e-12);
      residuals = candRes;
      cost = candCost;
      lambda = Math.max(lambda * 0.3, 1e-9);
      if (relImpr < 1e-10) break;
    } else {
      lambda = Math.min(lambda * 5, 1e9);
    }
  }

  const rmat = rodriguesToMatrix([params[0], params[1], params[2]]);
  const sy = Math.hypot(rmat[0], rmat[3]); // sqrt(rmat[0,0]^2 + rmat[1,0]^2)

  let pitch: number;
  let yaw: number;
  let roll: number;

  if (sy > 1e-6) {
    pitch = (Math.atan2(rmat[7], rmat[8]) * 180.0) / Math.PI;
    yaw = (Math.atan2(-rmat[6], sy) * 180.0) / Math.PI;
    roll = (Math.atan2(rmat[3], rmat[0]) * 180.0) / Math.PI;
  } else {
    pitch = (Math.atan2(-rmat[5], rmat[4]) * 180.0) / Math.PI;
    yaw = (Math.atan2(-rmat[6], sy) * 180.0) / Math.PI;
    roll = 0.0;
  }

  // Disambiguate solvePnP pitch flip
  if (Math.abs(pitch) > 90) {
    pitch = pitch > 0 ? pitch - 180.0 : pitch + 180.0;
  }

  return {
    yaw: clamp(Number.isFinite(yaw) ? yaw : 0, -90, 90),
    pitch: clamp(Number.isFinite(pitch) ? pitch : 0, -90, 90),
    roll: clamp(Number.isFinite(roll) ? roll : 0, -90, 90),
  };
}

function computeEyeEAR(landmarks: FacialPoint[], indices: readonly [number, number, number, number, number, number]): number | null {
  const pts = indices.map((idx) => landmarks[idx]);
  if (pts.some((p) => !isFinitePoint(p))) return null;
  const [p0, p1, p2, p3, p4, p5] = pts as FacialPoint[];
  const v1 = Math.hypot(p1.x - p5.x, p1.y - p5.y);
  const v2 = Math.hypot(p2.x - p4.x, p2.y - p4.y);
  const h = Math.hypot(p0.x - p3.x, p0.y - p3.y);
  if (h <= 1e-6) return 0;
  return clamp((v1 + v2) / (2.0 * h), 0.0, 1.0);
}

/**
 * Compute raw unsmoothed EAR matching Python `daisee_rich_feature_extraction_v2.py:249-256`.
 */
export function computeRawEAR(landmarks: FacialPoint[]): number | null {
  if (!landmarks || landmarks.length < 388) return null;
  const left = computeEyeEAR(landmarks, LEFT_EYE_INDICES);
  const right = computeEyeEAR(landmarks, RIGHT_EYE_INDICES);
  if (left === null || right === null) return null;
  return (left + right) / 2.0;
}

/**
 * Compute raw unsmoothed MAR matching Python `daisee_rich_feature_extraction_v2.py:259-272`.
 */
export function computeRawMAR(landmarks: FacialPoint[]): number | null {
  if (!landmarks || landmarks.length < 318) return null;
  const top = landmarks[13];
  const bottom = landmarks[14];
  const left = landmarks[61];
  const right = landmarks[291];
  const p82 = landmarks[82];
  const p87 = landmarks[87];
  const p312 = landmarks[312];
  const p317 = landmarks[317];
  if (![top, bottom, left, right, p82, p87, p312, p317].every(isFinitePoint)) {
    return null;
  }
  const v1 = Math.hypot(top.x - bottom.x, top.y - bottom.y);
  const v2 = Math.hypot(p82.x - p87.x, p82.y - p87.y);
  const v3 = Math.hypot(p312.x - p317.x, p312.y - p317.y);
  const h = Math.hypot(left.x - right.x, left.y - right.y);
  if (h <= 1e-6) return 0;
  return clamp((v1 + v2 + v3) / (2.0 * h), 0.0, 2.0);
}

/**
 * Compute 2D iris gaze offset `clip(hypot(gaze_h, gaze_v), 0, 1.414)` matching
 * Python `daisee_rich_feature_extraction_v2.py:275-317`.
 */
export function computeRawGazeOffset(landmarks: FacialPoint[]): number {
  if (!landmarks || landmarks.length <= Math.max(LEFT_IRIS_CENTER, RIGHT_IRIS_CENTER)) {
    return 0.0;
  }

  const leftIris = landmarks[LEFT_IRIS_CENTER];
  const leftOuter = landmarks[LEFT_EYE_INDICES[0]]; // 33
  const leftInner = landmarks[LEFT_EYE_INDICES[3]]; // 133
  const leftTop = landmarks[LEFT_EYE_INDICES[1]]; // 160
  const leftBottom = landmarks[LEFT_EYE_INDICES[4]]; // 153

  const rightIris = landmarks[RIGHT_IRIS_CENTER];
  const rightInner = landmarks[RIGHT_EYE_INDICES[0]]; // 362
  const rightOuter = landmarks[RIGHT_EYE_INDICES[3]]; // 263
  const rightTop = landmarks[RIGHT_EYE_INDICES[1]]; // 385
  const rightBottom = landmarks[RIGHT_EYE_INDICES[4]]; // 373

  const required = [
    leftIris,
    leftOuter,
    leftInner,
    leftTop,
    leftBottom,
    rightIris,
    rightInner,
    rightOuter,
    rightTop,
    rightBottom,
  ];
  if (required.some((p) => !isFinitePoint(p))) {
    return 0.0;
  }

  const eyeWLeft = Math.hypot(leftOuter.x - leftInner.x, leftOuter.y - leftInner.y);
  const eyeHLeft = Math.hypot(leftTop.x - leftBottom.x, leftTop.y - leftBottom.y);
  const centerXLeft = (leftInner.x + leftOuter.x) / 2.0;
  const centerYLeft = (leftTop.y + leftBottom.y) / 2.0;

  const hLeft = (leftIris.x - centerXLeft) / Math.max(eyeWLeft / 2.0, 1e-6);
  const vLeft = (leftIris.y - centerYLeft) / Math.max(eyeHLeft / 2.0, 1e-6);

  const eyeWRight = Math.hypot(rightOuter.x - rightInner.x, rightOuter.y - rightInner.y);
  const eyeHRight = Math.hypot(rightTop.x - rightBottom.x, rightTop.y - rightBottom.y);
  const centerXRight = (rightInner.x + rightOuter.x) / 2.0;
  const centerYRight = (rightTop.y + rightBottom.y) / 2.0;

  const hRight = (rightIris.x - centerXRight) / Math.max(eyeWRight / 2.0, 1e-6);
  const vRight = (rightIris.y - centerYRight) / Math.max(eyeHRight / 2.0, 1e-6);

  const gazeH = clamp((hLeft + hRight) / 2.0, -1.0, 1.0);
  const gazeV = clamp((vLeft + vRight) / 2.0, -1.0, 1.0);
  const offset = Math.hypot(gazeH, gazeV);
  return Number.isFinite(offset) ? clamp(offset, 0.0, 1.414) : 0.0;
}

/**
 * Compute the 12-d MediaPipe kinematic feature vector matching `mp_feature_names`:
 * ["ear", "delta_ear", "mar", "delta_mar", "gaze_offset", "delta_gaze",
 *  "yaw", "pitch", "roll", "v_head", "face_pres", "face_loss_dur"]
 */
export function extractMediaPipeKinematicFeatures(
  params: {
    faceDetected: boolean;
    ear?: number;
    mar?: number;
    gazeScore?: number;
    pose?: HeadPose;
    landmarks?: FacialPoint[];
    frameWidth?: number;
    frameHeight?: number;
    timestampMs?: number;
  },
  tracker: KinematicTrackerState
): Float32Array {
  const now = params.timestampMs ?? Date.now();
  const out = new Float32Array(DEFAULT_MP_DIM);

  if (!params.faceDetected) {
    const faceLossDurSec = Math.max(0, (now - tracker.lastFaceSeenMs) / 1000);
    out[10] = 0; // face_pres
    out[11] = faceLossDurSec; // face_loss_dur
    tracker.prevTimestampMs = now;
    tracker.hasPrev = false;
    return out;
  }

  tracker.lastFaceSeenMs = now;

  const landmarks = params.landmarks && params.landmarks.length > 0 ? params.landmarks : undefined;
  const rawEar = landmarks ? computeRawEAR(landmarks) : null;
  const rawMar = landmarks ? computeRawMAR(landmarks) : null;
  const pnpPose =
    landmarks && landmarks.length >= 455
      ? estimateSolvePnPHeadPose(landmarks, params.frameWidth ?? 640, params.frameHeight ?? 480)
      : undefined;

  const ear = rawEar !== null ? rawEar : Number.isFinite(params.ear) ? (params.ear as number) : 0.28;
  const mar = rawMar !== null ? rawMar : Number.isFinite(params.mar) ? (params.mar as number) : 0.15;
  const activePose = pnpPose ?? params.pose;
  const yaw = Number.isFinite(activePose?.yaw) ? activePose!.yaw : 0;
  const pitch = Number.isFinite(activePose?.pitch) ? activePose!.pitch : 0;
  const roll = Number.isFinite(activePose?.roll) ? activePose!.roll : 0;

  let gazeOffset = 0;
  if (landmarks) {
    gazeOffset = computeRawGazeOffset(landmarks);
  } else if (typeof params.gazeScore === 'number' && Number.isFinite(params.gazeScore)) {
    gazeOffset = Math.max(0, 1 - params.gazeScore);
  }

  let deltaEar = 0;
  let deltaMar = 0;
  let deltaGaze = 0;
  let vHead = 0;

  if (tracker.hasPrev) {
    deltaEar = ear - tracker.prevEar;
    deltaMar = mar - tracker.prevMar;
    deltaGaze = gazeOffset - tracker.prevGazeOffset;
    const dYaw = yaw - tracker.prevYaw;
    const dPitch = pitch - tracker.prevPitch;
    const dRoll = roll - tracker.prevRoll;
    // Matches Python daisee_sequences_50x12.npz: per-step Euclidean pose delta ||Delta(yaw, pitch, roll)||_2
    vHead = Math.sqrt(dYaw * dYaw + dPitch * dPitch + dRoll * dRoll);
  }

  tracker.prevEar = ear;
  tracker.prevMar = mar;
  tracker.prevGazeOffset = gazeOffset;
  tracker.prevYaw = yaw;
  tracker.prevPitch = pitch;
  tracker.prevRoll = roll;
  tracker.prevTimestampMs = now;
  tracker.hasPrev = true;

  out[0] = ear;
  out[1] = deltaEar;
  out[2] = mar;
  out[3] = deltaMar;
  out[4] = gazeOffset;
  out[5] = deltaGaze;
  out[6] = yaw;
  out[7] = pitch;
  out[8] = roll;
  out[9] = vHead;
  out[10] = 1; // face_pres
  out[11] = 0; // face_loss_dur
  return out;
}

export class CandidateBService {
  private static instance: CandidateBService | null = null;
  private session: ort.InferenceSession | null = null;
  private config: CandidateBConfig | null = null;
  private isInitializing: boolean = false;
  private isBusy: boolean = false;
  private lastSampleTimeMs: number = 0;
  private lastPrediction: CandidateBPrediction | null = null;
  private windowBuffer: BufferedFrame[] = [];

  private constructor() {
    configureOnnxWasm('CandidateB');
  }

  public static getInstance(): CandidateBService {
    if (!CandidateBService.instance) {
      CandidateBService.instance = new CandidateBService();
    }
    return CandidateBService.instance;
  }

  /**
   * Create an isolated instance (primarily for testing).
   */
  public static createIsolatedInstance(): CandidateBService {
    return new CandidateBService();
  }

  public async initialize(
    modelPath: string = DEFAULT_MODEL_PATH,
    configPath: string = DEFAULT_CONFIG_PATH,
    preloadedConfig?: CandidateBConfig
  ): Promise<boolean> {
    if (this.session && this.config) return true;
    if (this.isInitializing) return false;

    this.isInitializing = true;
    const startTime = performance.now();

    try {
      let loadedConfig: CandidateBConfig;
      if (preloadedConfig) {
        loadedConfig = preloadedConfig;
      } else {
        const res = await fetch(configPath);
        if (!res.ok) {
          throw new Error(`Failed to fetch Candidate B config (${res.status}) from ${configPath}`);
        }
        loadedConfig = (await res.json()) as CandidateBConfig;
      }

      this.validateConfig(loadedConfig);

      const sessionOptions: ort.InferenceSession.SessionOptions =
        typeof window !== 'undefined'
          ? { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
          : { graphOptimizationLevel: 'all' };

      this.session = await ort.InferenceSession.create(modelPath, sessionOptions);
      this.config = loadedConfig;

      const elapsed = Math.round(performance.now() - startTime);
      console.log(
        `[EduFlow][CandidateB] Initialized (${loadedConfig.model_status}) in ${elapsed}ms. Inputs:`,
        this.session.inputNames,
        'Outputs:',
        this.session.outputNames
      );
      return true;
    } catch (error: any) {
      console.warn(
        '[EduFlow][CandidateB] Failed to initialize ONNX session/config (operating in degraded shadow mode):',
        error?.message || error
      );
      this.session = null;
      this.config = null;
      return false;
    } finally {
      this.isInitializing = false;
    }
  }

  private validateConfig(cfg: CandidateBConfig): void {
    if (!cfg || !cfg.scaler || !cfg.calibration) {
      throw new Error('Invalid Candidate B config: missing scaler or calibration');
    }
    if (cfg.scaler.eff_mean.length !== cfg.eff_dim || cfg.scaler.eff_scale.length !== cfg.eff_dim) {
      throw new Error(`Invalid eff scaler dimensions (expected ${cfg.eff_dim})`);
    }
    if (cfg.scaler.mp_mean.length !== cfg.mp_dim || cfg.scaler.mp_scale.length !== cfg.mp_dim) {
      throw new Error(`Invalid mp scaler dimensions (expected ${cfg.mp_dim})`);
    }
  }

  public isReady(): boolean {
    return this.session !== null && this.config !== null;
  }

  public getConfig(): CandidateBConfig | null {
    return this.config;
  }

  public getLastPrediction(): CandidateBPrediction | null {
    return this.lastPrediction;
  }

  public getWindowStats(): { totalBuffered: number; validFrames: number; windowSize: number } {
    const seqLen = this.config?.sequence_length ?? DEFAULT_SEQ_LEN;
    let validFrames = 0;
    for (let i = 0; i < this.windowBuffer.length; i++) {
      if (this.windowBuffer[i].valid) validFrames++;
    }
    return {
      totalBuffered: this.windowBuffer.length,
      validFrames,
      windowSize: seqLen,
    };
  }

  public resetWindow(): void {
    this.windowBuffer = [];
    this.lastSampleTimeMs = 0;
    this.lastPrediction = null;
  }

  /**
   * Push a frame into the 50-frame sliding temporal window sampled at ~5 Hz (200ms stride).
   * Returns true if the frame was sampled into the window, false if throttled.
   */
  public pushFrame(input: CandidateBFrameInput): boolean {
    const now = input.timestamp ?? Date.now();
    const seqLen = this.config?.sequence_length ?? DEFAULT_SEQ_LEN;
    const effDim = this.config?.eff_dim ?? DEFAULT_EFF_DIM;
    const mpDim = this.config?.mp_dim ?? DEFAULT_MP_DIM;
    const strideMs = this.config?.sampling_rate_hz
      ? Math.round(1000 / this.config.sampling_rate_hz)
      : DEFAULT_STRIDE_MS;

    if (!input.forceSample && this.lastSampleTimeMs > 0 && now - this.lastSampleTimeMs < strideMs) {
      return false;
    }
    this.lastSampleTimeMs = now;

    const hasValidEmb = Boolean(input.embedding && input.embedding.length === effDim);
    const hasValidMp = Boolean(input.mpFeatures && input.mpFeatures.length === mpDim);
    const valid = Boolean(input.faceDetected && hasValidEmb && hasValidMp);

    const embCopy = new Float32Array(effDim);
    if (valid && input.embedding) {
      for (let i = 0; i < effDim; i++) {
        const v = input.embedding[i];
        embCopy[i] = Number.isFinite(v) ? v : 0;
      }
    }

    const mpCopy = new Float32Array(mpDim);
    if (valid && input.mpFeatures) {
      for (let i = 0; i < mpDim; i++) {
        const v = input.mpFeatures[i];
        mpCopy[i] = Number.isFinite(v) ? v : 0;
      }
    }

    this.windowBuffer.push({
      embedding: embCopy,
      mpFeatures: mpCopy,
      valid,
      timestamp: now,
    });

    while (this.windowBuffer.length > seqLen) {
      this.windowBuffer.shift();
    }

    return true;
  }

  /**
   * Build StandardScaler-normalized tensors [1, 50, 1280], [1, 50, 12], and bool mask [1, 50].
   * Invalid or padded frames are strictly zero-filled with mask = false.
   */
  public buildScaledTensors(): {
    xa: ort.Tensor;
    xb: ort.Tensor;
    mask: ort.Tensor;
    validFrames: number;
  } {
    const cfg = this.config!;
    const seqLen = cfg.sequence_length;
    const effDim = cfg.eff_dim;
    const mpDim = cfg.mp_dim;
    const { eff_mean, eff_scale, mp_mean, mp_scale } = cfg.scaler;

    const xaData = new Float32Array(seqLen * effDim);
    const xbData = new Float32Array(seqLen * mpDim);
    const maskData = new Uint8Array(seqLen); // ort 'bool' tensor uses Uint8Array (0/1)

    const count = Math.min(this.windowBuffer.length, seqLen);
    const startOffset = seqLen - count; // Right-align recent frames; left-pad older slots with 0/false
    let validFrames = 0;

    for (let i = 0; i < count; i++) {
      const frame = this.windowBuffer[this.windowBuffer.length - count + i];
      const t = startOffset + i;
      if (!frame.valid) {
        maskData[t] = 0;
        continue;
      }

      maskData[t] = 1;
      validFrames++;

      const xaBase = t * effDim;
      for (let d = 0; d < effDim; d++) {
        const scale = eff_scale[d] !== 0 ? eff_scale[d] : 1;
        xaData[xaBase + d] = (frame.embedding[d] - eff_mean[d]) / scale;
      }

      const xbBase = t * mpDim;
      for (let k = 0; k < mpDim; k++) {
        const scale = mp_scale[k] !== 0 ? mp_scale[k] : 1;
        xbData[xbBase + k] = (frame.mpFeatures[k] - mp_mean[k]) / scale;
      }
    }

    return {
      xa: new ort.Tensor('float32', xaData, [1, seqLen, effDim]),
      xb: new ort.Tensor('float32', xbData, [1, seqLen, mpDim]),
      mask: new ort.Tensor('bool', maskData, [1, seqLen]),
      validFrames,
    };
  }

  /**
   * Run Candidate B temporal ONNX inference on the current 50-frame window.
   * Returns INSUFFICIENT_DATA with confidence: 0 when validFrames < 10.
   */
  public async inferWindow(): Promise<CandidateBPrediction> {
    const nowMs = Date.now();

    if (!this.session || !this.config) {
      const fallback: CandidateBPrediction = {
        model_id: 'candidate_b_g_raw',
        model_status: 'RESEARCH_CANDIDATE',
        task: 'binary_boredom',
        status: 'UNINITIALIZED',
        probability: null,
        is_positive: false,
        threshold: 0.26,
        uncertainty: null,
        confidence: 0,
        valid_frames: 0,
        window_size: DEFAULT_SEQ_LEN,
        latencyMs: 0,
        timestamp: nowMs,
      };
      this.lastPrediction = fallback;
      return fallback;
    }

    const cfg = this.config;
    const { validFrames } = this.getWindowStats();

    if (validFrames < MIN_VALID_FRAMES) {
      const insufficient: CandidateBPrediction = {
        model_id: cfg.model_id,
        model_status: cfg.model_status,
        task: cfg.task,
        status: 'INSUFFICIENT_DATA',
        probability: null,
        is_positive: false,
        threshold: cfg.calibration.threshold,
        uncertainty: null,
        confidence: 0,
        valid_frames: validFrames,
        window_size: cfg.sequence_length,
        latencyMs: 0,
        timestamp: nowMs,
      };
      this.lastPrediction = insufficient;
      return insufficient;
    }

    if (this.isBusy && this.lastPrediction) {
      return this.lastPrediction;
    }

    this.isBusy = true;
    const startTime = performance.now();
    let xa: ort.Tensor | null = null;
    let xb: ort.Tensor | null = null;
    let mask: ort.Tensor | null = null;

    try {
      ({ xa, xb, mask } = this.buildScaledTensors());
      const results = await this.session.run({ xa, xb, mask });

      const logitsTensor = results['logits'] || results[this.session.outputNames[0] || 'logits'];
      if (!logitsTensor || !logitsTensor.data || logitsTensor.data.length < 2) {
        throw new Error('Candidate B inference returned invalid logits tensor');
      }

      const logitsData = logitsTensor.data as Float32Array;
      const logit0 = Number(logitsData[0]);
      const logit1 = Number(logitsData[1]);

      if (!Number.isFinite(logit0) || !Number.isFinite(logit1)) {
        throw new Error('Candidate B inference produced non-finite logits');
      }

      const z = cfg.calibration.platt_coef * (logit1 - logit0) + cfg.calibration.platt_intercept;
      const p1 = 1 / (1 + Math.exp(-z));
      const uncertainty = Math.max(0, Math.min(1, 1 - 2 * Math.abs(p1 - 0.5)));
      const confidence = Math.max(0, Math.min(1, 2 * Math.abs(p1 - 0.5)));
      const latencyMs = Math.round(performance.now() - startTime);

      const prediction: CandidateBPrediction = {
        model_id: cfg.model_id,
        model_status: cfg.model_status,
        task: cfg.task,
        status: 'SUCCESS',
        probability: p1,
        is_positive: p1 >= cfg.calibration.threshold,
        threshold: cfg.calibration.threshold,
        uncertainty,
        confidence,
        valid_frames: validFrames,
        window_size: cfg.sequence_length,
        latencyMs,
        timestamp: Date.now(),
        logits: [logit0, logit1],
      };

      this.lastPrediction = prediction;
      return prediction;
    } catch (error: any) {
      console.warn('[EduFlow][CandidateB] Inference execution error:', error?.message || error);
      const errPred: CandidateBPrediction = {
        model_id: cfg.model_id,
        model_status: cfg.model_status,
        task: cfg.task,
        status: 'ERROR',
        probability: null,
        is_positive: false,
        threshold: cfg.calibration.threshold,
        uncertainty: null,
        confidence: 0,
        valid_frames: validFrames,
        window_size: cfg.sequence_length,
        latencyMs: Math.round(performance.now() - startTime),
        timestamp: Date.now(),
        error: error?.message || String(error),
      };
      this.lastPrediction = errPred;
      return errPred;
    } finally {
      try {
        (xa as any)?.dispose?.();
        (xb as any)?.dispose?.();
        (mask as any)?.dispose?.();
      } catch {}
      this.isBusy = false;
    }
  }

  public async dispose(): Promise<void> {
    if (this.session) {
      try {
        await this.session.release();
      } catch (e) {
        console.warn('[EduFlow][CandidateB] Error releasing ONNX session:', e);
      }
      this.session = null;
    }
    this.config = null;
    this.isBusy = false;
    this.resetWindow();
  }
}

export const candidateBService = CandidateBService.getInstance();
