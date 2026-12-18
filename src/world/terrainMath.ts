import type {
  CheckpointNode,
  CityRoad,
  ElevationGrid,
  GapJumpZone,
  Point2D,
  TerrainHazardKind,
  TerrainHazardZone,
} from '../types/city';

function cubicHermite(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
  const c = -0.5 * p0 + 0.5 * p2;
  const d = p1;
  return ((a * t + b) * t + c) * t + d;
}

function getGridHeight(grid: ElevationGrid, ix: number, iz: number, cols: number, rows: number): number {
  const cx = Math.max(0, Math.min(cols - 1, ix));
  const cz = Math.max(0, Math.min(rows - 1, iz));
  return grid.heights[cz * cols + cx];
}

/**
 * Smooth bicubic interpolation of terrain elevation at world (x, z).
 * Supports both square and rectangular DEM grids.
 */
export function sampleGroundHeight(grid: ElevationGrid, x: number, z: number): number {
  const halfX = grid.halfSizeX ?? grid.halfSize;
  const halfZ = grid.halfSizeZ ?? grid.halfSize;
  const cols = grid.cols ?? grid.size;
  const rows = grid.rows ?? grid.size;

  const spanX = halfX * 2;
  const spanZ = halfZ * 2;
  const clampedX = x < -halfX ? -halfX : x > halfX ? halfX : x;
  const clampedZ = z < -halfZ ? -halfZ : z > halfZ ? halfZ : z;

  const gx = ((clampedX + halfX) / spanX) * (cols - 1);
  const gz = ((clampedZ + halfZ) / spanZ) * (rows - 1);

  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const tx = gx - ix;
  const tz = gz - iz;

  const r0 = cubicHermite(
    getGridHeight(grid, ix - 1, iz - 1, cols, rows),
    getGridHeight(grid, ix, iz - 1, cols, rows),
    getGridHeight(grid, ix + 1, iz - 1, cols, rows),
    getGridHeight(grid, ix + 2, iz - 1, cols, rows),
    tx
  );
  const r1 = cubicHermite(
    getGridHeight(grid, ix - 1, iz, cols, rows),
    getGridHeight(grid, ix, iz, cols, rows),
    getGridHeight(grid, ix + 1, iz, cols, rows),
    getGridHeight(grid, ix + 2, iz, cols, rows),
    tx
  );
  const r2 = cubicHermite(
    getGridHeight(grid, ix - 1, iz + 1, cols, rows),
    getGridHeight(grid, ix, iz + 1, cols, rows),
    getGridHeight(grid, ix + 1, iz + 1, cols, rows),
    getGridHeight(grid, ix + 2, iz + 1, cols, rows),
    tx
  );
  const r3 = cubicHermite(
    getGridHeight(grid, ix - 1, iz + 2, cols, rows),
    getGridHeight(grid, ix, iz + 2, cols, rows),
    getGridHeight(grid, ix + 1, iz + 2, cols, rows),
    getGridHeight(grid, ix + 2, iz + 2, cols, rows),
    tx
  );

  return cubicHermite(r0, r1, r2, r3, tz);
}

/**
 * Returns approximate terrain unit normal and slope along heading (in radians).
 */
export function sampleTerrainSlope(
  grid: ElevationGrid,
  x: number,
  z: number,
  heading: number
): {
  height: number;
  slopeAlongHeading: number;
  normalX: number;
  normalY: number;
  normalZ: number;
} {
  const eps = 1.25;
  const hCenter = sampleGroundHeight(grid, x, z);
  const hRight = sampleGroundHeight(grid, x + eps, z);
  const hLeft = sampleGroundHeight(grid, x - eps, z);
  const hDown = sampleGroundHeight(grid, x, z + eps);
  const hUp = sampleGroundHeight(grid, x, z - eps);

  const dhdx = (hRight - hLeft) / (2 * eps);
  const dhdz = (hDown - hUp) / (2 * eps);

  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const slopeAlongHeading = dhdx * fx + dhdz * fz;

  const len = Math.hypot(-dhdx, 1, -dhdz) || 1;
  return {
    height: hCenter,
    slopeAlongHeading,
    normalX: -dhdx / len,
    normalY: 1 / len,
    normalZ: -dhdz / len,
  };
}

export interface NearestRoadResult {
  distance: number;
  signedLat: number; // Negative = Left of road direction, Positive = Right of road direction
  normalX: number; // Unit vector pointing to Rider's RIGHT
  normalZ: number;
  point: Point2D;
  heading: number;
  road: CityRoad | null;
  segmentIndex: number;
  segmentT: number;
}

export const ROAD_SURFACE_OFFSET = 0.42;
export const DIRT_SURFACE_OFFSET = 0.48;

interface CachedRoadProfile {
  grid: ElevationGrid;
  heights: Float32Array;
  bankSigned: Float32Array; // -1..+1: positive raises Right edge (+lat), negative raises Left edge (-lat)
  cumDist: Float32Array;
  totalDist: number;
}

