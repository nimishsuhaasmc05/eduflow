import React, { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAffective } from '../../context/AffectiveContext';
import { WebcamMonitor } from '../vision/WebcamMonitor';
import { AffectiveHUD } from '../vision/AffectiveHUD';
import { AITutorSidebar } from './AITutorSidebar';
import { AdaptiveQuizModal, AITutorSupportContext } from './AdaptiveQuizModal';
import { AttentionActivityModal } from './AttentionActivityModal';
import { CertificateModal } from './CertificateModal';
import { Course, AdaptiveCheckinOffer, AdaptiveCheckinQuestion } from '../../types';
import { courseApi, adaptiveApi } from '../../services/api';
import { resolveMediaUrl } from '../../utils/media';
import { getVideoType, getYouTubeEmbedUrl, getYouTubeWatchUrl, deriveModuleStartOffset } from '../../utils/video';
import {
  Play, Pause, Sparkles, HelpCircle, RotateCcw,
  Award, ExternalLink, AlertTriangle, Video, Camera, ChevronRight,
  BookOpen, Layers, Clock, WifiOff
} from 'lucide-react';
import { quizPrefetchService } from '../../services/quizPrefetchService';
import { attentionActivityPrefetchService } from '../../services/attentionActivityPrefetchService';
import { attentionMonitor } from '../../services/attentionMonitor';

interface LearningPlayerProps {
  course?: Course;
}

