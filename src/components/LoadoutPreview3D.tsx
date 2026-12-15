import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Eye, EyeOff, RotateCw } from 'lucide-react';
import { createBicycleRig, type BicycleRig } from '../three/bicycleModel';
import type { PlayerLoadout } from '../types/customization';

export type PreviewFocusZone = 'full' | 'rider' | 'front' | 'wheels';

interface LoadoutPreview3DProps {
  loadout: PlayerLoadout;
  focusZone: PreviewFocusZone;
  onFocusZoneChange: (zone: PreviewFocusZone) => void;
  hasUnownedPreview: boolean;
  comingSoon?: boolean;
  comingSoonLabel?: string;
  previewSummary: string;
}

function createStudioShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.68)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CAMERA_PRESETS: Record<
  PreviewFocusZone,
  { dist: number; height: number; lookY: number; defaultYaw: number }
> = {
  full: { dist: 2.55, height: 1.25, lookY: 0.78, defaultYaw: 0.92 },
  rider: { dist: 1.95, height: 1.58, lookY: 1.18, defaultYaw: 0.62 },
  front: { dist: 1.65, height: 1.16, lookY: 0.88, defaultYaw: 0.52 },
  wheels: { dist: 2.15, height: 0.72, lookY: 0.44, defaultYaw: 1.38 },
};

