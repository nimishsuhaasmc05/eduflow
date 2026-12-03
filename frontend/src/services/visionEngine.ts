import { WebcamStatus, FacialPoint, CandidateBPrediction } from '../types';
import { attentionMonitor } from './attentionMonitor';
import type { AffectNetResult } from './affectNetService';
import type { CandidateAPrediction } from './candidateAService';
import type { CandidateCPrediction } from './candidateCService';
import type { CandidateEPrediction } from './candidateEService';

declare global {
  interface Window {
    FaceMesh?: any;
    Camera?: any;
  }
}

export type FacialLandmark = FacialPoint;

export type MLModelStatus = 'UNINITIALIZED' | 'INITIALIZING' | 'READY' | 'ERROR';

export interface VisionState {
  status: WebcamStatus;
  fps: number;
  landmarkCount: number;
  errorMessage: string | null;
  faceDetected: boolean;
  cameraAvailable?: boolean;
  recoveryPrompt?: string | null;
  isTabHidden?: boolean;
  affectNet?: AffectNetResult | null;
  candidateA?: CandidateAPrediction | null;
  candidateB?: CandidateBPrediction | null;
  candidateC?: CandidateCPrediction | null;
  candidateE?: CandidateEPrediction | null;
  candidateCExpanded?: CandidateCPrediction | null;
  candidateEExpanded?: CandidateEPrediction | null;
  affectNetStatus?: MLModelStatus;
  candidateAStatus?: MLModelStatus;
  candidateBStatus?: MLModelStatus;
  candidateCStatus?: MLModelStatus;
  candidateEStatus?: MLModelStatus;
  candidateCExpandedStatus?: MLModelStatus;
  candidateEExpandedStatus?: MLModelStatus;
}

export type VisionStateCallback = (state: VisionState, landmarks: FacialPoint[]) => void;

export class ClientVisionEngine {
  private videoElement: HTMLVideoElement | null = null;
  private canvasElement: HTMLCanvasElement | null = null;
  private isRunning: boolean = false;
  private isMediaPipeInitialized: boolean = false;
  private faceMeshInstance: any = null;
  private animFrameId: number | null = null;
  private metadataTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private mediaStream: MediaStream | null = null;
  private callback: VisionStateCallback | null = null;
  private runGeneration: number = 0;
  private deviceCheckGeneration: number = 0;
  private wasDisconnected: boolean = false;
  private tabHidden: boolean = false;
  private deviceChangeHandler: (() => void) | null = null;
  private deviceMonitorAttached: boolean = false;
  private affectNetSvc: typeof import('./affectNetService').affectNetService | null = null;
  private candidateASvc: typeof import('./candidateAService').candidateAService | null = null;
  private candidateBSvc: typeof import('./candidateBService').candidateBService | null = null;
  private candidateCSvc: typeof import('./candidateCService').candidateCService | null = null;
  private candidateESvc: typeof import('./candidateEService').candidateEService | null = null;
  private candidateCExpandedSvc: typeof import('./candidateCExpandedService').candidateCExpandedService | null = null;
  private candidateEExpandedSvc: typeof import('./candidateEExpandedService').candidateEExpandedService | null = null;
  private candidateBTracker: import('./candidateBService').KinematicTrackerState | null = null;
  private candidateBHelpers: {
    createKinematicTrackerState: typeof import('./candidateBService').createKinematicTrackerState;
    extractMediaPipeKinematicFeatures: typeof import('./candidateBService').extractMediaPipeKinematicFeatures;
  } | null = null;

  // FPS Tracking
  private frameCount: number = 0;
  private lastFpsUpdate: number = performance.now();
  private currentFps: number = 0;

  // Internal State
  private currentState: VisionState = {
    status: 'OFFLINE',
    fps: 0,
    landmarkCount: 0,
    errorMessage: null,
    faceDetected: false,
    cameraAvailable: true,
    recoveryPrompt: null,
    isTabHidden: false,
    affectNet: null,
    candidateA: null,
    candidateB: null,
    candidateC: null,
    candidateE: null,
    candidateCExpanded: null,
    candidateEExpanded: null,
    affectNetStatus: 'UNINITIALIZED',
    candidateAStatus: 'UNINITIALIZED',
    candidateBStatus: 'UNINITIALIZED',
    candidateCStatus: 'UNINITIALIZED',
    candidateEStatus: 'UNINITIALIZED',
    candidateCExpandedStatus: 'UNINITIALIZED',
    candidateEExpandedStatus: 'UNINITIALIZED',
  };

  private log(stage: string, detail?: any) {
    console.log(`[Edu-Flow][MediaPipe] ${stage}`, detail !== undefined ? detail : '');
  }

