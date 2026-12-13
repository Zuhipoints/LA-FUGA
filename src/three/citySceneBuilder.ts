import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityWorldData, Point2D } from '../types/city';
import { sampleGroundHeight } from '../world/terrainMath';
import type { ProceduralTextureSet } from './proceduralTextures';
import { buildRouteBarriers, CORRIDOR_HALF_WIDTH } from './routeBarriers';

export interface BuiltCityScene {
  group: THREE.Group;
  checkpointMeshes: THREE.Group[];
  dispose: () => void;
}

function pointInPolygon(x: number, z: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistToPointsPolyline(x: number, z: number, pts: Point2D[]): number {
  let minSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const az = pts[i].z;
    const bx = pts[i + 1].x;
    const bz = pts[i + 1].z;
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
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function buildTerrainMesh(city: CityWorldData, textures: ProceduralTextureSet): THREE.Mesh {
  const totalSize = 1850;
  const segs = 176;
  const geo = new THREE.PlaneGeometry(totalSize, totalSize, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tmpColor = new THREE.Color();
  const grassDeep = new THREE.Color('#3b6233');
  const grassWarm = new THREE.Color('#5b7940');
  const earthClay = new THREE.Color('#8a6244');
  const rockSlate = new THREE.Color('#6f695f');
  const parkGreen = new THREE.Color('#3b7a48');
  const waterDeep = new THREE.Color('#1f6e8c');

  const parks = city.areas.filter((a) => a.kind === 'park');
  const waters = city.areas.filter((a) => a.kind === 'water');
  const maxElev = Math.max(12, city.elevation.maxRealElevation - city.elevation.minRealElevation);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = sampleGroundHeight(city.elevation, x, z);

    // Estimate local terrain slope via finite differences for realistic rock/clay cliff shading
    const hPx = sampleGroundHeight(city.elevation, x + 5, z);
    const hMx = sampleGroundHeight(city.elevation, x - 5, z);
    const hPz = sampleGroundHeight(city.elevation, x, z + 5);
    const hMz = sampleGroundHeight(city.elevation, x, z - 5);
    const gradX = (hPx - hMx) * 0.1;
    const gradZ = (hPz - hMz) * 0.1;
    const slope = Math.hypot(gradX, gradZ);

    // Beyond playable radius, gently roll hills down or blend into horizon
    const dist = Math.hypot(x, z);
    if (dist > city.worldRadius) {
      const over = (dist - city.worldRadius) / 400;
      const roll = Math.sin(x * 0.008) * Math.cos(z * 0.008) * 14 * Math.min(1, over);
      y += roll;
    }

    let isWater = false;
    for (const w of waters) {
      if (pointInPolygon(x, z, w.polygon)) {
        isWater = true;
        break;
      }
    }

    let isPark = false;
    if (!isWater) {
      for (const p of parks) {
        if (pointInPolygon(x, z, p.polygon)) {
          isPark = true;
          break;
        }
      }
    }

    if (isWater) {
      y = Math.min(y, 0.3) - 1.2;
      tmpColor.copy(waterDeep);
    } else if (isPark) {
      tmpColor.copy(parkGreen);
    } else {
      const elevRatio = Math.min(1, Math.max(0, y / maxElev));
      const patchNoise =
        0.5 +
        0.3 * Math.sin(x * 0.029 + Math.cos(z * 0.023) * 1.4) +
        0.2 * Math.cos(z * 0.058 - x * 0.041);

      // Valley/gentle ground starts lush green -> sun-warmed scrub -> terracotta clay & shale on steeper embankments
      tmpColor.copy(grassDeep).lerp(grassWarm, Math.min(1, Math.max(0, patchNoise * 0.85 + elevRatio * 0.25)));

      const clayMix = Math.min(1, Math.max(0, (slope - 0.14) * 2.5));
      if (clayMix > 0.01) {
        tmpColor.lerp(earthClay, clayMix * 0.78);
      }

      const rockMix = Math.min(1, Math.max(0, (slope - 0.34) * 2.4 + (elevRatio - 0.7) * 0.55));
      if (rockMix > 0.01) {
        tmpColor.lerp(rockSlate, rockMix * 0.72);
      }
    }

    pos.setY(i, y);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: textures.terrainMap,
    normalMap: textures.terrainNormalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.01,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildWaterOverlays(city: CityWorldData): THREE.Mesh[] {
  const waters = city.areas.filter((a) => a.kind === 'water');
  if (waters.length === 0) return [];

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a759f,
    roughness: 0.14,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.88,
  });

  const meshes: THREE.Mesh[] = [];
  for (const w of waters) {
    if (w.polygon.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(w.polygon[0].x, -w.polygon[0].z);
    for (let i = 1; i < w.polygon.length; i++) {
      shape.lineTo(w.polygon[i].x, -w.polygon[i].z);
    }
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);

    // Sample average ground height inside water poly
    let minH = Infinity;
    for (const p of w.polygon) {
      const h = sampleGroundHeight(city.elevation, p.x, p.z);
      if (h < minH) minH = h;
    }

    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = Math.max(0.05, minH - 0.15);
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }
  return meshes;
}

function buildRoadRibbonGeometry(
  points: Point2D[],
  width: number,
  elevation: CityWorldData['elevation'],
  yOffset: number,
  benchFlat = false
): THREE.BufferGeometry | null {
  // Subdivide road segments every ~8 meters so road hugs real hills smoothly
  const dense: Point2D[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < 0.5) continue;
    const steps = Math.max(1, Math.ceil(dist / 8));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  if (points.length > 0) {
    dense.push(points[points.length - 1]);
  }
  if (dense.length < 2) return null;

  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let accumDist = 0;
  for (let i = 0; i < dense.length; i++) {
    const curr = dense[i];
    const prev = i > 0 ? dense[i - 1] : curr;
    const next = i < dense.length - 1 ? dense[i + 1] : curr;
    if (i > 0) {
      accumDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    }

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    // Perpendicular in XZ plane
    const nx = -dz / len;
    const nz = dx / len;

    const lx = curr.x + nx * halfW;
    const lz = curr.z + nz * halfW;
    const rx = curr.x - nx * halfW;
    const rz = curr.z - nz * halfW;

    let ly = sampleGroundHeight(elevation, lx, lz) + yOffset;
    let ry = sampleGroundHeight(elevation, rx, rz) + yOffset;
    if (benchFlat) {
      const cy = sampleGroundHeight(elevation, curr.x, curr.z) + yOffset + 0.14;
      ly = Math.max(ly, cy * 0.78 + ly * 0.22);
      ry = Math.max(ry, cy * 0.78 + ry * 0.22);
    }

    positions.push(lx, ly, lz, rx, ry, rz);
    const vCoord = accumDist / 14;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < dense.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRoadsMeshes(city: CityWorldData, textures: ProceduralTextureSet): THREE.Mesh[] {
  const asphaltGeos: THREE.BufferGeometry[] = [];
  const cycleGeos: THREE.BufferGeometry[] = [];
  const dirtGeos: THREE.BufferGeometry[] = [];

  for (const road of city.roads) {
    const isCycle = road.kind === 'cycleway';
    const isDirt = road.kind === 'dirt';
    const yOffset = isDirt ? 0.18 : isCycle ? 0.14 : road.kind === 'primary' ? 0.12 : 0.09;
    const geo = buildRoadRibbonGeometry(road.points, road.width, city.elevation, yOffset, isDirt);
    if (!geo) continue;
    if (isDirt) dirtGeos.push(geo);
    else if (isCycle) cycleGeos.push(geo);
    else asphaltGeos.push(geo);
  }

  const meshes: THREE.Mesh[] = [];

  if (asphaltGeos.length > 0) {
    const merged = mergeGeometries(asphaltGeos, false);
    asphaltGeos.forEach((g) => g.dispose());
    if (merged) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.asphaltMap,
        roughness: 0.85,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }

  if (cycleGeos.length > 0) {
    const merged = mergeGeometries(cycleGeos, false);
    cycleGeos.forEach((g) => g.dispose());
    if (merged) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.cyclewayMap,
        roughness: 0.8,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }

  if (dirtGeos.length > 0) {
    const merged = mergeGeometries(dirtGeos, false);
    dirtGeos.forEach((g) => g.dispose());
    if (merged) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.dirtMap,
        roughness: 0.92,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }

  return meshes;
}

function buildBuildingsMeshes(city: CityWorldData, textures: ProceduralTextureSet): THREE.Mesh[] {
  if (city.buildings.length === 0) return [];

  // Group buildings by palette color to drastically reduce draw calls
  const buckets = new Map<string, THREE.BufferGeometry[]>();

  for (const b of city.buildings) {
    if (b.polygon.length < 3) continue;

    // Sample min ground height around footprint so hill-slope buildings sit solidly embedded
    let minY = sampleGroundHeight(city.elevation, b.centerX, b.centerZ);
    let maxY = minY;
    for (const p of b.polygon) {
      const h = sampleGroundHeight(city.elevation, p.x, p.z);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }

    const embedDepth = 2.2;
    const totalHeight = b.height + (maxY - minY) + embedDepth;

    const shape = new THREE.Shape();
    shape.moveTo(b.polygon[0].x, -b.polygon[0].z);
    for (let i = 1; i < b.polygon.length; i++) {
      shape.lineTo(b.polygon[i].x, -b.polygon[i].z);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: totalHeight,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.25,
      bevelThickness: 0.35,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, minY - embedDepth, 0);

    // Normalize UVs slightly for crisp facade tiling
    const uvAttr = geo.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) * 0.06, uvAttr.getY(i) * 0.06);
      }
    }

    const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
    if (nonIndexed !== geo) geo.dispose();

    const list = buckets.get(b.color) ?? [];
    list.push(nonIndexed);
    buckets.set(b.color, list);
  }

  const meshes: THREE.Mesh[] = [];
  for (const [hexColor, geos] of buckets.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hexColor),
      map: textures.buildingFacadeMap,
      roughness: 0.62,
      metalness: 0.14,
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }

  return meshes;
}

