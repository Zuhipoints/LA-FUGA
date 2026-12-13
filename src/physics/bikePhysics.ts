import type { CityBuilding, CityWorldData, Point2D } from '../types/city';
import { CORRIDOR_HALF_WIDTH } from '../three/routeBarriers';
import { findNearestRoad, sampleTerrainSlope } from '../world/terrainMath';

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
  speed: number; // m/s
  steerAngle: number; // radians
  leanAngle: number; // radians
  pitchAngle: number; // radians
  wheelSpinAngle: number;
  crankAngle: number;
  gear: number; // 1..7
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
}

// 7-speed virtual gear ratios: Gear 1 = high torque hill climb, Gear 7 = top flat/descent speed
const GEAR_MAX_SPEED_MS = [6.2, 8.8, 11.4, 14.0, 16.8, 19.8, 23.0];
const GEAR_TORQUE_FACTOR = [1.85, 1.55, 1.32, 1.12, 0.96, 0.82, 0.68];

export function createInitialBikeState(city: CityWorldData): BikePhysicsState {
  const slope = sampleTerrainSlope(city.elevation, city.spawn.x, city.spawn.z, city.spawn.heading);
  const nearest = findNearestRoad(city.spawn.x, city.spawn.z, city.roads);
  return {
    x: city.spawn.x,
    y: slope.height,
    z: city.spawn.z,
    heading: city.spawn.heading,
    speed: 0,
    steerAngle: 0,
    leanAngle: 0,
    pitchAngle: Math.atan(slope.slopeAlongHeading),
    wheelSpinAngle: 0,
    crankAngle: 0,
    gear: 3,
    stamina: 100,
    distanceMeters: 0,
    elapsedSeconds: 0,
    slopePercent: slope.slopeAlongHeading * 100,
    cadenceRpm: 0,
    onRoad: nearest.distance < 8,
    activeRoadName: nearest.road?.name || 'Sector Urbano',
    currentCheckpointIndex: 0,
    circuitFinished: false,
    justHitCheckpoint: false,
    justFinishedCircuit: false,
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
): { x: number; z: number; hitBarrier: boolean } {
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
    return {
      x: bestX + (x - bestX) * ratio,
      z: bestZ + (z - bestZ) * ratio,
      hitBarrier: true,
    };
  }
  return { x, z, hitBarrier: false };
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

  if (!state.circuitFinished && (state.distanceMeters > 2 || input.forward)) {
    state.elapsedSeconds += dt;
  }

  // Terrain slope at current position
  const slopeInfo = sampleTerrainSlope(city.elevation, state.x, state.z, state.heading);
  const nearestRoad = findNearestRoad(state.x, state.z, city.roads);
  const roadHalfW = (nearestRoad.road?.width ?? 7) * 0.5 + 1.8;
  state.onRoad = nearestRoad.distance <= roadHalfW;
  const isDirtTrail = state.onRoad && nearestRoad.road?.kind === 'dirt';
  if (nearestRoad.road?.name) {
    state.activeRoadName = nearestRoad.road.name;
  } else if (state.onRoad) {
    state.activeRoadName = 'Vía Urbana';
  } else {
    state.activeRoadName = 'Borde de Ruta';
  }

  // Slope angle
  const slopeSin = slopeInfo.slopeAlongHeading / Math.sqrt(1 + slopeInfo.slopeAlongHeading * slopeInfo.slopeAlongHeading);
  state.slopePercent = state.slopePercent + (slopeInfo.slopeAlongHeading * 100 - state.slopePercent) * Math.min(1, dt * 8);

  // Stamina & Sprint
  const canSprint = input.sprint && input.forward && state.stamina > 3;
  if (canSprint) {
    state.stamina = Math.max(0, state.stamina - dt * 22);
  } else {
    state.stamina = Math.min(100, state.stamina + dt * (input.forward ? 8 : 16));
  }

  // Longitudinal forces
  const gearIdx = Math.max(0, Math.min(GEAR_MAX_SPEED_MS.length - 1, state.gear - 1));
  const gearMax = GEAR_MAX_SPEED_MS[gearIdx] * mods.speedBonus * (canSprint ? 1.24 : 1.0);
  const gearTorque = GEAR_TORQUE_FACTOR[gearIdx] * mods.climbBonus;

  let accel = 0;
  if (input.forward) {
    const speedRatio = Math.max(0, state.speed / gearMax);
    const pedalCurve = Math.max(0.08, 1 - speedRatio * 0.86);
    const basePower = canSprint ? 14.0 : 9.2;
    accel += basePower * gearTorque * pedalCurve;
  }

  if (input.brake) {
    if (state.speed > 0.4) {
      accel -= 18.0 * mods.gripBonus;
    } else if (state.speed < -0.4) {
      accel += 14.0;
    } else {
      state.speed = 0;
    }
  } else if (input.backward) {
    if (state.speed > 0.3) {
      accel -= 14.5;
    } else {
      if (state.speed > -3.2) accel -= 4.2;
    }
  }

  // Gravity component from real hill slope
  const gravityAccel = -9.81 * slopeSin * 1.1;
  accel += gravityAccel;

  // Aerodynamic drag & rolling resistance
  const baseRoll = !state.onRoad ? 0.74 : isDirtTrail ? 0.36 / mods.gripBonus : 0.22;
  const aeroDrag = 0.0115 * state.speed * Math.abs(state.speed);
  const rollingDrag = state.speed !== 0 ? Math.sign(state.speed) * baseRoll : 0;

  if (!input.forward && !input.backward && !input.brake && Math.abs(state.speed) < 0.25 && Math.abs(gravityAccel) < 0.35) {
    state.speed *= Math.max(0, 1 - dt * 6);
    if (Math.abs(state.speed) < 0.05) state.speed = 0;
  } else {
    state.speed += (accel - aeroDrag - rollingDrag) * dt;
  }

  state.speed = Math.max(-3.6, Math.min(29.0 * mods.speedBonus, state.speed));

  // Fluid Steering & Natural Lean Physics
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const absSpeed = Math.abs(state.speed);
  const maxSteer = 0.56 / (1 + absSpeed * 0.085);
  const targetSteer = steerInput * maxSteer;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, dt * 11);

  if (absSpeed > 0.15) {
    const turnSign = state.speed >= 0 ? 1 : -1;
    const angularVel = state.steerAngle * Math.min(absSpeed, 14) * 0.28 * mods.gripBonus * turnSign;
    state.heading += angularVel * dt;
  }

  const targetLean = Math.max(-0.42, Math.min(0.42, state.steerAngle * Math.min(absSpeed, 15) * 0.14));
  state.leanAngle += (targetLean - state.leanAngle) * Math.min(1, dt * 9);

  // Advance position along heading
  const fx = -Math.sin(state.heading);
  const fz = -Math.cos(state.heading);
  const nextX = state.x + fx * state.speed * dt;
  const nextZ = state.z + fz * state.speed * dt;

  // Building sliding collision
  const col = resolveBuildingCollisions(nextX, nextZ, city.buildings, 1.15);
  if (col.collided) {
    state.speed *= 0.72;
  }
  state.x = col.x;
  state.z = col.z;

  // Enclosed Barrier Containment: keep player strictly inside the fenced circuit or road corridor!
  if (city.circuitPath && city.circuitPath.length >= 2) {
    const fenced = constrainToCorridor(state.x, state.z, city.circuitPath, CORRIDOR_HALF_WIDTH - 0.85);
    if (fenced.hitBarrier) {
      state.x = fenced.x;
      state.z = fenced.z;
      state.speed *= 0.86;
    }
  } else {
    // On other cities without explicit circuitPath, constrain within road corridor
    const roadCheck = findNearestRoad(state.x, state.z, city.roads);
    const maxRoadOffset = (roadCheck.road?.width ?? 8) * 0.5 + 1.8;
    if (roadCheck.road && roadCheck.distance > maxRoadOffset && roadCheck.distance > 1e-4) {
      const ratio = maxRoadOffset / roadCheck.distance;
      state.x = roadCheck.point.x + (state.x - roadCheck.point.x) * ratio;
      state.z = roadCheck.point.z + (state.z - roadCheck.point.z) * ratio;
      state.speed *= 0.86;
    }
  }

  // Soft perimeter keep-in-bounds
  const bound = city.worldRadius - 12;
  const distFromCenter = Math.hypot(state.x, state.z);
  if (distFromCenter > bound) {
    const scale = bound / distFromCenter;
    state.x *= scale;
    state.z *= scale;
    state.speed *= 0.82;
  }

  // Update ground height & smooth pitch
  const newSlope = sampleTerrainSlope(city.elevation, state.x, state.z, state.heading);
  state.y = newSlope.height;
  const targetPitch = Math.atan(newSlope.slopeAlongHeading);
  state.pitchAngle += (targetPitch - state.pitchAngle) * Math.min(1, dt * 10);

  // Wheel & Crank animation
  const wheelRadius = 0.36;
  const deltaDist = state.speed * dt;
  state.distanceMeters += Math.abs(deltaDist);
  state.wheelSpinAngle += deltaDist / wheelRadius;

  if (input.forward && state.speed >= 0) {
    const cadence = Math.min(115, Math.max(35, (absSpeed / gearMax) * 95 + 24));
    state.cadenceRpm = Math.round(cadence);
    state.crankAngle += (cadence / 60) * Math.PI * 2 * dt;
  } else {
    state.cadenceRpm = 0;
  }

  // Checkpoint progression in Circuit mode
  if (isCircuitActive && !state.circuitFinished && city.checkpoints.length > 0) {
    const cp = city.checkpoints[state.currentCheckpointIndex];
    if (cp && Math.hypot(state.x - cp.x, state.z - cp.z) < 9.5) {
      if (state.currentCheckpointIndex + 1 >= city.checkpoints.length) {
        state.circuitFinished = true;
        state.justFinishedCircuit = true;
      } else {
        state.currentCheckpointIndex += 1;
        state.justHitCheckpoint = true;
      }
    }
  }
}
