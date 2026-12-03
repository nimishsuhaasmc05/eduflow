import React, { useState, useRef, useEffect, useCallback } from 'react';

interface Card3DProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  maxTiltX?: number;
  maxTiltY?: number;
  perspective?: number;
  glare?: boolean;
  glareMaxOpacity?: number;
  disabled?: boolean;
}

export const Card3D: React.FC<Card3DProps> = ({
  children,
  className = '',
  maxTiltX = 4,
  maxTiltY = 4,
  perspective = 1000,
  glare = false,
  glareMaxOpacity = 0.15,
  disabled = false,
  style,
  onMouseMove,
  onMouseLeave,
  ...props
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [glarePos, setGlarePos] = useState({ x: 50, y: 50, opacity: 0 });
  const [isHovered, setIsHovered] = useState(false);
  const [supportsFinePointer, setSupportsFinePointer] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const pointerMedia = window.matchMedia('(hover: hover) and (pointer: fine)');
    const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');

    setSupportsFinePointer(pointerMedia.matches);
    setPrefersReducedMotion(motionMedia.matches);

    const onPointerChange = (e: MediaQueryListEvent) => setSupportsFinePointer(e.matches);
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);

    pointerMedia.addEventListener('change', onPointerChange);
    motionMedia.addEventListener('change', onMotionChange);

    return () => {
      pointerMedia.removeEventListener('change', onPointerChange);
      motionMedia.removeEventListener('change', onMotionChange);
    };
  }, []);

  const is3DActive = !disabled && supportsFinePointer && !prefersReducedMotion;

  const handlePointerMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!is3DActive || !cardRef.current) return;

      const rect = cardRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;

      // Subtle, refined 3D tilt with positive Z translation to eliminate any depth clipping
      const rotX = (0.5 - y) * maxTiltX * 2;
      const rotY = (x - 0.5) * maxTiltY * 2;

      setTilt({ x: rotX, y: rotY });
      if (glare) {
        setGlarePos({
          x: x * 100,
          y: y * 100,
          opacity: glareMaxOpacity,
        });
      }
      setIsHovered(true);

      if (onMouseMove) onMouseMove(e);
    },
    [is3DActive, maxTiltX, maxTiltY, glare, glareMaxOpacity, onMouseMove]
  );

  const handlePointerLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      setTilt({ x: 0, y: 0 });
      setGlarePos((prev) => ({ ...prev, opacity: 0 }));
      setIsHovered(false);

      if (onMouseLeave) onMouseLeave(e);
    },
    [onMouseLeave]
  );

  return (
    <div
      ref={cardRef}
      onMouseMove={handlePointerMove}
      onMouseLeave={handlePointerLeave}
      className={`relative select-none ${className}`}
      style={{
        transform: is3DActive && isHovered
          ? `perspective(${perspective}px) translateY(-4px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) scale3d(1.008, 1.008, 1.008)`
          : `perspective(${perspective}px) translateY(0) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)`,
        transition: isHovered
          ? 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.4s ease, box-shadow 0.4s ease'
          : 'transform 0.65s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.5s ease, box-shadow 0.6s ease',
        transformStyle: 'preserve-3d',
        willChange: 'transform',
        ...style,
      }}
      {...props}
    >
      {children}

      {/* Specular Radial Glare Reflection */}
      {glare && is3DActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden transition-opacity duration-300 z-20"
          style={{
            opacity: glarePos.opacity,
            background: `radial-gradient(circle 340px at ${glarePos.x}% ${glarePos.y}%, rgba(56, 189, 248, 0.12), transparent 70%)`,
          }}
        />
      )}
    </div>
  );
};
