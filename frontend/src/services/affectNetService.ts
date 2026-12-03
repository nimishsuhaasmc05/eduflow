/**
 * AffectNet EfficientNet-B0 ONNX Browser Inference Service (Shadow Mode)
 *
 * Implements browser-side AffectNet emotion classification and continuous
 * valence-arousal estimation using onnxruntime-web.
 *
 * Architectural & Operational Guarantees:
 * 1. Shadow Mode Only: Completely decoupled from mastery calculation,
 *    adaptive quiz difficulty, and closed-loop interventions.
 * 2. Privacy Boundary: Face crops and tensors are computed strictly in-memory
 *    via offscreen canvas. Raw video frames and crops NEVER leave client memory.
 * 3. Graceful Fallback: Model load failures or runtime inference errors
 *    never crash the vision loop or degrade MediaPipe telemetry.
 * 4. Strict Resource Management: Non-overlapping busy lock and throttled
 *    execution (~1.5s interval) prevent UI thread starvation.
 */

import * as ort from 'onnxruntime-web';
import { configureOnnxWasm } from './onnxConfig.ts';
import type { FacialPoint } from '../types';

export const AFFECTNET_EMOTION_CLASSES = [
  'Anger',
  'Contempt',
  'Disgust',
  'Fear',
  'Happy',
  'Neutral',
  'Sad',
  'Surprise',
] as const;

export type AffectNetEmotion = (typeof AFFECTNET_EMOTION_CLASSES)[number];

export interface AffectNetResult {
  probabilities: Record<AffectNetEmotion, number>;
  dominantEmotion: AffectNetEmotion;
  confidence: number;
  valence: number; // Continuous affective dimension [-1.0, 1.0]
  arousal: number; // Continuous affective dimension [-1.0, 1.0]
  embedding?: Float32Array | null; // Optional 1280-d backbone embedding from dual-output model
  inferenceLatencyMs: number;
  timestamp: number;
  status: 'SUCCESS' | 'NO_FACE' | 'ERROR' | 'UNINITIALIZED' | 'BUSY';
}

export interface AffectNetTelemetryEvent {
  modelName: string;
  modelVersion: string;
  dominantEmotion: AffectNetEmotion;
  confidence: number;
  valence: number;
  arousal: number;
  probabilities: Record<AffectNetEmotion, number>;
  embedding?: Float32Array | null;
  inferenceLatencyMs: number;
  timestamp: number;
  mediaPipeAlignment: {
    faceDetected: boolean;
    landmarkCount: number;
  };
}

