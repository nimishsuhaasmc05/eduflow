import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Sparkles, Lightbulb, CheckCircle2, XCircle, ArrowRight,
  HelpCircle, X, BookOpen, Compass, Rocket,
  Smile, Meh, Flame
} from 'lucide-react';
import { quizApi, adaptiveApi } from '../../services/api';
import {
  AdaptiveCheckinQuestion,
  AdaptiveCheckinCompleteResponse,
  AdaptiveSupportContent,
} from '../../types';
import { quizPrefetchService, computeClientQuestionHash } from '../../services/quizPrefetchService';
import { closedLoopController } from '../../services/closedLoopController';
import { useDialogA11y } from '../common/Modal';
import {
  getQuizHumorFeedback,
  getQuizHumorSetting,
  setQuizHumorSetting,
  QuizHumorFeedback,
  QuizHumorMode
} from '../../utils/quizFeedback';

export interface EngagingElement {
  type?: 'fun_fact' | 'surprising_application' | 'mini_riddle' | string;
  title: string;
  content: string;
}

export interface QuizQuestionItem {
  id?: string;
  question: string;
  options: string[];
  correct_answer: number;
  explanation: string;
  engaging_element?: EngagingElement;
  timestamp_reference?: string;
  timestamp_seconds?: number;
}

export interface AITutorSupportContext {
  actionId?: string;
  actionLabel?: string;
  supportContent?: AdaptiveSupportContent | null;
  playbackPositionSeconds?: number;
}

export interface AdaptiveQuizModalProps {
  courseId?: number;
  moduleId?: number;
  topic?: string;
  onClose: () => void;
  onNavigateToTopic?: (topic: string, timestampSeconds?: number) => void;
  onOpenAITutor?: (topic: string, supportContext?: AITutorSupportContext) => void;
  checkinSessionId?: string;
  checkinQuestions?: AdaptiveCheckinQuestion[];
  onCheckinCompleted?: () => void;
  playbackPositionSeconds?: number;
}

const SUPPORT_ACTION_PILLS = [
  { id: 'show_example', label: 'Show Example' },
  { id: 'explain_differently', label: 'Explain Differently' },
  { id: 'break_into_steps', label: 'Break Into Steps' },
  { id: 'summarize', label: 'Summarize' },
  { id: 'practice_question', label: 'Practice Question' },
] as const;

