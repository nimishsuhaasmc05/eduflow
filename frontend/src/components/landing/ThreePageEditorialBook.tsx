import React, { useRef, useState } from 'react';
import {
  motion,
  useScroll,
  useTransform,
  useSpring,
  useMotionValueEvent,
  useReducedMotion,
} from 'framer-motion';
import { BookOpen, Compass, Brain, TrendingUp, ShieldCheck } from 'lucide-react';

interface BookPageSpec {
  id: string;
  num: string;
  title: string;
  subtitle: string;
  summary: string;
  tag: string;
  icon: React.ComponentType<{ className?: string }>;
}

const BOOK_PAGES: BookPageSpec[] = [
  {
    id: 'page-1-discover',
    num: '01',
    title: 'Discover',
    subtitle: 'Guided Video & Concept Flow',
    summary:
      'EduFlow connects structured video lessons, prerequisite concepts, and interactive moments into one living study notebook.',
    tag: 'Structured Curiosity',
    icon: Compass,
  },
  {
    id: 'page-2-understand',
    num: '02',
    title: 'Understand',
    subtitle: 'Activity & Optional Local Signals',
    summary:
      'Quiz responses, pacing, and optional in-browser cues help surface timely Socratic support—never diagnosing emotions or grading mood.',
    tag: 'Optional • Local RAM Only',
    icon: Brain,
  },
  {
    id: 'page-3-grow',
    num: '03',
    title: 'Grow',
    subtitle: 'Clear Progress & Revision',
    summary:
      'Gentle 3-question check-ins and spaced revision insights help students and teachers see where understanding is taking root.',
    tag: 'Shared Learning Clarity',
    icon: TrendingUp,
  },
];

