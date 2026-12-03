import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export type CorePalette = 'warm' | 'electric' | 'oceanic' | 'graphite';
export type CoreHighlightMode = 'lattice' | 'pathways';

const CORE_PALETTES: Record<
  CorePalette,
  {
    core: number;
    lattice: number;
    ring1: number;
    ring2: number;
    points: number;
    keyLight: number;
    rimLight: number;
    pathway: number;
  }
> = {
  warm: {
    core: 0xe76f45,
    lattice: 0x253b35,
    ring1: 0xd9a441,
    ring2: 0x1c1f1d,
    points: 0x253b35,
    keyLight: 0xe76f45,
    rimLight: 0xd9a441,
    pathway: 0xe6a65d,
  },
  electric: {
    core: 0xe76f45,
    lattice: 0x1c1f1d,
    ring1: 0xe6a65d,
    ring2: 0xd9a441,
    points: 0xf4ebdd,
    keyLight: 0xe76f45,
    rimLight: 0xe6a65d,
    pathway: 0xd9a441,
  },
  oceanic: {
    core: 0x253b35,
    lattice: 0xd9a441,
    ring1: 0xe76f45,
    ring2: 0x1c1f1d,
    points: 0xf4ebdd,
    keyLight: 0xe6a65d,
    rimLight: 0xe76f45,
    pathway: 0xe76f45,
  },
  graphite: {
    core: 0xe6a65d,
    lattice: 0x1c1f1d,
    ring1: 0xe76f45,
    ring2: 0xd9a441,
    points: 0xf4ebdd,
    keyLight: 0xe76f45,
    rimLight: 0xe6a65d,
    pathway: 0xe76f45,
  },
};

interface KnowledgeCore3DProps {
  className?: string;
  scrollFactor?: number;
  palette?: CorePalette;
}

/**
 * Lazy-loaded Three.js WebGL 3D Knowledge Core.
 * Renders a faceted icosahedral core with orbital concept rings,
 * interactive Concept Lattice / Adaptive Pathways highlight mode,
 * pointer-reactive camera parallax, and scroll-driven expansion.
 */