export const LoadoutPreview3D: React.FC<LoadoutPreview3DProps> = ({
  loadout,
  focusZone,
  onFocusZoneChange,
  hasUnownedPreview,
  comingSoon = false,
  comingSoonLabel = 'Edición PRO · Próximamente',
  previewSummary,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [showRider, setShowRider] = useState(true);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const yawRef = useRef(CAMERA_PRESETS[focusZone].defaultYaw);
  const pitchOffsetRef = useRef(0);
  const draggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const focusZoneRef = useRef<PreviewFocusZone>(focusZone);
  const showRiderRef = useRef(showRider);

  focusZoneRef.current = focusZone;
  showRiderRef.current = showRider;

  const sceneDataRef = useRef<{
    scene: THREE.Scene;
    rig: BicycleRig;
    shadowTex: THREE.Texture;
  } | null>(null);

  // Snap yaw smoothly to good viewing angle when switching focus preset
  useEffect(() => {
    yawRef.current = CAMERA_PRESETS[focusZone].defaultYaw;
    pitchOffsetRef.current = 0;
  }, [focusZone]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const initW = Math.max(container.clientWidth || 320, 1);
    const initH = Math.max(container.clientHeight || 240, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 320) / (container.clientHeight || 240),
      0.1,
      40
    );

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.05);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    keyLight.position.set(3.2, 5.2, 3.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-3.5, 2.4, -3.2);
    scene.add(rimLight);

    // Sleek studio turntable pedestal
    const pedestalGeo = new THREE.CylinderGeometry(1.18, 1.24, 0.08, 40);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.35,
      roughness: 0.55,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.04;
    scene.add(pedestal);

    const ringGeo = new THREE.RingGeometry(1.14, 1.18, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.004;
    scene.add(ring);

    const shadowTex = createStudioShadowTexture();
    const rig = createBicycleRig(shadowTex, loadout);
    scene.add(rig.root);

    sceneDataRef.current = { scene, rig, shadowTex };

    let disposed = false;
    let lastW = initW;
    let lastH = initH;
    let resizeRafId = 0;
    const applyResize = () => {
      resizeRafId = 0;
      if (disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
      lastW = w;
      lastH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const handleResize = () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(applyResize);
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let curDist = CAMERA_PRESETS[focusZoneRef.current].dist;
    let curHeight = CAMERA_PRESETS[focusZoneRef.current].height;
    let curLookY = CAMERA_PRESETS[focusZoneRef.current].lookY;

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const data = sceneDataRef.current;
      if (!data) return;

      if (!draggingRef.current) {
        yawRef.current += dt * 0.38;
      }

      const preset = CAMERA_PRESETS[focusZoneRef.current];
      curDist = THREE.MathUtils.damp(curDist, preset.dist, 7, dt);
      curHeight = THREE.MathUtils.damp(curHeight, preset.height + pitchOffsetRef.current, 7, dt);
      curLookY = THREE.MathUtils.damp(curLookY, preset.lookY, 7, dt);

      const camX = Math.sin(yawRef.current) * curDist;
      const camZ = Math.cos(yawRef.current) * curDist;
      camera.position.set(camX, Math.max(0.28, curHeight), camZ);
      camera.lookAt(0, curLookY, 0);

      data.rig.setRiderVisible(showRiderRef.current);
      data.rig.updateAnimation({
        wheelSpinAngle: elapsed * 1.15,
        crankAngle: elapsed * 0.9,
        steerAngle: Math.sin(elapsed * 0.9) * 0.08,
        leanAngle: 0,
        driftYaw: 0,
        sprintFactor: 0,
        isNightOrSunset: false,
      });

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObs.disconnect();
      if (sceneDataRef.current) {
        sceneDataRef.current.rig.dispose();
        sceneDataRef.current.shadowTex.dispose();
        sceneDataRef.current = null;
      }
      pedestalGeo.dispose();
      pedestalMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild preview rig cleanly whenever previewLoadout changes
  useEffect(() => {
    const data = sceneDataRef.current;
    if (!data) return;
    data.scene.remove(data.rig.root);
    data.rig.dispose();
    const nextRig = createBicycleRig(data.shadowTex, loadout);
    nextRig.setRiderVisible(showRiderRef.current);
    data.scene.add(nextRig.root);
    data.rig = nextRig;
  }, [loadout]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    yawRef.current -= dx * 0.012;
    pitchOffsetRef.current = Math.max(-0.45, Math.min(0.65, pitchOffsetRef.current + dy * 0.005));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="relative flex flex-col bg-slate-950 border-b md:border-b-0 md:border-r border-white/10 overflow-hidden select-none">
      {/* Top status & toggle rider button */}
      <div className="absolute top-2.5 inset-x-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <span
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase border ${
            comingSoon
              ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
              : hasUnownedPreview
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
              : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
          }`}
        >
          {comingSoon
            ? comingSoonLabel
            : hasUnownedPreview
            ? 'Vista previa · Sin comprar'
            : 'Vista previa · Equipado'}
        </span>

        <button
          type="button"
          onClick={() => setShowRider((v) => !v)}
          className="pointer-events-auto px-2 py-1 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-white/15 text-[10px] font-semibold text-slate-200 flex items-center gap-1 transition-colors"
          title={showRider ? 'Ocultar ciclista para ver mejor el cuadro' : 'Mostrar ciclista'}
        >
          {showRider ? <EyeOff className="w-3 h-3 text-amber-400" /> : <Eye className="w-3 h-3 text-emerald-400" />}
          <span>{showRider ? 'Solo bici' : 'Ver ciclista'}</span>
        </button>
      </div>

      {/* 3D Interactive Stage */}
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative overflow-hidden w-full h-52 sm:h-60 md:flex-1 md:min-h-[300px] cursor-grab active:cursor-grabbing touch-none"
      >
        {webglUnavailable && (
          <div className="w-full h-full flex items-center justify-center p-4 text-center text-xs text-slate-400">
            Vista previa 3D no disponible en este navegador.
          </div>
        )}
      </div>

      {/* Bottom Camera Focus Bar */}
      <div className="px-2.5 py-2 bg-slate-950/95 border-t border-white/10 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
          <span className="truncate font-medium text-slate-200">{previewSummary}</span>
          <span className="flex items-center gap-1 shrink-0 text-slate-400">
            <RotateCw className="w-3 h-3" />
            Gira 360°
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'full', label: 'Completa' },
              { id: 'rider', label: 'Ciclista' },
              { id: 'front', label: 'Manillar' },
              { id: 'wheels', label: 'Ruedas' },
            ] as { id: PreviewFocusZone; label: string }[]
          ).map((z) => (
            <button
              key={z.id}
              type="button"
              onClick={() => onFocusZoneChange(z.id)}
              className={`py-1 rounded text-[10px] font-semibold transition-colors ${
                focusZone === z.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-white/10'
              }`}
            >
              {z.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