export const ThreePageEditorialBook: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const prefersReduced = useReducedMotion();
  const [activePage, setActivePage] = useState<number>(1);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end end'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 105,
    damping: 22,
    restDelta: 0.001,
  });

  useMotionValueEvent(smoothProgress, 'change', (latest) => {
    if (latest < 0.36) {
      if (activePage !== 1) setActivePage(1);
    } else if (latest < 0.68) {
      if (activePage !== 2) setActivePage(2);
    } else {
      if (activePage !== 3) setActivePage(3);
    }
  });

  // Real physical double-sided sheet rotations (0deg on right -> -179deg landed on left)
  const coverTurnY = useTransform(smoothProgress, [0.02, 0.2], [0, -179]);
  const leaf1TurnY = useTransform(smoothProgress, [0.28, 0.52], [0, -178]);
  const leaf2TurnY = useTransform(smoothProgress, [0.58, 0.82], [0, -177]);

  // Subtle dynamic z-index swap halfway through turn so turning leaves stack naturally on both sides
  const leaf1Z = useTransform(smoothProgress, (v) => (v < 0.4 ? 30 : 20));
  const leaf2Z = useTransform(smoothProgress, (v) => (v < 0.7 ? 20 : 30));
  const coverZ = useTransform(smoothProgress, (v) => (v < 0.11 ? 40 : 10));

  // Closed book centers its right-half cover via translateX(-25%), then glides to 0% as it opens
  const bookCenterX = useTransform(smoothProgress, [0.02, 0.2], ['-24%', '0%']);
  const bookTiltX = useTransform(smoothProgress, [0, 0.5, 1], [6, 3, 1]);

  const jumpToPage = (pageNum: number) => {
    setActivePage(pageNum);
    const el = sectionRef.current;
    if (!el || prefersReduced) return;
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
    const targetRatio = pageNum === 1 ? 0.23 : pageNum === 2 ? 0.55 : 0.88;
    window.scrollTo({
      top: top + scrollable * targetRatio,
      behavior: 'smooth',
    });
  };

  if (prefersReduced) {
    return (
      <section
        aria-label="Three-Page Editorial Book"
        className="py-16 px-4 sm:px-6 lg:px-8 bg-[#EFE3D0]/65 dark:bg-[#171A18] border-y border-[#E2D5C1] dark:border-[#2C312E]"
      >
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-8">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#E76F45] dark:text-[#E6A65D]">
              EDUFLOW CODEX • THREE PAGES
            </span>
            <h2 className="font-display text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] mt-1">
              Discover. Understand. Grow.
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {BOOK_PAGES.map((page) => {
              const Icon = page.icon;
              return (
                <article
                  key={page.id}
                  className="rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <span className="font-mono text-xs font-bold text-[#E76F45] dark:text-[#E6A65D]">
                        PAGE {page.num}
                      </span>
                      <Icon className="w-5 h-5 text-[#253B35] dark:text-[#E6A65D]" />
                    </div>
                    <h3 className="font-display text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
                      {page.title}
                    </h3>
                    <p className="text-xs font-semibold text-[#5C6660] dark:text-[#A39B8E] mt-1 mb-3">
                      {page.subtitle}
                    </p>
                    <p className="text-sm text-[#2D3632] dark:text-[#E5DCCD]/90 leading-relaxed">
                      {page.summary}
                    </p>
                  </div>
                  <div className="mt-5 pt-3 border-t border-[#E2D5C1] dark:border-[#2C312E] font-mono text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
                    {page.tag}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      id="editorial-codex"
      aria-label="Interactive Three-Page Editorial Book"
      className="relative min-h-[280vh] md:min-h-[310vh] bg-[#EFE3D0]/60 dark:bg-[#151816] border-y border-[#E2D5C1] dark:border-[#2C312E]"
    >
      {/* Pinned Viewport Stage */}
      <div className="sticky top-14 sm:top-16 min-h-[calc(100vh-4rem)] flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8 overflow-x-clip">
        <div className="max-w-5xl mx-auto w-full">
          {/* Header + Page Stepper */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#E76F45] dark:text-[#E6A65D] mb-2">
                <BookOpen className="w-3.5 h-3.5" />
                <span>SCROLL-DRIVEN CODEX</span>
              </div>
              <h2 className="font-display text-2xl sm:text-4xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
                Three Pages of EduFlow
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Book pages">
              {BOOK_PAGES.map((p, idx) => {
                const pageNum = idx + 1;
                const isActive = activePage === pageNum;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => jumpToPage(pageNum)}
                    className={`px-3.5 py-1.5 rounded-full font-mono text-xs font-bold transition-all cursor-pointer border ${
                      isActive
                        ? 'bg-[#253B35] text-[#FAF6EE] border-[#253B35] dark:bg-[#E76F45] dark:text-[#121413] dark:border-[#E76F45] shadow-sm'
                        : 'bg-[#FAF6EE]/90 dark:bg-[#1C1F1D] text-[#5C6660] dark:text-[#A39B8E] border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]'
                    }`}
                  >
                    {p.num} {p.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desktop / Tablet Real-World 3D Double-Sided Page-Turn Book */}
          <div className="hidden md:block relative mx-auto max-w-4xl" style={{ perspective: '2200px' }}>
            <motion.div
              style={{ x: bookCenterX, rotateX: bookTiltX, transformStyle: 'preserve-3d' }}
              className="relative w-full h-[410px] rounded-2xl p-2.5"
            >
              {/* Back Cover Shell (visible once cover opens) */}
              <div className="absolute inset-0 rounded-2xl bg-[#253B35] dark:bg-[#121413] border border-[#1D2421] dark:border-[#2C312E] shadow-[0_32px_68px_-22px_rgba(29,36,33,0.45)]" />

              {/* Layered Paper Edge Thickness */}
              <div
                aria-hidden="true"
                className="absolute -bottom-2 left-3 right-3 h-2.5 rounded-b-lg bg-gradient-to-b from-[#EFE3D0] via-[#D5C5AE] to-[#8C5835]/60 border-x border-b border-[#1D2421]/50 pointer-events-none"
              />

              {/* Center Spine Gutter */}
              <div
                aria-hidden="true"
                className="absolute inset-y-2 left-1/2 -translate-x-1/2 w-5 bg-gradient-to-r from-[#1D2421]/45 via-[#121413]/75 to-[#1D2421]/45 z-50 pointer-events-none rounded-sm"
              />

              {/* Base Left Parchment (Ex Libris underneath turned leaves) */}
              <div className="absolute inset-y-2.5 left-2.5 right-1/2 rounded-l-xl bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-8 flex flex-col justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#5C6660]">
                  EduFlow Archive • Vol. I
                </span>
                <div className="text-center">
                  <span className="font-display text-xl font-bold text-[#253B35]">Ex Libris</span>
                  <p className="text-xs text-[#5C6660] mt-1">From leaf veins to living pathways.</p>
                </div>
                <span className="font-mono text-[10px] text-[#5C6660]">Folio I — III</span>
              </div>

              {/* Base Right Parchment = Page 3 Right (Grow Visual) */}
              <div className="absolute inset-y-2.5 left-1/2 right-2.5 rounded-r-xl bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] p-8 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                    {BOOK_PAGES[2].tag}
                  </span>
                  <TrendingUp className="w-5 h-5 text-[#253B35]" />
                </div>
                <div className="my-auto py-4 px-5 rounded-xl bg-[#FAF6EE] border border-[#E2D5C1] text-center">
                  <div className="font-display text-3xl font-extrabold text-[#1D2421]">3-Step Loop</div>
                  <div className="text-xs text-[#5C6660] mt-1">Check-ins • Revision • Teacher Clarity</div>
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-[#5C6660]">
                  <span>Page 3 / 3</span>
                  <span>Scroll to continue ↓</span>
                </div>
              </div>

              {/* ── LEAF 2 (Double-Sided): Front = Page 2 Right (Understand) | Back = Page 3 Left (03 Grow) ── */}
              <motion.div
                style={{
                  rotateY: leaf2TurnY,
                  zIndex: leaf2Z,
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                }}
                className="absolute inset-y-2.5 left-1/2 right-2.5 pointer-events-none"
              >
                {/* Front Face: Page 2 Right */}
                <div
                  className="absolute inset-0 rounded-r-xl bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-l border-[#D5C5AE] p-8 flex flex-col justify-between shadow-[-10px_0_24px_rgba(29,36,33,0.12)]"
                  style={{ backfaceVisibility: 'hidden' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                      {BOOK_PAGES[1].tag}
                    </span>
                    <Brain className="w-5 h-5 text-[#253B35]" />
                  </div>
                  <div className="my-auto py-4 px-5 rounded-xl bg-[#FAF6EE] border border-[#E2D5C1] space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#253B35]">
                      <ShieldCheck className="w-4 h-4 text-[#E76F45]" />
                      <span>No Emotion Diagnosis • No Penalties</span>
                    </div>
                    <p className="text-xs text-[#5C6660]">
                      60s sustained friction threshold &bull; 300s cooldown
                    </p>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#5C6660]">
                    <span>Page 2 / 3</span>
                    <span>Turn for Page 3 →</span>
                  </div>
                </div>

                {/* Back Face: Page 3 Left (03 Grow) */}
                <div
                  className="absolute inset-0 rounded-l-xl bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-8 flex flex-col justify-between shadow-[10px_0_24px_rgba(29,36,33,0.12)]"
                  style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                >
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                    CHAPTER {BOOK_PAGES[2].num}
                  </span>
                  <div>
                    <h3 className="font-display text-4xl font-extrabold text-[#1D2421]">
                      {BOOK_PAGES[2].title}
                    </h3>
                    <p className="text-sm font-semibold text-[#E76F45] mt-1 mb-3">
                      {BOOK_PAGES[2].subtitle}
                    </p>
                    <p className="text-sm text-[#2D3632] leading-relaxed">{BOOK_PAGES[2].summary}</p>
                  </div>
                  <span className="font-mono text-[10px] text-[#5C6660]">Folio III • Progress</span>
                </div>
              </motion.div>

              {/* ── LEAF 1 (Double-Sided): Front = Page 1 Right (Discover) | Back = Page 2 Left (02 Understand) ── */}
              <motion.div
                style={{
                  rotateY: leaf1TurnY,
                  zIndex: leaf1Z,
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                }}
                className="absolute inset-y-2.5 left-1/2 right-2.5 pointer-events-none"
              >
                {/* Front Face: Page 1 Right */}
                <div
                  className="absolute inset-0 rounded-r-xl bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-l border-[#D5C5AE] p-8 flex flex-col justify-between shadow-[-12px_0_26px_rgba(29,36,33,0.14)]"
                  style={{ backfaceVisibility: 'hidden' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                      {BOOK_PAGES[0].tag}
                    </span>
                    <Compass className="w-5 h-5 text-[#253B35]" />
                  </div>
                  <div className="my-auto py-4 px-5 rounded-xl bg-[#FAF6EE] border border-[#E2D5C1] text-center">
                    <div className="font-display text-2xl font-extrabold text-[#1D2421]">
                      Concept Pathways
                    </div>
                    <div className="text-xs text-[#5C6660] mt-1">
                      Video lessons linked to prerequisite knowledge nodes
                    </div>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#5C6660]">
                    <span>Page 1 / 3</span>
                    <span>Turn for Page 2 →</span>
                  </div>
                </div>

                {/* Back Face: Page 2 Left (02 Understand) */}
                <div
                  className="absolute inset-0 rounded-l-xl bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-8 flex flex-col justify-between shadow-[10px_0_24px_rgba(29,36,33,0.12)]"
                  style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                >
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                    CHAPTER {BOOK_PAGES[1].num}
                  </span>
                  <div>
                    <h3 className="font-display text-4xl font-extrabold text-[#1D2421]">
                      {BOOK_PAGES[1].title}
                    </h3>
                    <p className="text-sm font-semibold text-[#E76F45] mt-1 mb-3">
                      {BOOK_PAGES[1].subtitle}
                    </p>
                    <p className="text-sm text-[#2D3632] leading-relaxed">{BOOK_PAGES[1].summary}</p>
                  </div>
                  <span className="font-mono text-[10px] text-[#5C6660]">Folio II • Intelligence</span>
                </div>
              </motion.div>

              {/* ── FRONT COVER (Double-Sided): Front = Codex Cover | Back = Page 1 Left (01 Discover) ── */}
              <motion.div
                style={{
                  rotateY: coverTurnY,
                  zIndex: coverZ,
                  transformOrigin: 'left center',
                  transformStyle: 'preserve-3d',
                }}
                className="absolute inset-y-2.5 left-1/2 right-2.5 pointer-events-none"
              >
                {/* Front Cover */}
                <div
                  className="absolute inset-0 rounded-r-xl bg-gradient-to-br from-[#253B35] via-[#1D2421] to-[#121413] border border-[#D9A441]/45 p-8 flex flex-col items-center justify-center text-center shadow-2xl"
                  style={{ backfaceVisibility: 'hidden' }}
                >
                  <div className="w-full h-full rounded-lg border border-[#D9A441]/50 p-6 flex flex-col items-center justify-center">
                    <div className="w-10 h-10 rounded-full border border-[#D9A441]/70 bg-[#121413]/50 flex items-center justify-center mb-3">
                      <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-[#E76F45] to-[#D9A441]" />
                    </div>
                    <span className="font-display text-2xl font-bold text-[#F4EBDD]">
                      Edu<span className="text-[#D9A441]">Flow</span>
                    </span>
                    <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-[#D9A441]">
                      Codex • Three Pages
                    </span>
                    <span className="mt-4 font-mono text-[11px] text-[#E5DCCD]/75">
                      Scroll to open ↓
                    </span>
                  </div>
                </div>

                {/* Back Face of Cover = Page 1 Left (01 Discover) */}
                <div
                  className="absolute inset-0 rounded-l-xl bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-8 flex flex-col justify-between shadow-[10px_0_24px_rgba(29,36,33,0.12)]"
                  style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                >
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#E76F45]">
                    CHAPTER {BOOK_PAGES[0].num}
                  </span>
                  <div>
                    <h3 className="font-display text-4xl font-extrabold text-[#1D2421]">
                      {BOOK_PAGES[0].title}
                    </h3>
                    <p className="text-sm font-semibold text-[#E76F45] mt-1 mb-3">
                      {BOOK_PAGES[0].subtitle}
                    </p>
                    <p className="text-sm text-[#2D3632] leading-relaxed">{BOOK_PAGES[0].summary}</p>
                  </div>
                  <span className="font-mono text-[10px] text-[#5C6660]">Folio I • Purpose</span>
                </div>
              </motion.div>
            </motion.div>
          </div>

          {/* Mobile Single-Column Active Page View (clean, zero horizontal overflow) */}
          <div className="md:hidden rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-6 shadow-md">
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[11px] font-bold text-[#E76F45] dark:text-[#E6A65D]">
                CHAPTER {BOOK_PAGES[activePage - 1].num} • {activePage} / 3
              </span>
              <span className="font-mono text-[10px] text-[#5C6660] dark:text-[#A39B8E]">
                {BOOK_PAGES[activePage - 1].tag}
              </span>
            </div>
            <h3 className="font-display text-2xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">
              {BOOK_PAGES[activePage - 1].title}
            </h3>
            <p className="text-xs font-semibold text-[#E76F45] dark:text-[#E6A65D] mt-0.5 mb-3">
              {BOOK_PAGES[activePage - 1].subtitle}
            </p>
            <p className="text-sm text-[#2D3632] dark:text-[#E5DCCD]/90 leading-relaxed">
              {BOOK_PAGES[activePage - 1].summary}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
