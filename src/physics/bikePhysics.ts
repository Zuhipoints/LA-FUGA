import type { CityBuilding, CityWorldData, Point2D, RedBullBonusType, TerrainHazardKind } from '../types/city';
import { CORRIDOR_HALF_WIDTH } from '../three/routeBarriers';
import {
  detectTerrainHazard,
  evalGapJumpOffset,
  findNearestRoad,
  sampleDirtBermInfo,
  sampleRideSurfaceHeight,
  sampleTerrainSlope,
} from '../world/terrainMath';

export interface BikePerformanceMods {
  speedBonus: number;
  climbBonus: number;
  gripBonus: number;
}

export interface BikeInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
  sprint: boolean;
}

export interface BikePhysicsState {
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = -Z
  speed: number; // m/s (forward speed along bike axis)
  velX: number; // world X velocity m/s
  velZ: number; // world Z velocity m/s
  steerAngle: number; // radians
  leanAngle: number; // radians
  pitchAngle: number; // radians
  wheelSpinAngle: number;
  crankAngle: number;
  gear: number; // 1..7
  autoGear: boolean;
  autoGearTimer: number;
  stamina: number; // 0..100
  distanceMeters: number;
  elapsedSeconds: number;
  slopePercent: number;
  cadenceRpm: number;
  onRoad: boolean;
  activeRoadName: string;
  currentCheckpointIndex: number;
  circuitFinished: boolean;
  justHitCheckpoint: boolean;
  justFinishedCircuit: boolean;
  driftIntensity: number; // 0..1
  driftYaw: number; // visual slip angle radians
  washoutMeter: number; // 0..1 instability buildup
  crashTimer: number; // seconds remaining in crash recovery
  crashDirection: number; // -1 or 1
  recoveryGraceTimer: number; // brief grace period after standing back up
  justCrashed: boolean;
  crashReason: string | null;
  elbowSide: -1 | 0 | 1; // -1 = left elbow, 1 = right elbow, 0 = idle
  elbowTimer: number; // remaining seconds of active strike
  elbowCooldown: number; // remaining cooldown seconds before next strike
  hitGraceTimer: number; // brief immunity after receiving a rival elbow hit
  activeBonus: RedBullBonusType | null;
  bonusCharges: number;
  speedBoostTimer: number;
  wideElbowTimer: number;
  jumpHeight: number;
  jumpVel: number;
  spin360Timer: number;
  spin360Angle: number;
  spinTouchCooldown: number;
  npcPickupCooldown: number;
  canThrowSeq: number;
  bananaSeq: number;
  lastBananaX: number;
  lastBananaZ: number;
  activeHazard: TerrainHazardKind | null;
  respawnTarget: { x: number; z: number; heading: number } | null;
}

export const ELBOW_STRIKE_DURATION = 0.42;
export const ELBOW_STRIKE_COOLDOWN = 0.95;
export const SPEED_BOOST_DURATION = 3.0;
export const WIDE_ELBOW_DURATION = 8.0;
export const SPIN_360_DURATION = 2.6;

// 7-speed virtual gear ratios: Gear 1 = high torque hill climb, Gear 7 = top flat/descent speed
const GEAR_MAX_SPEED_MS = [6.2, 8.8, 11.4, 14.0, 16.8, 19.8, 23.0];
const GEAR_TORQUE_FACTOR = [1.85, 1.55, 1.32, 1.12, 0.96, 0.82, 0.68];

function sampleRideSlopeAlongHeading(
  city: CityWorldData,
  x: number,
  z: number,
  heading: number
): number {
  const eps = 1.5;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const hAhead = sampleRideSurfaceHeight(city.elevation, city.roads, x + fx * eps, z + fz * eps);
  const hBehind = sampleRideSurfaceHeight(city.elevation, city.roads, x - fx * eps, z - fz * eps);
  return (hAhead - hBehind) / (2 * eps);
}

export function createInitialBikeState(city: CityWorldData): BikePhysicsState {
  const surfaceY = sampleRideSurfaceHeight(city.elevation, city.roads, city.spawn.x, city.spawn.z);
  const nearest = findNearestRoad(city.spawn.x, city.spawn.z, city.roads);
  const slopeAlongHeading =
    nearest.distance <= (nearest.road?.width ?? 7) * 0.5 + 3.2
      ? sampleRideSlopeAlongHeading(city, city.spawn.x, city.spawn.z, city.spawn.heading)
      : sampleTerrainSlope(city.elevation, city.spawn.x, city.spawn.z, city.spawn.heading)
          .slopeAlongHeading;
  return {
    x: city.spawn.x,
    y: surfaceY,
    z: city.spawn.z,
    heading: city.spawn.heading,
    speed: 0,
    velX: 0,
    velZ: 0,
    steerAngle: 0,
    leanAngle: 0,
    pitchAngle: Math.atan(slopeAlongHeading),
    wheelSpinAngle: 0,
    crankAngle: 0,
    gear: 3,
    autoGear: true,
    autoGearTimer: 0,
    stamina: 100,
    distanceMeters: 0,
    elapsedSeconds: 0,
    slopePercent: slopeAlongHeading * 100,
    cadenceRpm: 0,
    onRoad: nearest.distance < 8,
    activeRoadName: nearest.road?.name || 'Sector Urbano',
    currentCheckpointIndex: 0,
    circuitFinished: false,
    justHitCheckpoint: false,
    justFinishedCircuit: false,
    driftIntensity: 0,
    driftYaw: 0,
    washoutMeter: 0,
    crashTimer: 0,
    crashDirection: 1,
    recoveryGraceTimer: 0,
    justCrashed: false,
    crashReason: null,
    elbowSide: 0,
    elbowTimer: 0,
    elbowCooldown: 0,
    hitGraceTimer: 0,
    activeBonus: null,
    bonusCharges: 0,
    speedBoostTimer: 0,
    wideElbowTimer: 0,
    jumpHeight: 0,
    jumpVel: 0,
    spin360Timer: 0,
    spin360Angle: 0,
    spinTouchCooldown: 0,
    npcPickupCooldown: 0,
    canThrowSeq: 0,
    bananaSeq: 0,
    lastBananaX: 0,
    lastBananaZ: 0,
    activeHazard: null,
    respawnTarget: null,
  };
}