const roadProfileCache = new WeakMap<CityRoad, CachedRoadProfile>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getRoadProfile(grid: ElevationGrid, road: CityRoad): CachedRoadProfile {
  const cached = roadProfileCache.get(road);
  if (cached && cached.grid === grid && cached.heights.length === road.points.length) {
    return cached;
  }

  const pts = road.points;
  const n = pts.length;
  let curr = new Float32Array(n);
  let next = new Float32Array(n);
  const cumDist = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    curr[i] = sampleGroundHeight(grid, pts[i].x, pts[i].z);
    if (i > 0) {
      cumDist[i] = cumDist[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    }
  }
  const totalDist = n > 0 ? cumDist[n - 1] : 0;

  const isClosed =
    n > 3 && Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z) < 1.5;

  // Fewer smoothing passes on dirt trails preserve realistic natural mountain grade changes
  const passes = road.kind === 'dirt' ? 6 : 6;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) {
      if (!isClosed && (i === 0 || i === n - 1)) {
        next[i] = curr[i];
        continue;
      }
      const prevIdx = i === 0 ? n - 2 : i - 1;
      const nextIdx = i === n - 1 ? 1 : i + 1;
      next[i] = 0.25 * curr[prevIdx] + 0.5 * curr[i] + 0.25 * curr[nextIdx];
    }
    if (isClosed && n > 1) {
      next[n - 1] = next[0];
    }
    const tmp = curr;
    curr = next;
    next = tmp;
  }

  // Compute signed concave berm banking along dirt curves ("curvas huecas / peraltadas")
  let bankCurr = new Float32Array(n);
  let bankNext = new Float32Array(n);

  if (road.kind === 'dirt' && n >= 4) {
    const jumps = road.jumpZones ?? [];
    for (let i = 0; i < n; i++) {
      const prevIdx = i === 0 ? (isClosed ? n - 2 : 0) : i - 1;
      const nextIdx = i === n - 1 ? (isClosed ? 1 : n - 1) : i + 1;
      const pPrev = pts[prevIdx];
      const pCurr = pts[i];
      const pNext = pts[nextIdx];

      const v1x = pCurr.x - pPrev.x;
      const v1z = pCurr.z - pPrev.z;
      const v2x = pNext.x - pCurr.x;
      const v2z = pNext.z - pCurr.z;
      const len1 = Math.hypot(v1x, v1z);
      const len2 = Math.hypot(v2x, v2z);
      if (len1 < 0.3 || len2 < 0.3) continue;

      const u1x = v1x / len1;
      const u1z = v1z / len1;
      const u2x = v2x / len2;
      const u2z = v2z / len2;

      const cross = u1x * u2z - u1z * u2x;
      const dot = clamp(u1x * u2x + u1z * u2z, -1, 1);
      const signedTurn = Math.atan2(cross, dot);
      const avgDs = (len1 + len2) * 0.5;
      const curvature = signedTurn / Math.max(4.5, avgDs);

      // Right turn (cross > 0) needs high wall on Left (-1); Left turn (cross < 0) needs high wall on Right (+1)
      let targetBank = clamp(-curvature / 0.036, -1, 1);
      if (Math.abs(targetBank) < 0.14) targetBank = 0;

      // Keep start pad (first 24m) and gap-jump approaches flat horizontally so launches stay straight
      if (cumDist[i] < 24 || (totalDist > 40 && totalDist - cumDist[i] < 20)) {
        targetBank = 0;
      }
      for (let j = 0; j < jumps.length; j++) {
        const jmp = jumps[j];
        if (Math.hypot(pCurr.x - jmp.x, pCurr.z - jmp.z) < 28) {
          targetBank = 0;
          break;
        }
      }
      bankCurr[i] = targetBank;
    }

    // 3 passes of longitudinal blending so berms rise & release smoothly like sculpted dirt bowls
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const prevIdx = i === 0 ? (isClosed ? n - 2 : 0) : i - 1;
        const nextIdx = i === n - 1 ? (isClosed ? 1 : n - 1) : i + 1;
        bankNext[i] = 0.24 * bankCurr[prevIdx] + 0.52 * bankCurr[i] + 0.24 * bankCurr[nextIdx];
      }
      if (isClosed) bankNext[n - 1] = bankNext[0];
      const tmp = bankCurr;
      bankCurr = bankNext;
      bankNext = tmp;
    }
  }

  const profile: CachedRoadProfile = {
    grid,
    heights: curr,
    bankSigned: bankCurr,
    cumDist,
    totalDist,
  };
  roadProfileCache.set(road, profile);
  return profile;
}

export function sampleSmoothedRoadElevation(
  grid: ElevationGrid,
  road: CityRoad,
  segmentIndex: number,
  t: number
): number {
  const { heights } = getRoadProfile(grid, road);
  const n = heights.length;
  if (n === 0) return 0;
  if (n === 1) return heights[0];

  const i = Math.max(0, Math.min(n - 2, segmentIndex));
  const clampedT = clamp(t, 0, 1);
  const isClosed =
    n > 3 &&
    Math.hypot(road.points[0].x - road.points[n - 1].x, road.points[0].z - road.points[n - 1].z) < 1.5;

  const p0 = i > 0 ? heights[i - 1] : isClosed ? heights[n - 2] : heights[0];
  const p1 = heights[i];
  const p2 = heights[i + 1];
  const p3 = i + 2 < n ? heights[i + 2] : isClosed ? heights[1] : heights[n - 1];

  return cubicHermite(p0, p1, p2, p3, clampedT);
}

