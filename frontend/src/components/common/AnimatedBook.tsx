import React, { useRef, useState } from 'react';
import { motion, useInView, useReducedMotion, AnimatePresence } from 'framer-motion';

export type AnimatedBookVariant = 'opening' | 'turning' | 'stack' | 'card-transform' | 'resting';

export interface AnimatedBookProps {
  title: string;
  subtitle?: string;
  badge?: string;
  description?: string;
  variant?: AnimatedBookVariant;
  accent?: 'terracotta' | 'saffron' | 'forest' | 'graphite';
  showLeafWatermark?: boolean;
  interactive?: boolean;
  className?: string;
}

interface AccentTheme {
  coverBg: string;
  coverBorder: string;
  spineBg: string;
  foil: string;
  dot: string;
  badgeBg: string;
  badgeText: string;
  accentBar: string;
  ring: string;
}

const ACCENT_THEMES: Record<NonNullable<AnimatedBookProps['accent']>, AccentTheme> = {
  terracotta: {
    coverBg: 'from-[#253B35] via-[#1D2421] to-[#121413]',
    coverBorder: 'border-[#E76F45]/45',
    spineBg: 'from-[#121413] via-[#1D2421] to-[#253B35]',
    foil: '#E76F45',
    dot: 'bg-[#E76F45]',
    badgeBg: 'bg-[#E76F45]/12 border-[#E76F45]/35',
    badgeText: 'text-[#E76F45]',
    accentBar: 'bg-[#E76F45]',
    ring: 'focus-visible:ring-[#E76F45]',
  },
  saffron: {
    coverBg: 'from-[#253B35] via-[#1D2421] to-[#121413]',
    coverBorder: 'border-[#D9A441]/55',
    spineBg: 'from-[#121413] via-[#1D2421] to-[#253B35]',
    foil: '#D9A441',
    dot: 'bg-[#D9A441]',
    badgeBg: 'bg-[#D9A441]/15 border-[#D9A441]/40',
    badgeText: 'text-[#D9A441]',
    accentBar: 'bg-[#D9A441]',
    ring: 'focus-visible:ring-[#D9A441]',
  },
  forest: {
    coverBg: 'from-[#253B35] via-[#1F312C] to-[#1D2421]',
    coverBorder: 'border-[#D9A441]/45',
    spineBg: 'from-[#1D2421] via-[#253B35] to-[#1D2421]',
    foil: '#D9A441',
    dot: 'bg-[#253B35]',
    badgeBg: 'bg-[#253B35]/12 border-[#253B35]/30',
    badgeText: 'text-[#253B35]',
    accentBar: 'bg-[#253B35]',
    ring: 'focus-visible:ring-[#253B35]',
  },
  graphite: {
    coverBg: 'from-[#1C1F1D] via-[#121413] to-[#1C1F1D]',
    coverBorder: 'border-[#E6A65D]/45',
    spineBg: 'from-[#121413] via-[#2C312E] to-[#121413]',
    foil: '#E6A65D',
    dot: 'bg-[#E6A65D]',
    badgeBg: 'bg-[#E6A65D]/15 border-[#E6A65D]/40',
    badgeText: 'text-[#E6A65D]',
    accentBar: 'bg-[#E6A65D]',
    ring: 'focus-visible:ring-[#E6A65D]',
  },
};

/** Subtle Ficus benghalensis leaf watermark for parchment pages & covers */
const BanyanLeafWatermark: React.FC<{ color?: string; className?: string }> = ({
  color = '#8C5835',
  className = 'w-20 h-24',
}) => (
  <svg
    viewBox="0 0 120 140"
    className={className}
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M60 12 C73 24, 98 40, 102 68 C105 94, 89 116, 67 119 C63 120, 61 118, 60 116 C59 118, 57 120, 53 119 C31 116, 15 94, 18 68 C22 40, 47 24, 60 12 Z"
      fill={color}
      fillOpacity="0.12"
      stroke={color}
      strokeOpacity="0.28"
      strokeWidth="1.3"
    />
    <path d="M60 132 L60 16" stroke={color} strokeOpacity="0.32" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M60 100 Q44 94 28 84" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
    <path d="M60 82 Q42 74 25 64" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
    <path d="M60 64 Q44 56 32 46" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
    <path d="M60 100 Q76 94 92 84" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
    <path d="M60 82 Q78 74 95 64" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
    <path d="M60 64 Q76 56 88 46" stroke={color} strokeOpacity="0.25" strokeWidth="1" strokeLinecap="round" />
  </svg>
);