function resolveBuildingCollisions(
  x: number,
  z: number,
  buildings: CityBuilding[],
  bikeRadius = 1.15
): { x: number; z: number; collided: boolean } {
  let outX = x;
  let outZ = z;
  let collided = false;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const dx = outX - b.centerX;
    const dz = outZ - b.centerZ;
    const approxDist = Math.hypot(dx, dz);
    if (approxDist > b.radius + bikeRadius + 1) continue;

    // Precise point-to-polygon edge pushout + inside test
    const poly = b.polygon;
    let inside = false;
    let minEdgeDistSq = Infinity;
    let pushX = outX;
    let pushZ = outZ;

    for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
      const ax = poly[j].x;
      const az = poly[j].z;
      const bx = poly[k].x;
      const bz = poly[k].z;

      if (az > outZ !== bz > outZ && outX < ((bx - ax) * (outZ - az)) / (bz - az + 1e-9) + ax) {
        inside = !inside;
      }

      const abx = bx - ax;
      const abz = bz - az;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-5) continue;
      let t = ((outX - ax) * abx + (outZ - az) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cx = ax + abx * t;
      const cz = az + abz * t;
      const dSq = (outX - cx) * (outX - cx) + (outZ - cz) * (outZ - cz);
      if (dSq < minEdgeDistSq) {
        minEdgeDistSq = dSq;
        pushX = cx;
        pushZ = cz;
      }
    }

    if (inside || minEdgeDistSq < bikeRadius * bikeRadius) {
      collided = true;
      const vx = outX - pushX;
      const vz = outZ - pushZ;
      const len = Math.hypot(vx, vz) || 1;
      if (inside) {
        outX = pushX - (vx / len) * (bikeRadius + 0.15);
        outZ = pushZ - (vz / len) * (bikeRadius + 0.15);
      } else {
        outX = pushX + (vx / len) * (bikeRadius + 0.08);
        outZ = pushZ + (vz / len) * (bikeRadius + 0.08);
      }
    }
  }

  return { x: outX, z: outZ, collided };
}

function constrainToCorridor(
  x: number,
  z: number,
  path: Point2D[],
  maxOffset: number
): { x: number; z: number; hitBarrier: boolean; nx: number; nz: number } {
  let bestDistSq = Infinity;
  let bestX = x;
  let bestZ = z;

  for (let i = 0; i < path.length - 1; i++) {
    const ax = path[i].x;
    const az = path[i].z;
    const bx = path[i + 1].x;
    const bz = path[i + 1].z;
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-4) continue;
    let t = ((x - ax) * abx + (z - az) * abz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = ax + abx * t;
    const pz = az + abz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = px;
      bestZ = pz;
    }
  }

  const dist = Math.sqrt(bestDistSq);
  if (dist > maxOffset && dist > 1e-4) {
    const ratio = maxOffset / dist;
    const nx = (x - bestX) / dist;
    const nz = (z - bestZ) / dist;
    return {
      x: bestX + (x - bestX) * ratio,
      z: bestZ + (z - bestZ) * ratio,
      hitBarrier: true,
      nx,
      nz,
    };
  }
  return { x, z, hitBarrier: false, nx: 0, nz: 0 };
}