export const LearningPlayer: React.FC<LearningPlayerProps> = ({ course }) => {
  const prefersReduced = useReducedMotion();
  const { activeIntervention, dismissIntervention, setCurrentContext, stopWebcam, isMonitoring, metrics, status: webcamStatus } = useAffective();
  const isWebcamConnected = webcamStatus === 'CONNECTED';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const pausedForCheckinRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const attentionRef = useRef(metrics.attention);
  const primaryStateRef = useRef(metrics.primary_state);
  const metricsRef = useRef(metrics);
  const videoTimestampRef = useRef(0);

  // Turn OFF camera immediately when student exits learning/video player component
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopWebcam();
    };
  }, [stopWebcam]);

  const modules = course?.modules || [];
  const [activeModuleIndex, setActiveModuleIndex] = useState<number>(0);
  const activeModule = modules[activeModuleIndex] || {
    id: 1,
    title: 'Introduction to Algorithms',
    duration_minutes: 25,
    video_url: 'https://www.youtube.com/watch?v=8hly31xKli0'
  };

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [ytEmbedFailed, setYtEmbedFailed] = useState<boolean>(false);
  const [ytRetryNonce, setYtRetryNonce] = useState<number>(0);
  const [showQuizModal, setShowQuizModal] = useState<boolean>(false);
  const [showAttentionActivityModal, setShowAttentionActivityModal] = useState<boolean>(false);
  const [showCertificateModal, setShowCertificateModal] = useState<boolean>(false);
  const [showWebcamPIP, setShowWebcamPIP] = useState<boolean>(true);
  const [videoTimestamp, setVideoTimestamp] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [checkinOffer, setCheckinOffer] = useState<AdaptiveCheckinOffer | null>(null);
  const [checkinSessionId, setCheckinSessionId] = useState<string | undefined>(undefined);
  const [checkinQuestions, setCheckinQuestions] = useState<AdaptiveCheckinQuestion[] | undefined>(undefined);
  const [checkinBusy, setCheckinBusy] = useState<boolean>(false);
  const [checkinError, setCheckinError] = useState<string | null>(null);
  const [breakOfferVisible, setBreakOfferVisible] = useState<boolean>(false);

  const courseId = course?.id || 1;
  const moduleId = activeModule.id || 1;

  // Derive chapter start offset only from explicit module metadata; never invent hardcoded timestamps
  const moduleStartOffset = deriveModuleStartOffset(activeModule);

  // Classify current video URL
  const videoType = getVideoType(activeModule.video_url);
  const isCurrentYouTube = videoType === 'youtube';
  const youtubeEmbedUrl = isCurrentYouTube ? getYouTubeEmbedUrl(activeModule.video_url, moduleStartOffset) : null;
  const youtubeWatchUrl = isCurrentYouTube ? (getYouTubeWatchUrl(activeModule.video_url, moduleStartOffset) || activeModule.video_url) : null;

  // Background preparation: prefetch quiz & attention activity
  useEffect(() => {
    if (courseId && moduleId && activeModule.title) {
      quizPrefetchService.prefetchQuizForContext(courseId, moduleId, activeModule.title);
      attentionActivityPrefetchService.prefetchActivityForContext(courseId, moduleId, activeModule.title);
    }
  }, [courseId, moduleId, activeModule.title]);

  const lastSavedBucket = Math.floor(videoTimestamp / 5);
  useEffect(() => {
    attentionRef.current = metrics.attention;
    primaryStateRef.current = metrics.primary_state;
    metricsRef.current = metrics;
  }, [metrics]);

  useEffect(() => {
    videoTimestampRef.current = videoTimestamp;
  }, [videoTimestamp]);

  // Listen for YouTube IFrame API infoDelivery currentTime/duration updates
  useEffect(() => {
    const handleYtMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube.com' &&
        event.origin !== 'https://www.youtube-nocookie.com'
      ) {
        return;
      }
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'infoDelivery' && data?.info) {
          if (typeof data.info.currentTime === 'number' && Number.isFinite(data.info.currentTime)) {
            setVideoTimestamp(data.info.currentTime);
          }
          if (typeof data.info.duration === 'number' && Number.isFinite(data.info.duration) && data.info.duration > 0) {
            setDuration(data.info.duration);
          }
        }
      } catch {
        // Ignore non-JSON postMessage frames
      }
    };
    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, []);

  // Persist learning position for Play Zone 'Return to Learning' resume
  useEffect(() => {
    if (courseId) {
      try {
        localStorage.setItem('eduflow_last_learning_location', JSON.stringify({
          courseId,
          courseTitle: course?.title || 'Course Lesson',
          moduleId,
          moduleTitle: activeModule?.title || 'Topic Lesson',
          activeModuleIndex,
          timestamp: videoTimestamp,
          updatedAt: Date.now()
        }));
      } catch { }
    }
  }, [courseId, moduleId, activeModuleIndex, course?.title, activeModule?.title, lastSavedBucket]);

  // Adaptive intervention handling (auto-pop micro-quiz modal; never auto-pause on offer)
  useEffect(() => {
    if (activeIntervention && activeIntervention.action_required) {
      const itype = String(activeIntervention.intervention_type).toUpperCase();
      if (itype === 'ATTENTION_ACTIVITY') {
        setBreakOfferVisible(true);
      } else if (
        itype === 'MICRO_QUIZ' ||
        itype === 'INTERACTIVE_QUIZ' ||
        itype === 'TARGETED_QUIZ' ||
        itype.includes('QUIZ')
      ) {
        setShowQuizModal(true);
      }
    }
  }, [activeIntervention]);

  // Recover active OFFERED or ACCEPTED check-in session on mount / refresh (module-scoped)
  useEffect(() => {
    if (!courseId || !moduleId) return;
    let mounted = true;
    adaptiveApi.getActiveCheckin(courseId, moduleId)
      .then((res: any) => {
        if (!mounted || !res?.active) return;
        if (res.status === 'OFFERED') {
          setCheckinOffer({
            eligible: true,
            reason: 'active_offer_exists',
            session_id: res.session_id,
            status: res.status,
            prompt_title: res.prompt_title,
            prompt_message: res.prompt_message,
            question_count: res.question_count,
          });
        } else if (res.status === 'ACCEPTED' && Array.isArray(res.questions)) {
          setCheckinSessionId(res.session_id);
          setCheckinQuestions(res.questions);
          setShowQuizModal(true);
        }
      })
      .catch(() => { });
    return () => {
      mounted = false;
    };
  }, [courseId, moduleId]);

  // Backend-authoritative 60s sustained evidence polling (works with webcam on or off)
  useEffect(() => {
    if (!courseId || !moduleId) return;
    let active = true;
    const timer = setInterval(async () => {
      if (!active || checkinOffer || showQuizModal) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const simActive = attentionMonitor.isSimulationActive();
        const curTime = videoRef.current?.currentTime ?? videoTimestampRef.current;
        const vidDur = videoRef.current?.duration;
        const m = metricsRef.current;
        const res: AdaptiveCheckinOffer = await adaptiveApi.evaluateCheckin({
          course_id: courseId,
          module_id: moduleId,
          webcam_available: !simActive && isMonitoring && m.primary_state !== 'INSUFFICIENT_DATA',
          attention: !simActive && isMonitoring && m.primary_state !== 'INSUFFICIENT_DATA' ? m.attention : null,
          playback_position_seconds: typeof curTime === 'number' && Number.isFinite(curTime) ? curTime : undefined,
          video_duration_seconds: typeof vidDur === 'number' && Number.isFinite(vidDur) && vidDur > 0 ? vidDur : undefined,
        });
        if (active && isMountedRef.current && res?.eligible && res.session_id) {
          setCheckinError(null);
          setCheckinOffer(res);
        }
      } catch {
        // Non-blocking background check; ignore transient errors
      }
    }, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [courseId, moduleId, isMonitoring, checkinOffer, showQuizModal]);

  const handleAcceptCheckin = async () => {
    if (!checkinOffer?.session_id || checkinBusy) return;
    setCheckinBusy(true);
    setCheckinError(null);
    try {
      const res = await adaptiveApi.respondCheckin(checkinOffer.session_id, 'accept');
      if (!isMountedRef.current) return;
      const qs: AdaptiveCheckinQuestion[] = res?.questions || [];
      setCheckinSessionId(checkinOffer.session_id);
      setCheckinQuestions(qs);
      setCheckinOffer(null);
      if (videoRef.current && !videoRef.current.paused) {
        pausedForCheckinRef.current = true;
        videoRef.current.pause();
        setIsPlaying(false);
      }
      setShowQuizModal(true);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setCheckinError(err?.response?.data?.detail || 'This check-in offer expired or is unavailable.');
      setCheckinOffer(null);
    } finally {
      if (isMountedRef.current) {
        setCheckinBusy(false);
      }
    }
  };

  const handleDismissCheckin = async () => {
    if (!checkinOffer?.session_id || checkinBusy) return;
    setCheckinBusy(true);
    try {
      await adaptiveApi.respondCheckin(checkinOffer.session_id, 'dismiss');
    } catch {
      // Clear banner cleanly even if already expired
    } finally {
      setCheckinOffer(null);
      setCheckinBusy(false);
    }
  };

  // Sync course and module ID context to AffectiveContext
  useEffect(() => {
    if (setCurrentContext) {
      setCurrentContext(courseId, moduleId, videoTimestamp);
    }
  }, [courseId, moduleId, videoTimestamp, setCurrentContext]);

  // Listen for sustained low-attention events
  useEffect(() => {
    const handlePopQuiz = () => {
      setShowQuizModal(true);
      setShowAttentionActivityModal(false);
      setIsPlaying(false);
      if (videoRef.current) {
        videoRef.current.pause();
      }
    };
    const handlePopActivity = () => {
      setShowAttentionActivityModal(true);
      setShowQuizModal(false);
      setIsPlaying(false);
      if (videoRef.current) {
        videoRef.current.pause();
      }
    };
    window.addEventListener('eduflow:pop_interactive_quiz', handlePopQuiz);
    window.addEventListener('eduflow:pop_attention_activity', handlePopActivity);
    return () => {
      window.removeEventListener('eduflow:pop_interactive_quiz', handlePopQuiz);
      window.removeEventListener('eduflow:pop_attention_activity', handlePopActivity);
    };
  }, []);

  // Reset video state on module change
  useEffect(() => {
    setIsPlaying(false);
    setVideoError(null);
    setYtEmbedFailed(false);
    setVideoTimestamp(0);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.load();
    }
  }, [activeModuleIndex, activeModule.video_url]);

  // Monitor browser online/offline state and probe YouTube reachability for graceful fallback
  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      setYtEmbedFailed(false);
      setYtRetryNonce((n) => n + 1);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!isCurrentYouTube || isOffline || ytEmbedFailed || typeof fetch !== 'function') {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    fetch('https://www.youtube.com/favicon.ico', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(() => {
        window.clearTimeout(timer);
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (isMountedRef.current) {
          setYtEmbedFailed(true);
        }
      });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isCurrentYouTube, isOffline, ytEmbedFailed, ytRetryNonce, activeModule.video_url]);

  const togglePlay = async () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
    } else {
      try {
        await videoRef.current.play();
      } catch (err: any) {
        console.warn('Video play prevented or failed:', err);
        setIsPlaying(false);
      }
    }
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    const current = videoRef.current.currentTime;
    const total = videoRef.current.duration || 1;
    setVideoTimestamp(current);
    setDuration(total);

    const progress = Math.min(100, Math.round((current / total) * 100));
    if (Math.round(current) % 10 === 0 && course?.id) {
      courseApi.updateProgress(course.id, progress).catch(() => { });
    }
  };

  const rawVideoUrl = activeModule.video_url || '/media/sample_course_video.mp4';
  const videoUrl = resolveMediaUrl(rawVideoUrl) || rawVideoUrl;

  const handleTimestampSeek = (seconds: number) => {
    setVideoTimestamp(seconds);
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(() => { });
    } else if (youtubeIframeRef.current?.contentWindow) {
      try {
        youtubeIframeRef.current.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }),
          '*'
        );
      } catch { }
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Workspace Header: Lesson Title, Progress, and Compact Affective Pill */}
      <div className="bg-[#1C1F1D] p-4 sm:p-5 rounded-2xl border border-[#2C312E] shadow-[0_14px_34px_-16px_rgba(0,0,0,0.85)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5 w-full min-w-0 md:flex-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#E76F45] via-[#E6A65D] to-[#D9A441] p-0.5 shadow-md shadow-[#E76F45]/20 flex items-center justify-center shrink-0">
            <div className="w-full h-full bg-[#121413] rounded-[10px] flex items-center justify-center">
              <BookOpen className="w-5 h-5 text-[#E6A65D]" aria-hidden="true" />
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#E6A65D] font-mono tracking-wider uppercase">
              <span className="truncate">{course?.title || 'EduFlow Course'}</span>
              <span aria-hidden="true">•</span>
              <span className="shrink-0">Module {activeModuleIndex + 1} of {modules.length || 1}</span>
            </div>
            <h1 className="font-display text-base sm:text-lg font-extrabold text-[#FAF6EE] break-words md:truncate tracking-tight">
              {activeModule.title}
            </h1>
          </div>
        </div>

        {/* Compact Affective HUD Pill & Camera Toggle */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-between md:justify-end">
          <AffectiveHUD compact={true} />

          <button
            type="button"
            onClick={() => setShowWebcamPIP(!showWebcamPIP)}
            className={`px-3 py-2 rounded-xl text-xs font-mono font-bold border transition-all flex items-center space-x-1.5 interactive-btn shrink-0 ${showWebcamPIP
                ? 'bg-[#E6A65D]/15 text-[#E6A65D] border-[#E6A65D]/40 hover:bg-[#E6A65D]/25'
                : 'bg-[#242825] text-[#A39B8E] border-[#2C312E] hover:text-[#FAF6EE]'
              }`}
            title={showWebcamPIP ? "Hide camera panel" : "Show camera panel"}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>
              {isWebcamConnected
                ? showWebcamPIP ? "Sensor Live" : "Sensor Hidden"
                : showWebcamPIP ? "Camera Panel" : "Show Camera"}
            </span>
          </button>
        </div>
      </div>

      {/* Non-blocking Adaptive Check-In Offer Banner (video keeps playing until accepted) */}
      <AnimatePresence>
        {checkinOffer && !showQuizModal && (
          <motion.div
            key="adaptive-checkin-banner"
            initial={prefersReduced ? false : { opacity: 0, y: -10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            role="region"
            aria-label="Quick learning check-in"
            className="rounded-2xl border border-[#E6A65D]/45 bg-[#1C1F1D] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_14px_32px_-12px_rgba(231,111,69,0.28)] ring-1 ring-inset ring-[#E6A65D]/10"
          >
            <div className="flex items-start space-x-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E76F45]/15 border border-[#E76F45]/35 flex items-center justify-center text-[#E6A65D] shrink-0 mt-0.5">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#E6A65D]">
                  {checkinOffer.prompt_title || 'Quick learning check-in'}
                </div>
                <p className="text-xs sm:text-sm text-[#F4EBDD] leading-relaxed">
                  {checkinOffer.prompt_message || 'Would you like to answer three short questions about what you just learned?'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 pl-12 sm:pl-0">
              <button
                type="button"
                onClick={handleAcceptCheckin}
                disabled={checkinBusy}
                className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold transition-colors disabled:opacity-50 shadow-sm interactive-btn"
              >
                Take check-in
              </button>
              <button
                type="button"
                onClick={handleDismissCheckin}
                disabled={checkinBusy}
                className="px-3.5 py-2 rounded-xl border border-[#2C312E] bg-[#242825] text-[#F4EBDD]/85 hover:text-white hover:border-[#3B423E] text-xs font-semibold transition-colors disabled:opacity-50"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {checkinError && (
        <div className="rounded-xl border border-[#D9A441]/50 bg-[#1C1F1D] px-4 py-2.5 text-xs text-[#E6A65D] flex items-center justify-between gap-3">
          <span>{checkinError}</span>
          <button type="button" onClick={() => setCheckinError(null)} className="text-[#FAF6EE] font-bold hover:underline">
            Dismiss
          </button>
        </div>
      )}

      <AnimatePresence>
        {breakOfferVisible && !showAttentionActivityModal && (
          <motion.div
            key="mindful-break-banner"
            initial={prefersReduced ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: prefersReduced ? 0 : 0.22 }}
            className="rounded-2xl border border-emerald-500/40 bg-[#1C1F1D] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                Mindful break suggested
              </div>
              <p className="text-xs text-[#F4EBDD]">
                Would you like a short non-academic focus reset activity?
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setBreakOfferVisible(false);
                  setShowAttentionActivityModal(true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold interactive-btn"
              >
                Open Break
              </button>
              <button
                type="button"
                onClick={() => {
                  setBreakOfferVisible(false);
                  dismissIntervention();
                }}
                className="px-3 py-1.5 rounded-xl border border-[#2C312E] text-[#F4EBDD]/85 hover:text-white text-xs font-semibold"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Learning Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: 16:9 Video Canvas + Sensor Strip (mobile) + Module Outline */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6 min-w-0">
          <div className="relative rounded-2xl overflow-hidden border border-[#2C312E] bg-[#121413] shadow-[0_20px_48px_-18px_rgba(0,0,0,0.85)]">
            {/* Player Container */}
            {isCurrentYouTube && youtubeEmbedUrl ? (
              <div className="flex flex-col bg-[#121413]">
                <div className="aspect-video w-full relative bg-[#181B19]">
                  {isOffline || ytEmbedFailed ? (
                    <div className="absolute inset-0 p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 bg-gradient-to-br from-[#181B19] via-[#1C1F1D] to-[#253B35]/35">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 opacity-35 bg-[radial-gradient(circle_at_30%_20%,rgba(231,111,69,0.28),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(217,164,65,0.20),transparent_55%)]"
                      />
                      <div className="relative z-10 w-12 h-12 rounded-2xl bg-[#E76F45]/15 border border-[#E76F45]/40 flex items-center justify-center text-[#E6A65D] shadow-sm">
                        <WifiOff className="w-6 h-6" aria-hidden="true" />
                      </div>
                      <div className="relative z-10 space-y-1.5 max-w-md">
                        <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#E6A65D]">
                          {isOffline ? 'Offline Mode • Video Stream Paused' : 'Embedded Player Unavailable'}
                        </div>
                        <h4 className="font-display text-base sm:text-lg font-extrabold text-[#FAF6EE]">
                          {activeModule.title}
                        </h4>
                        <p className="text-xs text-[#A39B8E] leading-relaxed">
                          {isOffline
                            ? 'You appear to be offline, so the YouTube stream cannot be reached. You can still study with the AI Tutor, Smart Notes, and Flashcards.'
                            : 'The embedded YouTube stream could not load in this frame. Retry the embed or open the lesson directly on YouTube.'}
                        </p>
                      </div>
                      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setYtEmbedFailed(false);
                            setYtRetryNonce((n) => n + 1);
                          }}
                          className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold inline-flex items-center space-x-1.5 transition-colors interactive-btn"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retry Video Embed</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            window.dispatchEvent(new CustomEvent('eduflow:open_explainer', {
                              detail: { timestamp: moduleStartOffset }
                            }));
                          }}
                          className="px-4 py-2 rounded-xl bg-[#242825] hover:bg-[#2C312E] text-[#E6A65D] border border-[#2C312E] text-xs font-mono font-bold inline-flex items-center space-x-1.5 transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Ask AI Explainer</span>
                        </button>
                        {youtubeWatchUrl && (
                          <a
                            href={youtubeWatchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3.5 py-2 rounded-xl bg-[#1C1F1D] hover:bg-[#242825] text-[#F4EBDD] border border-[#2C312E] text-xs font-mono font-bold inline-flex items-center space-x-1.5 transition-colors"
                          >
                            <span>Open on YouTube</span>
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  ) : (
                    <iframe
                      ref={youtubeIframeRef}
                      key={`${youtubeEmbedUrl}-${ytRetryNonce}`}
                      src={youtubeEmbedUrl}
                      title={activeModule.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                      onLoad={() => {
                        try {
                          youtubeIframeRef.current?.contentWindow?.postMessage(
                            JSON.stringify({ event: 'listening', id: 1 }),
                            '*'
                          );
                        } catch { }
                      }}
                      onError={() => setYtEmbedFailed(true)}
                      className="w-full h-full border-0"
                    />
                  )}
                </div>
                <div className="p-3 sm:px-4 bg-[#181B19] border-t border-[#2C312E] flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center space-x-2 text-[#F4EBDD]/90 min-w-0">
                    <Video className="w-4 h-4 text-[#E6A65D] shrink-0" aria-hidden="true" />
                    <span className="font-semibold truncate">{activeModule.title}</span>
                    <span className="text-[#A39B8E] font-mono text-[10px] hidden sm:inline shrink-0">
                      ({activeModule.duration_minutes || 15} mins)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('eduflow:open_explainer', {
                          detail: { timestamp: videoTimestamp || moduleStartOffset }
                        }));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#E76F45]/15 text-[#E6A65D] border border-[#E76F45]/40 hover:bg-[#E76F45]/25 font-bold text-[11px] flex items-center space-x-1.5 transition-all shrink-0 shadow-sm interactive-btn"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#E6A65D]" aria-hidden="true" />
                      <span>Ask AI Explainer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuizModal(true)}
                      className="px-3 py-1.5 rounded-lg bg-[#253B35]/60 text-[#F4EBDD] border border-[#2C312E] hover:bg-[#253B35] font-bold text-[11px] flex items-center space-x-1.5 transition-all shrink-0"
                    >
                      <span>Interactive Quiz</span>
                    </button>
                    {!isOffline && !ytEmbedFailed && (
                      <button
                        type="button"
                        onClick={() => setYtEmbedFailed(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#242825] text-[#A39B8E] border border-[#2C312E] hover:text-[#F4EBDD] text-[11px] font-mono transition-colors shrink-0"
                        title="Switch to offline summary card if the video is blocked"
                      >
                        Embed Help
                      </button>
                    )}
                    {youtubeWatchUrl && (
                      <a
                        href={youtubeWatchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-rose-600/15 text-rose-300 border border-rose-500/30 hover:bg-rose-600/25 font-bold text-[11px] flex items-center space-x-1.5 transition-all shrink-0"
                      >
                        <span>Open on YouTube</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ) : videoType === 'invalid' ? (
              <div className="aspect-video w-full bg-[#181B19] p-8 flex flex-col items-center justify-center text-center space-y-3">
                <AlertTriangle className="w-10 h-10 text-[#E6A65D]" aria-hidden="true" />
                <div>
                  <h4 className="text-sm font-bold text-[#E6A65D]">Invalid Video Stream</h4>
                  <p className="text-xs text-[#A39B8E] mt-1 max-w-md">
                    The video source configured for this module ({activeModule.video_url}) is not an active video URL.
                  </p>
                </div>
              </div>
            ) : (
              <div className="relative aspect-video bg-[#121413] flex items-center justify-center group cursor-pointer" onClick={togglePlay}>
                <video
                  ref={videoRef}
                  src={videoUrl}
                  className="w-full h-full object-contain"
                  controls={false}
                  playsInline
                  preload="auto"
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onError={() => setVideoError('Unable to load video stream. Check source URL or network.')}
                  onCanPlay={() => setVideoError(null)}
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={() => setDuration(videoRef.current?.duration || 0)}
                  loop
                />

                {!isPlaying && !videoError && (
                  <div className="absolute inset-0 bg-[#121413]/45 backdrop-blur-[2px] flex items-center justify-center z-10 transition-opacity">
                    <div className="w-16 h-16 rounded-full bg-[#E76F45]/95 text-[#FAF6EE] flex items-center justify-center shadow-[0_0_28px_rgba(231,111,69,0.45)] transform group-hover:scale-110 transition-transform">
                      <Play className="w-8 h-8 fill-current ml-1" aria-hidden="true" />
                    </div>
                  </div>
                )}

                {videoError && (
                  <div className="absolute inset-0 bg-[#121413]/92 p-6 flex flex-col items-center justify-center text-center space-y-3 z-10">
                    <HelpCircle className="w-10 h-10 text-rose-400" aria-hidden="true" />
                    <div>
                      <h4 className="text-sm font-bold text-rose-300">Video Loading Error</h4>
                      <p className="text-xs text-[#A39B8E] mt-1 max-w-sm">{videoError}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (videoRef.current) videoRef.current.load();
                        setVideoError(null);
                      }}
                      className="px-4 py-1.5 rounded-xl bg-[#242825] border border-[#2C312E] text-xs text-[#F4EBDD] hover:bg-[#2C312E] font-semibold"
                    >
                      Retry Loading Video
                    </button>
                  </div>
                )}

                {/* Video Control Bar */}
                <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[#121413]/95 via-[#121413]/65 to-transparent p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2 z-20" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center space-x-3 min-w-0">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={isPlaying ? 'Pause video' : 'Play video'}
                      className="p-2.5 rounded-full bg-[#E76F45]/20 text-[#E6A65D] hover:bg-[#E76F45]/30 border border-[#E76F45]/35 transition-all shrink-0"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-semibold text-[#FAF6EE] truncate">{activeModule.title}</h4>
                      <p className="text-[11px] text-[#A39B8E] font-mono">
                        {Math.floor(videoTimestamp)}s / {Math.floor(duration)}s
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.pause();
                          setIsPlaying(false);
                        }
                        window.dispatchEvent(new CustomEvent('eduflow:open_explainer', {
                          detail: { timestamp: videoTimestamp }
                        }));
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#E76F45]/20 text-[#E6A65D] border border-[#E76F45]/40 hover:bg-[#E76F45]/30 text-xs font-semibold flex items-center space-x-1.5 transition-all"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Explain at {Math.floor(videoTimestamp / 60)}:{(Math.floor(videoTimestamp % 60)).toString().padStart(2, '0')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowQuizModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-[#D9A441]/15 text-[#E6A65D] border border-[#D9A441]/35 hover:bg-[#D9A441]/25 text-xs font-semibold flex items-center space-x-1.5 transition-all"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Interactive Quiz</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowCertificateModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600/20 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-600/35 text-xs font-semibold flex items-center space-x-1.5 transition-all"
                    >
                      <Award className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Claim Certificate</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Responsive Sensor PIP: docked strip on small mobile (<sm), floating PIP on sm+ */}
            {showWebcamPIP && (
              <div className="relative z-30 p-3 bg-[#181B19] border-t border-[#2C312E] flex items-center justify-between gap-3 sm:block sm:p-0 sm:bg-transparent sm:border-0 sm:absolute sm:top-3 sm:right-3 sm:shadow-2xl sm:rounded-xl sm:overflow-hidden">
                <div className="sm:hidden space-y-0.5 min-w-0">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#E6A65D]">
                    On-Device Sensor Preview
                  </div>
                  <p className="text-[11px] text-[#A39B8E]">
                    Processed locally in browser RAM.
                  </p>
                </div>
                <div className="shrink-0 rounded-xl overflow-hidden border border-[#E6A65D]/35 backdrop-blur-xl bg-[#121413]/90">
                  <WebcamMonitor compact={true} />
                </div>
              </div>
            )}

            {/* Active Closed-Loop Adaptive Intervention Banner */}
            <AnimatePresence>
              {activeIntervention && activeIntervention.action_required && (
                <motion.div
                  key="closed-loop-intervention"
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: 6 }}
                  transition={{ duration: prefersReduced ? 0 : 0.22 }}
                  className="p-4 bg-gradient-to-r from-[#242825] via-[#1C1F1D] to-[#181B19] border-t border-[#E6A65D]/35 flex items-start space-x-3"
                >
                  <div className="p-2 rounded-xl bg-[#E6A65D]/15 border border-[#E6A65D]/30 text-[#E6A65D] mt-0.5 shrink-0">
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="flex-1 space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-mono font-bold text-[#E6A65D] uppercase tracking-wider">
                        Adaptive Learning Support
                      </h5>
                      <button
                        type="button"
                        onClick={dismissIntervention}
                        className="text-xs text-[#A39B8E] hover:text-white font-mono px-1.5 py-0.5 rounded hover:bg-white/10 transition-colors"
                      >
                        Dismiss ✕
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-[#F4EBDD] leading-relaxed">
                      {activeIntervention.message || "Let's reconnect with the lesson topic."}
                    </p>
                    {(activeIntervention.intervention_type === 'INTERACTIVE_QUIZ' ||
                      activeIntervention.intervention_type === 'MICRO_QUIZ' ||
                      activeIntervention.intervention_type === 'TARGETED_QUIZ' ||
                      activeIntervention.intervention_type?.includes('QUIZ')) && (
                        <button
                          type="button"
                          onClick={() => {
                            dismissIntervention();
                            setShowQuizModal(true);
                          }}
                          className="mt-2 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-[#E76F45] to-[#E6A65D] text-[#121413] font-mono font-bold text-xs hover:opacity-95 shadow-sm interactive-btn"
                        >
                          Start Check-In Quiz
                        </button>
                      )}
                    {activeIntervention.intervention_type === 'ATTENTION_ACTIVITY' && (
                      <button
                        type="button"
                        onClick={() => {
                          dismissIntervention();
                          setShowAttentionActivityModal(true);
                        }}
                        className="mt-2 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-[#E6A65D] text-[#121413] font-mono font-bold text-xs hover:opacity-95 shadow-sm interactive-btn"
                      >
                        Start Mindful Interactive Puzzle
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Module Outline Tabs & Lesson Switcher */}
          <div className="bg-[#1C1F1D] rounded-2xl border border-[#2C312E] p-5 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.8)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C312E] pb-3 mb-4">
              <div className="flex items-center space-x-2">
                <Layers className="w-4 h-4 text-[#E6A65D]" aria-hidden="true" />
                <h3 className="font-display text-sm font-bold text-[#FAF6EE]">Course Modules & Lessons</h3>
              </div>
              <span className="text-xs text-[#A39B8E] font-mono">
                {modules.length} Lessons Available
              </span>
            </div>

            <div className="space-y-2">
              {modules.map((mod, idx) => {
                const isActive = activeModuleIndex === idx;
                return (
                  <button
                    type="button"
                    key={mod.id || idx}
                    onClick={() => setActiveModuleIndex(idx)}
                    className={`w-full p-3.5 rounded-xl text-left transition-all interactive-btn flex items-center justify-between gap-3 group ${isActive
                        ? 'bg-[#E76F45]/12 border border-[#E76F45]/45 text-[#FAF6EE] shadow-sm'
                        : 'bg-[#242825]/60 border border-[#2C312E] text-[#F4EBDD]/85 hover:bg-[#242825] hover:border-[#3B423E] hover:text-white'
                      }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold shrink-0 ${isActive
                          ? 'bg-[#E76F45] text-[#FAF6EE]'
                          : 'bg-[#181B19] text-[#A39B8E] border border-[#2C312E] group-hover:text-[#E6A65D]'
                        }`}>
                        {idx + 1}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-semibold truncate group-hover:text-[#E6A65D] transition-colors">
                          {mod.title}
                        </h4>
                        <div className="flex items-center space-x-2 text-[11px] text-[#A39B8E] mt-0.5">
                          <Clock className="w-3 h-3 text-[#A39B8E]" aria-hidden="true" />
                          <span>{mod.duration_minutes || 15} mins</span>
                          <span aria-hidden="true">•</span>
                          <span className="font-mono text-[#E6A65D]/85">Interactive RAG enabled</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      {isActive ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#E76F45]/20 text-[#E6A65D] text-[10px] font-mono font-bold border border-[#E76F45]/35">
                          Now Playing
                        </span>
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#A39B8E] group-hover:text-[#FAF6EE] group-hover:translate-x-0.5 transition-all" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Grounded AI Tutor Assistant */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-6 min-w-0">
          <AITutorSidebar
            course={course}
            module={activeModule}
            currentTimestamp={videoTimestamp}
            onTimestampSeek={handleTimestampSeek}
          />
        </div>
      </div>

      {/* Modals */}
      {showQuizModal && (
        <AdaptiveQuizModal
          onClose={() => {
            setShowQuizModal(false);
            setCheckinSessionId(undefined);
            setCheckinQuestions(undefined);
            if (pausedForCheckinRef.current && videoRef.current) {
              pausedForCheckinRef.current = false;
              videoRef.current.play().catch(() => { });
            }
          }}
          courseId={courseId}
          moduleId={moduleId}
          topic={activeModule.title}
          checkinSessionId={checkinSessionId}
          checkinQuestions={checkinQuestions}
          playbackPositionSeconds={videoRef.current?.currentTime || videoTimestamp || 0}
          onCheckinCompleted={() => {
            if (pausedForCheckinRef.current && videoRef.current) {
              pausedForCheckinRef.current = false;
              videoRef.current.play().catch(() => { });
            }
          }}
          onNavigateToTopic={(weakTopic: string, timestampSeconds?: number) => {
            const lower = (weakTopic || '').toLowerCase();
            const matchedIdx = modules.findIndex(m => m.title.toLowerCase().includes(lower) || lower.includes(m.title.toLowerCase()));
            if (matchedIdx >= 0) {
              setActiveModuleIndex(matchedIdx);
            }
            if (timestampSeconds !== undefined && timestampSeconds > 0) {
              handleTimestampSeek(timestampSeconds);
            }
          }}
          onOpenAITutor={(weakTopic: string, supportContext?: AITutorSupportContext) => {
            const currentTs =
              supportContext?.playbackPositionSeconds ??
              (videoRef.current?.currentTime || videoTimestamp || 0);
            const snippet = supportContext?.supportContent?.ai_elaboration?.content?.trim();
            const prompt = snippet
              ? `Continue helping me with "${weakTopic}". Context from check-in support: ${snippet.slice(0, 240)}`
              : `Can you explain the core concept of "${weakTopic}" step-by-step?`;
            window.dispatchEvent(
              new CustomEvent('eduflow:open-explainer', {
                detail: {
                  timestamp: currentTs,
                  prompt,
                  autoSend: true,
                },
              })
            );
          }}
        />
      )}

      {showAttentionActivityModal && (
        <AttentionActivityModal
          isOpen={showAttentionActivityModal}
          onClose={() => setShowAttentionActivityModal(false)}
          courseId={courseId}
          moduleId={moduleId}
          topicTitle={activeModule.title}
        />
      )}

      {showCertificateModal && <CertificateModal onClose={() => setShowCertificateModal(false)} />}
    </div>
  );
};