export function sampleRoadCumDistAndBank(
  grid: ElevationGrid,
  road: CityRoad,
  segmentIndex: number,
  t: number
): { accumDist: number; bankSigned: number; totalDist: number } {
  const { bankSigned, cumDist, totalDist } = getRoadProfile(grid, road);
  const n = bankSigned.length;
  if (n === 0) return { accumDist: 0, bankSigned: 0, totalDist: 0 };
  if (n === 1) return { accumDist: cumDist[0], bankSigned: bankSigned[0], totalDist };

  const i = clamp(segmentIndex, 0, n - 2);
  const ct = clamp(t, 0, 1);
  const accumDist = cumDist[i] + (cumDist[i + 1] - cumDist[i]) * ct;
  const b1 = bankSigned[i];
  const b2 = bankSigned[i + 1];
  const bank = b1 + (b2 - b1) * ct;
  return { accumDist, bankSigned: bank, totalDist };
}

/**
 * Evaluates vertical elevation offset (meters) created by an elevated gap jump:
 * - Takeoff kicker climbs smoothly up to +rampHeight (~2.45m)
 * - Open ravine pit drops down to pitDepth (~-2.85m)
 * - Downhill landing catches smoothly from +landingHeight (~1.4m) back to 0m
 */
export function evalGapJumpOffset(
  jumpZones: GapJumpZone[] | undefined,
  x: number,
  z: number,
  includeOuterEmbankment = false
): {
  activeJump: GapJumpZone | null;
  lon: number;
  absLat: number;
  deltaY: number;
  inJumpSpan: boolean;
  inPitVoid: boolean;
  inKicker: boolean;
  kickerSlope: number;
  blendWeight: number;
} {
  if (!jumpZones || jumpZones.length === 0) {
    return {
      activeJump: null,
      lon: 0,
      absLat: 0,
      deltaY: 0,
      inJumpSpan: false,
      inPitVoid: false,
      inKicker: false,
      kickerSlope: 0,
      blendWeight: 0,
    };
  }

  for (let i = 0; i < jumpZones.length; i++) {
    const jmp = jumpZones[i];
    const fx = -Math.sin(jmp.heading);
    const fz = -Math.cos(jmp.heading);
    const rx = Math.cos(jmp.heading);
    const rz = -Math.sin(jmp.heading);

    const dx = x - jmp.x;
    const dz = z - jmp.z;
    const lon = dx * fx + dz * fz;
    const lat = dx * rx + dz * rz;
    const absLat = Math.abs(lat);

    const gapHalf = jmp.gapLength * 0.5;
    const kickerStart = -gapHalf - jmp.rampLength;
    const kickerLip = -gapHalf;
    const landStart = gapHalf;
    const landEnd = gapHalf + jmp.landingLength;

    if (lon < kickerStart - 3.5 || lon > landEnd + 3.5) continue;

    const deckHalfW = jmp.width * 0.5 + 0.55;
    const outerMaxW = includeOuterEmbankment ? deckHalfW + 4.4 : deckHalfW + 2.4;
    if (absLat > outerMaxW) continue;

    let latMask = 1;
    if (absLat > deckHalfW) {
      const tLat = (absLat - deckHalfW) / (outerMaxW - deckHalfW);
      latMask = 1 - tLat * tLat * (3 - 2 * tLat);
    }

    let rawDelta = 0;
    let inKicker = false;
    let kickerSlope = 0;
    let inPitVoid = false;

    if (lon >= kickerStart && lon <= kickerLip) {
      inKicker = true;
      const u = clamp((lon - kickerStart) / jmp.rampLength, 0, 1);
      rawDelta = jmp.rampHeight * (0.25 * u * u + 0.75 * Math.pow(u, 1.55));
      kickerSlope =
        (jmp.rampHeight / jmp.rampLength) * (0.5 * u + 0.75 * 1.55 * Math.pow(Math.max(0.01, u), 0.55));
    } else if (lon > kickerLip && lon < landStart) {
      inPitVoid = true;
      // Sharp canyon cliff transition down into pit floor
      const distInFromLeft = lon - kickerLip;
      const distInFromRight = landStart - lon;
      const wallSpan = 0.72;
      if (distInFromLeft < wallSpan) {
        const w = distInFromLeft / wallSpan;
        const s = w * w * (3 - 2 * w);
        rawDelta = jmp.rampHeight * (1 - s) + jmp.pitDepth * s;
      } else if (distInFromRight < wallSpan) {
        const w = distInFromRight / wallSpan;
        const s = w * w * (3 - 2 * w);
        rawDelta = jmp.landingHeight * (1 - s) + jmp.pitDepth * s;
      } else {
        rawDelta = jmp.pitDepth;
      }
    } else if (lon >= landStart && lon <= landEnd) {
      const u = clamp((lon - landStart) / jmp.landingLength, 0, 1);
      const s = u * u * (3 - 2 * u);
      rawDelta = jmp.landingHeight * (1 - s);
    }

    let lonMask = 1;
    if (lon < kickerStart) {
      const tL = clamp((lon - (kickerStart - 3.5)) / 3.5, 0, 1);
      lonMask = tL * tL * (3 - 2 * tL);
    } else if (lon > landEnd) {
      const tR = clamp(((landEnd + 3.5) - lon) / 3.5, 0, 1);
      lonMask = tR * tR * (3 - 2 * tR);
    }

    return {
      activeJump: jmp,
      lon,
      absLat,
      deltaY: rawDelta * latMask,
      inJumpSpan: lon >= kickerStart - 2.0 && lon <= landEnd + 2.0,
      inPitVoid: inPitVoid && absLat <= deckHalfW + 0.6,
      inKicker: inKicker && absLat <= deckHalfW,
      kickerSlope,
      blendWeight: lonMask * latMask,
    };
  }

  return {
    activeJump: null,
    lon: 0,
    absLat: 0,
    deltaY: 0,
    inJumpSpan: false,
    inPitVoid: false,
    inKicker: false,
    kickerSlope: 0,
    blendWeight: 0,
  };
}

