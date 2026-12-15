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
import { createRealisticSkyDome, type SkyDomeHandle } from '../three/skyDome';
import { createBicycleRig, type BicycleRig } from '../three/bicycleModel';
import {
  applyOpponentElbowHit,
  createInitialBikeState,
  ELBOW_STRIKE_COOLDOWN,
  ELBOW_STRIKE_DURATION,
  stepBikePhysics,
  triggerElbowStrike,
  type BikeInputState,
  type BikePerformanceMods,
  type BikePhysicsState,
} from '../physics/bikePhysics';
import {
  BIKE_MODELS,
  WHEEL_OPTIONS,
  type PlayerLoadout,
} from '../types/customization';
import {
  findNearestRoad,
  sampleBenchTerrainHeight,
  sampleGroundHeight,
  sampleRideSurfaceHeight,
} from '../world/terrainMath';
import type { BikeAudioEngine } from '../audio/bikeAudio';
import { TEAM_CONFIG, type MatchPlayerDoc, type TeamId } from '../types/multiplayer';
import { computeGridSpawn } from '../services/gameStore';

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
  gearCommandRef: React.MutableRefObject<{
    delta: number;
    resetTrigger: number;
    recoverTrigger: number;
    elbowDir: -1 | 0 | 1;
  }>;
  remotePlayers?: MatchPlayerDoc[];
  localSlotIndex?: number;
  matchId?: string | null;
  countdownActive?: boolean;
  onTelemetry: (t: BikeTelemetry) => void;
  onLivePositionSync?: (snapshot: {
    x: number;
    y: number;
    z: number;
    heading: number;
    pitchAngle: number;
    speed: number;
    checkpointIndex: number;
    elbowDir?: -1 | 0 | 1;
  }) => void;
  onCircuitFinished?: (snapshot: {
    x: number;
    y: number;
    z: number;
    heading: number;
    pitchAngle: number;
    speed: number;
    checkpointIndex: number;
    elapsedSeconds: number;
  }) => void;
  onCameraCycle: () => void;
  onToggleDock: () => void;
}

