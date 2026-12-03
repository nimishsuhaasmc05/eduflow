import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Award,
  CheckCircle,
  AlertCircle,
  Lock,
  Send,
  ShieldCheck,
  Camera,
  Eye,
  AlertTriangle,
  Maximize2,
  XCircle,
  Clock,
} from 'lucide-react';
import { courseApi } from '../../services/api';
import { useProctoringMonitor } from '../../hooks/useProctoringMonitor';
import {
  computeInitialRemainingSeconds,
  computeMonotonicRemainingSeconds,
  extractAssessmentErrorMessage,
  formatCountdown,
  getTimerWarningLevel,
} from '../../utils/finalAssessmentTimer';
import type {
  Enrollment,
  FinalAssessmentStudentView,
  FinalAssessmentQuestionOut,
  FinalAssessmentSubmissionResponse,
  StudentProctoringSummaryResponse,
} from '../../types';

interface FinalAssessmentPanelProps {
  courseId: number;
  courseTitle: string;
}

export const FinalAssessmentPanel: React.FC<FinalAssessmentPanelProps> = ({
  courseId,
  courseTitle,
}) => {
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const [assessment, setAssessment] = useState<FinalAssessmentStudentView | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [certificate, setCertificate] = useState<any | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<FinalAssessmentSubmissionResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);

  // Proctoring state
  const [consentChecked, setConsentChecked] = useState(false);
  const [useFullscreen, setUseFullscreen] = useState(false);
  const [activeAttemptId, setActiveAttemptId] = useState<number | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<FinalAssessmentQuestionOut[]>([]);
  const [mySummary, setMySummary] = useState<StudentProctoringSummaryResponse | null>(null);

  // Timer & Submission Confirmation state
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const assessmentContainerRef = useRef<HTMLDivElement | null>(null);
  const timerAnchorRef = useRef<{ initialSeconds: number; monotonicStartMs: number } | null>(null);
  const autoSubmitTriggeredRef = useRef(false);
  const submittingRef = useRef(false);
  const answersRef = useRef<Record<number, number>>({});

  useEffect(() => {
    answersRef.current = answers;
    if (activeAttemptId !== null) {
      try {
        sessionStorage.setItem(
          `eduflow_fa_answers_${courseId}_${activeAttemptId}`,
          JSON.stringify(answers)
        );
      } catch {
        // ignore storage quota errors
      }
    }
  }, [answers, activeAttemptId, courseId]);

  const {
    videoRef,
    cameraStatus,
    errorMessage: cameraError,
    faceCount,
    faceVerified,
    localEvents,
    resetLocalEvents,
    startCamera,
    stopCamera,
  } = useProctoringMonitor({
    courseId,
    attemptId: activeAttemptId,
    isActiveAttempt: activeAttemptId !== null,
    fullscreenRequired: useFullscreen,
  });

  const loadState = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setNotConfigured(false);
    try {
      const [enrollments, certs] = await Promise.all([
        courseApi.getMyEnrollments().catch(() => []),
        courseApi.getMyCertificates().catch(() => []),
      ]);
      const enr = (enrollments as Enrollment[]).find((e) => e.course_id === courseId) || null;
      setEnrollment(enr);
      const existingCert = (certs as any[]).find((c) => c.course_id === courseId) || null;
      setCertificate(existingCert);

      try {
        const fa = (await courseApi.getFinalAssessment(courseId)) as FinalAssessmentStudentView;
        setAssessment(fa);
        const summary = await courseApi.getMyProctoringSummary(courseId).catch(() => null);
        setMySummary(summary);
      } catch (err: any) {
        if (err?.response?.status === 404) {
          setNotConfigured(true);
          setAssessment(null);
        } else {
          setErrorMsg(err?.response?.data?.detail || 'Unable to load final assessment.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const exitFullscreenIfActive = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const handleStartAssessment = async () => {
    if (!assessment) return;
    if (assessment.proctoring_required && (!consentChecked || !faceVerified)) return;
    setErrorMsg(null);
    setStarting(true);
    try {
      const res = await courseApi.startFinalAssessment(
        courseId,
        assessment.proctoring_required ? true : consentChecked,
        assessment.proctoring_required ? 'CAMERA_VERIFIED' : 'NON_PROCTORED'
      );
      resetLocalEvents();
      let restoredAnswers: Record<number, number> = {};
      try {
        const rawSaved = sessionStorage.getItem(`eduflow_fa_answers_${courseId}_${res.attempt_id}`);
        if (rawSaved) {
          restoredAnswers = JSON.parse(rawSaved) || {};
        }
      } catch {
        restoredAnswers = {};
      }
      setAnswers(restoredAnswers);
      answersRef.current = restoredAnswers;
      setResult(null);
      setIsExpired(false);
      setShowConfirmModal(false);
      autoSubmitTriggeredRef.current = false;
      const initialSec = computeInitialRemainingSeconds(res);
      if (initialSec !== null) {
        timerAnchorRef.current = {
          initialSeconds: initialSec,
          monotonicStartMs: performance.now(),
        };
        setRemainingSeconds(initialSec);
      } else {
        timerAnchorRef.current = null;
        setRemainingSeconds(null);
      }
      setActiveQuestions(res.questions || []);
      setActiveAttemptId(res.attempt_id);

      if (assessment.proctoring_required && useFullscreen && assessmentContainerRef.current?.requestFullscreen) {
        try {
          await assessmentContainerRef.current.requestFullscreen();
        } catch {
          // Fullscreen is optional if blocked by browser
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Unable to start final assessment.');
    } finally {
      setStarting(false);
    }
  };

  const handleAbandonAttempt = async () => {
    const attemptToAbandon = activeAttemptId;
    setActiveAttemptId(null);
    setActiveQuestions([]);
    setRemainingSeconds(null);
    setIsExpired(false);
    setShowConfirmModal(false);
    timerAnchorRef.current = null;
    autoSubmitTriggeredRef.current = false;
    if (attemptToAbandon) {
      try {
        sessionStorage.removeItem(`eduflow_fa_answers_${courseId}_${attemptToAbandon}`);
      } catch {
        // ignore
      }
    }
    await stopCamera();
    await exitFullscreenIfActive();
    if (attemptToAbandon) {
      await courseApi.abandonFinalAssessment(courseId, attemptToAbandon).catch(() => null);
    }
    await loadState();
  };

  const executeSubmission = useCallback(
    async (isAutoDeadlineSubmit: boolean) => {
      if (!assessment || submittingRef.current) return;
      setErrorMsg(null);
      const currentAnswers = answersRef.current;
      const orderedAnswers = activeQuestions.map((q) =>
        currentAnswers[q.id] !== undefined ? currentAnswers[q.id] : -1
      );
      if (!isAutoDeadlineSubmit && orderedAnswers.some((a) => a === -1)) {
        setShowConfirmModal(true);
        return;
      }

      submittingRef.current = true;
      setSubmitting(true);
      setShowConfirmModal(false);
      try {
        const res = await courseApi.submitFinalAssessment(courseId, orderedAnswers, activeAttemptId);
        if (activeAttemptId !== null) {
          try {
            sessionStorage.removeItem(`eduflow_fa_answers_${courseId}_${activeAttemptId}`);
          } catch {
            // ignore
          }
        }
        setResult(res);
        setActiveAttemptId(null);
        setActiveQuestions([]);
        setRemainingSeconds(null);
        setIsExpired(false);
        timerAnchorRef.current = null;
        await stopCamera();
        await exitFullscreenIfActive();
        await loadState();
      } catch (err: any) {
        const parsed = extractAssessmentErrorMessage(err, 'Failed to submit final assessment.');
        if (parsed.isExpired) {
          if (activeAttemptId !== null) {
            try {
              sessionStorage.removeItem(`eduflow_fa_answers_${courseId}_${activeAttemptId}`);
            } catch {
              // ignore
            }
          }
          setIsExpired(true);
          setRemainingSeconds(0);
          setActiveAttemptId(null);
          setActiveQuestions([]);
          timerAnchorRef.current = null;
          await stopCamera();
          await exitFullscreenIfActive();
          await loadState();
          setErrorMsg(parsed.message);
        } else if (isAutoDeadlineSubmit && !err?.response) {
          setIsExpired(true);
          setRemainingSeconds(0);
          setErrorMsg(
            'Connection lost at the assessment deadline. Your saved answers remain stored locally, and late submissions cannot be accepted after the server deadline.'
          );
        } else {
          setErrorMsg(parsed.message);
        }
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [activeAttemptId, activeQuestions, assessment, courseId, loadState, stopCamera]
  );

  const handleRequestSubmit = () => {
    if (!assessment || submittingRef.current) return;
    setErrorMsg(null);
    setShowConfirmModal(true);
  };

  // Server-anchored monotonic countdown with tab-switch & offline recovery
  useEffect(() => {
    if (activeAttemptId === null || !timerAnchorRef.current) return;

    const syncTimer = () => {
      const anchor = timerAnchorRef.current;
      if (!anchor) return;
      const next = computeMonotonicRemainingSeconds(
        anchor.initialSeconds,
        anchor.monotonicStartMs,
        performance.now()
      );
      setRemainingSeconds(next);
      if (next <= 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        setIsExpired(true);
        setShowConfirmModal(false);
        void executeSubmission(true);
      }
    };

    syncTimer();
    const intervalId = window.setInterval(syncTimer, 1000);
    const handleVisibilityOrOnline = () => {
      syncTimer();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [activeAttemptId, executeSubmission]);

  const handleClaimCertificate = async () => {
    setErrorMsg(null);
    setClaiming(true);
    try {
      const certRes = await courseApi.claimCertificate(courseId);
      setCertificate(certRes);
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Unable to claim certificate.');
    } finally {
      setClaiming(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] text-center text-xs font-mono text-slate-500">
        Loading final assessment and certificate status...
      </div>
    );
  }

  const progress = enrollment?.progress_percentage ?? 0;
  const lessonsComplete = progress >= 100;
  const passed = Boolean(enrollment?.final_assessment_passed || assessment?.user_passed);
  const certificateEligible = Boolean(enrollment?.is_completed && passed);

  return (
    <div ref={assessmentContainerRef} className="max-w-3xl mx-auto space-y-5">
      {/* Header & Status Banner */}
      <div className="p-6 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <Award className="w-6 h-6 text-[#0EA5E9]" />
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {assessment?.title || `Final Assessment: ${courseTitle}`}
              </h2>
              <p className="text-xs text-slate-500 font-mono">
                Lesson Progress: {Math.round(progress)}% • Passing Requirement:{' '}
                {assessment ? `${assessment.passing_score_percentage}%` : 'Pending Instructor Config'}
                {assessment?.time_limit_minutes ? ` • Time Limit: ${assessment.time_limit_minutes} min` : ' • Untimed'}
              </p>
            </div>
          </div>

          {passed ? (
            <span className="px-3 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-mono font-bold flex items-center space-x-1.5">
              <CheckCircle className="w-4 h-4" />
              <span>PASSED ({enrollment?.final_assessment_score ?? assessment?.user_best_score ?? 100}%)</span>
            </span>
          ) : (
            <span className="px-3 py-1 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs font-mono font-bold flex items-center space-x-1.5">
              <Lock className="w-4 h-4" />
              <span>REQUIRED FOR COMPLETION</span>
            </span>
          )}
        </div>

        {/* Certificate Section (Strictly Backend-Verified) */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 text-xs">
            <ShieldCheck
              className={`w-5 h-5 ${certificate || certificateEligible ? 'text-emerald-500' : 'text-slate-400'}`}
            />
            <div>
              {certificate ? (
                <div className="text-emerald-600 dark:text-emerald-400 font-bold">
                  Certificate Issued: <span className="font-mono">{certificate.certificate_code}</span>
                </div>
              ) : certificateEligible ? (
                <div className="text-emerald-600 dark:text-emerald-400 font-bold">
                  All completion requirements verified. You are eligible to claim your certificate.
                </div>
              ) : (
                <div className="text-slate-600 dark:text-slate-400">
                  Complete 100% of lessons and pass the mandatory Final Assessment to unlock your certificate.
                </div>
              )}
            </div>
          </div>

          {!certificate && (
            <button
              type="button"
              onClick={handleClaimCertificate}
              disabled={!certificateEligible || claiming}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] text-white text-xs font-mono font-bold disabled:opacity-40"
            >
              {claiming ? 'Issuing...' : 'Claim Certificate'}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && (
        <div
          className={`p-5 rounded-2xl border text-xs space-y-1 ${
            result.passed
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
          }`}
        >
          <div className="font-bold text-sm">
            Attempt #{result.attempt_number}: {result.score_percentage}% ({result.correct_answers}/
            {result.total_questions} correct) — {result.passed ? 'PASSED' : 'NOT PASSED'}
          </div>
          <p>{result.feedback}</p>
          {result.remaining_retakes !== null && !result.passed && (
            <p className="font-mono">Remaining attempts: {result.remaining_retakes}</p>
          )}
        </div>
      )}

      {notConfigured && (
        <div className="p-6 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] text-xs text-slate-600 dark:text-slate-400">
          Your instructor has not configured the mandatory Final Course Assessment for this course yet. Course
          completion and certificate issuance remain locked until it is configured and passed.
        </div>
      )}

      {assessment && !passed && (
        <div className="p-6 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] space-y-5">
          <div className="flex items-center justify-between text-xs font-mono text-slate-500">
            <span>
              Attempts Used: {assessment.attempt_count}
              {assessment.max_retakes !== null ? ` / ${assessment.max_retakes}` : ' (Unlimited)'}
            </span>
            {!lessonsComplete && (
              <span className="text-amber-500 font-bold">
                Note: Complete all lessons (100%) to unlock certificate after passing.
              </span>
            )}
          </div>

          {!assessment.can_attempt ? (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold">
              {assessment.teacher_review_required
                ? 'You have reached the maximum of 2 unpenalized abandonments. Instructor review is required before starting another attempt.'
                : `Maximum assessment retake limit reached (${assessment.max_retakes} attempts). Contact your instructor for further attempts.`}
            </div>
          ) : activeAttemptId === null && !assessment.proctoring_required ? (
            /* Non-proctored Assessment Start Gate (questions still hidden until /start) */
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] text-xs space-y-2">
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  Ready to Begin Final Assessment
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  This assessment contains <strong>{assessment.question_count}</strong> questions.
                  {assessment.time_limit_minutes
                    ? ` Time limit: ${assessment.time_limit_minutes} minutes (server-enforced from attempt start).`
                    : ' There is no time limit for this assessment.'}{' '}
                  Questions will appear once you start your attempt.
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleStartAssessment}
                  disabled={starting}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] text-white font-mono font-bold text-xs flex items-center space-x-2 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {starting
                      ? 'Starting Attempt...'
                      : assessment.has_active_attempt
                      ? 'Resume Active Assessment'
                      : 'Start Final Assessment'}
                  </span>
                </button>
              </div>
            </div>
          ) : activeAttemptId === null ? (
            /* Pre-Assessment Privacy-First Proctoring Gate */
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] space-y-3 text-xs">
                <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold text-sm">
                  <Camera className="w-5 h-5 text-[#0EA5E9]" />
                  <span>Privacy-First Webcam Proctoring Notice</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  This mandatory final assessment uses local, client-side webcam checks to verify basic presence during
                  your attempt.
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400">
                  <li>
                    <strong>What is monitored locally:</strong> Face presence (0, 1, or multiple faces), camera
                    disconnection, tab visibility, window focus, and optional fullscreen exit.
                  </li>
                  <li>
                    <strong>What is stored:</strong> Only timestamped monitoring event metadata (event type, timestamp,
                    duration, technical status) for instructor review.
                  </li>
                  <li>
                    <strong>Privacy guarantees:</strong> Raw webcam frames, video, and screenshots are{' '}
                    <strong>never</strong> transmitted or saved. No facial recognition, biometric matching, emotion,
                    attention, boredom, confusion, or gaze tracking is used.
                  </li>
                  <li>
                    <strong>Fair review policy:</strong> Automated checks cannot detect every method and never
                    automatically fail or disqualify you; flagged events are marked neutrally as{' '}
                    <em>&ldquo;event requiring review&rdquo;</em> by your instructor.
                  </li>
                </ul>

                <label className="flex items-start space-x-2.5 pt-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-slate-800 dark:text-slate-200 font-semibold">
                    I understand and consent to local client-side camera presence verification and metadata logging for
                    this final assessment attempt.
                  </span>
                </label>

                <label className="flex items-center space-x-2.5 cursor-pointer text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={useFullscreen}
                    onChange={(e) => setUseFullscreen(e.target.checked)}
                  />
                  <Maximize2 className="w-3.5 h-3.5 text-[#0EA5E9]" />
                  <span>Enable Fullscreen Assessment Mode (optional; records fullscreen exit events)</span>
                </label>
              </div>

              {/* Camera Preview & Verification Card */}
              <div className="p-4 rounded-2xl bg-[#070D18] border border-[#1E3250] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2 text-xs font-mono text-slate-200">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        cameraStatus === 'READY'
                          ? faceVerified
                            ? 'bg-emerald-400'
                            : 'bg-amber-400'
                          : cameraStatus === 'PERMISSION_DENIED' || cameraStatus === 'ERROR'
                          ? 'bg-rose-400'
                          : 'bg-slate-500'
                      }`}
                    />
                    <span>
                      Camera Status:{' '}
                      <strong>
                        {cameraStatus === 'READY'
                          ? faceVerified
                            ? 'READY — 1 Face Verified'
                            : faceCount > 1
                            ? `MULTIPLE FACES DETECTED (${faceCount})`
                            : 'NO FACE DETECTED'
                          : cameraStatus}
                      </strong>
                    </span>
                  </div>

                  {cameraStatus !== 'READY' && cameraStatus !== 'INITIALIZING' ? (
                    <button
                      type="button"
                      disabled={!consentChecked}
                      onClick={() => void startCamera()}
                      className="px-4 py-2 rounded-xl bg-[#0EA5E9] text-white text-xs font-mono font-bold disabled:opacity-40"
                    >
                      Enable Camera & Preview
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void stopCamera()}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-mono"
                    >
                      Turn Off Preview
                    </button>
                  )}
                </div>

                <div className="relative w-full max-w-sm mx-auto aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`w-full h-full object-cover transform -scale-x-100 ${
                      cameraStatus === 'READY' ? 'block' : 'hidden'
                    }`}
                  />
                  {cameraStatus !== 'READY' && (
                    <div className="p-4 text-center text-xs text-slate-400 space-y-1">
                      <Camera className="w-6 h-6 mx-auto text-slate-500" />
                      <p>
                        {cameraStatus === 'INITIALIZING'
                          ? 'Initializing camera and local face detector...'
                          : 'Grant consent above and click "Enable Camera & Preview" to verify your face.'}
                      </p>
                    </div>
                  )}
                </div>

                {cameraError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs space-y-1">
                    <div className="font-bold flex items-center space-x-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Camera Check Issue</span>
                    </div>
                    <p>{cameraError}</p>
                    <p className="text-slate-300 pt-1">
                      <strong>Authorized Alternative Assessment Procedure:</strong> If you cannot enable a webcam due
                      to hardware, browser, or accessibility constraints, contact your course instructor to arrange an
                      authorized supervised or accommodated assessment session.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleStartAssessment}
                  disabled={!consentChecked || !faceVerified || starting}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] text-white font-mono font-bold text-xs flex items-center space-x-2 disabled:opacity-40"
                >
                  <Eye className="w-4 h-4" />
                  <span>{starting ? 'Starting Attempt...' : 'Start Proctored Assessment'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Active Assessment View */
            <>
              {assessment.time_limit_minutes && remainingSeconds !== null && (() => {
                const warn = getTimerWarningLevel(remainingSeconds);
                return (
                  <div
                    className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs font-mono ${
                      warn === 'expired' || warn === 'critical_1m'
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-400 animate-pulse'
                        : warn === 'warning_5m'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                        : 'bg-slate-50 dark:bg-[#070D18] border-slate-200 dark:border-[#1E3250] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center space-x-2 font-bold">
                      <Clock className="w-4 h-4" />
                      <span>
                        {warn === 'expired'
                          ? 'TIME EXPIRED — Submitting saved answers...'
                          : warn === 'critical_1m'
                          ? 'CRITICAL: Less than 1 minute remaining!'
                          : warn === 'warning_5m'
                          ? 'Warning: 5 minutes or less remaining'
                          : `Time Remaining (${assessment.time_limit_minutes} min limit)`}
                      </span>
                    </div>
                    <div className="text-base font-extrabold tracking-wider">
                      {formatCountdown(remainingSeconds)}
                    </div>
                  </div>
                );
              })()}

              {assessment.proctoring_required && (
                /* Active Proctoring Status Bar */
                <div className="p-4 rounded-2xl bg-[#070D18] border border-[#1E3250] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center space-x-3">
                    <div className="w-28 aspect-video rounded-lg overflow-hidden bg-slate-950 border border-slate-800 shrink-0">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full h-full object-cover transform -scale-x-100"
                      />
                    </div>
                    <div className="space-y-1 text-xs font-mono">
                      <div className="flex items-center space-x-2 text-emerald-400 font-bold">
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        <span>PROCTORING ACTIVE (LOCAL ONLY)</span>
                      </div>
                      <div className="text-slate-300">
                        {cameraStatus === 'CAMERA_INTERRUPTED' ? (
                          <span className="text-rose-400 font-bold">Camera Interrupted — Reconnect or contact instructor</span>
                        ) : faceCount === 1 ? (
                          <span className="text-emerald-300">Face Visible (1)</span>
                        ) : faceCount > 1 ? (
                          <span className="text-amber-400 font-bold">Multiple Faces Detected ({faceCount})</span>
                        ) : (
                          <span className="text-amber-400 font-bold">Face Not Visible</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Recorded monitoring events this attempt: {localEvents.length}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAbandonAttempt}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-mono font-bold flex items-center space-x-1.5 hover:bg-rose-500/20"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Cancel & Stop Camera</span>
                  </button>
                </div>
              )}

              <div className="space-y-4">
                {activeQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] space-y-2.5"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {idx + 1}. {q.question_text}
                    </div>
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => (
                        <label
                          key={optIdx}
                          className={`flex items-center space-x-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            answers[q.id] === optIdx
                              ? 'border-[#0EA5E9] bg-[#0EA5E9]/10 text-slate-900 dark:text-white font-semibold'
                              : 'border-slate-200 dark:border-[#1E3250] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`fa_q_${q.id}`}
                            checked={answers[q.id] === optIdx}
                            onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleRequestSubmit}
                  disabled={submitting || isExpired}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] text-white font-mono font-bold text-xs flex items-center space-x-2 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Submitting...' : isExpired ? 'Time Expired' : 'Submit Final Assessment'}</span>
                </button>
              </div>

              {showConfirmModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
                  <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] p-6 space-y-4 shadow-2xl">
                    <div className="flex items-center space-x-2.5 text-slate-900 dark:text-white font-bold text-sm">
                      <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                      <span>Confirm Final Assessment Submission</span>
                    </div>
                    {(() => {
                      const unansweredCount = activeQuestions.filter((q) => answers[q.id] === undefined).length;
                      return (
                        <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          <p>
                            Your answers will be submitted for grading and cannot be edited afterward.
                          </p>
                          <p>
                            {assessment.max_retakes !== null
                              ? `This will consume 1 attempt (${assessment.attempt_count + 1} of ${assessment.max_retakes} allowed attempts).`
                              : 'This attempt will be recorded in your assessment history (unlimited retakes configured).'}
                          </p>
                          {unansweredCount > 0 ? (
                            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 font-semibold">
                              Warning: You have {unansweredCount} unanswered{' '}
                              {unansweredCount === 1 ? 'question' : 'questions'}. Unanswered questions will be marked incorrect.
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-semibold">
                              All {activeQuestions.length} questions answered.
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <div className="flex items-center justify-end space-x-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowConfirmModal(false)}
                        disabled={submitting}
                        className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-mono font-bold"
                      >
                        Review Answers
                      </button>
                      <button
                        type="button"
                        onClick={() => void executeSubmission(false)}
                        disabled={submitting}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] text-white text-xs font-mono font-bold disabled:opacity-50"
                      >
                        {submitting ? 'Submitting...' : 'Confirm & Submit'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Student's Own Assessment Monitoring Summary */}
      {mySummary && mySummary.attempts.length > 0 && (
        <div className="p-5 rounded-3xl bg-white dark:bg-[#0C1527] border border-slate-200 dark:border-[#1E3250] space-y-3 text-xs">
          <div className="font-bold text-slate-900 dark:text-white flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-[#0EA5E9]" />
            <span>Your Assessment Monitoring Summary</span>
          </div>
          <div className="space-y-2">
            {mySummary.attempts.map((att) => (
              <div
                key={att.attempt_id}
                className="p-3 rounded-xl bg-slate-50 dark:bg-[#070D18] border border-slate-200 dark:border-[#1E3250] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="font-mono">
                  Attempt #{att.attempt_id} • Status: <strong className="uppercase">{att.status}</strong>
                  {att.score_percentage !== null && att.score_percentage !== undefined && (
                    <> • Score: <strong>{att.score_percentage}%</strong></>
                  )}
                </div>
                <div className="font-mono text-slate-500">
                  Events: {att.total_events} • Face Absence: {att.face_absence_duration_seconds}s •{' '}
                  <span className="text-slate-700 dark:text-slate-300">{att.review_label}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
