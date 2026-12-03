import { useState, useRef, useCallback, useEffect } from 'react';
import { useAffective } from '../context/AffectiveContext';
import { courseApi } from '../services/api';
import type { ProctoringEventType } from '../types';

export type ProctoringCameraStatus =
  | 'IDLE'
  | 'INITIALIZING'
  | 'READY'
  | 'PERMISSION_DENIED'
  | 'INSECURE_CONTEXT'
  | 'CAMERA_INTERRUPTED'
  | 'CDN_UNAVAILABLE'
  | 'ERROR';

export interface LocalProctoringLogEntry {
  event_type: ProctoringEventType;
  event_timestamp: string;
  duration_seconds?: number | null;
  technical_status: string;
}

export const PROCTORING_COOLDOWN_MS: Record<ProctoringEventType, number> = {
  FACE_NOT_VISIBLE: 10000,
  MULTIPLE_FACES: 10000,
  CAMERA_INTERRUPTED: 10000,
  TAB_HIDDEN: 5000,
  WINDOW_FOCUS_LOST: 5000,
  FULLSCREEN_EXITED: 3000,
};

export const FACE_ABSENCE_DEBOUNCE_MS = 4000;
export const MULTIPLE_FACES_DEBOUNCE_MS = 2000;
export const FOCUS_LOSS_DEBOUNCE_MS = 1500;
export const FACE_CHECK_INTERVAL_MS = 500;

export function shouldEmitWithCooldown(
  lastSentByType: Record<string, number>,
  eventType: ProctoringEventType,
  nowMs: number
): boolean {
  const last = lastSentByType[eventType] ?? 0;
  const cooldown = PROCTORING_COOLDOWN_MS[eventType] ?? 5000;
  return nowMs - last >= cooldown;
}

export interface FacePresenceTrackerState {
  faceAbsentSince: number | null;
  multiFaceSince: number | null;
}

export interface FacePresenceTickResult {
  nextState: FacePresenceTrackerState;
  triggeredEvent: {
    eventType: 'FACE_NOT_VISIBLE' | 'MULTIPLE_FACES';
    durationSeconds: number;
  } | null;
}

/**
 * Pure state-transition evaluator for continuous 500ms interval face-presence checks.
 * Ensures continuous 0-face or >1-face states trigger reliably even when faceCount does not change.
 */
export function evaluateFacePresenceTick(
  state: FacePresenceTrackerState,
  faceCount: number,
  nowMs: number
): FacePresenceTickResult {
  if (faceCount === 0) {
    if (state.faceAbsentSince === null) {
      return {
        nextState: { faceAbsentSince: nowMs, multiFaceSince: null },
        triggeredEvent: null,
      };
    }
    const elapsed = nowMs - state.faceAbsentSince;
    if (elapsed >= FACE_ABSENCE_DEBOUNCE_MS) {
      return {
        nextState: { faceAbsentSince: nowMs, multiFaceSince: null },
        triggeredEvent: {
          eventType: 'FACE_NOT_VISIBLE',
          durationSeconds: Math.round((elapsed / 1000) * 10) / 10,
        },
      };
    }
    return {
      nextState: { faceAbsentSince: state.faceAbsentSince, multiFaceSince: null },
      triggeredEvent: null,
    };
  }

  if (faceCount > 1) {
    if (state.multiFaceSince === null) {
      return {
        nextState: { faceAbsentSince: null, multiFaceSince: nowMs },
        triggeredEvent: null,
      };
    }
    const elapsed = nowMs - state.multiFaceSince;
    if (elapsed >= MULTIPLE_FACES_DEBOUNCE_MS) {
      return {
        nextState: { faceAbsentSince: null, multiFaceSince: nowMs },
        triggeredEvent: {
          eventType: 'MULTIPLE_FACES',
          durationSeconds: Math.round((elapsed / 1000) * 10) / 10,
        },
      };
    }
    return {
      nextState: { faceAbsentSince: null, multiFaceSince: state.multiFaceSince },
      triggeredEvent: null,
    };
  }

  return {
    nextState: { faceAbsentSince: null, multiFaceSince: null },
    triggeredEvent: null,
  };
}

interface UseProctoringMonitorOptions {
  courseId: number;
  attemptId: number | null;
  isActiveAttempt: boolean;
  fullscreenRequired: boolean;
}

