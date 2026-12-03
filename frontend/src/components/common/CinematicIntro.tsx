import React, { useState, useEffect, useRef, useCallback } from 'react';

interface CinematicIntroProps {
  onComplete: () => void;
  onTransitionStart?: () => void;
}

type IntroScene = 'cover' | 'open' | 'leaf' | 'zoom' | 'handoff';

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
  phase: number;
}

interface NetworkRay {
  angle: number;
  radius: number;
  z: number;
  speed: number;
  length: number;
  color: string;
  nodeRadius: number;
  branchOffset: number;
  ringGroup: number;
}

const INTRO_SEEN_KEY = 'eduflow:intro-seen';
const SCENE_ORDER: IntroScene[] = ['cover', 'open', 'leaf', 'zoom', 'handoff'];

export const INTRO_TIMELINE_CONFIG = {
  fresh: { open: 650, leaf: 2250, zoom: 4650, zoomDuration: 1850, handoff: 6500, done: 7450 },
  repeat: { open: 300, leaf: 1100, zoom: 2400, zoomDuration: 1200, handoff: 3600, done: 4450 },
  maxScale: 14.0,
  handoffFadeMs: 950,
} as const;

/**
 * CinematicIntro — Signature EduFlow 5-Scene Opening Sequence
 * -----------------------------------------------------------
 * 1. cover   : Centered closed old educational book in 3D perspective on warm parchment (#F4EBDD).
 *              Front cover displays EduFlow with gold-foil/saffron (#D9A441) border & forest charcoal (#253B35/#1D2421) binding.
 * 2. open    : Book cover opens naturally (rotateY(-165deg)) with layered paper pages, soft shadows & warm lighting.
 * 3. leaf    : Detailed SVG Ficus benghalensis banyan leaf lifts gently inside the open book, veins illuminating in terracotta & saffron.
 * 4. zoom    : Continuous smooth zoom into the leaf's central vein while the 3D-projected radial network streams forward.
 * 5. handoff : Warm-light fade (#FAF6EE / #F4EBDD) seamlessly revealing the LandingPage hero underneath.
 */