function dampAngleTowards(current: number, target: number, factor: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

function triggerCrash(
  state: BikePhysicsState,
  reason: string,
  leanSign: number,
  respawnTarget: { x: number; z: number; heading: number } | null = null
): void {
  state.crashTimer = respawnTarget ? 1.45 : 1.65;
  state.justCrashed = true;
  state.crashReason = reason;
  state.crashDirection = leanSign >= 0 ? 1 : -1;
  state.respawnTarget = respawnTarget;
  state.speed = 0;
  state.velX = 0;
  state.velZ = 0;
  state.cadenceRpm = 0;
  state.driftIntensity = 0;
  state.driftYaw = 0;
  state.washoutMeter = 0;
  state.elbowSide = 0;
  state.elbowTimer = 0;
  state.jumpHeight = 0;
  state.jumpVel = 0;
  state.spin360Timer = 0;
  state.spin360Angle = 0;
  state.activeHazard = null;
}

export function triggerElbowStrike(state: BikePhysicsState, side: -1 | 1): boolean {
  if (state.circuitFinished || state.crashTimer > 0 || state.elbowCooldown > 0) {
    return false;
  }
  state.elbowSide = side;
  state.elbowTimer = ELBOW_STRIKE_DURATION;
  state.elbowCooldown = ELBOW_STRIKE_COOLDOWN;
  return true;
}

export function triggerBikeJump(state: BikePhysicsState): boolean {
  if (
    state.circuitFinished ||
    state.crashTimer > 0 ||
    state.activeBonus !== 'double_jump' ||
    state.bonusCharges <= 0
  ) {
    return false;
  }
  state.jumpVel = 6.9;
  if (state.jumpHeight <= 0.02) {
    state.jumpHeight = 0.04;
  }
  if (state.speed > 1.5) {
    const fx = -Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    state.velX += fx * 1.3;
    state.velZ += fz * 1.3;
    state.speed += 1.3;
  }
  state.bonusCharges -= 1;
  if (state.bonusCharges <= 0) {
    state.bonusCharges = 0;
    state.activeBonus = null;
  }
  return true;
}

export function triggerBananaSpin(state: BikePhysicsState): boolean {
  if (
    state.circuitFinished ||
    state.crashTimer > 0 ||
    state.recoveryGraceTimer > 0 ||
    state.jumpHeight > 0.45
  ) {
    return false;
  }
  state.spin360Timer = SPIN_360_DURATION;
  state.washoutMeter = 0;
  state.velX *= 0.82;
  state.velZ *= 0.82;
  state.speed *= 0.82;
  return true;
}

export function applySpinTouchSlow(
  state: BikePhysicsState,
  spinnerX: number,
  spinnerZ: number
): boolean {
  if (
    state.circuitFinished ||
    state.crashTimer > 0 ||
    state.jumpHeight > 0.45 ||
    state.spinTouchCooldown > 0
  ) {
    return false;
  }
  state.spinTouchCooldown = 0.95;
  const dx = state.x - spinnerX;
  const dz = state.z - spinnerZ;
  const len = Math.hypot(dx, dz) || 1;
  state.velX = state.velX * 0.42 + (dx / len) * 1.6;
  state.velZ = state.velZ * 0.42 + (dz / len) * 1.6;
  state.speed *= 0.42;
  return true;
}

export function applyRedBullCanHit(
  state: BikePhysicsState,
  canX: number,
  canZ: number
): boolean {
  if (
    state.circuitFinished ||
    state.crashTimer > 0 ||
    state.recoveryGraceTimer > 0 ||
    state.hitGraceTimer > 0 ||
    state.jumpHeight > 0.45
  ) {
    return false;
  }
  state.hitGraceTimer = 1.35;
  const dx = state.x - canX;
  const dz = state.z - canZ;
  const len = Math.hypot(dx, dz) || 1;
  triggerCrash(state, '¡Impacto de lata Red Bull!', 1);
  state.x += (dx / len) * 0.35;
  state.z += (dz / len) * 0.35;
  return true;
}

export function applyOpponentElbowHit(
  state: BikePhysicsState,
  attackerX: number,
  attackerZ: number,
  attackerSpeed: number,
  elbowSide: -1 | 1,
  isWidePowerup = false
): 'crashed' | 'slowed' | 'ignored' {
  if (
    state.circuitFinished ||
    state.crashTimer > 0 ||
    state.recoveryGraceTimer > 0 ||
    state.hitGraceTimer > 0 ||
    state.jumpHeight > 0.45
  ) {
    return 'ignored';
  }
  state.hitGraceTimer = 1.45;
  const dx = state.x - attackerX;
  const dz = state.z - attackerZ;
  const len = Math.hypot(dx, dz) || 1;
  const pushX = dx / len;
  const pushZ = dz / len;

  const totalSpeed = Math.hypot(state.velX, state.velZ);
  if (isWidePowerup || totalSpeed > 9.5 || Math.abs(attackerSpeed) > 11.5) {
    triggerCrash(
      state,
      isWidePowerup ? '¡Super Codazo Red Bull!' : '¡Codazo lateral de rival!',
      elbowSide
    );
    state.x += pushX * 0.55;
    state.z += pushZ * 0.55;
    return 'crashed';
  }

  state.velX = state.velX * 0.52 + pushX * 3.8;
  state.velZ = state.velZ * 0.52 + pushZ * 3.8;
  state.speed *= 0.52;
  state.driftIntensity = Math.max(state.driftIntensity, 0.72);
  state.washoutMeter = Math.min(0.85, state.washoutMeter + 0.48);
  state.leanAngle = Math.max(-0.54, Math.min(0.54, state.leanAngle + elbowSide * 0.34));
  return 'slowed';
}

export function stepBikePhysics(
  state: BikePhysicsState,
  input: BikeInputState,
  city: CityWorldData,
  dtRaw: number,
  isCircuitActive: boolean,
  mods: BikePerformanceMods = { speedBonus: 1, climbBonus: 1, gripBonus: 1 }
): void {
  const dt = Math.min(dtRaw, 0.05);
  state.justHitCheckpoint = false;
  state.justFinishedCircuit = false;
  state.justCrashed = false;

  if (state.circuitFinished) {
    // Race completed: lock player input and bring bike cleanly to a stop
    state.activeHazard = null;
    state.cadenceRpm = 0;
    state.driftIntensity = 0;
    state.driftYaw += (0 - state.driftYaw) * Math.min(1, dt * 10);
    state.steerAngle += (0 - state.steerAngle) * Math.min(1, dt * 10);
    state.leanAngle += (0 - state.leanAngle) * Math.min(1, dt * 10);
    if (Math.abs(state.speed) > 0.25) {
      state.speed -= Math.sign(state.speed) * Math.min(Math.abs(state.speed), 18 * dt);
      const fx = -Math.sin(state.heading);
      const fz = -Math.cos(state.heading);
      state.velX = fx * state.speed;
      state.velZ = fz * state.speed;
      state.x += state.velX * dt;
      state.z += state.velZ * dt;
      state.y = sampleRideSurfaceHeight(city.elevation, city.roads, state.x, state.z);
      state.wheelSpinAngle += (state.speed * dt) / 0.36;
    } else {
      state.speed = 0;
      state.velX = 0;
      state.velZ = 0;
    }
    return;
  }

  if (state.distanceMeters > 2 || input.forward || state.crashTimer > 0) {
    state.elapsedSeconds += dt;
  }

  if (state.recoveryGraceTimer > 0) {
    state.recoveryGraceTimer = Math.max(0, state.recoveryGraceTimer - dt);
  }
  if (state.hitGraceTimer > 0) {
    state.hitGraceTimer = Math.max(0, state.hitGraceTimer - dt);
  }
  if (state.spinTouchCooldown > 0) {
    state.spinTouchCooldown = Math.max(0, state.spinTouchCooldown - dt);
  }
  if (state.npcPickupCooldown > 0) {
    state.npcPickupCooldown = Math.max(0, state.npcPickupCooldown - dt);
  }
  if (state.autoGearTimer > 0) {
    state.autoGearTimer = Math.max(0, state.autoGearTimer - dt);
  }
  if (state.speedBoostTimer > 0) {
    state.speedBoostTimer = Math.max(0, state.speedBoostTimer - dt);
    if (state.speedBoostTimer <= 0 && state.activeBonus === 'speed_boost') {
      state.activeBonus = null;
    }
  }
  if (state.wideElbowTimer > 0) {
    state.wideElbowTimer = Math.max(0, state.wideElbowTimer - dt);
    if (state.wideElbowTimer <= 0 && state.activeBonus === 'wide_elbow') {
      state.activeBonus = null;
    }
  }
  if (state.spin360Timer > 0) {
    state.spin360Timer = Math.max(0, state.spin360Timer - dt);
    state.spin360Angle += dt * Math.PI * 4.5;
    if (state.spin360Timer <= 0) {
      state.spin360Angle = 0;
    }
  }
  const prevWorldY = state.y + state.jumpHeight;
  const wasGrounded = state.jumpHeight <= 0.08;
  const prevJumpEval = evalGapJumpOffset(city.jumpZones, state.x, state.z, false);

  if (state.elbowCooldown > 0) {
    state.elbowCooldown = Math.max(0, state.elbowCooldown - dt);
  }
  if (state.elbowTimer > 0) {
    state.elbowTimer = Math.max(0, state.elbowTimer - dt);
    if (state.elbowTimer <= 0) {
      state.elbowSide = 0;
    }
  }

  // Handle active Crash / Fall Recovery (supports pre-jump -12m respawn target on gap pit falls)
  if (state.crashTimer > 0) {
    state.crashTimer = Math.max(0, state.crashTimer - dt);
    state.speed = 0;
    state.velX = 0;
    state.velZ = 0;
    state.cadenceRpm = 0;
    state.driftIntensity = 0;
    state.driftYaw += (0 - state.driftYaw) * Math.min(1, dt * 10);

    if (state.crashTimer > 0.72) {
      // Tipped onto side after skidding out or dropping into pit
      const fallLean = state.crashDirection * 1.12;
      state.leanAngle += (fallLean - state.leanAngle) * Math.min(1, dt * 13);
      state.steerAngle += (state.crashDirection * 0.45 - state.steerAngle) * Math.min(1, dt * 10);
    } else {
      // Rider stands the bike back up aligned safely toward respawn point or road centerline
      state.leanAngle += (0 - state.leanAngle) * Math.min(1, dt * 8);
      state.steerAngle += (0 - state.steerAngle) * Math.min(1, dt * 8);
      if (state.respawnTarget) {
        const snapRate = Math.min(1, dt * 7.2);
        state.x += (state.respawnTarget.x - state.x) * snapRate;
        state.z += (state.respawnTarget.z - state.z) * snapRate;
        state.heading = dampAngleTowards(state.heading, state.respawnTarget.heading, Math.min(1, dt * 8));
      } else {
        const nearest = findNearestRoad(state.x, state.z, city.roads);
        if (nearest.road) {
          state.x += (nearest.point.x - state.x) * Math.min(1, dt * 3.8);
          state.z += (nearest.point.z - state.z) * Math.min(1, dt * 3.8);
          state.heading = dampAngleTowards(state.heading, nearest.heading, Math.min(1, dt * 6));
        }
      }
    }

    state.y = sampleRideSurfaceHeight(city.elevation, city.roads, state.x, state.z);
    if (state.crashTimer <= 0) {
      if (state.respawnTarget) {
        state.x = state.respawnTarget.x;
        state.z = state.respawnTarget.z;
        state.heading = state.respawnTarget.heading;
        state.y = sampleRideSurfaceHeight(city.elevation, city.roads, state.x, state.z);
        state.respawnTarget = null;
      }
      state.crashReason = null;
      state.recoveryGraceTimer = 1.05;
    }
    return;
  }

  // Road / terrain slope along heading (uses leveled track surface on-corridor)
  const nearestRoad = findNearestRoad(state.x, state.z, city.roads);
  const roadHalfW = (nearestRoad.road?.width ?? 7) * 0.5 + 1.8;
  state.onRoad = nearestRoad.distance <= roadHalfW;
  const slopeAlongHeading =
    nearestRoad.distance <= roadHalfW + 1.8
      ? sampleRideSlopeAlongHeading(city, state.x, state.z, state.heading)
      : sampleTerrainSlope(city.elevation, state.x, state.z, state.heading).slopeAlongHeading;
  const isDirtTrail = state.onRoad && nearestRoad.road?.kind === 'dirt';
  if (nearestRoad.road?.name) {
    state.activeRoadName = nearestRoad.road.name;
  } else if (state.onRoad) {
    state.activeRoadName = 'Vía Urbana';
  } else {
    state.activeRoadName = 'Borde de Ruta';
  }

  // Slope angle
  const slopeSin = slopeAlongHeading / Math.sqrt(1 + slopeAlongHeading * slopeAlongHeading);
  state.slopePercent = state.slopePercent + (slopeAlongHeading * 100 - state.slopePercent) * Math.min(1, dt * 8);

  // Stamina & Sprint (Speed Boost bonus keeps stamina full)
  const isSpeedBoosted = state.speedBoostTimer > 0;
  const canSprint = (input.sprint || isSpeedBoosted) && input.forward && (state.stamina > 3 || isSpeedBoosted);
  if (isSpeedBoosted) {
    state.stamina = 100;
  } else if (canSprint) {
    state.stamina = Math.max(0, state.stamina - dt * 22);
  } else {
    state.stamina = Math.min(100, state.stamina + dt * (input.forward ? 8 : 16));
  }

  // Decompose current world momentum onto bike forward & lateral axes
  const prevFx = -Math.sin(state.heading);
  const prevFz = -Math.cos(state.heading);
  const prevRx = Math.cos(state.heading);
  const prevRz = -Math.sin(state.heading);
  let forwardVel = state.velX * prevFx + state.velZ * prevFz;
  const prevLatVel = state.velX * prevRx + state.velZ * prevRz;

  // Fallback alignment if speed was set directly
  if (Math.abs(forwardVel) < 0.01 && Math.abs(prevLatVel) < 0.01 && Math.abs(state.speed) > 0.01) {
    forwardVel = state.speed;
  }

  // Automatic Gear Shifting (available on all platforms when autoGear is enabled)
  if (state.autoGear && state.autoGearTimer <= 0 && state.crashTimer <= 0) {
    const curMax = GEAR_MAX_SPEED_MS[state.gear - 1] * mods.speedBonus;
    const prevMax = state.gear > 1 ? GEAR_MAX_SPEED_MS[state.gear - 2] * mods.speedBonus : 0;
    if (slopeAlongHeading > 0.075 && forwardVel < curMax * 0.72 && state.gear > 1) {
      state.gear -= 1;
      state.autoGearTimer = 0.55;
    } else if (
      state.gear < 7 &&
      forwardVel > curMax * 0.87 &&
      (input.forward || slopeAlongHeading < -0.025)
    ) {
      state.gear += 1;
      state.autoGearTimer = 0.52;
    } else if (state.gear > 1 && forwardVel < prevMax * 0.7) {
      state.gear -= 1;
      state.autoGearTimer = 0.55;
    }
  }

  // Longitudinal forces along bike axis
  const gearIdx = Math.max(0, Math.min(GEAR_MAX_SPEED_MS.length - 1, state.gear - 1));
  const boostMult = isSpeedBoosted ? 1.48 : 1.0;
  const gearMax =
    GEAR_MAX_SPEED_MS[gearIdx] * mods.speedBonus * (canSprint ? 1.24 : 1.0) * boostMult;
  const gearTorque = GEAR_TORQUE_FACTOR[gearIdx] * mods.climbBonus;

  const activeHazard = detectTerrainHazard(state.x, state.z, state.jumpHeight, city.hazards);
  state.activeHazard = activeHazard;
  const bermInfo = sampleDirtBermInfo(city.elevation, city.roads, state.x, state.z);

  let accel = 0;
  if (input.forward && wasGrounded) {
    const speedRatio = Math.max(0, forwardVel / gearMax);
    const pedalCurve = Math.max(0.08, 1 - speedRatio * 0.86);
    const basePower = isSpeedBoosted ? 16.5 : canSprint ? 14.0 : 9.2;
    const hazardPowerMult =
      activeHazard === 'water' ? 0.56 : activeHazard === 'stones' ? 0.68 : 1.0;
    accel += basePower * gearTorque * pedalCurve * hazardPowerMult;
  }

  if (input.brake && wasGrounded) {
    if (forwardVel > 0.4) {
      accel -= 19.5 * mods.gripBonus;
    } else if (forwardVel < -0.4) {
      accel += 14.0;
    } else {
      forwardVel = 0;
    }
  } else if (input.backward && wasGrounded) {
    if (forwardVel > 0.3) {
      accel -= 14.5;
    } else {
      if (forwardVel > -3.2) accel -= 4.2;
    }
  }

  // Gravity component from real hill slope (zero slope pull when flying in air)
  const gravityAccel = wasGrounded ? -9.81 * slopeSin * 1.1 : 0;
  accel += gravityAccel;

  // Aerodynamic drag, rolling resistance & water/stone hazard slowdown
  const baseRoll =
    activeHazard === 'water'
      ? 2.65
      : activeHazard === 'stones'
      ? 2.05
      : !state.onRoad
      ? 0.74
      : isDirtTrail
      ? 0.36 / mods.gripBonus
      : 0.22;
  const hazardHydroDrag =
    activeHazard === 'water'
      ? 0.145 * forwardVel * Math.abs(forwardVel)
      : activeHazard === 'stones'
      ? 0.085 * forwardVel * Math.abs(forwardVel)
      : 0;
  const aeroDrag = 0.0115 * forwardVel * Math.abs(forwardVel) + hazardHydroDrag;
  const rollingDrag = forwardVel !== 0 ? Math.sign(forwardVel) * baseRoll : 0;

  if (!input.forward && !input.backward && !input.brake && Math.abs(forwardVel) < 0.25 && Math.abs(gravityAccel) < 0.35 && Math.abs(prevLatVel) < 0.25) {
    forwardVel *= Math.max(0, 1 - dt * 6);
    if (Math.abs(forwardVel) < 0.05) forwardVel = 0;
  } else {
    forwardVel += (accel - aeroDrag - rollingDrag) * dt;
  }

  // Soft ceiling inside water puddles & stone paths so riders genuinely slow down
  if (activeHazard === 'water' && forwardVel > 9.4 * mods.speedBonus) {
    forwardVel = Math.max(9.4 * mods.speedBonus, forwardVel - dt * 11.5);
  } else if (activeHazard === 'stones' && forwardVel > 10.8 * mods.speedBonus) {
    forwardVel = Math.max(10.8 * mods.speedBonus, forwardVel - dt * 8.5);
  }

  forwardVel = Math.max(-3.6, Math.min((isSpeedBoosted ? 38.0 : 29.0) * mods.speedBonus, forwardVel));

  // Steering & Cornering Load
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const absForward = Math.abs(forwardVel);
  const maxSteer = 0.56 / (1 + absForward * 0.075);
  const targetSteer = steerInput * maxSteer;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, dt * 11);

  const isRearSkidBrake = wasGrounded && input.brake && Math.abs(steerInput) > 0 && forwardVel > 6.2;
  if (absForward > 0.15) {
    const turnSign = forwardVel >= 0 ? 1 : -1;
    // Braking into a turn lets the rear pivot faster; airborne steering authority drops cleanly
    const skidTurnBoost = isRearSkidBrake ? 1.22 : 1.0;
    const airSteerMult = wasGrounded ? 1.0 : 0.22;
    const bermTurnBoost = wasGrounded && bermInfo.onBerm ? 1.14 : 1.0;
    const angularVel =
      state.steerAngle *
      Math.min(absForward, 15.5) *
      0.29 *
      mods.gripBonus *
      skidTurnBoost *
      airSteerMult *
      bermTurnBoost *
      turnSign;
    state.heading += angularVel * dt;
    if (wasGrounded && activeHazard === 'stones' && absForward > 2.5) {
      state.heading += Math.sin(state.elapsedSeconds * 31) * 0.032 * dt;
    }
  }

  // Project pre-turn world velocity onto NEW heading to naturally create centrifugal lateral slip!
  const newFx = -Math.sin(state.heading);
  const newFz = -Math.cos(state.heading);
  const newRx = Math.cos(state.heading);
  const newRz = -Math.sin(state.heading);

  const carriedWorldX = prevFx * forwardVel + prevRx * prevLatVel;
  const carriedWorldZ = prevFz * forwardVel + prevRz * prevLatVel;

  let newFwd = carriedWorldX * newFx + carriedWorldZ * newFz;
  let newLat = carriedWorldX * newRx + carriedWorldZ * newRz;

  // Concave hollow berm centripetal support force pushing inward toward the bowl apex
  if (wasGrounded && bermInfo.onBerm && Math.abs(bermInfo.bankSlope) > 0.035) {
    const bermPull = -bermInfo.bankSlope * 9.8;
    const pullX = bermInfo.roadNormalX * bermPull * dt;
    const pullZ = bermInfo.roadNormalZ * bermPull * dt;
    newFwd += pullX * newFx + pullZ * newFz;
    newLat += pullX * newRx + pullZ * newRz;
  }

  // Tire Lateral Grip Limit (concave berms multiply effective lateral catch so riders carve curves fast!)
  const hazardGripMult =
    activeHazard === 'water' ? 0.72 : activeHazard === 'stones' ? 0.78 : 1.0;
  const bermGripBonus =
    wasGrounded && bermInfo.onBerm
      ? 1 + Math.min(0.68, Math.abs(bermInfo.bankSlope) * 1.35 + Math.abs(bermInfo.bankSigned) * 0.22)
      : 1.0;
  const surfaceGripBase =
    (!state.onRoad ? 6.6 : isDirtTrail ? 9.2 : 13.4) * hazardGripMult * bermGripBonus;
  const brakeGripFactor = isRearSkidBrake ? 0.62 : input.brake ? 0.8 : 1.0;
  const maxLatAccel = wasGrounded ? surfaceGripBase * mods.gripBonus * brakeGripFactor : 1.8;

  const maxLatChange = maxLatAccel * dt;
  const absLat = Math.abs(newLat);
  let excessSlip = 0;

  if (absLat <= maxLatChange) {
    newLat = 0;
  } else {
    excessSlip = absLat - maxLatChange;
    newLat -= Math.sign(newLat) * maxLatChange;
  }

  // Slight scrub of forward speed during heavy sideways drift
  if (wasGrounded && absLat > 1.2) {
    const scrub = Math.min(0.45, (absLat / Math.max(4, absForward)) * 0.25) * dt * 4.5;
    newFwd *= Math.max(0.75, 1 - scrub);
  }

  state.velX = newFx * newFwd + newRx * newLat;
  state.velZ = newFz * newFwd + newRz * newLat;
  state.speed = newFwd;

  // Drift & Washout Instability calculation
  const totalSpeed = Math.hypot(state.velX, state.velZ);
  const slipRatio = totalSpeed > 3.5 ? Math.min(1, Math.abs(newLat) / Math.max(3.5, totalSpeed * 0.42)) : 0;
  const overloadFactor = excessSlip > 0.02 ? Math.min(1, excessSlip / 1.8) : 0;
  const rawDrift = !wasGrounded
    ? 0
    : isRearSkidBrake
    ? Math.max(slipRatio, 0.55)
    : Math.max(slipRatio, overloadFactor * 0.85);
  state.driftIntensity += (rawDrift - state.driftIntensity) * Math.min(1, dt * 10);

  // Visual yaw kick of rear tire during drift (rear swings toward direction of lateral slide)
  const targetDriftYaw =
    wasGrounded && totalSpeed > 3.5
      ? Math.max(-0.46, Math.min(0.46, Math.atan2(newLat, Math.max(4, newFwd)) * 1.15))
      : 0;
  state.driftYaw += (targetDriftYaw - state.driftYaw) * Math.min(1, dt * 10);

  // Natural bike lean into corner + bank tilt matching concave berm normal
  const bankRollVisual = wasGrounded && bermInfo.onBerm ? Math.max(-0.24, Math.min(0.24, bermInfo.bankSlope * 0.28)) : 0;
  const targetLean = Math.max(
    -0.62,
    Math.min(0.62, state.steerAngle * Math.min(absForward, 16) * 0.14 + state.driftYaw * 0.24 + bankRollVisual)
  );
  state.leanAngle += (targetLean - state.leanAngle) * Math.min(1, dt * 9);

  // Build up washout instability when screaming into a tight flat turn way too fast (reduced on banked berms)
  const overspeedTurn =
    state.jumpHeight <= 0.25 &&
    state.spin360Timer <= 0 &&
    totalSpeed > (bermInfo.onBerm ? 15.8 : 13.5) &&
    Math.abs(steerInput) > 0 &&
    !input.brake &&
    state.driftIntensity > 0.72 &&
    state.recoveryGraceTimer <= 0;

  if (overspeedTurn) {
    const buildupRate = ((totalSpeed - 12.0) * (bermInfo.onBerm ? 0.09 : 0.16)) / mods.gripBonus;
    state.washoutMeter = Math.min(1, state.washoutMeter + buildupRate * dt);
  } else {
    state.washoutMeter = Math.max(0, state.washoutMeter - dt * (input.brake ? 1.55 : 0.95));
  }

  if (state.washoutMeter >= 1.0) {
    triggerCrash(state, '¡Derrape sin control en curva!', state.leanAngle || steerInput || 1);
    return;
  }

  // Advance position using true 2D momentum vector (velX, velZ)
  const nextX = state.x + state.velX * dt;
  const nextZ = state.z + state.velZ * dt;

  // Building sliding collision
  const col = resolveBuildingCollisions(nextX, nextZ, city.buildings, 1.15);
  if (col.collided) {
    if (totalSpeed > 6.8 && state.recoveryGraceTimer <= 0) {
      state.x = col.x;
      state.z = col.z;
      triggerCrash(state, '¡Choque frontal! Frena antes del obstáculo', state.leanAngle || 1);
      return;
    }
    state.velX *= 0.65;
    state.velZ *= 0.65;
    state.speed *= 0.65;
  }
  state.x = col.x;
  state.z = col.z;

  // Enclosed Barrier Containment with normal-impact crash check for miscalculated turns
  if (city.circuitPath && city.circuitPath.length >= 2) {
    const fenced = constrainToCorridor(state.x, state.z, city.circuitPath, CORRIDOR_HALF_WIDTH - 0.85);
    if (fenced.hitBarrier) {
      state.x = fenced.x;
      state.z = fenced.z;
      const normalImpactSpeed = Math.abs(state.velX * fenced.nx + state.velZ * fenced.nz);
      // Crash only on hard angled impact into barrier (not gentle wall grazing)
      if (normalImpactSpeed > 5.8 && totalSpeed > 8.5 && state.recoveryGraceTimer <= 0) {
        triggerCrash(
          state,
          '¡Choque en curva! Reduce velocidad con Freno',
          state.leanAngle || -fenced.nx || 1
        );
        return;
      }
      // Remove outward normal component & gently deflect inward so bike slides cleanly off the barrier instead of sticking
      const vDotN = state.velX * fenced.nx + state.velZ * fenced.nz;
      if (vDotN > 0) {
        state.velX -= fenced.nx * vDotN * 1.18;
        state.velZ -= fenced.nz * vDotN * 1.18;
      }
      // Subtle inward heading redirect when pressing against outer barrier so rider recovers smoothly
      const fwdDotN = newFx * fenced.nx + newFz * fenced.nz;
      if (fwdDotN > 0.04) {
        const inwardCross = newFx * -fenced.nz - newFz * -fenced.nx;
        state.heading -= Math.sign(inwardCross || 1) * Math.min(0.18, fwdDotN * 0.45) * dt * 8.0;
      }
      state.velX *= 0.965;
      state.velZ *= 0.965;
      state.speed = state.velX * newFx + state.velZ * newFz;
    }
  } else {
    // On other cities without explicit circuitPath, constrain within road corridor
    const roadCheck = findNearestRoad(state.x, state.z, city.roads);
    const maxRoadOffset = (roadCheck.road?.width ?? 8) * 0.5 + 1.8;
    if (roadCheck.road && roadCheck.distance > maxRoadOffset && roadCheck.distance > 1e-4) {
      const ratio = maxRoadOffset / roadCheck.distance;
      state.x = roadCheck.point.x + (state.x - roadCheck.point.x) * ratio;
      state.z = roadCheck.point.z + (state.z - roadCheck.point.z) * ratio;
      state.velX *= 0.84;
      state.velZ *= 0.84;
      state.speed *= 0.84;
    }
  }

  // Soft perimeter keep-in-bounds
  const bound = city.worldRadius - 12;
  const distFromCenter = Math.hypot(state.x, state.z);
  if (distFromCenter > bound) {
    const scale = bound / distFromCenter;
    state.x *= scale;
    state.z *= scale;
    state.velX *= 0.82;
    state.velZ *= 0.82;
    state.speed *= 0.82;
  }

  // Update vertical flight, ballistic kicker launch, pit fall crash (-12m respawn) & smooth ground pitch
  const newSurfaceY = sampleRideSurfaceHeight(city.elevation, city.roads, state.x, state.z);
  const postJumpEval = evalGapJumpOffset(city.jumpZones, state.x, state.z, false);

  if (!wasGrounded || state.jumpVel > 0.08) {
    const nextWorldY = prevWorldY + state.jumpVel * dt;
    state.jumpVel -= 15.2 * dt;

    // Check if rider fell into the elevated jump gap pit OR clipped the landing lip wall short
    if (postJumpEval.activeJump && postJumpEval.inPitVoid) {
      const jmp = postJumpEval.activeJump;
      const baseDeckY = newSurfaceY - postJumpEval.deltaY;
      const landingLipWorldY = baseDeckY + jmp.landingHeight;
      if (nextWorldY < landingLipWorldY - 0.45 || nextWorldY <= newSurfaceY + 0.16) {
        triggerCrash(
          state,
          '¡Faltó velocidad en el salto! Respawn 12m atrás para tomar vuelo',
          state.leanAngle || 1,
          { x: jmp.respawnX, z: jmp.respawnZ, heading: jmp.respawnHeading }
        );
        return;
      }
    }

    if (nextWorldY <= newSurfaceY && state.jumpVel <= 0) {
      state.y = newSurfaceY;
      state.jumpHeight = 0;
      state.jumpVel = 0;
    } else {
      state.y = newSurfaceY;
      state.jumpHeight = Math.max(0, nextWorldY - newSurfaceY);
    }
  } else if (
    (prevJumpEval.inKicker && postJumpEval.inPitVoid && forwardVel > 3.0) ||
    (newSurfaceY < prevWorldY - 0.35 && forwardVel > 6.5)
  ) {
    // Ballistic launch off the elevated ramp lip!
    const kickerSlope = Math.max(0.28, prevJumpEval.kickerSlope || 0.354);
    const launchVy = prevJumpEval.inKicker
      ? Math.max(2.4, forwardVel * kickerSlope * 1.12)
      : Math.max(0.6, forwardVel * -0.05);
    const nextWorldY = prevWorldY + launchVy * dt;
    state.jumpVel = launchVy - 15.2 * dt;
    state.y = newSurfaceY;
    state.jumpHeight = Math.max(0.09, nextWorldY - newSurfaceY);
  } else {
    state.y = newSurfaceY;
    state.jumpHeight = 0;
    state.jumpVel = 0;
    // If rider somehow creeped slowly into a pit void on the ground, trigger -12m respawn
    if (postJumpEval.activeJump && postJumpEval.inPitVoid && state.recoveryGraceTimer <= 0) {
      const jmp = postJumpEval.activeJump;
      triggerCrash(
        state,
        '¡Caíste en el hueco del salto! Respawn 12m atrás',
        state.leanAngle || 1,
        { x: jmp.respawnX, z: jmp.respawnZ, heading: jmp.respawnHeading }
      );
      return;
    }
  }

  if (state.jumpHeight > 0.12) {
    const airPitch = Math.max(-0.36, Math.min(0.42, Math.atan2(state.jumpVel, Math.max(4.5, absForward))));
    state.pitchAngle += (airPitch - state.pitchAngle) * Math.min(1, dt * 8.5);
  } else {
    const updatedNearest = findNearestRoad(state.x, state.z, city.roads);
    const updatedSlope =
      updatedNearest.distance <= (updatedNearest.road?.width ?? 7) * 0.5 + 3.2
        ? sampleRideSlopeAlongHeading(city, state.x, state.z, state.heading)
        : sampleTerrainSlope(city.elevation, state.x, state.z, state.heading).slopeAlongHeading;
    const targetPitch = Math.max(-0.42, Math.min(0.42, Math.atan(updatedSlope)));
    state.pitchAngle += (targetPitch - state.pitchAngle) * Math.min(1, dt * 7.5);
  }

  // Wheel & Crank animation
  const wheelRadius = 0.36;
  const deltaDist = state.speed * dt;
  state.distanceMeters += Math.hypot(state.velX * dt, state.velZ * dt);
  state.wheelSpinAngle += deltaDist / wheelRadius;

  if (input.forward && state.speed >= 0) {
    const cadence = Math.min(115, Math.max(35, (absForward / gearMax) * 95 + 24));
    state.cadenceRpm = Math.round(cadence);
    state.crankAngle += (cadence / 60) * Math.PI * 2 * dt;
  } else {
    state.cadenceRpm = 0;
  }

  // Checkpoint progression in Circuit mode
  if (isCircuitActive && !state.circuitFinished && city.checkpoints.length > 0) {
    const cp = city.checkpoints[state.currentCheckpointIndex];
    const isFinalGate = state.currentCheckpointIndex + 1 >= city.checkpoints.length;
    if (cp && Math.hypot(state.x - cp.x, state.z - cp.z) < (isFinalGate ? 10.5 : 9.5)) {
      if (isFinalGate) {
        state.circuitFinished = true;
        state.justFinishedCircuit = true;
      } else {
        state.currentCheckpointIndex += 1;
        state.justHitCheckpoint = true;
      }
    }
  }
}

