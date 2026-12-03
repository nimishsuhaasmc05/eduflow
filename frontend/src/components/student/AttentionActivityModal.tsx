import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sparkles,
  CheckCircle2,
  XCircle,
  ArrowRight,
  Shuffle,
  Zap,
  RotateCcw,
  Eye,
  Grid,
  Activity,
  X
} from 'lucide-react';
import { activityApi } from '../../services/api';
import { closedLoopController } from '../../services/closedLoopController';
import { attentionActivityPrefetchService } from '../../services/attentionActivityPrefetchService';
import { useDialogA11y } from '../common/Modal';

interface AttentionActivityModalProps {
  isOpen: boolean;
  onClose: () => void;
  courseId: number;
  moduleId: number;
  topicTitle: string;
}

interface SymbolCard {
  uid: string;
  symbolId: string;
  symbol: string;
  name: string;
  isFlipped: boolean;
  isMatched: boolean;
}

const COSMIC_SYMBOLS = [
  { id: 'spark', symbol: '✨', name: 'Starlight' },
  { id: 'planet', symbol: '🪐', name: 'Cosmos' },
  { id: 'prism', symbol: '💎', name: 'Crystal' },
  { id: 'bolt', symbol: '⚡', name: 'Energy' },
  { id: 'zen', symbol: '🍀', name: 'Harmony' },
  { id: 'wave', symbol: '🌊', name: 'Tide' },
];

