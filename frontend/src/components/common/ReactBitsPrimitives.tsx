import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'framer-motion';

interface BlurTextProps {
  text: string;
  className?: string;
  delay?: number;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
}

/**
 * React Bits-inspired BlurText reveal.
 * Animates words smoothly from blurred + offset to crisp, respecting prefers-reduced-motion.
 */
export const BlurText: React.FC<BlurTextProps> = ({
  text,
  className = '',
  delay = 0,
  as = 'h1',
}) => {
  const prefersReduced = useReducedMotion();
  const words = text.split(' ');
  const Tag = as;

  if (prefersReduced) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag className={className}>
      {words.map((word, idx) => (
        <React.Fragment key={`${word}-${idx}`}>
          <motion.span
            initial={{ opacity: 0.25, y: 6, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{
              duration: 0.36,
              delay: delay + idx * 0.04,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="inline-block"
          >
            {word}
          </motion.span>
          {idx < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </Tag>
  );
};

interface CountUpProps {
  to: number;
  durationMs?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}

/**
 * React Bits-inspired CountUp number animation for KPIs and progress counters.
 */
export const CountUp: React.FC<CountUpProps> = ({
  to,
  durationMs = 700,
  suffix = '',
  prefix = '',
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const [val, setVal] = useState<number>(prefersReduced ? to : 0);

  useEffect(() => {
    if (prefersReduced || !Number.isFinite(to)) {
      setVal(to);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setVal(Math.round(to * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [to, durationMs, prefersReduced]);

  return (
    <span className={className}>
      {prefix}
      {Number.isFinite(val) ? val.toLocaleString() : '0'}
      {suffix}
    </span>
  );
};

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  spotlightColor?: string;
  onClick?: () => void;
}

/**
 * React Bits-inspired SpotlightCard with Warm Editorial terracotta/saffron radial glow.
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  spotlightColor = 'rgba(231, 111, 69, 0.11)',
  onClick,
}) => {
  const prefersReduced = useReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0, opacity: 0 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReduced || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      opacity: 1,
    });
  };

  return (
    <motion.div
      ref={cardRef}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setPos((prev) => ({ ...prev, opacity: 0 }))}
      whileHover={prefersReduced ? undefined : { y: -2 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={`relative overflow-hidden ${className}`}
    >
      {!prefersReduced && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-px transition-opacity duration-300"
          style={{
            opacity: pos.opacity,
            background: `radial-gradient(280px circle at ${pos.x}px ${pos.y}px, ${spotlightColor}, transparent 75%)`,
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
};

interface MagnetButtonProps {
  children: React.ReactNode;
  className?: string;
  strength?: number;
}

/**
 * React Bits-inspired subtle magnetic hover wrapper for primary editorial CTAs.
 */
export const MagnetButton: React.FC<MagnetButtonProps> = ({
  children,
  className = '',
  strength = 0.16,
}) => {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  if (prefersReduced) {
    return <div className={`inline-block ${className}`}>{children}</div>;
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={(e) => {
        if (!ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        setOffset({
          x: Math.max(-8, Math.min(8, (e.clientX - cx) * strength)),
          y: Math.max(-6, Math.min(6, (e.clientY - cy) * strength)),
        });
      }}
      onMouseLeave={() => setOffset({ x: 0, y: 0 })}
      animate={{ x: offset.x, y: offset.y }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      className={`inline-block ${className}`}
    >
      {children}
    </motion.div>
  );
};

interface StaggerProps {
  children: React.ReactNode;
  className?: string;
}

export const StaggerGrid: React.FC<StaggerProps> = ({ children, className = '' }) => {
  const prefersReduced = useReducedMotion();
  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.055 } },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem: React.FC<StaggerProps> = ({ children, className = '' }) => {
  const prefersReduced = useReducedMotion();
  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};