const formatSupportTimestamp = (seconds?: number | null): string => {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export const AdaptiveQuizModal: React.FC<AdaptiveQuizModalProps> = ({
  courseId = 1,
  moduleId = 1,
  topic = 'Algorithms and Data Structures',
  onClose,
  onNavigateToTopic,
  onOpenAITutor,
  checkinSessionId,
  checkinQuestions,
  onCheckinCompleted,
  playbackPositionSeconds,
}) => {
  // Isolated 3-question optional adaptive check-in mode
  const [checkinIdx, setCheckinIdx] = useState<number>(0);
  const [checkinAnswers, setCheckinAnswers] = useState<Record<number, number | null>>({});
  const [checkinSubmitting, setCheckinSubmitting] = useState<boolean>(false);
  const [checkinResult, setCheckinResult] = useState<AdaptiveCheckinCompleteResponse | null>(null);
  const [checkinError, setCheckinError] = useState<string | null>(null);
  const [supportContent, setSupportContent] = useState<AdaptiveSupportContent | null>(null);
  const [supportLoading, setSupportLoading] = useState<boolean>(false);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [activeSupportActionId, setActiveSupportActionId] = useState<string | null>(null);
  const [practiceSelectedOption, setPracticeSelectedOption] = useState<number | null>(null);
  const [outcomeRecorded, setOutcomeRecorded] = useState<'completed' | 'dismissed' | null>(null);
  const [outcomeBusy, setOutcomeBusy] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<QuizQuestionItem | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [xpAwarded, setXpAwarded] = useState<boolean>(false);
  const [humorFeedback, setHumorFeedback] = useState<QuizHumorFeedback | null>(null);
  const [humorMode, setHumorMode] = useState<QuizHumorMode>(getQuizHumorSetting());
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();

  useDialogA11y({
    isOpen: true,
    onClose: () => {
      if (checkinSessionId) {
        if (onCheckinCompleted) onCheckinCompleted();
        onClose();
      } else {
        if (!isSubmitted) {
          closedLoopController.reportInterventionOutcome({ dismissed: true });
        }
        closedLoopController.resetInterventionCooldown();
        onClose();
      }
    },
    containerRef: dialogRef,
  });

  const cycleHumorMode = () => {
    const nextMode: QuizHumorMode =
      humorMode === 'enabled' ? 'reduced' : humorMode === 'reduced' ? 'disabled' : 'enabled';
    setQuizHumorSetting(nextMode);
    setHumorMode(nextMode);
  };

  const seenStorageKey = `eduflow_seen_quiz_questions_c${courseId}_m${moduleId}`;

  const getSeenHashes = (): string[] => {
    try {
      const stored = localStorage.getItem(seenStorageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return quizPrefetchService.getSeenQuestionIds(courseId, moduleId);
  };

  const markHashSeen = (hash: string) => {
    try {
      const current = getSeenHashes();
      if (!current.includes(hash)) {
        current.push(hash);
        localStorage.setItem(seenStorageKey, JSON.stringify(current));
        quizPrefetchService.markQuestionsAsSeen(courseId, moduleId, [hash]);
      }
    } catch {}
  };

  // Load 1 short, easy question with engaging element (formal micro-quiz mode only)
  useEffect(() => {
    if (checkinSessionId) {
      setLoading(false);
      return;
    }
    let isMounted = true;
    closedLoopController.setLifecycleState('DISPLAYED');

    const loadQuestion = async () => {
      setLoading(true);
      setError(null);
      const seen = getSeenHashes();

      // 1. Check prefetch cache first — strictly select UNSEEN candidate only
      const cached = quizPrefetchService.getCachedQuiz(courseId, moduleId, topic);
      if (cached && Array.isArray(cached.questions) && cached.questions.length > 0) {
        const candidate = cached.questions.find((q) => {
          const hash = String(q.id || q.question_hash || computeClientQuestionHash(q.question, topic));
          return !seen.includes(hash);
        });

        if (candidate && isMounted) {
          const qHash = String(candidate.id || candidate.question_hash || computeClientQuestionHash(candidate.question, topic));
          const cIdx = typeof candidate.correct_answer === 'number'
            ? candidate.correct_answer
            : (typeof candidate.correct_index === 'number'
              ? candidate.correct_index
              : (typeof candidate.correct_option_index === 'number'
                ? candidate.correct_option_index
                : (typeof candidate.correct === 'number' ? candidate.correct : 0)));
          candidate.id = qHash;
          candidate.correct_answer = cIdx;
          setQuestion(candidate);
          setLoading(false);
          return;
        }
      }

      // 2. Fetch fresh question from backend with excluded hashes
      try {
        const res = await quizApi.generate({
          course_id: courseId,
          module_id: moduleId,
          topic: topic,
          num_questions: 1,
          exclude_question_ids: seen,
        });

        if (isMounted && res && Array.isArray(res.questions) && res.questions.length > 0) {
          // Find question not in seen list, or first available if pool is fresh
          const q = res.questions.find((item: any) => {
            const h = String(item.id || item.question_hash || computeClientQuestionHash(item.question, topic));
            return !seen.includes(h);
          }) || res.questions[0];

          const qHash = String(q.id || q.question_hash || computeClientQuestionHash(q.question, topic));
          const cIdx = typeof q.correct_answer === 'number'
            ? q.correct_answer
            : (typeof q.correct_index === 'number'
              ? q.correct_index
              : (typeof q.correct_option_index === 'number'
                ? q.correct_option_index
                : (typeof q.correct === 'number' ? q.correct : 0)));

          q.id = qHash;
          q.correct_answer = cIdx;
          if (res.quiz_id) {
            (q as any).quiz_id = res.quiz_id;
          }
          setQuestion(q);
          setLoading(false);
          return;
        }
      } catch (err) {
        console.warn('[AdaptiveQuiz] API error, using contextual fallback question:', err);
      }

      // 3. Fallback question if network failed
      if (isMounted) {
        const fallbackQ: QuizQuestionItem = {
          id: computeClientQuestionHash(`What is the primary goal of ${topic}?`, topic),
          question: `In the context of ${topic}, what is the main goal of designing an efficient solution?`,
          options: [
            'Minimizing time and memory complexity for better performance',
            'Using the longest possible code syntax',
            'Running code without checking edge cases',
            'Printing logs after every single operation',
          ],
          correct_answer: 0,
          explanation: 'Efficiency in algorithms is primarily evaluated by time and space complexity, allowing solutions to scale seamlessly.',
          engaging_element: {
            type: 'surprising_application',
            title: '⚡ Real-World Impact',
            content: 'Modern search engines use optimized binary search trees to query billions of web pages in less than 50 milliseconds!',
          },
        };
        setQuestion(fallbackQ);
        setLoading(false);
      }
    };

    loadQuestion();
    return () => {
      isMounted = false;
    };
  }, [courseId, moduleId, topic, checkinSessionId]);

  const loadSupportContent = async (actionId: string) => {
    if (!checkinSessionId) return;
    setActiveSupportActionId(actionId);
    setSupportLoading(true);
    setSupportError(null);
    setPracticeSelectedOption(null);
    try {
      const res = await adaptiveApi.getSupportContent(checkinSessionId, actionId, playbackPositionSeconds);
      setSupportContent(res);
    } catch (err: any) {
      setSupportError(
        err?.response?.data?.detail ||
          'Unable to load tailored lesson support right now. You can retry or continue in AI Tutor.'
      );
    } finally {
      setSupportLoading(false);
    }
  };

  useEffect(() => {
    const recommendedAction = checkinResult?.recommended_next_action;
    if (!checkinSessionId || !recommendedAction || recommendedAction === 'continue_lesson') {
      return;
    }
    loadSupportContent(recommendedAction);
  }, [checkinSessionId, checkinResult?.session_id, checkinResult?.recommended_next_action]);

  if (checkinSessionId) {
    const qs = checkinQuestions || [];
    const total = qs.length;
    const currentQ = qs[checkinIdx];
    const allHandled = total > 0 && qs.every((_, idx) => checkinAnswers[idx] !== undefined);

    const handleSubmitCheckin = async () => {
      if (checkinSubmitting) return;
      setCheckinSubmitting(true);
      setCheckinError(null);
      try {
        const ordered = qs.map((_, idx) => (checkinAnswers[idx] !== undefined ? checkinAnswers[idx] : null));
        const res = await adaptiveApi.completeCheckin(checkinSessionId, ordered);
        setCheckinResult(res);
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 409) {
          setCheckinError('This check-in session has expired or was already completed.');
        } else {
          setCheckinError(err?.response?.data?.detail || 'Unable to submit check-in. You can safely resume your video.');
        }
      } finally {
        setCheckinSubmitting(false);
      }
    };

    const handleSkipQuestion = () => {
      setCheckinAnswers((prev) => ({ ...prev, [checkinIdx]: null }));
      if (checkinIdx < total - 1) {
        setCheckinIdx((i) => Math.min(total - 1, i + 1));
      }
    };

    const handleFinishAndResume = () => {
      if (onCheckinCompleted) onCheckinCompleted();
      onClose();
    };

    const showSupportWorkspace = Boolean(
      checkinResult?.recommended_next_action && checkinResult.recommended_next_action !== 'continue_lesson'
    );
    const resolvedActionId =
      activeSupportActionId ||
      supportContent?.action_id ||
      checkinResult?.recommended_next_action ||
      'explain_differently';
    const jumpBackTimestampSeconds =
      supportContent?.jump_back_timestamp_seconds ??
      checkinResult?.next_action_details?.jump_back_timestamp_seconds ??
      null;

    const handleMarkSupportComplete = async () => {
      if (!checkinSessionId || outcomeBusy || outcomeRecorded === 'completed') return;
      setOutcomeBusy(true);
      try {
        await adaptiveApi.recordActionOutcome(checkinSessionId, resolvedActionId, 'completed');
        setOutcomeRecorded('completed');
      } catch {
        // Non-blocking: still allow student to continue without penalty
        setOutcomeRecorded('completed');
      } finally {
        setOutcomeBusy(false);
      }
    };

    const handleDismissOrResume = async () => {
      if (showSupportWorkspace && checkinSessionId && outcomeRecorded !== 'completed' && outcomeRecorded !== 'dismissed') {
        try {
          await adaptiveApi.recordActionOutcome(checkinSessionId, resolvedActionId, 'dismissed');
          setOutcomeRecorded('dismissed');
        } catch {
          // Non-blocking
        }
      }
      handleFinishAndResume();
    };

    const checkinModal = (
      <motion.div
        initial={prefersReduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: prefersReduced ? 0 : 0.18 }}
        className="fixed inset-0 z-[100] bg-[#121413]/80 backdrop-blur-sm flex items-center justify-center p-4 font-sans overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleFinishAndResume();
        }}
      >
        <motion.div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="adaptive-checkin-modal-title"
          tabIndex={-1}
          initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-xl rounded-3xl bg-[#1C1F1D] border border-[#2C312E] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-[#F4EBDD]/5 overflow-hidden text-[#FAF6EE] outline-none"
        >
          <div className="p-4 sm:p-5 border-b border-[#2C312E] flex items-center justify-between bg-[#242825]">
            <div className="min-w-0">
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#E6A65D]">
                Optional Adaptive Check-In
              </div>
              <h3 id="adaptive-checkin-modal-title" className="font-display text-sm sm:text-base font-extrabold text-[#FAF6EE] truncate max-w-md">{topic}</h3>
            </div>
            <button
              type="button"
              onClick={handleFinishAndResume}
              className="p-1.5 rounded-xl text-[#A39B8E] hover:text-[#FAF6EE] hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A65D]/50"
              aria-label="Close check-in"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            {checkinError ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/60 text-rose-300 text-xs leading-relaxed">
                  {checkinError}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleFinishAndResume}
                    className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold transition-colors interactive-btn"
                  >
                    Resume Video
                  </button>
                </div>
              </div>
            ) : total === 0 ? (
              <div className="space-y-4 text-center py-4">
                <p className="text-xs text-[#F4EBDD]/85">No check-in questions are available for this lesson right now.</p>
                <button
                  type="button"
                  onClick={handleFinishAndResume}
                  className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold transition-colors interactive-btn"
                >
                  Resume Video
                </button>
              </div>
            ) : checkinResult ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-700/50 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono font-bold text-emerald-300 uppercase">Check-In Complete</div>
                    <p className="text-sm font-bold text-white mt-0.5">
                      {checkinResult.score_percentage !== null && checkinResult.score_percentage !== undefined
                        ? `Understanding check: ${checkinResult.correct_count} of ${checkinResult.graded_count ?? 1} answered (${checkinResult.score_percentage}%)`
                        : 'Check-in recorded — skipped questions carry no penalty.'}
                    </p>
                    <p className="text-[11px] text-[#A39B8E] mt-1">
                      Optional check-in only — formal grades and course mastery are unaffected.
                    </p>
                  </div>
                  <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
                </div>

                {checkinResult.next_action_details && (
                  <div className="p-3.5 rounded-xl bg-[#242825] border border-[#E6A65D]/40 space-y-1">
                    <div className="text-[11px] font-mono font-bold uppercase text-[#E6A65D]">
                      Recommended Next Step: {checkinResult.next_action_details.label}
                    </div>
                    <p className="text-xs text-[#F4EBDD]/90">{checkinResult.next_action_details.guidance}</p>
                  </div>
                )}

                {showSupportWorkspace && (
                  <div
                    data-testid="recommended-support-workspace"
                    className="p-4 rounded-xl bg-[#242825] border border-[#E6A65D]/40 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#E6A65D]">
                          Recommended Support Workspace
                        </div>
                        <p className="text-[11px] text-[#A39B8E]">
                          Switch support mode anytime — all practice here is ungraded.
                        </p>
                      </div>
                      {outcomeRecorded === 'completed' && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold">
                          Support Completed
                        </span>
                      )}
                    </div>

                    {/* Quick action switcher pills */}
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Support mode switcher">
                      {SUPPORT_ACTION_PILLS.map((pill) => {
                        const isActive = resolvedActionId === pill.id;
                        return (
                          <button
                            key={pill.id}
                            type="button"
                            disabled={supportLoading}
                            onClick={() => loadSupportContent(pill.id)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-all disabled:opacity-50 ${
                              isActive
                                ? 'bg-[#E76F45] border-[#E76F45] text-white'
                                : 'bg-[#1C1F1D] border-[#2C312E] text-[#F4EBDD]/85 hover:border-[#E6A65D]/60 hover:text-white'
                            }`}
                          >
                            {pill.label}
                          </button>
                        );
                      })}
                    </div>

                    {supportLoading ? (
                      <div className="py-6 flex flex-col items-center justify-center space-y-2">
                        <div className="w-6 h-6 rounded-full border-2 border-[#E6A65D] border-t-transparent animate-spin" />
                        <p className="text-xs text-[#A39B8E] font-mono">Loading lesson-grounded support...</p>
                      </div>
                    ) : supportError ? (
                      <div className="p-3 rounded-xl bg-[#1C1F1D] border border-amber-500/40 space-y-2">
                        <p className="text-xs text-amber-200">{supportError}</p>
                        <button
                          type="button"
                          onClick={() => loadSupportContent(resolvedActionId)}
                          className="px-3 py-1 rounded-lg bg-[#E76F45] hover:bg-[#D45B32] text-white text-[11px] font-bold"
                        >
                          Retry Support
                        </button>
                      </div>
                    ) : supportContent ? (
                      <div className="space-y-3">
                        {/* Section 1: Grounded in Lesson Transcript */}
                        <div className="p-3 rounded-xl bg-[#1C1F1D] border border-[#2C312E] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#E6A65D] flex items-center gap-1.5">
                              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                              Grounded in Lesson Transcript
                            </span>
                            <span className="text-[10px] font-mono text-[#A39B8E]">
                              {supportContent.transcript_grounded.grounding_mode}
                            </span>
                          </div>

                          {supportContent.transcript_grounded.has_grounded_content &&
                          supportContent.transcript_grounded.segments_used.length > 0 ? (
                            <div className="space-y-2">
                              {supportContent.transcript_grounded.segments_used.map((seg, idx) => {
                                const startLabel = formatSupportTimestamp(seg.start_seconds);
                                const endLabel = formatSupportTimestamp(seg.end_seconds);
                                const timeLabel =
                                  startLabel && endLabel
                                    ? `${startLabel} – ${endLabel}`
                                    : startLabel || '';
                                return (
                                  <div
                                    key={idx}
                                    className="p-2.5 rounded-lg bg-[#242825] border border-[#2C312E] space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#FAF6EE]">
                                      <span>{seg.title}</span>
                                      {timeLabel && (
                                        <span className="font-mono text-[10px] text-[#E6A65D] shrink-0">
                                          {timeLabel}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-[#F4EBDD]/85 italic border-l-2 border-[#E6A65D]/60 pl-2">
                                      &ldquo;{seg.source_evidence}&rdquo;
                                    </p>
                                  </div>
                                );
                              })}
                              {supportContent.transcript_grounded.key_points.length > 0 && (
                                <ul className="list-disc list-inside space-y-0.5 text-[11px] text-[#F4EBDD]/85 pt-1">
                                  {supportContent.transcript_grounded.key_points.map((pt, i) => (
                                    <li key={i}>{pt}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ) : (
                            <p className="text-[11px] text-[#A39B8E]">
                              {supportContent.ai_elaboration.limitation_note ||
                                'No exact transcript segment matched this moment; showing general concept support below.'}
                            </p>
                          )}
                        </div>

                        {/* Section 2: Learning Support Explanation */}
                        <div className="p-3 rounded-xl bg-[#1C1F1D] border border-[#2C312E] space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#F4EBDD] flex items-center gap-1.5">
                              <Lightbulb className="w-3.5 h-3.5 text-[#E76F45]" aria-hidden="true" />
                              Learning Support Explanation
                            </span>
                            <span className="text-[10px] font-mono text-[#A39B8E]">
                              {supportContent.ai_elaboration.used_ai ? 'AI-Assisted' : 'Transcript Summary'}
                            </span>
                          </div>

                          <p className="text-xs text-[#FAF6EE]/95 leading-relaxed whitespace-pre-line">
                            {supportContent.ai_elaboration.content}
                          </p>

                          {supportContent.ai_elaboration.steps &&
                            supportContent.ai_elaboration.steps.length > 0 && (
                              <ol className="space-y-1.5 pl-1">
                                {supportContent.ai_elaboration.steps.map((step, sIdx) => (
                                  <li
                                    key={sIdx}
                                    className="flex items-start gap-2 text-xs text-[#F4EBDD]/90"
                                  >
                                    <span className="w-5 h-5 rounded-full bg-[#E76F45]/20 text-[#E76F45] font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                      {sIdx + 1}
                                    </span>
                                    <span>{step}</span>
                                  </li>
                                ))}
                              </ol>
                            )}

                          {supportContent.ai_elaboration.practice_question && (
                            <div className="p-3 rounded-lg bg-[#242825] border border-[#2C312E] space-y-2">
                              <div className="text-[10px] font-mono font-bold uppercase text-[#E6A65D]">
                                Quick Practice (Ungraded)
                              </div>
                              <p className="text-xs font-semibold text-[#FAF6EE]">
                                {supportContent.ai_elaboration.practice_question.question}
                              </p>
                              <div className="space-y-1.5">
                                {supportContent.ai_elaboration.practice_question.options.map((opt, optIdx) => {
                                  const isPicked = practiceSelectedOption === optIdx;
                                  const isRight =
                                    optIdx === supportContent.ai_elaboration.practice_question?.correct_index;
                                  const showFeedback = practiceSelectedOption !== null;
                                  let btnCls =
                                    'bg-[#1C1F1D] border-[#2C312E] text-[#F4EBDD]/85 hover:border-[#E6A65D]/60';
                                  if (showFeedback) {
                                    if (isRight) {
                                      btnCls = 'bg-emerald-950/50 border-emerald-500/60 text-emerald-200';
                                    } else if (isPicked) {
                                      btnCls = 'bg-amber-950/50 border-amber-500/60 text-amber-200';
                                    } else {
                                      btnCls = 'bg-[#1C1F1D]/60 border-[#2C312E] text-[#A39B8E]';
                                    }
                                  }
                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      onClick={() => setPracticeSelectedOption(optIdx)}
                                      className={`w-full text-left px-3 py-2 rounded-lg border text-[11px] transition-all ${btnCls}`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                              {practiceSelectedOption !== null && (
                                <div className="p-2.5 rounded-lg bg-[#1C1F1D] border border-[#2C312E] text-[11px] text-[#F4EBDD]/90 space-y-1">
                                  <div className="font-bold text-[#E6A65D]">
                                    {practiceSelectedOption ===
                                    supportContent.ai_elaboration.practice_question.correct_index
                                      ? 'Nice! That matches the lesson idea.'
                                      : 'Helpful check — no penalty! Here is the key takeaway:'}
                                  </div>
                                  <p>{supportContent.ai_elaboration.practice_question.explanation}</p>
                                </div>
                              )}
                            </div>
                          )}

                          {supportContent.ai_elaboration.limitation_note &&
                            supportContent.transcript_grounded.has_grounded_content && (
                              <p className="text-[11px] text-[#A39B8E] italic">
                                Note: {supportContent.ai_elaboration.limitation_note}
                              </p>
                            )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                )}

                <div className="space-y-2.5">
                  {checkinResult.feedback.map((item) => (
                    <div key={item.index} className="p-3 rounded-xl bg-[#242825] border border-[#2C312E] space-y-1">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-[#F4EBDD]">Q{item.index + 1}. {item.question}</span>
                        <span
                          className={
                            item.skipped
                              ? 'text-[#A39B8E] shrink-0 ml-2'
                              : item.is_graded === false
                              ? 'text-[#E6A65D] shrink-0 ml-2'
                              : item.is_correct
                              ? 'text-emerald-400 shrink-0 ml-2'
                              : 'text-amber-400 shrink-0 ml-2'
                          }
                        >
                          {item.skipped ? 'Skipped' : item.is_graded === false ? 'Noted' : item.is_correct ? 'Correct' : 'Review'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#F4EBDD]/85">{item.explanation}</p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  {onNavigateToTopic &&
                    jumpBackTimestampSeconds !== null &&
                    jumpBackTimestampSeconds !== undefined && (
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateToTopic(topic, jumpBackTimestampSeconds);
                          handleFinishAndResume();
                        }}
                        className="px-3.5 py-2 rounded-xl border border-[#2C312E] bg-[#242825] text-[#F4EBDD] hover:border-[#E6A65D]/60 text-xs font-bold"
                      >
                        Jump to Lesson Section ({formatSupportTimestamp(jumpBackTimestampSeconds)})
                      </button>
                    )}
                  {showSupportWorkspace && (
                    <button
                      type="button"
                      disabled={outcomeBusy || outcomeRecorded === 'completed'}
                      onClick={handleMarkSupportComplete}
                      className="px-3.5 py-2 rounded-xl border border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/10 text-xs font-bold disabled:opacity-60"
                    >
                      {outcomeRecorded === 'completed' ? 'Support Completed' : 'Mark Support Complete'}
                    </button>
                  )}
                  {onOpenAITutor &&
                    checkinResult.recommended_next_action &&
                    checkinResult.recommended_next_action !== 'continue_lesson' && (
                      <button
                        type="button"
                        onClick={() => {
                          const actionLabel =
                            supportContent?.action_label ||
                            checkinResult.next_action_details?.label ||
                            'clarify this concept';
                          handleFinishAndResume();
                          onOpenAITutor(`${topic} (${actionLabel})`, {
                            actionId: resolvedActionId,
                            actionLabel,
                            supportContent,
                            playbackPositionSeconds,
                          });
                        }}
                        className="px-4 py-2 rounded-xl border border-[#E6A65D]/50 text-[#E6A65D] hover:bg-[#E6A65D]/10 text-xs font-bold"
                      >
                        Continue in AI Tutor
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={handleDismissOrResume}
                    className="px-5 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-white text-xs font-bold"
                  >
                    {showSupportWorkspace ? 'Dismiss / Resume Video' : 'Resume Video'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs font-mono text-[#A39B8E]">
                  <span>Question {checkinIdx + 1} of {total}</span>
                  <span>{Object.keys(checkinAnswers).length}/{total} answered</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#242825] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#E76F45] to-[#E6A65D] transition-all duration-300"
                    style={{ width: `${((checkinIdx + 1) / total) * 100}%` }}
                  />
                </div>

                <p className="text-sm sm:text-base font-semibold text-[#FAF6EE] leading-relaxed">{currentQ?.question}</p>

                <div className="space-y-2.5">
                  {currentQ?.options.map((opt, optIdx) => {
                    const selected = checkinAnswers[checkinIdx] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => setCheckinAnswers((prev) => ({ ...prev, [checkinIdx]: optIdx }))}
                        aria-pressed={selected}
                        className={`w-full text-left p-3.5 rounded-xl border text-xs sm:text-sm transition-all duration-150 flex items-center justify-between gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A65D]/50 ${
                          selected
                            ? 'bg-[#E76F45]/15 border-[#E76F45] text-[#FAF6EE] font-semibold ring-1 ring-[#E76F45]/35 shadow-sm'
                            : 'bg-[#242825] border-[#2C312E] text-[#F4EBDD]/90 hover:bg-[#2B302C] hover:border-[#E6A65D]/55'
                        }`}
                      >
                        <div className="flex items-center space-x-3 min-w-0">
                          <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 transition-colors ${
                            selected
                              ? 'bg-[#E76F45] text-[#FAF6EE]'
                              : 'bg-[#181B19] text-[#A39B8E] border border-[#2C312E] group-hover:text-[#E6A65D]'
                          }`}>
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </div>
                        {selected && <CheckCircle2 className="w-4 h-4 text-[#E6A65D] shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCheckinIdx((i) => Math.max(0, i - 1))}
                    disabled={checkinIdx === 0}
                    className="px-3.5 py-2 rounded-xl border border-[#2C312E] text-xs font-semibold text-[#F4EBDD]/85 hover:text-white disabled:opacity-40 transition-colors"
                  >
                    Previous
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSkipQuestion}
                      className="px-3 py-2 rounded-xl border border-[#2C312E] text-xs font-semibold text-[#A39B8E] hover:text-white transition-colors"
                    >
                      Skip Question
                    </button>
                    {checkinIdx < total - 1 ? (
                      <button
                        type="button"
                        onClick={() => setCheckinIdx((i) => Math.min(total - 1, i + 1))}
                        className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold transition-colors interactive-btn"
                      >
                        Next Question
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSubmitCheckin}
                        disabled={checkinSubmitting || (!allHandled && Object.keys(checkinAnswers).length === 0)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold disabled:opacity-50 transition-colors interactive-btn"
                      >
                        {checkinSubmitting ? 'Submitting...' : 'Submit Check-In'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    );
    return typeof document !== 'undefined' ? createPortal(checkinModal, document.body) : checkinModal;
  }

  const handleSelectOption = (index: number) => {
    if (isSubmitted || !question) return;
    setSelectedOption(index);
    setIsSubmitted(true);

    const isCorrect = index === question.correct_answer;
    setXpAwarded(true);

    const feedback = getQuizHumorFeedback(isCorrect);
    setHumorFeedback(feedback);

    if (question.id) {
      markHashSeen(question.id);
    }

    // Submit attempt to backend to record in DB and update user XP and activity history
    const quizId = (question as any).quiz_id || 1;
    quizApi.submit(quizId, [index]).catch((err) => {
      console.warn('Quiz submission to API note:', err);
    });

    // Report outcome to closed-loop controller
    closedLoopController.reportInterventionOutcome({
      dismissed: false,
      quizScore: isCorrect ? 1.0 : 0.0,
    });
  };

  const handleClose = (dismissed: boolean = true) => {
    if (dismissed && !isSubmitted) {
      closedLoopController.reportInterventionOutcome({ dismissed: true });
    }
    closedLoopController.resetInterventionCooldown();
    onClose();
  };

  const isCorrect = selectedOption !== null && question !== null && selectedOption === question.correct_answer;

  const renderEngagingElement = () => {
    if (!question?.engaging_element) return null;
    const el = question.engaging_element;
    const isRiddle = el.type === 'mini_riddle';
    const isApp = el.type === 'surprising_application';

    return (
      <div className="p-4 rounded-xl bg-[#242825] border border-[#E6A65D]/30 space-y-1.5 shadow-inner">
        <div className="flex items-center space-x-2 text-[#E6A65D] font-bold text-xs uppercase tracking-wider font-mono">
          {isRiddle ? (
            <Compass className="w-4 h-4 text-[#E6A65D]" aria-hidden="true" />
          ) : isApp ? (
            <Rocket className="w-4 h-4 text-[#E76F45]" aria-hidden="true" />
          ) : (
            <Lightbulb className="w-4 h-4 text-[#D9A441]" aria-hidden="true" />
          )}
          <span>{el.title || (isRiddle ? '🧩 Mini-Riddle' : isApp ? '⚡ Surprising Application' : '💡 Fun Fact')}</span>
        </div>
        <p className="text-xs text-[#F4EBDD]/90 leading-relaxed font-sans">
          {el.content}
        </p>
      </div>
    );
  };

  const quizModal = (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: prefersReduced ? 0 : 0.18 }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#121413]/85 backdrop-blur-md overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose(true);
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="adaptive-quiz-modal-title"
        tabIndex={-1}
        initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-[#2C312E] bg-[#1C1F1D] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.88)] ring-1 ring-inset ring-[#F4EBDD]/5 p-6 space-y-5 outline-none"
      >
        {/* Warm Editorial ambient glow */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-[#E6A65D]/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-[#E76F45]/10 rounded-full blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#2C312E] pb-4 relative z-10">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E76F45]/15 border border-[#E76F45]/35 flex items-center justify-center text-[#E6A65D] shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="adaptive-quiz-modal-title" className="text-sm font-bold text-[#FAF6EE] uppercase tracking-wider font-mono">
                  Quick Mindful Check-in
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-[#D9A441]/15 text-[#E6A65D] border border-[#D9A441]/30 text-[10px] font-mono font-bold">
                  +20 XP
                </span>
              </div>
              <p className="text-[11px] text-[#A39B8E] truncate max-w-xs">
                Topic: {topic}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={cycleHumorMode}
              className="px-2.5 py-1.5 rounded-xl bg-[#242825] hover:bg-[#2C312E] text-[#A39B8E] hover:text-[#FAF6EE] transition-colors flex items-center space-x-1.5 text-[11px] font-mono border border-[#2C312E]"
              title={`Quiz Humor: ${humorMode.toUpperCase()} (Click to toggle)`}
            >
              {humorMode === 'disabled' ? (
                <Meh className="w-3.5 h-3.5 text-[#A39B8E]" aria-hidden="true" />
              ) : humorMode === 'reduced' ? (
                <Smile className="w-3.5 h-3.5 text-[#D9A441]" aria-hidden="true" />
              ) : (
                <Smile className="w-3.5 h-3.5 text-[#E6A65D]" aria-hidden="true" />
              )}
              <span className="hidden sm:inline capitalize text-[10px] text-[#F4EBDD]/90">
                Humor: {humorMode}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleClose(true)}
              className="p-1.5 rounded-xl text-[#A39B8E] hover:text-[#FAF6EE] hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A65D]/50"
              title="Skip check-in"
              aria-label="Close mindful check-in modal"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center space-y-3">
            <div className="w-8 h-8 rounded-full border-2 border-[#E76F45] border-t-transparent animate-spin" />
            <p className="text-xs text-[#A39B8E] font-mono">Tailoring check-in question...</p>
          </div>
        ) : question ? (
          <div className="space-y-4 relative z-10">
            {/* Question Text */}
            <div className="p-4 rounded-2xl bg-[#242825] border border-[#2C312E]">
              <h4 className="text-sm sm:text-base font-semibold text-[#FAF6EE] leading-relaxed">
                {question.question}
              </h4>
            </div>

            {/* Multiple Choice Options */}
            <div className="space-y-2.5">
              {question.options.map((option, idx) => {
                const isSelected = selectedOption === idx;
                const isOptionCorrect = idx === question.correct_answer;

                let optStyles =
                  'bg-[#242825] border-[#2C312E] text-[#F4EBDD] hover:bg-[#2B302C] hover:border-[#E6A65D]/60';
                let badgeStyles =
                  'bg-[#181B19] text-[#A39B8E] border border-[#2C312E] group-hover:text-[#E6A65D] group-hover:border-[#E6A65D]/40';

                if (isSubmitted) {
                  if (isOptionCorrect) {
                    optStyles =
                      'bg-emerald-500/15 border-emerald-500/60 text-emerald-200 ring-1 ring-emerald-500/25';
                    badgeStyles = 'bg-emerald-500 text-[#121413] border border-emerald-400';
                  } else if (isSelected) {
                    optStyles =
                      'bg-rose-500/15 border-rose-500/60 text-rose-200 ring-1 ring-rose-500/25';
                    badgeStyles = 'bg-rose-500 text-white border border-rose-400';
                  } else {
                    optStyles = 'bg-[#181B19]/60 border-[#2C312E] text-[#A39B8E] opacity-65';
                    badgeStyles = 'bg-[#181B19] text-[#5C6660] border border-[#2C312E]';
                  }
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isSubmitted}
                    onClick={() => handleSelectOption(idx)}
                    aria-pressed={isSelected}
                    className={`group w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm font-medium transition-all duration-150 interactive-btn flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E6A65D]/50 ${optStyles}`}
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <span className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 transition-colors ${badgeStyles}`}>
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="leading-snug">{option}</span>
                    </div>

                    {isSubmitted && (
                      <div className="shrink-0">
                        {isOptionCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        ) : isSelected ? (
                          <XCircle className="w-4 h-4 text-rose-400" aria-hidden="true" />
                        ) : null}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Answer Feedback & Explanation */}
            {isSubmitted && (
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.2 }}
                className="space-y-3 pt-2"
              >
                {/* Humorous / Witty Post-Answer Feedback Banner */}
                {humorFeedback?.humorLine && (
                  <div className={`p-3.5 rounded-xl border flex items-start space-x-3 ${
                    isCorrect
                      ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
                      : 'bg-[#242825] border-[#D9A441]/40 text-[#F4EBDD]'
                  }`}>
                    <div className="shrink-0 text-xl select-none pt-0.5">
                      {humorFeedback.isStreak ? '🔥' : isCorrect ? '⚡' : '💡'}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center space-x-2">
                        <span className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          isCorrect
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-[#D9A441]/20 text-[#E6A65D] border border-[#D9A441]/35'
                        }`}>
                          {humorFeedback.tag}
                        </span>
                        {humorFeedback.streakCount > 1 && isCorrect && (
                          <span className="text-[10px] font-mono text-[#E6A65D] font-bold flex items-center space-x-1">
                            <Flame className="w-3 h-3 inline text-[#E76F45]" aria-hidden="true" />
                            <span>{humorFeedback.streakCount}x Streak</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm font-medium text-[#F4EBDD] italic leading-relaxed">
                        &ldquo;{humorFeedback.humorLine}&rdquo;
                      </p>
                    </div>
                  </div>
                )}

                {/* Educational Explanation and Correct Answer */}
                <div className={`p-3.5 rounded-xl border space-y-1.5 ${
                  isCorrect
                    ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
                    : 'bg-[#242825] border-[#E76F45]/35 text-[#F4EBDD]'
                }`}>
                  <div className="flex items-center space-x-1.5 font-bold text-xs uppercase font-mono">
                    {isCorrect ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        <span>Spot on! +20 Focus XP Earned</span>
                      </>
                    ) : (
                      <>
                        <HelpCircle className="w-4 h-4 text-[#E6A65D]" aria-hidden="true" />
                        <span className="text-[#E6A65D]">Good attempt! Correct: Option {String.fromCharCode(65 + question.correct_answer)}</span>
                      </>
                    )}
                  </div>
                  {!isCorrect && (
                    <p className="text-xs font-semibold text-emerald-300 font-sans">
                      Correct Answer: {question.options[question.correct_answer]}
                    </p>
                  )}
                  <p className="text-xs text-[#F4EBDD]/85 leading-relaxed font-sans">
                    {question.explanation}
                  </p>
                </div>

                {/* Engaging Element Box */}
                {renderEngagingElement()}
              </motion.div>
            )}

            {/* Bottom Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-[#2C312E]">
              {!isSubmitted ? (
                <button
                  type="button"
                  onClick={() => handleClose(true)}
                  className="text-xs text-[#A39B8E] hover:text-[#FAF6EE] transition-colors"
                >
                  Skip for now
                </button>
              ) : (
                <div className="flex items-center space-x-2">
                  {onOpenAITutor && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClose(false);
                        onOpenAITutor(topic);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-[#E76F45]/15 hover:bg-[#E76F45]/25 text-[#E6A65D] border border-[#E76F45]/35 text-xs font-semibold flex items-center space-x-1.5 transition-all"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#E6A65D]" aria-hidden="true" />
                      <span>Ask AI Tutor</span>
                    </button>
                  )}
                </div>
              )}

              {isSubmitted && (
                <button
                  type="button"
                  onClick={() => handleClose(false)}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#E76F45] to-[#D45B32] hover:opacity-95 text-[#FAF6EE] text-xs font-bold font-mono flex items-center space-x-1.5 transition-all shadow-sm interactive-btn"
                >
                  <span>CONTINUE LEARNING</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="py-6 text-center space-y-3">
            <p className="text-xs text-[#A39B8E]">All questions for this topic have been explored.</p>
            <button
              type="button"
              onClick={() => handleClose(false)}
              className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE] text-xs font-mono font-bold transition-all"
            >
              Resume Lesson
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(quizModal, document.body) : quizModal;
};
