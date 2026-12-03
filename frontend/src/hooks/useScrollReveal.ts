import { useEffect, useRef } from 'react';

/**
 * useScrollReveal Hook
 * -------------------
 * Observes elements with the `.scroll-reveal` class within a container
 * and applies `.is-revealed` when scrolled into view using standard IntersectionObserver.
 * - Intro-aware: Delays viewport reveals until the cinematic intro finishes/clears,
 *   so the first page opened after intro animates dynamically in front of the user!
 * - Smooth scroll-triggered reveals with threshold: 0.05 and rootMargin: '0px 0px -40px 0px'.
 * - Preserves staggered animations on scroll.
 * - Supports dynamically rendered elements (e.g. async fetched courses) via MutationObserver.
 * - Bidirectional scroll awareness resets elements when scrolled far away so re-entering re-triggers.
 * - Fully respects prefers-reduced-motion and cleans up cleanly.
 */
export function useScrollReveal<T extends HTMLElement = HTMLDivElement>() {
  const containerRef = useRef<T | null>(null);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!containerRef.current || !('IntersectionObserver' in window) || prefersReducedMotion) {
      if (containerRef.current) {
        const elements = containerRef.current.querySelectorAll('.scroll-reveal');
        elements.forEach((el) => el.classList.add('is-revealed'));
      }
      return;
    }

    const SCENE_SELECTOR = '.scene-trans-stage-push, .scene-trans-whip-pan, .scene-trans-zoom-punch, .scene-trans-shutter-fold, .video-scene-transition';
    const ALL_SELECTOR = `.scroll-reveal, ${SCENE_SELECTOR}`;

    // Check if intro is active in DOM
    let isIntroActive = Boolean(document.getElementById('eduflow-cinematic-intro'));

    const observer = new IntersectionObserver(
      (entries) => {
        if (isIntroActive) return; // Do not reveal while intro curtain is covering the screen
        entries.forEach((entry) => {
          const isScene = entry.target.matches(SCENE_SELECTOR);
          if (entry.isIntersecting) {
            if (isScene) {
              entry.target.classList.add('scene-entered', 'video-scene-entered');
            } else {
              entry.target.classList.add('is-revealed');
            }
          } else {
            const rect = entry.target.getBoundingClientRect();
            if (rect.top > window.innerHeight * 0.95) {
              if (isScene) {
                entry.target.classList.remove('scene-entered', 'video-scene-entered');
              } else {
                entry.target.classList.remove('is-revealed');
              }
            }
          }
        });
      },
      {
        root: null,
        rootMargin: '0px 0px -40px 0px',
        threshold: 0.05,
      }
    );

    const observeElements = () => {
      if (!containerRef.current) return;
      const elements = containerRef.current.querySelectorAll(ALL_SELECTOR);
      elements.forEach((el) => {
        observer.observe(el);
      });
    };

    observeElements();

    // Observe newly rendered elements (such as courses loaded from API)
    const mutationObserver = new MutationObserver(() => {
      observeElements();
    });

    if (containerRef.current) {
      mutationObserver.observe(containerRef.current, {
        childList: true,
        subtree: true,
      });
    }

    // Unlocks scroll reveals once intro curtain begins lifting or completes
    const unlockScrollReveals = () => {
      isIntroActive = false;
      if (!containerRef.current) return;

      const elements = containerRef.current.querySelectorAll(ALL_SELECTOR);
      elements.forEach((el) => {
        const isScene = el.matches(SCENE_SELECTOR);
        const rect = el.getBoundingClientRect();
        // Elements currently in viewport or near top trigger their entrance
        if (rect.top < window.innerHeight - 20 && rect.bottom > 0) {
          if (isScene) {
            el.classList.add('scene-entered', 'video-scene-entered');
          } else {
            el.classList.add('is-revealed');
          }
        }
      });
    };

    window.addEventListener('eduflow:intro-transition', unlockScrollReveals);
    window.addEventListener('eduflow:intro-complete', unlockScrollReveals);

    // Initial check after paint if no intro is mounted
    let initTimer: ReturnType<typeof setTimeout> | null = null;
    if (!isIntroActive) {
      initTimer = setTimeout(unlockScrollReveals, 100);
    } else {
      // Failsafe timer so elements are never permanently hidden
      initTimer = setTimeout(unlockScrollReveals, 5500);
    }

    // Scroll handler for dynamic reveals
    const handleScrollCheck = () => {
      if (isIntroActive || !containerRef.current) return;
      const elements = containerRef.current.querySelectorAll(ALL_SELECTOR);
      elements.forEach((el) => {
        const isScene = el.matches(SCENE_SELECTOR);
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight - 20 && rect.bottom > 0) {
          if (isScene) {
            el.classList.add('scene-entered', 'video-scene-entered');
          } else {
            el.classList.add('is-revealed');
          }
        } else if (rect.top > window.innerHeight * 0.98) {
          if (isScene) {
            el.classList.remove('scene-entered', 'video-scene-entered');
          } else {
            el.classList.remove('is-revealed');
          }
        }
      });
    };

    window.addEventListener('scroll', handleScrollCheck, { passive: true });

    return () => {
      if (initTimer) clearTimeout(initTimer);
      window.removeEventListener('eduflow:intro-transition', unlockScrollReveals);
      window.removeEventListener('eduflow:intro-complete', unlockScrollReveals);
      window.removeEventListener('scroll', handleScrollCheck);
      observer.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  return containerRef;
}