export const AttentionActivityModal: React.FC<AttentionActivityModalProps> = ({
  isOpen,
  onClose,
  courseId,
  moduleId,
  topicTitle,
}) => {
  const [activeGame, setActiveGame] = useState<'memory' | 'pulse'>('memory');
  const [cards, setCards] = useState<SymbolCard[]>([]);
  const [flippedUids, setFlippedUids] = useState<string[]>([]);
  const [matchedCount, setMatchedCount] = useState<number>(0);
  const [movesCount, setMovesCount] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [completed, setCompleted] = useState<boolean>(false);
  const [startTime, setStartTime] = useState<number>(0);
  const [activityId, setActivityId] = useState<string>(`act_${Date.now()}`);

  // Pulse (Simon) Game State
  const [pulseSequence, setPulseSequence] = useState<number[]>([]);
  const [userSequence, setUserSequence] = useState<number[]>([]);
  const [activePad, setActivePad] = useState<number | null>(null);
  const [pulsePlaying, setPulsePlaying] = useState<boolean>(false);
  const [pulseRound, setPulseRound] = useState<number>(0);

  // Initialize or reset Memory Game
  const initMemoryGame = () => {
    const deck: SymbolCard[] = [];
    COSMIC_SYMBOLS.forEach((sym) => {
      deck.push({
        uid: `${sym.id}_1_${Math.random()}`,
        symbolId: sym.id,
        symbol: sym.symbol,
        name: sym.name,
        isFlipped: false,
        isMatched: false,
      });
      deck.push({
        uid: `${sym.id}_2_${Math.random()}`,
        symbolId: sym.id,
        symbol: sym.symbol,
        name: sym.name,
        isFlipped: false,
        isMatched: false,
      });
    });

    // Scramble deck thoroughly
    deck.sort(() => Math.random() - 0.5);
    setCards(deck);
    setFlippedUids([]);
    setMatchedCount(0);
    setMovesCount(0);
    setIsProcessing(false);
    setCompleted(false);
  };

  // Initialize Pulse Game
  const initPulseGame = () => {
    const seq = [
      Math.floor(Math.random() * 4),
      Math.floor(Math.random() * 4),
      Math.floor(Math.random() * 4),
      Math.floor(Math.random() * 4),
    ];
    setPulseSequence(seq);
    setUserSequence([]);
    setPulseRound(1);
    setCompleted(false);
    playPulseDemo(seq.slice(0, 2));
  };

  const playPulseDemo = async (stepSequence: number[]) => {
    setPulsePlaying(true);
    for (let i = 0; i < stepSequence.length; i++) {
      await new Promise((r) => setTimeout(r, 400));
      setActivePad(stepSequence[i]);
      await new Promise((r) => setTimeout(r, 450));
      setActivePad(null);
    }
    setPulsePlaying(false);
  };

  useEffect(() => {
    if (!isOpen) {
      setCompleted(false);
      return;
    }

    setStartTime(Date.now());
    setActivityId(`act_${Date.now()}`);
    initMemoryGame();

    // Consume prefetch if present to signal cache readiness
    attentionActivityPrefetchService.consumeCachedActivity(courseId, moduleId);
  }, [isOpen, courseId, moduleId]);

  // Handle Card Flip
  const handleCardClick = (card: SymbolCard) => {
    if (isProcessing || card.isFlipped || card.isMatched || completed) return;

    const newFlipped = [...flippedUids, card.uid];
    setCards((prev) =>
      prev.map((c) => (c.uid === card.uid ? { ...c, isFlipped: true } : c))
    );

    if (newFlipped.length === 1) {
      setFlippedUids(newFlipped);
    } else if (newFlipped.length === 2) {
      setFlippedUids(newFlipped);
      setMovesCount((m) => m + 1);
      setIsProcessing(true);

      const firstCard = cards.find((c) => c.uid === newFlipped[0]);
      const secondCard = card;

      if (firstCard && firstCard.symbolId === secondCard.symbolId) {
        // Matched pair
        setTimeout(() => {
          setCards((prev) =>
            prev.map((c) =>
              c.uid === firstCard.uid || c.uid === secondCard.uid
                ? { ...c, isMatched: true, isFlipped: true }
                : c
            )
          );
          setFlippedUids([]);
          setIsProcessing(false);
          const nextCount = matchedCount + 1;
          setMatchedCount(nextCount);

          if (nextCount === COSMIC_SYMBOLS.length) {
            handleTruthfulFinish(true);
          }
        }, 500);
      } else {
        // Not a match: flip back
        setTimeout(() => {
          setCards((prev) =>
            prev.map((c) =>
              c.uid === firstCard?.uid || c.uid === secondCard.uid
                ? { ...c, isFlipped: false }
                : c
            )
          );
          setFlippedUids([]);
          setIsProcessing(false);
        }, 800);
      }
    }
  };

  // Handle Pulse Pad Click
  const handlePadClick = (padIdx: number) => {
    if (pulsePlaying || completed) return;

    setActivePad(padIdx);
    setTimeout(() => setActivePad(null), 250);

    const newUserSeq = [...userSequence, padIdx];
    setUserSequence(newUserSeq);

    const stepIndex = newUserSeq.length - 1;
    if (newUserSeq[stepIndex] !== pulseSequence[stepIndex]) {
      // Mistake: replay current round
      setTimeout(() => {
        setUserSequence([]);
        playPulseDemo(pulseSequence.slice(0, pulseRound + 1));
      }, 500);
      return;
    }

    if (newUserSeq.length === pulseRound + 1) {
      if (pulseRound + 1 >= 4) {
        // All 4 rounds complete
        handleTruthfulFinish(true);
      } else {
        // Next round
        setPulseRound((r) => r + 1);
        setUserSequence([]);
        setTimeout(() => {
          playPulseDemo(pulseSequence.slice(0, pulseRound + 2));
        }, 600);
      }
    }
  };

  // Truthful completion: only fired upon authentic game completion
  const handleTruthfulFinish = async (success: boolean) => {
    setCompleted(true);
    const timeSpent = Math.max(8, Math.round((Date.now() - startTime) / 1000));

    try {
      await activityApi.submitAttentionActivity({
        activity_id: activityId,
        activity_type: activeGame === 'memory' ? 'pattern_memory' : 'symbol_sequence',
        completed: true,
        score_percentage: 100,
        time_spent_seconds: timeSpent,
        course_id: courseId,
        module_id: moduleId,
      });
    } catch (err) {
      console.warn('Non-blocking activity submission note:', err);
    }

    // Reset escalation and ineffective intervention counters
    closedLoopController.reportInterventionOutcome({ quizScore: 100 });
    closedLoopController.resetIneffectiveCounter(courseId, moduleId);
  };

  const dialogRef = useRef<HTMLDivElement | null>(null);

  const handleClose = () => {
    closedLoopController.resetInterventionCooldown();
    if (completed) {
      closedLoopController.resetIneffectiveCounter(courseId, moduleId);
    }
    onClose();
  };

  useDialogA11y({
    isOpen,
    onClose: handleClose,
    containerRef: dialogRef,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attention-activity-modal-title"
        tabIndex={-1}
        className="relative w-full max-w-2xl card-3d-shadow rounded-2xl bg-[#0D1017] border border-[#232936] shadow-2xl overflow-hidden flex flex-col min-h-[520px] max-h-[92vh] animate-modal-enter outline-none"
      >
        {/* Top Radiant Cyan/Blue Gradient Banner */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#0EA5E9] via-[#38BDF8] to-[#22D3EE]" />

        {/* Modal Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-[#232936] bg-[#12151B]">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#0EA5E9]/10 border border-[#0EA5E9]/20 flex items-center justify-center text-[#38BDF8] shadow-glow-blue">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#0EA5E9]/10 text-[#38BDF8] border border-[#0EA5E9]/20">
                  Mindful Brain Break
                </span>
                <span className="text-xs text-slate-400">Non-Academic Cognitive Reset</span>
              </div>
              <h3 id="attention-activity-modal-title" className="text-base font-bold text-white mt-0.5">
                {activeGame === 'memory' ? 'Cosmic Symbol Match' : 'Focus Rhythm Recall'}
              </h3>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Game mode switcher */}
            <div className="hidden sm:flex items-center bg-[#1A1F2B] p-1 rounded-xl border border-[#232936]">
              <button
                type="button"
                onClick={() => {
                  setActiveGame('memory');
                  initMemoryGame();
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  activeGame === 'memory'
                    ? 'bg-[#0EA5E9] text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Cards (6 Pairs)
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveGame('pulse');
                  initPulseGame();
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  activeGame === 'pulse'
                    ? 'bg-[#0EA5E9] text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Pulse Rhythm
              </button>
            </div>

            <button
              onClick={handleClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
              aria-label="Close activity"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 flex-1 overflow-y-auto space-y-5">
          {/* Instructions Bar */}
          <div className="p-3.5 rounded-xl bg-[#0EA5E9]/10 border border-[#0EA5E9]/20 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <Eye className="w-4 h-4 text-[#38BDF8] flex-shrink-0" />
              <p className="text-xs sm:text-sm text-slate-200">
                {activeGame === 'memory'
                  ? 'Flip the cards to match all 6 cosmic symbol pairs. A restorative 30s visual break.'
                  : 'Watch the glowing rhythm pads flash in order, then tap them in the exact sequence.'}
              </p>
            </div>
            {activeGame === 'memory' && (
              <button
                type="button"
                onClick={initMemoryGame}
                className="text-xs text-[#38BDF8] hover:text-cyan-300 flex items-center space-x-1 shrink-0 ml-2"
                title="Shuffle cards"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Shuffle</span>
              </button>
            )}
          </div>

          {/* ACTIVE GAME 1: COSMIC SYMBOL MEMORY MATCH */}
          {activeGame === 'memory' && (
            <div className="space-y-4">
              {/* Progress & Moves Counter */}
              <div className="flex items-center justify-between text-xs font-mono text-slate-400 px-1">
                <div className="flex items-center space-x-2">
                  <span>Pairs Matched:</span>
                  <span className="text-[#38BDF8] font-bold text-sm">
                    {matchedCount} / {COSMIC_SYMBOLS.length}
                  </span>
                </div>
                <div>
                  <span>Moves: </span>
                  <span className="text-slate-200 font-semibold">{movesCount}</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#0EA5E9] to-[#22D3EE] transition-all duration-300"
                  style={{ width: `${(matchedCount / COSMIC_SYMBOLS.length) * 100}%` }}
                />
              </div>

              {/* 4x3 Card Grid */}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 sm:gap-3">
                {cards.map((card) => {
                  const isRevealed = card.isFlipped || card.isMatched;
                  return (
                    <button
                      key={card.uid}
                      type="button"
                      disabled={isRevealed || isProcessing || completed}
                      onClick={() => handleCardClick(card)}
                      className={`h-20 sm:h-24 rounded-xl border transition-all duration-300 flex flex-col items-center justify-center p-2 select-none relative card-3d-shadow ${
                        card.isMatched
                          ? 'border-emerald-500/60 bg-emerald-950/30 text-emerald-300 shadow-glow-emerald cursor-default'
                          : isRevealed
                          ? 'border-[#0EA5E9] bg-[#162032] text-white shadow-glow-blue scale-95'
                          : 'border-[#232936] bg-[#12151B] hover:bg-[#1A1F2B] hover:border-sky-500/40 text-slate-500 hover:scale-[1.02]'
                      }`}
                    >
                      {isRevealed ? (
                        <>
                          <span className="text-2xl sm:text-3xl animate-fade-in">{card.symbol}</span>
                          <span className="text-[10px] text-slate-300 font-semibold mt-1">
                            {card.name}
                          </span>
                        </>
                      ) : (
                        <div className="w-7 h-7 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-500">
                          <Sparkles className="w-3.5 h-3.5 text-sky-400/40" />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ACTIVE GAME 2: PULSE RHYTHM RECALL */}
          {activeGame === 'pulse' && (
            <div className="space-y-4 py-2">
              <div className="flex items-center justify-between text-xs font-mono text-slate-400 px-1">
                <span>Rhythm Stage: {pulseRound + 1} / 4</span>
                <span className="text-[#38BDF8]">
                  {pulsePlaying ? 'Watch Pulse...' : 'Your Turn! Tap Pads'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto">
                {[
                  { id: 0, label: 'Cyan', color: 'from-cyan-500 to-sky-600', ring: 'ring-cyan-400' },
                  { id: 1, label: 'Amber', color: 'from-amber-500 to-orange-600', ring: 'ring-amber-400' },
                  { id: 2, label: 'Purple', color: 'from-purple-500 to-indigo-600', ring: 'ring-purple-400' },
                  { id: 3, label: 'Emerald', color: 'from-emerald-500 to-teal-600', ring: 'ring-emerald-400' },
                ].map((pad) => {
                  const isGlowing = activePad === pad.id;
                  return (
                    <button
                      key={pad.id}
                      type="button"
                      disabled={pulsePlaying || completed}
                      onClick={() => handlePadClick(pad.id)}
                      className={`h-28 rounded-2xl border transition-all duration-150 flex items-center justify-center font-bold text-sm select-none ${
                        isGlowing
                          ? `bg-gradient-to-tr ${pad.color} text-white shadow-2xl ring-4 ${pad.ring} scale-95`
                          : 'border-[#232936] bg-[#12151B] text-slate-400 hover:bg-[#1A1F2B] hover:text-white'
                      }`}
                    >
                      {pad.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Completion Celebration Feedback */}
          {completed && (
            <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-950/40 via-[#12151B] to-cyan-950/40 border border-emerald-500/40 space-y-2 animate-fade-in card-3d-shadow">
              <div className="flex items-center space-x-2 text-sm font-bold text-white">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span className="text-emerald-400">Mind Refreshed! +30 Focus XP</span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed font-sans">
                You took a restorative mental break and recharged your working memory.
                Returning to your lesson now with fresh visual perspective.
              </p>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[#232936] bg-[#0A0C10] flex items-center justify-between">
          <span className="text-xs text-slate-400 font-medium">
            {completed ? 'Ready to return to lesson' : 'Non-academic cognitive pause'}
          </span>
          <button
            onClick={handleClose}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#0284C7] hover:opacity-90 text-white text-sm font-bold shadow-glow-blue transition flex items-center space-x-2"
          >
            <span>{completed ? 'Continue Learning' : 'Return to Lesson'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