export const CinematicIntro: React.FC<CinematicIntroProps> = ({
  onComplete,
  onTransitionStart,
}) => {
  const [scene, setScene] = useState<IntroScene>('cover');
  const [isRepeatVisit, setIsRepeatVisit] = useState<boolean>(false);
  const [isExiting, setIsExiting] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bookStageRef = useRef<HTMLDivElement | null>(null);
  const leafAnchorRef = useRef<HTMLDivElement | null>(null);
  const completedRef = useRef<boolean>(false);
  const sceneRef = useRef<IntroScene>('cover');
  const zoomStartRef = useRef<number | null>(null);
  const zoomDurationRef = useRef<number>(INTRO_TIMELINE_CONFIG.fresh.zoomDuration);
  const handoffStartRef = useRef<number | null>(null);

  useEffect(() => {
    sceneRef.current = scene;
    if (scene === 'zoom' && zoomStartRef.current === null) {
      zoomStartRef.current = performance.now();
    }
    if (scene === 'handoff' && handoffStartRef.current === null) {
      handoffStartRef.current = performance.now();
    }
  }, [scene]);

  const finishIntro = useCallback(
    (immediate = false) => {
      if (completedRef.current) return;
      completedRef.current = true;
      try {
        sessionStorage.setItem(INTRO_SEEN_KEY, '1');
      } catch {
        // Ignore storage errors in restricted contexts
      }
      setIsExiting(true);
      setScene('handoff');
      onTransitionStart?.();
      window.dispatchEvent(new CustomEvent('eduflow:intro-transition'));

      if (immediate) {
        window.dispatchEvent(new CustomEvent('eduflow:intro-complete'));
        onComplete();
      } else {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('eduflow:intro-complete'));
          onComplete();
        }, 460);
      }
    },
    [onComplete, onTransitionStart]
  );

  // ─── Choreographed 5-Scene Sequence & Reduced Motion / Session Awareness ───
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      finishIntro(true);
      return;
    }

    let seenBefore = false;
    try {
      seenBefore = sessionStorage.getItem(INTRO_SEEN_KEY) === '1';
    } catch {
      seenBefore = false;
    }
    setIsRepeatVisit(seenBefore);

    // Condensed replay on repeat visits in the same session; full 5-scene arc with extended zoom on fresh visit
    const timings = seenBefore
      ? INTRO_TIMELINE_CONFIG.repeat
      : INTRO_TIMELINE_CONFIG.fresh;

    zoomDurationRef.current = timings.zoomDuration;

    const tOpen = window.setTimeout(() => setScene('open'), timings.open);
    const tLeaf = window.setTimeout(() => setScene('leaf'), timings.leaf);
    const tZoom = window.setTimeout(() => setScene('zoom'), timings.zoom);
    const tHandoff = window.setTimeout(() => {
      setScene('handoff');
      setIsExiting(true);
      onTransitionStart?.();
      window.dispatchEvent(new CustomEvent('eduflow:intro-transition'));
    }, timings.handoff);

    const tDone = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        try {
          sessionStorage.setItem(INTRO_SEEN_KEY, '1');
        } catch {
          // Ignore storage errors
        }
        window.dispatchEvent(new CustomEvent('eduflow:intro-complete'));
        onComplete();
      }
    }, timings.done);

    return () => {
      window.clearTimeout(tOpen);
      window.clearTimeout(tLeaf);
      window.clearTimeout(tZoom);
      window.clearTimeout(tHandoff);
      window.clearTimeout(tDone);
    };
  }, [finishIntro, onComplete, onTransitionStart]);

  // ─── Escape Key Handler ──────────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finishIntro(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [finishIntro]);

  // ─── 3D Radial Knowledge Network & Ambient Botanical Motes Canvas ─────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const palette = ['#E76F45', '#D9A441', '#E6A65D', '#8C5835'];
    const motes: AmbientMote[] = Array.from({ length: 32 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.25,
      vy: -Math.random() * 0.32 - 0.08,
      size: Math.random() * 2.1 + 1.0,
      alpha: Math.random() * 0.34 + 0.12,
      color: palette[i % palette.length],
      phase: Math.random() * Math.PI * 2,
    }));

    const rayPalette = ['#E76F45', '#D9A441', '#E6A65D', '#F0835A'];
    const rayCount = 72;
    const rays: NetworkRay[] = Array.from({ length: rayCount }, (_, i) => {
      const arm = i % 12;
      const baseAngle = (arm / 12) * Math.PI * 2;
      const jitter = ((i * 37) % 100) / 100 - 0.5;
      return {
        angle: baseAngle + jitter * 0.28,
        radius: 0.14 + (((i * 19) % 100) / 100) * 0.86,
        z: 0.06 + (i / rayCount) * 0.94,
        speed: 0.42 + (((i * 23) % 100) / 100) * 0.48,
        length: 0.11 + (((i * 13) % 100) / 100) * 0.14,
        color: rayPalette[i % rayPalette.length],
        nodeRadius: 1.8 + (i % 3) * 0.9,
        branchOffset: (i % 2 === 0 ? 1 : -1) * (0.04 + ((i * 7) % 10) * 0.008),
        ringGroup: arm,
      };
    });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let isPaused = document.hidden;

    const render = (now: number) => {
      if (isPaused) {
        rafId = 0;
        return;
      }

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      const currentScene = sceneRef.current;
      const isLeafActive = currentScene === 'leaf';
      const isZoomActive = currentScene === 'zoom' || currentScene === 'handoff';

      let zoomProgress = 0;
      if (isZoomActive && zoomStartRef.current !== null) {
        zoomProgress = Math.min(
          1,
          (now - zoomStartRef.current) / Math.max(300, zoomDurationRef.current)
        );
      }
      if (currentScene === 'handoff') {
        zoomProgress = 1;
      }

      // Smoothly drive multi-scale continuous camera zoom into the leaf's central vein
      if (bookStageRef.current && (currentScene === 'zoom' || currentScene === 'handoff')) {
        // Smooth cubic ease-in-out zoom curve starting seamlessly from scale(1.03)
        const eased =
          zoomProgress < 0.5
            ? 4 * zoomProgress * zoomProgress * zoomProgress
            : 1 - Math.pow(-2 * zoomProgress + 2, 3) / 2;
        const scale = 1.03 * Math.pow(INTRO_TIMELINE_CONFIG.maxScale, eased);
        // Keep zoomed-in leaf & veins visible through mid-zoom, then crossfade cleanly into knowledge universe
        const stageOpacity = zoomProgress < 0.72 ? 1 : Math.max(0, 1 - (zoomProgress - 0.72) / 0.28);
        bookStageRef.current.style.transform = `rotateX(${(1 - eased) * 8}deg) scale(${scale.toFixed(4)})`;
        bookStageRef.current.style.opacity = stageOpacity.toFixed(3);
      } else if (bookStageRef.current) {
        bookStageRef.current.style.transform = '';
        bookStageRef.current.style.opacity = '';
      }

      const cx = width * 0.5;
      const cy = height * 0.5;

      // Warm parchment & illuminated radial core glow
      const glowStrength = isZoomActive
        ? 0.14 + zoomProgress * 0.24
        : isLeafActive
          ? 0.14
          : 0.08;
      const glowRadius = Math.max(width, height) * (isZoomActive ? 0.55 + zoomProgress * 0.2 : 0.45);
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, glowRadius);
      glow.addColorStop(
        0,
        isZoomActive
          ? `rgba(250, 246, 238, ${Math.min(0.9, 0.28 + zoomProgress * 0.62)})`
          : `rgba(231, 111, 69, ${glowStrength})`
      );
      glow.addColorStop(0.38, `rgba(217, 164, 65, ${glowStrength * 0.72})`);
      glow.addColorStop(1, 'rgba(244, 235, 221, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Ambient floating botanical motes (fade out gently as 3D network takes over)
      const moteFade = isZoomActive ? Math.max(0, 1 - zoomProgress * 1.4) : 1;
      if (moteFade > 0.01) {
        const speedBoost = isLeafActive ? 1.6 : 1.0;
        for (let i = 0; i < motes.length; i++) {
          const p = motes[i];
          p.x += (p.vx * speedBoost + Math.sin(elapsed + p.phase) * 0.14) * (dt * 60);
          p.y += p.vy * speedBoost * (dt * 60);

          if (p.y < -12) {
            p.y = height + 12;
            p.x = Math.random() * width;
          }
          if (p.x < -12) p.x = width + 12;
          if (p.x > width + 12) p.x = -12;

          const twinkle = 0.65 + 0.35 * Math.sin(elapsed * 2.1 + p.phase);
          ctx.globalAlpha = p.alpha * twinkle * moteFade * (isLeafActive ? 1.2 : 0.85);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Scene 4: Multi-Scale 3D-Projected Radial Knowledge Network & Geometric Lattice Rings
      if (isZoomActive) {
        const handoffFade =
          currentScene === 'handoff' && handoffStartRef.current !== null
            ? Math.max(0, 1 - (now - handoffStartRef.current) / INTRO_TIMELINE_CONFIG.handoffFadeMs)
            : 1;
        const networkAlpha = Math.min(1, zoomProgress * 2.0) * handoffFade;
        const focal = Math.min(width, height) * 0.56;
        const speedMultiplier = 0.45 + zoomProgress * 2.15;

        // Subtle expanding geometric lattice rings representing multi-scale knowledge horizons
        for (let ringIdx = 0; ringIdx < 3; ringIdx++) {
          const ringPhase = (elapsed * 0.32 + ringIdx * 0.33) % 1;
          const ringR = (0.08 + ringPhase * 0.62) * Math.min(width, height);
          const ringAlpha = Math.sin(ringPhase * Math.PI) * 0.24 * networkAlpha;
          if (ringAlpha > 0.01) {
            ctx.strokeStyle = ringIdx % 2 === 0 ? '#D9A441' : '#E76F45';
            ctx.globalAlpha = ringAlpha;
            ctx.lineWidth = 1.1;
            ctx.setLineDash([6, 10]);
            ctx.beginPath();
            ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        const projectedNodes: Array<{ x: number; y: number; z: number; arm: number; color: string }> = [];

        for (let i = 0; i < rays.length; i++) {
          const r = rays[i];
          r.z -= r.speed * speedMultiplier * dt;
          if (r.z <= 0.03) {
            r.z += 0.97;
          }

          const zNear = r.z;
          const zFar = Math.min(1.08, r.z + r.length * (0.7 + zoomProgress * 0.9));

          const perspNear = focal / Math.max(0.04, zNear);
          const perspFar = focal / Math.max(0.04, zFar);

          const x1 = cx + Math.cos(r.angle) * r.radius * perspNear;
          const y1 = cy + Math.sin(r.angle) * r.radius * perspNear;
          const x2 = cx + Math.cos(r.angle + r.branchOffset * zFar) * r.radius * perspFar;
          const y2 = cy + Math.sin(r.angle + r.branchOffset * zFar) * r.radius * perspFar;

          const depthFade = Math.sin(Math.min(1, (1 - zNear) * 1.15) * Math.PI * 0.85);
          const alpha = Math.max(0, Math.min(1, depthFade * networkAlpha));
          if (alpha <= 0.01) continue;

          // Pathway streak
          ctx.strokeStyle = r.color;
          ctx.globalAlpha = alpha * 0.62;
          ctx.lineWidth = Math.max(0.75, (1 - zNear) * 3.1);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          // Glowing knowledge node at leading tip
          const nodeSize = Math.max(1.2, r.nodeRadius * (1.25 - zNear) * 1.8);
          const halo = ctx.createRadialGradient(x1, y1, 0, x1, y1, nodeSize * 3.4);
          halo.addColorStop(0, r.color);
          halo.addColorStop(1, 'rgba(231, 111, 69, 0)');
          ctx.globalAlpha = alpha * 0.55;
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(x1, y1, nodeSize * 3.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = alpha * 0.92;
          ctx.fillStyle = '#FAF6EE';
          ctx.beginPath();
          ctx.arc(x1, y1, nodeSize * 0.72, 0, Math.PI * 2);
          ctx.fill();

          if (zNear > 0.12 && zNear < 0.88) {
            projectedNodes.push({ x: x1, y: y1, z: zNear, arm: r.ringGroup, color: r.color });
          }
        }

        // Subtle cross-vein filaments between nearby depth nodes
        ctx.lineWidth = 0.85;
        for (let i = 0; i < projectedNodes.length; i++) {
          const a = projectedNodes[i];
          for (let j = i + 1; j < Math.min(i + 5, projectedNodes.length); j++) {
            const b = projectedNodes[j];
            if (Math.abs(a.z - b.z) < 0.14) {
              ctx.strokeStyle = a.color;
              ctx.globalAlpha = networkAlpha * 0.22 * (1 - Math.abs(a.z - b.z) / 0.14);
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      rafId = window.requestAnimationFrame(render);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        isPaused = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        isPaused = false;
        lastTime = performance.now();
        if (!rafId) {
          rafId = window.requestAnimationFrame(render);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!isPaused) {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const isClosed = scene === 'cover';
  const isBookOpen = scene !== 'cover';
  const isLeafLifted = scene === 'leaf' || scene === 'zoom' || scene === 'handoff';
  const isVeinIlluminated = scene === 'leaf' || scene === 'zoom' || scene === 'handoff';
  const isZooming = scene === 'zoom' || scene === 'handoff';
  const isHandoff = scene === 'handoff' || isExiting;

  return (
    <div
      id="eduflow-cinematic-intro"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden select-none bg-[#F4EBDD] transition-opacity duration-[1000ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isHandoff ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{ perspective: '1400px' }}
      role="region"
      aria-live="polite"
      aria-label="EduFlow opening animation: educational book opening to reveal an illuminated banyan leaf"
    >
      {/* Warm Parchment & Atmospheric Vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(250, 246, 238, 0.94) 0%, rgba(244, 235, 221, 0.97) 58%, rgba(226, 213, 193, 0.9) 100%)',
        }}
      />

      {/* 3D Radial Knowledge Network & Botanical Motes Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" aria-hidden="true" />

      {/* Top-Right Accessible Skip Intro Control */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-30 flex items-center gap-2">
        {isRepeatVisit && (
          <span className="hidden sm:inline-block text-[11px] font-mono text-[#5C6660] tracking-wide">
            Quick resume
          </span>
        )}
        <button
          type="button"
          onClick={() => finishIntro(false)}
          aria-label="Skip opening animation"
          className="px-4 py-2 rounded-full bg-[#FAF6EE]/90 hover:bg-[#EFE3D0] border border-[#D5C5AE] hover:border-[#E76F45]/60 text-[#253B35] text-xs font-medium tracking-wide shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]"
        >
          Skip Intro <span className="ml-1 text-[#5C6660] font-mono text-[10px]">ESC</span>
        </button>
      </div>

      {/* Main Centered Stage */}
      <div
        className="relative z-10 flex flex-col items-center justify-center w-full max-w-2xl px-4 sm:px-6"
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* Subtle Editorial Caption (Appears only after book opens so Scene 1 is pure EduFlow book cover) */}
        <div
          className={`mb-4 sm:mb-6 text-center transition-all duration-700 ease-out ${
            isZooming
              ? 'opacity-0 -translate-y-4 scale-95'
              : isBookOpen
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2 pointer-events-none'
          }`}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EFE3D0]/90 border border-[#D5C5AE] text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.2em] text-[#253B35] mb-2.5">
            <span
              className={`w-1.5 h-1.5 rounded-full transition-colors duration-500 ${
                isVeinIlluminated ? 'bg-[#E76F45]' : 'bg-[#D9A441]'
              }`}
            />
            <span>Preserved Knowledge • Awakened</span>
          </div>

          <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight text-[#1D2421] leading-none">
            <span>Edu</span>
            <span className="text-[#E76F45]">Flow</span>
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-[#5C6660] tracking-wide max-w-md mx-auto">
            From quiet pages to living pathways of understanding.
          </p>
        </div>

        {/* ─── Scenes 1-4: 3D Old Book + Opening Cover + Banyan Leaf + Continuous Zoom Target ─── */}
        <div
          ref={bookStageRef}
          className="relative flex items-center justify-center w-[280px] h-[200px] sm:w-[400px] sm:h-[270px] md:w-[456px] md:h-[304px] will-change-transform"
          style={{
            transformStyle: 'preserve-3d',
            transition: isZooming ? 'none' : 'transform 950ms cubic-bezier(0.22, 1, 0.36, 1)',
            transform: isClosed
              ? 'rotateX(16deg) rotateY(-8deg) scale(0.96)'
              : isLeafLifted
                ? 'rotateX(10deg) rotateY(0deg) scale(1.03)'
                : 'rotateX(13deg) rotateY(0deg) scale(1)',
          }}
        >
          {/* Soft Table Shadow beneath Book */}
          <div
            className="absolute -bottom-5 w-[86%] h-9 rounded-full blur-xl transition-all duration-700 pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse at center, rgba(29, 36, 33, 0.26) 0%, transparent 72%)',
              opacity: isZooming ? 0 : isClosed ? 0.72 : 0.88,
              transform: isClosed ? 'translateX(-22%) scaleX(0.62)' : 'translateX(0%) scaleX(1)',
            }}
          />

          {/* Horizontal Centering Wrapper: shifts closed book (-25%) so closed cover is centered, then glides to 0% as it opens */}
          <div
            className="relative w-full h-full transition-transform duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transformStyle: 'preserve-3d',
              transform: isClosed ? 'translateX(-25%)' : 'translateX(0%)',
            }}
          >
            {/* Book Back Cover & Page Block */}
            <div
              className="relative w-full h-full rounded-xl p-2 sm:p-2.5 transition-all duration-700"
              style={{
                transformStyle: 'preserve-3d',
                backgroundColor: isBookOpen ? '#253B35' : 'transparent',
                border: isBookOpen ? '1px solid #1D2421' : '1px solid transparent',
                boxShadow: isBookOpen ? '0 24px 48px rgba(29,36,33,0.24)' : 'none',
              }}
            >
              {/* Layered Page-Edge Thickness (Bottom & Right) */}
              <div
                className="absolute -bottom-2 right-2 h-2.5 rounded-b-lg bg-gradient-to-b from-[#EFE3D0] via-[#D5C5AE] to-[#253B35] border-x border-b border-[#1D2421]/60 pointer-events-none transition-all duration-700"
                style={{
                  transform: 'translateZ(-4px)',
                  left: isBookOpen ? '0.5rem' : '50%',
                }}
              />
              <div
                className="absolute top-2 bottom-2 -right-2 w-2.5 rounded-r-lg bg-gradient-to-r from-[#EFE3D0] via-[#D5C5AE] to-[#1D2421] border-y border-r border-[#1D2421]/60 pointer-events-none"
                style={{ transform: 'translateZ(-4px)' }}
              />

              {/* Center Book Spine Gutter (appears after cover crosses -90deg) */}
              <div
                className="absolute inset-y-1 left-1/2 -translate-x-1/2 w-5 bg-gradient-to-r from-[#1D2421]/65 via-[#121413]/85 to-[#1D2421]/65 rounded-sm z-20 pointer-events-none transition-opacity duration-500 delay-200"
                style={{ opacity: isBookOpen ? 1 : 0 }}
              />

              {/* Open Two-Page Parchment Spread */}
              <div
                className="relative w-full h-full grid grid-cols-2 rounded-lg overflow-hidden border transition-all duration-500 delay-200"
                style={{
                  backgroundColor: isBookOpen ? '#FAF6EE' : 'transparent',
                  borderColor: isBookOpen ? '#D5C5AE' : 'transparent',
                }}
              >
                {/* Left Page (Revealed only after front cover crosses -90deg so zero intersection/pop-in) */}
                <div
                  className="relative h-full bg-gradient-to-r from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] border-r border-[#D5C5AE]/80 p-3 sm:p-5 flex flex-col justify-between transition-opacity duration-500 delay-300"
                  style={{ opacity: isBookOpen ? 1 : 0 }}
                >
                  <div className="space-y-2.5 opacity-45">
                    <div className="h-[1px] w-4/5 bg-[#8C5835]/45" />
                    <div className="h-[1px] w-full bg-[#8C5835]/30" />
                    <div className="h-[1px] w-3/4 bg-[#8C5835]/30" />
                    <div className="h-[1px] w-5/6 bg-[#8C5835]/25" />
                    <div className="h-[1px] w-2/3 bg-[#8C5835]/25" />
                  </div>
                  <div className="text-[9px] sm:text-[10px] font-mono text-[#5C6660]/80">
                    Ficus benghalensis — Folio IV
                  </div>
                  {/* Stacked page-edge thickness */}
                  <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-[#D5C5AE] to-transparent" />
                </div>

                {/* Right Page */}
                <div className="relative h-full bg-gradient-to-l from-[#EFE3D0] via-[#FAF6EE] to-[#F4EBDD] p-3 sm:p-5 flex flex-col justify-between">
                  <div className="space-y-2.5 opacity-40">
                    <div className="h-[1px] w-3/4 bg-[#8C5835]/35 ml-auto" />
                    <div className="h-[1px] w-full bg-[#8C5835]/25" />
                    <div className="h-[1px] w-4/5 bg-[#8C5835]/25 ml-auto" />
                    <div className="h-[1px] w-5/6 bg-[#8C5835]/20" />
                  </div>
                  <div className="text-[9px] sm:text-[10px] font-mono text-[#5C6660]/75 text-right">
                    {isVeinIlluminated ? 'Pathways Active' : 'Archived Specimen'}
                  </div>
                  {/* Stacked page-edge thickness */}
                  <div className="absolute inset-y-0 right-0 w-2 bg-gradient-to-l from-[#D5C5AE] to-transparent" />
                </div>

                {/* Staggered Physical Turning Pages (fan open sequentially behind the cover) */}
                <div
                  className="absolute inset-y-0 left-1/2 right-0 origin-left bg-gradient-to-r from-[#EFE3D0] to-[#FAF6EE] border-l border-[#D5C5AE] pointer-events-none transition-all duration-[950ms] ease-[cubic-bezier(0.22,1,0.36,1)] delay-150"
                  style={{
                    backfaceVisibility: 'hidden',
                    transform: isBookOpen ? 'translateZ(4px) rotateY(-175deg)' : 'translateZ(4px) rotateY(0deg)',
                    opacity: isBookOpen ? 0.92 : 0,
                  }}
                />
                <div
                  className="absolute inset-y-0 left-1/2 right-0 origin-left bg-gradient-to-r from-[#F4EBDD] to-[#FAF6EE] border-l border-[#D5C5AE] pointer-events-none transition-all duration-[950ms] ease-[cubic-bezier(0.22,1,0.36,1)] delay-300"
                  style={{
                    backfaceVisibility: 'hidden',
                    transform: isBookOpen ? 'translateZ(2px) rotateY(-170deg)' : 'translateZ(2px) rotateY(0deg)',
                    opacity: isBookOpen ? 0.85 : 0,
                  }}
                />
              </div>

              {/* ─── Scene 1 & 2: Double-Sided 3D Front Cover (Right Half -> Swings Left -178deg) ─── */}
              <div
                className="absolute inset-y-2 right-2 left-1/2 origin-left transition-transform duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)] pointer-events-none z-30"
                style={{
                  transformStyle: 'preserve-3d',
                  transform: isBookOpen ? 'rotateY(-178deg)' : 'rotateY(0deg)',
                }}
              >
                {/* Front Face of Closed Book Cover */}
                <div
                  className="absolute inset-0 rounded-r-lg bg-gradient-to-br from-[#253B35] via-[#1D2421] to-[#121413] border border-[#D9A441]/35 shadow-2xl flex items-center justify-center p-3 sm:p-4"
                  style={{ backfaceVisibility: 'hidden' }}
                >
                  {/* Forest Charcoal Spine Band */}
                  <div className="absolute inset-y-0 left-0 w-3.5 sm:w-4 bg-gradient-to-r from-[#121413] via-[#1D2421] to-[#253B35] border-r border-[#D9A441]/30 rounded-l-[2px] flex flex-col justify-evenly py-4 px-0.5">
                    <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
                    <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
                    <span className="h-[1.5px] w-full bg-[#D9A441]/55 rounded-full" />
                  </div>

                  {/* Gold-Foil Editorial Border Detailing */}
                  <div className="relative w-full h-full ml-2.5 rounded border border-[#D9A441]/55 p-2 flex flex-col items-center justify-center text-center">
                    <div className="absolute inset-1 rounded-[2px] border border-[#D9A441]/25 pointer-events-none" />
                    {/* Corner Foil Accents */}
                    <span className="absolute top-1.5 left-1.5 w-2 h-2 border-t border-l border-[#D9A441]/80" />
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 border-t border-r border-[#D9A441]/80" />
                    <span className="absolute bottom-1.5 left-1.5 w-2 h-2 border-b border-l border-[#D9A441]/80" />
                    <span className="absolute bottom-1.5 right-1.5 w-2 h-2 border-b border-r border-[#D9A441]/80" />

                    {/* Medallion */}
                    <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-full border border-[#D9A441]/70 bg-[#121413]/50 mb-2 flex items-center justify-center shadow-inner">
                      <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-[#E76F45] to-[#D9A441]" />
                    </div>

                    <span className="font-display text-sm sm:text-lg font-semibold text-[#F4EBDD] tracking-wide">
                      Edu<span className="text-[#D9A441]">Flow</span>
                    </span>
                    <span className="mt-1 text-[8px] sm:text-[9px] font-mono uppercase tracking-[0.24em] text-[#D9A441]/85">
                      Codex • Vol. I
                    </span>
                  </div>
                </div>

                {/* Inner Lining of Front Cover (Visible when open) */}
                <div
                  className="absolute inset-0 rounded-l-lg bg-gradient-to-bl from-[#EFE3D0] via-[#F4EBDD] to-[#E2D5C1] border border-[#D5C5AE] flex flex-col items-center justify-center p-4 shadow-inner"
                  style={{
                    backfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="w-full h-full rounded border border-[#D9A441]/35 flex flex-col items-center justify-center p-3 text-center">
                    <span className="text-[8px] sm:text-[9px] font-mono uppercase tracking-[0.22em] text-[#5C6660]">
                      Ex Libris
                    </span>
                    <span className="mt-1 font-display text-xs sm:text-sm font-semibold text-[#253B35]">
                      EduFlow Archive
                    </span>
                  </div>
                </div>
              </div>

              {/* ─── Scene 3 & 4: Preserved Banyan Leaf (Ficus benghalensis) ─── */}
              <div
                ref={leafAnchorRef}
                className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none transition-all duration-700 ease-out"
                style={{
                  transformStyle: 'preserve-3d',
                  transform: isLeafLifted
                    ? 'translateZ(30px) translateY(-4px) rotateX(-5deg) scale(1.04)'
                    : 'translateZ(2px) translateY(6px) rotateX(0deg) scale(0.84)',
                  opacity: isLeafLifted ? 1 : 0,
                }}
              >
                <svg
                  viewBox="0 0 240 280"
                  className="w-36 h-44 sm:w-48 sm:h-56 md:w-52 md:h-60 drop-shadow-[0_14px_22px_rgba(29,36,33,0.22)]"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="banyanLeafBody" x1="20%" y1="10%" x2="85%" y2="90%">
                      <stop offset="0%" stopColor="#A6683C" />
                      <stop offset="48%" stopColor="#8C5835" />
                      <stop offset="100%" stopColor="#6F5E3C" />
                    </linearGradient>

                    <linearGradient id="banyanVeinGlow" x1="50%" y1="100%" x2="50%" y2="0%">
                      <stop offset="0%" stopColor="#D9A441" />
                      <stop offset="52%" stopColor="#E76F45" />
                      <stop offset="100%" stopColor="#E6A65D" />
                    </linearGradient>
                  </defs>

                  {/* Broad Ovate-Cordate Ficus benghalensis Silhouette */}
                  <path
                    d="M120 22
                       C144 44, 194 76, 202 134
                       C208 184, 178 228, 134 234
                       C126 235, 122 232, 120 228
                       C118 232, 114 235, 106 234
                       C62 228, 32 184, 38 134
                       C46 76, 96 44, 120 22 Z"
                    fill="url(#banyanLeafBody)"
                    stroke="#5C3D24"
                    strokeWidth="2"
                  />

                  {/* Subtle Pressed Leaf Surface Highlight */}
                  <path
                    d="M120 28 C142 52, 178 82, 186 132 C190 166, 172 204, 136 220 C128 168, 124 96, 120 28 Z"
                    fill="rgba(250, 246, 238, 0.09)"
                  />

                  {/* Petiole (Stem) */}
                  <path
                    d="M120 228 Q121 250 116 268"
                    fill="none"
                    stroke="#5C3D24"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />

                  {/* Base Structural Veins */}
                  <g fill="none" stroke="#D5C5AE" strokeOpacity="0.45" strokeLinecap="round">
                    <path d="M120 228 L120 30" strokeWidth="2.6" />
                    <path d="M120 202 Q88 192 56 172" strokeWidth="1.6" />
                    <path d="M120 172 Q82 154 48 134" strokeWidth="1.6" />
                    <path d="M120 140 Q86 120 58 98" strokeWidth="1.4" />
                    <path d="M120 108 Q94 90 76 68" strokeWidth="1.2" />
                    <path d="M120 76 Q104 62 94 46" strokeWidth="1.0" />
                    <path d="M120 202 Q152 192 184 172" strokeWidth="1.6" />
                    <path d="M120 172 Q158 154 192 134" strokeWidth="1.6" />
                    <path d="M120 140 Q154 120 182 98" strokeWidth="1.4" />
                    <path d="M120 108 Q146 90 164 68" strokeWidth="1.2" />
                    <path d="M120 76 Q136 62 146 46" strokeWidth="1.0" />
                  </g>

                  {/* Illuminated Warm Terracotta / Saffron Knowledge Pathways (progressive draw over leaf phase) */}
                  <g
                    fill="none"
                    stroke="url(#banyanVeinGlow)"
                    strokeLinecap="round"
                    style={{
                      opacity: isVeinIlluminated ? 1 : 0,
                      transition: 'opacity 700ms ease-out 250ms',
                    }}
                  >
                    <path
                      d="M120 264 L120 30"
                      strokeWidth="3.2"
                      strokeDasharray="240"
                      strokeDashoffset={isVeinIlluminated ? 0 : 240}
                      style={{ transition: 'stroke-dashoffset 1050ms ease-out 300ms' }}
                    />
                    {[
                      'M120 202 Q88 192 56 172',
                      'M120 172 Q82 154 48 134',
                      'M120 140 Q86 120 58 98',
                      'M120 108 Q94 90 76 68',
                      'M120 202 Q152 192 184 172',
                      'M120 172 Q158 154 192 134',
                      'M120 140 Q154 120 182 98',
                      'M120 108 Q146 90 164 68',
                    ].map((d, idx) => (
                      <path
                        key={d}
                        d={d}
                        strokeWidth="1.9"
                        strokeDasharray="110"
                        strokeDashoffset={isVeinIlluminated ? 0 : 110}
                        style={{
                          transition: `stroke-dashoffset 800ms ease-out ${650 + idx * 85}ms`,
                        }}
                      />
                    ))}
                  </g>

                  {/* Glowing Knowledge Nodes Along Leaf Veins (illuminate after veins draw) */}
                  <g
                    fill="#FAF6EE"
                    stroke="#E76F45"
                    strokeWidth="1.5"
                    style={{
                      opacity: isVeinIlluminated ? 1 : 0,
                      transition: 'opacity 650ms ease-out 1350ms',
                    }}
                  >
                    <circle cx="120" cy="140" r="3.6" />
                    <circle cx="120" cy="96" r="2.9" />
                    <circle cx="72" cy="154" r="2.5" />
                    <circle cx="168" cy="154" r="2.5" />
                    <circle cx="84" cy="108" r="2.3" />
                    <circle cx="156" cy="108" r="2.3" />
                  </g>
                </svg>
              </div>
            </div>
          </div>
        </div>

        {/* Subtle Scene Indicator Dots */}
        <div
          className={`mt-6 sm:mt-7 flex items-center gap-2 transition-opacity duration-400 ${
            isZooming ? 'opacity-0' : 'opacity-100'
          }`}
          aria-hidden="true"
        >
          {SCENE_ORDER.map((step) => {
            const active = scene === step;
            return (
              <span
                key={step}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  active ? 'w-6 bg-[#E76F45]' : 'w-1.5 bg-[#D5C5AE]'
                }`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