function isSpotClearForNature(
  x: number,
  z: number,
  city: CityWorldData,
  waters: CityWorldData['areas']
): boolean {
  if (city.circuitPath && city.circuitPath.length >= 2) {
    if (minDistToPointsPolyline(x, z, city.circuitPath) < CORRIDOR_HALF_WIDTH + 3.0) {
      return false;
    }
  }
  for (const r of city.roads) {
    const minDist = r.width * 0.5 + 3.2;
    if (minDistToPointsPolyline(x, z, r.points) < minDist) {
      return false;
    }
  }
  for (const bld of city.buildings) {
    if (Math.hypot(x - bld.centerX, z - bld.centerZ) < bld.radius + 3.8) {
      return false;
    }
  }
  for (const w of waters) {
    if (pointInPolygon(x, z, w.polygon)) {
      return false;
    }
  }
  return true;
}

function buildInstancedTrees(city: CityWorldData): THREE.Object3D[] {
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
  const parks = city.areas.filter((a) => a.kind === 'park');
  const waters = city.areas.filter((a) => a.kind === 'water');

  const tryAddTree = (tx: number, tz: number, scaleBase: number, seed: number) => {
    if (treePositions.length >= 440) return;
    if (!isSpotClearForNature(tx, tz, city, waters)) return;
    // Keep spaced from neighboring trees for natural clusters without ugly overlap
    for (let i = Math.max(0, treePositions.length - 45); i < treePositions.length; i++) {
      const existing = treePositions[i];
      if (Math.hypot(tx - existing.x, tz - existing.z) < 5.5) return;
    }
    treePositions.push({
      x: tx,
      y: sampleGroundHeight(city.elevation, tx, tz),
      z: tz,
      scale: scaleBase,
      tint: Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1,
    });
  };

  // 1. Trees framing both sides of the enclosed circuit & surrounding slopes
  if (city.circuitPath && city.circuitPath.length >= 2) {
    const path = city.circuitPath;
    for (let i = 0; i < path.length - 1 && treePositions.length < 320; i++) {
      const a = path[i];
      const b = path[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(1, Math.floor(len / 14));

      for (let s = 0; s < steps; s++) {
        const t = (s + 0.35) / steps;
        const bx = a.x + dx * t;
        const bz = a.z + dz * t;
        for (const side of [-1, 1]) {
          const jitter = Math.abs(Math.sin(bx * 0.17 + bz * 0.23 + side));
          // Near perimeter trees (just outside barriers) + deeper hillside trees
          const distNear = CORRIDOR_HALF_WIDTH + 4.5 + jitter * 9.5;
          tryAddTree(
            bx + nx * distNear * side,
            bz + nz * distNear * side,
            0.85 + jitter * 0.5,
            i * 7 + s * 3 + side
          );
          if ((i + s) % 2 === 0) {
            const distFar = CORRIDOR_HALF_WIDTH + 18 + ((jitter * 7.3) % 1) * 26;
            tryAddTree(
              bx + nx * distFar * side + Math.cos(i + s) * 4,
              bz + nz * distFar * side + Math.sin(i - s) * 4,
              0.95 + jitter * 0.65,
              i * 11 + s * 5 + side
            );
          }
        }
      }
    }
  }

  // 2. Place trees inside real parks
  for (const park of parks) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of park.polygon) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const step = 18;
    for (let x = minX + 6; x < maxX - 6 && treePositions.length < 400; x += step) {
      for (let z = minZ + 6; z < maxZ - 6 && treePositions.length < 400; z += step) {
        const jx = x + Math.sin(x * 0.37 + z) * 4.5;
        const jz = z + Math.cos(z * 0.41 - x) * 4.5;
        if (!pointInPolygon(jx, jz, park.polygon)) continue;
        tryAddTree(jx, jz, 0.85 + Math.abs(Math.sin(jx * 1.7 + jz)) * 0.45, jx * 0.13 + jz * 0.17);
      }
    }
  }

  // 3. Boulevard & hillside trees along city roads
  for (const road of city.roads) {
    for (let i = 0; i < road.points.length - 1 && treePositions.length < 440; i += 2) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 10) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = i % 4 === 0 ? 1 : -1;
      const offset = road.width * 0.5 + 5.0 + (i % 3) * 3.5;
      tryAddTree(
        (a.x + b.x) * 0.5 + nx * offset * side,
        (a.z + b.z) * 0.5 + nz * offset * side,
        0.82 + (i % 4) * 0.13,
        i * 0.31
      );
    }
  }

  if (treePositions.length === 0) return [];

  // Composite 4-part organic tree: Trunk + lower/mid/upper leafy foliage clusters
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 3.6, 7);
  trunkGeo.translate(0, 1.7, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x563c2d,
    roughness: 0.94,
    metalness: 0.0,
  });

  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.02,
  });

  const lowGeo = new THREE.IcosahedronGeometry(1.95, 1);
  lowGeo.scale(1.12, 0.8, 1.08);
  lowGeo.translate(0.18, 4.1, -0.1);

  const midGeo = new THREE.IcosahedronGeometry(1.55, 1);
  midGeo.scale(1.05, 0.88, 1.1);
  midGeo.translate(-0.22, 5.2, 0.15);

  const topGeo = new THREE.IcosahedronGeometry(1.12, 1);
  topGeo.scale(1.0, 0.92, 1.0);
  topGeo.translate(0.05, 6.25, 0.0);

  const count = treePositions.length;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crownsLow = new THREE.InstancedMesh(lowGeo, canopyMat, count);
  const crownsMid = new THREE.InstancedMesh(midGeo, canopyMat, count);
  const crownsTop = new THREE.InstancedMesh(topGeo, canopyMat, count);

  trunks.castShadow = true;
  crownsLow.castShadow = true;
  crownsMid.castShadow = true;
  crownsTop.castShadow = true;
  crownsLow.receiveShadow = true;
  crownsMid.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const t = treePositions[i];
    dummy.position.set(t.x, t.y - 0.2, t.z);
    dummy.rotation.set(
      (t.tint - 0.5) * 0.06,
      (i * 1.37) % (Math.PI * 2),
      ((t.tint * 3.1) % 1 - 0.5) * 0.06
    );
    dummy.scale.set(t.scale, t.scale * (0.92 + t.tint * 0.24), t.scale);
    dummy.updateMatrix();

    trunks.setMatrixAt(i, dummy.matrix);
    crownsLow.setMatrixAt(i, dummy.matrix);
    crownsMid.setMatrixAt(i, dummy.matrix);
    crownsTop.setMatrixAt(i, dummy.matrix);

    // Rich tropical olive/forest/emerald foliage palette variation
    const hue = 0.27 + (t.tint - 0.5) * 0.07;
    const sat = 0.42 + (t.tint * 0.14);
    const light = 0.25 + (t.tint * 0.09);
    color.setHSL(hue, sat, light);
    crownsLow.setColorAt(i, color);
    color.setHSL(hue + 0.01, sat, light + 0.04);
    crownsMid.setColorAt(i, color);
    color.setHSL(hue + 0.015, sat + 0.04, light + 0.08);
    crownsTop.setColorAt(i, color);
  }

  trunks.instanceMatrix.needsUpdate = true;
  crownsLow.instanceMatrix.needsUpdate = true;
  crownsMid.instanceMatrix.needsUpdate = true;
  crownsTop.instanceMatrix.needsUpdate = true;
  if (crownsLow.instanceColor) crownsLow.instanceColor.needsUpdate = true;
  if (crownsMid.instanceColor) crownsMid.instanceColor.needsUpdate = true;
  if (crownsTop.instanceColor) crownsTop.instanceColor.needsUpdate = true;

  trunks.computeBoundingSphere();
  crownsLow.computeBoundingSphere();
  crownsMid.computeBoundingSphere();
  crownsTop.computeBoundingSphere();

  return [trunks, crownsLow, crownsMid, crownsTop];
}

