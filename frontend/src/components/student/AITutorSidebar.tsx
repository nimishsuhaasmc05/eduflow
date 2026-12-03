import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useAffective } from '../../context/AffectiveContext';
import { aiTutorApi, videoApi, explainerApi, adaptiveApi } from '../../services/api';
import { Course, Module, AITutorMessage, VideoExplainerItem } from '../../types';
import { getVideoType, extractYouTubeVideoId } from '../../utils/video';
import {
  Bot, Send, Sparkles, Lightbulb, User,
  HelpCircle, Clock, ChevronDown,
  ChevronUp, RotateCcw, Compass, CornerDownRight
} from 'lucide-react';

interface AITutorSidebarProps {
  course?: Course;
  module?: Module;
  currentTimestamp?: number;
  onTimestampSeek?: (seconds: number) => void;
}

export const AITutorSidebar: React.FC<AITutorSidebarProps> = ({
  course,
  module,
  currentTimestamp = 0,
  onTimestampSeek
}) => {
  const { metrics } = useAffective();
  const prefersReduced = useReducedMotion();
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<'explainer' | 'tutor' | 'socratic'>('explainer');
  const [messages, setMessages] = useState<AITutorMessage[]>([]);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, string>>({});

  const handleFeedback = (msgId: string, feedbackType: 'understood' | 'confused' | 'need_example') => {
    setFeedbackSent(prev => ({ ...prev, [msgId]: feedbackType }));
    adaptiveApi.sendComprehensionFeedback({
      course_id: course?.id,
      module_id: module?.id,
      timestamp_seconds: currentTimestamp,
      feedback_type: feedbackType,
      concept: module?.title || "Lesson"
    }).catch(() => {});
  };
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [inputQuery, setInputQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [knowledgeTopic, setKnowledgeTopic] = useState<string>(module?.title || 'Introduction to Algorithms');
  const [knowledgeStatus, setKnowledgeStatus] = useState<'READY' | 'ANALYZING' | 'FAILED'>('READY');
  const isSendingRef = useRef<boolean>(false);

  // Explainer-specific state
  const [explainerHistory, setExplainerHistory] = useState<VideoExplainerItem[]>([]);
  const [lockedTimestamp, setLockedTimestamp] = useState<number | null>(null);
  const [isEditingTimestamp, setIsEditingTimestamp] = useState<boolean>(false);
  const [manualTimestampInput, setManualTimestampInput] = useState<string>('');
  const [pendingAutoSend, setPendingAutoSend] = useState<{ prompt: string; nonce: number } | null>(null);

  const videoType = getVideoType(module?.video_url);
  const videoId = extractYouTubeVideoId(module?.video_url);

  const formatTimestamp = (sec: number) => {
    const total = Math.floor(Math.max(0, sec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const parseTimestampInput = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) return Math.max(0, parseInt(trimmed, 10));
    const parts = trimmed.split(':').map((p) => Number(p));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  };

  const activeTimestampSeconds = lockedTimestamp !== null ? lockedTimestamp : currentTimestamp;
  const activeTimestampLabel = formatTimestamp(activeTimestampSeconds);

  // Synchronize active topic & reset chat when module changes
  useEffect(() => {
    let isMounted = true;
    const currentModuleTitle = module?.title || 'Introduction to Algorithms';
    setKnowledgeTopic(currentModuleTitle);
    setLockedTimestamp(null);

    if (module?.id) {
      setKnowledgeStatus('ANALYZING');
      videoApi.getModuleKnowledge(module.id)
        .then((res) => {
          if (isMounted && res) {
            setKnowledgeTopic(res.topic || currentModuleTitle);
            setKnowledgeStatus('READY');
          }
        })
        .catch(() => {
          if (isMounted) {
            setKnowledgeTopic(currentModuleTitle);
            setKnowledgeStatus('READY');
          }
        });

      // Load past in-video question history for this module
      explainerApi.getHistory(module.id)
        .then((items) => {
          if (isMounted && items && items.length > 0) {
            setExplainerHistory(items);
          }
        })
        .catch(() => {});
    } else {
      setKnowledgeTopic(currentModuleTitle);
      setKnowledgeStatus('READY');
    }

    const initialGreeting: AITutorMessage = {
      id: `msg-init-${module?.id || Date.now()}`,
      sender: 'ai',
      text: `Hi! I'm your In-Video AI Explainer powered by Gemini. Pause the video at any confusing moment or type a question below—I'll explain what the teacher is teaching right at that second.`,
      simplified_explanation: `Ask any question while watching ${currentModuleTitle} to get instant timestamp-grounded explanations.`,
      analogies: [`Think of me as a study partner sitting next to you with the instructor's lecture notes open.`],
      timestamp: 'Just now',
      grounding_type: 'VIDEO_GROUNDED'
    };
    setMessages([initialGreeting]);

    return () => {
      isMounted = false;
    };
  }, [module?.id, module?.title]);

  // Listen for open explainer window event from video player or adaptive check-in
  useEffect(() => {
    const handleOpenExplainer = (e: any) => {
      setIsCollapsed(false);
      setActiveTab('explainer');
      if (e?.detail?.timestamp !== undefined) {
        setLockedTimestamp(e.detail.timestamp);
      }
      if (e?.detail?.prompt) {
        setInputQuery(e.detail.prompt);
        if (e?.detail?.autoSend) {
          setPendingAutoSend({ prompt: e.detail.prompt, nonce: Date.now() });
        }
      }
    };
    window.addEventListener('eduflow:open-explainer', handleOpenExplainer);
    window.addEventListener('eduflow:open_explainer', handleOpenExplainer);
    return () => {
      window.removeEventListener('eduflow:open-explainer', handleOpenExplainer);
      window.removeEventListener('eduflow:open_explainer', handleOpenExplainer);
    };
  }, []);

  const handleSend = async (e?: React.FormEvent, overrideText?: string) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const userText = (overrideText || inputQuery).trim();
    if (!userText || loading || isSendingRef.current) return;

    isSendingRef.current = true;
    setInputQuery('');
    setLoading(true);

    const clientMsgId = `usr-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const userMsg: AITutorMessage = {
      id: clientMsgId,
      sender: 'user',
      text: userText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestamp_seconds: activeTimestampSeconds,
      timestamp_reference: activeTimestampLabel
    };

    setMessages((prev) => [...prev, userMsg]);

    try {
      if (activeTab === 'explainer') {
        // Use In-Video AI Explainer endpoint grounded in exact timestamp
        const res = await explainerApi.ask({
          course_id: course?.id || 1,
          module_id: module?.id,
          video_url: module?.video_url,
          timestamp_seconds: activeTimestampSeconds,
          question: userText
        });

        const aiMsg: AITutorMessage = {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          text: res.answer,
          simplified_explanation: res.simplified_explanation,
          analogies: res.analogies,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          grounding_type: (res as any).grounding_type || (res.grounded_transcript_segment ? 'VIDEO_GROUNDED' : 'COURSE_GROUNDED'),
          timestamp_reference: res.timestamp_label || activeTimestampLabel,
          timestamp_seconds: res.timestamp_seconds,
          suggested_followups: res.suggested_followups,
          relevant_section_title: res.relevant_section_title,
          jump_back_label: res.jump_back_label,
          jump_back_timestamp_seconds: res.jump_back_timestamp_seconds,
          grounded_transcript_segment: res.grounded_transcript_segment
        } as any;

        setMessages((prev) => [...prev, aiMsg]);
        setExplainerHistory((prev) => [res, ...prev]);
        setLockedTimestamp(null); // Release lock after answer
      } else {
        // Standard Socratic Tutor Query
        const activeTopic = module?.title || knowledgeTopic || 'Introduction to Algorithms';
        const res = await aiTutorApi.query({
          course_id: course?.id || 1,
          module_id: module?.id,
          query: userText,
          question: userText,
          mode: activeTab,
          student_affective_state: metrics.primary_state,
          affective_state: metrics.primary_state,
          course_title: course?.title || 'Algorithms and Data Structures',
          module_title: module?.title || activeTopic,
          video_title: module?.title || activeTopic,
          video_topic: activeTopic,
          module_description: module?.description,
          video_url: module?.video_url,
          video_type: videoType,
          video_id: videoId || undefined,
          transcript: module?.transcript,
          current_timestamp: activeTimestampSeconds,
          recent_messages: messages.slice(-4).map((m) => ({
            sender: m.sender,
            text: m.text
          }))
        });

        let cleanText = res.answer || res.text || res.explanation || '';
        let cleanSimplified = res.simplified_explanation;
        let cleanAnalogies = res.analogies;
        let cleanMermaid = res.visual_diagram_mermaid;

        const aiMsg: AITutorMessage = {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          text: cleanText,
          simplified_explanation: cleanSimplified,
          analogies: cleanAnalogies,
          mermaid_diagram: cleanMermaid,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          grounding_type: res.grounding_type || 'VIDEO_GROUNDED',
          timestamp_reference: res.timestamp_reference,
          timestamp_seconds: res.timestamp_seconds
        };

        setMessages((prev) => [...prev, aiMsg]);
        setLockedTimestamp(null);
      }
    } catch (err: any) {
      console.error("AI Explainer/Tutor API error:", err);
      const errorAiMsg: AITutorMessage = {
        id: `ai-err-${Date.now()}`,
        sender: 'ai',
        text: 'AI Explainer is temporarily unable to answer. Please check your connection or retry.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        grounding_type: 'UNGROUNDED'
      };
      setMessages((prev) => [...prev, errorAiMsg]);
    } finally {
      isSendingRef.current = false;
      setLoading(false);
    }
  };

  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;

  useEffect(() => {
    if (!pendingAutoSend) return;
    const { prompt } = pendingAutoSend;
    setPendingAutoSend(null);
    if (prompt.trim()) {
      handleSendRef.current(undefined, prompt);
    }
  }, [pendingAutoSend]);

  const handleQuickPrompt = (promptText: string) => {
    if (loading || isSendingRef.current) return;
    handleSend(undefined, promptText);
  };

  useEffect(() => {
    if (messages.length > 1) {
      messagesEndRef.current?.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'nearest' });
    }
  }, [messages.length, loading, prefersReduced]);

  const modeMeta =
    activeTab === 'explainer'
      ? {
          title: 'In-Video AI Explainer',
          subtitle: 'Grounded at active playback timestamp',
          assistantLabel: 'AI Explainer',
        }
      : activeTab === 'tutor'
      ? {
          title: 'AI Concept Tutor',
          subtitle: 'Direct explanations, examples & analogies',
          assistantLabel: 'AI Tutor',
        }
      : {
          title: 'AI Socratic Tutor',
          subtitle: 'Guided prompts to sharpen reasoning',
          assistantLabel: 'Socratic Tutor',
        };

  return (
    <div className={`rounded-2xl border border-[#2C312E] flex flex-col transition-all duration-300 ease-in-out bg-[#1C1F1D] shadow-[0_18px_42px_-18px_rgba(0,0,0,0.85)] ${
      isCollapsed ? 'h-16 overflow-hidden' : 'h-[640px] lg:h-[670px]'
    }`}>
      {/* Header with Smooth Collapse Toggle */}
      <div className="p-3.5 border-b border-[#2C312E] flex flex-wrap items-center justify-between gap-2 bg-[#242825] rounded-t-2xl">
        <div className="flex items-center space-x-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#E76F45]/15 border border-[#E76F45]/35 flex items-center justify-center text-[#E6A65D] shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-xs font-extrabold text-[#FAF6EE] tracking-wide truncate">
              {modeMeta.title}
            </h3>
            <p className="text-[10px] text-[#A39B8E] truncate">{modeMeta.subtitle}</p>
          </div>
        </div>
        <div className="flex items-center space-x-1.5 shrink-0">
          {/* 3-Way Mode Selector Toggle */}
          <div
            role="tablist"
            aria-label="AI assistant mode"
            className="flex rounded-xl bg-[#121413] p-0.5 border border-[#2C312E] text-[10px]"
          >
            {(
              [
                { id: 'explainer', label: 'Explainer' },
                { id: 'tutor', label: 'Tutor' },
                { id: 'socratic', label: 'Socratic' },
              ] as const
            ).map((modeOption) => {
              const selected = activeTab === modeOption.id;
              return (
                <button
                  key={modeOption.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(modeOption.id)}
                  className={`px-2.5 py-1 rounded-lg font-mono font-bold transition-all ${
                    selected
                      ? 'bg-[#E76F45] text-[#FAF6EE] shadow-sm'
                      : 'text-[#A39B8E] hover:text-[#FAF6EE]'
                  }`}
                >
                  {modeOption.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1.5 rounded-lg text-[#A39B8E] hover:text-[#FAF6EE] hover:bg-white/10 transition-colors"
            title={isCollapsed ? "Expand AI Explainer" : "Collapse AI Explainer"}
            aria-label={isCollapsed ? "Expand AI assistant" : "Collapse AI assistant"}
          >
            {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Timestamp Synchronization Bar */}
      <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-[#181B19] border border-[#E6A65D]/25 flex items-center justify-between gap-2 text-[11px] shadow-sm">
        <div className="flex items-center space-x-2 truncate">
          <Clock className="w-3.5 h-3.5 text-[#E6A65D] shrink-0" aria-hidden="true" />
          <span className="text-[#A39B8E] font-medium text-[10px]">Timestamp:</span>
          {isEditingTimestamp ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseTimestampInput(manualTimestampInput);
                if (parsed !== null) {
                  setLockedTimestamp(parsed);
                  onTimestampSeek?.(parsed);
                }
                setIsEditingTimestamp(false);
              }}
              className="flex items-center space-x-1"
            >
              <input
                type="text"
                value={manualTimestampInput}
                onChange={(e) => setManualTimestampInput(e.target.value)}
                placeholder="mm:ss"
                aria-label="Set video timestamp"
                autoFocus
                className="w-16 font-mono font-bold text-[#FAF6EE] bg-[#242825] px-1.5 py-0.5 rounded border border-[#E6A65D]/50 text-[11px] focus:outline-none"
              />
              <button
                type="submit"
                className="text-[10px] px-1.5 py-0.5 rounded bg-[#E76F45] text-white font-mono font-bold"
              >
                Set
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setManualTimestampInput(activeTimestampLabel);
                setIsEditingTimestamp(true);
              }}
              title="Click to edit timestamp (mm:ss)"
              className="font-mono font-bold text-[#E6A65D] bg-[#E6A65D]/10 hover:bg-[#E6A65D]/20 px-2 py-0.5 rounded border border-[#E6A65D]/25 transition-colors"
            >
              {activeTimestampLabel}
            </button>
          )}
          {lockedTimestamp !== null && (
            <button
              type="button"
              onClick={() => setLockedTimestamp(null)}
              title="Unlock timestamp"
              className="text-[9px] bg-[#D9A441]/20 hover:bg-[#D9A441]/30 text-[#E6A65D] border border-[#D9A441]/35 px-1.5 py-0.5 rounded font-mono"
            >
              PINNED ×
            </button>
          )}
        </div>

        {lockedTimestamp !== null ? (
          <button
            type="button"
            onClick={() => setLockedTimestamp(null)}
            className="text-[10px] text-[#E6A65D] hover:underline font-mono font-bold shrink-0"
          >
            Sync to live
          </button>
        ) : (
          <span className="text-[10px] text-emerald-400 flex items-center space-x-1 shrink-0 font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Live</span>
          </span>
        )}
      </div>

      {/* Quick Action Prompts for the current video timestamp */}
      <div className="mx-3 mt-2 flex flex-wrap items-center gap-1.5 py-1">
        <button
          type="button"
          onClick={() => handleQuickPrompt(`Explain what the instructor is explaining in this section at ${activeTimestampLabel}.`)}
          className="px-2.5 py-1 rounded-lg bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 hover:text-[#FAF6EE] border border-[#2C312E] hover:border-[#E6A65D]/45 text-[10px] font-bold whitespace-nowrap transition-all interactive-btn flex items-center space-x-1"
          title="Explain the current section"
        >
          <Compass className="w-3 h-3 text-[#E6A65D]" aria-hidden="true" />
          <span>Explain this section</span>
        </button>
        <button
          type="button"
          onClick={() => handleQuickPrompt(`Can you simplify that explanation in plain English with easy terms?`)}
          className="px-2.5 py-1 rounded-lg bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 hover:text-[#FAF6EE] border border-[#2C312E] hover:border-[#E6A65D]/45 text-[10px] font-bold whitespace-nowrap transition-all interactive-btn flex items-center space-x-1"
          title="Simplify explanation"
        >
          <Sparkles className="w-3 h-3 text-[#D9A441]" aria-hidden="true" />
          <span>Simplify explanation</span>
        </button>
        <button
          type="button"
          onClick={() => handleQuickPrompt(`Can you give a practical real-world example of this concept?`)}
          className="px-2.5 py-1 rounded-lg bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 hover:text-[#FAF6EE] border border-[#2C312E] hover:border-[#E6A65D]/45 text-[10px] font-bold whitespace-nowrap transition-all interactive-btn flex items-center space-x-1"
          title="Give a real-world example"
        >
          <Lightbulb className="w-3 h-3 text-emerald-400" aria-hidden="true" />
          <span>Give an example</span>
        </button>
        <button
          type="button"
          onClick={() => handleQuickPrompt(`Can you test my understanding with a quick follow-up question?`)}
          className="px-2.5 py-1 rounded-lg bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 hover:text-[#FAF6EE] border border-[#2C312E] hover:border-[#E6A65D]/45 text-[10px] font-bold whitespace-nowrap transition-all interactive-btn flex items-center space-x-1"
          title="Ask a follow-up question"
        >
          <HelpCircle className="w-3 h-3 text-[#E76F45]" aria-hidden="true" />
          <span>Ask follow-up question</span>
        </button>
        <button
          type="button"
          onClick={() => handleQuickPrompt(`Can you explain the previous concept introduced earlier before ${activeTimestampLabel}?`)}
          className="px-2.5 py-1 rounded-lg bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 hover:text-[#FAF6EE] border border-[#2C312E] hover:border-[#E6A65D]/45 text-[10px] font-bold whitespace-nowrap transition-all interactive-btn flex items-center space-x-1"
          title="Explain earlier concept"
        >
          <RotateCcw className="w-3 h-3 text-[#E6A65D]" aria-hidden="true" />
          <span>Explain previous concept</span>
        </button>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 p-3.5 overflow-y-auto space-y-3.5">
        <AnimatePresence initial={false}>
          {messages.map((msg) => {
            const m = msg as any;
            const isUser = msg.sender === 'user';
            return (
              <motion.div
                key={msg.id}
                initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReduced ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl p-3.5 text-xs shadow-sm ${
                    isUser
                      ? 'bg-gradient-to-br from-[#E76F45] to-[#D45B32] text-[#FAF6EE] font-medium rounded-br-sm border border-[#F0835A]/40'
                      : 'bg-[#242825] border border-[#2C312E] text-[#F4EBDD] rounded-bl-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 text-[10px]">
                    <div className="flex items-center space-x-1.5 min-w-0">
                      {isUser ? (
                        <User className="w-3 h-3 text-[#FAF6EE]/90 shrink-0" aria-hidden="true" />
                      ) : (
                        <Bot className="w-3 h-3 text-[#E6A65D] shrink-0" aria-hidden="true" />
                      )}
                      <span className={`font-bold ${isUser ? 'text-[#FAF6EE]' : 'text-[#FAF6EE]'}`}>
                        {isUser ? 'You' : modeMeta.assistantLabel}
                      </span>
                      {msg.timestamp_reference && (
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                          isUser ? 'bg-[#121413]/30 text-[#FAF6EE]' : 'bg-[#121413]/50 text-[#E6A65D]'
                        }`}>
                          @{msg.timestamp_reference}
                        </span>
                      )}
                    </div>
                    {!isUser && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border shrink-0 ${
                          msg.grounding_type === 'VIDEO_GROUNDED'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {msg.grounding_type === 'VIDEO_GROUNDED' ? 'VIDEO GROUNDED' : 'COURSE / FALLBACK'}
                      </span>
                    )}
                  </div>

                  {/* Section title pill */}
                  {m.relevant_section_title && (
                    <div className="mb-2 inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-[#E76F45]/15 border border-[#E76F45]/30 text-[#E6A65D] text-[10px] font-mono font-bold">
                      <Compass className="w-3 h-3" aria-hidden="true" />
                      <span>{m.relevant_section_title}</span>
                    </div>
                  )}

                  <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>

                  {/* Jump back button */}
                  {m.jump_back_timestamp_seconds !== undefined && m.jump_back_timestamp_seconds !== null && onTimestampSeek && (
                    <div className="mt-2.5">
                      <button
                        type="button"
                        onClick={() => onTimestampSeek(m.jump_back_timestamp_seconds)}
                        className="px-2.5 py-1 rounded-lg bg-[#E6A65D]/15 text-[#E6A65D] border border-[#E6A65D]/35 hover:bg-[#E6A65D]/25 transition-all font-mono font-bold text-[10px] flex items-center space-x-1.5 shadow-sm"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Rewind to {m.jump_back_label || formatTimestamp(m.jump_back_timestamp_seconds)}</span>
                      </button>
                    </div>
                  )}

                  {/* Simplified Explanation Box */}
                  {msg.simplified_explanation && (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-[#181B19] border border-[#E6A65D]/30 text-[#F4EBDD] text-[11px] space-y-1">
                      <div className="font-mono font-bold flex items-center space-x-1 text-[#E6A65D] text-[10px] uppercase tracking-wider">
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        <span>TL;DR Core Concept</span>
                      </div>
                      <p className="leading-snug text-[#E5DCCD]">{msg.simplified_explanation}</p>
                    </div>
                  )}

                  {/* Analogy Box */}
                  {msg.analogies && msg.analogies.length > 0 && (
                    <div className="mt-2 p-2.5 rounded-xl bg-[#181B19] border border-[#E76F45]/30 text-[#F4EBDD] text-[11px] space-y-1">
                      <div className="font-mono font-bold flex items-center space-x-1 text-[#E76F45] text-[10px] uppercase tracking-wider">
                        <Lightbulb className="w-3 h-3" aria-hidden="true" />
                        <span>Intuitive Analogy</span>
                      </div>
                      <p className="leading-snug text-[#E5DCCD]">{msg.analogies[0]}</p>
                    </div>
                  )}

                  {/* Follow-up Question Chips */}
                  {m.suggested_followups && m.suggested_followups.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-[#2C312E] space-y-1">
                      <span className="text-[9px] text-[#A39B8E] uppercase font-mono font-bold">Suggested Follow-ups:</span>
                      <div className="flex flex-col space-y-1">
                        {m.suggested_followups.slice(0, 2).map((q: string, idx: number) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleQuickPrompt(q)}
                            className="text-left text-[10px] text-[#F4EBDD]/85 hover:text-[#E6A65D] transition-colors flex items-center space-x-1"
                          >
                            <CornerDownRight className="w-2.5 h-2.5 text-[#E6A65D] shrink-0" aria-hidden="true" />
                            <span className="truncate">{q}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Comprehension Feedback Buttons */}
                  {!isUser && (
                    <div className="mt-2.5 pt-2 border-t border-[#2C312E] flex flex-wrap items-center justify-between gap-2 text-[10px]">
                      <span className="text-[#A39B8E]">Did this help?</span>
                      {feedbackSent[msg.id] ? (
                        <span className="text-emerald-400 font-bold font-mono">Feedback saved ✓</span>
                      ) : (
                        <div className="flex items-center space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleFeedback(msg.id, 'understood')}
                            className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-all font-mono font-bold"
                          >
                            ✓ Got it
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(msg.id, 'confused')}
                            className="px-2 py-0.5 rounded bg-[#D9A441]/15 hover:bg-[#D9A441]/25 text-[#E6A65D] border border-[#D9A441]/30 transition-all font-mono font-bold"
                          >
                            😕 Confused
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(msg.id, 'need_example')}
                            className="px-2 py-0.5 rounded bg-[#E76F45]/15 hover:bg-[#E76F45]/25 text-[#F0835A] border border-[#E76F45]/30 transition-all font-mono font-bold"
                          >
                            💡 Example
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>

        {loading && (
          <div className="flex items-center space-x-2 text-[#A39B8E] text-xs italic p-2.5 bg-[#242825] rounded-xl border border-[#2C312E]">
            <Bot className="w-4 h-4 animate-pulse text-[#E6A65D] shrink-0" aria-hidden="true" />
            <span>{modeMeta.assistantLabel} is analyzing timestamp {activeTimestampLabel} context...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Box */}
      <form onSubmit={(e) => handleSend(e)} className="p-3 border-t border-[#2C312E] bg-[#181B19] rounded-b-2xl flex items-center space-x-2">
        <input
          type="text"
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          placeholder={`Ask about what's taught at ${activeTimestampLabel}...`}
          className="flex-1 bg-[#242825] border border-[#2C312E] rounded-xl px-3.5 py-2 text-xs text-[#F4EBDD] placeholder-[#A39B8E] focus:outline-none focus:border-[#E6A65D] transition-colors"
        />
        <button
          type="submit"
          disabled={loading || !inputQuery.trim()}
          aria-label="Send question"
          className="p-2.5 rounded-xl bg-gradient-to-r from-[#E76F45] to-[#D45B32] text-[#FAF6EE] hover:opacity-95 disabled:opacity-50 transition-all font-bold interactive-btn shadow-sm"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