export interface FaceCropRect {
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

/**
 * Compute rectangular face crop matching Python `run_full_extraction.py:103-114`:
 * min/max of landmarks in pixel coords + 20% margin per axis, clamped to frame bounds.
 */
export function computeFaceCropRect(
  landmarks: FacialPoint[],
  videoW: number,
  videoH: number
): FaceCropRect | null {
  if (!landmarks || landmarks.length === 0 || videoW <= 0 || videoH <= 0) {
    return null;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < landmarks.length; i++) {
    const pt = landmarks[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  const x1 = Math.max(0, Math.trunc(minX * videoW));
  const y1 = Math.max(0, Math.trunc(minY * videoH));
  const x2 = Math.min(videoW, Math.trunc(maxX * videoW));
  const y2 = Math.min(videoH, Math.trunc(maxY * videoH));

  if (x2 <= x1 || y2 <= y1) {
    return null;
  }

  const mw = Math.trunc((x2 - x1) * 0.2);
  const mh = Math.trunc((y2 - y1) * 0.2);
  const cropX = Math.max(0, x1 - mw);
  const cropY = Math.max(0, y1 - mh);
  const cropX2 = Math.min(videoW, x2 + mw);
  const cropY2 = Math.min(videoH, y2 + mh);
  const cropW = cropX2 - cropX;
  const cropH = cropY2 - cropY;

  if (cropW <= 0 || cropH <= 0) {
    return null;
  }

  return { cropX, cropY, cropW, cropH };
}

export class AffectNetService {
  private static instance: AffectNetService | null = null;
  private session: ort.InferenceSession | null = null;
  private isInitializing: boolean = false;
  private isBusy: boolean = false;
  private lastInferenceTime: number = 0;
  private offscreenCanvas: HTMLCanvasElement | null = null;
  private offscreenCtx: CanvasRenderingContext2D | null = null;
  private lastResult: AffectNetResult | null = null;
  private listeners: ((event: AffectNetTelemetryEvent) => void)[] = [];

  // Configurable parameters
  private readonly inputSize = 224;
  private readonly throttleIntervalMs = 1500; // Run inference at most every 1.5 seconds by default
  private readonly dualModelPath = '/models/affectnet_enet_b0_dual.onnx';
  private readonly fallbackModelPath = '/models/affectnet_enet_b0.onnx';
  private readonly defaultModelPath = '/models/affectnet_enet_b0_dual.onnx';
  private activeModelPath: string | null = null;

  // ImageNet normalization constants
  private readonly imageNetMean = [0.485, 0.456, 0.406];
  private readonly imageNetStd = [0.229, 0.224, 0.225];

  private constructor() {
    configureOnnxWasm('AffectNet');
  }

  public static getInstance(): AffectNetService {
    if (!AffectNetService.instance) {
      AffectNetService.instance = new AffectNetService();
    }
    return AffectNetService.instance;
  }

  /**
   * Initialize the ONNX inference session.
   * Gracefully logs and catches errors without propagating crashes.
   */
  public async initialize(modelPath: string = this.defaultModelPath): Promise<boolean> {
    if (this.session) return true;
    if (this.isInitializing) return false;

    this.isInitializing = true;
    const startTime = performance.now();

    try {
      console.log(`[EduFlow][AffectNet] Initializing ONNX session from ${modelPath}...`);

      // Initialize offscreen canvas for zero-allocation rendering
      if (typeof document !== 'undefined') {
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCanvas.width = this.inputSize;
        this.offscreenCanvas.height = this.inputSize;
        this.offscreenCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
      }

      const options: ort.InferenceSession.SessionOptions = {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      };

      try {
        this.session = await ort.InferenceSession.create(modelPath, options);
        this.activeModelPath = modelPath;
      } catch (primaryErr) {
        if (modelPath === this.dualModelPath) {
          console.warn(`[EduFlow][AffectNet] Dual model failed to load (${modelPath}), falling back to ${this.fallbackModelPath}`);
          this.session = await ort.InferenceSession.create(this.fallbackModelPath, options);
          this.activeModelPath = this.fallbackModelPath;
        } else {
          throw primaryErr;
        }
      }

      const elapsed = Math.round(performance.now() - startTime);
      console.log(`[EduFlow][AffectNet] Session initialized successfully from ${this.activeModelPath} in ${elapsed}ms. Inputs:`, this.session.inputNames, 'Outputs:', this.session.outputNames);
      return true;
    } catch (error: any) {
      console.warn('[EduFlow][AffectNet] Failed to initialize ONNX session (operating in degraded shadow mode):', error?.message || error);
      this.session = null;
      this.activeModelPath = null;
      return false;
    } finally {
      this.isInitializing = false;
    }
  }

  public isReady(): boolean {
    return this.session !== null;
  }

  public hasEmbeddingOutput(): boolean {
    return Boolean(this.session && Array.isArray(this.session.outputNames) && this.session.outputNames.includes('embedding'));
  }

  public getLastResult(): AffectNetResult | null {
    return this.lastResult;
  }

  public onTelemetry(callback: (event: AffectNetTelemetryEvent) => void): () => void {
    this.listeners.push(callback);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  /**
   * Preprocess facial region from video element using MediaPipe landmarks.
   * Extracts rectangular face bounding box with 20% margin per axis (matching Python
   * run_full_extraction.py), bilinearly resizes to 224x224, normalizes with
   * ImageNet mean/std, and formats into NCHW Float32 tensor.
   */
  public preprocess(
    videoEl: HTMLVideoElement,
    landmarks: FacialPoint[]
  ): ort.Tensor | null {
    if (!this.offscreenCanvas || !this.offscreenCtx) {
      if (typeof document !== 'undefined') {
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCanvas.width = this.inputSize;
        this.offscreenCanvas.height = this.inputSize;
        this.offscreenCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
      }
      if (!this.offscreenCanvas || !this.offscreenCtx) return null;
    }

    if (!landmarks || landmarks.length === 0) return null;

    const videoW = videoEl.videoWidth || 640;
    const videoH = videoEl.videoHeight || 480;

    const rect = computeFaceCropRect(landmarks, videoW, videoH);
    if (!rect) return null;

    // Render cropped face to offscreen 224x224 canvas using bilinear interpolation
    this.offscreenCtx.imageSmoothingEnabled = true;
    this.offscreenCtx.drawImage(
      videoEl,
      rect.cropX,
      rect.cropY,
      rect.cropW,
      rect.cropH,
      0,
      0,
      this.inputSize,
      this.inputSize
    );

    // Read pixel data (RGBA)
    const imgData = this.offscreenCtx.getImageData(0, 0, this.inputSize, this.inputSize).data;
    return this.preprocessRgbaToTensor(imgData);
  }

  /**
   * Convert a 224x224 RGBA pixel buffer into an ImageNet-standardized NCHW tensor [1, 3, 224, 224].
   */
  public preprocessRgbaToTensor(imgData: Uint8ClampedArray | Uint8Array): ort.Tensor {
    const numPixels = this.inputSize * this.inputSize;
    const floatData = new Float32Array(3 * numPixels);
    const rOffset = 0;
    const gOffset = numPixels;
    const bOffset = 2 * numPixels;

    for (let i = 0; i < numPixels; i++) {
      const rgbaIdx = i * 4;
      const r = imgData[rgbaIdx] / 255.0;
      const g = imgData[rgbaIdx + 1] / 255.0;
      const b = imgData[rgbaIdx + 2] / 255.0;

      // ImageNet standardization: (pixel - mean) / std
      floatData[rOffset + i] = (r - this.imageNetMean[0]) / this.imageNetStd[0];
      floatData[gOffset + i] = (g - this.imageNetMean[1]) / this.imageNetStd[1];
      floatData[bOffset + i] = (b - this.imageNetMean[2]) / this.imageNetStd[2];
    }

    return new ort.Tensor('float32', floatData, [1, 3, this.inputSize, this.inputSize]);
  }

  /**
   * Numerically stable softmax function for logits array.
   */
  public computeSoftmax(logits: number[]): number[] {
    if (!logits || logits.length === 0) return [];
    let maxLogit = -Infinity;
    for (let i = 0; i < logits.length; i++) {
      if (logits[i] > maxLogit) maxLogit = logits[i];
    }

    let sumExp = 0.0;
    const exps = new Float64Array(logits.length);
    for (let i = 0; i < logits.length; i++) {
      const val = Math.exp(logits[i] - maxLogit);
      exps[i] = val;
      sumExp += val;
    }

    const probs: number[] = new Array(logits.length);
    for (let i = 0; i < logits.length; i++) {
      probs[i] = sumExp > 0 ? exps[i] / sumExp : 0;
    }
    return probs;
  }

  /**
   * Run AffectNet shadow inference on a video frame.
   * Fully non-blocking, throttled, and busy-locked.
   */
  public async inferShadow(
    videoEl: HTMLVideoElement,
    landmarks: FacialPoint[],
    throttleMs: number = this.throttleIntervalMs
  ): Promise<AffectNetResult | null> {
    const now = performance.now();

    // Guard: Check session availability
    if (!this.session) {
      return null;
    }

    // Guard: Document hidden (background tab)
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return null;
    }

    // Guard: Busy lock (never queue overlapping inference calls)
    if (this.isBusy) {
      return null;
    }

    // Guard: Throttling interval
    if (now - this.lastInferenceTime < throttleMs) {
      return null;
    }

    // Guard: Face detection
    if (!landmarks || landmarks.length === 0) {
      this.lastResult = {
        probabilities: this.createEmptyProbabilities(),
        dominantEmotion: 'Neutral',
        confidence: 0,
        valence: 0,
        arousal: 0,
        inferenceLatencyMs: 0,
        timestamp: Date.now(),
        status: 'NO_FACE',
      };
      return this.lastResult;
    }

    this.isBusy = true;
    this.lastInferenceTime = now;
    const startTime = performance.now();

    let inputTensor: ort.Tensor | null = null;
    try {
      // 1. Preprocess face crop into tensor
      inputTensor = this.preprocess(videoEl, landmarks);
      if (!inputTensor) {
        return null;
      }

      // 2. Run ONNX model inference
      const inputName = this.session.inputNames[0] || 'input';
      const feeds: Record<string, ort.Tensor> = { [inputName]: inputTensor };
      const results = await this.session.run(feeds);

      const outputName = (Array.isArray(this.session.outputNames) && this.session.outputNames.includes('logits'))
        ? 'logits'
        : (this.session.outputNames?.[0] || 'output');
      const outputTensor = results[outputName];

      if (!outputTensor || !outputTensor.data) {
        throw new Error('Inference returned empty output tensor');
      }

      const outputData = outputTensor.data as Float32Array;
      if (outputData.length < 10) {
        throw new Error(`Unexpected output dimension ${outputData.length}, expected at least 10`);
      }

      const embeddingTensor = results['embedding'];
      const embedding =
        embeddingTensor && embeddingTensor.data && embeddingTensor.data.length === 1280
          ? new Float32Array(embeddingTensor.data as Float32Array)
          : null;

      // 3. Extract 8 canonical emotion logits and calculate softmax probabilities
      const emotionLogits: number[] = [];
      for (let i = 0; i < 8; i++) {
        emotionLogits.push(outputData[i]);
      }
      const probs = this.computeSoftmax(emotionLogits);

      let maxProb = -1;
      let dominantIdx = 5; // Default to Neutral (idx 5)
      const probabilitiesRecord: Record<AffectNetEmotion, number> = {} as any;

      for (let i = 0; i < 8; i++) {
        const emotionName = AFFECTNET_EMOTION_CLASSES[i];
        const p = probs[i];
        probabilitiesRecord[emotionName] = p;
        if (p > maxProb) {
          maxProb = p;
          dominantIdx = i;
        }
      }

      // 4. Extract continuous Valence & Arousal (indices 8 & 9, raw float, clamped to [-1.0, 1.0])
      const rawValence = Math.max(-1.0, Math.min(1.0, outputData[8]));
      const rawArousal = Math.max(-1.0, Math.min(1.0, outputData[9]));

      const latencyMs = Math.round(performance.now() - startTime);

      const result: AffectNetResult = {
        probabilities: probabilitiesRecord,
        dominantEmotion: AFFECTNET_EMOTION_CLASSES[dominantIdx],
        confidence: maxProb,
        valence: rawValence,
        arousal: rawArousal,
        embedding,
        inferenceLatencyMs: latencyMs,
        timestamp: Date.now(),
        status: 'SUCCESS',
      };

      this.lastResult = result;

      // 5. Emit telemetry event to listeners
      const telemetryEvent: AffectNetTelemetryEvent = {
        modelName: 'AffectNet_EfficientNet_B0',
        modelVersion: embedding ? 'stage2_dual_v1' : 'stage2_shadow_v1',
        dominantEmotion: result.dominantEmotion,
        confidence: result.confidence,
        valence: result.valence,
        arousal: result.arousal,
        probabilities: result.probabilities,
        embedding,
        inferenceLatencyMs: latencyMs,
        timestamp: result.timestamp,
        mediaPipeAlignment: {
          faceDetected: true,
          landmarkCount: landmarks.length,
        },
      };

      for (const listener of this.listeners) {
        try {
          listener(telemetryEvent);
        } catch (e) {
          console.warn('[EduFlow][AffectNet] Listener error:', e);
        }
      }

      return result;
    } catch (err: any) {
      console.warn('[EduFlow][AffectNet] Inference execution error in shadow mode:', err?.message || err);
      this.lastResult = {
        probabilities: this.createEmptyProbabilities(),
        dominantEmotion: 'Neutral',
        confidence: 0,
        valence: 0,
        arousal: 0,
        inferenceLatencyMs: Math.round(performance.now() - startTime),
        timestamp: Date.now(),
        status: 'ERROR',
      };
      return this.lastResult;
    } finally {
      try {
        (inputTensor as any)?.dispose?.();
      } catch { }
      this.isBusy = false;
    }
  }

  private createEmptyProbabilities(): Record<AffectNetEmotion, number> {
    const record: Record<AffectNetEmotion, number> = {} as any;
    for (const em of AFFECTNET_EMOTION_CLASSES) {
      record[em] = 0;
    }
    return record;
  }

  /**
   * Release session and memory resources cleanly.
   */
  public async dispose(): Promise<void> {
    if (this.session) {
      try {
        await this.session.release();
      } catch (e) {
        console.warn('[EduFlow][AffectNet] Error releasing ONNX session:', e);
      }
      this.session = null;
    }
    this.offscreenCanvas = null;
    this.offscreenCtx = null;
    this.lastResult = null;
    this.activeModelPath = null;
    this.isBusy = false;
    this.listeners = [];
  }
}

export const affectNetService = AffectNetService.getInstance();