function buildTerrainRocks(city: CityWorldData): THREE.Object3D[] {
  const path = city.circuitPath;
  if (!path || path.length < 2) return [];

  const waters = city.areas.filter((a) => a.kind === 'water');
  const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tone: number }> = [];

  for (let i = 0; i < path.length - 1 && rocks.length < 180; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 3) continue;
    const nx = -dz / len;
    const nz = dx / len;

    for (const side of [-1, 1]) {
      const seed = Math.abs(Math.sin(a.x * 0.31 + a.z * 0.47 + side * 1.9));
      if (seed < 0.35) continue;
      const offset = CORRIDOR_HALF_WIDTH + 2.4 + seed * 11.0;
      const rx = (a.x + b.x) * 0.5 + nx * offset * side;
      const rz = (a.z + b.z) * 0.5 + nz * offset * side;
      if (!isSpotClearForNature(rx, rz, city, waters)) continue;

      const ry = sampleGroundHeight(city.elevation, rx, rz);
      rocks.push({
        x: rx,
        y: ry - 0.18,
        z: rz,
        sx: 0.65 + seed * 1.25,
        sy: 0.42 + ((seed * 3.7) % 1) * 0.72,
        sz: 0.65 + ((seed * 7.1) % 1) * 1.15,
        yaw: seed * Math.PI * 2,
        tone: seed,
      });
    }
  }

  if (rocks.length === 0) return [];

  const rockGeo = new THREE.DodecahedronGeometry(0.95, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });

  const inst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  inst.castShadow = true;
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  for (let i = 0; i < rocks.length; i++) {
    const r = rocks[i];
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set((r.tone - 0.5) * 0.4, r.yaw, ((r.tone * 2.3) % 1 - 0.5) * 0.4);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);

    // Warm ochre-gray stone variation
    color.setRGB(
      0.42 + r.tone * 0.14,
      0.39 + r.tone * 0.12,
      0.35 + r.tone * 0.1
    );
    inst.setColorAt(i, color);
  }

  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();

  return [inst];
}

