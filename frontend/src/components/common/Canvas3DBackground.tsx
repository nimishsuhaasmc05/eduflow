import React, { useEffect, useRef } from 'react';

/**
 * Canvas3DBackground
 * Serene, minimal Warm Editorial 3D background:
 * - A single, slender orbital ring gently rotating in 3D perspective
 * - One soft, glowing terracotta/saffron beacon calmly traversing the orbit
 * - A quiet, warm amber ambient aura at the horizon center
 * - Sparse, slow-floating warm particles responding subtly to cursor parallax
 */
export const Canvas3DBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const handleResize = () => {
      if (!canvas) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    handleResize();

    const mouse = { x: 0, y: 0, targetX: 0, targetY: 0 };
    let time = 0;

    const handleMouseMove = (e: MouseEvent) => {
      mouse.targetX = (e.clientX / width - 0.5) * 2;
      mouse.targetY = (e.clientY / height - 0.5) * 2;
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('mousemove', handleMouseMove, { passive: true });

    interface SimpleMote {
      x: number;
      y: number;
      z: number;
      radius: number;
      alpha: number;
      pulseRate: number;
      phase: number;
    }

    const MOTE_COUNT = 30;
    const motes: SimpleMote[] = [];
    for (let i = 0; i < MOTE_COUNT; i++) {
      motes.push({
        x: (Math.random() - 0.5) * 1400,
        y: (Math.random() - 0.5) * 900,
        z: Math.random() * 600 + 100,
        radius: Math.random() * 1.2 + 0.6,
        alpha: Math.random() * 0.25 + 0.1,
        pulseRate: Math.random() * 0.8 + 0.4,
        phase: Math.random() * Math.PI * 2,
      });
    }

    const PERSPECTIVE = 650;
    const project = (x3d: number, y3d: number, z3d: number, ox: number, oy: number) => {
      const zFinal = z3d + 480;
      if (zFinal <= 20) return { x: 0, y: 0, scale: 0, visible: false };
      const scale = PERSPECTIVE / zFinal;
      return {
        x: ox + x3d * scale,
        y: oy + y3d * scale,
        scale,
        visible: true,
      };
    };

    const RING_RADIUS = 210;
    const RING_PITCH = 0.68;
    const RING_ROLL = 0.18;
    const RING_SEGMENTS = 64;

    const render = () => {
      if (!prefersReduced) {
        time += 0.009;
        mouse.x += (mouse.targetX - mouse.x) * 0.03;
        mouse.y += (mouse.targetY - mouse.y) * 0.03;
      }

      ctx.clearRect(0, 0, width, height);

      const centerX = width * 0.5;
      const centerY = height * 0.46;

      const camYaw = mouse.x * 0.12;
      const camPitch = mouse.y * 0.09;

      const cosCY = Math.cos(camYaw);
      const sinCY = Math.sin(camYaw);
      const cosCP = Math.cos(camPitch);
      const sinCP = Math.sin(camPitch);

      // ─── 1. Sparse Floating Warm Dust Motes ───
      for (let i = 0; i < motes.length; i++) {
        const mote = motes[i];
        const sx = mote.x + Math.sin(time * 0.08 + mote.phase) * 12;
        const sy = mote.y + Math.cos(time * 0.06 + mote.phase) * 10;
        const sz = mote.z;

        const xRot = sx * cosCY - sz * sinCY;
        const zRot = sx * sinCY + sz * cosCY;
        const yRot = sy * cosCP - zRot * sinCP;
        const zFinal = sy * sinCP + zRot * cosCP;

        const p = project(xRot, yRot, zFinal, centerX, centerY);
        if (p.visible && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) {
          const pulse = Math.sin(time * mote.pulseRate + mote.phase) * 0.5 + 0.5;
          const a = mote.alpha * (0.6 + pulse * 0.4);

          ctx.beginPath();
          ctx.arc(p.x, p.y, mote.radius * p.scale, 0, Math.PI * 2);
          ctx.fillStyle =
            i % 2 === 0
              ? `rgba(231, 111, 69, ${a.toFixed(3)})`
              : `rgba(217, 164, 65, ${a.toFixed(3)})`;
          ctx.fill();
        }
      }

      // ─── 2. Soft Warm Ambient Aura ───
      const breathe = Math.sin(time * 1.2) * 0.5 + 0.5;
      const aura = ctx.createRadialGradient(
        centerX,
        centerY,
        4,
        centerX,
        centerY,
        170 + breathe * 25
      );
      aura.addColorStop(0, 'rgba(231, 111, 69, 0.12)');
      aura.addColorStop(0.45, 'rgba(217, 164, 65, 0.05)');
      aura.addColorStop(1, 'transparent');

      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(centerX, centerY, 200, 0, Math.PI * 2);
      ctx.fill();

      // Center focal point
      ctx.beginPath();
      ctx.arc(centerX, centerY, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(231, 111, 69, 0.75)';
      ctx.shadowColor = '#D9A441';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;

      // ─── 3. Single Simple 3D Orbital Ring ───
      const ringYaw = time * 0.08 + camYaw;
      const ringPitch = RING_PITCH + camPitch;
      const ringRoll = RING_ROLL;

      const cosY = Math.cos(ringYaw);
      const sinY = Math.sin(ringYaw);
      const cosP = Math.cos(ringPitch);
      const sinP = Math.sin(ringPitch);
      const cosR = Math.cos(ringRoll);
      const sinR = Math.sin(ringRoll);

      const getPoint3D = (theta: number) => {
        const x0 = RING_RADIUS * Math.cos(theta);
        const y0 = RING_RADIUS * Math.sin(theta);
        const z0 = 0;

        const x1 = x0 * cosR - y0 * sinR;
        const y1 = x0 * sinR + y0 * cosR;
        const z1 = z0;

        const y2 = y1 * cosP - z1 * sinP;
        const z2 = y1 * sinP + z1 * cosP;

        const x3 = x1 * cosY + z2 * sinY;
        const y3 = y2;
        const z3 = -x1 * sinY + z2 * cosY;

        return { x: x3, y: y3, z: z3 };
      };

      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= RING_SEGMENTS; i++) {
        const theta = (i / RING_SEGMENTS) * Math.PI * 2;
        const pt = getPoint3D(theta);
        const p = project(pt.x, pt.y, pt.z, centerX, centerY);
        if (p.visible) {
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        }
      }
      ctx.strokeStyle = 'rgba(230, 166, 93, 0.24)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Single Glowing Saffron/Terracotta Beacon traversing the ring slowly
      const nodeTheta = time * 0.25;
      const nodePt = getPoint3D(nodeTheta);
      const np = project(nodePt.x, nodePt.y, nodePt.z, centerX, centerY);
      if (np.visible) {
        ctx.beginPath();
        ctx.arc(np.x, np.y, Math.max(1.5, 3 * np.scale), 0, Math.PI * 2);
        ctx.fillStyle = '#E6A65D';
        ctx.shadowColor = '#E76F45';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      if (!prefersReduced) {
        animId = requestAnimationFrame(render);
      }
    };

    if (prefersReduced) {
      render();
    } else {
      animId = requestAnimationFrame(render);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none z-0 opacity-70"
      style={{
        maskImage: 'radial-gradient(ellipse 90% 80% at 50% 48%, black 50%, transparent 100%)',
        WebkitMaskImage: 'radial-gradient(ellipse 90% 80% at 50% 48%, black 50%, transparent 100%)',
      }}
      aria-hidden="true"
    />
  );
};