/**
 * Computes concave hollow berm ("curva hueca") cross-section offset and natural
 * rustic longitudinal dirt undulations ("whoops") for any lateral coordinate on a dirt road.
 */
export function evalDirtProfileOffset(
  road: CityRoad,
  grid: ElevationGrid,
  segmentIndex: number,
  segmentT: number,
  signedLat: number,
  jumpBlendWeight: number
): { verticalDelta: number; bankSlope: number; bankSigned: number; rusticFactor: number } {
  if (road.kind !== 'dirt') {
    return { verticalDelta: 0, bankSlope: 0, bankSigned: 0, rusticFactor: 0 };
  }

  const { accumDist, bankSigned, totalDist } = sampleRoadCumDistAndBank(grid, road, segmentIndex, segmentT);
  const halfW = road.width * 0.5;
  const u = clamp(signedLat / halfW, -2.25, 2.25);
  const absU = Math.abs(u);
  const bankAbs = Math.abs(bankSigned);

  // Fade out whoops/berms cleanly on the start pad (first 26m) & around elevated jump ramps
  const startFade = clamp((accumDist - 12) / 18, 0, 1);
  const endFade = totalDist > 40 ? clamp((totalDist - accumDist - 8) / 14, 0, 1) : 1;
  const featureWeight = startFade * endFade * (1 - clamp(jumpBlendWeight, 0, 1));

  // 1. Hollow concave trail dish ("curva hueca") + monotonic outer berm wall rising cleanly up to the 4.3m barrier rim
  const evalCross = (uSample: number): number => {
    const aU = Math.abs(uSample);
    // Concave singletrack dish inside [-1..1] + supportive rim out to barrier line (aU = 1.72 -> 4.30m)
    const dishDepth = (0.1 + bankAbs * 0.1) * featureWeight;
    const baseDish =
      aU <= 1.0
        ? -dishDepth * (1 - uSample * uSample) + 0.07 * aU * aU * featureWeight
        : aU <= 1.74
        ? 0.07 * featureWeight
        : (() => {
            const shoulderT = clamp((aU - 1.74) / 0.51, 0, 1);
            const sOut = shoulderT * shoulderT * (3 - 2 * shoulderT);
            return 0.07 * featureWeight * (1 - sOut) - 0.16 * sOut;
          })();

    if (bankAbs < 0.04 || featureWeight <= 0.01) {
      return baseDish;
    }

    // Asymmetric parabolic outer wall rising continuously all the way to s = 1.74 (4.35m, under the barrier rim)
    // so riders NEVER drop off the back side of a berm ridge inside the playable corridor
    const s = uSample * (bankSigned >= 0 ? 1 : -1); // +1 on OUTSIDE berm wall, -1 on INSIDE apex
    let bermWall = 0;
    if (s > -0.55 && s <= 1.76) {
      const w = clamp((s + 0.55) / 2.29, 0, 1);
      bermWall = bankAbs * featureWeight * 1.18 * Math.pow(w, 1.62);
    } else if (s > 1.76) {
      const tail = clamp(1 - (s - 1.76) / 0.49, 0, 1);
      bermWall = bankAbs * featureWeight * 1.18 * (tail * tail * (3 - 2 * tail));
    }
    return baseDish + bermWall;
  };

  const verticalCross = evalCross(u);
  const epsU = 0.06;
  const slopeU = (evalCross(u + epsU) - evalCross(u - epsU)) / (2 * epsU * halfW);

  // 2. Natural rustic trail rolling whoops & slight uneven earth rhythm (calmed inside steep banked curves)
  const calmInSteepBerm = 1 - bankAbs * 0.78;
  const whoopWave =
    (Math.sin(accumDist * 0.22) * 0.12 +
      Math.cos(accumDist * 0.54 + 1.1) * 0.065 +
      Math.sin(accumDist * 1.08) * 0.026) *
    featureWeight *
    calmInSteepBerm;

  // Compute rustic dark volcanic / rocky trail section intensity (2 mountain sections)
  const frac = totalDist > 1 ? accumDist / totalDist : 0;
  const v1 = Math.max(0, 1 - Math.abs(frac - 0.32) / 0.09);
  const v2 = Math.max(0, 1 - Math.abs(frac - 0.77) / 0.11);
  const rusticFactor = clamp(Math.max(v1, v2) * 1.35 + (absU > 0.75 ? 0.18 : 0), 0, 1);

  return {
    verticalDelta: verticalCross + whoopWave,
    bankSlope: slopeU,
    bankSigned: bankSigned * featureWeight,
    rusticFactor,
  };
}