function buildCheckpoints(city: CityWorldData): THREE.Group[] {
  const groups: THREE.Group[] = [];
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.7,
  });
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.4,
    metalness: 0.8,
  });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const ringGeo = new THREE.TorusGeometry(3.2, 0.24, 12, 32);
  const pillarGeo = new THREE.CylinderGeometry(0.18, 0.24, 3.6, 8);
  const beamGeo = new THREE.CylinderGeometry(2.7, 2.7, 18, 16, 1, true);

  for (const cp of city.checkpoints) {
    const g = new THREE.Group();
    const y = sampleGroundHeight(city.elevation, cp.x, cp.z);
    g.position.set(cp.x, y, cp.z);

    const ring = new THREE.Mesh(ringGeo, ringMat.clone());
    ring.position.y = 3.5;
    ring.name = 'ring';

    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-3.2, 1.8, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(3.2, 1.8, 0);

    const beam = new THREE.Mesh(beamGeo, beamMat.clone());
    beam.position.y = 9;
    beam.name = 'beam';

    g.add(ring, leftPillar, rightPillar, beam);
    groups.push(g);
  }

  return groups;
}

export function buildCityScene(
  city: CityWorldData,
  textures: ProceduralTextureSet
): BuiltCityScene {
  const group = new THREE.Group();

  const terrain = buildTerrainMesh(city, textures);
  group.add(terrain);

  for (const w of buildWaterOverlays(city)) {
    group.add(w);
  }
  for (const r of buildRoadsMeshes(city, textures)) {
    group.add(r);
  }
  for (const b of buildBuildingsMeshes(city, textures)) {
    group.add(b);
  }
  for (const t of buildInstancedTrees(city)) {
    group.add(t);
  }
  for (const rock of buildTerrainRocks(city)) {
    group.add(rock);
  }
  for (const barrier of buildRouteBarriers(city, textures.dirtMap.anisotropy || 1)) {
    group.add(barrier);
  }

  const checkpointMeshes = buildCheckpoints(city);
  for (const cp of checkpointMeshes) {
    group.add(cp);
  }

  return {
    group,
    checkpointMeshes,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    },
  };
}
