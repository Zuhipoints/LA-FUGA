import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  BikeTelemetry,
  CameraMode,
  CityWorldData,
  GameMode,
  TimeOfDay,
} from '../types/city';
import { createProceduralTextures } from '../three/proceduralTextures';
import { buildCityScene, type BuiltCityScene } from '../three/citySceneBuilder';
import { createBicycleRig, type BicycleRig } from '../three/bicycleModel';
import {
  createInitialBikeState,
  stepBikePhysics,
  type BikeInputState,
  type BikePerformanceMods,
  type BikePhysicsState,
} from '../physics/bikePhysics';
import {
  BIKE_MODELS,
  WHEEL_OPTIONS,
  type PlayerLoadout,
} from '../types/customization';
import { findNearestRoad, sampleGroundHeight } from '../world/terrainMath';
import type { BikeAudioEngine } from '../audio/bikeAudio';

interface BikeWorldCanvasProps {
  city: CityWorldData;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDay;
  gameMode: GameMode;
  loadout: PlayerLoadout;
  isMenuActive: boolean;
  showRiderInMenu: boolean;
  audioEngine: BikeAudioEngine;
  virtualInputRef: React.MutableRefObject<Partial<BikeInputState>>;
  gearCommandRef: React.MutableRefObject<{ delta: number; resetTrigger: number; recoverTrigger: number }>;
  onTelemetry: (t: BikeTelemetry) => void;
  onCameraCycle: () => void;
  onToggleDock: () => void;
}

function computePerformanceMods(loadout: PlayerLoadout): BikePerformanceMods {
  const model = BIKE_MODELS.find((m) => m.id === loadout.bikeModelId) ?? BIKE_MODELS[0];
  const wheel = WHEEL_OPTIONS.find((w) => w.id === loadout.wheelId) ?? WHEEL_OPTIONS[0];
  return {
    speedBonus: model.speedBonus,
    climbBonus: model.climbBonus,
    gripBonus: wheel.gripBonus,
  };
}

const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _fpWorldPos = new THREE.Vector3();
const _fpLookDir = new THREE.Vector3();
const _menuForward = new THREE.Vector3();
const _menuRight = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

const LIGHTING_PRESETS: Record<
  TimeOfDay,
  {
    skyHex: number;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    exposure: number;
  }
> = {
  morning: {
    skyHex: 0x9ecae8,
    fogDensity: 0.00145,
    sunColor: 0xfff3d6,
    sunIntensity: 2.1,
    sunPos: [95, 130, 75],
    hemiSky: 0xaad4f5,
    hemiGround: 0x3b4d3b,
    hemiIntensity: 0.85,
    exposure: 1.05,
  },
  sunset: {
    skyHex: 0xc97b63,
    fogDensity: 0.0017,
    sunColor: 0xffa45b,
    sunIntensity: 1.9,
    sunPos: [-130, 48, 80],
    hemiSky: 0xf4a27e,
    hemiGround: 0x2c243b,
    hemiIntensity: 0.72,
    exposure: 1.02,
  },
  night: {
    skyHex: 0x0b1326,
    fogDensity: 0.0021,
    sunColor: 0x9ab8ff,
    sunIntensity: 0.85,
    sunPos: [70, 110, -80],
    hemiSky: 0x2b3e66,
    hemiGround: 0x090d16,
    hemiIntensity: 0.55,
    exposure: 0.95,
  },
};

