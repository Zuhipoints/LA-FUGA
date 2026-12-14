import type { CheckpointNode, CityRoad, ElevationGrid, Point2D } from '../types/city';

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
}

export const ROAD_SURFACE_OFFSET = 0.42;
export const DIRT_SURFACE_OFFSET = 0.48;

export function findNearestRoad(x: number, z: number, roads: CityRoad[]): NearestRoadResult {
  let bestDistSq = Infinity;
  let bestX = x;
  let bestZ = z;
  let bestHeading = 0;
  let bestRoad: CityRoad | null = null;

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
      }
    }
  }

  return {
    distance: Math.sqrt(bestDistSq),
    point: { x: bestX, z: bestZ },
    heading: bestHeading,
    road: bestRoad,
  };
}

/**
 * Terrain elevation with leveled roadbeds and flat shoulder benches so roads never
 * tilt sideways along steep mountain slopes, while surrounding hillsides keep full slope.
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

  const roadCenterY = sampleGroundHeight(grid, nearest.point.x, nearest.point.z);
  const halfW = nearest.road.width * 0.5;
  const roadClearHalf = halfW + 0.85;
  const shoulderEdge = halfW + 1.55;
  const shoulderBenchHalf = nearest.road.kind === 'dirt' ? 4.45 : halfW + 1.95;
  const outerBlendEnd = shoulderBenchHalf + 4.8;

  if (nearest.distance >= outerBlendEnd) {
    return rawH;
  }

  let benchTargetY = roadCenterY + 0.14;
  if (nearest.distance <= roadClearHalf) {
    benchTargetY = roadCenterY - 0.55;
  } else if (nearest.distance < shoulderEdge) {
    const tEdge = (nearest.distance - roadClearHalf) / (shoulderEdge - roadClearHalf);
    const sEdge = tEdge * tEdge * (3 - 2 * tEdge);
    benchTargetY = (roadCenterY - 0.55) * (1 - sEdge) + (roadCenterY + 0.14) * sEdge;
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
 * leveled asphalt, dirt trails, and shoulder benches without lateral cross-slope.
 */
export function sampleRideSurfaceHeight(
  grid: ElevationGrid,
  roads: CityRoad[],
  x: number,
  z: number
): number {
  const nearest = findNearestRoad(x, z, roads);
  if (!nearest.road) return sampleGroundHeight(grid, x, z);

  const centerH = sampleGroundHeight(grid, nearest.point.x, nearest.point.z);
  const halfW = nearest.road.width * 0.5;
  const flatHalf = halfW + 0.25;
  const skirtBlendEnd = halfW + 1.55;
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
