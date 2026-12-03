import React, { Suspense, lazy, useEffect, useState, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  motion,
  AnimatePresence,
  useScroll,
  useTransform,
  useSpring,
  useReducedMotion,
} from 'framer-motion';
import {
  ArrowRight,
  Brain,
  Eye,
  ShieldCheck,
  Sparkles,
  BookOpen,
  Cpu,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  Lock,
  Zap,
  Layers,
  Compass,
  Play,
  Menu,
  X,
  Activity,
  Award,
  TrendingUp,
  MessageSquare,
  Users,
  FlaskConical,
} from 'lucide-react';
import { useScrollReveal } from '../hooks/useScrollReveal';
import { ThemeToggle } from '../components/common/ThemeToggle';
import { Card3D } from '../components/common/Card3D';
import { KnowledgeSphere3D } from '../components/common/KnowledgeSphere3D';
import { AnimatedBook } from '../components/common/AnimatedBook';
import { ThreePageEditorialBook } from '../components/landing/ThreePageEditorialBook';
import {
  BlurText,
  SpotlightCard,
  MagnetButton,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';
import { courseApi } from '../services/api';
import { Course } from '../types';

const KnowledgeCore3D = lazy(() => import('../components/common/KnowledgeCore3D'));

const JOURNEY_STAGES = [
  { id: 'discover', num: '01', short: 'Discover', label: '01 Discover' },
  { id: 'learn', num: '02', short: 'Learn', label: '02 Learn' },
  { id: 'understand', num: '03', short: 'Understand', label: '03 Understand' },
  { id: 'assistance', num: '04', short: 'Assist', label: '04 Assistance' },
  { id: 'improve', num: '05', short: 'Improve', label: '05 Improve' },
  { id: 'achieve', num: '06', short: 'Achieve', label: '06 Achieve' },
];

export const LandingPage: React.FC = () => {
  const containerRef = useScrollReveal();
  const heroRef = useRef<HTMLElement | null>(null);
  const learnRef = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();

  const [courses, setCourses] = useState<Course[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive Demo Quiz State
  const [quizSelectedOption, setQuizSelectedOption] = useState<number | null>(null);
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizXP, setQuizXP] = useState(0);

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Journey Navigation & Spatial Scroll State
  const [activeStage, setActiveStage] = useState<string>('discover');
  const [heroScrollScalar, setHeroScrollScalar] = useState<number>(0);

  // Coordinated Handoff State: Hero entrance begins as CinematicIntro fades 100% -> 0%
  const [heroReady, setHeroReady] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    return !document.getElementById('eduflow-cinematic-intro');
  });

  useEffect(() => {
    if (heroReady) return;
    const triggerHero = () => setHeroReady(true);
    window.addEventListener('eduflow:intro-transition', triggerHero);
    window.addEventListener('eduflow:intro-complete', triggerHero);
    // Safety check in case intro unmounted just before listener attached
    const safety = window.setTimeout(() => {
      if (!document.getElementById('eduflow-cinematic-intro')) {
        setHeroReady(true);
      }
    }, 150);
    return () => {
      window.removeEventListener('eduflow:intro-transition', triggerHero);
      window.removeEventListener('eduflow:intro-complete', triggerHero);
      window.clearTimeout(safety);
    };
  }, [heroReady]);

  // Global & Section Scroll-Driven Motion Timelines
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, { stiffness: 120, damping: 24, restDelta: 0.001 });

  const { scrollYProgress: heroProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroTitleLeftX = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : -56]);
  const heroTitleRightX = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : 56]);
  const heroCoreScale = useTransform(heroProgress, [0, 1], [1, prefersReduced ? 1 : 1.07]);
  const heroCoreY = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : 28]);
  const heroBackdropY = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : -80]);
  const heroTopoY = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : -45]);
  const heroNarrativeY = useTransform(heroProgress, [0, 1], [0, prefersReduced ? 0 : -22]);

  const { scrollYProgress: learnProgress } = useScroll({
    target: learnRef,
    offset: ['start end', 'end start'],
  });
  const kineticStripX = useTransform(learnProgress, [0, 1], [0, prefersReduced ? 0 : -220]);
  const spineSignalY = useTransform(smoothProgress, [0, 1], [10, 585]);

  // Feed normalized hero scroll into Three.js KnowledgeCore3D
  useEffect(() => {
    if (prefersReduced) {
      setHeroScrollScalar(0);
      return;
    }
    return heroProgress.on('change', (v) => {
      setHeroScrollScalar(v);
    });
  }, [heroProgress, prefersReduced]);

  // Fetch Featured Courses
  useEffect(() => {
    const fetchCourses = async () => {
      try {
        const res = await courseApi.getCourses();
        setCourses(res || []);
      } catch (err) {
        console.error('Failed to load featured courses:', err);
      } finally {
        setLoadingCourses(false);
      }
    };
    fetchCourses();
  }, []);

  const scrollToSection = useCallback((id: string) => {
    setActiveStage(id);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth' });
    }
  }, [prefersReduced]);

  // Track active journey stage during scroll for header & bottom pill director
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveStage(entry.target.id);
          }
        });
      },
      { threshold: 0.25 }
    );

    JOURNEY_STAGES.forEach((stage) => {
      const el = document.getElementById(stage.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  // Close mobile menu on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleQuizAnswer = (idx: number) => {
    setQuizSelectedOption(idx);
    setQuizSubmitted(true);
    if (idx === 1 && quizXP === 0) {
      setQuizXP(25);
    }
  };

  const resetQuiz = () => {
    setQuizSelectedOption(null);
    setQuizSubmitted(false);
  };

  const faqs = [
    {
      q: 'Is the webcam mandatory, and does EduFlow record my camera feed?',
      a: 'No. Camera tracking is 100% optional and can be disabled anytime. When enabled, facial landmark inference runs strictly inside a client-side MediaPipe WASM enclave in your browser RAM—zero raw video frames are stored or transmitted.',
    },
    {
      q: 'Does EduFlow diagnose emotions clinically?',
      a: 'No. EduFlow estimates lightweight learning-friction cues (attention continuity, hesitation, or pacing drift) strictly to offer helpful hints, recaps, or optional check-ins—never medical or clinical emotion diagnosis.',
    },
    {
      q: 'How does the adaptive engine respond when I get stuck?',
      a: 'Instead of passive linear playback, EduFlow pairs session pacing cues with Graph RAG prerequisite tracing to surface a Socratic hint, a 3-question check-in, or an upstream concept refresher.',
    },
    {
      q: 'Can I still use EduFlow courses, quizzes, and AI Tutor without a webcam?',
      a: 'Yes. Every course, interactive quiz, Graph RAG AI Tutor, and proctored assessment pathway works seamlessly with or without optional camera telemetry.',
    },
  ];

  // Cinematic Graphite + Terracotta/Saffron palette nodes for Stage 04 Cognitive Circuit
  const circuitNodes = [
    {
      num: '01',
      title: 'SENSE',
      subtitle: 'Opt-In Local Signals',
      detail: 'Optional MediaPipe WASM landmarks & playback pauses stay strictly inside browser RAM.',
      accent: 'text-[#E6A65D]',
      border: 'border-[#E6A65D]/35',
      glow: 'bg-[#E6A65D]/15',
      icon: Eye,
    },
    {
      num: '02',
      title: 'INTERVENE',
      subtitle: 'Timely Micro-Cues',
      detail: 'Friction signals surface non-blocking Socratic prompts or short conceptual recaps.',
      accent: 'text-[#E76F45]',
      border: 'border-[#E76F45]/40',
      glow: 'bg-[#E76F45]/20',
      icon: Sparkles,
    },
    {
      num: '03',
      title: 'VERIFY',
      subtitle: 'Active Check-Ins',
      detail: 'Lightweight 3-question probes validate concept clarity before moving forward.',
      accent: 'text-[#D9A441]',
      border: 'border-[#D9A441]/35',
      glow: 'bg-[#D9A441]/15',
      icon: CheckCircle2,
    },
    {
      num: '04',
      title: 'ROUTE',
      subtitle: 'Graph RAG Pacing',
      detail: 'Prerequisite graph routing adapts your next module or targeted review automatically.',
      accent: 'text-[#F4EBDD]',
      border: 'border-[#E6A65D]/35',
      glow: 'bg-[#E76F45]/15',
      icon: Cpu,
    },
  ];

  return (
    <div
      ref={containerRef}
      className="min-h-screen w-full bg-[#F4EBDD] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] font-sans selection:bg-[#E76F45]/25 overflow-x-clip relative transition-colors duration-200"
    >
      {/* Top Scroll Journey Progress Hairline */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX: prefersReduced ? 0 : smoothProgress, transformOrigin: '0%' }}
        className="fixed top-0 left-0 right-0 h-[3px] z-[60] bg-gradient-to-r from-[#253B35] via-[#E76F45] to-[#D9A441]"
      />

      {/* Scroll-Driven Continuous Knowledge Pathway Spine (Banyan Leaf Vein Continuity) */}
      {/* Continuous Top-to-Bottom Scroll-Scrubbed Knowledge Pathway Spine */}
      <div
        aria-hidden="true"
        className="hidden xl:block fixed left-4 top-20 bottom-20 w-10 z-30 pointer-events-none opacity-80"
      >
        <svg viewBox="0 0 40 600" preserveAspectRatio="none" className="w-full h-full">
          <defs>
            <linearGradient id="efScrollPathGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#253B35" />
              <stop offset="45%" stopColor="#E76F45" />
              <stop offset="100%" stopColor="#D9A441" />
            </linearGradient>
          </defs>
          <path
            d="M14 10 Q20 120 14 210 Q8 320 14 420 Q20 510 14 590"
            fill="none"
            stroke="rgba(213, 197, 174, 0.45)"
            strokeWidth="1.5"
          />
          <motion.path
            d="M14 10 Q20 120 14 210 Q8 320 14 420 Q20 510 14 590"
            fill="none"
            stroke="url(#efScrollPathGrad)"
            strokeWidth="2.4"
            strokeLinecap="round"
            style={{ pathLength: prefersReduced ? 1 : smoothProgress }}
          />
          {/* Organic Banyan-Vein Side Branches */}
          {[125, 240, 355, 470].map((cy, idx) => (
            <g key={cy}>
              <path
                d={`M14 ${cy} Q28 ${cy + 12} 34 ${cy + 26}`}
                fill="none"
                stroke={idx % 2 === 0 ? '#E76F45' : '#D9A441'}
                strokeWidth="1.1"
                strokeOpacity="0.45"
                strokeLinecap="round"
              />
              <circle cx="34" cy={cy + 26} r="1.8" fill={idx % 2 === 0 ? '#E76F45' : '#D9A441'} opacity="0.6" />
            </g>
          ))}
          {[10, 125, 240, 355, 470, 585].map((cy, idx) => (
            <circle
              key={cy}
              cx="14"
              cy={cy}
              r="3.2"
              fill={idx % 2 === 0 ? '#E76F45' : '#D9A441'}
              opacity="0.8"
            />
          ))}
          {/* Traveling Signal Node along the Continuous Spine */}
          {!prefersReduced && (
            <motion.g style={{ y: spineSignalY }}>
              <circle
                cx="14"
                cy="0"
                r="5"
                fill="#FAF6EE"
                stroke="#E76F45"
                strokeWidth="2.2"
              />
            </motion.g>
          )}
        </svg>
      </div>

      {/* Warm Editorial Glass Header */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-[#FAF6EE]/90 dark:bg-[#121413]/92 border-b border-[#E2D5C1] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] transition-colors duration-300 shadow-[0_2px_18px_-6px_rgba(37,59,53,0.1)] dark:shadow-none">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16 gap-3">
            <button
              type="button"
              onClick={() => scrollToSection('discover')}
              className="flex items-center gap-2.5 sm:gap-3 cursor-pointer shrink-0 text-left"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#E76F45] to-[#D45B32] flex items-center justify-center shadow-sm shadow-[#E76F45]/25">
                <Brain className="w-5 h-5 text-white" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-lg font-extrabold tracking-tight text-[#1D2421] dark:text-[#F4EBDD]">
                  Edu<span className="text-[#E76F45] dark:text-[#E6A65D]">Flow</span>
                </span>
                <span className="hidden sm:inline-block font-mono text-[10px] uppercase tracking-widest px-2 py-0.5 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 font-bold">
                  2.0
                </span>
              </div>
            </button>

            <nav aria-label="Journey stages" className="hidden lg:flex items-center gap-6 text-xs font-semibold tracking-wide">
              {JOURNEY_STAGES.map((stage) => {
                const isActive = activeStage === stage.id;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => scrollToSection(stage.id)}
                    className={`transition-colors cursor-pointer whitespace-nowrap py-1 ${
                      isActive
                        ? 'text-[#E76F45] dark:text-[#E6A65D] font-bold'
                        : 'text-[#2D3632]/75 dark:text-[#E5DCCD]/75 hover:text-[#E76F45] dark:hover:text-[#E6A65D]'
                    }`}
                  >
                    {stage.short}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="hidden sm:block">
                <ThemeToggle />
              </div>
              <Link
                to="/login"
                className="hidden sm:inline-flex whitespace-nowrap text-xs font-mono font-bold text-[#2D3632] dark:text-[#E5DCCD] hover:text-[#E76F45] dark:hover:text-[#F4EBDD] px-3.5 py-2 rounded-xl hover:bg-[#EFE3D0] dark:hover:bg-[#1C1F1D] transition-colors"
              >
                SIGN IN
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap text-xs sm:text-sm font-bold px-4 sm:px-5 py-2 rounded-full bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] shadow-md shadow-[#253B35]/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                Get Started
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-2 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#1C1F1D] transition-colors"
                aria-label={mobileMenuOpen ? 'Close Menu' : 'Open Menu'}
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="lg:hidden overflow-hidden border-t border-[#E2D5C1] dark:border-[#2C312E]"
              >
                <div className="py-4 space-y-2">
                  <div className="flex items-center justify-between px-3 pb-2 sm:hidden">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E]">
                      Appearance
                    </span>
                    <ThemeToggle />
                  </div>
                  {JOURNEY_STAGES.map((stage) => (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => {
                        scrollToSection(stage.id);
                        setMobileMenuOpen(false);
                      }}
                      className="block w-full text-left px-3 py-2 rounded-xl text-sm font-semibold text-[#2D3632] dark:text-[#E5DCCD] hover:bg-[#EFE3D0] dark:hover:bg-[#1C1F1D]"
                    >
                      {stage.label}
                    </button>
                  ))}
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block w-full text-left px-3 py-2 rounded-xl text-sm font-bold text-[#E76F45] dark:text-[#E6A65D] hover:bg-[#EFE3D0] dark:hover:bg-[#1C1F1D]"
                  >
                    Sign In
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* =====================================================================
          STAGE 01 — DISCOVER: HERO & 3D KNOWLEDGE CORE (WARM EDITORIAL)
          Beige #F4EBDD -> Cream #FAF6EE | Terracotta #E76F45 | Forest #253B35 | Saffron #D9A441
          ===================================================================== */}
      <section
        id="discover"
        ref={heroRef}
        className="relative min-h-[calc(100vh-4rem)] flex items-center pt-6 pb-28 lg:pt-8 lg:pb-28 overflow-hidden bg-gradient-to-b from-[#F4EBDD] via-[#FAF6EE] to-[#EFE3D0] dark:from-[#121413] dark:via-[#171A18] dark:to-[#121413]"
      >
        {/* Warm Editorial Radial Auras */}
        <div
          aria-hidden="true"
          className="absolute -top-28 right-0 w-[34rem] h-[34rem] rounded-full bg-[#E76F45]/12 dark:bg-[#E76F45]/14 blur-[130px] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute bottom-0 -left-24 w-[28rem] h-[28rem] rounded-full bg-[#D9A441]/14 dark:bg-[#D9A441]/10 blur-[120px] pointer-events-none"
        />

        {/* Layered Topographic Depth Contour Lines (Scroll Parallax) */}
        <motion.svg
          style={{ y: heroTopoY }}
          aria-hidden="true"
          viewBox="0 0 1200 700"
          className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
        >
          <path d="M-50 520 Q 260 390 540 500 T 1260 440" fill="none" stroke="#253B35" strokeWidth="1.2" strokeOpacity="0.16" />
          <path d="M-50 590 Q 320 460 620 580 T 1260 520" fill="none" stroke="#E76F45" strokeWidth="1.2" strokeOpacity="0.2" />
          <path d="M-50 180 Q 360 280 720 140 T 1260 220" fill="none" stroke="#D9A441" strokeWidth="1.25" strokeOpacity="0.22" />
          <path d="M-50 320 Q 420 210 780 340 T 1260 280" fill="none" stroke="#253B35" strokeWidth="0.9" strokeOpacity="0.1" strokeDasharray="6 6" />
          {/* Organic Banyan-Vein Branching Knowledge Pathways + Signal Nodes */}
          {!prefersReduced && (
            <>
              <motion.path
                d="M 80 620 C 320 510, 560 380, 920 240"
                fill="none"
                stroke="#E76F45"
                strokeWidth="1.4"
                strokeDasharray="6 10"
                initial={{ pathLength: 0.2, opacity: 0.2 }}
                animate={{ pathLength: [0.2, 1, 0.2], opacity: [0.2, 0.45, 0.2] }}
                transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
              />
              <motion.g
                initial={{ x: 0, y: 0, opacity: 0.3 }}
                animate={{ x: [0, 240, 600], y: [0, -130, -270], opacity: [0.3, 0.85, 0.2] }}
                transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut' }}
              >
                <circle cx="320" cy="510" r="4" fill="#E76F45" />
              </motion.g>
              <motion.g
                initial={{ x: 0, y: 0, opacity: 0.25 }}
                animate={{ x: [0, 360, 720], y: [0, 70, -50], opacity: [0.25, 0.8, 0.2] }}
                transition={{ duration: 8.5, repeat: Infinity, ease: 'easeInOut', delay: 1.2 }}
              >
                <circle cx="260" cy="240" r="3.5" fill="#D9A441" />
              </motion.g>
            </>
          )}
        </motion.svg>

        {/* Scroll-Driven Kinetic Editorial Backdrop Typography */}
        <motion.div
          style={{ y: heroBackdropY }}
          aria-hidden="true"
          className="absolute inset-x-0 top-12 lg:top-6 flex flex-col items-center justify-center pointer-events-none select-none z-0 overflow-hidden"
        >
          <motion.span
            style={{ x: heroTitleLeftX }}
            className="font-display font-extrabold tracking-[-0.05em] leading-[0.86] text-[4rem] sm:text-[7rem] lg:text-[11rem] text-[#253B35]/[0.06] dark:text-[#F4EBDD]/[0.05] whitespace-nowrap"
          >
            JOURNEY OF
          </motion.span>
          <motion.span
            style={{ x: heroTitleRightX }}
            className="font-display font-extrabold tracking-[-0.05em] leading-[0.86] text-[4rem] sm:text-[7rem] lg:text-[11rem] text-[#E76F45]/[0.08] dark:text-[#E6A65D]/[0.07] whitespace-nowrap -mt-3 sm:-mt-6 lg:-mt-10"
          >
            KNOWLEDGE
          </motion.span>
        </motion.div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 w-full">
          {/* Hairline Editorial Meta Strip */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: -10 }}
            animate={heroReady || prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: -10 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-8 border-b border-[#D5C5AE] dark:border-[#2C312E]"
          >
            <div className="flex items-center gap-3 font-mono text-[11px] tracking-[0.18em] uppercase text-[#253B35] dark:text-[#E6A65D] font-bold">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E76F45] shadow-[0_0_12px_rgba(231,111,69,0.65)]" />
              <span>THE JOURNEY OF KNOWLEDGE // 01 DISCOVER</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] tracking-wider uppercase text-[#5C6660] dark:text-[#A39B8E]">
              <span>Three.js WebGL</span>
              <span>•</span>
              <span>Opt-In Browser Telemetry</span>
            </div>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            {/* Left Editorial Narrative with Kinetic Split-Reveal */}
            <motion.div style={{ y: heroNarrativeY }} className="lg:col-span-6 space-y-6 min-w-0">
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[4rem] font-extrabold tracking-[-0.03em] text-[#1D2421] dark:text-[#F4EBDD] leading-[1.03]">
                <span className="block overflow-hidden">
                  <motion.span
                    initial={prefersReduced ? false : { y: '100%', opacity: 0 }}
                    animate={heroReady || prefersReduced ? { y: 0, opacity: 1 } : { y: '100%', opacity: 0 }}
                    transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                    className="inline-block"
                  >
                    The journey of{' '}
                    <span className="bg-gradient-to-r from-[#E76F45] via-[#D45B32] to-[#D9A441] bg-clip-text text-transparent">
                      knowledge
                    </span>
                  </motion.span>
                </span>
                <span className="block overflow-hidden">
                  <motion.span
                    initial={prefersReduced ? false : { y: '100%', opacity: 0 }}
                    animate={heroReady || prefersReduced ? { y: 0, opacity: 1 } : { y: '100%', opacity: 0 }}
                    transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                    className="inline-block"
                  >
                    that adapts live.
                  </motion.span>
                </span>
              </h1>

              <motion.p
                initial={prefersReduced ? false : { opacity: 0, y: 18 }}
                animate={heroReady || prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
                transition={{ duration: 0.75, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="text-base sm:text-lg text-[#2D3632]/85 dark:text-[#E5DCCD]/85 leading-relaxed max-w-xl"
              >
                EduFlow turns passive video lessons into a six-stage guided flow—discovering concepts, sensing learning friction locally, surfacing Socratic assistance, and verifying mastery as you improve.
              </motion.p>

              {/* Pill CTAs */}
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 16 }}
                animate={heroReady || prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 }}
                transition={{ duration: 0.75, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-wrap items-center gap-3.5 pt-1"
              >
                <MagnetButton>
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2.5 bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-bold text-sm sm:text-base px-7 py-3.5 rounded-full shadow-lg shadow-[#253B35]/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    Start Learning Free
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </MagnetButton>
                <button
                  type="button"
                  onClick={() => scrollToSection('learn')}
                  className="inline-flex items-center gap-2.5 bg-[#FAF6EE] dark:bg-[#1C1F1D] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] text-[#1D2421] dark:text-[#F4EBDD] border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45] font-bold text-sm sm:text-base px-6 py-3.5 rounded-full shadow-sm transition-all cursor-pointer"
                >
                  <Play className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                  Begin the Journey
                </button>
              </motion.div>

              {/* 6-Stage Journey Overview Chips */}
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={heroReady || prefersReduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
                transition={{ duration: 0.7, delay: 0.3, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-wrap items-center gap-2 pt-1"
              >
                {JOURNEY_STAGES.map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => scrollToSection(stage.id)}
                    className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#FAF6EE]/95 dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] text-[#2D3632] dark:text-[#E5DCCD] hover:border-[#E76F45] hover:text-[#E76F45] dark:hover:text-[#E6A65D] transition-colors cursor-pointer"
                  >
                    {stage.label}
                  </button>
                ))}
              </motion.div>

              {/* Honest Architecture Highlights */}
              <div className="grid grid-cols-3 gap-3 sm:gap-4 pt-6 border-t border-[#E2D5C1] dark:border-[#2C312E]">
                <div className="min-w-0">
                  <div className="font-display text-lg sm:text-2xl font-extrabold text-[#E76F45] dark:text-[#F0835A]">Opt-In</div>
                  <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
                    Camera Mode
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="font-display text-lg sm:text-2xl font-extrabold text-[#253B35] dark:text-[#E6A65D]">Browser RAM</div>
                  <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
                    0px Video Upload
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="font-display text-lg sm:text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Graph RAG</div>
                  <div className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E] mt-0.5">
                    Socratic Tutor
                  </div>
                </div>
              </div>

              {/* Continuity Bridge from Preserved Banyan Leaf Intro */}
              <div className="pt-2 pb-12 sm:pb-16 flex items-center gap-4">
                <div className="w-20 shrink-0 hidden sm:block">
                  <AnimatedBook
                    title="EduFlow"
                    subtitle="Folio I"
                    variant="resting"
                    accent="terracotta"
                    showLeafWatermark
                    interactive
                  />
                </div>
                <div className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                  <span className="font-mono font-bold uppercase tracking-wider text-[#E76F45] dark:text-[#E6A65D] block mb-0.5">
                    From Leaf Veins to Learning Pathways
                  </span>
                  Every course opens like a living notebook—connecting prerequisite concepts, timestamped video explanations, and gentle check-ins.
                </div>
              </div>
            </motion.div>

            {/* Right: Focused 3D WebGL Knowledge Core Stage */}
            <motion.div
              style={{ scale: heroCoreScale, y: heroCoreY }}
              initial={prefersReduced ? false : { opacity: 0, scale: 0.94, y: 24 }}
              animate={heroReady || prefersReduced ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.94, y: 24 }}
              transition={{ duration: 0.85, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 relative min-w-0"
            >
              <div className="relative rounded-[2rem] bg-[#FAF6EE]/95 dark:bg-[#1C1F1D]/95 border border-[#D5C5AE] dark:border-[#2C312E] p-5 sm:p-6 shadow-[0_24px_60px_-20px_rgba(37,59,53,0.22)] dark:shadow-[0_28px_70px_-24px_rgba(0,0,0,0.85)]">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E76F45] shrink-0" />
                    <span className="font-mono text-[11px] sm:text-xs font-bold uppercase tracking-widest text-[#1D2421] dark:text-[#F4EBDD] truncate">
                      3D KNOWLEDGE CORE // WEBGL
                    </span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 font-bold shrink-0">
                    INTERACTIVE
                  </span>
                </div>

                {/* Lazy-loaded Three.js WebGL Stage */}
                <div className="h-[300px] sm:h-[360px] w-full relative mt-3 rounded-2xl bg-gradient-to-br from-[#F4EBDD] via-[#FAF6EE] to-[#EFE3D0] dark:from-[#121413] dark:via-[#171A18] dark:to-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(231,111,69,0.16),transparent_62%)] pointer-events-none"
                  />
                  {/* Floating Orbital Telemetry Chips */}
                  <div
                    aria-hidden="true"
                    className="hidden sm:flex absolute top-3 left-3 z-10 items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF6EE]/90 dark:bg-[#121413]/85 border border-[#D5C5AE] dark:border-[#2C312E] font-mono text-[10px] font-bold text-[#253B35] dark:text-[#E6A65D] backdrop-blur-md shadow-sm"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E76F45]" />
                    <span>WASM ENCLAVE</span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="hidden sm:flex absolute bottom-3 right-3 z-10 items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF6EE]/90 dark:bg-[#121413]/85 border border-[#D5C5AE] dark:border-[#2C312E] font-mono text-[10px] font-bold text-[#1D2421] dark:text-[#F4EBDD] backdrop-blur-md shadow-sm"
                  >
                    <span>48 CONCEPT NODES</span>
                  </div>

                  <Suspense
                    fallback={
                      <div className="w-full h-full flex items-center justify-center font-mono text-xs text-[#E76F45] dark:text-[#E6A65D]">
                        Initializing 3D Knowledge Core...
                      </div>
                    }
                  >
                    <KnowledgeCore3D scrollFactor={heroScrollScalar} palette="warm" />
                  </Suspense>
                </div>

                {/* Bottom Action Strip */}
                <div className="mt-3 p-4 rounded-2xl bg-[#F4EBDD] dark:bg-[#121413] border border-[#E2D5C1] dark:border-[#2C312E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#EFE3D0] dark:bg-[#E76F45]/15 text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-center shrink-0">
                      <Activity className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#E76F45] dark:text-[#E6A65D] font-bold">
                        Interactive Concept Lattice
                      </div>
                      <div className="text-xs sm:text-sm font-semibold text-[#1D2421] dark:text-[#F4EBDD] truncate">
                        Drag cursor or scroll to orbit the core
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => scrollToSection('understand')}
                    className="shrink-0 font-mono text-xs font-bold px-4 py-2 rounded-full bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] transition-colors cursor-pointer"
                  >
                    Try Check-In
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          INTERACTIVE THREE-PAGE EDITORIAL BOOK (Scroll-Driven Pinned Codex)
          Page 1: Discover | Page 2: Understand | Page 3: Grow
          ===================================================================== */}
      <ThreePageEditorialBook />

      {/* =====================================================================
          PLATFORM OVERVIEW & AFFECTIVE RESEARCH FOUNDATION
          Warm Cream #FAF6EE | Warm Beige Cards #F4EBDD
          ===================================================================== */}
      <section
        aria-label="Platform overview and research foundation"
        className="py-16 relative bg-[#FAF6EE] dark:bg-[#171A18] text-[#1D2421] dark:text-[#F4EBDD] border-t border-[#E2D5C1] dark:border-[#2C312E]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.18em] px-3 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 mb-3">
                <FlaskConical className="w-3.5 h-3.5" />
                <span>PLATFORM & RESEARCH FOUNDATION</span>
              </div>
              <BlurText
                as="h2"
                text="Built to turn passive watching into guided mastery."
                className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#1D2421] dark:text-[#F4EBDD]"
              />
            </div>
            <p className="text-sm text-[#5C6660] dark:text-[#A39B8E] max-w-md leading-relaxed">
              Traditional online courses deliver identical linear video to every learner. EduFlow 2.0 pairs privacy-first pacing signals with prerequisite knowledge graphs so support arrives before confusion compounds.
            </p>
          </div>

          <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                tag: 'What & Why',
                title: 'Why EduFlow Exists',
                desc: 'EduFlow is an adaptive learning platform created to close the gap in self-paced video education—detecting when dense concepts cause friction and intervening early instead of waiting for a failed exam.',
                icon: Brain,
                tone: 'text-[#E76F45] dark:text-[#F0835A]',
              },
              {
                tag: 'Who Benefits',
                title: 'Learners, Educators & Researchers',
                desc: 'Students get timely hints and spaced practice; teachers map prerequisites and spot anonymized friction hotspots; researchers study edge-only affective computing.',
                icon: Users,
                tone: 'text-[#253B35] dark:text-[#E6A65D]',
              },
              {
                tag: 'Connected Loop',
                title: 'Unified Progress System',
                desc: 'Adaptive pacing, micro-check-ins, proctored finals, Graph RAG Socratic tutoring, and spaced-revision tracking share one mastery state—so every hint and quiz updates your next recommended step.',
                icon: Layers,
                tone: 'text-[#D9A441] dark:text-[#E6A65D]',
              },
              {
                tag: 'Research Contribution',
                title: 'Edge Affective Adaptation',
                desc: 'Runs MediaPipe WASM strictly in browser RAM to model non-clinical learning-friction cues (hesitation, attention drift) without uploading raw video—coupling affective state directly to Graph RAG routing.',
                icon: ShieldCheck,
                tone: 'text-[#253B35] dark:text-[#F0835A]',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <StaggerItem key={card.tag} className="h-full">
                  <SpotlightCard
                    spotlightColor="rgba(231, 111, 69, 0.12)"
                    className="h-full p-6 rounded-3xl bg-[#F4EBDD] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2.5"
                  >
                    <div className={`font-mono text-[11px] font-bold uppercase tracking-wider flex items-center gap-2 ${card.tone}`}>
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{card.tag}</span>
                    </div>
                    <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                      {card.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed">
                      {card.desc}
                    </p>
                  </SpotlightCard>
                </StaggerItem>
              );
            })}
          </StaggerGrid>

          {/* Interactive Animated Books Collection: Learning, Knowledge, Research & Progress */}
          <div className="pt-6 border-t border-[#E2D5C1] dark:border-[#2C312E] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-[#E76F45] dark:text-[#E6A65D]">
                LIVING VOLUMES // INTERACTIVE BOOK ARCHITECTURE
              </div>
              <span className="font-mono text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                Hover or click a volume to inspect its role
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <AnimatedBook
                title="Learning"
                subtitle="Guided Video & Recall"
                badge="01 / LEARNING"
                description="Structured modules pair video chapters with low-friction micro-check-ins."
                variant="opening"
                accent="terracotta"
                showLeafWatermark
              />
              <AnimatedBook
                title="Knowledge"
                subtitle="Graph RAG Pathways"
                badge="02 / KNOWLEDGE"
                description="Click to inspect: Prerequisite concept graphs trace confusion back to its root concept without leaking unrelated modules."
                variant="card-transform"
                accent="forest"
                showLeafWatermark
                interactive
              />
              <AnimatedBook
                title="Research"
                subtitle="Edge ML & Calibration"
                badge="03 / RESEARCH"
                description="Browser-RAM MediaPipe kinematics and shadow Candidate B boredom modeling with explicit uncertainty."
                variant="turning"
                accent="saffron"
                showLeafWatermark
              />
              <AnimatedBook
                title="Progress"
                subtitle="Mastery & Revision"
                badge="04 / PROGRESS"
                description="Spaced-repetition queues, proctored finals, and verified certificates unified in one learner record."
                variant="stack"
                accent="graphite"
                interactive
              />
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 02 — LEARN: CURATED TRACKS & ACTIVE IMMERSION (WARM EDITORIAL)
          Warm Paper #F7F3E8 | Forest #253B35 | Saffron #D9A441 | Terracotta #E76F45
          ===================================================================== */}
      <section
        id="learn"
        ref={learnRef}
        className="py-24 relative bg-[#F7F3E8] dark:bg-[#141715] text-[#1D2421] dark:text-[#F4EBDD] border-t border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden"
      >
        {/* Scroll-Scrubbed Kinetic Narrative Ribbon */}
        <div className="border-y border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE]/95 dark:bg-[#1C1F1D] py-3.5 mb-16 overflow-hidden">
          <motion.div
            style={{ x: kineticStripX }}
            className="flex items-center gap-8 sm:gap-10 whitespace-nowrap font-display font-extrabold text-xs sm:text-sm uppercase tracking-[0.2em] text-[#1D2421] dark:text-[#E5DCCD]"
          >
            <span>01 DISCOVER</span>
            <span className="text-[#E76F45]">•</span>
            <span>02 LEARN</span>
            <span className="text-[#D9A441] dark:text-[#E6A65D]">•</span>
            <span>03 UNDERSTAND</span>
            <span className="text-[#E76F45]">•</span>
            <span>04 GET ASSISTANCE</span>
            <span className="text-[#D9A441]">•</span>
            <span>05 IMPROVE</span>
            <span className="text-[#253B35] dark:text-[#E6A65D]">•</span>
            <span>06 ACHIEVE</span>
            <span className="text-[#E76F45]">•</span>
            <span>01 DISCOVER</span>
            <span className="text-[#D9A441] dark:text-[#E6A65D]">•</span>
            <span>02 LEARN</span>
            <span className="text-[#D9A441]">•</span>
            <span>03 UNDERSTAND</span>
          </motion.div>
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
            <div>
              <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.18em] px-3 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D9A441]/50 dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 mb-4">
                <BookOpen className="w-3.5 h-3.5" />
                <span>STAGE 02 // LEARN</span>
              </div>
              <BlurText
                as="h2"
                text="Structured tracks built for active immersion."
                className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#1D2421] dark:text-[#F4EBDD]"
              />
            </div>
            <MagnetButton className="self-start md:self-auto">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider px-5 py-3 rounded-full bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] shadow-sm transition-colors"
              >
                Browse Full Catalog
                <ArrowRight className="w-4 h-4" />
              </Link>
            </MagnetButton>
          </div>

          {/* 3 Learning Pillars */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-16">
            {[
              {
                tag: '01 // FLOW',
                title: 'Zero-Friction Resume',
                desc: 'Jump straight back into your active module timestamp with learning context preserved.',
                icon: Layers,
                chip: 'bg-[#EFE3D0] text-[#253B35] border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/30',
              },
              {
                tag: '02 // ADAPT',
                title: 'Timely Interventions',
                desc: 'Micro-check-ins appear only when pacing signals suggest a helpful pause.',
                icon: Zap,
                chip: 'bg-[#D9A441]/20 text-[#1D2421] border-[#D9A441]/50 dark:bg-[#D9A441]/15 dark:text-[#E6A65D] dark:border-[#D9A441]/30',
              },
              {
                tag: '03 // VERIFY',
                title: 'Mastery Checkpoints',
                desc: 'Prerequisite unlock gates and proctored assessments validate genuine readiness.',
                icon: CheckCircle2,
                chip: 'bg-[#253B35]/10 text-[#253B35] border-[#253B35]/25 dark:bg-[#253B35]/40 dark:text-[#F4EBDD] dark:border-[#3B423E]',
              },
            ].map((pillar) => {
              const Icon = pillar.icon;
              return (
                <StaggerItem key={pillar.tag} className="h-full">
                  <SpotlightCard
                    spotlightColor="rgba(231, 111, 69, 0.12)"
                    className="h-full p-6 rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] shadow-[0_8px_24px_-12px_rgba(37,59,53,0.12)] dark:shadow-none"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className={`font-mono text-[11px] font-bold uppercase tracking-widest px-3 py-1 rounded-full border ${pillar.chip}`}>
                        {pillar.tag}
                      </span>
                      <Icon className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
                    </div>
                    <h3 className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mb-1.5">
                      {pillar.title}
                    </h3>
                    <p className="text-sm text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">{pillar.desc}</p>
                  </SpotlightCard>
                </StaggerItem>
              );
            })}
          </StaggerGrid>

          {/* Live Featured Course Tracks */}
          <div id="courses">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
              <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#5C6660] dark:text-[#A39B8E]">
                FEATURED TRACKS // LIVE CATALOG
              </span>
              <span className="font-mono text-xs font-bold text-[#E76F45] dark:text-[#E6A65D]">
                {loadingCourses ? 'SYNCING...' : `${Math.min(courses.length, 6)} ACTIVE TRACKS`}
              </span>
            </div>

            {loadingCourses ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-64 rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] animate-pulse p-6"
                  />
                ))}
              </div>
            ) : courses.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {courses.slice(0, 6).map((course, idx) => {
                  const trackNum = String(idx + 1).padStart(2, '0');
                  return (
                    <motion.div
                      key={course.id}
                      initial={prefersReduced ? false : { opacity: 0, y: 24 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.2 }}
                      transition={{ duration: 0.5, delay: (idx % 3) * 0.08 }}
                    >
                      <Card3D className="group h-full rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] shadow-[0_10px_28px_-12px_rgba(37,59,53,0.14)] dark:shadow-none hover:border-[#E76F45] dark:hover:border-[#E6A65D]/60 hover:shadow-[0_18px_38px_-14px_rgba(231,111,69,0.22)] p-6 flex flex-col justify-between transition-all">
                        <div>
                          <div className="flex items-baseline justify-between gap-3 pb-4 mb-4 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                            <span className="font-display text-4xl font-extrabold tabular-nums text-[#E76F45] dark:text-[#E6A65D]">
                              {trackNum}
                            </span>
                            <span className="font-mono text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35">
                              {course.difficulty || 'Adaptive'}
                            </span>
                          </div>

                          <h3 className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors mb-2 line-clamp-2">
                            {course.title}
                          </h3>
                          <p className="text-sm text-[#2D3632]/80 dark:text-[#E5DCCD]/80 line-clamp-3 leading-relaxed mb-6">
                            {course.description || 'Interactive adaptive learning track with real-time check-ins and Socratic AI guidance.'}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E]">
                          <span className="font-mono text-xs font-semibold text-[#5C6660] dark:text-[#A39B8E]">
                            {course.modules?.length ? `${course.modules.length} Modules` : 'Self-Paced'}
                          </span>
                          <Link
                            to={`/course/${course.id}`}
                            className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-[#253B35] hover:text-[#E76F45] dark:text-[#E6A65D] dark:hover:text-[#F0835A] transition-colors"
                          >
                            Enter Track
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </Card3D>
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-8 text-center shadow-sm">
                <p className="text-[#2D3632] dark:text-[#E5DCCD] mb-4 font-medium">
                  Sign in or create an account to explore all live adaptive tracks.
                </p>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] text-[#FAF6EE] dark:text-[#121413] font-bold text-sm px-5 py-2.5 rounded-full transition-colors"
                >
                  Create Student Account
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 03 — UNDERSTAND: INTERACTIVE CHECK-IN & ATTENTION TELEMETRY
          Warm Editorial Cream #FAF6EE / #F4EBDD | Local Photos
          ===================================================================== */}
      <section
        id="understand"
        className="py-24 relative bg-[#FAF6EE] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] border-t border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.18em] px-3 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 mb-3">
                <Sparkles className="w-3.5 h-3.5" />
                <span>STAGE 03 // UNDERSTAND</span>
              </div>
              <BlurText
                as="h2"
                text="Turn momentary confusion into clarity."
                className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#1D2421] dark:text-[#F4EBDD]"
              />
            </div>
            <p className="text-[#5C6660] dark:text-[#A39B8E] max-w-md text-sm sm:text-base leading-relaxed">
              Active check-ins verify comprehension at the exact moment a proof gets dense, paired with opt-in local attention pacing.
            </p>
          </div>

          {/* Role Capabilities: Student, Teacher, Admin */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                role: 'STUDENT WORKSPACE',
                title: 'Adaptive Playback & Guided Recall',
                desc: 'Resume exact timestamps, receive Socratic Graph RAG hints, complete micro-check-ins, and track Focus XP & spaced revision.',
              },
              {
                role: 'TEACHER STUDIO',
                title: 'Prerequisite Graphs & Friction Heatmaps',
                desc: 'Author modular courses, map concept prerequisites, and inspect anonymized cohort friction hotspots without raw video surveillance.',
              },
              {
                role: 'ADMIN & RESEARCH',
                title: 'Shadow-Mode ML & Enclave Governance',
                desc: 'Manage user roles, audit deterministic vs. Candidate B shadow telemetry, and enforce strict client-side WASM privacy boundaries.',
              },
            ].map((cap) => (
              <StaggerItem key={cap.role} className="h-full">
                <SpotlightCard
                  spotlightColor="rgba(217, 164, 65, 0.13)"
                  className="h-full p-6 rounded-3xl bg-[#F4EBDD] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2"
                >
                  <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#E76F45] dark:text-[#E6A65D]">
                    {cap.role}
                  </div>
                  <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                    {cap.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed">
                    {cap.desc}
                  </p>
                </SpotlightCard>
              </StaggerItem>
            ))}
          </StaggerGrid>

          {/* Part A: Interactive Micro-Intervention Check-In Lab (Demonstration) */}
          <div
            id="interactive"
            className="rounded-3xl bg-[#F4EBDD] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] shadow-[0_16px_44px_-18px_rgba(37,59,53,0.16)] dark:shadow-none p-6 sm:p-10"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-5 space-y-4 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E76F45] dark:text-[#E6A65D]">
                    INTERACTIVE DEMONSTRATION // TRY IT NOW
                  </span>
                  <span className="font-mono text-xs font-extrabold px-3 py-1 rounded-full bg-[#253B35] text-[#FAF6EE] dark:bg-[#E76F45]/20 dark:text-[#E6A65D] border border-[#253B35] dark:border-[#E76F45]/35">
                    +{quizXP} Focus XP
                  </span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                  Experience an adaptive check-in.
                </h3>
                <p className="text-sm text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed">
                  Instead of letting confusion compound during dense concepts, EduFlow surfaces a quick active-recall check-in right inside your flow.
                </p>
                <div className="image-hud-frame bg-[#121413]">
                  <img
                    src="/images/adaptive_quiz_activity.jpg"
                    alt="Interactive adaptive check-in activity preview"
                    className="w-full h-48 object-cover"
                  />
                  <div className="absolute top-3 left-3 font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#121413]/85 text-[#E6A65D] border border-[#E6A65D]/35">
                    ACTIVE RECALL // CHECK-IN
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 bg-[#FAF6EE] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm min-w-0">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                  <span className="font-mono text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">
                    CHECK-IN QUESTION // ALGORITHMS
                  </span>
                  {quizSubmitted && (
                    <button
                      type="button"
                      onClick={resetQuiz}
                      className="font-mono text-xs font-bold text-[#E76F45] dark:text-[#E6A65D] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <p className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                  What is the worst-case time complexity of Binary Search on a sorted array of n elements?
                </p>

                <div className="space-y-3">
                  {[
                    'O(n) — linear scan across elements',
                    'O(log n) — halving the search interval each step',
                    'O(n log n) — sorting before scanning',
                  ].map((option, idx) => {
                    const isSelected = quizSelectedOption === idx;
                    const isCorrect = idx === 1;
                    let btnStyle =
                      'bg-[#F4EBDD] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#E5DCCD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] hover:border-[#E76F45]';
                    if (quizSubmitted) {
                      if (isCorrect) {
                        btnStyle =
                          'bg-[#253B35]/10 dark:bg-[#E76F45]/20 border-2 border-[#253B35] dark:border-[#E6A65D] text-[#1D2421] dark:text-[#F4EBDD] font-bold';
                      } else if (isSelected) {
                        btnStyle =
                          'bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-400 dark:border-rose-500/60 text-[#1D2421] dark:text-rose-200';
                      }
                    }

                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => handleQuizAnswer(idx)}
                        className={`w-full text-left px-4 py-3.5 rounded-xl text-sm font-semibold transition-all cursor-pointer flex items-center justify-between gap-3 ${btnStyle}`}
                      >
                        <span>{option}</span>
                        {quizSubmitted && isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-[#253B35] dark:text-[#E6A65D] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {quizSubmitted && (
                  <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] text-xs sm:text-sm text-[#1D2421] dark:text-[#F4EBDD] font-medium">
                    {quizSelectedOption === 1 ? (
                      <span>
                        Correct (+25 Focus XP). Because each comparison eliminates half the remaining search space, tree height is log2(n).
                      </span>
                    ) : (
                      <span>
                        Not quite — Binary Search halves the interval on every comparison, yielding O(log n).
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Part B: Opt-In Signal Capture & Local Telemetry */}
          <div className="rounded-3xl bg-[#EFE3D0]/65 dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-6 sm:p-10 shadow-sm">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-5 min-w-0">
                <div className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#253B35] dark:text-[#E6A65D] px-3 py-1 rounded-full bg-[#FAF6EE] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] font-bold">
                  <Eye className="w-3.5 h-3.5" />
                  <span>Opt-In Signal Capture // Local WASM</span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] leading-tight">
                  Passive pacing cues, computed before leaving your tab.
                </h3>
                <p className="text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed">
                  If you choose to enable camera-assisted focus mode, MediaPipe WASM runs strictly inside browser memory. Raw frames are discarded immediately—no video leaves your machine, and the engine never claims clinical emotion diagnosis.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="p-4 rounded-2xl bg-[#FAF6EE] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E]">
                    <div className="font-mono text-xs text-[#E76F45] dark:text-[#E6A65D] font-bold mb-1">PRIVACY BOUNDARY</div>
                    <div className="text-sm font-semibold text-[#1D2421] dark:text-[#F4EBDD]">Browser RAM Only</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#FAF6EE] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E]">
                    <div className="font-mono text-xs text-[#253B35] dark:text-[#D9A441] font-bold mb-1">STUDENT CONTROL</div>
                    <div className="text-sm font-semibold text-[#1D2421] dark:text-[#F4EBDD]">1-Click Disable Anytime</div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0">
                <div className="image-hud-frame bg-[#121413]">
                  <img
                    src="/images/learner_attention_hud.jpg"
                    alt="EduFlow local attention telemetry HUD illustration"
                    className="w-full h-64 sm:h-80 object-cover opacity-95"
                  />
                  <div
                    aria-hidden="true"
                    className="scanline-laser-sweep absolute inset-x-0 h-10 bg-gradient-to-b from-transparent via-[#E76F45]/30 to-transparent pointer-events-none"
                  />
                  <div className="absolute top-3 left-3 font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#121413]/90 text-[#E6A65D] border border-[#E6A65D]/35">
                    ILLUSTRATIVE HUD // OPT-IN WASM
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 04 — GET ASSISTANCE: CINEMATIC GRAPHITE (#121413, #1C1F1D, #E76F45, #E6A65D)
          ===================================================================== */}
      <section
        id="assistance"
        className="py-24 relative bg-[#121413] text-[#F4EBDD] border-t border-[#2C312E] overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute -top-24 right-0 w-[32rem] h-[32rem] rounded-full bg-[#E76F45]/12 blur-[130px] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute bottom-0 -left-24 w-[28rem] h-[28rem] rounded-full bg-[#E6A65D]/10 blur-[120px] pointer-events-none"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.18em] px-3 py-1 rounded-full bg-[#E76F45]/15 text-[#E6A65D] border border-[#E76F45]/35 mb-3">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>STAGE 04 // GET ASSISTANCE</span>
              </div>
              <BlurText
                as="h2"
                text="Socratic AI assistance when concepts stall."
                className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F4EBDD]"
              />
            </div>
            <p className="text-[#E5DCCD]/80 max-w-md text-sm sm:text-base leading-relaxed">
              Four connected stages turn passive playback into a student-controlled loop grounded in transcript timestamps and prerequisite links.
            </p>
          </div>

          {/* Socratic AI Tutor Preview Card */}
          <div className="rounded-3xl bg-[#1C1F1D]/95 border border-[#2C312E] p-6 sm:p-10 shadow-[0_20px_50px_-16px_rgba(0,0,0,0.75)]">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 min-w-0">
                <div className="image-hud-frame bg-[#121413] !border-[#2C312E]">
                  <img
                    src="/images/socratic_ai_tutor.jpg"
                    alt="Socratic AI Tutor contextual guidance preview"
                    className="w-full h-64 sm:h-72 object-cover"
                  />
                  <div className="absolute top-3 left-3 font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#121413]/90 text-[#E6A65D] border border-[#E6A65D]/35">
                    SOCRATIC AI // GRAPH RAG
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-5 min-w-0">
                <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#E6A65D]">
                  GROUNDED HELP // ZERO SPOILERS
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#F4EBDD] leading-tight">
                  Guided hints anchored to the exact timestamp you paused.
                </h3>
                <p className="text-sm sm:text-base text-[#E5DCCD]/80 leading-relaxed">
                  Instead of dumping generic chat completions, EduFlow traces prerequisite concepts across your course graph to offer analogies, visual Mermaid summaries, and focused hints right where you need clarity.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  {[
                    { label: 'Timestamp Cited', sub: 'Transcript grounded' },
                    { label: 'Prereq Tracing', sub: 'Upstream context' },
                    { label: 'Socratic Prompts', sub: 'Builds recall' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3.5 rounded-2xl bg-[#121413] border border-[#2C312E]"
                    >
                      <div className="text-xs font-bold text-[#F4EBDD]">{item.label}</div>
                      <div className="font-mono text-[10px] text-[#E6A65D] mt-0.5">{item.sub}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4-Stage Cognitive Circuit Hub */}
          <div className="relative rounded-3xl bg-[#1C1F1D]/95 border border-[#2C312E] p-6 sm:p-10 shadow-[0_20px_50px_-16px_rgba(0,0,0,0.75)] overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-10 pb-5 border-b border-[#2C312E]">
              <div>
                <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#E6A65D]">
                  CIRCUIT TOPOLOGY // 4-STAGE FEEDBACK LOOP
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#F4EBDD] mt-1">
                  Connected Cognitive Circuit
                </h3>
              </div>
              <span className="font-mono text-xs font-bold text-[#E6A65D] px-3 py-1.5 rounded-full bg-[#121413] border border-[#E6A65D]/35 self-start sm:self-auto">
                SIGNAL FLOW ACTIVE
              </span>
            </div>

            <div className="relative">
              <svg
                aria-hidden="true"
                viewBox="0 0 1000 320"
                className="hidden lg:block absolute inset-0 w-full h-full pointer-events-none z-0"
                preserveAspectRatio="none"
              >
                <path d="M 240 80 L 420 80 L 500 160" fill="none" stroke="rgba(231,111,69,0.22)" strokeWidth="2" />
                <path d="M 760 80 L 580 80 L 500 160" fill="none" stroke="rgba(230,166,93,0.22)" strokeWidth="2" />
                <path d="M 240 240 L 420 240 L 500 160" fill="none" stroke="rgba(217,164,65,0.22)" strokeWidth="2" />
                <path d="M 760 240 L 580 240 L 500 160" fill="none" stroke="rgba(230,166,93,0.22)" strokeWidth="2" />

                <path d="M 240 80 L 420 80 L 500 160" fill="none" stroke="#E76F45" strokeWidth="2.5" className="ef-circuit-pulse" />
                <path d="M 760 80 L 580 80 L 500 160" fill="none" stroke="#E6A65D" strokeWidth="2.5" className="ef-circuit-pulse ef-circuit-pulse-delay-1" />
                <path d="M 240 240 L 420 240 L 500 160" fill="none" stroke="#D9A441" strokeWidth="2.5" className="ef-circuit-pulse ef-circuit-pulse-delay-2" />
                <path d="M 760 240 L 580 240 L 500 160" fill="none" stroke="#E6A65D" strokeWidth="2.5" className="ef-circuit-pulse ef-circuit-pulse-delay-3" />
              </svg>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-6 items-center relative z-10">
                <div className="lg:col-span-4 space-y-5">
                  {[circuitNodes[0], circuitNodes[2]].map((node) => {
                    const Icon = node.icon;
                    return (
                      <SpotlightCard
                        key={node.num}
                        spotlightColor="rgba(230, 166, 93, 0.14)"
                        className={`p-5 rounded-2xl bg-[#121413] border ${node.border}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className={`font-mono text-xs font-bold tracking-widest ${node.accent}`}>
                            {node.num} // {node.title}
                          </span>
                          <div className={`w-8 h-8 rounded-lg ${node.glow} ${node.accent} flex items-center justify-center`}>
                            <Icon className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="font-display text-lg font-bold text-[#F4EBDD] mb-1">
                          {node.subtitle}
                        </div>
                        <p className="text-xs sm:text-sm text-[#E5DCCD]/80 leading-relaxed">
                          {node.detail}
                        </p>
                      </SpotlightCard>
                    );
                  })}
                </div>

                <div className="lg:col-span-4 flex flex-col items-center justify-center py-4">
                  <div className="w-48 h-48 sm:w-52 sm:h-52 rounded-3xl bg-gradient-to-br from-[#242825] to-[#121413] border border-[#E76F45]/45 shadow-[0_0_44px_rgba(231,111,69,0.2)] ring-1 ring-[#E6A65D]/30 flex flex-col items-center justify-center text-center p-5">
                    <div className="w-12 h-12 rounded-2xl bg-[#E76F45]/15 border border-[#E76F45]/40 flex items-center justify-center text-[#E6A65D] mb-3">
                      <Brain className="w-6 h-6" />
                    </div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E6A65D]">
                      AI CORE // ENGINE
                    </div>
                    <div className="font-display text-lg font-extrabold text-[#F4EBDD] mt-1">
                      Adaptive Orchestrator
                    </div>
                    <div className="font-mono text-[11px] text-[#A39B8E] mt-1">
                      Graph RAG + Pacing State
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 space-y-5">
                  {[circuitNodes[1], circuitNodes[3]].map((node) => {
                    const Icon = node.icon;
                    return (
                      <SpotlightCard
                        key={node.num}
                        spotlightColor="rgba(231, 111, 69, 0.14)"
                        className={`p-5 rounded-2xl bg-[#121413] border ${node.border}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className={`font-mono text-xs font-bold tracking-widest ${node.accent}`}>
                            {node.num} // {node.title}
                          </span>
                          <div className={`w-8 h-8 rounded-lg ${node.glow} ${node.accent} flex items-center justify-center`}>
                            <Icon className="w-4 h-4" />
                          </div>
                        </div>
                        <div className="font-display text-lg font-bold text-[#F4EBDD] mb-1">
                          {node.subtitle}
                        </div>
                        <p className="text-xs sm:text-sm text-[#E5DCCD]/80 leading-relaxed">
                          {node.detail}
                        </p>
                      </SpotlightCard>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 05 — IMPROVE: CINEMATIC GRAPHITE PATHWAYS (#1C1F1D, #242825, #E6A65D, #E76F45)
          + CLIENT-SIDE PRIVACY ENCLAVE & RESEARCH STATUS (WARM EDITORIAL)
          ===================================================================== */}
      <section
        id="improve"
        className="py-24 relative bg-[#1C1F1D] text-[#F4EBDD] border-t border-[#2C312E] overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute -top-24 -left-24 w-[30rem] h-[30rem] rounded-full bg-[#E6A65D]/10 blur-[130px] pointer-events-none"
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left: Framed 3D Knowledge Sphere */}
            <div className="lg:col-span-6 min-w-0">
              <div className="rounded-3xl bg-[#242825]/90 border border-[#2C312E] p-5 sm:p-6 shadow-[0_18px_44px_-18px_rgba(0,0,0,0.75)]">
                <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-[#2C312E]">
                  <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E6A65D]">
                    STAGE 05 // KNOWLEDGE PATHWAYS
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#E5DCCD]/80">
                    DRAG TO ORBIT
                  </span>
                </div>
                <div className="h-[360px] sm:h-[420px] rounded-2xl bg-[#121413] border border-[#2C312E] py-2 relative flex items-center justify-center overflow-hidden">
                  <KnowledgeSphere3D primaryRgb="231, 111, 69" secondaryRgb="230, 166, 93" />
                </div>
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3 mt-4 text-center font-mono text-[11px] font-bold">
                  <div className="py-2 px-2 rounded-xl bg-[#121413] border border-[#E6A65D]/30 text-[#E6A65D]">
                    Concept Nodes
                  </div>
                  <div className="py-2 px-2 rounded-xl bg-[#121413] border border-[#2C312E] text-[#F4EBDD]">
                    Prereq Edges
                  </div>
                  <div className="py-2 px-2 rounded-xl bg-[#121413] border border-[#E76F45]/35 text-[#E76F45]">
                    Spaced Recall
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Adaptive Improvement Topology */}
            <div className="lg:col-span-6 space-y-5 min-w-0">
              <div>
                <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.18em] px-3 py-1 rounded-full bg-[#E76F45]/15 text-[#E6A65D] border border-[#E76F45]/35 mb-3">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>STAGE 05 // IMPROVE</span>
                </div>
                <BlurText
                  as="h2"
                  text="Connected mastery, never isolated video clips."
                  className="font-display text-3xl sm:text-4xl font-extrabold text-[#F4EBDD] leading-tight"
                />
              </div>

              <div className="space-y-4 pt-2">
                <div className="p-5 rounded-2xl bg-[#242825]/85 border border-[#2C312E] hover:border-[#E6A65D]/50 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-xs font-bold text-[#E6A65D]">NODE 01 // GRAPH RAG</span>
                    <Compass className="w-4 h-4 text-[#E6A65D]" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#F4EBDD] mb-1">
                    Prerequisite Knowledge Tracing
                  </h3>
                  <p className="text-sm text-[#E5DCCD]/80">
                    Every module maps directly to upstream fundamentals so revision plans target the exact root gap.
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-[#242825]/85 border border-[#2C312E] hover:border-[#E6A65D]/50 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-xs font-bold text-[#E6A65D]">NODE 02 // PACING TELEMETRY</span>
                    <Eye className="w-4 h-4 text-[#E6A65D]" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#F4EBDD] mb-1">
                    Visibility-Safe Session Signals
                  </h3>
                  <p className="text-sm text-[#E5DCCD]/80">
                    Tab visibility, playback pauses, and optional local cues combine cleanly—never penalizing background tabs.
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-[#242825]/85 border border-[#2C312E] hover:border-[#E6A65D]/50 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-mono text-xs font-bold text-[#E76F45]">NODE 03 // SPACED REVISION</span>
                    <Sparkles className="w-4 h-4 text-[#E76F45]" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#F4EBDD] mb-1">
                    Personalized Practice Loops
                  </h3>
                  <p className="text-sm text-[#E5DCCD]/80">
                    The Personalization Hub curates targeted micro-practice based on your demonstrated quiz evidence.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Client-Side Privacy Enclave & Honest ML Status Sub-Panel (Warm Editorial Card) */}
          <div
            id="privacy"
            className="rounded-3xl bg-[#F4EBDD] dark:bg-[#121413] border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] p-6 sm:p-10 shadow-xl"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-6 space-y-5 min-w-0">
                <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-[#253B35] dark:text-[#E6A65D] px-3 py-1 rounded-full bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E]">
                  <ShieldCheck className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                  <span>CLIENT-SIDE PRIVACY ENCLAVE</span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] leading-tight">
                  Your camera is optional, and frames never leave your machine.
                </h3>
                <p className="text-sm sm:text-base text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed">
                  Privacy is enforced architecturally, not merely promised in a policy. Raw video frames remain inside volatile browser memory and are discarded the millisecond local inference finishes.
                </p>

                <div className="space-y-3 pt-1">
                  {[
                    'Webcam tracking is opt-in and toggleable in one click.',
                    'Zero JPEG, WebM, or raw pixel frames ever cross the network.',
                    'Hardware unplug & tab-switch events pause telemetry automatically.',
                    'Candidate B (RESEARCH_CANDIDATE) runs strictly in shadow mode—production pacing remains deterministic and transparent.',
                  ].map((item) => (
                    <div key={item} className="flex items-start gap-3 text-sm font-medium text-[#1D2421] dark:text-[#F4EBDD]">
                      <CheckCircle2 className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0">
                <div className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-5 sm:p-6 space-y-3 shadow-sm">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                    <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#253B35] dark:text-[#E6A65D]">
                      CLIENT RAM SANDBOX
                    </span>
                    <Lock className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                  </div>

                  {[
                    { step: '01', label: 'Optional Webcam Stream', status: 'Browser RAM Only', tone: 'text-[#E76F45] dark:text-[#F0835A]' },
                    { step: '02', label: 'MediaPipe WASM Landmarks', status: 'Local Tab Compute', tone: 'text-[#253B35] dark:text-[#E6A65D]' },
                    { step: '03', label: 'Raw Frame Buffer', status: 'Immediately Discarded', tone: 'text-[#1D2421] dark:text-[#F4EBDD]' },
                    { step: '04', label: 'Candidate B ML Model', status: 'RESEARCH_CANDIDATE (Shadow)', tone: 'text-[#D9A441] dark:text-[#E6A65D]' },
                  ].map((row) => (
                    <div
                      key={row.step}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4 p-3.5 rounded-xl bg-[#F4EBDD] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-bold text-[#5C6660] dark:text-[#A39B8E]">{row.step}</span>
                        <span className="font-semibold text-sm text-[#1D2421] dark:text-[#F4EBDD] truncate">{row.label}</span>
                      </div>
                      <span className={`font-mono text-xs font-bold whitespace-nowrap ${row.tone}`}>
                        {row.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          STAGE 06 — ACHIEVE: OUTCOMES, FAQ & LAUNCH PORTAL (WARM EDITORIAL)
          Warm Beige #F4EBDD -> Cream #FAF6EE -> Sand #EFE3D0
          ===================================================================== */}
      <section
        id="achieve"
        className="py-24 relative bg-gradient-to-b from-[#F4EBDD] via-[#FAF6EE] to-[#EFE3D0] dark:from-[#121413] dark:via-[#171A18] dark:to-[#1C1F1D] text-[#1D2421] dark:text-[#F4EBDD] border-t border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35 mb-4">
              <Award className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>STAGE 06 // ACHIEVE</span>
            </div>
            <BlurText
              as="h2"
              text="Verify mastery and step forward."
              className="font-display text-3xl sm:text-5xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight"
            />
            <p className="text-sm sm:text-base text-[#5C6660] dark:text-[#A39B8E] max-w-2xl mx-auto mt-3">
              Every module culminates in clear comprehension milestones, proctored assessment readiness, and everything you need answered upfront.
            </p>
          </div>

          {/* 3 Achievement Milestones */}
          <StaggerGrid className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-14">
            {[
              {
                kicker: 'MILESTONE 01',
                title: 'Verified Concept Mastery',
                desc: 'Track demonstrated quiz performance and prerequisite completion across courses.',
              },
              {
                kicker: 'MILESTONE 02',
                title: 'Proctored Readiness',
                desc: 'Timed final assessments validate mastery with transparent rules and retake clarity.',
              },
              {
                kicker: 'MILESTONE 03',
                title: 'Momentum & XP Streaks',
                desc: 'Earn Focus XP from interactive check-ins and build steady daily study consistency.',
              },
            ].map((card) => (
              <StaggerItem key={card.kicker} className="h-full">
                <SpotlightCard
                  spotlightColor="rgba(231, 111, 69, 0.12)"
                  className="h-full p-6 rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] shadow-[0_8px_24px_-12px_rgba(37,59,53,0.12)] dark:shadow-none"
                >
                  <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#E76F45] dark:text-[#E6A65D] mb-2">
                    {card.kicker}
                  </div>
                  <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mb-1.5">
                    {card.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
                    {card.desc}
                  </p>
                </SpotlightCard>
              </StaggerItem>
            ))}
          </StaggerGrid>

          {/* FAQ Accordion */}
          <div id="faq" className="mb-16">
            <div className="flex items-center justify-center gap-2 font-mono text-xs font-bold uppercase tracking-widest text-[#253B35] dark:text-[#E6A65D] mb-6">
              <HelpCircle className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>FREQUENTLY ASKED QUESTIONS</span>
            </div>

            <div className="space-y-3">
              {faqs.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 cursor-pointer hover:bg-[#EFE3D0]/60 dark:hover:bg-[#242825] transition-colors"
                    >
                      <span className="font-display font-bold text-base sm:text-lg text-[#1D2421] dark:text-[#F4EBDD]">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-[#E76F45] dark:text-[#E6A65D] shrink-0 transition-transform duration-300 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={prefersReduced ? false : { opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
                          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="px-6 pb-5 text-sm text-[#2D3632]/85 dark:text-[#E5DCCD]/80 leading-relaxed border-t border-[#E2D5C1] dark:border-[#2C312E] pt-4">
                            {item.a}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Launch Portal CTA Card (Returns to EduFlow Book Identity) */}
          <div className="rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-8 sm:p-12 shadow-[0_24px_60px_-20px_rgba(37,59,53,0.2)] dark:shadow-2xl relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#E76F45]/60 to-transparent"
            />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-4 flex justify-center">
                <div className="w-52 sm:w-56">
                  <AnimatedBook
                    title="EduFlow"
                    subtitle="Your Living Notebook"
                    badge="FINAL CHAPTER"
                    description="Open your account to turn passive study hours into connected, durable understanding."
                    variant="resting"
                    accent="forest"
                    showLeafWatermark
                    interactive
                  />
                </div>
              </div>
              <div className="lg:col-span-8 text-center lg:text-left">
                <div className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-[#E76F45] dark:text-[#E6A65D] mb-3">
                  READY TO BEGIN THE JOURNEY?
                </div>
                <h3 className="font-display text-3xl sm:text-4xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mb-4">
                  Step into your personalized workspace.
                </h3>
                <p className="text-[#5C6660] dark:text-[#A39B8E] max-w-xl mx-auto lg:mx-0 mb-8">
                  Create your free EduFlow 2.0 account and explore adaptive courses, Graph RAG tutoring, and opt-in local focus support.
                </p>
                <div className="flex flex-wrap justify-center lg:justify-start gap-4">
                  <MagnetButton>
                    <Link
                      to="/register"
                      className="inline-flex items-center gap-2 bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] font-extrabold px-7 py-3.5 rounded-full shadow-lg shadow-[#253B35]/20 transition-all hover:scale-[1.02]"
                    >
                      Create Free Account
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </MagnetButton>
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-2 bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] border border-[#D5C5AE] dark:border-[#3B423E] font-semibold px-7 py-3.5 rounded-full transition-colors"
                  >
                    Sign In
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Warm Editorial Footer */}
      <footer className="bg-[#FAF6EE] dark:bg-[#121413] border-t border-[#E2D5C1] dark:border-[#2C312E] py-10 text-[#5C6660] dark:text-[#A39B8E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <Brain className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
            <span className="font-display font-bold text-[#1D2421] dark:text-[#F4EBDD]">EduFlow 2.0</span>
            <span className="text-[#D5C5AE] dark:text-[#2C312E]">|</span>
            <span className="font-mono">Adaptive Learning & Graph RAG</span>
          </div>
          <div className="flex items-center gap-5 font-mono">
            <button
              type="button"
              onClick={() => scrollToSection('privacy')}
              className="hover:text-[#E76F45] dark:hover:text-[#E6A65D] cursor-pointer transition-colors"
            >
              Privacy Enclave
            </button>
            <Link to="/login" className="hover:text-[#E76F45] dark:hover:text-[#E6A65D] transition-colors">
              Student Login
            </Link>
            <Link to="/register" className="hover:text-[#E76F45] dark:hover:text-[#E6A65D] transition-colors">
              Register
            </Link>
          </div>
        </div>
      </footer>

      {/* Floating Journey Stage Director Pill */}
      <div className="hidden lg:flex fixed bottom-5 left-1/2 -translate-x-1/2 z-40 items-center gap-1 px-3 py-1.5 rounded-full backdrop-blur-xl bg-[#FAF6EE]/95 dark:bg-[#1C1F1D]/95 border border-[#D5C5AE] dark:border-[#2C312E] text-[#1D2421] dark:text-[#E5DCCD] shadow-[0_12px_32px_-8px_rgba(37,59,53,0.22)] dark:shadow-xl">
        <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#E76F45] dark:text-[#E6A65D] px-2">
          JOURNEY
        </span>
        {JOURNEY_STAGES.map((stage) => {
          const isActive = activeStage === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => scrollToSection(stage.id)}
              className={`font-mono text-[11px] px-2.5 py-1 rounded-full transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#253B35] text-[#FAF6EE] dark:bg-[#E76F45] dark:text-[#121413] font-bold shadow-sm'
                  : 'opacity-75 hover:opacity-100 hover:bg-[#EFE3D0] dark:hover:bg-[#242825]'
              }`}
            >
              {stage.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