  public async initialize(
    videoEl: HTMLVideoElement,
    canvasEl: HTMLCanvasElement,
    legacyCallback?: (metrics: any, landmarks: FacialPoint[]) => void
  ): Promise<void> {
    const wrappedCallback: VisionStateCallback = (state, landmarks) => {
      if (legacyCallback) {
        const metrics = attentionMonitor.deriveAffectiveMetrics(landmarks, state.fps);
        legacyCallback(metrics, landmarks);
      }
    };
    return this.start(videoEl, canvasEl, wrappedCallback);
  }

  public injectStateOverride(state: string): void {
    // Compatibility no-op
  }

  public attachDeviceMonitor(onUpdate?: VisionStateCallback): void {
    if (onUpdate && !this.callback) {
      this.callback = onUpdate;
    }
    if (this.deviceMonitorAttached) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) return;

    const handler = () => {
      void this.handleDeviceChange();
    };
    this.deviceChangeHandler = handler;

    if (typeof navigator.mediaDevices.addEventListener === 'function') {
      navigator.mediaDevices.addEventListener('devicechange', handler);
      this.deviceMonitorAttached = true;
    } else if ('ondevicechange' in navigator.mediaDevices) {
      navigator.mediaDevices.ondevicechange = handler;
      this.deviceMonitorAttached = true;
    }
  }

  public detachDeviceMonitor(): void {
    this.deviceCheckGeneration++;
    if (!this.deviceMonitorAttached || !this.deviceChangeHandler) {
      this.deviceMonitorAttached = false;
      this.deviceChangeHandler = null;
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      if (typeof navigator.mediaDevices.removeEventListener === 'function') {
        navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      } else if (navigator.mediaDevices.ondevicechange === this.deviceChangeHandler) {
        navigator.mediaDevices.ondevicechange = null;
      }
    }
    this.deviceMonitorAttached = false;
    this.deviceChangeHandler = null;
  }

  public async handleDeviceChange(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const checkGen = ++this.deviceCheckGeneration;

    let devices: MediaDeviceInfo[] = [];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      return;
    }

    if (checkGen !== this.deviceCheckGeneration) return;

    const hasVideoInput = devices.some((d) => d.kind === 'videoinput');

    if (this.currentState.status === 'CONNECTED') {
      const tracks = this.mediaStream?.getVideoTracks() || [];
      const activeTrackAlive = tracks.some((t) => t.readyState !== 'ended');
      if (!hasVideoInput || (tracks.length > 0 && !activeTrackAlive)) {
        this.log('Device change detected camera removal while CONNECTED.');
        this.handleCameraDisconnection('Webcam disconnected. Reconnect your camera to resume.', hasVideoInput);
      }
      return;
    }

    if (!this.isRunning) {
      if (hasVideoInput && this.wasDisconnected) {
        this.updateState({
          cameraAvailable: true,
          recoveryPrompt: 'Camera detected. Click Start Camera when you are ready to resume.',
        });
        if (this.callback) {
          this.callback(this.currentState, []);
        }
      } else if (!hasVideoInput && this.currentState.cameraAvailable !== false) {
        this.updateState({
          cameraAvailable: false,
          recoveryPrompt: null,
        });
        if (this.callback) {
          this.callback(this.currentState, []);
        }
      }
    }
  }

  public setTabHidden(hidden: boolean): void {
    this.tabHidden = hidden;
    if (hidden) {
      if (this.animFrameId !== null) {
        cancelAnimationFrame(this.animFrameId);
        this.animFrameId = null;
      }
      this.candidateCExpandedSvc?.resetWindow();
      this.candidateEExpandedSvc?.resetWindow();
      this.updateState({
        isTabHidden: true,
        faceDetected: false,
        landmarkCount: 0,
        affectNet: null,
        candidateB: null,
        candidateCExpanded: null,
        candidateEExpanded: null,
      });
      if (this.callback) {
        this.callback(this.currentState, []);
      }
    } else {
      this.updateState({ isTabHidden: false });
      if (this.isRunning && this.currentState.status === 'CONNECTED' && this.animFrameId === null) {
        this.lastFpsUpdate = performance.now();
        this.frameCount = 0;
        this.runDetectionLoop();
      }
    }
  }

  public async start(
    videoEl: HTMLVideoElement,
    canvasEl: HTMLCanvasElement,
    onUpdate: VisionStateCallback
  ): Promise<void> {
    // Clean up any existing running instance before starting fresh
    if (this.isRunning || this.mediaStream || this.faceMeshInstance) {
      await this.stop();
    }

    const gen = ++this.runGeneration;
    this.videoElement = videoEl;
    this.canvasElement = canvasEl;
    this.callback = onUpdate;
    this.attachDeviceMonitor(onUpdate);
    this.isRunning = true;
    this.isMediaPipeInitialized = false;
    this.wasDisconnected = false;

    this.updateState({
      status: 'INITIALIZING',
      errorMessage: null,
      recoveryPrompt: null,
      isTabHidden: this.tabHidden,
    });
    this.log('Stage 1: Checking browser context & camera support...');

    try {
      // 1. Check for Secure Context (HTTPS or localhost)
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        const host = window.location.hostname;
        if (host !== 'localhost' && host !== '127.0.0.1') {
          throw new Error(`INSECURE_CONTEXT: Camera access is disabled over plain HTTP LAN (${window.location.host}). Browsers require a Secure Context (http://localhost:5174 or HTTPS) for webcam access.`);
        }
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam access (getUserMedia) is not supported by your browser.');
      }

      // 2. Request Camera MediaStream
      this.log('Stage 2: Requesting getUserMedia webcam stream...');
      const acquiredStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      // Abort if stop() or a newer start() ran while awaiting getUserMedia
      if (gen !== this.runGeneration || !this.isRunning) {
        acquiredStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {}
        });
        return;
      }

      this.mediaStream = acquiredStream;

      // Attach track lifecycle listeners to handle camera unplug, mute, or permission revocation
      const videoTracks = this.mediaStream.getVideoTracks();
      videoTracks.forEach((track) => {
        track.onended = () => {
          if (gen !== this.runGeneration) return;
          this.log('Webcam track ended (camera unplugged, revoked or disabled). Transitioning out of CONNECTED.');
          this.handleCameraDisconnection('Webcam disconnected or permission revoked.', false);
        };
        track.onmute = () => {
          if (gen !== this.runGeneration) return;
          this.log('Webcam track muted. Suspending live observations.');
          this.candidateCExpandedSvc?.resetWindow();
          this.candidateEExpandedSvc?.resetWindow();
          this.updateState({
            faceDetected: false,
            landmarkCount: 0,
            affectNet: null,
            candidateB: null,
            candidateCExpanded: null,
            candidateEExpanded: null,
          });
          this.processFrameLandmarks([], false);
        };
        track.onunmute = () => {
          if (gen !== this.runGeneration) return;
          this.log('Webcam track unmuted. Resuming live observations.');
          this.updateState({ errorMessage: null });
        };
      });

      this.videoElement.srcObject = this.mediaStream;

      // 3. Wait for Video Readiness & Metadata
      this.log('Stage 3: Attaching video stream & waiting for metadata...');
      await new Promise<void>((resolve) => {
        if (!this.videoElement) return resolve();

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (this.metadataTimeoutId !== null) {
            clearTimeout(this.metadataTimeoutId);
            this.metadataTimeoutId = null;
          }
          if (this.videoElement) {
            this.videoElement.onloadedmetadata = null;
          }
          resolve();
        };

        const onReady = () => {
          if (this.videoElement && gen === this.runGeneration && this.isRunning) {
            this.videoElement.play().then(finish).catch(finish);
          } else {
            finish();
          }
        };

        if (this.videoElement.readyState >= 2 && this.videoElement.videoWidth > 0) {
          onReady();
        } else {
          this.videoElement.onloadedmetadata = onReady;
          // Fallback timeout in case onloadedmetadata fires fast
          this.metadataTimeoutId = setTimeout(onReady, 1000);
        }
      });

      if (gen !== this.runGeneration || !this.isRunning || !this.videoElement) {
        return;
      }

      const videoWidth = this.videoElement.videoWidth || 640;
      const videoHeight = this.videoElement.videoHeight || 480;
      this.log(`Stage 3 Complete: Video dimensions ready (${videoWidth}x${videoHeight}).`);

      // 4. Initialize MediaPipe Face Mesh
      this.log('Stage 4: Initializing MediaPipe Face Mesh model & WASM assets (v0.4.1633559619)...');
      await this.initMediaPipe();

      if (gen !== this.runGeneration || !this.isRunning) {
        return;
      }

      // 4b. Initialize AffectNet ONNX Browser Session (Shadow Mode - lazy loaded)
      this.log('Stage 4b: Initializing AffectNet ONNX session in shadow mode...');
      this.updateState({ affectNetStatus: 'INITIALIZING' });
      import('./affectNetService')
        .then(async ({ affectNetService }) => {
          this.affectNetSvc = affectNetService;
          const ok = await affectNetService.initialize();
          if (gen === this.runGeneration) {
            this.updateState({ affectNetStatus: ok ? 'READY' : 'ERROR' });
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][AffectNet] Background shadow model initialization notice:', err?.message || err);
          if (gen === this.runGeneration) {
            this.updateState({ affectNetStatus: 'ERROR' });
          }
        });

      // 4c. Initialize Candidate B Temporal ONNX Session (RESEARCH_CANDIDATE Shadow Mode - lazy loaded)
      this.log('Stage 4c: Initializing Candidate B temporal ONNX session in shadow mode...');
      this.updateState({ candidateBStatus: 'INITIALIZING' });
      import('./candidateBService')
        .then(async ({ candidateBService, createKinematicTrackerState, extractMediaPipeKinematicFeatures }) => {
          this.candidateBSvc = candidateBService;
          this.candidateBHelpers = { createKinematicTrackerState, extractMediaPipeKinematicFeatures };
          this.candidateBTracker = createKinematicTrackerState(Date.now());
          const ok = await candidateBService.initialize();
          if (gen === this.runGeneration) {
            this.updateState({ candidateBStatus: ok ? 'READY' : 'ERROR' });
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateB] Background shadow model initialization notice:', err?.message || err);
          if (gen === this.runGeneration) {
            this.updateState({ candidateBStatus: 'ERROR' });
          }
        });

      // 4d. Initialize Candidate A 4-State XGBoost Bundle (Engagement, Boredom, Confusion, Frustration)
      this.log('Stage 4d: Initializing Candidate A 4-state XGBoost models...');
      this.updateState({ candidateAStatus: 'INITIALIZING' });
      import('./candidateAService')
        .then(async ({ candidateAService }) => {
          this.candidateASvc = candidateAService;
          const ok = await candidateAService.initialize();
          if (gen === this.runGeneration) {
            this.updateState({ candidateAStatus: ok ? 'READY' : 'ERROR' });
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateA] Background ML model initialization notice:', err?.message || err);
          if (gen === this.runGeneration) {
            this.updateState({ candidateAStatus: 'ERROR' });
          }
        });

      // 4e. Initialize Candidate C Multimodal Fusion v2 (EffNet-B0 PCA-64 + Temporal Kinematics)
      this.log('Stage 4e: Initializing Candidate C multimodal fusion shadow model...');
      this.updateState({ candidateCStatus: 'INITIALIZING' });
      import('./candidateCService')
        .then(async ({ candidateCService }) => {
          this.candidateCSvc = candidateCService;
          const ok = await candidateCService.initialize();
          if (gen === this.runGeneration) {
            this.updateState({ candidateCStatus: ok ? 'READY' : 'ERROR' });
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateC] Background ML model initialization notice:', err?.message || err);
          if (gen === this.runGeneration) {
            this.updateState({ candidateCStatus: 'ERROR' });
          }
        });

      // 4f. Initialize Candidate E Ordinal + Uncertainty Abstention Shadow Model
      this.log('Stage 4f: Initializing Candidate E ordinal + uncertainty shadow model...');
      this.updateState({ candidateEStatus: 'INITIALIZING' });
      import('./candidateEService')
        .then(async ({ candidateEService }) => {
          this.candidateESvc = candidateEService;
          const ok = await candidateEService.initialize();
          if (gen === this.runGeneration) {
            this.updateState({ candidateEStatus: ok ? 'READY' : 'ERROR' });
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateE] Background ML model initialization notice:', err?.message || err);
          if (gen === this.runGeneration) {
            this.updateState({ candidateEStatus: 'ERROR' });
          }
        });

      // 4g. Initialize Candidate C v2a Expanded (112-Subject Shadow Challenger)
      this.log('Stage 4g: Initializing Candidate C v2a expanded shadow challenger...');
      this.updateState({ candidateCExpandedStatus: 'INITIALIZING' });
      import('./candidateCExpandedService')
        .then(async ({ candidateCExpandedService }) => {
          this.candidateCExpandedSvc = candidateCExpandedService;
          const ok = await candidateCExpandedService.initialize();
          if (gen !== this.runGeneration || !this.isRunning) {
            candidateCExpandedService.dispose();
            return;
          }
          this.updateState({ candidateCExpandedStatus: ok ? 'READY' : 'ERROR' });
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateCExpanded] Background shadow initialization notice:', err?.message || err);
          if (gen === this.runGeneration && this.isRunning) {
            this.updateState({ candidateCExpandedStatus: 'ERROR' });
          }
        });

      // 4h. Initialize Candidate E Smoothed Ordinal Expanded (112-Subject Shadow Challenger)
      this.log('Stage 4h: Initializing Candidate E smooth-ord expanded shadow challenger...');
      this.updateState({ candidateEExpandedStatus: 'INITIALIZING' });
      import('./candidateEExpandedService')
        .then(async ({ candidateEExpandedService }) => {
          this.candidateEExpandedSvc = candidateEExpandedService;
          const ok = await candidateEExpandedService.initialize();
          if (gen !== this.runGeneration || !this.isRunning) {
            candidateEExpandedService.dispose();
            return;
          }
          this.updateState({ candidateEExpandedStatus: ok ? 'READY' : 'ERROR' });
        })
        .catch((err) => {
          console.warn('[Edu-Flow][CandidateEExpanded] Background shadow initialization notice:', err?.message || err);
          if (gen === this.runGeneration && this.isRunning) {
            this.updateState({ candidateEExpandedStatus: 'ERROR' });
          }
        });

      this.log('Stage 5: MediaPipe Face Mesh initialization complete. Setting CONNECTED status.');
      this.updateState({
        status: 'CONNECTED',
        errorMessage: null,
        cameraAvailable: true,
        recoveryPrompt: null,
      });
      if (this.callback) {
        this.callback(this.currentState, []);
      }
      this.lastFpsUpdate = performance.now();
      this.frameCount = 0;

      // 5. Start Frame Processing Loop (skip if tab is currently hidden)
      if (!this.tabHidden) {
        this.log('Stage 6: Starting real-time detection frame loop.');
        this.runDetectionLoop();
      }

    } catch (error: any) {
      if (gen !== this.runGeneration) return;
      console.error('[Edu-Flow][MediaPipe] Initialization Failure:', error);
      let status: WebcamStatus = 'ERROR';
      let message = error?.message || 'Failed to access webcam or initialize MediaPipe.';
      let cameraAvailable = true;

      if (message.startsWith('INSECURE_CONTEXT:')) {
        status = 'INSECURE_CONTEXT';
        message = message.replace('INSECURE_CONTEXT: ', '');
      } else if (
        error.name === 'NotAllowedError' ||
        error.name === 'PermissionDeniedError' ||
        message.includes('Permission denied')
      ) {
        status = 'PERMISSION_DENIED';
        message = 'Webcam access denied. Please grant camera permissions in your browser address bar.';
      } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
        status = 'ERROR';
        message = 'No camera device found on this system.';
        cameraAvailable = false;
        this.wasDisconnected = true;
      }

      this.isRunning = false;
      this.updateState({
        status,
        errorMessage: message,
        fps: 0,
        landmarkCount: 0,
        faceDetected: false,
        cameraAvailable,
        recoveryPrompt: null,
      });
      if (this.callback) {
        this.callback(this.currentState, []);
      }
    }
  }

  private async initMediaPipe(): Promise<void> {
    const FaceMeshClass = (typeof window !== 'undefined' && window.FaceMesh) ? window.FaceMesh : null;

    if (!FaceMeshClass) {
      throw new Error('MediaPipe Face Mesh library (face_mesh.js v0.4.1633559619) failed to load from window context. Check script tags or network.');
    }

    try {
      // Pin locateFile to exact version 0.4.1633559619 to prevent WASM / asset mismatch
      this.faceMeshInstance = new FaceMeshClass({
        locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/${file}`,
      });

      this.faceMeshInstance.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      this.faceMeshInstance.onResults(this.onMediaPipeResults);

      if (typeof this.faceMeshInstance.initialize === 'function') {
        this.log('Invoking faceMeshInstance.initialize()...');
        await this.faceMeshInstance.initialize();
      }

      this.isMediaPipeInitialized = true;
      this.log('faceMeshInstance.initialize() completed successfully.');
    } catch (err: any) {
      this.isMediaPipeInitialized = false;
      throw new Error(`MediaPipe model asset or WASM initialization failed: ${err?.message || err}`);
    }
  }

  private onMediaPipeResults = (results: any) => {
    if (!this.isRunning) return;

    let landmarks: FacialPoint[] = [];
    let detected = false;

    if (results && results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
      const firstFace = results.multiFaceLandmarks[0];
      if (Array.isArray(firstFace) && firstFace.length > 0) {
        landmarks = firstFace.map((pt: any) => ({ x: pt.x, y: pt.y, z: pt.z }));
        detected = true;
      }
    }

    this.processFrameLandmarks(landmarks, detected);
  };

  private runDetectionLoop = () => {
    if (!this.isRunning || this.tabHidden) return;

    const now = performance.now();
    this.frameCount++;
    if (now - this.lastFpsUpdate >= 1000) {
      this.currentFps = Math.round((this.frameCount * 1000) / (now - this.lastFpsUpdate));
      this.frameCount = 0;
      this.lastFpsUpdate = now;
    }

    // Safety checks: only send image if MediaPipe is fully initialized and video metadata is ready
    if (
      this.isMediaPipeInitialized &&
      this.faceMeshInstance &&
      this.videoElement &&
      this.videoElement.readyState >= 2 &&
      this.videoElement.videoWidth > 0 &&
      this.videoElement.videoHeight > 0
    ) {
      try {
        this.faceMeshInstance.send({ image: this.videoElement }).catch((err: any) => {
          // Log once and handle frame gracefully without setting error state
          this.processFrameLandmarks([], false);
        });
      } catch (err) {
        this.processFrameLandmarks([], false);
      }
    } else {
      this.processFrameLandmarks([], false);
    }

    if (this.isRunning) {
      this.animFrameId = requestAnimationFrame(this.runDetectionLoop);
    }
  };

  private processFrameLandmarks(landmarks: FacialPoint[], detected: boolean) {
    // Observational AffectNet & Candidate B Shadow Inference:
    // Non-blocking, throttled (200ms when Candidate B dual-backbone is ready, otherwise 1500ms)
    if (detected && this.videoElement && this.videoElement.readyState >= 2 && this.affectNetSvc) {
      const candidateBReady = Boolean(this.candidateBSvc?.isReady() && this.affectNetSvc.hasEmbeddingOutput());
      const expandedReady = Boolean(
        (this.candidateCExpandedSvc?.isReady() || this.candidateEExpandedSvc?.isReady()) &&
          this.affectNetSvc.hasEmbeddingOutput()
      );
      const throttleMs = candidateBReady || expandedReady ? 200 : 1500;

      const frameGen = this.runGeneration;
      this.affectNetSvc
        .inferShadow(this.videoElement, landmarks, throttleMs)
        .then((result) => {
          if (frameGen !== this.runGeneration || !this.isRunning || this.tabHidden) {
            return;
          }
          if (result) {
            this.currentState.affectNet = result;
            const hasTrackers = Boolean(result.embedding && this.candidateBHelpers && this.candidateBTracker);
            if (hasTrackers && this.candidateBHelpers && this.candidateBTracker && result.embedding) {
              const mpFeatures = this.candidateBHelpers.extractMediaPipeKinematicFeatures(
                {
                  faceDetected: true,
                  landmarks,
                  frameWidth: this.videoElement?.videoWidth || 640,
                  frameHeight: this.videoElement?.videoHeight || 480,
                  timestampMs: result.timestamp,
                },
                this.candidateBTracker
              );
              if (candidateBReady && this.candidateBSvc) {
                const sampled = this.candidateBSvc.pushFrame({
                  embedding: result.embedding,
                  mpFeatures,
                  faceDetected: true,
                  timestamp: result.timestamp,
                });
                if (sampled) {
                  this.candidateBSvc
                    .inferWindow()
                    .then((pred) => {
                      if (frameGen !== this.runGeneration || !this.isRunning || this.tabHidden) return;
                      this.currentState.candidateB = pred;
                    })
                    .catch((err) => {
                      console.warn('[Edu-Flow][CandidateB] Shadow inference error:', err);
                    });
                }
                if (this.candidateCSvc?.isReady()) {
                  const cSampled = this.candidateCSvc.pushFrame({
                    embedding: result.embedding,
                    mpFeatures,
                    faceDetected: true,
                    timestampMs: result.timestamp,
                  });
                  if (cSampled) {
                    this.currentState.candidateC = this.candidateCSvc.inferWindow(result.timestamp);
                  }
                }
                if (this.candidateESvc?.isReady()) {
                  const eSampled = this.candidateESvc.pushFrame({
                    embedding: result.embedding,
                    mpFeatures,
                    faceDetected: true,
                    timestampMs: result.timestamp,
                  });
                  if (eSampled) {
                    this.currentState.candidateE = this.candidateESvc.inferWindow(result.timestamp);
                  }
                }
              }
              // Expanded shadow challengers run independently of Candidate B ONNX readiness
              if (this.candidateCExpandedSvc?.isReady()) {
                const ceSampled = this.candidateCExpandedSvc.pushFrame({
                  embedding: result.embedding,
                  mpFeatures,
                  faceDetected: true,
                  timestampMs: result.timestamp,
                });
                if (ceSampled) {
                  this.currentState.candidateCExpanded = this.candidateCExpandedSvc.inferWindow(result.timestamp);
                }
              }
              if (this.candidateEExpandedSvc?.isReady()) {
                const eeSampled = this.candidateEExpandedSvc.pushFrame({
                  embedding: result.embedding,
                  mpFeatures,
                  faceDetected: true,
                  timestampMs: result.timestamp,
                });
                if (eeSampled) {
                  this.currentState.candidateEExpanded = this.candidateEExpandedSvc.inferWindow(result.timestamp);
                }
              }
            }
          }
        })
        .catch((err) => {
          console.warn('[Edu-Flow][AffectNet] Shadow inference error:', err);
        });
    } else {
      // Never retain stale SUCCESS emotion when face is missing
      this.currentState.affectNet = {
        probabilities: {
          Anger: 0, Contempt: 0, Disgust: 0, Fear: 0,
          Happy: 0, Neutral: 0, Sad: 0, Surprise: 0,
        },
        dominantEmotion: 'Neutral',
        confidence: 0,
        valence: 0,
        arousal: 0,
        embedding: null,
        inferenceLatencyMs: 0,
        timestamp: Date.now(),
        status: 'NO_FACE',
      };
      if (!detected && this.candidateBHelpers && this.candidateBTracker) {
        const nowMs = Date.now();
        const mpFeatures = this.candidateBHelpers.extractMediaPipeKinematicFeatures(
          { faceDetected: false, timestampMs: nowMs },
          this.candidateBTracker
        );
        if (this.candidateBSvc?.isReady()) {
          const sampled = this.candidateBSvc.pushFrame({
            embedding: null,
            mpFeatures,
            faceDetected: false,
            timestamp: nowMs,
          });
          if (sampled) {
            this.candidateBSvc
              .inferWindow()
              .then((pred) => {
                this.currentState.candidateB = pred;
              })
              .catch((err) => {
                console.warn('[Edu-Flow][CandidateB] Missing-frame shadow inference error:', err);
              });
          }
          if (this.candidateCSvc?.isReady()) {
            const cSampled = this.candidateCSvc.pushFrame({
              embedding: null,
              mpFeatures,
              faceDetected: false,
              timestampMs: nowMs,
            });
            if (cSampled) {
              this.currentState.candidateC = this.candidateCSvc.inferWindow(nowMs);
            }
          }
          if (this.candidateESvc?.isReady()) {
            const eSampled = this.candidateESvc.pushFrame({
              embedding: null,
              mpFeatures,
              faceDetected: false,
              timestampMs: nowMs,
            });
            if (eSampled) {
              this.currentState.candidateE = this.candidateESvc.inferWindow(nowMs);
            }
          }
        }
        if (this.candidateCExpandedSvc?.isReady()) {
          const ceSampled = this.candidateCExpandedSvc.pushFrame({
            embedding: null,
            mpFeatures,
            faceDetected: false,
            timestampMs: nowMs,
          });
          if (ceSampled) {
            this.currentState.candidateCExpanded = this.candidateCExpandedSvc.inferWindow(nowMs);
          }
        }
        if (this.candidateEExpandedSvc?.isReady()) {
          const eeSampled = this.candidateEExpandedSvc.pushFrame({
            embedding: null,
            mpFeatures,
            faceDetected: false,
            timestampMs: nowMs,
          });
          if (eeSampled) {
            this.currentState.candidateEExpanded = this.candidateEExpandedSvc.inferWindow(nowMs);
          }
        }
      }
    }

    if (this.candidateASvc?.isReady()) {
      this.currentState.candidateA = this.candidateASvc.pushLandmarksFrame({
        timestampMs: Date.now(),
        faceDetected: detected,
        landmarks,
        frameWidth: this.videoElement?.videoWidth || 640,
        frameHeight: this.videoElement?.videoHeight || 480,
      });
    }

    this.updateState({
      fps: this.currentFps,
      landmarkCount: landmarks.length,
      faceDetected: detected,
      affectNet: this.currentState.affectNet,
      candidateA: this.currentState.candidateA,
      candidateB: this.currentState.candidateB,
      candidateC: this.currentState.candidateC,
      candidateE: this.currentState.candidateE,
      candidateCExpanded: this.currentState.candidateCExpanded,
      candidateEExpanded: this.currentState.candidateEExpanded,
    });

    if (this.callback) {
      this.callback(this.currentState, landmarks);
    }

    this.drawOverlay(landmarks);
  }

  private drawOverlay(landmarks: FacialPoint[]) {
    if (!this.canvasElement || !this.videoElement) return;
    const ctx = this.canvasElement.getContext('2d');
    if (!ctx) return;

    const w = (this.canvasElement.width = this.videoElement.videoWidth || 640);
    const h = (this.canvasElement.height = this.videoElement.videoHeight || 480);

    ctx.clearRect(0, 0, w, h);

    if (landmarks.length === 0) return;

    ctx.fillStyle = '#06B6D4'; // Cyan 500
    for (let i = 0; i < landmarks.length; i++) {
      const pt = landmarks[i];
      const px = pt.x * w;
      const py = pt.y * h;

      ctx.beginPath();
      ctx.arc(px, py, i % 5 === 0 ? 2.2 : 1.2, 0, 2 * Math.PI);
      ctx.fill();
    }

    if (landmarks.length >= 68) {
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.4)';
      ctx.lineWidth = 1;

      ctx.beginPath();
      for (let i = 0; i < Math.min(36, landmarks.length); i += 2) {
        const pt = landmarks[i];
        if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
        else ctx.lineTo(pt.x * w, pt.y * h);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  private handleCameraDisconnection(reason: string, cameraAvailable: boolean = false) {
    if (!this.isRunning && this.currentState.status !== 'CONNECTED') return;
    this.runGeneration++;
    this.isRunning = false;
    this.isMediaPipeInitialized = false;
    this.wasDisconnected = true;
    if (this.metadataTimeoutId !== null) {
      clearTimeout(this.metadataTimeoutId);
      this.metadataTimeoutId = null;
    }
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.updateState({
      status: 'OFFLINE',
      errorMessage: reason,
      fps: 0,
      landmarkCount: 0,
      faceDetected: false,
      cameraAvailable,
      recoveryPrompt: cameraAvailable
        ? 'Camera disconnected. Click Start Camera when you are ready to resume.'
        : null,
      affectNet: null,
      candidateB: null,
      candidateCExpanded: null,
      candidateEExpanded: null,
    });
    this.candidateCExpandedSvc?.resetWindow();
    this.candidateEExpandedSvc?.resetWindow();
    if (this.callback) {
      this.callback(this.currentState, []);
    }
    // Cleanly release stream tracks
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.onmute = null;
          track.onunmute = null;
          track.stop();
        } catch (e) {}
      });
      this.mediaStream = null;
    }
    if (this.videoElement) {
      this.videoElement.onloadedmetadata = null;
      this.videoElement.srcObject = null;
    }
  }

  public async stop(): Promise<void> {
    this.log('Stopping ClientVisionEngine & releasing camera/MediaPipe resources...');
    this.runGeneration++;
    this.isRunning = false;
    this.isMediaPipeInitialized = false;
    this.wasDisconnected = false;

    if (this.metadataTimeoutId !== null) {
      clearTimeout(this.metadataTimeoutId);
      this.metadataTimeoutId = null;
    }

    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.onmute = null;
          track.onunmute = null;
          track.stop();
        } catch (e) {}
      });
      this.mediaStream = null;
    }

    if (this.videoElement) {
      this.videoElement.onloadedmetadata = null;
      this.videoElement.srcObject = null;
    }

    if (this.canvasElement) {
      const ctx = this.canvasElement.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, this.canvasElement.width, this.canvasElement.height);
    }

    if (this.faceMeshInstance) {
      try {
        if (typeof this.faceMeshInstance.close === 'function') {
          await this.faceMeshInstance.close();
        }
      } catch (e) {
        // Ignore cleanup close errors
      }
      this.faceMeshInstance = null;
    }

    // Release AffectNet shadow session
    if (this.affectNetSvc) {
      try {
        await this.affectNetSvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }

    // Release Candidate A 4-state session
    if (this.candidateASvc) {
      try {
        this.candidateASvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }

    // Release Candidate B shadow session
    if (this.candidateBSvc) {
      try {
        await this.candidateBSvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }
    if (this.candidateCSvc) {
      try {
        this.candidateCSvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }
    if (this.candidateESvc) {
      try {
        this.candidateESvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }
    if (this.candidateCExpandedSvc) {
      try {
        this.candidateCExpandedSvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }
    if (this.candidateEExpandedSvc) {
      try {
        this.candidateEExpandedSvc.dispose();
      } catch (e) {
        // Ignore disposal errors
      }
    }
    this.candidateBTracker = null;

    this.updateState({
      status: 'OFFLINE',
      fps: 0,
      landmarkCount: 0,
      errorMessage: null,
      faceDetected: false,
      recoveryPrompt: null,
      affectNet: null,
      candidateA: null,
      candidateB: null,
      candidateC: null,
      candidateE: null,
      candidateCExpanded: null,
      candidateEExpanded: null,
      candidateCExpandedStatus: 'UNINITIALIZED',
      candidateEExpandedStatus: 'UNINITIALIZED',
    });

    this.log('ClientVisionEngine stopped.');
  }

  public async dispose(): Promise<void> {
    this.detachDeviceMonitor();
    await this.stop();
    this.callback = null;
  }

  public getAffectNetResult(): AffectNetResult | null {
    return this.affectNetSvc ? this.affectNetSvc.getLastResult() : null;
  }

  public getCandidateAPrediction(): CandidateAPrediction | null {
    return this.candidateASvc ? this.candidateASvc.getLastPrediction() : null;
  }

  public getCandidateBPrediction(): CandidateBPrediction | null {
    return this.candidateBSvc ? this.candidateBSvc.getLastPrediction() : null;
  }

  private updateState(partial: Partial<VisionState>) {
    this.currentState = { ...this.currentState, ...partial };
  }
}