interface RoadSegmentChunk {
  start: number;
  end: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const roadChunksCache = new WeakMap<CityRoad, RoadSegmentChunk[]>();

function getRoadSegmentChunks(road: CityRoad): RoadSegmentChunk[] {
  const cached = roadChunksCache.get(road);
  if (cached) return cached;
  const pts = road.points;
  const chunks: RoadSegmentChunk[] = [];
  const chunkSize = 12;
  for (let start = 0; start < pts.length - 1; start += chunkSize) {
    const end = Math.min(pts.length - 1, start + chunkSize);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = start; i <= end; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    chunks.push({ start, end, minX, maxX, minZ, maxZ });
  }
  roadChunksCache.set(road, chunks);
  return chunks;
}

export function findNearestRoad(x: number, z: number, roads: CityRoad[]): NearestRoadResult {
  let bestDistSq = Infinity;
  let bestX = x;
  let bestZ = z;
  let bestHeading = 0;
  let bestRoad: CityRoad | null = null;
  let bestSegIdx = 0;
  let bestSegT = 0;
  let bestNx = 1;
  let bestNz = 0;

  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const pts = road.points;
    const chunks = getRoadSegmentChunks(road);

    for (let c = 0; c < chunks.length; c++) {
      const ch = chunks[c];
      const dxBox = x < ch.minX ? ch.minX - x : x > ch.maxX ? x - ch.maxX : 0;
      const dzBox = z < ch.minZ ? ch.minZ - z : z > ch.maxZ ? z - ch.maxZ : 0;
      if (dxBox * dxBox + dzBox * dzBox >= bestDistSq) continue;

      for (let i = ch.start; i < ch.end; i++) {
        const ax = pts[i].x;
        const az = pts[i].z;
        const bx = pts[i + 1].x;
        const bz = pts[i + 1].z;

        const abx = bx - ax;
        const abz = bz - az;
        const abLenSq = abx * abx + abz * abz;
        if (abLenSq < 1e-4) continue;

        let t = ((x - ax) * abx + (z - az) * abz) / abLenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;

        const px = ax + abx * t;
        const pz = az + abz * t;
        const dx = x - px;
        const dz = z - pz;
        const distSq = dx * dx + dz * dz;

        if (distSq < bestDistSq) {
          const len = Math.sqrt(abLenSq) || 1;
          bestDistSq = distSq;
          bestX = px;
          bestZ = pz;
          bestHeading = Math.atan2(-abx, -abz);
          bestRoad = road;
          bestSegIdx = i;
          bestSegT = t;
          bestNx = -abz / len;
          bestNz = abx / len;
        }
      }
    }
  }

  const distance = Math.sqrt(bestDistSq);
  const signedLat = (x - bestX) * bestNx + (z - bestZ) * bestNz;

  return {
    distance,
    signedLat,
    normalX: bestNx,
    normalZ: bestNz,
    point: { x: bestX, z: bestZ },
    heading: bestHeading,
    road: bestRoad,
    segmentIndex: bestSegIdx,
    segmentT: bestSegT,
  };
}

/**
 * Exposes lateral berm slope, curvature sign, and road normal at any world coordinate (x, z).
 */
export function sampleDirtBermInfo(
  grid: ElevationGrid,
  roads: CityRoad[],
  x: number,
  z: number
): {
  onBerm: boolean;
  bankSlope: number;
  bankSigned: number;
  roadNormalX: number;
  roadNormalZ: number;
  rusticFactor: number;
} {
  const nearest = findNearestRoad(x, z, roads);
  if (!nearest.road || nearest.road.kind !== 'dirt' || nearest.distance > Math.max(nearest.road.width * 0.95, 4.6)) {
    return {
      onBerm: false,
      bankSlope: 0,
      bankSigned: 0,
      roadNormalX: 1,
      roadNormalZ: 0,
      rusticFactor: 0,
    };
  }
  const jumpEval = evalGapJumpOffset(nearest.road.jumpZones, x, z, false);
  const prof = evalDirtProfileOffset(
    nearest.road,
    grid,
    nearest.segmentIndex,
    nearest.segmentT,
    nearest.signedLat,
    jumpEval.blendWeight
  );
  return {
    onBerm: Math.abs(prof.bankSigned) > 0.12,
    bankSlope: prof.bankSlope,
    bankSigned: prof.bankSigned,
    roadNormalX: nearest.normalX,
    roadNormalZ: nearest.normalZ,
    rusticFactor: prof.rusticFactor,
  };
}

/**
 * Terrain elevation with leveled roadbeds, sculpted concave trail berms, gap jump
 * canyon excavations, and smoothly graded shoulder benches kept safely beneath the trail ribbon.
 */