export const BikeWorldCanvas: React.FC<BikeWorldCanvasProps> = ({
  city,
  cameraMode,
  timeOfDay,
  gameMode,
  loadout,
  isMenuActive,
  showRiderInMenu,
  audioEngine,
  virtualInputRef,
  gearCommandRef,
  onTelemetry,
  onCameraCycle,
  onToggleDock,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs for mutable runtime state without tearing down WebGL canvas
  const cityRef = useRef(city);
  const cameraModeRef = useRef(cameraMode);
  const timeOfDayRef = useRef(timeOfDay);
  const gameModeRef = useRef(gameMode);
  const loadoutRef = useRef(loadout);
  const isMenuActiveRef = useRef(isMenuActive);
  const showRiderInMenuRef = useRef(showRiderInMenu);
  const modsRef = useRef<BikePerformanceMods>(computePerformanceMods(loadout));
  const onTelemetryRef = useRef(onTelemetry);
  const onCameraCycleRef = useRef(onCameraCycle);
  const onToggleDockRef = useRef(onToggleDock);

  cityRef.current = city;
  cameraModeRef.current = cameraMode;
  timeOfDayRef.current = timeOfDay;
  gameModeRef.current = gameMode;
  loadoutRef.current = loadout;
  isMenuActiveRef.current = isMenuActive;
  showRiderInMenuRef.current = showRiderInMenu;
  modsRef.current = computePerformanceMods(loadout);
  onTelemetryRef.current = onTelemetry;
  onCameraCycleRef.current = onCameraCycle;
  onToggleDockRef.current = onToggleDock;

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    sunLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    fog: THREE.FogExp2;
    textures: ReturnType<typeof createProceduralTextures>;
    builtCity: BuiltCityScene | null;
    bikeRig: BicycleRig;
    bikeState: BikePhysicsState;
    bestTimeByCity: Map<string, number>;
    lastResetTrigger: number;
    lastRecoverTrigger: number;
  } | null>(null);

  // Initialize Three.js once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('No se pudo inicializar WebGL en este navegador.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Se perdió el contexto gráfico 3D. Recargando...');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const initialLight = LIGHTING_PRESETS[timeOfDayRef.current];
    scene.background = new THREE.Color(initialLight.skyHex);
    const fog = new THREE.FogExp2(initialLight.skyHex, initialLight.fogDensity);
    scene.fog = fog;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.25,
      1400
    );

    const hemiLight = new THREE.HemisphereLight(
      initialLight.hemiSky,
      initialLight.hemiGround,
      initialLight.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(initialLight.sunColor, initialLight.sunIntensity);
    sunLight.position.set(...initialLight.sunPos);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 360;
    const d = 110;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xcbd5e1, 0.35);
    rimLight.position.set(-80, 50, -90);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createProceduralTextures(maxAniso);

    const bikeRig = createBicycleRig(textures.contactShadowMap, loadoutRef.current);
    scene.add(bikeRig.root);

    const initialCity = cityRef.current;
    const builtCity = buildCityScene(initialCity, textures);
    scene.add(builtCity.group);

    const bikeState = createInitialBikeState(initialCity);
    bikeRig.root.position.set(bikeState.x, bikeState.y, bikeState.z);
    bikeRig.root.rotation.order = 'YXZ';
    bikeRig.root.rotation.set(bikeState.pitchAngle, bikeState.heading, 0);

    // Position camera smoothly behind spawn immediately
    const fx = -Math.sin(bikeState.heading);
    const fz = -Math.cos(bikeState.heading);
    camera.position.set(bikeState.x - fx * 6.5, bikeState.y + 3.2, bikeState.z - fz * 6.5);
    camera.lookAt(bikeState.x + fx * 6, bikeState.y + 1.4, bikeState.z + fz * 6);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const bestTimeByCity = new Map<string, number>();
    sceneRefs.current = {
      scene,
      renderer,
      camera,
      sunLight,
      hemiLight,
      fog,
      textures,
      builtCity,
      bikeRig,
      bikeState,
      bestTimeByCity,
      lastResetTrigger: gearCommandRef.current.resetTrigger,
      lastRecoverTrigger: gearCommandRef.current.recoverTrigger,
    };

    // Keyboard input handling
    const keysDown = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (isMenuActiveRef.current) return;

      audioEngine.unlock();
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        if (code === 'KeyQ' || code === 'BracketLeft') {
          if (sceneRefs.current) {
            sceneRefs.current.bikeState.gear = Math.max(1, sceneRefs.current.bikeState.gear - 1);
          }
        } else if (code === 'KeyE' || code === 'BracketRight') {
          if (sceneRefs.current) {
            sceneRefs.current.bikeState.gear = Math.min(7, sceneRefs.current.bikeState.gear + 1);
          }
        } else if (code.startsWith('Digit')) {
          const num = parseInt(code.replace('Digit', ''), 10);
          if (num >= 1 && num <= 7 && sceneRefs.current) {
            sceneRefs.current.bikeState.gear = num;
          }
        } else if (code === 'KeyB') {
          audioEngine.ringBell();
        } else if (code === 'KeyC') {
          onCameraCycleRef.current();
        } else if (code === 'KeyH') {
          onToggleDockRef.current();
        } else if (code === 'KeyR') {
          gearCommandRef.current.recoverTrigger += 1;
        }
      }
      keysDown.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysDown.delete(e.code);
    };

    const onBlur = () => {
      keysDown.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Game loop
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastHudEmit = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const refs = sceneRefs.current;
      if (!refs) return;

      const currentCity = cityRef.current;
      const st = refs.bikeState;

      // Apply external gear / reset / recover commands
      if (gearCommandRef.current.delta !== 0) {
        st.gear = Math.max(1, Math.min(7, st.gear + gearCommandRef.current.delta));
        gearCommandRef.current.delta = 0;
      }
      if (gearCommandRef.current.resetTrigger !== refs.lastResetTrigger) {
        refs.lastResetTrigger = gearCommandRef.current.resetTrigger;
        Object.assign(st, createInitialBikeState(currentCity));
      }
      if (gearCommandRef.current.recoverTrigger !== refs.lastRecoverTrigger) {
        refs.lastRecoverTrigger = gearCommandRef.current.recoverTrigger;
        const near = findNearestRoad(st.x, st.z, currentCity.roads);
        if (near.road) {
          st.x = near.point.x;
          st.z = near.point.z;
          st.heading = near.heading;
          st.y = sampleGroundHeight(currentCity.elevation, st.x, st.z);
          st.speed = 0;
        }
      }

      const vIn = virtualInputRef.current;
      const menuOpen = isMenuActiveRef.current;
      const input: BikeInputState = menuOpen
        ? {
            forward: false,
            backward: false,
            left: false,
            right: false,
            brake: false,
            sprint: false,
          }
        : {
            forward: keysDown.has('KeyW') || keysDown.has('ArrowUp') || Boolean(vIn.forward),
            backward: keysDown.has('KeyS') || keysDown.has('ArrowDown') || Boolean(vIn.backward),
            left: keysDown.has('KeyA') || keysDown.has('ArrowLeft') || Boolean(vIn.left),
            right: keysDown.has('KeyD') || keysDown.has('ArrowRight') || Boolean(vIn.right),
            brake: keysDown.has('Space') || Boolean(vIn.brake),
            sprint: keysDown.has('ShiftLeft') || keysDown.has('ShiftRight') || Boolean(vIn.sprint),
          };

      const isCircuit = gameModeRef.current === 'circuit';

      if (menuOpen) {
        st.speed = 0;
        st.leanAngle = 0;
        st.steerAngle = 0;
        audioEngine.update(0, false, true);
      } else {
        stepBikePhysics(st, input, currentCity, dt, isCircuit, modsRef.current);

        if (st.justHitCheckpoint) {
          audioEngine.playCheckpoint(false);
        } else if (st.justFinishedCircuit) {
          audioEngine.playCheckpoint(true);
          const prevBest = refs.bestTimeByCity.get(currentCity.id);
          if (prevBest === undefined || st.elapsedSeconds < prevBest) {
            refs.bestTimeByCity.set(currentCity.id, st.elapsedSeconds);
          }
        }

        audioEngine.update(st.speed, input.forward, st.onRoad);
      }

      // Update 3D Bicycle transform & articulated animation
      refs.bikeRig.setRiderVisible(menuOpen ? showRiderInMenuRef.current : true);
      refs.bikeRig.root.position.set(st.x, st.y, st.z);
      refs.bikeRig.root.rotation.set(st.pitchAngle, st.heading, 0);
      refs.bikeRig.updateAnimation({
        wheelSpinAngle: st.wheelSpinAngle,
        crankAngle: st.crankAngle,
        steerAngle: st.steerAngle,
        leanAngle: st.leanAngle,
        sprintFactor: !menuOpen && input.sprint && input.forward && st.stamina > 3 ? 1 : 0,
        isNightOrSunset: timeOfDayRef.current !== 'morning',
      });

      // Animate checkpoints visibility & rotation
      if (refs.builtCity) {
        const cps = refs.builtCity.checkpointMeshes;
        for (let i = 0; i < cps.length; i++) {
          const cpGroup = cps[i];
          cpGroup.visible = !menuOpen && isCircuit && !st.circuitFinished && i >= st.currentCheckpointIndex;
          if (!cpGroup.visible) continue;
          const isNext = i === st.currentCheckpointIndex;
          const ring = cpGroup.getObjectByName('ring') as THREE.Mesh | undefined;
          const beam = cpGroup.getObjectByName('beam') as THREE.Mesh | undefined;
          if (ring) {
            ring.rotation.y = elapsed * (isNext ? 2.2 : 0.9);
            const mat = ring.material as THREE.MeshStandardMaterial;
            mat.color.setHex(isNext ? 0x10b981 : 0xf59e0b);
            mat.emissive.setHex(isNext ? 0x059669 : 0xb45309);
            mat.emissiveIntensity = isNext ? 1.35 : 0.45;
          }
          if (beam) {
            beam.visible = isNext;
            const bMat = beam.material as THREE.MeshBasicMaterial;
            bMat.color.setHex(0x34d399);
            bMat.opacity = 0.22 + Math.sin(elapsed * 4) * 0.08;
          }
        }
      }

      // Move directional sun shadow box with rider for crisp citywide shadows
      const sunPreset = LIGHTING_PRESETS[timeOfDayRef.current];
      refs.sunLight.position.set(
        st.x + sunPreset.sunPos[0],
        st.y + sunPreset.sunPos[1],
        st.z + sunPreset.sunPos[2]
      );
      refs.sunLight.target.position.set(st.x, st.y, st.z);

      // Silky Camera Choreography
      const camMode = cameraModeRef.current;
      const forwardX = -Math.sin(st.heading);
      const forwardZ = -Math.cos(st.heading);
      const speedKmh = Math.abs(st.speed) * 3.6;

      if (menuOpen) {
        const isCompactMobile = camera.aspect < 1.15 || window.innerWidth < 1024;
        const orbitAngle = st.heading + elapsed * 0.34 + 0.68;
        const orbitDist = isCompactMobile
          ? camera.aspect < 0.72
            ? 5.35
            : 4.75
          : 4.7;
        const rawX = st.x + Math.sin(orbitAngle) * orbitDist;
        const rawZ = st.z + Math.cos(orbitAngle) * orbitDist;
        const groundAtCam = sampleGroundHeight(currentCity.elevation, rawX, rawZ);
        const camY = isCompactMobile
          ? Math.max(st.y + 1.55, groundAtCam + 1.0)
          : Math.max(st.y + 1.72, groundAtCam + 1.05);
        _camTargetPos.set(rawX, camY, rawZ);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 6.5, dt);

        if (isCompactMobile) {
          // On phone/portrait, look slightly below the bike so the bike frames in the open top half above the menu
          _camLookAt.set(st.x, st.y + 0.14, st.z);
        } else {
          _menuForward.set(st.x - camera.position.x, 0, st.z - camera.position.z).normalize();
          _menuRight.crossVectors(_menuForward, _upVec).normalize();
          // Shift lookAt left so the bike centers cleanly inside the open right showcase stage on desktop
          _camLookAt.set(st.x, st.y + 0.85, st.z).addScaledVector(_menuRight, -0.78);
        }
        camera.lookAt(_camLookAt);
      } else if (camMode === 'first-person') {
        refs.bikeRig.firstPersonAnchor.getWorldPosition(_fpWorldPos);
        _camTargetPos.copy(_fpWorldPos);
        camera.position.lerp(_camTargetPos, 1 - Math.exp(-24 * dt));
        _fpLookDir.set(forwardX, Math.sin(st.pitchAngle) - 0.08, forwardZ).normalize();
        _camLookAt.copy(camera.position).addScaledVector(_fpLookDir, 18);
        camera.lookAt(_camLookAt);
      } else if (camMode === 'cinematic') {
        const orbitAngle = st.heading + Math.sin(elapsed * 0.35) * 0.75 + 0.55;
        const ox = -Math.sin(orbitAngle) * 11;
        const oz = -Math.cos(orbitAngle) * 11;
        const groundAtCam = sampleGroundHeight(currentCity.elevation, st.x - ox, st.z - oz);
        _camTargetPos.set(st.x - ox, Math.max(st.y + 4.8, groundAtCam + 2.2), st.z - oz);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 4.5, dt);
        _camLookAt.set(st.x, st.y + 1.3, st.z);
        camera.lookAt(_camLookAt);
      } else {
        // Dynamic Chase Camera with speed-adaptive distance & FOV
        const chaseDist = 5.4 + Math.min(2.2, speedKmh * 0.035);
        const chaseHeight = 2.6 + Math.min(0.8, speedKmh * 0.012);
        const rawCamX = st.x - forwardX * chaseDist;
        const rawCamZ = st.z - forwardZ * chaseDist;
        const groundAtCam = sampleGroundHeight(currentCity.elevation, rawCamX, rawCamZ);
        _camTargetPos.set(rawCamX, Math.max(st.y + chaseHeight, groundAtCam + 1.4), rawCamZ);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 8.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 7.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 8.5, dt);

        _camLookAt.set(
          st.x + forwardX * 6.5,
          st.y + 1.35 + Math.sin(st.pitchAngle) * 2.5,
          st.z + forwardZ * 6.5
        );
        camera.lookAt(_camLookAt);
      }

      // Subtle dynamic FOV expansion at high speed
      const targetFov = menuOpen
        ? camera.aspect < 1.15
          ? 47
          : 45
        : camMode === 'first-person'
        ? 74 + Math.min(10, speedKmh * 0.16)
        : 62 + Math.min(12, speedKmh * 0.18);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
        camera.updateProjectionMatrix();
      }

      renderer.render(scene, camera);

      // Emit React HUD telemetry at ~15Hz so React never slows the 3D render loop
      if (elapsed - lastHudEmit > 0.065) {
        lastHudEmit = elapsed;
        onTelemetryRef.current({
          speedKmh: Math.round(speedKmh),
          slopePercent: Math.round(st.slopePercent),
          altitudeMeters: Math.round(currentCity.elevation.minRealElevation + st.y),
          gear: st.gear,
          cadenceRpm: st.cadenceRpm,
          stamina: Math.round(st.stamina),
          distanceMeters: Math.round(st.distanceMeters),
          elapsedSeconds: st.elapsedSeconds,
          currentCheckpointIndex: st.currentCheckpointIndex,
          totalCheckpoints: currentCity.checkpoints.length,
          circuitFinished: st.circuitFinished,
          bestTimeSeconds: refs.bestTimeByCity.get(currentCity.id) ?? null,
          onRoad: st.onRoad,
          playerX: st.x,
          playerZ: st.z,
          heading: st.heading,
          activeRoadName: st.activeRoadName,
        });
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (sceneRefs.current?.builtCity) {
        sceneRefs.current.builtCity.dispose();
      }
      if (sceneRefs.current?.bikeRig) {
        sceneRefs.current.bikeRig.dispose();
      }
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, [audioEngine, gearCommandRef, virtualInputRef]);

  // Swap city seamlessly when user selects or searches a new real city
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    if (refs.builtCity) {
      refs.scene.remove(refs.builtCity.group);
      refs.builtCity.dispose();
    }

    const nextBuilt = buildCityScene(city, refs.textures);
    refs.scene.add(nextBuilt.group);
    refs.builtCity = nextBuilt;

    Object.assign(refs.bikeState, createInitialBikeState(city));
    refs.bikeRig.root.position.set(refs.bikeState.x, refs.bikeState.y, refs.bikeState.z);
    refs.bikeRig.root.rotation.set(refs.bikeState.pitchAngle, refs.bikeState.heading, 0);

    const fx = -Math.sin(refs.bikeState.heading);
    const fz = -Math.cos(refs.bikeState.heading);
    refs.camera.position.set(
      refs.bikeState.x - fx * 6.5,
      refs.bikeState.y + 3.2,
      refs.bikeState.z - fz * 6.5
    );
  }, [city]);

  // Rebuild 3D bicycle and rider cleanly whenever customization changes
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    refs.scene.remove(refs.bikeRig.root);
    refs.bikeRig.dispose();

    const nextRig = createBicycleRig(refs.textures.contactShadowMap, loadout);
    nextRig.root.position.set(refs.bikeState.x, refs.bikeState.y, refs.bikeState.z);
    nextRig.root.rotation.order = 'YXZ';
    nextRig.root.rotation.set(refs.bikeState.pitchAngle, refs.bikeState.heading, 0);
    refs.scene.add(nextRig.root);
    refs.bikeRig = nextRig;
  }, [loadout]);

  // Reset bike to start line whenever entering race from the main menu
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    if (!isMenuActive) {
      Object.assign(refs.bikeState, createInitialBikeState(cityRef.current));
      refs.bikeRig.root.position.set(refs.bikeState.x, refs.bikeState.y, refs.bikeState.z);
      refs.bikeRig.root.rotation.set(refs.bikeState.pitchAngle, refs.bikeState.heading, 0);
      const fx = -Math.sin(refs.bikeState.heading);
      const fz = -Math.cos(refs.bikeState.heading);
      refs.camera.position.set(
        refs.bikeState.x - fx * 5.8,
        refs.bikeState.y + 2.7,
        refs.bikeState.z - fz * 5.8
      );
    }
  }, [isMenuActive]);

  // Update Time of Day lighting & fog smoothly
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const p = LIGHTING_PRESETS[timeOfDay];
    refs.scene.background = new THREE.Color(p.skyHex);
    refs.fog.color.setHex(p.skyHex);
    refs.fog.density = p.fogDensity;
    refs.sunLight.color.setHex(p.sunColor);
    refs.sunLight.intensity = p.sunIntensity;
    refs.hemiLight.color.setHex(p.hemiSky);
    refs.hemiLight.groundColor.setHex(p.hemiGround);
    refs.hemiLight.intensity = p.hemiIntensity;
    refs.renderer.toneMappingExposure = p.exposure;
  }, [timeOfDay]);

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 text-slate-100 p-6 text-center z-50">
          <div className="max-w-md space-y-2">
            <h2 className="text-xl font-semibold font-display">Vista 3D no disponible</h2>
            <p className="text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}
    </div>
  );
};
