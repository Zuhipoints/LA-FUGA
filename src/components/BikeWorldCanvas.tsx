import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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
  createBananaPeelMesh,
  createRedBullCanMesh,
  createRedBullNpcRig,
  type RedBullNpcHandle,
} from '../three/powerupProps';
import {
  applyOpponentElbowHit,
  applyRedBullCanHit,
  applySpinTouchSlow,
  computePracticeBotDecision,
  createInitialBikeState,
  ELBOW_STRIKE_COOLDOWN,
  ELBOW_STRIKE_DURATION,
  resolveBikeToBikeCollision,
  SPEED_BOOST_DURATION,
  stepBikePhysics,
  triggerBananaSpin,
  triggerBikeJump,
  triggerElbowStrike,
  WIDE_ELBOW_DURATION,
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
    bonusTrigger: number;
  }>;
  autoGear: boolean;
  onToggleAutoGear: () => void;
  onBrakeCancelAutoPedal?: () => void;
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
    elbowWide?: boolean;
    isSpinning360?: boolean;
    canThrowSeq?: number;
    bananaSeq?: number;
    bananaX?: number;
    bananaZ?: number;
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

interface FlyingCanEntity {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  age: number;
  life: number;
  fromLocal: boolean;
}

interface BananaPeelEntity {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  age: number;
  fromLocal: boolean;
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
  elbowWide: boolean;
  lastSyncedElbowDir: -1 | 0 | 1;
  isSpinning360: boolean;
  spin360Angle: number;
  lastCanThrowSeq: number;
  lastBananaSeq: number;
  lastRxTime: number;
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
const _dustSpinQuat = new THREE.Quaternion();
const _dustAxisZ = new THREE.Vector3(0, 0, 1);
const _sparkDir = new THREE.Vector3();
const _sparkForward = new THREE.Vector3(0, 0, 1);

const DUST_POOL_SIZE = 76;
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

const SPARK_POOL_SIZE = 54;
interface SparkParticle {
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

const PRACTICE_BOT_NAME = 'El Fiero · Bot 8/10';
const PRACTICE_BOT_LOADOUT: PlayerLoadout = {
  riderId: 'diego',
  bikeModelId: 'gravel-terrazas',
  paintId: 'crimson',
  wheelId: 'gravel-mix',
  handlebarId: 'flared-gravel',
  forkId: 'rigid-carbon',
};
const PRACTICE_BOT_MODS: BikePerformanceMods = {
  speedBonus: 1.04,
  climbBonus: 1.03,
  gripBonus: 1.03,
};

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
    skyHex: 0xebd9be,
    fogDensity: 0.00125,
    sunColor: 0xffdfb3,
    sunIntensity: 2.65,
    sunPos: [76, 62, -152],
    hemiSky: 0x9ecdf2,
    hemiGround: 0x6b4f39,
    hemiIntensity: 0.92,
    exposure: 1.08,
  },
  sunset: {
    skyHex: 0xe39e74,
    fogDensity: 0.00148,
    sunColor: 0xffa45b,
    sunIntensity: 2.15,
    sunPos: [-133, 36, -115],
    hemiSky: 0xf4a27e,
    hemiGround: 0x3a2a28,
    hemiIntensity: 0.78,
    exposure: 1.04,
  },
  night: {
    skyHex: 0x101a30,
    fogDensity: 0.00185,
    sunColor: 0x9ab8ff,
    sunIntensity: 0.85,
    sunPos: [70, 102, -82],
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
  autoGear,
  onToggleAutoGear,
  onBrakeCancelAutoPedal,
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
  const autoGearRef = useRef(autoGear);
  const onToggleAutoGearRef = useRef(onToggleAutoGear);
  const onBrakeCancelAutoPedalRef = useRef(onBrakeCancelAutoPedal);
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
  autoGearRef.current = autoGear;
  onToggleAutoGearRef.current = onToggleAutoGear;
  onBrakeCancelAutoPedalRef.current = onBrakeCancelAutoPedal;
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
    composer: EffectComposer | null;
    composerAutoDisabled: boolean;
    camera: THREE.PerspectiveCamera;
    sunLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    fog: THREE.FogExp2;
    textures: ReturnType<typeof createProceduralTextures>;
    skyDome: SkyDomeHandle;
    builtCity: BuiltCityScene | null;
    redBullNpc: RedBullNpcHandle | null;
    flyingCans: FlyingCanEntity[];
    bananaPeels: BananaPeelEntity[];
    bikeRig: BicycleRig;
    bikeState: BikePhysicsState;
    botRig: BicycleRig;
    botMarker: THREE.Mesh;
    botState: BikePhysicsState;
    botFinishTime: number | null;
    remoteRigs: Map<string, RemoteRigEntry>;
    bestTimeByCity: Map<string, number>;
    dustMesh: THREE.InstancedMesh;
    dustParticles: DustParticle[];
    dustCursor: number;
    dustEmitAccum: number;
    sparkMesh: THREE.InstancedMesh;
    sparkParticles: SparkParticle[];
    sparkCursor: number;
    splashMesh: THREE.InstancedMesh;
    splashParticles: DustParticle[];
    splashCursor: number;
    splashEmitAccum: number;
    lastCollisionFxTime: number;
    lastResetTrigger: number;
    lastRecoverTrigger: number;
    lastBonusTrigger: number;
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

    const isMobileOrTablet =
      window.matchMedia?.('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth <= 1180);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && !isMobileOrTablet,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('No se pudo inicializar WebGL en este navegador.');
      return;
    }

    const initialLight = LIGHTING_PRESETS[timeOfDayRef.current];
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialLight.exposure;
    const targetPixelRatio = isSoftwareGl
      ? 1
      : isMobileOrTablet
      ? Math.min(window.devicePixelRatio, 1.15)
      : Math.min(window.devicePixelRatio, 1.35);
    renderer.setPixelRatio(targetPixelRatio);
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    renderer.setSize(initW, initH);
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
    scene.background = new THREE.Color(initialLight.skyHex);
    const fog = new THREE.FogExp2(initialLight.skyHex, initialLight.fogDensity);
    scene.fog = fog;

    // Build an outdoor procedural sky+ground environment map so metallic bike tubes, rotors, and water reflect golden horizon & blue sky
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(20, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vPos;
        void main() {
          vec3 d = normalize(vPos);
          float h = d.y;
          vec3 skyTop = vec3(0.18, 0.42, 0.72);
          vec3 horizon = vec3(0.95, 0.84, 0.68);
          vec3 ground = vec3(0.28, 0.22, 0.16);
          vec3 col = h >= 0.0
            ? mix(horizon, skyTop, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(horizon * 0.7, ground, smoothstep(0.0, -0.35, h));
          float sunDot = max(dot(d, normalize(vec3(0.42, 0.34, -0.84))), 0.0);
          col += vec3(1.0, 0.85, 0.62) * pow(sunDot, 22.0) * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envDome = new THREE.Mesh(envGeo, envMat);
    envScene.add(envDome);
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(envScene, 0.03).texture;
    scene.environmentIntensity = 1.12;
    pmremGenerator.dispose();
    envGeo.dispose();
    envMat.dispose();

    const camera = new THREE.PerspectiveCamera(
      62,
      initW / initH,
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
    const shadowRes = isSoftwareGl ? 1024 : isMobileOrTablet ? 1024 : 1536;
    sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 290;
    const d = 54;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.radius = isMobileOrTablet ? 1.5 : 2.1;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xbcd3eb, 0.36);
    rimLight.position.set(-80, 50, 90);
    scene.add(rimLight);

    let composer: EffectComposer | null = null;
    if (!isSoftwareGl && !isMobileOrTablet) {
      composer = new EffectComposer(renderer);
      composer.setPixelRatio(targetPixelRatio);
      composer.setSize(initW, initH);
      composer.addPass(new RenderPass(scene, camera));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(initW, initH),
        0.18,
        0.52,
        0.88
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    const rawMaxAniso = renderer.capabilities.getMaxAnisotropy();
    const maxAniso = isMobileOrTablet ? Math.min(4, rawMaxAniso) : Math.min(8, rawMaxAniso);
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

    // 8/10 Solo Practice Rival Bot (visible & active strictly when !matchIdRef.current)
    const botRig = createBicycleRig(textures.contactShadowMap, PRACTICE_BOT_LOADOUT);
    const botMarker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xe11d48,
        emissiveIntensity: 0.85,
        roughness: 0.25,
      })
    );
    botMarker.position.set(0, 2.15, 0);
    botRig.root.add(botMarker);
    botRig.root.rotation.order = 'YXZ';
    botRig.root.visible = false;
    scene.add(botRig.root);

    const botState = createInitialBikeState(initialCity);
    const botInitSpawn = computeGridSpawn(initialCity, 1);
    botState.x = botInitSpawn.x;
    botState.y = botInitSpawn.y;
    botState.z = botInitSpawn.z;
    botState.heading = botInitSpawn.heading;
    botRig.root.position.set(botState.x, botState.y, botState.z);
    botRig.root.rotation.set(botState.pitchAngle, botState.heading, 0);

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

    // Pooled soft sunlit trail dust puffs (zero runtime allocation)
    const dustGeo = new THREE.PlaneGeometry(0.76, 0.76);
    const dustMat = new THREE.MeshStandardMaterial({
      map: textures.dustPuffMap,
      color: 0xdcc3a1,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, DUST_POOL_SIZE);
    dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    dustMesh.frustumCulled = false;
    dustMesh.renderOrder = 4;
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

    // Pooled glowing impact sparks (zero runtime allocation)
    const sparkGeo = new THREE.BoxGeometry(0.045, 0.045, 0.34);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffb703,
      toneMapped: false,
      transparent: true,
      opacity: 0.96,
    });
    const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL_SIZE);
    sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sparkMesh.frustumCulled = false;
    const sparkParticles: SparkParticle[] = [];
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      sparkParticles.push({
        active: false,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.35,
        baseScale: 1,
      });
      _dustDummy.position.set(0, -500, 0);
      _dustDummy.scale.setScalar(0.001);
      _dustDummy.updateMatrix();
      sparkMesh.setMatrixAt(i, _dustDummy.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    scene.add(sparkMesh);

    // Pooled translucent aqua water splash droplets (zero runtime allocation)
    const SPLASH_POOL_SIZE = 48;
    const splashGeo = new THREE.SphereGeometry(0.11, 5, 4);
    const splashMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      roughness: 0.14,
      metalness: 0.22,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_POOL_SIZE);
    splashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    splashMesh.frustumCulled = false;
    const splashParticles: DustParticle[] = [];
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      splashParticles.push({
        active: false,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.42,
        baseScale: 1,
      });
      _dustDummy.position.set(0, -500, 0);
      _dustDummy.scale.setScalar(0.001);
      _dustDummy.updateMatrix();
      splashMesh.setMatrixAt(i, _dustDummy.matrix);
    }
    splashMesh.instanceMatrix.needsUpdate = true;
    scene.add(splashMesh);

    const spawnNpcForCity = (targetCity: CityWorldData): RedBullNpcHandle | null => {
      const path = targetCity.circuitPath && targetCity.circuitPath.length >= 6
        ? targetCity.circuitPath
        : targetCity.checkpoints.map((c) => ({ x: c.x, z: c.z }));
      if (path.length < 3) return null;
      const midIdx = Math.floor((path.length - 1) * 0.48);
      const prevPt = path[Math.max(0, midIdx - 1)];
      const midPt = path[midIdx];
      const nextPt = path[Math.min(path.length - 1, midIdx + 1)];
      const tx = nextPt.x - prevPt.x;
      const tz = nextPt.z - prevPt.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const rightX = -tz / tLen;
      const rightZ = tx / tLen;
      // Place slightly off the trail centerline ("casi a mitad de la ruta, no tan pegado")
      const npcX = midPt.x + rightX * 2.55;
      const npcZ = midPt.z + rightZ * 2.55;
      const npcY = sampleRideSurfaceHeight(targetCity.elevation, targetCity.roads, npcX, npcZ);
      const faceYaw = Math.atan2(rightX, rightZ);
      const npc = createRedBullNpcRig(npcX, npcY, npcZ, faceYaw, 4.5);
      scene.add(npc.group);
      return npc;
    };

    const redBullNpc = spawnNpcForCity(initialCity);
    const flyingCans: FlyingCanEntity[] = [];
    const bananaPeels: BananaPeelEntity[] = [];

    sceneRefs.current = {
      scene,
      renderer,
      composer,
      composerAutoDisabled: false,
      camera,
      sunLight,
      hemiLight,
      fog,
      textures,
      skyDome,
      builtCity,
      redBullNpc,
      flyingCans,
      bananaPeels,
      bikeRig,
      bikeState,
      botRig,
      botMarker,
      botState,
      botFinishTime: null,
      remoteRigs,
      bestTimeByCity,
      dustMesh,
      dustParticles,
      dustCursor: 0,
      dustEmitAccum: 0,
      sparkMesh,
      sparkParticles,
      sparkCursor: 0,
      splashMesh,
      splashParticles,
      splashCursor: 0,
      splashEmitAccum: 0,
      lastCollisionFxTime: -10,
      lastResetTrigger: gearCommandRef.current.resetTrigger,
      lastRecoverTrigger: gearCommandRef.current.recoverTrigger,
      lastBonusTrigger: gearCommandRef.current.bonusTrigger,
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
        } else if (code === 'KeyG') {
          onToggleAutoGearRef.current();
        } else if (code === 'KeyR') {
          gearCommandRef.current.recoverTrigger += 1;
        } else if (code === 'KeyZ') {
          gearCommandRef.current.elbowDir = -1;
        } else if (code === 'KeyX') {
          gearCommandRef.current.elbowDir = 1;
        } else if (code === 'KeyF' || code === 'KeyJ') {
          gearCommandRef.current.bonusTrigger += 1;
        } else if (code === 'Space') {
          onBrakeCancelAutoPedalRef.current?.();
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
      composer?.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Game loop
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastHudEmit = 0;
    let lastNetEmit = 0;
    let lastNetX = Number.NaN;
    let lastNetZ = Number.NaN;
    let lastNetSpeed = 0;
    let lastNetCheckpoint = -1;
    let emaFrameMs = 16.6;
    let perfSamples = 0;
    let lastPerfNow = performance.now();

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
      const nowPerf = performance.now();
      const rawFrameMs = nowPerf - lastPerfNow;
      lastPerfNow = nowPerf;
      if (rawFrameMs > 2 && rawFrameMs < 180) {
        emaFrameMs = emaFrameMs * 0.92 + rawFrameMs * 0.08;
        perfSamples += 1;
      }

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const refs = sceneRefs.current;
      if (!refs) return;

      const currentCity = cityRef.current;
      const st = refs.bikeState;
      st.autoGear = autoGearRef.current;

      // Helper to dispose mesh group safely
      const disposeMeshGroup = (grp: THREE.Object3D) => {
        grp.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              obj.material.forEach((m) => m.dispose());
            } else {
              obj.material.dispose();
            }
          }
        });
      };

      const emitImpactDust = (cx: number, cy: number, cz: number, count = 12) => {
        for (let k = 0; k < count; k++) {
          const p = refs.dustParticles[refs.dustCursor];
          refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
          const ang = (k / count) * Math.PI * 2 + Math.random() * 0.4;
          const spd = 1.6 + Math.random() * 2.8;
          p.active = true;
          p.x = cx + Math.cos(ang) * 0.35;
          p.y = cy + 0.22;
          p.z = cz + Math.sin(ang) * 0.35;
          p.vx = Math.cos(ang) * spd;
          p.vy = 1.5 + Math.random() * 1.8;
          p.vz = Math.sin(ang) * spd;
          p.age = 0;
          p.life = 0.55 + Math.random() * 0.35;
          p.baseScale = 1.15 + Math.random() * 0.9;
        }
      };

      const emitCollisionSparks = (cx: number, cy: number, cz: number, count = 16) => {
        for (let k = 0; k < count; k++) {
          const sp = refs.sparkParticles[refs.sparkCursor];
          refs.sparkCursor = (refs.sparkCursor + 1) % SPARK_POOL_SIZE;
          const ang = (k / count) * Math.PI * 2 + Math.random() * 0.55;
          const spd = 3.8 + Math.random() * 5.2;
          sp.active = true;
          sp.x = cx + Math.cos(ang) * 0.18;
          sp.y = cy + 0.42 + Math.random() * 0.35;
          sp.z = cz + Math.sin(ang) * 0.18;
          sp.vx = Math.cos(ang) * spd;
          sp.vy = 2.4 + Math.random() * 3.6;
          sp.vz = Math.sin(ang) * spd;
          sp.age = 0;
          sp.life = 0.26 + Math.random() * 0.22;
          sp.baseScale = 0.9 + Math.random() * 0.7;
        }
      };

      const emitCollisionDustAndSparks = (
        cx: number,
        cy: number,
        cz: number,
        dustCount = 12,
        sparkCount = 16
      ) => {
        emitImpactDust(cx, cy, cz, dustCount);
        emitCollisionSparks(cx, cy, cz, sparkCount);
      };

      const emitSyncSnapshot = () => {
        if (!matchIdRef.current || st.circuitFinished) return;
        lastNetEmit = elapsed;
        lastNetX = st.x;
        lastNetZ = st.z;
        lastNetSpeed = st.speed;
        lastNetCheckpoint = st.currentCheckpointIndex;
        onLivePositionSyncRef.current?.({
          x: st.x,
          y: st.y + st.jumpHeight,
          z: st.z,
          heading: st.heading,
          pitchAngle: st.pitchAngle,
          speed: st.speed,
          checkpointIndex: st.currentCheckpointIndex,
          elbowDir: st.elbowSide,
          elbowWide: st.wideElbowTimer > 0,
          isSpinning360: st.spin360Timer > 0,
          canThrowSeq: st.canThrowSeq,
          bananaSeq: st.bananaSeq,
          bananaX: st.lastBananaX,
          bananaZ: st.lastBananaZ,
        });
      };

      // Apply external gear / reset / recover commands
      if (gearCommandRef.current.delta !== 0) {
        st.gear = Math.max(1, Math.min(7, st.gear + gearCommandRef.current.delta));
        gearCommandRef.current.delta = 0;
      }
      if (gearCommandRef.current.resetTrigger !== refs.lastResetTrigger) {
        refs.lastResetTrigger = gearCommandRef.current.resetTrigger;
        Object.assign(st, createInitialBikeState(currentCity));
        st.autoGear = autoGearRef.current;

        const botReset = createInitialBikeState(currentCity);
        const botResetSpawn = computeGridSpawn(currentCity, 1);
        botReset.x = botResetSpawn.x;
        botReset.y = botResetSpawn.y;
        botReset.z = botResetSpawn.z;
        botReset.heading = botResetSpawn.heading;
        Object.assign(refs.botState, botReset);
        refs.botFinishTime = null;

        for (const c of refs.flyingCans) {
          refs.scene.remove(c.mesh);
          disposeMeshGroup(c.mesh);
        }
        refs.flyingCans.length = 0;
        for (const b of refs.bananaPeels) {
          refs.scene.remove(b.mesh);
          disposeMeshGroup(b.mesh);
        }
        refs.bananaPeels.length = 0;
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
          st.respawnTarget = null;
          st.jumpHeight = 0;
          st.jumpVel = 0;
          st.spin360Timer = 0;
          st.spin360Angle = 0;
        }
      }

      const menuOpen = isMenuActiveRef.current;
      const countdownLock = countdownActiveRef.current;

      // Activate usable Red Bull bonus (Double Jump / Throw Can / Drop Concha de Cambur)
      if (gearCommandRef.current.bonusTrigger !== refs.lastBonusTrigger) {
        refs.lastBonusTrigger = gearCommandRef.current.bonusTrigger;
        if (!menuOpen && !countdownLock && !st.circuitFinished && st.crashTimer <= 0) {
          if (st.activeBonus === 'double_jump') {
            if (triggerBikeJump(st)) {
              audioEngine.playJump();
              emitSyncSnapshot();
            }
          } else if (st.activeBonus === 'can_throw' && st.bonusCharges > 0) {
            st.bonusCharges = 0;
            st.activeBonus = null;
            st.canThrowSeq += 1;
            const fx = -Math.sin(st.heading);
            const fz = -Math.cos(st.heading);
            const projSpeed = Math.max(24, st.speed + 18);
            const canMesh = createRedBullCanMesh(1.65);
            const startX = st.x + fx * 1.1;
            const startZ = st.z + fz * 1.1;
            const startY = st.y + st.jumpHeight + 1.05;
            canMesh.position.set(startX, startY, startZ);
            refs.scene.add(canMesh);
            refs.flyingCans.push({
              mesh: canMesh,
              x: startX,
              y: startY,
              z: startZ,
              vx: fx * projSpeed,
              vz: fz * projSpeed,
              age: 0,
              life: 2.3,
              fromLocal: true,
            });
            audioEngine.playCanThrow();
            emitSyncSnapshot();
          } else if (st.activeBonus === 'banana_peel' && st.bonusCharges > 0) {
            st.bonusCharges = 0;
            st.activeBonus = null;
            const fx = -Math.sin(st.heading);
            const fz = -Math.cos(st.heading);
            const bx = st.x - fx * 1.85;
            const bz = st.z - fz * 1.85;
            const by = sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, bx, bz);
            st.bananaSeq += 1;
            st.lastBananaX = bx;
            st.lastBananaZ = bz;
            const peelMesh = createBananaPeelMesh();
            peelMesh.position.set(bx, by, bz);
            refs.scene.add(peelMesh);
            refs.bananaPeels.push({
              mesh: peelMesh,
              x: bx,
              y: by,
              z: bz,
              age: 0,
              fromLocal: true,
            });
            audioEngine.playElbowSwing();
            emitSyncSnapshot();
          }
        }
      }

      if (gearCommandRef.current.elbowDir !== 0) {
        const reqSide = gearCommandRef.current.elbowDir;
        gearCommandRef.current.elbowDir = 0;
        if (!menuOpen && !countdownLock && (reqSide === -1 || reqSide === 1)) {
          if (triggerElbowStrike(st, reqSide)) {
            audioEngine.playElbowSwing();
            const isWide = st.wideElbowTimer > 0;
            const maxDist = isWide ? 5.6 : 2.65;
            const maxLon = isWide ? 3.8 : 1.9;
            const rx = Math.cos(st.heading);
            const rz = -Math.sin(st.heading);
            const fx = -Math.sin(st.heading);
            const fz = -Math.cos(st.heading);
            let hitsCount = 0;
            const maxHits = isWide ? 3 : 1;

            // Solo Practice Bot elbow hit check
            if (!matchIdRef.current && !refs.botState.circuitFinished) {
              const bot = refs.botState;
              const dx = bot.x - st.x;
              const dz = bot.z - st.z;
              const dist = Math.hypot(dx, dz);
              const lateral = dx * rx + dz * rz;
              const longitudinal = dx * fx + dz * fz;
              const sideMatch = isWide || lateral * reqSide > -0.35;
              if (dist < maxDist && Math.abs(longitudinal) < maxLon && sideMatch) {
                const hitResult = applyOpponentElbowHit(
                  bot,
                  st.x,
                  st.z,
                  st.speed,
                  reqSide,
                  isWide
                );
                if (hitResult !== 'ignored') {
                  hitsCount += 1;
                  audioEngine.playElbowImpact();
                  emitCollisionDustAndSparks(bot.x, bot.y, bot.z, 12, 16);
                }
              }
            }

            for (const rp of remotePlayersRef.current) {
              if (rp.abandoned || rp.finished) continue;
              const dx = rp.x - st.x;
              const dz = rp.z - st.z;
              const dist = Math.hypot(dx, dz);
              const lateral = dx * rx + dz * rz;
              const longitudinal = dx * fx + dz * fz;
              const sideMatch = isWide || lateral * reqSide > -0.35;
              if (dist < maxDist && Math.abs(longitudinal) < maxLon && sideMatch) {
                hitsCount += 1;
                if (hitsCount === 1) {
                  audioEngine.playElbowImpact();
                }
                emitCollisionDustAndSparks(rp.x, rp.y, rp.z, 12, 16);
                if (hitsCount >= maxHits) break;
              }
            }
            emitSyncSnapshot();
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

      const isSoloPractice = !matchIdRef.current;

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
        // Bikes remain fixed on their grid slots during countdown; skip stationary telemetry writes.
        if (menuOpen) {
          // Subtle sunlit dust drift rising behind the rear tire in the main menu showcase
          refs.dustEmitAccum += dt * 4.2;
          const rearX = st.x + Math.sin(st.heading) * 0.72;
          const rearZ = st.z + Math.cos(st.heading) * 0.72;
          while (refs.dustEmitAccum >= 1) {
            refs.dustEmitAccum -= 1;
            const p = refs.dustParticles[refs.dustCursor];
            refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
            p.active = true;
            p.x = rearX + (Math.random() - 0.5) * 0.28;
            p.y = st.y + 0.16;
            p.z = rearZ + (Math.random() - 0.5) * 0.28;
            p.vx = Math.sin(st.heading) * (0.45 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.35;
            p.vy = 0.2 + Math.random() * 0.22;
            p.vz = Math.cos(st.heading) * (0.45 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.35;
            p.age = 0;
            p.life = 0.75 + Math.random() * 0.35;
            p.baseScale = 0.55 + Math.random() * 0.35;
          }
        }
        audioEngine.update(0, false, true);
      } else {
        stepBikePhysics(st, input, currentCity, dt, isCircuit, modsRef.current);

        if (st.justCrashed) {
          audioEngine.playCrash();
          emitCollisionDustAndSparks(st.x, st.y, st.z, 14, 14);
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

        // 8/10 Solo Practice Bot Simulation (STRICTLY in Solo Practice mode, never Multiplayer)
        if (isSoloPractice) {
          const bot = refs.botState;
          const botDecision = computePracticeBotDecision({
            bot,
            player: st,
            city: currentCity,
            isCircuit,
            elapsed,
            npcPos: refs.redBullNpc ? { x: refs.redBullNpc.x, z: refs.redBullNpc.z } : null,
            bananas: refs.bananaPeels,
          });

          if (botDecision.elbowSide !== 0 && triggerElbowStrike(bot, botDecision.elbowSide)) {
            const isWide = bot.wideElbowTimer > 0;
            const rx = Math.cos(bot.heading);
            const rz = -Math.sin(bot.heading);
            const fx = -Math.sin(bot.heading);
            const fz = -Math.cos(bot.heading);
            const dx = st.x - bot.x;
            const dz = st.z - bot.z;
            const dist = Math.hypot(dx, dz);
            const lat = dx * rx + dz * rz;
            const lon = dx * fx + dz * fz;
            const maxDist = isWide ? 5.4 : 2.55;
            if (dist < maxDist && Math.abs(lon) < (isWide ? 3.5 : 1.85) && (isWide || lat * botDecision.elbowSide > -0.35)) {
              const hitResult = applyOpponentElbowHit(
                st,
                bot.x,
                bot.z,
                bot.speed,
                botDecision.elbowSide,
                isWide
              );
              if (hitResult === 'crashed') {
                audioEngine.playCrash();
                emitCollisionDustAndSparks(st.x, st.y, st.z, 14, 18);
              } else if (hitResult === 'slowed') {
                audioEngine.playElbowImpact();
                emitCollisionDustAndSparks(st.x, st.y, st.z, 10, 14);
              }
            }
          }

          if (botDecision.useBonus) {
            if (bot.activeBonus === 'double_jump') {
              triggerBikeJump(bot);
            } else if (bot.activeBonus === 'can_throw' && bot.bonusCharges > 0) {
              bot.bonusCharges = 0;
              bot.activeBonus = null;
              const fx = -Math.sin(bot.heading);
              const fz = -Math.cos(bot.heading);
              const projSpeed = Math.max(24, bot.speed + 18);
              const canMesh = createRedBullCanMesh(1.65);
              const startX = bot.x + fx * 1.1;
              const startZ = bot.z + fz * 1.1;
              const startY = bot.y + bot.jumpHeight + 1.05;
              canMesh.position.set(startX, startY, startZ);
              refs.scene.add(canMesh);
              refs.flyingCans.push({
                mesh: canMesh,
                x: startX,
                y: startY,
                z: startZ,
                vx: fx * projSpeed,
                vz: fz * projSpeed,
                age: 0,
                life: 2.3,
                fromLocal: false,
              });
            } else if (bot.activeBonus === 'banana_peel' && bot.bonusCharges > 0) {
              bot.bonusCharges = 0;
              bot.activeBonus = null;
              const fx = -Math.sin(bot.heading);
              const fz = -Math.cos(bot.heading);
              const bx = bot.x - fx * 1.85;
              const bz = bot.z - fz * 1.85;
              const by = sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, bx, bz);
              const peelMesh = createBananaPeelMesh();
              peelMesh.position.set(bx, by, bz);
              refs.scene.add(peelMesh);
              refs.bananaPeels.push({
                mesh: peelMesh,
                x: bx,
                y: by,
                z: bz,
                age: 0,
                fromLocal: false,
              });
            }
          }

          stepBikePhysics(bot, botDecision.input, currentCity, dt, isCircuit, PRACTICE_BOT_MODS);
          if (bot.justCrashed) {
            emitCollisionDustAndSparks(bot.x, bot.y, bot.z, 10, 10);
          }
          if (bot.justFinishedCircuit && refs.botFinishTime === null) {
            refs.botFinishTime = bot.elapsedSeconds;
          }

          // Practice Bot Red Bull NPC auto-pickup
          if (
            refs.redBullNpc &&
            !bot.circuitFinished &&
            bot.crashTimer <= 0 &&
            bot.npcPickupCooldown <= 0 &&
            Math.hypot(bot.x - refs.redBullNpc.x, bot.z - refs.redBullNpc.z) < refs.redBullNpc.pickupRadius
          ) {
            bot.npcPickupCooldown = 11.0;
            const pool = ['can_throw', 'speed_boost', 'wide_elbow', 'double_jump', 'banana_peel'] as const;
            const picked = pool[Math.floor(Math.random() * pool.length)];
            bot.activeBonus = picked;
            bot.speedBoostTimer = picked === 'speed_boost' ? SPEED_BOOST_DURATION : 0;
            bot.wideElbowTimer = picked === 'wide_elbow' ? WIDE_ELBOW_DURATION : 0;
            bot.bonusCharges = picked === 'double_jump' ? 2 : picked === 'speed_boost' || picked === 'wide_elbow' ? 0 : 1;
          }

          // Physical collision between Player & Practice Bot with Dust + Glowing Sparks
          const botCol = resolveBikeToBikeCollision(st, bot, true);
          if (botCol.collided && elapsed - refs.lastCollisionFxTime > 0.28) {
            refs.lastCollisionFxTime = elapsed;
            emitCollisionDustAndSparks(botCol.impactX, botCol.impactY, botCol.impactZ, 12, 18);
            audioEngine.playBikeCollisionSparks();
          }

          // Spinning 360° touch slow-down between Player & Bot
          if (
            !st.circuitFinished &&
            !bot.circuitFinished &&
            (bot.spin360Timer > 0 || st.spin360Timer > 0) &&
            Math.hypot(st.x - bot.x, st.z - bot.z) < 1.9
          ) {
            if (st.spin360Timer > 0) applySpinTouchSlow(bot, st.x, st.z);
            if (bot.spin360Timer > 0) applySpinTouchSlow(st, bot.x, bot.z);
          }
        }

        // Red Bull NPC Auto-Pickup near route midpoint
        if (refs.redBullNpc) {
          refs.redBullNpc.update(elapsed, st.npcPickupCooldown > 0);
          if (
            !st.circuitFinished &&
            st.crashTimer <= 0 &&
            st.npcPickupCooldown <= 0 &&
            Math.hypot(st.x - refs.redBullNpc.x, st.z - refs.redBullNpc.z) < refs.redBullNpc.pickupRadius
          ) {
            st.npcPickupCooldown = 11.0;
            const pool = [
              'can_throw',
              'speed_boost',
              'wide_elbow',
              'double_jump',
              'banana_peel',
            ] as const;
            const picked = pool[Math.floor(Math.random() * pool.length)];
            st.activeBonus = picked;
            st.speedBoostTimer = 0;
            st.wideElbowTimer = 0;
            st.bonusCharges = 0;
            if (picked === 'speed_boost') {
              st.speedBoostTimer = SPEED_BOOST_DURATION;
            } else if (picked === 'wide_elbow') {
              st.wideElbowTimer = WIDE_ELBOW_DURATION;
            } else if (picked === 'double_jump') {
              st.bonusCharges = 2;
            } else {
              st.bonusCharges = 1;
            }
            audioEngine.playPowerupPickup();
          }
        }

        // Advance flying Red Bull cans & collision
        for (let i = refs.flyingCans.length - 1; i >= 0; i--) {
          const can = refs.flyingCans[i];
          can.age += dt;
          can.x += can.vx * dt;
          can.z += can.vz * dt;
          const groundY = sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, can.x, can.z);
          can.y = groundY + 0.95 + Math.sin(can.age * 8) * 0.14;
          can.mesh.position.set(can.x, can.y, can.z);
          can.mesh.rotation.x += dt * 11;
          can.mesh.rotation.z += dt * 7;

          let removeCan = can.age >= can.life;
          if (!removeCan && !can.fromLocal && !st.circuitFinished) {
            if (Math.hypot(st.x - can.x, st.z - can.z) < 1.85) {
              if (applyRedBullCanHit(st, can.x, can.z)) {
                audioEngine.playCrash();
                emitCollisionDustAndSparks(st.x, st.y, st.z, 12, 16);
                removeCan = true;
              }
            }
          } else if (!removeCan && can.fromLocal) {
            if (isSoloPractice && !refs.botState.circuitFinished) {
              const bot = refs.botState;
              if (Math.hypot(bot.x - can.x, bot.z - can.z) < 1.9 && bot.y + bot.jumpHeight - groundY < 0.5) {
                if (applyRedBullCanHit(bot, can.x, can.z)) {
                  audioEngine.playElbowImpact();
                  emitCollisionDustAndSparks(bot.x, bot.y, bot.z, 12, 16);
                  removeCan = true;
                }
              }
            }
            for (const rp of remotePlayersRef.current) {
              if (rp.abandoned || rp.finished) continue;
              if (Math.hypot(rp.x - can.x, rp.z - can.z) < 1.95 && rp.y - groundY < 0.5) {
                audioEngine.playElbowImpact();
                emitCollisionDustAndSparks(rp.x, rp.y, rp.z, 12, 16);
                removeCan = true;
                break;
              }
            }
          }

          if (removeCan) {
            refs.scene.remove(can.mesh);
            disposeMeshGroup(can.mesh);
            refs.flyingCans.splice(i, 1);
          }
        }

        // Advance dropped Conchas de Cambur (banana peels) & trigger 360° spin
        for (let i = refs.bananaPeels.length - 1; i >= 0; i--) {
          const peel = refs.bananaPeels[i];
          peel.age += dt;
          peel.mesh.rotation.y += dt * 0.9;

          let removePeel = peel.age > 35;
          if (!removePeel && !st.circuitFinished) {
            const minAge = peel.fromLocal ? 1.25 : 0.25;
            if (peel.age >= minAge && Math.hypot(st.x - peel.x, st.z - peel.z) < 1.6) {
              if (triggerBananaSpin(st)) {
                audioEngine.playBananaSlip();
                emitImpactDust(peel.x, peel.y, peel.z, 8);
                removePeel = true;
              }
            }
          }
          if (!removePeel && isSoloPractice && !refs.botState.circuitFinished) {
            const bot = refs.botState;
            const minBotAge = peel.fromLocal ? 0.25 : 1.25;
            if (peel.age >= minBotAge && Math.hypot(bot.x - peel.x, bot.z - peel.z) < 1.6) {
              if (triggerBananaSpin(bot)) {
                audioEngine.playBananaSlip();
                emitImpactDust(peel.x, peel.y, peel.z, 8);
                removePeel = true;
              }
            }
          }
          if (!removePeel && peel.age >= 0.35) {
            for (const rp of remotePlayersRef.current) {
              if (rp.abandoned || rp.finished) continue;
              if (Math.hypot(rp.x - peel.x, rp.z - peel.z) < 1.55 && rp.y - peel.y < 0.45) {
                emitImpactDust(peel.x, peel.y, peel.z, 6);
                removePeel = true;
                break;
              }
            }
          }

          if (removePeel) {
            refs.scene.remove(peel.mesh);
            disposeMeshGroup(peel.mesh);
            refs.bananaPeels.splice(i, 1);
          }
        }

        // Emit natural trail dust rising behind the rear wheel (continuous subtle plume on dirt, denser on drift/boost/stones)
        const onStonesHazard = st.activeHazard === 'stones' && Math.abs(st.speed) > 2.0;
        const onWaterHazard = st.activeHazard === 'water' && Math.abs(st.speed) > 2.2;
        const absSpeed = Math.abs(st.speed);
        if (
          !st.circuitFinished &&
          st.crashTimer <= 0 &&
          st.jumpHeight <= 0.15 &&
          !onWaterHazard &&
          (absSpeed > 1.8 || st.driftIntensity > 0.22 || st.speedBoostTimer > 0 || onStonesHazard)
        ) {
          const speedRatio = Math.min(1, absSpeed / 14.5);
          const emitIntensity = Math.min(
            1.15,
            0.22 +
              speedRatio * 0.36 +
              (st.driftIntensity > 0.22 ? st.driftIntensity * 0.52 : 0) +
              (st.speedBoostTimer > 0 ? 0.38 : 0) +
              (onStonesHazard ? 0.42 : 0)
          );
          refs.dustEmitAccum += dt * (9 + emitIntensity * 22);
          const rearYaw = st.heading + st.driftYaw;
          const rearX = st.x + Math.sin(rearYaw) * 0.68;
          const rearZ = st.z + Math.cos(rearYaw) * 0.68;
          while (refs.dustEmitAccum >= 1) {
            refs.dustEmitAccum -= 1;
            const p = refs.dustParticles[refs.dustCursor];
            refs.dustCursor = (refs.dustCursor + 1) % DUST_POOL_SIZE;
            p.active = true;
            p.x = rearX + (Math.random() - 0.5) * 0.26;
            p.y = st.y + 0.15;
            p.z = rearZ + (Math.random() - 0.5) * 0.26;
            p.vx = -st.velX * 0.12 + (Math.random() - 0.5) * 0.9;
            p.vy = 0.28 + emitIntensity * 0.62 + Math.random() * 0.28;
            p.vz = -st.velZ * 0.12 + (Math.random() - 0.5) * 0.9;
            p.age = 0;
            p.life = 0.46 + emitIntensity * 0.34;
            p.baseScale = 0.46 + emitIntensity * 0.72;
          }
        }

        // Emit radial aqua water splashes when riding through water puddles
        if (
          !st.circuitFinished &&
          st.crashTimer <= 0 &&
          st.jumpHeight <= 0.18 &&
          onWaterHazard
        ) {
          const speedRatio = Math.min(1, Math.abs(st.speed) / 9.5);
          refs.splashEmitAccum += dt * (18 + speedRatio * 34);
          const fx = -Math.sin(st.heading);
          const fz = -Math.cos(st.heading);
          const rx = Math.cos(st.heading);
          const rz = -Math.sin(st.heading);
          while (refs.splashEmitAccum >= 1) {
            refs.splashEmitAccum -= 1;
            const sp = refs.splashParticles[refs.splashCursor];
            refs.splashCursor = (refs.splashCursor + 1) % refs.splashParticles.length;
            const sideSign = Math.random() < 0.5 ? -1 : 1;
            const frontOffset = Math.random() < 0.45 ? 0.52 : -0.52;
            sp.active = true;
            sp.x = st.x + fx * frontOffset + rx * sideSign * 0.16;
            sp.y = st.y + 0.12;
            sp.z = st.z + fz * frontOffset + rz * sideSign * 0.16;
            sp.vx = rx * sideSign * (1.4 + Math.random() * 1.8) - st.velX * 0.12;
            sp.vy = 1.65 + speedRatio * 1.65 + Math.random() * 0.7;
            sp.vz = rz * sideSign * (1.4 + Math.random() * 1.8) - st.velZ * 0.12;
            sp.age = 0;
            sp.life = 0.34 + Math.random() * 0.18;
            sp.baseScale = 0.72 + speedRatio * 0.65;
          }
        }

        if (matchIdRef.current && !st.circuitFinished && elapsed - lastNetEmit > 0.6) {
          const movedSq =
            Number.isFinite(lastNetX) && Number.isFinite(lastNetZ)
              ? (st.x - lastNetX) * (st.x - lastNetX) + (st.z - lastNetZ) * (st.z - lastNetZ)
              : 999;
          const speedChanged = Math.abs(st.speed - lastNetSpeed) > 0.45;
          const checkpointChanged = st.currentCheckpointIndex !== lastNetCheckpoint;
          if (movedSq > 0.06 || speedChanged || checkpointChanged || st.elbowSide !== 0 || st.spin360Timer > 0) {
            emitSyncSnapshot();
          } else {
            lastNetEmit = elapsed;
          }
        }

        audioEngine.update(
          st.circuitFinished || st.crashTimer > 0 ? 0 : st.speed,
          input.forward && !st.circuitFinished && st.crashTimer <= 0,
          st.onRoad,
          st.crashTimer > 0 ? 0 : st.driftIntensity,
          st.circuitFinished || st.crashTimer > 0 ? null : st.activeHazard
        );
      }

      // Update Solo Practice Bot 3D Rig (strictly hidden in menu & multiplayer)
      const showPracticeBot = !menuOpen && isSoloPractice;
      refs.botRig.root.visible = showPracticeBot;
      if (showPracticeBot) {
        const bot = refs.botState;
        refs.botRig.root.position.set(bot.x, bot.y, bot.z);
        refs.botRig.root.rotation.set(bot.pitchAngle, bot.heading, 0);
        refs.botMarker.rotation.y = elapsed * 2.1;
        refs.botRig.updateAnimation({
          wheelSpinAngle: bot.wheelSpinAngle,
          crankAngle: bot.crankAngle,
          steerAngle: bot.steerAngle,
          leanAngle: bot.leanAngle,
          driftYaw: bot.driftYaw,
          spin360Angle: bot.spin360Angle,
          jumpHeight: bot.jumpHeight,
          wideElbowActive: bot.wideElbowTimer > 0,
          sprintFactor: bot.speedBoostTimer > 0 || bot.speed > 14 ? 0.85 : 0,
          isNightOrSunset: timeOfDayRef.current !== 'morning',
          elbowStrikeSide: bot.elbowSide,
          elbowStrikeProgress:
            bot.elbowTimer > 0 ? 1 - bot.elbowTimer / ELBOW_STRIKE_DURATION : 0,
        });
      }

      // Advance pooled soft billboard dust puffs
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
        p.vy -= 0.32 * dt;
        p.vx *= Math.max(0, 1 - dt * 1.9);
        p.vz *= Math.max(0, 1 - dt * 1.9);
        const expand = 0.45 + progress * 1.15;
        const dissolve = progress < 0.7 ? 1 : 1 - ((progress - 0.7) / 0.3) * 0.88;
        const s = p.baseScale * expand * dissolve;
        _dustDummy.position.set(p.x, p.y, p.z);
        _dustDummy.quaternion.copy(camera.quaternion);
        _dustSpinQuat.setFromAxisAngle(_dustAxisZ, p.age * 0.85 + i * 0.7);
        _dustDummy.quaternion.multiply(_dustSpinQuat);
        _dustDummy.scale.setScalar(Math.max(0.01, s));
        _dustDummy.updateMatrix();
        refs.dustMesh.setMatrixAt(i, _dustDummy.matrix);
      }
      if (dustDirty) {
        refs.dustMesh.instanceMatrix.needsUpdate = true;
      }

      // Advance pooled collision sparks
      let sparksDirty = false;
      for (let i = 0; i < SPARK_POOL_SIZE; i++) {
        const sp = refs.sparkParticles[i];
        if (!sp.active) continue;
        sparksDirty = true;
        sp.age += dt;
        if (sp.age >= sp.life) {
          sp.active = false;
          _dustDummy.position.set(0, -500, 0);
          _dustDummy.scale.setScalar(0.001);
          _dustDummy.updateMatrix();
          refs.sparkMesh.setMatrixAt(i, _dustDummy.matrix);
          continue;
        }
        const progress = sp.age / sp.life;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        sp.vy -= 12.5 * dt;
        sp.vx *= Math.max(0, 1 - dt * 1.8);
        sp.vz *= Math.max(0, 1 - dt * 1.8);
        _dustDummy.position.set(sp.x, sp.y, sp.z);
        _sparkDir.set(sp.vx, sp.vy, sp.vz);
        if (_sparkDir.lengthSq() > 0.01) {
          _sparkDir.normalize();
          _dustDummy.quaternion.setFromUnitVectors(_sparkForward, _sparkDir);
        }
        const fade = Math.max(0.02, sp.baseScale * (1 - progress * 0.85));
        _dustDummy.scale.set(fade, fade, fade * 1.45);
        _dustDummy.updateMatrix();
        refs.sparkMesh.setMatrixAt(i, _dustDummy.matrix);
      }
      if (sparksDirty) {
        refs.sparkMesh.instanceMatrix.needsUpdate = true;
      }

      // Advance pooled water splash droplets
      let splashDirty = false;
      for (let i = 0; i < refs.splashParticles.length; i++) {
        const sp = refs.splashParticles[i];
        if (!sp.active) continue;
        splashDirty = true;
        sp.age += dt;
        if (sp.age >= sp.life) {
          sp.active = false;
          _dustDummy.position.set(0, -500, 0);
          _dustDummy.scale.setScalar(0.001);
          _dustDummy.updateMatrix();
          refs.splashMesh.setMatrixAt(i, _dustDummy.matrix);
          continue;
        }
        const progress = sp.age / sp.life;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        sp.vy -= 9.5 * dt;
        const fade = Math.max(0.02, sp.baseScale * (1 - progress * 0.72));
        _dustDummy.position.set(sp.x, sp.y, sp.z);
        _dustDummy.rotation.set(0, 0, 0);
        _dustDummy.scale.set(fade, fade * 1.25, fade);
        _dustDummy.updateMatrix();
        refs.splashMesh.setMatrixAt(i, _dustDummy.matrix);
      }
      if (splashDirty) {
        refs.splashMesh.instanceMatrix.needsUpdate = true;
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
        spin360Angle: st.spin360Angle,
        jumpHeight: st.jumpHeight,
        wideElbowActive: st.wideElbowTimer > 0,
        sprintFactor:
          !menuOpen && (input.sprint || st.speedBoostTimer > 0) && input.forward && st.stamina > 3
            ? 1
            : 0,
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
            elbowWide: Boolean(rp.elbowWide),
            lastSyncedElbowDir: rp.elbowDir ?? 0,
            isSpinning360: Boolean(rp.isSpinning360),
            spin360Angle: 0,
            lastCanThrowSeq: rp.canThrowSeq ?? 0,
            lastBananaSeq: rp.bananaSeq ?? 0,
            lastRxTime: elapsed,
          };
          refs.remoteRigs.set(rp.uid, entry);
        } else {
          if (
            Math.abs(rp.x - entry.targetX) > 0.01 ||
            Math.abs(rp.z - entry.targetZ) > 0.01 ||
            Math.abs(rp.speed - entry.targetSpeed) > 0.05 ||
            Math.abs(rp.heading - entry.targetHeading) > 0.005
          ) {
            entry.lastRxTime = elapsed;
          }
          entry.targetX = rp.x;
          entry.targetY = rp.y;
          entry.targetZ = rp.z;
          entry.targetHeading = rp.heading;
          entry.targetPitch = rp.pitchAngle;
          entry.targetSpeed = rp.speed;
          entry.elbowWide = Boolean(rp.elbowWide);
          entry.isSpinning360 = Boolean(rp.isSpinning360);
        }

        // Detect remote thrown Red Bull can
        const rpCanSeq = rp.canThrowSeq ?? 0;
        if (rpCanSeq > entry.lastCanThrowSeq) {
          entry.lastCanThrowSeq = rpCanSeq;
          const fx = -Math.sin(entry.curHeading);
          const fz = -Math.cos(entry.curHeading);
          const projSpeed = Math.max(24, entry.targetSpeed + 18);
          const canMesh = createRedBullCanMesh(1.65);
          const startX = entry.curX + fx * 1.1;
          const startZ = entry.curZ + fz * 1.1;
          const startY = entry.curY + 1.05;
          canMesh.position.set(startX, startY, startZ);
          refs.scene.add(canMesh);
          refs.flyingCans.push({
            mesh: canMesh,
            x: startX,
            y: startY,
            z: startZ,
            vx: fx * projSpeed,
            vz: fz * projSpeed,
            age: 0,
            life: 2.3,
            fromLocal: false,
          });
          audioEngine.playCanThrow();
        }

        // Detect remote dropped Concha de Cambur
        const rpBananaSeq = rp.bananaSeq ?? 0;
        if (rpBananaSeq > entry.lastBananaSeq) {
          entry.lastBananaSeq = rpBananaSeq;
          const bx = rp.bananaX ?? entry.curX;
          const bz = rp.bananaZ ?? entry.curZ;
          const by = sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, bx, bz);
          const peelMesh = createBananaPeelMesh();
          peelMesh.position.set(bx, by, bz);
          refs.scene.add(peelMesh);
          refs.bananaPeels.push({
            mesh: peelMesh,
            x: bx,
            y: by,
            z: bz,
            age: 0,
            fromLocal: false,
          });
        }

        // If a rival (or local player) is spinning 360° from banana peel and touches the other, ONLY slow down (no crash)
        if (
          !countdownLock &&
          !st.circuitFinished &&
          (entry.isSpinning360 || st.spin360Timer > 0) &&
          Math.hypot(st.x - entry.curX, st.z - entry.curZ) < 1.95
        ) {
          if (applySpinTouchSlow(st, entry.curX, entry.curZ)) {
            audioEngine.playElbowImpact();
          }
        }

        // Physical bike-to-bike collision in Multiplayer with dust & sparks
        if (!countdownLock && !st.circuitFinished) {
          const mpCol = resolveBikeToBikeCollision(
            st,
            {
              x: entry.curX,
              y: entry.curY,
              z: entry.curZ,
              velX: -Math.sin(entry.curHeading) * entry.targetSpeed,
              velZ: -Math.cos(entry.curHeading) * entry.targetSpeed,
            },
            false
          );
          if (mpCol.collided && elapsed - refs.lastCollisionFxTime > 0.28) {
            refs.lastCollisionFxTime = elapsed;
            emitCollisionDustAndSparks(mpCol.impactX, mpCol.impactY, mpCol.impactZ, 12, 18);
            audioEngine.playBikeCollisionSparks();
          }
        }

        const rpElbowDir: -1 | 0 | 1 = rp.elbowDir === -1 || rp.elbowDir === 1 ? rp.elbowDir : 0;
        if (rpElbowDir !== 0 && rpElbowDir !== entry.lastSyncedElbowDir) {
          entry.elbowSide = rpElbowDir;
          entry.elbowTimer = ELBOW_STRIKE_DURATION;
          audioEngine.playElbowSwing();

          // Check if local rider is within lateral (or wide-buff) elbow reach of this opponent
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
            const maxDist = entry.elbowWide ? 5.6 : 2.65;
            const maxLon = entry.elbowWide ? 3.8 : 1.9;
            const sideMatch = entry.elbowWide || lateral * rpElbowDir > -0.35;
            if (dist < maxDist && Math.abs(longitudinal) < maxLon && sideMatch) {
              const hitResult = applyOpponentElbowHit(
                st,
                entry.curX,
                entry.curZ,
                entry.targetSpeed,
                rpElbowDir,
                entry.elbowWide
              );
              if (hitResult === 'crashed') {
                audioEngine.playCrash();
                emitCollisionDustAndSparks(st.x, st.y, st.z, 12, 18);
              } else if (hitResult === 'slowed') {
                audioEngine.playElbowImpact();
                emitCollisionDustAndSparks(st.x, st.y, st.z, 10, 14);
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
        if (entry.isSpinning360) {
          entry.spin360Angle += dt * Math.PI * 4.5;
        } else {
          entry.spin360Angle = 0;
        }

        const extrapDt = Math.abs(entry.targetSpeed) > 0.35 ? Math.min(0.42, Math.max(0, elapsed - entry.lastRxTime)) : 0;
        const predTargetX = entry.targetX - Math.sin(entry.targetHeading) * entry.targetSpeed * extrapDt;
        const predTargetZ = entry.targetZ - Math.cos(entry.targetHeading) * entry.targetSpeed * extrapDt;
        entry.curX = THREE.MathUtils.damp(entry.curX, predTargetX, 9, dt);
        entry.curY = THREE.MathUtils.damp(entry.curY, entry.targetY, 10, dt);
        entry.curZ = THREE.MathUtils.damp(entry.curZ, predTargetZ, 9, dt);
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
          spin360Angle: entry.spin360Angle,
          wideElbowActive: entry.elbowWide,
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
      const riderWorldY = st.y + st.jumpHeight;
      const sunPreset = LIGHTING_PRESETS[timeOfDayRef.current];
      refs.skyDome.update(elapsed, st.x, st.z, timeOfDayRef.current);
      refs.builtCity?.updateEnvironment(elapsed, timeOfDayRef.current);
      refs.sunLight.position.set(
        st.x + sunPreset.sunPos[0],
        riderWorldY + sunPreset.sunPos[1],
        st.z + sunPreset.sunPos[2]
      );
      refs.sunLight.target.position.set(st.x, riderWorldY, st.z);

      // Silky Camera Choreography
      const camMode = cameraModeRef.current;
      const forwardX = -Math.sin(st.heading);
      const forwardZ = -Math.cos(st.heading);
      const speedKmh = Math.abs(st.speed) * 3.6;

      if (menuOpen) {
        const isCompactMobile = window.innerWidth < 768;
        // Heroic 3/4 rear-drive-side showcase camera displaying frame, suspension, drivetrain & trail arch
        const orbitAngle = st.heading + 0.64 + Math.sin(elapsed * 0.24) * 0.14;
        const orbitDist = isCompactMobile
          ? camera.aspect < 0.72
            ? 4.35
            : 3.85
          : 3.25;
        const rawX = st.x + Math.sin(orbitAngle) * orbitDist;
        const rawZ = st.z + Math.cos(orbitAngle) * orbitDist;
        const groundAtCam = Math.max(
          sampleGroundHeight(currentCity.elevation, rawX, rawZ),
          sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, rawX, rawZ)
        );
        const camY = isCompactMobile
          ? Math.max(st.y + 1.42, groundAtCam + 0.92)
          : Math.max(st.y + 1.44, groundAtCam + 0.98);
        _camTargetPos.set(rawX, camY, rawZ);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 6.5, dt);

        if (isCompactMobile) {
          // On phone/portrait, look slightly below the bike so the rider and arch frame cleanly above the menu
          _camLookAt.set(st.x + forwardX * 0.85, st.y + 0.42, st.z + forwardZ * 0.85);
        } else {
          _menuForward.set(st.x - camera.position.x, 0, st.z - camera.position.z).normalize();
          _menuRight.crossVectors(_menuForward, _upVec).normalize();
          // Shift lookAt slightly left so rider & bike sit cleanly framed in the open right showcase stage
          _camLookAt
            .set(st.x + forwardX * 0.95, st.y + 0.92, st.z + forwardZ * 0.95)
            .addScaledVector(_menuRight, -0.58);
        }
        camera.lookAt(_camLookAt);
      } else if (camMode === 'first-person') {
        refs.bikeRig.firstPersonAnchor.getWorldPosition(_fpWorldPos);
        camera.position.copy(_fpWorldPos);
        _fpLookDir.set(forwardX, Math.sin(st.pitchAngle) - 0.1, forwardZ).normalize();
        _camLookAt.copy(camera.position).addScaledVector(_fpLookDir, 18);
        if (!countdownLock && !st.circuitFinished && st.crashTimer <= 0) {
          if (st.activeHazard === 'stones' && speedKmh > 5) {
            const shakeScale = Math.min(1, speedKmh / 35);
            const jx = (Math.sin(elapsed * 38.5) * 0.65 + Math.cos(elapsed * 63.1) * 0.35) * 0.042 * shakeScale;
            const jy = (Math.cos(elapsed * 45.2) * 0.7 + Math.sin(elapsed * 74.3) * 0.3) * 0.052 * shakeScale;
            camera.position.x += jx;
            camera.position.y += jy;
            _camLookAt.x += jx * 0.4;
            _camLookAt.y += jy * 0.4;
          } else if (st.activeHazard === 'water' && speedKmh > 4) {
            const dragBob = Math.sin(elapsed * 16.5) * 0.022 * Math.min(1, speedKmh / 24);
            camera.position.y += dragBob;
          }
        }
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
        _camTargetPos.set(camX, Math.max(riderWorldY + 4.8, groundAtCam + 2.2), camZ);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camTargetPos.x, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camTargetPos.y, 4.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camTargetPos.z, 4.5, dt);
        camera.position.y = Math.max(camera.position.y, groundAtCam + 1.4);
        _camLookAt.set(st.x, riderWorldY + 1.3, st.z);
        camera.lookAt(_camLookAt);
      } else {
        // Hill-Adaptive Chase Camera tracking airborne height over jumps + hillside clearance
        const pitchSin = Math.sin(st.pitchAngle);
        const chaseDist = 5.4 + Math.min(2.2, speedKmh * 0.032) + Math.min(1.6, st.jumpHeight * 0.35);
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
          const h = Math.max(
            sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, sx, sz),
            sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, sx, sz)
          );
          if (h > maxRayTerrainY) maxRayTerrainY = h;
        }
        for (const lat of [-1.3, 1.3]) {
          const sx = rawCamX + rightX * lat;
          const sz = rawCamZ + rightZ * lat;
          const hSide = Math.max(
            sampleRideSurfaceHeight(currentCity.elevation, currentCity.roads, sx, sz),
            sampleBenchTerrainHeight(currentCity.elevation, currentCity.roads, sx, sz)
          );
          if (hSide > maxRayTerrainY) maxRayTerrainY = hSide;
        }

        const targetCamY = Math.max(
          riderWorldY + baseHeight + hillHeightBoost,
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
        const lookBaseY = st.jumpHeight > 0.35 ? Math.max(aheadSurfaceY, riderWorldY - 0.5) : aheadSurfaceY;
        const targetLookY = (riderWorldY + 1.45) * 0.52 + (lookBaseY + 1.25) * 0.48;
        _camLookAt.set(
          st.x + forwardX * lookAheadDist,
          targetLookY,
          st.z + forwardZ * lookAheadDist
        );

        if (!countdownLock && !st.circuitFinished && st.crashTimer <= 0) {
          if (st.activeHazard === 'stones' && speedKmh > 5) {
            const shakeScale = Math.min(1, speedKmh / 35);
            const jx = (Math.sin(elapsed * 37.5) * 0.65 + Math.cos(elapsed * 61.3) * 0.35) * 0.055 * shakeScale;
            const jy = (Math.cos(elapsed * 43.2) * 0.7 + Math.sin(elapsed * 73.1) * 0.3) * 0.068 * shakeScale;
            camera.position.x += jx;
            camera.position.y += jy;
            _camLookAt.x += jx * 0.55;
            _camLookAt.y += jy * 0.65;
          } else if (st.activeHazard === 'water' && speedKmh > 4) {
            const dragBob = Math.sin(elapsed * 16.5) * 0.025 * Math.min(1, speedKmh / 24);
            camera.position.y += dragBob;
            _camLookAt.y += dragBob * 0.5;
          }
        }
        camera.lookAt(_camLookAt);
      }

      // Dynamic FOV expansion at speed + deceleration compression in water puddles / stone paths
      const hazardFovOffset =
        !menuOpen && !countdownLock && !st.circuitFinished && st.crashTimer <= 0
          ? st.activeHazard === 'water'
            ? -4.6
            : st.activeHazard === 'stones'
            ? -2.2
            : 0
          : 0;
      const targetFov = menuOpen
        ? camera.aspect < 1.15
          ? 47
          : 45
        : camMode === 'first-person'
        ? 74 + Math.min(10, speedKmh * 0.16) + hazardFovOffset
        : 62 + Math.min(12, speedKmh * 0.18) + hazardFovOffset;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
        camera.updateProjectionMatrix();
      }

      if (composer && !isSoftwareGl && !refs.composerAutoDisabled && perfSamples > 90 && emaFrameMs > 24.5) {
        refs.composerAutoDisabled = true;
      }

      if (composer && !isSoftwareGl && !refs.composerAutoDisabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      // Emit React HUD telemetry at ~10Hz so React never slows the 3D render loop
      if (elapsed - lastHudEmit > 0.1) {
        lastHudEmit = elapsed;
        onTelemetryRef.current({
          speedKmh: Math.round(speedKmh),
          slopePercent: Math.round(st.slopePercent),
          altitudeMeters: Math.round(currentCity.elevation.minRealElevation + st.y),
          gear: st.gear,
          autoGear: st.autoGear,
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
          activeBonus: st.activeBonus,
          bonusCharges: st.bonusCharges,
          bonusTimer:
            st.activeBonus === 'speed_boost'
              ? st.speedBoostTimer
              : st.activeBonus === 'wide_elbow'
              ? st.wideElbowTimer
              : 0,
          spin360Timer: st.spin360Timer,
          isAirborne: st.jumpHeight > 0.05,
          activeHazard:
            menuOpen || countdownLock || st.circuitFinished || st.crashTimer > 0
              ? null
              : st.activeHazard,
          practiceBot: !matchIdRef.current
            ? {
                name: PRACTICE_BOT_NAME,
                checkpointIndex: refs.botState.currentCheckpointIndex,
                finished: refs.botState.circuitFinished,
                finishTimeSeconds: refs.botFinishTime,
                distanceMeters: Math.round(refs.botState.distanceMeters),
                crashed: refs.botState.crashTimer > 0,
              }
            : null,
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
      if (sceneRefs.current?.redBullNpc) {
        sceneRefs.current.redBullNpc.dispose();
      }
      if (sceneRefs.current?.flyingCans) {
        for (const c of sceneRefs.current.flyingCans) {
          c.mesh.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
              else obj.material.dispose();
            }
          });
        }
        sceneRefs.current.flyingCans.length = 0;
      }
      if (sceneRefs.current?.bananaPeels) {
        for (const b of sceneRefs.current.bananaPeels) {
          b.mesh.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
              else obj.material.dispose();
            }
          });
        }
        sceneRefs.current.bananaPeels.length = 0;
      }
      if (sceneRefs.current?.skyDome) {
        sceneRefs.current.skyDome.dispose();
      }
      if (sceneRefs.current?.bikeRig) {
        sceneRefs.current.bikeRig.dispose();
      }
      if (sceneRefs.current?.botRig) {
        sceneRefs.current.botRig.dispose();
      }
      if (sceneRefs.current?.dustMesh) {
        sceneRefs.current.dustMesh.geometry.dispose();
        (sceneRefs.current.dustMesh.material as THREE.Material).dispose();
      }
      if (sceneRefs.current?.sparkMesh) {
        sceneRefs.current.sparkMesh.geometry.dispose();
        (sceneRefs.current.sparkMesh.material as THREE.Material).dispose();
      }
      if (sceneRefs.current?.splashMesh) {
        sceneRefs.current.splashMesh.geometry.dispose();
        (sceneRefs.current.splashMesh.material as THREE.Material).dispose();
      }
      if (sceneRefs.current?.remoteRigs) {
        for (const entry of sceneRefs.current.remoteRigs.values()) {
          entry.rig.dispose();
        }
        sceneRefs.current.remoteRigs.clear();
      }
      textures.dispose();
      composer?.dispose();
      scene.environment?.dispose();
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
    if (refs.redBullNpc) {
      refs.scene.remove(refs.redBullNpc.group);
      refs.redBullNpc.dispose();
      refs.redBullNpc = null;
    }

    const nextBuilt = buildCityScene(city, refs.textures);
    refs.scene.add(nextBuilt.group);
    refs.builtCity = nextBuilt;

    const path = city.circuitPath && city.circuitPath.length >= 6
      ? city.circuitPath
      : city.checkpoints.map((c) => ({ x: c.x, z: c.z }));
    if (path.length >= 3) {
      const midIdx = Math.floor((path.length - 1) * 0.48);
      const prevPt = path[Math.max(0, midIdx - 1)];
      const midPt = path[midIdx];
      const nextPt = path[Math.min(path.length - 1, midIdx + 1)];
      const tx = nextPt.x - prevPt.x;
      const tz = nextPt.z - prevPt.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const rightX = -tz / tLen;
      const rightZ = tx / tLen;
      const npcX = midPt.x + rightX * 2.55;
      const npcZ = midPt.z + rightZ * 2.55;
      const npcY = sampleRideSurfaceHeight(city.elevation, city.roads, npcX, npcZ);
      const npc = createRedBullNpcRig(npcX, npcY, npcZ, Math.atan2(rightX, rightZ), 4.5);
      refs.scene.add(npc.group);
      refs.redBullNpc = npc;
    }

    Object.assign(refs.bikeState, createInitialBikeState(city));
    refs.bikeState.autoGear = autoGearRef.current;
    refs.bikeRig.root.position.set(refs.bikeState.x, refs.bikeState.y, refs.bikeState.z);
    refs.bikeRig.root.rotation.set(refs.bikeState.pitchAngle, refs.bikeState.heading, 0);

    const botCityState = createInitialBikeState(city);
    const botCitySpawn = computeGridSpawn(city, 1);
    botCityState.x = botCitySpawn.x;
    botCityState.y = botCitySpawn.y;
    botCityState.z = botCitySpawn.z;
    botCityState.heading = botCitySpawn.heading;
    Object.assign(refs.botState, botCityState);
    refs.botFinishTime = null;
    refs.botRig.root.position.set(refs.botState.x, refs.botState.y, refs.botState.z);
    refs.botRig.root.rotation.set(refs.botState.pitchAngle, refs.botState.heading, 0);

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
      baseState.autoGear = autoGearRef.current;
      Object.assign(refs.bikeState, baseState);

      const botStart = createInitialBikeState(currentCity);
      const botStartSpawn = computeGridSpawn(currentCity, 1);
      botStart.x = botStartSpawn.x;
      botStart.y = botStartSpawn.y;
      botStart.z = botStartSpawn.z;
      botStart.heading = botStartSpawn.heading;
      Object.assign(refs.botState, botStart);
      refs.botFinishTime = null;
      refs.botRig.root.position.set(refs.botState.x, refs.botState.y, refs.botState.z);
      refs.botRig.root.rotation.set(refs.botState.pitchAngle, refs.botState.heading, 0);

      for (const c of refs.flyingCans) {
        refs.scene.remove(c.mesh);
        c.mesh.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
      }
      refs.flyingCans.length = 0;
      for (const b of refs.bananaPeels) {
        refs.scene.remove(b.mesh);
        b.mesh.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
      }
      refs.bananaPeels.length = 0;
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
