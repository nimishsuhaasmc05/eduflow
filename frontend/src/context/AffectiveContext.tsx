import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { AffectiveMetrics, ClosedLoopIntervention, WebcamStatus, CandidateBPrediction } from '../types';
import { ClientVisionEngine, FacialLandmark, VisionState, MLModelStatus } from '../services/visionEngine';
import { AffectNetResult } from '../services/affectNetService';
import type { CandidateAPrediction } from '../services/candidateAService';
import type { CandidateCPrediction } from '../services/candidateCService';
import type { CandidateEPrediction } from '../services/candidateEService';
import { closedLoopController } from '../services/closedLoopController';
import { attentionMonitor } from '../services/attentionMonitor';
import { userApi, getStoredToken } from '../services/api';

import { learnerStateClassifier } from '../services/learnerStateClassifier';

interface AffectiveContextType {
  metrics: AffectiveMetrics;
  landmarks: FacialLandmark[];
  isMonitoring: boolean;
  activeIntervention: ClosedLoopIntervention | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  status: WebcamStatus;
  fps: number;
  landmarkCount: number;
  errorMessage: string | null;
  faceDetected: boolean;
  cameraAvailable: boolean;
  recoveryPrompt: string | null;
  isTabHidden: boolean;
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
  startWebcam: () => Promise<void>;
  stopWebcam: () => Promise<void>;
  startMonitoring: (videoEl: HTMLVideoElement, canvasEl: HTMLCanvasElement) => Promise<void>;
  stopMonitoring: () => Promise<void>;
  triggerStateOverride: (state: 'CONFUSION' | 'DISTRACTION' | 'BOREDOM' | 'ENGAGED' | 'HIGH_COGNITIVE_LOAD') => void;
  dismissIntervention: () => void;
  setCurrentContext: (courseId: number, moduleId: number, timestampSeconds: number) => void;
  telemetryConsent: boolean;
  setTelemetryConsent: (consent: boolean) => void;
  refreshPrivacyConsent: () => Promise<void>;
}

const defaultMetrics: AffectiveMetrics = {
  attention: null,
  confusion: null,
  boredom: null,
  engagement: null,
  distraction: null, // Missing/offline/unavailable webcam must never default to zero or maximum distraction
  cognitive_load: null,
  primary_state: 'INSUFFICIENT_DATA',
  fps: 0
};

const AffectiveContext = createContext<AffectiveContextType | undefined>(undefined);

