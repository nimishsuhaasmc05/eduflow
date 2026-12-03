import React, { useRef, useEffect, useState } from 'react';

interface Node3D {
  x: number;
  y: number;
  z: number;
  baseRadius: number;
  label?: string;
  color: string;
}

const WARM_PRIMARY_RGB = '231, 111, 69'; // Terracotta #E76F45
const WARM_SECONDARY_RGB = '217, 164, 65'; // Saffron #D9A441

/**
 * Ensures any legacy cool-spectrum RGB strings passed by callers
 * resolve cleanly to the Warm Editorial Terracotta / Saffron palette.
 */
function resolveWarmRgb(rgb: string | undefined, fallback: string): string {
  if (!rgb) return fallback;
  const parts = rgb.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return fallback;
  const [r, , b] = parts;
  // Reject blue/cyan/purple-dominant inputs (where blue channel outweighs red)
  if (b > r) return fallback;
  return rgb;
}

export const KnowledgeSphere3D: React.FC<{
  className?: string;
  primaryRgb?: string;
  secondaryRgb?: string;
}> = ({
  className = '',
  primaryRgb = WARM_PRIMARY_RGB,
  secondaryRgb = WARM_SECONDARY_RGB,
}) => {
  const activePrimaryRgb = resolveWarmRgb(primaryRgb, WARM_PRIMARY_RGB);
  const activeSecondaryRgb = resolveWarmRgb(secondaryRgb, WARM_SECONDARY_RGB);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animIdRef = useRef<number | null>(null);
  const [activeNodeLabel, setActiveNodeLabel] = useState<string>('Adaptive Attention Engine');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = canvas.parentElement?.clientWidth || 600;
    let height = canvas.parentElement?.clientHeight || 500;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const handleResize = () => {
      if (!canvas || !canvas.parentElement) return;
      width = canvas.parentElement.clientWidth;
      height = canvas.parentElement.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    window.addEventListener('resize', handleResize);

    // Knowledge node labels
    const labels = [
      'Attention Telemetry',
      'Socratic RAG',
      'MediaPipe CV',
      'Adaptive Quizzes',
      'Knowledge Graph',
      'Gaze Tracking',
      'XP Engine',
      'Video Grounding',
      'Cognitive Calibration',
      'Spaced Recall',
      'Intervention Engine',
      'Concept Mastery',
    ];

    // Generate nodes on a Fibonacci sphere for even distribution
    const sphereRadius = Math.min(width, height) * 0.36;
    const totalNodes = 52;
    const phi = Math.PI * (3 - Math.sqrt(5)); // Golden angle

    const nodes: Node3D[] = [];
    for (let i = 0; i < totalNodes; i++) {
      const y = 1 - (i / (totalNodes - 1)) * 2;
      const radiusAtY = Math.sqrt(1 - y * y);
      const theta = phi * i;

      const x = Math.cos(theta) * radiusAtY;
      const z = Math.sin(theta) * radiusAtY;

      const hasLabel = i < labels.length;
      nodes.push({
        x: x * sphereRadius,
        y: y * sphereRadius,
        z: z * sphereRadius,
        baseRadius: hasLabel ? 4.5 : Math.random() * 2 + 1.8,
        label: hasLabel ? labels[i] : undefined,
        color: hasLabel
          ? `rgb(${activePrimaryRgb})`
          : i % 2 === 0
          ? `rgb(${activeSecondaryRgb})`
          : `rgba(${activePrimaryRgb}, 0.85)`,
      });
    }

    let rotX = 0.25;
    let rotY = 0;
    let targetRotX = 0.25;
    let targetRotY = 0;
    let isDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;

    const onMouseDown = (e: MouseEvent) => {
      isDragging = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDragging) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const normX = (e.clientX - rect.left) / rect.width - 0.5;
        const normY = (e.clientY - rect.top) / rect.height - 0.5;
        targetRotY += normX * 0.0008;
        targetRotX += normY * 0.0008;
        return;
      }
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      targetRotY += dx * 0.006;
      targetRotX += dy * 0.006;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    };

    const onMouseUp = () => {
      isDragging = false;
    };

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    const fov = 420;
    let isVisible = true;

    const observer = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
    });
    observer.observe(canvas);

    let lastTime = performance.now();
    let labelSwitchTimer = 0;
    let labelIndex = 0;

    const render = (time: number) => {
      if (!prefersReduced) {
        animIdRef.current = requestAnimationFrame(render);
      }
      if (!isVisible) return;

      const delta = prefersReduced ? 0 : (time - lastTime) / 1000;
      lastTime = time;

      if (!prefersReduced) {
        targetRotY += 0.35 * delta;
        rotX += (targetRotX - rotX) * 0.08;
        rotY += (targetRotY - rotY) * 0.08;

        labelSwitchTimer += delta;
        if (labelSwitchTimer > 2.8) {
          labelSwitchTimer = 0;
          labelIndex = (labelIndex + 1) % labels.length;
          setActiveNodeLabel(labels[labelIndex]);
        }
      }

      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;

      // Warm radial ambient glow in center of sphere
      const ambientGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, sphereRadius * 1.3);
      ambientGrad.addColorStop(0, `rgba(${activePrimaryRgb}, 0.16)`);
      ambientGrad.addColorStop(0.45, `rgba(${activeSecondaryRgb}, 0.07)`);
      ambientGrad.addColorStop(1, 'rgba(244, 235, 221, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereRadius * 1.3, 0, Math.PI * 2);
      ctx.fill();

      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);

      interface ProjectedNode {
        px: number;
        py: number;
        pz: number;
        scale: number;
        node: Node3D;
      }

      const projected: ProjectedNode[] = [];

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const x1 = n.x * cosY + n.z * sinY;
        const z1 = -n.x * sinY + n.z * cosY;
        const y2 = n.y * cosX - z1 * sinX;
        const z2 = n.y * sinX + z1 * cosX;

        const scale = fov / (fov + z2);
        const px = cx + x1 * scale;
        const py = cy + y2 * scale;

        projected.push({ px, py, pz: z2, scale, node: n });
      }

      projected.sort((a, b) => a.pz - b.pz);

      // Render wireframe latitude rings
      ctx.save();
      ctx.strokeStyle = `rgba(${activePrimaryRgb}, 0.14)`;
      ctx.lineWidth = 1;
      for (let lat = -2; lat <= 2; lat++) {
        const ringRadius = sphereRadius * Math.cos((lat * Math.PI) / 6);
        const ringY = sphereRadius * Math.sin((lat * Math.PI) / 6);
        const ringScale = fov / (fov + ringY * sinX);
        const ringPy = cy + ringY * cosX * ringScale;
        ctx.beginPath();
        ctx.ellipse(
          cx,
          ringPy,
          ringRadius * ringScale,
          ringRadius * ringScale * Math.abs(cosX) * 0.35,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      }
      ctx.restore();

      // Draw connection lines between neighboring nodes
      const maxDist = sphereRadius * 0.65;
      for (let i = 0; i < projected.length; i++) {
        const p1 = projected[i];
        for (let j = i + 1; j < projected.length; j++) {
          const p2 = projected[j];
          const dx = p1.node.x - p2.node.x;
          const dy = p1.node.y - p2.node.y;
          const dz = p1.node.z - p2.node.z;
          const dist3d = Math.sqrt(dx * dx + dy * dy + dz * dz);

          if (dist3d < maxDist) {
            const avgZ = (p1.pz + p2.pz) / 2;
            const depthFactor = (avgZ + sphereRadius) / (2 * sphereRadius);
            const alpha = Math.max(0.04, Math.min(0.45, (1 - dist3d / maxDist) * 0.5 * depthFactor));

            ctx.strokeStyle = `rgba(${activePrimaryRgb}, ${alpha})`;
            ctx.lineWidth = depthFactor > 0.6 ? 1.2 : 0.6;
            ctx.beginPath();
            ctx.moveTo(p1.px, p1.py);
            ctx.lineTo(p2.px, p2.py);
            ctx.stroke();
          }
        }
      }

      // Draw nodes
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        const depthFactor = (p.pz + sphereRadius) / (2 * sphereRadius);
        const radius = p.node.baseRadius * p.scale;
        const isHighlight = p.node.label === labels[labelIndex];

        if (isHighlight || depthFactor > 0.6) {
          ctx.beginPath();
          const haloGrad = ctx.createRadialGradient(p.px, p.py, 0, p.px, p.py, radius * 3.5);
          haloGrad.addColorStop(
            0,
            isHighlight ? `rgba(${activeSecondaryRgb}, 0.78)` : `rgba(${activePrimaryRgb}, 0.35)`
          );
          haloGrad.addColorStop(1, `rgba(${activePrimaryRgb}, 0)`);
          ctx.fillStyle = haloGrad;
          ctx.arc(p.px, p.py, radius * 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(p.px, p.py, radius, 0, Math.PI * 2);
        ctx.fillStyle = isHighlight ? '#FAF6EE' : p.node.color;
        ctx.fill();

        if (p.node.label && p.pz > -sphereRadius * 0.2) {
          ctx.font = `${isHighlight ? 'bold 11px' : '9px'} "IBM Plex Mono", monospace`;
          ctx.fillStyle = isHighlight
            ? '#E6A65D'
            : `rgba(244, 235, 221, ${Math.max(0.45, depthFactor)})`;
          ctx.textAlign = 'left';
          ctx.fillText(p.node.label, p.px + radius + 4, p.py + 3);
        }
      }
    };

    if (prefersReduced) {
      render(performance.now());
    } else {
      animIdRef.current = requestAnimationFrame(render);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      observer.disconnect();
      if (animIdRef.current) cancelAnimationFrame(animIdRef.current);
    };
  }, [activePrimaryRgb, activeSecondaryRgb]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-[460px] flex items-center justify-center select-none overflow-hidden ${className}`}
    >
      <canvas
        ref={canvasRef}
        className="cursor-grab active:cursor-grabbing w-full h-full max-w-[620px] max-h-[520px]"
      />

      {/* Floating active telemetry tag */}
      <div className="absolute bottom-4 left-4 z-10 px-3.5 py-2 rounded-xl bg-[#1C1F1D]/90 border border-[#3B423E] backdrop-blur-md flex items-center space-x-2 text-xs font-mono shadow-lg">
        <span className="w-2 h-2 rounded-full bg-[#E76F45] animate-pulse" />
        <span className="text-[#A39B8E]">Target Node:</span>
        <span className="text-[#E6A65D] font-bold">{activeNodeLabel}</span>
      </div>

      <div className="absolute top-4 right-4 z-10 text-[10px] font-mono text-[#A39B8E] uppercase tracking-widest pointer-events-none">
        Drag to inspect 3D topology
      </div>
    </div>
  );
};