export interface BikeCollisionResult {
  collided: boolean;
  impactX: number;
  impactY: number;
  impactZ: number;
  relativeSpeed: number;
}

/**
 * Resolves physical bike-to-bike side/front bumps (with optional kinematic mode when rival is remote-synced).
 */
export function resolveBikeToBikeCollision(
  stateA: BikePhysicsState,
  stateB: {
    x: number;
    y: number;
    z: number;
    velX: number;
    velZ: number;
    jumpHeight?: number;
    leanAngle?: number;
    driftIntensity?: number;
    speed?: number;
    heading?: number;
  },
  bIsDynamic = true
): BikeCollisionResult {
  const minDist = 1.38;
  const dx = stateA.x - stateB.x;
  const dz = stateA.z - stateB.z;
  const distSq = dx * dx + dz * dz;
  const jumpDiff = Math.abs((stateA.jumpHeight ?? 0) - (stateB.jumpHeight ?? 0));

  if (distSq >= minDist * minDist || jumpDiff > 0.78) {
    return { collided: false, impactX: 0, impactY: 0, impactZ: 0, relativeSpeed: 0 };
  }

  const dist = Math.sqrt(distSq) || 0.01;
  const nx = dx / dist;
  const nz = dz / dist;
  const overlap = minDist - dist;

  if (bIsDynamic) {
    stateA.x += nx * overlap * 0.52;
    stateA.z += nz * overlap * 0.52;
    stateB.x -= nx * overlap * 0.52;
    stateB.z -= nz * overlap * 0.52;
  } else {
    stateA.x += nx * overlap * 0.95;
    stateA.z += nz * overlap * 0.95;
  }

  const relVx = stateA.velX - stateB.velX;
  const relVz = stateA.velZ - stateB.velZ;
  const relNormalVel = relVx * nx + relVz * nz;
  const relativeSpeed = Math.hypot(relVx, relVz);

  if (relNormalVel < 0) {
    const restitution = 0.55;
    const impulse = -(1 + restitution) * relNormalVel * (bIsDynamic ? 0.5 : 0.85);
    stateA.velX += nx * impulse;
    stateA.velZ += nz * impulse;
    if (bIsDynamic) {
      stateB.velX -= nx * impulse;
      stateB.velZ -= nz * impulse;
    }
  } else {
    // Gentle separation push when riding pressed side-by-side
    stateA.velX += nx * 1.1;
    stateA.velZ += nz * 1.1;
    if (bIsDynamic) {
      stateB.velX -= nx * 1.1;
      stateB.velZ -= nz * 1.1;
    }
  }

  const fxA = -Math.sin(stateA.heading);
  const fzA = -Math.cos(stateA.heading);
  stateA.speed = stateA.velX * fxA + stateA.velZ * fzA;
  stateA.driftIntensity = Math.max(stateA.driftIntensity, 0.36);

  if (bIsDynamic && stateB.heading !== undefined) {
    const fxB = -Math.sin(stateB.heading);
    const fzB = -Math.cos(stateB.heading);
    stateB.speed = stateB.velX * fxB + stateB.velZ * fzB;
    if (stateB.driftIntensity !== undefined) {
      stateB.driftIntensity = Math.max(stateB.driftIntensity, 0.36);
    }
  }

  return {
    collided: true,
    impactX: (stateA.x + stateB.x) * 0.5,
    impactY: Math.max(stateA.y, stateB.y) + 0.68,
    impactZ: (stateA.z + stateB.z) * 0.5,
    relativeSpeed: Math.max(relativeSpeed, 1.5),
  };
}