export const AffectiveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [metrics, setMetrics] = useState<AffectiveMetrics>(defaultMetrics);
  const [landmarks, setLandmarks] = useState<FacialLandmark[]>([]);
  const [isMonitoring, setIsMonitoring] = useState<boolean>(false);
  const [activeIntervention, setActiveIntervention] = useState<ClosedLoopIntervention | null>(null);
  const [telemetryConsent, setTelemetryConsentState] = useState<boolean>(false);
  const telemetryConsentRef = useRef<boolean>(false);
  const lastLocalInterventionAtRef = useRef<number>(0);
  const consentSyncedRef = useRef<boolean>(false);

  const [visionState, setVisionState] = useState<VisionState>({
    status: 'OFFLINE',
    fps: 0,
    landmarkCount: 0,
    errorMessage: null,
    faceDetected: false,
    cameraAvailable: true,
    recoveryPrompt: null,
    isTabHidden: false,
  });

  const courseIdRef = useRef<number>(1);
  const moduleIdRef = useRef<number>(1);
  const timestampRef = useRef<number>(0);
  const lastUiUpdateRef = useRef<number>(0);
  const lastStatusRef = useRef<string>('OFFLINE');
  const isMountedRef = useRef<boolean>(true);
  const isTabHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  const visionEngineRef = useRef<ClientVisionEngine | null>(null);

  const setTelemetryConsent = useCallback((consent: boolean) => {
    telemetryConsentRef.current = consent;
    consentSyncedRef.current = true;
    setTelemetryConsentState(consent);
  }, []);

  const refreshPrivacyConsent = useCallback(async () => {
    if (!getStoredToken()) {
      telemetryConsentRef.current = false;
      setTelemetryConsentState(false);
      return;
    }
    try {
      const status = await userApi.getPrivacyStatus();
      if (!isMountedRef.current) return;
      const consented = Boolean(status?.affective_telemetry_consent);
      telemetryConsentRef.current = consented;
      consentSyncedRef.current = true;
      setTelemetryConsentState(consented);
    } catch {
      // Fail closed: keep backend telemetry uploads disabled until explicit consent is confirmed
      if (isMountedRef.current) {
        telemetryConsentRef.current = false;
        setTelemetryConsentState(false);
      }
    }
  }, []);

  const handleVisionFrame = useCallback((state: VisionState, updatedLandmarks: FacialLandmark[]) => {
    if (!isMountedRef.current) return;

    const now = Date.now();
    const statusChanged = state.status !== lastStatusRef.current;
    const hidden = isTabHiddenRef.current || Boolean(state.isTabHidden);

    if (state.status === 'CONNECTED' && !hidden) {
      setIsMonitoring(true);
      // Derive affective metrics on every frame internally
      const derivedMetrics = attentionMonitor.deriveAffectiveMetrics(updatedLandmarks, state.fps);

      // Always keep local in-browser state classifier fed at frame rate (never uploads when consent is false)
      if (!attentionMonitor.isSimulationActive()) {
        if (telemetryConsentRef.current) {
          closedLoopController.evaluateMetrics(
            courseIdRef.current,
            moduleIdRef.current,
            timestampRef.current,
            derivedMetrics
          );
        } else {
          const att = attentionMonitor.computeMetrics(updatedLandmarks, state.fps);
          const dbg = attentionMonitor.getDebugInfo();
          const stateInfo = learnerStateClassifier.classify(
            derivedMetrics,
            dbg,
            att.isFaceDetected,
            att.gazeDirection,
            att.headPose.yaw,
            att.headPose.pitch
          );
          if (
            stateInfo.state === 'LOW_ENGAGEMENT' &&
            now - lastLocalInterventionAtRef.current >= 300000
          ) {
            lastLocalInterventionAtRef.current = now;
            setActiveIntervention({
              action_required: true,
              intervention_type: 'MICRO_QUIZ',
              message: 'Sustained low engagement detected. A quick interactive quiz can help you re-engage with the material!',
              adaptive_quiz_id: 1,
            });
          }
        }
      }

      // Decouple CV pipeline from React rendering: throttle state updates to prevent UI shaking
      if (statusChanged || now - lastUiUpdateRef.current >= 500) {
        lastUiUpdateRef.current = now;
        lastStatusRef.current = state.status;
        setVisionState(state);
        setLandmarks(updatedLandmarks);
        setMetrics(derivedMetrics);
      }
    } else {
      setIsMonitoring(false);
      if (statusChanged || hidden || now - lastUiUpdateRef.current >= 500) {
        lastUiUpdateRef.current = now;
        lastStatusRef.current = state.status;
        setVisionState(state);
        setLandmarks([]);
        setMetrics(defaultMetrics);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const unsubscribe = closedLoopController.subscribe((intervention) => {
      if (isMountedRef.current) {
        setActiveIntervention(intervention);
      }
    });

    if (!visionEngineRef.current) {
      visionEngineRef.current = new ClientVisionEngine();
    }
    visionEngineRef.current.attachDeviceMonitor(handleVisionFrame);

    const handleVisibilityChange = () => {
      if (!isMountedRef.current || typeof document === 'undefined') return;
      const hidden = document.visibilityState === 'hidden';
      isTabHiddenRef.current = hidden;
      learnerStateClassifier.resetObservationTimer();
      visionEngineRef.current?.setTabHidden(hidden);
      if (hidden) {
        setIsMonitoring(false);
        setLandmarks([]);
        setMetrics(defaultMetrics);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const handleConsentUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<{ consent?: boolean }>;
      if (typeof customEvent.detail?.consent === 'boolean') {
        setTelemetryConsent(customEvent.detail.consent);
      } else {
        void refreshPrivacyConsent();
      }
    };

    const handleAuthExpired = () => {
      telemetryConsentRef.current = false;
      consentSyncedRef.current = false;
      setTelemetryConsentState(false);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('eduflow:privacy-consent-updated', handleConsentUpdated);
      window.addEventListener('eduflow:auth-expired', handleAuthExpired);
    }

    if (getStoredToken()) {
      void refreshPrivacyConsent();
    }

    return () => {
      isMountedRef.current = false;
      unsubscribe();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('eduflow:privacy-consent-updated', handleConsentUpdated);
        window.removeEventListener('eduflow:auth-expired', handleAuthExpired);
      }
      void visionEngineRef.current?.dispose();
      closedLoopController.cleanup();
    };
  }, [handleVisionFrame, refreshPrivacyConsent, setTelemetryConsent]);

  const setCurrentContext = (courseId: number, moduleId: number, timestampSeconds: number) => {
    courseIdRef.current = courseId;
    moduleIdRef.current = moduleId;
    timestampRef.current = timestampSeconds;
  };

  const startWebcam = useCallback(async () => {
    if (!consentSyncedRef.current && getStoredToken()) {
      void refreshPrivacyConsent();
    }
    if (!visionEngineRef.current) {
      visionEngineRef.current = new ClientVisionEngine();
    }
    if (videoRef.current && canvasRef.current) {
      await visionEngineRef.current.start(
        videoRef.current,
        canvasRef.current,
        handleVisionFrame
      );
    }
  }, [handleVisionFrame, refreshPrivacyConsent]);

  const startMonitoring = async (vEl: HTMLVideoElement, cEl: HTMLCanvasElement) => {
    if (!consentSyncedRef.current && getStoredToken()) {
      void refreshPrivacyConsent();
    }
    if (!visionEngineRef.current) {
      visionEngineRef.current = new ClientVisionEngine();
    }
    await visionEngineRef.current.start(vEl, cEl, handleVisionFrame);
  };

  const stopWebcam = useCallback(async () => {
    if (visionEngineRef.current) {
      await visionEngineRef.current.stop();
    }
    if (!isMountedRef.current) return;
    setIsMonitoring(false);
    setLandmarks([]);
    setVisionState((prev) => ({
      ...prev,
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
    }));
  }, []);

  const stopMonitoring = stopWebcam;

  const triggerStateOverride = (state: 'CONFUSION' | 'DISTRACTION' | 'BOREDOM' | 'ENGAGED' | 'HIGH_COGNITIVE_LOAD') => {
    if (visionEngineRef.current) {
      visionEngineRef.current.injectStateOverride(state);
    }
  };

  const dismissIntervention = () => {
    setActiveIntervention(null);
  };

  return (
    <AffectiveContext.Provider value={{
      metrics,
      landmarks,
      isMonitoring,
      activeIntervention,
      videoRef,
      canvasRef,
      status: visionState.status,
      fps: visionState.fps,
      landmarkCount: visionState.landmarkCount,
      errorMessage: visionState.errorMessage,
      faceDetected: visionState.faceDetected,
      cameraAvailable: visionState.cameraAvailable ?? true,
      recoveryPrompt: visionState.recoveryPrompt ?? null,
      isTabHidden: visionState.isTabHidden ?? false,
      affectNet: visionState.affectNet,
      candidateA: visionState.candidateA ?? null,
      candidateB: visionState.candidateB ?? null,
      candidateC: visionState.candidateC ?? null,
      candidateE: visionState.candidateE ?? null,
      candidateCExpanded: visionState.candidateCExpanded ?? null,
      candidateEExpanded: visionState.candidateEExpanded ?? null,
      affectNetStatus: visionState.affectNetStatus ?? 'UNINITIALIZED',
      candidateAStatus: visionState.candidateAStatus ?? 'UNINITIALIZED',
      candidateBStatus: visionState.candidateBStatus ?? 'UNINITIALIZED',
      candidateCStatus: visionState.candidateCStatus ?? 'UNINITIALIZED',
      candidateEStatus: visionState.candidateEStatus ?? 'UNINITIALIZED',
      candidateCExpandedStatus: visionState.candidateCExpandedStatus ?? 'UNINITIALIZED',
      candidateEExpandedStatus: visionState.candidateEExpandedStatus ?? 'UNINITIALIZED',
      startWebcam,
      stopWebcam,
      startMonitoring,
      stopMonitoring,
      triggerStateOverride,
      dismissIntervention,
      setCurrentContext,
      telemetryConsent,
      setTelemetryConsent,
      refreshPrivacyConsent
    }}>
      {children}
    </AffectiveContext.Provider>
  );
};

export const useAffective = () => {
  const context = useContext(AffectiveContext);
  if (!context) {
    throw new Error("useAffective must be used within an AffectiveProvider");
  }
  return context;
};