export function sampleBenchTerrainHeight(
  grid: ElevationGrid,
  roads: CityRoad[],
  x: number,
  z: number
): number {
  const rawH = sampleGroundHeight(grid, x, z);
  const nearest = findNearestRoad(x, z, roads);
  if (!nearest.road) return rawH;

  const roadCenterY = sampleSmoothedRoadElevation(
    grid,
    nearest.road,
    nearest.segmentIndex,
    nearest.segmentT
  );
  const halfW = nearest.road.width * 0.5;
  const roadClearHalf = nearest.road.kind === 'dirt' ? 4.35 : halfW + 0.35;
  const shoulderEdge = nearest.road.kind === 'dirt' ? 6.0 : halfW + 3.2;
  const shoulderBenchHalf = nearest.road.kind === 'dirt' ? 6.2 : halfW + 3.8;
  const outerBlendEnd = shoulderBenchHalf + 6.5;

  if (nearest.distance >= outerBlendEnd) {
    return rawH;
  }

  const jumpEval =
    nearest.road.kind === 'dirt'
      ? evalGapJumpOffset(nearest.road.jumpZones, x, z, true)
      : { deltaY: 0, blendWeight: 0, inJumpSpan: false };
  const dirtProf =
    nearest.road.kind === 'dirt'
      ? evalDirtProfileOffset(
          nearest.road,
          grid,
          nearest.segmentIndex,
          nearest.segmentT,
          nearest.signedLat,
          jumpEval.blendWeight
        )
      : { verticalDelta: 0 };

  const sculptedY = roadCenterY + dirtProf.verticalDelta + jumpEval.deltaY;

  // Keep terrain mesh safely ~0.44m underneath the dirt trail ribbon inside the entire +-4.35m corridor
  // so coarse terrain triangles NEVER poke up through concave curved bowls
  let benchTargetY = sculptedY - 0.14;
  if (nearest.distance <= roadClearHalf) {
    benchTargetY = sculptedY + 0.04;
  } else if (nearest.distance < shoulderEdge) {
    const tEdge = (nearest.distance - roadClearHalf) / (shoulderEdge - roadClearHalf);
    const sEdge = tEdge * tEdge * (3 - 2 * tEdge);
    benchTargetY = (sculptedY + 0.04) * (1 - sEdge) + (sculptedY - 0.14) * sEdge;
  }

  if (nearest.distance <= shoulderBenchHalf) {
    return benchTargetY;
  }

  const tOut = (nearest.distance - shoulderBenchHalf) / (outerBlendEnd - shoulderBenchHalf);
  const sOut = tOut * tOut * (3 - 2 * tOut);
  return benchTargetY * (1 - sOut) + rawH * sOut;
}

/**
 * Computes exact driveable ground/road surface height across the full riding corridor and outer berm rim
 * so bike tires and curve barriers sit 100% flush with the visual trail surface.
 */
export function sampleRideSurfaceHeight(
  grid: ElevationGrid,
  roads: CityRoad[],
  x: number,
  z: number
): number {
  const nearest = findNearestRoad(x, z, roads);
  if (!nearest.road) return sampleGroundHeight(grid, x, z);

  const centerH = sampleSmoothedRoadElevation(
    grid,
    nearest.road,
    nearest.segmentIndex,
    nearest.segmentT
  );
  const halfW = nearest.road.width * 0.5;
  const flatHalf = nearest.road.kind === 'dirt' ? Math.max(halfW + 0.35, 4.42) : halfW + 0.35;
  const skirtBlendEnd = nearest.road.kind === 'dirt' ? 6.35 : halfW + 2.8;
  const targetOffset = nearest.road.kind === 'dirt' ? DIRT_SURFACE_OFFSET : ROAD_SURFACE_OFFSET;

  const jumpEval =
    nearest.road.kind === 'dirt'
      ? evalGapJumpOffset(nearest.road.jumpZones, x, z, false)
      : { deltaY: 0, blendWeight: 0 };
  const dirtProf =
    nearest.road.kind === 'dirt'
      ? evalDirtProfileOffset(
          nearest.road,
          grid,
          nearest.segmentIndex,
          nearest.segmentT,
          nearest.signedLat,
          jumpEval.blendWeight
        )
      : { verticalDelta: 0 };

  const surfaceH = centerH + targetOffset + dirtProf.verticalDelta + jumpEval.deltaY;

  if (nearest.distance <= flatHalf) {
    return surfaceH;
  }

  // Inline bench computation reuses already-resolved nearest road & profile (saves a 2nd findNearestRoad pass)
  const shoulderBenchHalf = nearest.road.kind === 'dirt' ? 6.2 : halfW + 3.8;
  const outerBlendEnd = shoulderBenchHalf + 6.5;
  if (nearest.distance >= outerBlendEnd) {
    return sampleGroundHeight(grid, x, z);
  }
  const roadClearHalf = nearest.road.kind === 'dirt' ? 4.35 : halfW + 0.35;
  const shoulderEdge = nearest.road.kind === 'dirt' ? 6.0 : halfW + 3.2;
  const sculptedY = centerH + dirtProf.verticalDelta + jumpEval.deltaY;
  let benchTargetY = sculptedY - 0.14;
  if (nearest.distance <= roadClearHalf) {
    benchTargetY = sculptedY + 0.04;
  } else if (nearest.distance < shoulderEdge) {
    const tEdge = (nearest.distance - roadClearHalf) / (shoulderEdge - roadClearHalf);
    const sEdge = tEdge * tEdge * (3 - 2 * tEdge);
    benchTargetY = (sculptedY + 0.04) * (1 - sEdge) + (sculptedY - 0.14) * sEdge;
  }
  const benchH =
    nearest.distance <= shoulderBenchHalf
      ? benchTargetY
      : (() => {
          const rawH = sampleGroundHeight(grid, x, z);
          const tOut = (nearest.distance - shoulderBenchHalf) / (outerBlendEnd - shoulderBenchHalf);
          const sOut = tOut * tOut * (3 - 2 * tOut);
          return benchTargetY * (1 - sOut) + rawH * sOut;
        })();

  if (nearest.distance < skirtBlendEnd) {
    const t = (nearest.distance - flatHalf) / (skirtBlendEnd - flatHalf);
    const s = t * t * (3 - 2 * t);
    return surfaceH * (1 - s) + benchH * s;
  }

  return benchH;
}