export const KnowledgeCore3D: React.FC<KnowledgeCore3DProps> = ({
  className = '',
  scrollFactor = 0,
  palette = 'warm',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<number>(scrollFactor);
  const modeRef = useRef<CoreHighlightMode>('lattice');
  const hoveredRef = useRef<boolean>(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [mode, setMode] = useState<CoreHighlightMode>('lattice');
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    scrollRef.current = scrollFactor;
  }, [scrollFactor]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    hoveredRef.current = isHovered;
  }, [isHovered]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 480;
    const height = container.clientHeight || 420;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.1, 6.1);

    const colors = CORE_PALETTES[palette];

    // Lighting rig tuned to Warm Editorial / Forest Charcoal palette
    const ambientLight = new THREE.AmbientLight(0xf4ebdd, 0.95);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(colors.keyLight, 2.2);
    keyLight.position.set(4, 5, 4);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(colors.rimLight, 3.0, 18);
    rimLight.position.set(-3.5, -2.5, 3.2);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(colors.lattice, 1.8, 14);
    fillLight.position.set(2.5, -3.5, -2.0);
    scene.add(fillLight);

    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    // 1. Inner Faceted Core
    const innerGeo = new THREE.IcosahedronGeometry(1.12, 1);
    const innerMat = new THREE.MeshStandardMaterial({
      color: colors.core,
      emissive: 0xe76f45,
      emissiveIntensity: 0.08,
      roughness: 0.32,
      metalness: 0.25,
      flatShading: true,
    });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerMesh);

    // 2. Outer Wireframe Lattice
    const outerGeo = new THREE.IcosahedronGeometry(1.48, 1);
    const edgesGeo = new THREE.EdgesGeometry(outerGeo);
    const edgesMat = new THREE.LineBasicMaterial({
      color: colors.lattice,
      transparent: true,
      opacity: 0.72,
    });
    const lattice = new THREE.LineSegments(edgesGeo, edgesMat);
    coreGroup.add(lattice);

    // 3. Orbital Concept Rings
    const ring1Geo = new THREE.TorusGeometry(1.95, 0.024, 16, 96);
    const ring1Mat = new THREE.MeshStandardMaterial({
      color: colors.ring1,
      emissive: colors.pathway,
      emissiveIntensity: 0.15,
      roughness: 0.25,
      metalness: 0.65,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.set(Math.PI * 0.38, Math.PI * 0.14, 0);
    coreGroup.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(2.26, 0.018, 16, 96);
    const ring2Mat = new THREE.MeshStandardMaterial({
      color: colors.ring2,
      roughness: 0.4,
      metalness: 0.4,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.set(-Math.PI * 0.28, Math.PI * 0.42, 0.3);
    coreGroup.add(ring2);

    // 4. Orbiting Knowledge Nodes (Vertices)
    const nodeCount = 48;
    const nodePositions = new Float32Array(nodeCount * 3);
    const phi = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < nodeCount; i++) {
      const y = 1 - (i / (nodeCount - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const theta = phi * i;
      const rad = 1.68 + (i % 3) * 0.18;
      nodePositions[i * 3] = Math.cos(theta) * r * rad;
      nodePositions[i * 3 + 1] = y * rad;
      nodePositions[i * 3 + 2] = Math.sin(theta) * r * rad;
    }
    const pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute('position', new THREE.BufferAttribute(nodePositions, 3));
    const pointsMat = new THREE.PointsMaterial({
      color: colors.points,
      size: 0.078,
      transparent: true,
      opacity: 0.85,
    });
    const nodePoints = new THREE.Points(pointsGeo, pointsMat);
    coreGroup.add(nodePoints);

    // Pointer parallax state
    let targetX = 0;
    let targetY = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.65;
      targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.5;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    // ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 200);
      const h = Math.max(entry.contentRect.height, 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const clock = new THREE.Clock();
    const latticeColor = new THREE.Color(colors.lattice);
    const pathwayColor = new THREE.Color(colors.pathway);
    const pointBaseColor = new THREE.Color(colors.points);
    const pointHighlightColor = new THREE.Color(0xe76f45);

    const renderFrame = () => {
      const elapsed = prefersReduced ? 0 : clock.getElapsedTime();
      const s = scrollRef.current;
      const isPathways = modeRef.current === 'pathways' || hoveredRef.current;

      // Smooth camera parallax + scroll zoom
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, 0.05);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, -targetY + 0.1, 0.05);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, 6.1 - s * 0.85, 0.06);
      camera.lookAt(0, 0, 0);

      // Highlight state transitions (Concept Lattice vs Adaptive Pathways)
      edgesMat.color.lerp(isPathways ? pathwayColor : latticeColor, 0.08);
      edgesMat.opacity = THREE.MathUtils.lerp(edgesMat.opacity, isPathways ? 0.92 : 0.72, 0.08);
      pointsMat.color.lerp(isPathways ? pointHighlightColor : pointBaseColor, 0.08);
      innerMat.emissiveIntensity = THREE.MathUtils.lerp(
        innerMat.emissiveIntensity,
        isPathways ? 0.34 : 0.08,
        0.08
      );
      ring1Mat.emissiveIntensity = THREE.MathUtils.lerp(
        ring1Mat.emissiveIntensity,
        isPathways ? 0.45 : 0.15,
        0.08
      );

      // Core rotation + scroll-driven morph/expansion
      const speedFactor = isPathways ? 1.35 : 1.0;
      innerMesh.rotation.y = elapsed * 0.28 * speedFactor + s * 1.8;
      innerMesh.rotation.x = elapsed * 0.16 * speedFactor + s * 0.7;
      lattice.rotation.y = -elapsed * 0.18 * speedFactor + s * 1.2;
      lattice.scale.setScalar(1 + s * 0.14 + (hoveredRef.current ? 0.04 : 0));

      ring1.rotation.z = elapsed * 0.35 * speedFactor + s * 1.1;
      ring2.rotation.z = -elapsed * 0.26 * speedFactor - s * 0.9;
      nodePoints.rotation.y = elapsed * 0.12 * speedFactor + s * 0.8;

      renderer.render(scene, camera);
      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      resizeObserver.disconnect();
      innerGeo.dispose();
      innerMat.dispose();
      outerGeo.dispose();
      edgesGeo.dispose();
      edgesMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      pointsGeo.dispose();
      pointsMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [palette]);

  const toggleMode = () => {
    setMode((prev) => (prev === 'lattice' ? 'pathways' : 'lattice'));
  };

  if (webglFailed) {
    return (
      <div className={`relative flex flex-col items-center justify-center ${className}`}>
        <div className="w-56 h-56 rounded-full border-2 border-[#253B35]/30 dark:border-[#D9A441]/30 bg-gradient-to-br from-[#E76F45]/25 to-[#D9A441]/25 flex items-center justify-center shadow-2xl">
          <div className="w-32 h-32 rounded-3xl rotate-45 border-2 border-[#E76F45] dark:border-[#D9A441] bg-[#253B35]/15" />
        </div>
        <span className="mt-3 text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E]">
          Illustrative 3D Demonstration
        </span>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full ${className}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div
        ref={mountRef}
        onClick={toggleMode}
        className="w-full h-full cursor-pointer"
        aria-hidden="true"
      />

      {/* Interactive Mode Switcher & Illustrative Label */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <span className="px-2.5 py-1 rounded-full bg-[#FAF6EE]/90 dark:bg-[#1C1F1D]/90 border border-[#D5C5AE] dark:border-[#3B423E] text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] backdrop-blur-sm">
          Illustrative 3D Demonstration
        </span>

        <button
          type="button"
          onClick={toggleMode}
          aria-pressed={mode === 'pathways'}
          className="pointer-events-auto px-3 py-1 rounded-full bg-[#FAF6EE]/95 dark:bg-[#1C1F1D]/95 hover:bg-[#EFE3D0] dark:hover:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] text-[11px] font-medium text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-1.5 shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E76F45]"
        >
          <span
            className={`w-2 h-2 rounded-full transition-colors ${mode === 'pathways' || isHovered ? 'bg-[#E76F45]' : 'bg-[#D9A441]'
              }`}
          />
          <span>{mode === 'pathways' ? 'Adaptive Pathways' : 'Concept Lattice'}</span>
        </button>
      </div>
    </div>
  );
};

export default KnowledgeCore3D;