export interface PracticeBotDecision {
  input: BikeInputState;
  elbowSide: -1 | 0 | 1;
  useBonus: boolean;
}

/**
 * 8/10 skill Solo Practice rival AI:
 * Follows circuit racing line with corner lookahead braking, banana avoidance,
 * Red Bull NPC pickup line attraction, tactical elbows, and smart bonus usage.
 */
export function computePracticeBotDecision(params: {
  bot: BikePhysicsState;
  player: BikePhysicsState;
  city: CityWorldData;
  isCircuit: boolean;
  elapsed: number;
  npcPos: Point2D | null;
  bananas: Array<{ x: number; z: number }>;
}): PracticeBotDecision {
  const { bot, player, city, isCircuit, elapsed, npcPos, bananas } = params;

  if (bot.circuitFinished || bot.crashTimer > 0) {
    return {
      input: { forward: false, backward: false, left: false, right: false, brake: bot.circuitFinished, sprint: false },
      elbowSide: 0,
      useBonus: false,
    };
  }

  const path = city.circuitPath && city.circuitPath.length >= 4 ? city.circuitPath : null;
  let targetX = bot.x - Math.sin(bot.heading) * 18;
  let targetZ = bot.z - Math.cos(bot.heading) * 18;
  let upcomingCornerSeverity = 0;

  if (path) {
    // Find nearest point on circuitPath so bot always aims cleanly ~16m ahead along racing line
    let bestSeg = 0;
    let bestT = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((bot.x - a.x) * abx + (bot.z - a.z) * abz) / lenSq));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dSq = (bot.x - px) ** 2 + (bot.z - pz) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSeg = i;
        bestT = t;
      }
    }

    const advanceAlongPath = (meters: number): Point2D => {
      let idx = bestSeg;
      let segT = bestT;
      let remaining = meters;
      const maxSteps = path.length * 2;
      for (let step = 0; step < maxSteps && remaining > 0; step++) {
        const a = path[idx];
        const b = path[idx + 1];
        if (!a || !b) break;
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        const remOnSeg = segLen * (1 - segT);
        if (remaining <= remOnSeg || segLen < 1e-3) {
          const finalT = segLen > 1e-3 ? segT + remaining / segLen : 1;
          return {
            x: a.x + (b.x - a.x) * Math.min(1, finalT),
            z: a.z + (b.z - a.z) * Math.min(1, finalT),
          };
        }
        remaining -= remOnSeg;
        idx += 1;
        segT = 0;
        if (idx >= path.length - 1) {
          if (isCircuit) {
            return path[path.length - 1];
          }
          idx = 0;
        }
      }
      return path[Math.min(path.length - 1, idx + 1)] ?? path[0];
    };

    const nearAhead = advanceAlongPath(15.5);
    const farAhead = advanceAlongPath(34.0);
    targetX = nearAhead.x;
    targetZ = nearAhead.z;

    // Measure upcoming bend sharpness for human-like corner entry braking
    const h1 = Math.atan2(-(nearAhead.x - bot.x), -(nearAhead.z - bot.z));
    const h2 = Math.atan2(-(farAhead.x - nearAhead.x), -(farAhead.z - nearAhead.z));
    let diff = h2 - h1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    upcomingCornerSeverity = Math.abs(diff);
  } else if (city.checkpoints.length > 0) {
    const cp = city.checkpoints[bot.currentCheckpointIndex % city.checkpoints.length];
    if (cp) {
      targetX = cp.x;
      targetZ = cp.z;
    }
  }

  // Slight human-like racing lane preference + overtaking offset when near player
  let lateralOffset = Math.sin(elapsed * 0.45) * 0.45;
  const distToPlayer = Math.hypot(player.x - bot.x, player.z - bot.z);
  const fx = -Math.sin(bot.heading);
  const fz = -Math.cos(bot.heading);
  const rx = Math.cos(bot.heading);
  const rz = -Math.sin(bot.heading);

  if (distToPlayer < 8.5) {
    const playerLat = (player.x - bot.x) * rx + (player.z - bot.z) * rz;
    const playerLon = (player.x - bot.x) * fx + (player.z - bot.z) * fz;
    if (playerLon > -1.0 && playerLon < 7.0) {
      lateralOffset = playerLat >= 0 ? -1.45 : 1.45;
    }
  }

  // Steer toward Red Bull NPC when passing close by so the bot competes for powerups too
  if (npcPos && bot.npcPickupCooldown <= 0) {
    const npcDx = npcPos.x - bot.x;
    const npcDz = npcPos.z - bot.z;
    const npcDist = Math.hypot(npcDx, npcDz);
    const npcLon = npcDx * fx + npcDz * fz;
    if (npcDist < 26 && npcLon > 1.5) {
      targetX = npcPos.x;
      targetZ = npcPos.z;
      lateralOffset = 0;
    }
  }

  // Dodge visible banana peels (~82% skill avoidance: dodges if detected ahead)
  let useBonus = false;
  for (const b of bananas) {
    const bdx = b.x - bot.x;
    const bdz = b.z - bot.z;
    const bLon = bdx * fx + bdz * fz;
    const bLat = bdx * rx + bdz * rz;
    if (bLon > 0.5 && bLon < 9.5 && Math.abs(bLat) < 1.8) {
      if (bot.activeBonus === 'double_jump' && bot.bonusCharges > 0 && bLon < 3.6) {
        useBonus = true;
      } else {
        lateralOffset = bLat >= 0 ? -1.9 : 1.9;
      }
      break;
    }
  }

  // Elevated Gap Jump approach: charge full speed down centerline so bot clears the gap!
  let approachingJump = false;
  if (city.jumpZones && city.jumpZones.length > 0) {
    for (const jmp of city.jumpZones) {
      const jfx = -Math.sin(jmp.heading);
      const jfz = -Math.cos(jmp.heading);
      const jdx = bot.x - jmp.x;
      const jdz = bot.z - jmp.z;
      const jLon = jdx * jfx + jdz * jfz;
      if (jLon > -44 && jLon < -2 && Math.hypot(jdx, jdz) < 48) {
        approachingJump = true;
        targetX = jmp.x + jfx * 8.0;
        targetZ = jmp.z + jfz * 8.0;
        lateralOffset = 0;
        break;
      }
    }
  }

  // Apply lateral offset perpendicular to target vector
  const toTx = targetX - bot.x;
  const toTz = targetZ - bot.z;
  const toLen = Math.hypot(toTx, toTz) || 1;
  const perpX = -toTz / toLen;
  const perpZ = toTx / toLen;
  const aimedX = targetX + perpX * lateralOffset;
  const aimedZ = targetZ + perpZ * lateralOffset;

  const desiredHeading = Math.atan2(-(aimedX - bot.x), -(aimedZ - bot.z));
  let yawError = desiredHeading - bot.heading;
  while (yawError > Math.PI) yawError -= Math.PI * 2;
  while (yawError < -Math.PI) yawError += Math.PI * 2;

  const totalSpeed = Math.hypot(bot.velX, bot.velZ);
  const needsCornerBrake =
    !approachingJump &&
    ((upcomingCornerSeverity > 0.72 && totalSpeed > 13.8) ||
      (Math.abs(yawError) > 0.62 && totalSpeed > 11.2));

  // 8/10 competitive sprint discipline: sprints into jumps, straights & exits
  const cpDelta = player.currentCheckpointIndex - bot.currentCheckpointIndex;
  const shouldSprint =
    !needsCornerBrake &&
    Math.abs(yawError) < 0.34 &&
    (approachingJump ? bot.stamina > 6 : bot.stamina > (cpDelta > 0 ? 14 : 34));

  // Tactical elbow strike if player is right alongside
  let elbowSide: -1 | 0 | 1 = 0;
  if (bot.elbowCooldown <= 0 && distToPlayer < 2.35 && !player.circuitFinished && player.crashTimer <= 0) {
    const playerLat = (player.x - bot.x) * rx + (player.z - bot.z) * rz;
    const playerLon = (player.x - bot.x) * fx + (player.z - bot.z) * fz;
    if (Math.abs(playerLon) < 1.55 && Math.abs(playerLat) > 0.45) {
      // Attack occasionally like a sharp 8/10 human rider (~once every ~2.5s window when side-by-side)
      if (Math.sin(elapsed * 5.7) > 0.65) {
        elbowSide = playerLat > 0 ? 1 : -1;
      }
    }
  }

  // Use Red Bull offensive bonuses smartly
  if (!useBonus && bot.activeBonus && bot.bonusCharges > 0) {
    const pDx = player.x - bot.x;
    const pDz = player.z - bot.z;
    const pLon = pDx * fx + pDz * fz;
    const pLat = pDx * rx + pDz * rz;
    if (bot.activeBonus === 'can_throw' && pLon > 2.5 && pLon < 28 && Math.abs(pLat) < 3.0) {
      useBonus = true;
    } else if (bot.activeBonus === 'banana_peel' && pLon < -2.0 && pLon > -18 && Math.abs(pLat) < 3.2) {
      useBonus = true;
    } else if (bot.activeBonus === 'double_jump' && distToPlayer < 2.5 && bot.jumpHeight <= 0.05 && bot.bonusCharges > 0) {
      useBonus = true;
    }
  }

  return {
    input: {
      forward: !needsCornerBrake,
      backward: false,
      left: yawError > 0.055,
      right: yawError < -0.055,
      brake: needsCornerBrake,
      sprint: shouldSprint,
    },
    elbowSide,
    useBonus,
  };
}
