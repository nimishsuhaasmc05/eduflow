import React from 'react';
import { motion, useReducedMotion, HTMLMotionProps } from 'framer-motion';

export type EduPalette = 'warm' | 'playful' | 'electric' | 'oceanic' | 'graphite';

/**
 * Multi-palette EduFlow editorial design system tokens.
 * Unified around Warm Editorial (ivory/beige, terracotta, forest charcoal),
 * Saffron, and Cinematic Graphite — zero blue/cyan/teal/purple tones.
 */
export const PALETTE_TOKENS: Record<
  EduPalette,
  {
    bg: string;
    surface: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentText: string;
    badge: string;
  }
> = {
  // Warm Editorial (Ivory/Beige + Terracotta + Forest Charcoal)
  warm: {
    bg: 'bg-[#F4EBDD] dark:bg-[#121413]',
    surface: 'bg-gradient-to-br from-[#FAF6EE] via-[#F4EBDD] to-[#EFE3D0] dark:from-[#1C1F1D] dark:via-[#1C1F1D] dark:to-[#242825]',
    border: 'border-[#E2D5C1] dark:border-[#2C312E]',
    text: 'text-[#1D2421] dark:text-[#F4EBDD]',
    muted: 'text-[#5C6660] dark:text-[#A39B8E]',
    accent: 'bg-[#253B35] hover:bg-[#1D2421] text-[#FAF6EE] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] dark:text-[#121413]',
    accentText: 'text-[#E76F45] dark:text-[#E6A65D]',
    badge: 'bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#E76F45]/15 dark:text-[#E6A65D] dark:border-[#E76F45]/35',
  },
  // Playful Editorial (Cream + Terracotta + Saffron)
  playful: {
    bg: 'bg-[#F7F3E8] dark:bg-[#121413]',
    surface: 'bg-gradient-to-br from-[#FAF6EE] via-[#F7F3E8] to-[#EFE3D0] dark:from-[#1C1F1D] dark:to-[#242825]',
    border: 'border-[#E2D5C1] dark:border-[#3B423E]',
    text: 'text-[#1D2421] dark:text-[#F4EBDD]',
    muted: 'text-[#5C6660] dark:text-[#A39B8E]',
    accent: 'bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE]',
    accentText: 'text-[#E76F45] dark:text-[#E6A65D]',
    badge: 'bg-[#D9A441]/25 text-[#1D2421] border border-[#D9A441]/50 dark:bg-[#D9A441]/15 dark:text-[#E6A65D] dark:border-[#D9A441]/30',
  },
  // High-Contrast Graphite + Terracotta + Saffron
  electric: {
    bg: 'bg-[#1C1F1D] dark:bg-[#121413]',
    surface: 'bg-gradient-to-br from-[#242825] via-[#1C1F1D] to-[#121413]',
    border: 'border-[#E76F45]/30',
    text: 'text-[#F4EBDD]',
    muted: 'text-[#A39B8E]',
    accent: 'bg-[#E76F45] hover:bg-[#D45B32] text-[#FAF6EE]',
    accentText: 'text-[#E6A65D]',
    badge: 'bg-[#E76F45]/20 text-[#E6A65D] border border-[#E76F45]/40',
  },
  // Forest Charcoal + Warm Ivory + Saffron
  oceanic: {
    bg: 'bg-[#253B35] dark:bg-[#121413]',
    surface: 'bg-gradient-to-br from-[#2E4841] via-[#253B35] to-[#1D2421]',
    border: 'border-[#D9A441]/30',
    text: 'text-[#F4EBDD]',
    muted: 'text-[#E2D5C1]/80',
    accent: 'bg-[#D9A441] hover:bg-[#E6A65D] text-[#1D2421]',
    accentText: 'text-[#E6A65D]',
    badge: 'bg-[#D9A441]/15 text-[#E6A65D] border border-[#D9A441]/35',
  },
  // Cinematic Graphite + Warm Amber/Terracotta
  graphite: {
    bg: 'bg-[#F4EBDD] dark:bg-[#121413]',
    surface: 'bg-gradient-to-br from-[#FAF6EE] via-[#F4EBDD] to-[#EFE3D0] dark:from-[#1C1F1D] dark:to-[#171A18]',
    border: 'border-[#D5C5AE] dark:border-[#2C312E]',
    text: 'text-[#1D2421] dark:text-[#F4EBDD]',
    muted: 'text-[#5C6660] dark:text-[#A39B8E]',
    accent: 'bg-[#253B35] hover:bg-[#1D2421] text-[#FAF6EE] dark:bg-[#E6A65D] dark:hover:bg-[#D9A441] dark:text-[#121413]',
    accentText: 'text-[#E76F45] dark:text-[#E6A65D]',
    badge: 'bg-[#EFE3D0] text-[#253B35] border border-[#D5C5AE] dark:bg-[#242825] dark:text-[#E6A65D] dark:border-[#3B423E]',
  },
};

interface MotionStageProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}

/**
 * Reusable 3D entrance stage for cards, hero panels, and workspace modules.
 * Respects prefers-reduced-motion automatically.
 */
export const DepthStage: React.FC<MotionStageProps> = ({
  children,
  delay = 0,
  className = '',
  ...rest
}) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
};

export const StaggerGrid: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.12 }}
      variants={{
        hidden: {},
        visible: {
          transition: { staggerChildren: 0.06 },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 18 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};
