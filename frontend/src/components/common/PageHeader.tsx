import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EduPalette, PALETTE_TOKENS } from './MotionPrimitives';
import { BlurText } from './ReactBitsPrimitives';

interface PageHeaderProps {
  kicker?: string;
  kickerIcon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  palette?: EduPalette;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  kicker,
  kickerIcon,
  title,
  subtitle,
  actions,
  children,
  className = '',
  palette = 'warm',
}) => {
  const tokens = PALETTE_TOKENS[palette];
  const prefersReduced = useReducedMotion();

  return (
    <motion.section
      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : { duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className={`ef-depth-hairline rounded-3xl border ${tokens.surface} ${tokens.border} ${tokens.text} ef-enter p-5 sm:p-6 md:p-8 space-y-5 shadow-[0_10px_30px_-14px_rgba(37,59,53,0.12)] dark:shadow-[0_16px_40px_-16px_rgba(0,0,0,0.75)] ${className}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 min-w-0">
          {kicker && (
            <div className={`inline-flex items-center space-x-2 px-3 py-1 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider ${tokens.badge}`}>
              {kickerIcon}
              <span>{kicker}</span>
            </div>
          )}
          {typeof title === 'string' ? (
            <BlurText
              text={title}
              as="h1"
              className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight"
            />
          ) : (
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className={`text-xs sm:text-sm max-w-2xl leading-relaxed ${tokens.muted}`}>
              {subtitle}
            </p>
          )}
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {actions}
          </div>
        )}
      </div>

      {children}
    </motion.section>
  );
};