interface RemoteRigEntry {
  rig: BicycleRig;
  marker: THREE.Mesh;
  loadoutKey: string;
  team: TeamId;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetHeading: number;
  targetPitch: number;
  targetSpeed: number;
  curX: number;
  curY: number;
  curZ: number;
  curHeading: number;
  curPitch: number;
  wheelSpin: number;
  crankAngle: number;
  elbowSide: -1 | 0 | 1;
  elbowTimer: number;
  lastSyncedElbowDir: -1 | 0 | 1;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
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
const _dustDummy = new THREE.Object3D();

const DUST_POOL_SIZE = 42;
interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseScale: number;
}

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
    skyHex: 0xb9daf2,
    fogDensity: 0.00112,
    sunColor: 0xfff6e2,
    sunIntensity: 2.25,
    sunPos: [95, 130, 75],
    hemiSky: 0x9ecdf2,
    hemiGround: 0x5c4938,
    hemiIntensity: 0.88,
    exposure: 1.06,
  },
  sunset: {
    skyHex: 0xd98b6c,
    fogDensity: 0.00145,
    sunColor: 0xffa45b,
    sunIntensity: 1.95,
    sunPos: [-130, 48, 80],
    hemiSky: 0xf4a27e,
    hemiGround: 0x3a2a28,
    hemiIntensity: 0.74,
    exposure: 1.02,
  },
  night: {
    skyHex: 0x101a30,
    fogDensity: 0.00185,
    sunColor: 0x9ab8ff,
    sunIntensity: 0.85,
    sunPos: [70, 110, -80],
    hemiSky: 0x2b3e66,
    hemiGround: 0x10131c,
    hemiIntensity: 0.56,
    exposure: 0.96,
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
  remotePlayers = [],
  localSlotIndex = 0,
  matchId = null,
  countdownActive = false,
  onTelemetry,
  onLivePositionSync,
  onCircuitFinished,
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
  const remotePlayersRef = useRef<MatchPlayerDoc[]>(remotePlayers);
  const localSlotIndexRef = useRef(localSlotIndex);
  const matchIdRef = useRef<string | null>(matchId);
  const countdownActiveRef = useRef(countdownActive);
  const onTelemetryRef = useRef(onTelemetry);
  const onLivePositionSyncRef = useRef(onLivePositionSync);
  const onCircuitFinishedRef = useRef(onCircuitFinished);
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
  remotePlayersRef.current = remotePlayers;
  localSlotIndexRef.current = localSlotIndex;
  matchIdRef.current = matchId;
  countdownActiveRef.current = countdownActive;
  onTelemetryRef.current = onTelemetry;
  onLivePositionSyncRef.current = onLivePositionSync;
  onCircuitFinishedRef.current = onCircuitFinished;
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
    skyDome: SkyDomeHandle;
    builtCity: BuiltCityScene | null;
    bikeRig: BicycleRig;
    bikeState: BikePhysicsState;
    remoteRigs: Map<string, RemoteRigEntry>;
    bestTimeByCity: Map<string, number>;
    dustMesh: THREE.InstancedMesh;
    dustParticles: DustParticle[];
    dustCursor: number;
    dustEmitAccum: number;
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
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.35));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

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
      1800
    );

    const skyDome = createRealisticSkyDome();
    scene.add(skyDome.group);

    const hemiLight = new THREE.HemisphereLight(
      initialLight.hemiSky,
      initialLight.hemiGround,
      initialLight.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(initialLight.sunColor, initialLight.sunIntensity);
    sunLight.position.set(...initialLight.sunPos);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 280;
    const d = 76;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0006;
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
    const remoteRigs = new Map<string, RemoteRigEntry>();

    // Pooled dirt dust / gravel skid particles (zero runtime allocation)
    const dustGeo = new THREE.IcosahedronGeometry(0.18, 0);
    const dustMat = new THREE.MeshStandardMaterial({
      color: 0xc29b6e,
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, DUST_POOL_SIZE);
    dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    dustMesh.frustumCulled = false;
    const dustParticles: DustParticle[] = [];
    for (let i = 0; i < DUST_POOL_SIZE; i++) {
      dustParticles.push({
        active: false,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        baseScale: 1,
      });
      _dustDummy.position.set(0, -500, 0);
      _dustDummy.scale.setScalar(0.001);
      _dustDummy.updateMatrix();
      dustMesh.setMatrixAt(i, _dustDummy.matrix);
    }
    dustMesh.instanceMatrix.needsUpdate = true;
    scene.add(dustMesh);

    sceneRefs.current = {
      scene,
      renderer,
      camera,
      sunLight,
      hemiLight,
      fog,
      textures,
      skyDome,
      builtCity,
      bikeRig,
      bikeState,
      remoteRigs,
      bestTimeByCity,
      dustMesh,
      dustParticles,
      dustCursor: 0,
      dustEmitAccum: 0,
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
        } else if (code === 'KeyZ') {
          gearCommandRef.current.elbowDir = -1;
        } else if (code === 'KeyX') {
          gearCommandRef.current.elbowDir = 1;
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
    let lastNetEmit = 0;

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
          st.y = sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, st.x, st.z);
          st.speed = 0;
          st.velX = 0;
          st.velZ = 0;
          st.driftIntensity = 0;
          st.driftYaw = 0;
          st.washoutMeter = 0;
          st.crashTimer = 0;
          st.crashReason = null;
        }
      }

      const menuOpen = isMenuActiveRef.current;
      const countdownLock = countdownActiveRef.current;

      if (gearCommandRef.current.elbowDir !== 0) {
        const reqSide = gearCommandRef.current.elbowDir;
        gearCommandRef.current.elbowDir = 0;
        if (!menuOpen && !countdownLock && (reqSide === -1 || reqSide === 1)) {
          if (triggerElbowStrike(st, reqSide)) {
            audioEngine.playElbowSwing();
            // Immediate feedback if an opponent is within lateral elbow reach
            const rx = Math.cos(st.heading);
            const rz = -Math.sin(st.heading);
            const fx = -Math.sin(st.heading);
            const fz = -Math.cos(st.heading);
            for (const rp of remotePlayersRef.current) {
              if (rp.abandoned || rp.finished) continue;
              const dx = rp.x - st.x;
              const dz = rp.z - st.z;
              const dist = Math.hypot(dx, dz);
              const lateral = dx * rx + dz * rz;
              const longitudinal = dx * fx + dz * fz;
              if (dist < 2.65 && Math.abs(longitudinal) < 1.9 && lateral * reqSide > -0.35) {
                audioEngine.playElbowImpact();
                break;
              }
            }
            if (matchIdRef.current && !st.circuitFinished) {
              lastNetEmit = elapsed;
              onLivePositionSyncRef.current?.({
                x: st.x,
                y: st.y,
                z: st.z,
                heading: st.heading,
                pitchAngle: st.pitchAngle,
                speed: st.speed,
                checkpointIndex: st.currentCheckpointIndex,
                elbowDir: st.elbowSide,
              });
            }
          }
        }
      }

      const vIn = virtualInputRef.current;
      const input: BikeInputState =
        menuOpen || countdownLock || st.circuitFinished
          ? {
              forward: false,
              backward: false,
              left: false,
              right: false,
              brake: st.circuitFinished,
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

      if (menuOpen || countdownLock) {
        st.speed = 0;
        st.velX = 0;
        st.velZ = 0;
        st.leanAngle = 0;
        st.steerAngle = 0;
        st.driftIntensity = 0;
        st.driftYaw = 0;
        st.washoutMeter = 0;
        st.crashTimer = 0;
        st.crashReason = null;
        if (!menuOpen && countdownLock && matchIdRef.current && elapsed - lastNetEmit > 0.65) {
          lastNetEmit = elapsed;
          onLivePositionSyncRef.current?.({
            x: st.x,
            y: st.y,
            z: st.z,
            heading: st.heading,
            pitchAngle: st.pitchAngle,
            speed: 0,
            checkpointIndex: st.currentCheckpointIndex,
          });
        }
        audioEngine.update(0, false, true);
      } else {
        stepBikePhysics(st, input, currentCity, dt, isCircuit, modsRef.current);

        if (st.justCrashed) {
          audioEngine.playCrash();
          // Burst of impact dirt dust around the fallen bike
          for (let k = 0; k < 14; k++) {
            const p = refs.dustParticles[refs.dustCursor];
            refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
            const ang = (k / 14) * Math.PI * 2 + Math.random() * 0.4;
            const spd = 1.6 + Math.random() * 2.8;
            p.active = true;
            p.x = st.x + Math.cos(ang) * 0.35;
            p.y = st.y + 0.22;
            p.z = st.z + Math.sin(ang) * 0.35;
            p.vx = Math.cos(ang) * spd;
            p.vy = 1.5 + Math.random() * 1.8;
            p.vz = Math.sin(ang) * spd;
            p.age = 0;
            p.life = 0.55 + Math.random() * 0.35;
            p.baseScale = 1.15 + Math.random() * 0.9;
          }
        } else if (st.justHitCheckpoint) {
          audioEngine.playCheckpoint(false);
        } else if (st.justFinishedCircuit) {
          audioEngine.playCheckpoint(true);
          const prevBest = refs.bestTimeByCity.get(currentCity.id);
          if (prevBest === undefined || st.elapsedSeconds < prevBest) {
            refs.bestTimeByCity.set(currentCity.id, st.elapsedSeconds);
          }
          onCircuitFinishedRef.current?.({
            x: st.x,
            y: st.y,
            z: st.z,
            heading: st.heading,
            pitchAngle: st.pitchAngle,
            speed: st.speed,
            checkpointIndex: st.currentCheckpointIndex,
            elapsedSeconds: st.elapsedSeconds,
          });
        }

        // Emit rear-tire gravel dust stream while drifting
        if (!st.circuitFinished && st.crashTimer <= 0 && st.driftIntensity > 0.26 && Math.abs(st.speed) > 4.2) {
          refs.dustEmitAccum += dt * (18 + st.driftIntensity * 28);
          const rearYaw = st.heading + st.driftYaw;
          const rearX = st.x + Math.sin(rearYaw) * 0.62;
          const rearZ = st.z + Math.cos(rearYaw) * 0.62;
          while (refs.dustEmitAccum >= 1) {
            refs.dustEmitAccum -= 1;
            const p = refs.dustParticles[refs.dustCursor];
            refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
            p.active = true;
            p.x = rearX + (Math.random() - 0.5) * 0.22;
            p.y = st.y + 0.14;
            p.z = rearZ + (Math.random() - 0.5) * 0.22;
            p.vx = -st.velX * 0.14 + (Math.random() - 0.5) * 1.2;
            p.vy = 0.65 + st.driftIntensity * 0.9 + Math.random() * 0.5;
            p.vz = -st.velZ * 0.14 + (Math.random() - 0.5) * 1.2;
            p.age = 0;
            p.life = 0.35 + st.driftIntensity * 0.28;
            p.baseScale = 0.65 + st.driftIntensity * 0.85;
          }
        }

        if (matchIdRef.current && !st.circuitFinished && elapsed - lastNetEmit > 0.22) {
          lastNetEmit = elapsed;
          onLivePositionSyncRef.current?.({
            x: st.x,
            y: st.y,
            z: st.z,
            heading: st.heading,
            pitchAngle: st.pitchAngle,
            speed: st.speed,
            checkpointIndex: st.currentCheckpointIndex,
            elbowDir: st.elbowSide,
          });
        }

        audioEngine.update(
          st.circuitFinished || st.crashTimer > 0 ? 0 : st.speed,
          input.forward && !st.circuitFinished && st.crashTimer <= 0,
          st.onRoad,
          st.crashTimer > 0 ? 0 : st.driftIntensity
        );
      }

      // Advance pooled dust particles
      let dustDirty = false;
      for (let i = 0; i < DUST_POOL_SIZE; i++) {
        const p = refs.dustParticles[i];
        if (!p.active) continue;
        dustDirty = true;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          _dustDummy.position.set(0, -500, 0);
          _dustDummy.scale.setScalar(0.001);
          _dustDummy.updateMatrix();
          refs.dustMesh.setMatrixAt(i, _dustDummy.matrix);
          continue;
        }
        const progress = p.age / p.life;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 1.8 * dt;
        p.vx *= Math.max(0, 1 - dt * 2.5);
        p.vz *= Math.max(0, 1 - dt * 2.5);
        const s = p.baseScale * (0.65 + progress * 1.35) * (1 - progress * 0.72);
        _dustDummy.position.set(p.x, p.y, p.z);
        _dustDummy.rotation.set(p.age * 2.2, p.age * 1.5, 0);
        _dustDummy.scale.setScalar(Math.max(0.01, s));
        _dustDummy.updateMatrix();
        refs.dustMesh.setMatrixAt(i, _dustDummy.matrix);
      }
      if (dustDirty) {
        refs.dustMesh.instanceMatrix.needsUpdate = true;
      }

      // Update 3D Bicycle transform & articulated animation
      refs.bikeRig.setRiderVisible(menuOpen ? showRiderInMenuRef.current : true);
      refs.bikeRig.setFirstPersonMode(!menuOpen && cameraModeRef.current === 'first-person');
      refs.bikeRig.root.position.set(st.x, st.y, st.z);
      refs.bikeRig.root.rotation.set(st.pitchAngle, st.heading, 0);
      refs.bikeRig.updateAnimation({
        wheelSpinAngle: st.wheelSpinAngle,
        crankAngle: st.crankAngle,
        steerAngle: st.steerAngle,
        leanAngle: st.leanAngle,
        driftYaw: st.driftYaw,
        sprintFactor: !menuOpen && input.sprint && input.forward && st.stamina > 3 ? 1 : 0,
        isNightOrSunset: timeOfDayRef.current !== 'morning',
        elbowStrikeSide: st.elbowSide,
        elbowStrikeProgress:
          st.elbowTimer > 0 ? 1 - st.elbowTimer / ELBOW_STRIKE_DURATION : 0,
      });

      const nextCp = currentCity.checkpoints[st.currentCheckpointIndex];
      if (!menuOpen && isCircuit && !st.circuitFinished && nextCp) {
        const dx = nextCp.x - st.x;
        const dz = nextCp.z - st.z;
        const targetHeading = Math.atan2(-dx, -dz);
        let localYaw = targetHeading - st.heading;
        while (localYaw > Math.PI) localYaw -= Math.PI * 2;
        while (localYaw < -Math.PI) localYaw += Math.PI * 2;
        const isWrongWay =
          Math.abs(localYaw) > Math.PI * 0.48 ||
          (!st.onRoad && Math.abs(localYaw) > Math.PI * 0.35);
        refs.bikeRig.updateGuidanceArrow({
          visible: true,
          localYaw,
          isWrongWay,
          bobTime: elapsed,
        });
      } else {
        refs.bikeRig.updateGuidanceArrow({
          visible: false,
          localYaw: 0,
          isWrongWay: false,
          bobTime: elapsed,
        });
      }

      // Synchronize & interpolate remote multiplayer opponent rigs
      const activeRemoteList = menuOpen ? [] : remotePlayersRef.current.filter((p) => !p.abandoned);
      const activeUids = new Set(activeRemoteList.map((p) => p.uid));

      for (const [uid, entry] of refs.remoteRigs.entries()) {
        if (!activeUids.has(uid)) {
          refs.scene.remove(entry.rig.root);
          entry.rig.dispose();
          refs.remoteRigs.delete(uid);
        }
      }

      for (const rp of activeRemoteList) {
        const loadoutKey = `${rp.loadout.riderId}|${rp.loadout.bikeModelId}|${rp.loadout.paintId}|${rp.loadout.wheelId}|${rp.loadout.handlebarId}|${rp.loadout.forkId}|${rp.team}`;
        let entry = refs.remoteRigs.get(rp.uid);
        if (!entry || entry.loadoutKey !== loadoutKey) {
          if (entry) {
            refs.scene.remove(entry.rig.root);
            entry.rig.dispose();
          }
          const rig = createBicycleRig(refs.textures.contactShadowMap, rp.loadout);
          const teamHex = TEAM_CONFIG[rp.team]?.colorHex || '#f59e0b';
          const marker = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.22, 0),
            new THREE.MeshStandardMaterial({
              color: new THREE.Color(teamHex),
              emissive: new THREE.Color(teamHex),
              emissiveIntensity: 0.75,
              roughness: 0.25,
            })
          );
          marker.position.set(0, 2.15, 0);
          rig.root.add(marker);
          rig.root.rotation.order = 'YXZ';
          rig.root.position.set(rp.x, rp.y, rp.z);
          rig.root.rotation.set(rp.pitchAngle, rp.heading, 0);
          refs.scene.add(rig.root);

          entry = {
            rig,
            marker,
            loadoutKey,
            team: rp.team,
            targetX: rp.x,
            targetY: rp.y,
            targetZ: rp.z,
            targetHeading: rp.heading,
            targetPitch: rp.pitchAngle,
            targetSpeed: rp.speed,
            curX: rp.x,
            curY: rp.y,
            curZ: rp.z,
            curHeading: rp.heading,
            curPitch: rp.pitchAngle,
            wheelSpin: 0,
            crankAngle: 0,
            elbowSide: 0,
            elbowTimer: 0,
            lastSyncedElbowDir: rp.elbowDir ?? 0,
          };
          refs.remoteRigs.set(rp.uid, entry);
        } else {
          entry.targetX = rp.x;
          entry.targetY = rp.y;
          entry.targetZ = rp.z;
          entry.targetHeading = rp.heading;
          entry.targetPitch = rp.pitchAngle;
          entry.targetSpeed = rp.speed;
        }

        const rpElbowDir: -1 | 0 | 1 = rp.elbowDir === -1 || rp.elbowDir === 1 ? rp.elbowDir : 0;
        if (rpElbowDir !== 0 && rpElbowDir !== entry.lastSyncedElbowDir) {
          entry.elbowSide = rpElbowDir;
          entry.elbowTimer = ELBOW_STRIKE_DURATION;
          audioEngine.playElbowSwing();

          // Check if local rider is within lateral elbow reach of this opponent
          if (!countdownLock && !st.circuitFinished) {
            const dx = st.x - entry.curX;
            const dz = st.z - entry.curZ;
            const dist = Math.hypot(dx, dz);
            const rx = Math.cos(entry.curHeading);
            const rz = -Math.sin(entry.curHeading);
            const fx = -Math.sin(entry.curHeading);
            const fz = -Math.cos(entry.curHeading);
            const lateral = dx * rx + dz * rz;
            const longitudinal = dx * fx + dz * fz;
            if (dist < 2.65 && Math.abs(longitudinal) < 1.9 && lateral * rpElbowDir > -0.35) {
              const hitResult = applyOpponentElbowHit(
                st,
                entry.curX,
                entry.curZ,
                entry.targetSpeed,
                rpElbowDir
              );
              if (hitResult === 'crashed') {
                audioEngine.playCrash();
                for (let k = 0; k < 12; k++) {
                  const p = refs.dustParticles[refs.dustCursor];
                  refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
                  const ang = (k / 12) * Math.PI * 2 + Math.random() * 0.4;
                  const spd = 1.6 + Math.random() * 2.5;
                  p.active = true;
                  p.x = st.x + Math.cos(ang) * 0.35;
                  p.y = st.y + 0.22;
                  p.z = st.z + Math.sin(ang) * 0.35;
                  p.vx = Math.cos(ang) * spd;
                  p.vy = 1.4 + Math.random() * 1.6;
                  p.vz = Math.sin(ang) * spd;
                  p.age = 0;
                  p.life = 0.55 + Math.random() * 0.3;
                  p.baseScale = 1.1 + Math.random() * 0.8;
                }
              } else if (hitResult === 'slowed') {
                audioEngine.playElbowImpact();
              }
            }
          }
        }
        entry.lastSyncedElbowDir = rpElbowDir;

        if (entry.elbowTimer > 0) {
          entry.elbowTimer = Math.max(0, entry.elbowTimer - dt);
          if (entry.elbowTimer <= 0) {
            entry.elbowSide = 0;
          }
        }

        entry.curX = THREE.MathUtils.damp(entry.curX, entry.targetX, 9, dt);
        entry.curY = THREE.MathUtils.damp(entry.curY, entry.targetY, 10, dt);
        entry.curZ = THREE.MathUtils.damp(entry.curZ, entry.targetZ, 9, dt);
        entry.curHeading = dampAngle(entry.curHeading, entry.targetHeading, 9, dt);
        entry.curPitch = THREE.MathUtils.damp(entry.curPitch, entry.targetPitch, 8, dt);

        entry.wheelSpin += (entry.targetSpeed * dt) / 0.36;
        if (Math.abs(entry.targetSpeed) > 0.6) {
          entry.crankAngle += 7.5 * dt;
        }

        entry.rig.root.position.set(entry.curX, entry.curY, entry.curZ);
        entry.rig.root.rotation.set(entry.curPitch, entry.curHeading, 0);
        entry.marker.rotation.y = elapsed * 2.1;
        entry.rig.updateAnimation({
          wheelSpinAngle: entry.wheelSpin,
          crankAngle: entry.crankAngle,
          steerAngle: 0,
          leanAngle: 0,
          sprintFactor: entry.targetSpeed > 15 ? 0.8 : 0,
          isNightOrSunset: timeOfDayRef.current !== 'morning',
          elbowStrikeSide: entry.elbowSide,
          elbowStrikeProgress:
            entry.elbowTimer > 0 ? 1 - entry.elbowTimer / ELBOW_STRIKE_DURATION : 0,
        });
      }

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

      // Move directional sun shadow box & sky dome with rider for crisp citywide shadows and clouds
      const sunPreset = LIGHTING_PRESETS[timeOfDayRef.current];
      refs.skyDome.update(elapsed, st.x, st.z, timeOfDayRef.current);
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
        const isCompactMobile = window.innerWidth < 768;
        const orbitAngle = st.heading + elapsed * 0.34 + 0.68;
        const orbitDist = isCompactMobile
          ? camera.aspect < 0.72
            ? 5.35
            : 4.75
          : 4.7;
        const rawX = st.x + Math.sin(orbitAngle) * orbitDist;
        const rawZ = st.z + Math.cos(orbitAngle) * orbitDist;
        const groundAtCam = Math.max(
          sampleGroundHeight(currentCity.elevation, rawX, rawZ),
          sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, rawX, rawZ)
        );
        const camY = isCompactMobile
          ? Math.max(st.y + 1.55, groundAtCam + 1.05)
          : Math.max(st.y + 1.72, groundAtCam + 1.1);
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
        camera.position.copy(_fpWorldPos);
        _fpLookDir.set(forwardX, Math.sin(st.pitchAngle) - 0.1, forwardZ).normalize();
        _camLookAt.copy(camera.position).addScaledVector(_fpLookDir, 18);
        camera.lookAt(_camLookAt);
      } else if (camMode === 'cinematic') {
        const orbitAngle = st.heading + Math.sin(elapsed * 0.35) * 0.75 + 0.55;
        const ox = -Math.sin(orbitAngle) * 11;
        const oz = -Math.cos(orbitAngle) * 11;
        const camX = st.x - ox;
        const camZ = st.z - oz;
        const midY = sampleBenchTerrainHeight(
          currentCity.elevation,
          currentCity.roads,
          st.x - ox * 0.55,
          st.z - oz * 0.55
        );
        const groundAtCam = Math.max(
          sampleGroundHeight(currentCity.elevation, camX, camZ),
          sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, camX, camZ),
          midY
        );
        _camTargetPos.set(camX, Math.max(st.y + 4.8, groundAtCam + 2.2), camZ);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 4.5, dt);
        camera.position.y = Math.max(camera.position.y, groundAtCam + 1.4);
        _camLookAt.set(st.x, st.y + 1.3, st.z);
        camera.lookAt(_camLookAt);
      } else {
        // Hill-Adaptive Chase Camera with ray-sampled hillside clearance so terrain never occludes the rider
        const pitchSin = Math.sin(st.pitchAngle);
        const chaseDist = 5.4 + Math.min(2.2, speedKmh * 0.032);
        const baseHeight = 2.65 + Math.min(0.75, speedKmh * 0.012);
        const hillHeightBoost = pitchSin > 0 ? pitchSin * 1.9 : pitchSin * 0.85;
        const rawCamX = st.x - forwardX * chaseDist;
        const rawCamZ = st.z - forwardZ * chaseDist;
        const rightX = -forwardZ;
        const rightZ = forwardX;

        const groundAtCam = sampleRideSurfaceHeight(
          currentCity.elevation,
          currentCity.roads,
          rawCamX,
          rawCamZ
        );
        let maxRayTerrainY = groundAtCam;
        for (const t of [0.35, 0.65, 0.85, 1.0]) {
          const sx = st.x + (rawCamX - st.x) * t;
          const sz = st.z + (rawCamZ - st.z) * t;
          const h = sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, sx, sz);
          if (h > maxRayTerrainY) maxRayTerrainY = h;
        }
        for (const lat of [-1.3, 1.3]) {
          const hSide = sampleBenchTerrainHeight(
            currentCity.elevation,
            currentCity.roads,
            rawCamX + rightX * lat,
            rawCamZ + rightZ * lat
          );
          if (hSide > maxRayTerrainY) maxRayTerrainY = hSide;
        }

        const targetCamY = Math.max(
          st.y + baseHeight + hillHeightBoost,
          groundAtCam + (pitchSin < -0.05 ? 1.05 : 1.45),
          maxRayTerrainY + 1.45
        );
        _camTargetPos.set(rawCamX, targetCamY, rawCamZ);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 8.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 7.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 8.5, dt);
        camera.position.y = Math.max(camera.position.y, maxRayTerrainY + 1.1);

        const lookAheadDist = 9.5;
        const aheadSurfaceY = sampleRideSurfaceHeight(
          currentCity.elevation,
          currentCity.roads,
          st.x + forwardX * lookAheadDist,
          st.z + forwardZ * lookAheadDist
        );
        const targetLookY = (st.y + 1.45) * 0.48 + (aheadSurfaceY + 1.25) * 0.52;
        _camLookAt.set(
          st.x + forwardX * lookAheadDist,
          targetLookY,
          st.z + forwardZ * lookAheadDist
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

      // Emit React HUD telemetry at ~10Hz so React never slows the 3D render loop
      if (elapsed - lastHudEmit > 0.1) {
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
          driftIntensity: st.driftIntensity,
          crashed: st.crashTimer > 0,
          crashReason: st.crashReason,
          elbowSide: st.elbowSide,
          elbowCooldownRatio: Math.min(1, st.elbowCooldown / ELBOW_STRIKE_COOLDOWN),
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
      if (sceneRefs.current?.skyDome) {
        sceneRefs.current.skyDome.dispose();
      }
      if (sceneRefs.current?.bikeRig) {
        sceneRefs.current.bikeRig.dispose();
      }
      if (sceneRefs.current?.dustMesh) {
        sceneRefs.current.dustMesh.geometry.dispose();
        (sceneRefs.current.dustMesh.material as THREE.Material).dispose();
      }
      if (sceneRefs.current?.remoteRigs) {
        for (const entry of sceneRefs.current.remoteRigs.values()) {
          entry.rig.dispose();
        }
        sceneRefs.current.remoteRigs.clear();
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
      const currentCity = cityRef.current;
      const baseState = createInitialBikeState(currentCity);
      const spawn = computeGridSpawn(currentCity, localSlotIndexRef.current);
      baseState.x = spawn.x;
      baseState.y = spawn.y;
      baseState.z = spawn.z;
      baseState.heading = spawn.heading;
      Object.assign(refs.bikeState, baseState);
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
  }, [isMenuActive, matchId, localSlotIndex]);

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
