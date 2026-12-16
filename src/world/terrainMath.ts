import type {
  CheckpointNode,
  CityRoad,
  ElevationGrid,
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
  const clampedX = Math.max(-halfX, Math.min(halfX, x));
  const clampedZ = Math.max(-halfZ, Math.min(halfZ, z));

  const gx = ((clampedX + halfX) / spanX) * (cols - 1);
  const gz = ((clampedZ + halfZ) / spanZ) * (rows - 1);

  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const tx = gx - ix;
  const tz = gz - iz;

  const rowValues = [0, 0, 0, 0];
  for (let r = -1; r <= 2; r++) {
    const p0 = getGridHeight(grid, ix - 1, iz + r, cols, rows);
    const p1 = getGridHeight(grid, ix, iz + r, cols, rows);
    const p2 = getGridHeight(grid, ix + 1, iz + r, cols, rows);
    const p3 = getGridHeight(grid, ix + 2, iz + r, cols, rows);
    rowValues[r + 1] = cubicHermite(p0, p1, p2, p3, tx);
  }

  return cubicHermite(rowValues[0], rowValues[1], rowValues[2], rowValues[3], tz);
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
  point: Point2D;
  heading: number;
  road: CityRoad | null;
  segmentIndex: number;
  segmentT: number;
}

export const ROAD_SURFACE_OFFSET = 0.42;
export const DIRT_SURFACE_OFFSET = 0.48;

const roadElevationCache = new WeakMap<
  CityRoad,
  { grid: ElevationGrid; heights: Float32Array }
>();

function getSmoothedRoadHeights(grid: ElevationGrid, road: CityRoad): Float32Array {
  const cached = roadElevationCache.get(road);
  if (cached && cached.grid === grid && cached.heights.length === road.points.length) {
    return cached.heights;
  }

  const pts = road.points;
  const n = pts.length;
  let curr = new Float32Array(n);
  let next = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    curr[i] = sampleGroundHeight(grid, pts[i].x, pts[i].z);
  }

  const isClosed =
    n > 3 && Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z) < 1.5;

  // Multi-pass longitudinal Laplacian smoothing eliminates 1m DEM steps along curves while keeping true climbs/descents
  const passes = road.kind === 'dirt' ? 10 : 6;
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

  roadElevationCache.set(road, { grid, heights: curr });
  return curr;
}

export function sampleSmoothedRoadElevation(
  grid: ElevationGrid,
  road: CityRoad,
  segmentIndex: number,
  t: number
): number {
  const heights = getSmoothedRoadHeights(grid, road);
  const n = heights.length;
  if (n === 0) return 0;
  if (n === 1) return heights[0];

  const i = Math.max(0, Math.min(n - 2, segmentIndex));
  const clampedT = Math.max(0, Math.min(1, t));
  const isClosed =
    n > 3 &&
    Math.hypot(road.points[0].x - road.points[n - 1].x, road.points[0].z - road.points[n - 1].z) < 1.5;

  const p0 = i > 0 ? heights[i - 1] : isClosed ? heights[n - 2] : heights[0];
  const p1 = heights[i];
  const p2 = heights[i + 1];
  const p3 = i + 2 < n ? heights[i + 2] : isClosed ? heights[1] : heights[n - 1];

  return cubicHermite(p0, p1, p2, p3, clampedT);
}

export function findNearestRoad(x: number, z: number, roads: CityRoad[]): NearestRoadResult {
  let bestDistSq = Infinity;
  let bestX = x;
  let bestZ = z;
  let bestHeading = 0;
  let bestRoad: CityRoad | null = null;
  let bestSegIdx = 0;
  let bestSegT = 0;

  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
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
        bestDistSq = distSq;
        bestX = px;
        bestZ = pz;
        bestHeading = Math.atan2(-abx, -abz);
        bestRoad = road;
        bestSegIdx = i;
        bestSegT = t;
      }
    }
  }

  return {
    distance: Math.sqrt(bestDistSq),
    point: { x: bestX, z: bestZ },
    heading: bestHeading,
    road: bestRoad,
    segmentIndex: bestSegIdx,
    segmentT: bestSegT,
  };
}

/**
 * Terrain elevation with leveled roadbeds and smoothly graded shoulder benches so roads
 * never create sharp steps, trenches, or ledges along mountain curves.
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
  const roadClearHalf = halfW + 0.35;
  const shoulderEdge = halfW + 3.2;
  const shoulderBenchHalf = nearest.road.kind === 'dirt' ? 5.2 : halfW + 3.8;
  const outerBlendEnd = shoulderBenchHalf + 6.5;

  if (nearest.distance >= outerBlendEnd) {
    return rawH;
  }

  let benchTargetY = roadCenterY - 0.08;
  if (nearest.distance <= roadClearHalf) {
    benchTargetY = roadCenterY + 0.04;
  } else if (nearest.distance < shoulderEdge) {
    const tEdge = (nearest.distance - roadClearHalf) / (shoulderEdge - roadClearHalf);
    const sEdge = tEdge * tEdge * (3 - 2 * tEdge);
    benchTargetY = (roadCenterY + 0.04) * (1 - sEdge) + (roadCenterY - 0.08) * sEdge;
  }

  if (nearest.distance <= shoulderBenchHalf) {
    return benchTargetY;
  }

  const tOut = (nearest.distance - shoulderBenchHalf) / (outerBlendEnd - shoulderBenchHalf);
  const sOut = tOut * tOut * (3 - 2 * tOut);
  return benchTargetY * (1 - sOut) + rawH * sOut;
}

/**
 * Computes exact driveable ground/road surface height so bike tires rest flush on
 * leveled asphalt, dirt trails, and smoothly graded shoulders without ledges.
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
  const flatHalf = halfW + 0.35;
  const skirtBlendEnd = halfW + 2.8;
  const targetOffset = nearest.road.kind === 'dirt' ? DIRT_SURFACE_OFFSET : ROAD_SURFACE_OFFSET;

  if (nearest.distance <= flatHalf) {
    return centerH + targetOffset;
  }

  const benchH = sampleBenchTerrainHeight(grid, roads, x, z);
  if (nearest.distance < skirtBlendEnd) {
    const t = (nearest.distance - flatHalf) / (skirtBlendEnd - flatHalf);
    const s = t * t * (3 - 2 * t);
    return (centerH + targetOffset) * (1 - s) + benchH * s;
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
  const targetDist = Math.max(0, Math.min(totalLen, fraction * totalLen));
  let accum = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (accum + segLen >= targetDist || i === segLengths.length - 1) {
      const a = path[i];
      const b = path[i + 1];
      const t = segLen > 1e-4 ? Math.max(0, Math.min(1, (targetDist - accum) / segLen)) : 0;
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
