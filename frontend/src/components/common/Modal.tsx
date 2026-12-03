import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export const getFocusableElements = (container: HTMLElement | null): HTMLElement[] => {
  if (!container) return [];
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    return true;
  });
};

/**
 * Computes the next focus target index when Tab or Shift+Tab is pressed inside a modal.
 * Returns null if focus should proceed normally without wrapping.
 */
export const computeNextTrapFocusIndex = (
  totalFocusable: number,
  currentIndex: number,
  shiftKey: boolean
): number | null => {
  if (totalFocusable <= 0) return null;
  if (totalFocusable === 1) return 0;

  if (shiftKey) {
    if (currentIndex <= 0) return totalFocusable - 1;
    return null;
  }

  if (currentIndex === -1 || currentIndex >= totalFocusable - 1) {
    return 0;
  }
  return null;
};

export interface UseDialogA11yOptions {
  isOpen?: boolean;
  onClose: () => void;
  containerRef: React.RefObject<HTMLElement | null>;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  lockScroll?: boolean;
}

/**
 * Reusable accessible dialog hook providing:
 * - Escape key dismissal
 * - Initial focus management inside the modal
 * - Tab / Shift+Tab focus trapping
 * - Focus restoration to the previously focused trigger element on close
 */
export const useDialogA11y = ({
  isOpen = true,
  onClose,
  containerRef,
  initialFocusRef,
  lockScroll = true,
}: UseDialogA11yOptions) => {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const prevOverflow = lockScroll && typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (lockScroll && typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }

    const focusTimer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;

      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const container = containerRef.current;
        if (!container) return;
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const active = document.activeElement as HTMLElement | null;
        const currentIndex = active ? focusables.indexOf(active) : -1;
        const nextIndex = computeNextTrapFocusIndex(focusables.length, currentIndex, e.shiftKey);
        if (nextIndex !== null) {
          e.preventDefault();
          focusables[nextIndex]?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      if (lockScroll && typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, containerRef, initialFocusRef, lockScroll]);
};

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  titleId: string;
  title?: string;
  subtitle?: string;
  maxWidthClass?: string;
  closeLabel?: string;
  closeOnBackdropClick?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  titleId,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  closeLabel = 'Close modal',
  closeOnBackdropClick = true,
  children,
  className = '',
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();

  useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
  });

  const modalContent = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="ef-modal-backdrop"
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReduced ? undefined : { opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-[100] bg-[#121413]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (closeOnBackdropClick && e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            key="ef-modal-panel"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: prefersReduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className={`w-full ${maxWidthClass} rounded-3xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] p-6 shadow-[0_24px_60px_-15px_rgba(18,20,19,0.45)] ring-1 ring-inset ring-white/50 dark:ring-[#F4EBDD]/5 text-[#1D2421] dark:text-[#F4EBDD] relative outline-none ${className}`}
          >
            {title ? (
              <div className="flex items-start justify-between gap-4 pb-4 mb-4 border-b border-[#E2D5C1] dark:border-[#2C312E]">
                <div className="min-w-0">
                  <h2 id={titleId} className="text-lg font-display font-extrabold text-[#1D2421] dark:text-[#F4EBDD] tracking-tight">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1 leading-relaxed">{subtitle}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={closeLabel}
                  className="p-1.5 rounded-xl text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]/50 dark:focus-visible:ring-[#E6A65D]/50"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="absolute top-4 right-4 p-1.5 rounded-xl text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]/50 dark:focus-visible:ring-[#E6A65D]/50"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