export function useProctoringMonitor({
  courseId,
  attemptId,
  isActiveAttempt,
  fullscreenRequired,
}: UseProctoringMonitorOptions) {
  const { stopWebcam: stopGlobalAffectiveWebcam } = useAffective();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStatus, setCameraStatus] = useState<ProctoringCameraStatus>('IDLE');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [faceCount, setFaceCount] = useState<number>(0);
  const [localEvents, setLocalEvents] = useState<LocalProctoringLogEntry[]>([]);

  const faceCountRef = useRef<number>(0);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const faceMeshRef = useRef<any>(null);
  const animFrameRef = useRef<number | null>(null);
  const isRunningRef = useRef<boolean>(false);

  // Debounce & cooldown refs
  const lastSentRef = useRef<Record<string, number>>({});
  const presenceTrackerRef = useRef<FacePresenceTrackerState>({
    faceAbsentSince: null,
    multiFaceSince: null,
  });
  const faceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tabHiddenSinceRef = useRef<number | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emitEventRef = useRef<(eventType: ProctoringEventType, durationSeconds?: number | null, technicalStatus?: string) => Promise<void>>(async () => {});

  const emitEvent = useCallback(
    async (
      eventType: ProctoringEventType,
      durationSeconds?: number | null,
      technicalStatus: string = 'OK'
    ) => {
      if (!isActiveAttempt || !attemptId) return;
      const nowMs = Date.now();
      if (!shouldEmitWithCooldown(lastSentRef.current, eventType, nowMs)) {
        return;
      }
      lastSentRef.current[eventType] = nowMs;

      const payload = {
        attempt_id: attemptId,
        event_type: eventType,
        event_timestamp: new Date(nowMs).toISOString(),
        duration_seconds:
          durationSeconds !== undefined && durationSeconds !== null
            ? Math.round(durationSeconds * 10) / 10
            : null,
        event_count: 1,
        technical_status: technicalStatus,
      };

      setLocalEvents((prev) => [
        {
          event_type: payload.event_type,
          event_timestamp: payload.event_timestamp,
          duration_seconds: payload.duration_seconds,
          technical_status: payload.technical_status,
        },
        ...prev,
      ]);

      try {
        await courseApi.recordProctoringEvent(courseId, payload);
      } catch {
        // Never silently corrupt assessment attempt if telemetry POST fails transiently
      }
    },
    [attemptId, courseId, isActiveAttempt]
  );

  useEffect(() => {
    emitEventRef.current = emitEvent;
  }, [emitEvent]);

  const stopCamera = useCallback(async () => {
    isRunningRef.current = false;
    faceCountRef.current = 0;
    presenceTrackerRef.current = { faceAbsentSince: null, multiFaceSince: null };

    if (faceIntervalRef.current) {
      clearInterval(faceIntervalRef.current);
      faceIntervalRef.current = null;
    }
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (tabTimerRef.current) {
      clearTimeout(tabTimerRef.current);
      tabTimerRef.current = null;
    }

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // ignore
        }
      });
      mediaStreamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (faceMeshRef.current) {
      try {
        if (typeof faceMeshRef.current.close === 'function') {
          await faceMeshRef.current.close();
        }
      } catch {
        // ignore
      }
      faceMeshRef.current = null;
    }

    setFaceCount(0);
    setCameraStatus('IDLE');
  }, []);

  const startCamera = useCallback(async () => {
    await stopCamera();
    // Await global AffectiveContext webcam shutdown so only one active webcam stream exists
    await stopGlobalAffectiveWebcam();

    setCameraStatus('INITIALIZING');
    setErrorMessage(null);
    isRunningRef.current = true;

    try {
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        const host = window.location.hostname;
        if (host !== 'localhost' && host !== '127.0.0.1') {
          setCameraStatus('INSECURE_CONTEXT');
          setErrorMessage(
            `Camera access requires a secure context (HTTPS or http://localhost). Current host: ${window.location.host}`
          );
          isRunningRef.current = false;
          return;
        }
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('ERROR');
        setErrorMessage('Camera access (getUserMedia) is not supported by your browser.');
        isRunningRef.current = false;
        return;
      }

      const FaceMeshClass = typeof window !== 'undefined' ? window.FaceMesh : null;
      if (!FaceMeshClass) {
        setCameraStatus('CDN_UNAVAILABLE');
        setErrorMessage(
          'Local face-detection library (MediaPipe FaceMesh) could not be loaded. Check network/CDN access or use the authorized alternative assessment procedure.'
        );
        isRunningRef.current = false;
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (!isRunningRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      mediaStreamRef.current = stream;
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (!isRunningRef.current) return;
          setCameraStatus('CAMERA_INTERRUPTED');
          faceCountRef.current = 0;
          setFaceCount(0);
          setErrorMessage('Camera was disconnected or permission was revoked.');
          void emitEventRef.current('CAMERA_INTERRUPTED', null, 'TRACK_ENDED');
        };
      });

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await new Promise<void>((resolve) => {
          const onReady = () => {
            videoEl.play().then(() => resolve()).catch(() => resolve());
          };
          if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            onReady();
          } else {
            videoEl.onloadedmetadata = onReady;
            setTimeout(onReady, 1000);
          }
        });
      }

      const fm = new FaceMeshClass({
        locateFile: (file: string) =>
          `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/${file}`,
      });

      // Local face-count only: no biometric embeddings, no emotion/attention inference
      fm.setOptions({
        maxNumFaces: 3,
        refineLandmarks: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      fm.onResults((results: any) => {
        if (!isRunningRef.current) return;
        const count = Array.isArray(results?.multiFaceLandmarks)
          ? results.multiFaceLandmarks.length
          : 0;
        faceCountRef.current = count;
        setFaceCount(count);
      });

      if (typeof fm.initialize === 'function') {
        await fm.initialize();
      }
      faceMeshRef.current = fm;
      setCameraStatus('READY');

      const loop = () => {
        if (!isRunningRef.current) return;
        const v = videoRef.current;
        if (faceMeshRef.current && v && v.readyState >= 2 && v.videoWidth > 0) {
          try {
            faceMeshRef.current.send({ image: v }).catch(() => {});
          } catch {
            // ignore transient frame error
          }
        }
        if (isRunningRef.current) {
          animFrameRef.current = requestAnimationFrame(loop);
        }
      };
      animFrameRef.current = requestAnimationFrame(loop);
    } catch (err: any) {
      await stopCamera();
      const msg = err?.message || 'Unable to access camera.';
      if (
        err?.name === 'NotAllowedError' ||
        err?.name === 'PermissionDeniedError' ||
        msg.includes('Permission denied')
      ) {
        setCameraStatus('PERMISSION_DENIED');
        setErrorMessage('Camera permission was denied. Please allow camera access in your browser settings.');
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setCameraStatus('ERROR');
        setErrorMessage('No webcam device was detected on this device.');
      } else if (msg.includes('MediaPipe') || msg.includes('wasm') || msg.includes('CDN')) {
        setCameraStatus('CDN_UNAVAILABLE');
        setErrorMessage(
          'MediaPipe FaceMesh assets failed to load. Check network access or contact your instructor for an authorized alternative assessment.'
        );
      } else {
        setCameraStatus('ERROR');
        setErrorMessage(msg);
      }
    }
  }, [emitEvent, stopCamera, stopGlobalAffectiveWebcam]);

  // Re-attach active MediaStream if the <video> element remounts (e.g., preview -> active attempt transition)
  useEffect(() => {
    const v = videoRef.current;
    const stream = mediaStreamRef.current;
    if (v && stream && cameraStatus === 'READY' && v.srcObject !== stream) {
      v.srcObject = stream;
      v.play().catch(() => {});
    }
  }, [cameraStatus, isActiveAttempt]);

  // Reliable 500ms interval reading faceCountRef for continuous 0-face / >1-face detection
  useEffect(() => {
    if (!isActiveAttempt || cameraStatus !== 'READY') {
      presenceTrackerRef.current = { faceAbsentSince: null, multiFaceSince: null };
      if (faceIntervalRef.current) {
        clearInterval(faceIntervalRef.current);
        faceIntervalRef.current = null;
      }
      return;
    }

    faceIntervalRef.current = setInterval(() => {
      const { nextState, triggeredEvent } = evaluateFacePresenceTick(
        presenceTrackerRef.current,
        faceCountRef.current,
        Date.now()
      );
      presenceTrackerRef.current = nextState;
      if (triggeredEvent) {
        void emitEvent(triggeredEvent.eventType, triggeredEvent.durationSeconds, 'CAMERA_ACTIVE');
      }
    }, FACE_CHECK_INTERVAL_MS);

    return () => {
      if (faceIntervalRef.current) {
        clearInterval(faceIntervalRef.current);
        faceIntervalRef.current = null;
      }
    };
  }, [cameraStatus, emitEvent, isActiveAttempt]);

  // Tab visibility, window focus, and fullscreen monitoring during active attempt
  useEffect(() => {
    if (!isActiveAttempt) return;

    const handleVisibilityChange = () => {
      if (document.hidden) {
        tabHiddenSinceRef.current = Date.now();
        if (tabTimerRef.current) clearTimeout(tabTimerRef.current);
        tabTimerRef.current = setTimeout(() => {
          if (document.hidden && tabHiddenSinceRef.current) {
            const dur = (Date.now() - tabHiddenSinceRef.current) / 1000;
            void emitEvent('TAB_HIDDEN', dur, 'BROWSER_VISIBILITY');
          }
        }, FOCUS_LOSS_DEBOUNCE_MS);
      } else {
        if (tabTimerRef.current) {
          clearTimeout(tabTimerRef.current);
          tabTimerRef.current = null;
        }
        tabHiddenSinceRef.current = null;
      }
    };

    const handleWindowBlur = () => {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        if (!document.hasFocus()) {
          void emitEvent('WINDOW_FOCUS_LOST', null, 'BROWSER_FOCUS');
        }
      }, FOCUS_LOSS_DEBOUNCE_MS);
    };

    const handleWindowFocus = () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };

    const handleFullscreenChange = () => {
      if (fullscreenRequired && !document.fullscreenElement) {
        void emitEvent('FULLSCREEN_EXITED', null, 'FULLSCREEN_WATCH');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      if (tabTimerRef.current) clearTimeout(tabTimerRef.current);
    };
  }, [emitEvent, fullscreenRequired, isActiveAttempt]);

  // Immediate cleanup on unmount
  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  return {
    videoRef,
    cameraStatus,
    errorMessage,
    faceCount,
    faceVerified: cameraStatus === 'READY' && faceCount === 1,
    localEvents,
    resetLocalEvents: () => setLocalEvents([]),
    startCamera,
    stopCamera,
  };
}