export function generateRouteCheckpoints(
  roads: CityRoad[],
  spawnX: number,
  spawnZ: number,
  maxRadius: number
): CheckpointNode[] {
  const candidates: Array<{ x: number; z: number; name: string; angle: number }> = [];
  const limit = maxRadius * 0.78;

  for (const road of roads) {
    if (road.kind === 'footway') continue;
    for (let i = 0; i < road.points.length; i++) {
      const p = road.points[i];
      const d = Math.hypot(p.x, p.z);
      if (d > 75 && d < limit && Math.hypot(p.x - spawnX, p.z - spawnZ) > 65) {
        candidates.push({
          x: p.x,
          z: p.z,
          name: road.name || 'Sector Urbano',
          angle: Math.atan2(p.z, p.x),
        });
      }
    }
  }

  if (candidates.length < 4) {
    const fallback: CheckpointNode[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const r = 130 + (i % 2) * 75;
      const near = findNearestRoad(Math.cos(a) * r, Math.sin(a) * r, roads);
      fallback.push({
        id: i + 1,
        x: near.road ? near.point.x : Math.cos(a) * r,
        z: near.road ? near.point.z : Math.sin(a) * r,
        label: near.road?.name || `Punto de Control ${i + 1}`,
      });
    }
    return fallback;
  }

  const sectorCount = 6;
  const chosen: CheckpointNode[] = [];
  for (let s = 0; s < sectorCount; s++) {
    const targetAngle = -Math.PI + ((s + 0.5) / sectorCount) * Math.PI * 2;
    let bestCandidate = candidates[0];
    let bestScore = Infinity;

    for (const c of candidates) {
      let angleDiff = Math.abs(c.angle - targetAngle);
      if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
      const distFromPrev =
        chosen.length > 0
          ? Math.hypot(c.x - chosen[chosen.length - 1].x, c.z - chosen[chosen.length - 1].z)
          : 150;
      const tooClosePenalty = distFromPrev < 100 ? 10 : 0;
      const radialPref = Math.abs(Math.hypot(c.x, c.z) - maxRadius * 0.48) * 0.004;
      const score = angleDiff * 2.5 + radialPref + tooClosePenalty;
      if (score < bestScore) {
        bestScore = score;
        bestCandidate = c;
      }
    }

    chosen.push({
      id: s + 1,
      x: bestCandidate.x,
      z: bestCandidate.z,
      label: bestCandidate.name,
    });
  }

  return chosen;
}

function samplePathPoseAtDistance(
  path: Point2D[],
  segLengths: number[],
  totalLen: number,
  targetDist: number
): { x: number; z: number; heading: number } {
  const clamped = clamp(targetDist, 0, totalLen);
  let accum = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (accum + segLen >= clamped || i === segLengths.length - 1) {
      const a = path[i];
      const b = path[i + 1];
      const t = segLen > 1e-4 ? clamp((clamped - accum) / segLen, 0, 1) : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)),
      };
    }
    accum += segLen;
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  return {
    x: last.x,
    z: last.z,
    heading: Math.atan2(-(last.x - prev.x), -(last.z - prev.z)),
  };
}

function samplePathPoseAtFraction(
  path: Point2D[],
  fraction: number
): { x: number; z: number; heading: number } {
  if (path.length < 2) {
    return { x: path[0]?.x ?? 0, z: path[0]?.z ?? 0, heading: 0 };
  }
  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const len = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
    segLengths.push(len);
    totalLen += len;
  }
  if (totalLen < 1e-3) {
    return { x: path[0].x, z: path[0].z, heading: 0 };
  }
  return samplePathPoseAtDistance(path, segLengths, totalLen, fraction * totalLen);
}

/**
 * Generates 2 fair, clearable Elevated Gap Jumps on clean straightways of the circuit.
 * Each includes a takeoff kicker (+2.45m), open gap ravine (-2.85m), landing downslope (+1.40m -> 0),
 * and an automatic respawn waypoint ~12m before the kicker base.
 */
