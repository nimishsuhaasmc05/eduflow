import React from 'react';
import { AlertCircle, CheckCircle2, Inbox, RefreshCw, WifiOff } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';

export type StatePanelVariant = 'loading' | 'empty' | 'error' | 'unavailable' | 'success';

interface StatePanelProps {
  variant: StatePanelVariant;
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const StatePanel: React.FC<StatePanelProps> = ({
  variant,
  title,
  message,
  actionLabel,
  onAction,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const enterProps = prefersReduced
    ? {}
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
      };

  if (variant === 'loading') {
    return (
      <motion.div
        {...enterProps}
        className={`rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-6 sm:p-7 space-y-4 shadow-[0_8px_24px_-12px_rgba(37,59,53,0.1)] dark:shadow-none ${className}`}
        role="status"
        aria-live="polite"
      >
        <div className={`space-y-3 ${prefersReduced ? '' : 'animate-pulse'}`}>
          <div className="flex items-center space-x-2.5">
            <div className="w-2.5 h-2.5 rounded-full bg-[#E76F45]/70 dark:bg-[#E6A65D]/70" />
            <div className="h-4 w-44 rounded-lg bg-[#E2D5C1] dark:bg-[#2C312E]" />
          </div>
          {title && (
            <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#5C6660] dark:text-[#A39B8E]">
              {title}
            </div>
          )}
          <div className="h-3 w-full max-w-md rounded-lg bg-[#EFE3D0] dark:bg-[#242825]" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="h-20 rounded-2xl bg-[#EFE3D0]/85 dark:bg-[#242825]/80 border border-[#E2D5C1]/60 dark:border-[#2C312E]/60" />
            <div className="h-20 rounded-2xl bg-[#EFE3D0]/85 dark:bg-[#242825]/80 border border-[#E2D5C1]/60 dark:border-[#2C312E]/60" />
            <div className="h-20 rounded-2xl bg-[#EFE3D0]/85 dark:bg-[#242825]/80 border border-[#E2D5C1]/60 dark:border-[#2C312E]/60" />
          </div>
        </div>
        {message && <span className="sr-only">{message}</span>}
      </motion.div>
    );
  }

  if (variant === 'error') {
    return (
      <motion.div
        {...enterProps}
        role="alert"
        className={`rounded-2xl p-5 bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${className}`}
      >
        <div className="flex items-start space-x-3.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-900/40 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-mono font-bold uppercase tracking-wider">{title || 'Unable to load data'}</div>
            {message && <p className="text-xs opacity-90 leading-relaxed">{message}</p>}
          </div>
        </div>
        {onAction && (
          <button
            type="button"
            onClick={onAction}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-mono font-bold inline-flex items-center space-x-1.5 shrink-0 self-start sm:self-auto transition-colors shadow-sm interactive-btn"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{actionLabel || 'Retry'}</span>
          </button>
        )}
      </motion.div>
    );
  }

  if (variant === 'unavailable') {
    return (
      <motion.div
        {...enterProps}
        role="status"
        aria-live="polite"
        className={`rounded-2xl p-5 bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D9A441]/50 dark:border-[#E6A65D]/40 text-[#1D2421] dark:text-[#F4EBDD] flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${className}`}
      >
        <div className="flex items-start space-x-3.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#D9A441]/15 dark:bg-[#E6A65D]/15 border border-[#D9A441]/40 dark:border-[#E6A65D]/30 flex items-center justify-center shrink-0">
            <WifiOff className="w-4 h-4 text-[#B45309] dark:text-[#E6A65D]" aria-hidden="true" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-mono font-bold uppercase tracking-wider text-[#B45309] dark:text-[#E6A65D]">
              {title || 'Service unavailable'}
            </div>
            {message && <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">{message}</p>}
          </div>
        </div>
        {onAction && (
          <button
            type="button"
            onClick={onAction}
            className="px-4 py-2 rounded-xl bg-[#E76F45] hover:bg-[#D45B32] dark:bg-[#E6A65D] dark:hover:bg-[#D9A441] text-[#FAF6EE] dark:text-[#121413] text-xs font-mono font-bold inline-flex items-center space-x-1.5 shrink-0 self-start sm:self-auto transition-colors shadow-sm interactive-btn"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{actionLabel || 'Retry'}</span>
          </button>
        )}
      </motion.div>
    );
  }

  if (variant === 'success') {
    return (
      <motion.div
        {...enterProps}
        role="status"
        className={`rounded-2xl p-4 bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 flex items-center space-x-3 text-xs font-semibold ${className}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <div className="leading-relaxed">
          {title && <span className="font-mono font-bold uppercase tracking-wider mr-1.5">{title}:</span>}
          <span>{message}</span>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      {...enterProps}
      className={`relative overflow-hidden rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-dashed border-[#D5C5AE] dark:border-[#3B423E] p-8 sm:p-10 text-center flex flex-col items-center justify-center space-y-3.5 shadow-[0_6px_22px_-12px_rgba(37,59,53,0.1)] dark:shadow-none ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40 dark:opacity-25 bg-[radial-gradient(circle_at_50%_0%,rgba(231,111,69,0.14),transparent_65%)]"
      />
      <div className="relative z-10 w-12 h-12 rounded-2xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-center text-[#E76F45] dark:text-[#E6A65D] shadow-sm">
        <Inbox className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="relative z-10 space-y-1.5 max-w-md">
        <h3 className="font-display text-sm sm:text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
          {title || 'Nothing here yet'}
        </h3>
        {message && <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">{message}</p>}
      </div>
      {onAction && actionLabel && (
        <button
          type="button"
          onClick={onAction}
          className="relative z-10 mt-1 px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2421] dark:bg-[#E76F45] dark:hover:bg-[#F0835A] text-[#FAF6EE] dark:text-[#121413] text-xs font-mono font-bold transition-colors shadow-sm interactive-btn"
        >
          {actionLabel}
        </button>
      )}
    </motion.div>
  );
};