export const AnimatedBook: React.FC<AnimatedBookProps> = ({
  title,
  subtitle,
  badge,
  description,
  variant = 'resting',
  accent = 'terracotta',
  showLeafWatermark = true,
  interactive = true,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isInView = useInView(rootRef, { amount: 0.25 });
  const [isExpanded, setIsExpanded] = useState(false);

  const theme = ACCENT_THEMES[accent];

  // ── Variant 1: Opening (scroll-triggered 3D book opening) ──────────────────
  if (variant === 'opening') {
    return (
      <div
        ref={rootRef}
        className={`relative select-none ${className}`}
        style={{ perspective: '1200px' }}
      >
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 18, rotateX: 18 }}
          whileInView={{ opacity: 1, y: 0, rotateX: 10 }}
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-full max-w-[360px] mx-auto h-[220px] sm:h-[240px]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          {/* Back cover & spread */}
          <div
            className="relative w-full h-full rounded-xl bg-[#253B35] p-2 shadow-[0_20px_44px_rgba(29,36,33,0.22)] border border-[#1D2421]"
            style={{ transformStyle: 'preserve-3d' }}
          >
            <div className="relative w-full h-full grid grid-cols-2 rounded-lg overflow-hidden bg-[#FAF6EE] border border-[#D5C5AE]">
              {/* Left Page */}
              <div className="relative h-full bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-3.5 flex flex-col justify-between">
                {badge && (
                  <span className={`inline-flex self-start items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider ${theme.badgeBg} ${theme.badgeText}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                    {badge}
                  </span>
                )}
                {showLeafWatermark && (
                  <div className="my-auto self-center pointer-events-none">
                    <BanyanLeafWatermark color={theme.foil} className="w-16 h-20" />
                  </div>
                )}
                <span className="text-[10px] font-mono text-[#5C6660]">EduFlow Folio</span>
              </div>

              {/* Right Page */}
              <div className="relative h-full bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] p-3.5 flex flex-col justify-between">
                <div>
                  <h3 className="font-display text-sm sm:text-base font-semibold text-[#1D2421] leading-snug">
                    {title}
                  </h3>
                  {subtitle && (
                    <p className="mt-1 text-[11px] font-medium text-[#E76F45]">{subtitle}</p>
                  )}
                  {description && (
                    <p className="mt-2 text-[11px] leading-relaxed text-[#2D3632] line-clamp-4">
                      {description}
                    </p>
                  )}
                </div>
                <div className="h-[1px] w-full bg-[#D5C5AE]" />
              </div>
            </div>

            {/* Animated Front Cover */}
            <motion.div
              initial={prefersReducedMotion ? { rotateY: -162 } : { rotateY: 0 }}
              whileInView={{ rotateY: -162 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 1.05, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-y-2 right-2 left-1/2 origin-left pointer-events-none z-20"
              style={{ transformStyle: 'preserve-3d' }}
            >
              <div
                className={`absolute inset-0 rounded-r-lg bg-gradient-to-br ${theme.coverBg} border ${theme.coverBorder} p-3 flex flex-col items-center justify-center text-center shadow-lg`}
                style={{ backfaceVisibility: 'hidden' }}
              >
                <div className="w-full h-full rounded border border-[#D9A441]/40 flex flex-col items-center justify-center p-2">
                  <span className="font-display text-sm font-semibold text-[#F4EBDD]">{title}</span>
                  {subtitle && (
                    <span className="mt-1 text-[9px] font-mono uppercase tracking-widest text-[#D9A441]">
                      {subtitle}
                    </span>
                  )}
                </div>
              </div>
              <div
                className="absolute inset-0 rounded-l-lg bg-[#EFE3D0] border border-[#D5C5AE]"
                style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
              />
            </motion.div>
          </div>
        </motion.div>
      </div>
    );
  }

  // ── Variant 2: Turning (gentle automatic page-turning, pauses off-screen / reduced motion) ──
  if (variant === 'turning') {
    const shouldAnimateTurn = isInView && !prefersReducedMotion;

    return (
      <div
        ref={rootRef}
        className={`relative select-none ${className}`}
        style={{ perspective: '1200px' }}
      >
        <div
          className="relative w-full max-w-[360px] mx-auto h-[210px] sm:h-[230px] rounded-xl bg-[#253B35] p-2 shadow-[0_18px_40px_rgba(29,36,33,0.2)] border border-[#1D2421]"
          style={{ transform: 'rotateX(10deg)', transformStyle: 'preserve-3d' }}
        >
          {/* Spine gutter */}
          <div className="absolute inset-y-1.5 left-1/2 -translate-x-1/2 w-3.5 bg-gradient-to-r from-[#1D2421]/60 via-[#121413]/80 to-[#1D2421]/60 z-20 pointer-events-none" />

          {/* Spread */}
          <div className="relative w-full h-full grid grid-cols-2 rounded-lg overflow-hidden bg-[#FAF6EE] border border-[#D5C5AE]">
            {/* Left Page */}
            <div className="relative h-full bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE] p-3.5 flex flex-col justify-between">
              {badge && (
                <span className={`inline-flex self-start items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider ${theme.badgeBg} ${theme.badgeText}`}>
                  {badge}
                </span>
              )}
              <div className="space-y-2 opacity-45 my-auto">
                <div className="h-[1px] w-4/5 bg-[#8C5835]/50" />
                <div className="h-[1px] w-full bg-[#8C5835]/35" />
                <div className="h-[1px] w-3/4 bg-[#8C5835]/35" />
                <div className="h-[1px] w-5/6 bg-[#8C5835]/25" />
              </div>
              {showLeafWatermark && (
                <div className="absolute bottom-2 right-2 opacity-60 pointer-events-none">
                  <BanyanLeafWatermark color={theme.foil} className="w-12 h-14" />
                </div>
              )}
            </div>

            {/* Right Page */}
            <div className="relative h-full bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] p-3.5 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-sm sm:text-base font-semibold text-[#1D2421] leading-snug">
                  {title}
                </h3>
                {subtitle && (
                  <p className="mt-1 text-[11px] font-medium text-[#E76F45]">{subtitle}</p>
                )}
                {description && (
                  <p className="mt-2 text-[11px] leading-relaxed text-[#2D3632] line-clamp-4">
                    {description}
                  </p>
                )}
              </div>
              <span className="text-[9px] font-mono text-[#5C6660] text-right">
                {shouldAnimateTurn ? 'Turning Pages…' : 'Open Spread'}
              </span>
            </div>

            {/* Turning Page Sheet */}
            <motion.div
              aria-hidden="true"
              className="absolute inset-y-0 left-1/2 right-0 origin-left bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-l border-[#D5C5AE] shadow-md pointer-events-none z-10"
              style={{ transformStyle: 'preserve-3d', backfaceVisibility: 'hidden' }}
              animate={
                shouldAnimateTurn
                  ? {
                      rotateY: [0, -172, -172, 0],
                      opacity: [0.95, 0.85, 0, 0],
                    }
                  : { rotateY: 0, opacity: 0 }
              }
              transition={
                shouldAnimateTurn
                  ? {
                      duration: 3.4,
                      repeat: Infinity,
                      repeatDelay: 1.2,
                      ease: [0.42, 0, 0.2, 1],
                    }
                  : undefined
              }
            >
              <div className="p-3.5 space-y-2 opacity-40">
                <div className="h-[1px] w-3/4 bg-[#8C5835]/40" />
                <div className="h-[1px] w-full bg-[#8C5835]/30" />
                <div className="h-[1px] w-2/3 bg-[#8C5835]/30" />
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    );
  }

  // ── Variant 3: Stack (layered 3-volume book stack with staggered lift) ──────
  if (variant === 'stack') {
    return (
      <div
        ref={rootRef}
        className={`relative select-none ${className}`}
        style={{ perspective: '1200px' }}
      >
        <div className="relative w-full max-w-[330px] mx-auto pt-4 pb-2">
          {/* Bottom Volume (Vol. III) */}
          <motion.div
            initial={prefersReducedMotion ? undefined : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={interactive && !prefersReducedMotion ? { x: -6 } : undefined}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5, delay: 0.05 }}
            className="relative mx-3 h-10 rounded-lg bg-gradient-to-r from-[#121413] via-[#1C1F1D] to-[#2C312E] border border-[#D9A441]/35 shadow-md flex items-center justify-between px-4 translate-y-2"
          >
            <span className="h-5 w-1 rounded-full bg-[#D9A441]/70" />
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#EFE3D0]/75">
              Archive • Vol. III
            </span>
            <span className="w-8 h-1.5 rounded-full bg-[#FAF6EE]/20" />
          </motion.div>

          {/* Middle Volume (Vol. II) */}
          <motion.div
            initial={prefersReducedMotion ? undefined : { opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={interactive && !prefersReducedMotion ? { x: 6 } : undefined}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.5, delay: 0.14 }}
            className="relative mx-1.5 h-11 rounded-lg bg-gradient-to-r from-[#253B35] via-[#1D2421] to-[#253B35] border border-[#E76F45]/45 shadow-md flex items-center justify-between px-4 translate-y-1 z-10"
          >
            <span className="h-5 w-1 rounded-full bg-[#E76F45]" />
            <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#F4EBDD]/85">
              Pathways • Vol. II
            </span>
            <span className="w-10 h-1.5 rounded-full bg-[#FAF6EE]/25" />
          </motion.div>

          {/* Top Volume (Primary Feature Volume) */}
          <motion.div
            initial={prefersReducedMotion ? undefined : { opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            whileHover={interactive && !prefersReducedMotion ? { y: -6, rotateX: 4 } : undefined}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className={`relative rounded-xl bg-gradient-to-br ${theme.coverBg} border ${theme.coverBorder} p-5 shadow-[0_20px_42px_rgba(29,36,33,0.28)] z-20 overflow-hidden`}
          >
            {showLeafWatermark && (
              <div className="pointer-events-none absolute -right-3 -bottom-3 opacity-80">
                <BanyanLeafWatermark color={theme.foil} className="w-24 h-28" />
              </div>
            )}
            <div className="relative z-10">
              {badge && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FAF6EE]/10 border border-[#D9A441]/40 text-[10px] font-mono uppercase tracking-wider text-[#D9A441] mb-2.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                  {badge}
                </span>
              )}
              <h3 className="font-display text-lg font-semibold text-[#F4EBDD] leading-snug">
                {title}
              </h3>
              {subtitle && (
                <p className="mt-1 text-xs font-medium text-[#E6A65D]">{subtitle}</p>
              )}
              {description && (
                <p className="mt-2.5 text-xs leading-relaxed text-[#EFE3D0]/85">
                  {description}
                </p>
              )}
            </div>
            {/* Page edge strip at bottom */}
            <div className="mt-4 h-1.5 w-full rounded-full bg-gradient-to-r from-[#EFE3D0]/30 via-[#FAF6EE]/55 to-[#EFE3D0]/30" />
          </motion.div>
        </div>
      </div>
    );
  }

  // ── Variant 4: Card-Transform (accessible button expanding book -> digital card) ──
  if (variant === 'card-transform') {
    return (
      <div
        ref={rootRef}
        className={`relative ${className}`}
        style={{ perspective: '1200px' }}
      >
        <motion.button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((prev) => !prev)}
          whileHover={interactive && !prefersReducedMotion ? { y: -3 } : undefined}
          whileTap={interactive && !prefersReducedMotion ? { scale: 0.99 } : undefined}
          transition={{ duration: 0.25 }}
          className={`group relative w-full text-left rounded-2xl border transition-all duration-300 focus:outline-none focus-visible:ring-2 ${theme.ring} ${
            isExpanded
              ? 'bg-[#FAF6EE] dark:bg-[#1C1F1D] border-[#E76F45]/50 shadow-[0_18px_40px_rgba(37,59,53,0.18)] p-5'
              : `bg-gradient-to-br ${theme.coverBg} ${theme.coverBorder} shadow-[0_16px_34px_rgba(29,36,33,0.24)] p-5`
          }`}
        >
          {/* Spine accent strip when collapsed */}
          {!isExpanded && (
            <span
              className={`absolute inset-y-3 left-0 w-1.5 rounded-r-full ${theme.accentBar}`}
              aria-hidden="true"
            />
          )}

          {showLeafWatermark && (
            <div className="pointer-events-none absolute right-3 bottom-2 opacity-75">
              <BanyanLeafWatermark
                color={isExpanded ? '#8C5835' : theme.foil}
                className="w-16 h-20"
              />
            </div>
          )}

          <div className="relative z-10">
            <div className="flex items-start justify-between gap-3">
              <div>
                {badge && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider mb-2 ${
                      isExpanded
                        ? `${theme.badgeBg} ${theme.badgeText}`
                        : 'bg-[#FAF6EE]/10 border-[#D9A441]/40 text-[#D9A441]'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                    {badge}
                  </span>
                )}
                <h3
                  className={`font-display text-base sm:text-lg font-semibold leading-snug ${
                    isExpanded ? 'text-[#1D2421] dark:text-[#F4EBDD]' : 'text-[#F4EBDD]'
                  }`}
                >
                  {title}
                </h3>
                {subtitle && (
                  <p
                    className={`mt-0.5 text-xs font-medium ${
                      isExpanded ? 'text-[#E76F45]' : 'text-[#E6A65D]'
                    }`}
                  >
                    {subtitle}
                  </p>
                )}
              </div>

              <span
                className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider border transition-colors ${
                  isExpanded
                    ? 'bg-[#EFE3D0] dark:bg-[#2C312E] border-[#D5C5AE] dark:border-[#3B423E] text-[#253B35] dark:text-[#F4EBDD]'
                    : 'bg-[#FAF6EE]/10 border-[#FAF6EE]/20 text-[#F4EBDD]/85 group-hover:border-[#D9A441]/60'
                }`}
              >
                {isExpanded ? 'Close' : 'Open'}
              </span>
            </div>

            <AnimatePresence initial={false}>
              {isExpanded && description && (
                <motion.div
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, height: 0, marginTop: 0 }}
                  animate={{ opacity: 1, height: 'auto', marginTop: 12 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, height: 0, marginTop: 0 }}
                  transition={{ duration: 0.28, ease: 'easeOut' }}
                  className="overflow-hidden border-t border-[#D5C5AE] dark:border-[#2C312E] pt-3"
                >
                  <p className="text-xs sm:text-sm leading-relaxed text-[#2D3632] dark:text-[#EFE3D0]">
                    {description}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.button>
      </div>
    );
  }

  // ── Variant 5: Resting (tactile closed/partially-open EduFlow keepsake book) ──
  return (
    <div
      ref={rootRef}
      className={`relative select-none ${className}`}
      style={{ perspective: '1200px' }}
    >
      <motion.div
        initial={prefersReducedMotion ? undefined : { opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        whileHover={
          interactive && !prefersReducedMotion
            ? { rotateY: -8, rotateX: 4, y: -4 }
            : undefined
        }
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-[280px] mx-auto"
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* Layered Page-Edge Thickness */}
        <div
          className="absolute top-2 -right-2 bottom-2 w-3 rounded-r-lg bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#D5C5AE] border-y border-r border-[#1D2421]/40 pointer-events-none"
          style={{ transform: 'translateZ(-4px)' }}
        />
        <div
          className="absolute -bottom-2 left-2 right-1 h-3 rounded-b-lg bg-gradient-to-b from-[#EFE3D0] via-[#D5C5AE] to-[#253B35] border-x border-b border-[#1D2421]/40 pointer-events-none"
          style={{ transform: 'translateZ(-4px)' }}
        />

        {/* Front Keepsake Cover with Hover-Opens-Page Micro-Interaction */}
        <div
          className={`group relative rounded-xl bg-gradient-to-br ${theme.coverBg} border ${theme.coverBorder} p-5 pl-7 shadow-[0_22px_46px_rgba(29,36,33,0.28)] overflow-hidden transition-transform duration-500 ease-out`}
        >
          {/* Inner Warm Page Glimpse revealed along fore-edge on hover */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-2 right-0 w-3 bg-gradient-to-l from-[#FAF6EE] via-[#EFE3D0] to-transparent opacity-0 group-hover:opacity-95 transition-opacity duration-300 rounded-r"
          />
          {/* Subtle Page-Curvature Spine Highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-4 w-6 bg-gradient-to-r from-[#FAF6EE]/10 via-transparent to-transparent"
          />
          {/* Forest Charcoal Spine */}
          <div
            className={`absolute inset-y-0 left-0 w-4 bg-gradient-to-r ${theme.spineBg} border-r border-[#D9A441]/30 flex flex-col justify-evenly py-5 px-0.5`}
          >
            <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
            <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
            <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
          </div>

          {showLeafWatermark && (
            <div className="pointer-events-none absolute -right-2 -bottom-2 opacity-80">
              <BanyanLeafWatermark color={theme.foil} className="w-24 h-28" />
            </div>
          )}

          {/* Editorial Border Frame */}
          <div className="relative z-10 rounded-lg border border-[#D9A441]/35 p-3.5 min-h-[168px] flex flex-col justify-between">
            <div>
              {badge && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#FAF6EE]/10 border border-[#D9A441]/40 text-[9px] font-mono uppercase tracking-[0.18em] text-[#D9A441] mb-2.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                  {badge}
                </span>
              )}
              <h3 className="font-display text-base sm:text-lg font-semibold text-[#F4EBDD] leading-snug">
                {title}
              </h3>
              {subtitle && (
                <p className="mt-1 text-xs font-medium text-[#E6A65D]">{subtitle}</p>
              )}
            </div>

            {description && (
              <p className="mt-3 text-[11px] leading-relaxed text-[#EFE3D0]/80">
                {description}
              </p>
            )}

            <div className="mt-3 pt-2 border-t border-[#D9A441]/25 flex items-center justify-between text-[9px] font-mono uppercase tracking-[0.2em] text-[#D9A441]/80">
              <span>EduFlow</span>
              <span>Keepsake</span>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default AnimatedBook;