export function buildCircuitGapJumps(path: Point2D[]): GapJumpZone[] {
  if (path.length < 8) return [];
  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const len = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
    segLengths.push(len);
    totalLen += len;
  }
  if (totalLen < 350) return [];

  const specs = [
    {
      id: 'gap-jump-1',
      label: 'Salto Cresta Mirador',
      targetFraction: 0.058,
      rampLength: 11.5,
      gapLength: 7.8,
      landingLength: 12.0,
      rampHeight: 2.45,
      landingHeight: 1.4,
      pitDepth: -2.85,
      minSpeedMs: 11.5,
    },
    {
      id: 'gap-jump-2',
      label: 'Gran Salto Terraza Baja',
      targetFraction: 0.545,
      rampLength: 11.5,
      gapLength: 8.2,
      landingLength: 12.5,
      rampHeight: 2.55,
      landingHeight: 1.42,
      pitDepth: -2.95,
      minSpeedMs: 11.8,
    },
  ];

  const jumps: GapJumpZone[] = [];

  for (const spec of specs) {
    // Search +/- 2.5% around target fraction for the straightest 36m span
    let bestFrac = spec.targetFraction;
    let lowestBend = Infinity;
    for (let f = spec.targetFraction - 0.025; f <= spec.targetFraction + 0.025; f += 0.004) {
      const dist = f * totalLen;
      const pBack = samplePathPoseAtDistance(path, segLengths, totalLen, dist - 18);
      const pMid = samplePathPoseAtDistance(path, segLengths, totalLen, dist);
      const pFwd = samplePathPoseAtDistance(path, segLengths, totalLen, dist + 18);
      let d1 = pMid.heading - pBack.heading;
      while (d1 > Math.PI) d1 -= Math.PI * 2;
      while (d1 < -Math.PI) d1 += Math.PI * 2;
      let d2 = pFwd.heading - pMid.heading;
      while (d2 > Math.PI) d2 -= Math.PI * 2;
      while (d2 < -Math.PI) d2 += Math.PI * 2;
      const bend = Math.abs(d1) + Math.abs(d2);
      if (bend < lowestBend) {
        lowestBend = bend;
        bestFrac = f;
      }
    }

    const centerDist = bestFrac * totalLen;
    const centerPose = samplePathPoseAtDistance(path, segLengths, totalLen, centerDist);
    // Respawn 12 meters BEFORE kicker entrance (~27.5m behind gap center) so player can rebuild full speed
    const preKickerOffset = spec.gapLength * 0.5 + spec.rampLength + 12.0;
    const respawnPose = samplePathPoseAtDistance(
      path,
      segLengths,
      totalLen,
      Math.max(24, centerDist - preKickerOffset)
    );

    jumps.push({
      id: spec.id,
      label: spec.label,
      x: centerPose.x,
      z: centerPose.z,
      heading: centerPose.heading,
      width: 5.0,
      rampLength: spec.rampLength,
      gapLength: spec.gapLength,
      landingLength: spec.landingLength,
      rampHeight: spec.rampHeight,
      landingHeight: spec.landingHeight,
      pitDepth: spec.pitDepth,
      minSpeedMs: spec.minSpeedMs,
      respawnX: respawnPose.x,
      respawnZ: respawnPose.z,
      respawnHeading: respawnPose.heading,
    });
  }

  return jumps;
}

export function buildCircuitHazards(path: Point2D[]): TerrainHazardZone[] {
  if (path.length < 6) return [];
  const specs: Array<{
    id: string;
    kind: TerrainHazardKind;
    fraction: number;
    length: number;
    width: number;
    label: string;
  }> = [
    {
      id: 'puddle-1',
      kind: 'water',
      fraction: 0.17,
      length: 16,
      width: 4.9,
      label: 'Charco de Agua · Terraza 5',
    },
    {
      id: 'stones-1',
      kind: 'stones',
      fraction: 0.34,
      length: 20,
      width: 4.8,
      label: 'Camino de Piedras · Terraza 4',
    },
    {
      id: 'puddle-2',
      kind: 'water',
      fraction: 0.64,
      length: 17,
      width: 4.9,
      label: 'Charco de Agua · Terraza 2',
    },
    {
      id: 'stones-2',
      kind: 'stones',
      fraction: 0.82,
      length: 21,
      width: 4.8,
      label: 'Camino de Piedras · Valle Norte',
    },
  ];

  return specs.map((spec) => {
    const pose = samplePathPoseAtFraction(path, spec.fraction);
    return {
      id: spec.id,
      kind: spec.kind,
      x: pose.x,
      z: pose.z,
      heading: pose.heading,
      length: spec.length,
      width: spec.width,
      label: spec.label,
    };
  });
}

export function detectTerrainHazard(
  x: number,
  z: number,
  jumpHeight: number,
  hazards?: TerrainHazardZone[]
): TerrainHazardKind | null {
  if (!hazards || hazards.length === 0 || jumpHeight > 0.28) {
    return null;
  }
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    const fx = -Math.sin(h.heading);
    const fz = -Math.cos(h.heading);
    const rx = Math.cos(h.heading);
    const rz = -Math.sin(h.heading);
    const dx = x - h.x;
    const dz = z - h.z;
    const lon = dx * fx + dz * fz;
    const lat = dx * rx + dz * rz;
    const halfL = h.length * 0.5;
    const halfW = h.width * 0.5;

    if (h.kind === 'water') {
      const norm = (lon / halfL) ** 2 + (lat / halfW) ** 2;
      if (norm <= 1.05) {
        return 'water';
      }
    } else if (Math.abs(lon) <= halfL && Math.abs(lat) <= halfW) {
      return 'stones';
    }
  }
  return null;
}
