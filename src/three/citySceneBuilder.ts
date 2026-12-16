import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityRoad, CityWorldData, Point2D } from '../types/city';
import {
  DIRT_SURFACE_OFFSET,
  ROAD_SURFACE_OFFSET,
  evalDirtProfileOffset,
  evalGapJumpOffset,
  sampleBenchTerrainHeight,
  sampleDirtBermInfo,
  sampleGroundHeight,
  sampleRideSurfaceHeight,
  sampleSmoothedRoadElevation,
} from '../world/terrainMath';
import type { ProceduralTextureSet } from './proceduralTextures';
import { buildRouteBarriers, CORRIDOR_HALF_WIDTH } from './routeBarriers';
import { buildTrailAndUrbanSigns } from './worldSigns';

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
  const totalSize = 1120;
  const segs = 420;
  const geo = new THREE.PlaneGeometry(totalSize, totalSize, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const tmpColor = new THREE.Color();
  // Realistic Felipe Acosta / Miranda mountain palette: dry olive grass, chaparral scrub, reddish clay, rustic volcanic gravel
  const scrubDark = new THREE.Color('#3c522c');
  const grassOlive = new THREE.Color('#64723c');
  const soilWarm = new THREE.Color('#7d6348');
  const earthTerracotta = new THREE.Color('#8f6848');
  const rockOchre = new THREE.Color('#775a45');
  const volcanicBasalt = new THREE.Color('#3d3e42');
  const pitAbyssClay = new THREE.Color('#4d382a');
  const parkGreen = new THREE.Color('#426133');
  const waterDeep = new THREE.Color('#1f6e8c');

  const parks = city.areas.filter((a) => a.kind === 'park');
  const waters = city.areas.filter((a) => a.kind === 'water');
  const maxElev = Math.max(12, city.elevation.maxRealElevation - city.elevation.minRealElevation);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Estimate local terrain slope via finite differences for realistic earth embankment shading
    const hPx = sampleGroundHeight(city.elevation, x + 5, z);
    const hMx = sampleGroundHeight(city.elevation, x - 5, z);
    const hPz = sampleGroundHeight(city.elevation, x, z + 5);
    const hMz = sampleGroundHeight(city.elevation, x, z - 5);
    const gradX = (hPx - hMx) * 0.1;
    const gradZ = (hPz - hMz) * 0.1;
    const slope = Math.hypot(gradX, gradZ);

    // Leveled roadbed, concave berm benches & excavated jump ravines inside playable bounds
    let y = sampleBenchTerrainHeight(city.elevation, city.roads, x, z);

    // Beyond playable radius, gently roll hills down or blend into valley horizon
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

    const patchNoise =
      0.5 +
      0.28 * Math.sin(x * 0.031 + Math.cos(z * 0.025) * 1.5) +
      0.22 * Math.cos(z * 0.055 - x * 0.039);

    if (isWater) {
      y = Math.min(y, 0.3) - 1.2;
      tmpColor.copy(waterDeep);
    } else if (isPark) {
      tmpColor.copy(parkGreen).lerp(soilWarm, Math.max(0, (slope - 0.12) * 1.8) * 0.65);
    } else {
      const elevRatio = Math.min(1, Math.max(0, y / maxElev));
      // Blend exposed earthy soil and dry olive hillside grass naturally
      const dryMix = Math.min(1, Math.max(0, patchNoise * 0.92 + elevRatio * 0.18));
      tmpColor.copy(scrubDark).lerp(grassOlive, dryMix);

      // Bare soil patches even on gentle slopes so ground feels like real tierra & pasture
      const bareSoilMix = Math.min(1, Math.max(0, (patchNoise - 0.36) * 1.55));
      if (bareSoilMix > 0.01) {
        tmpColor.lerp(soilWarm, bareSoilMix * 0.68);
      }

      // Exposed terracotta clay cuts on steep terrace embankments
      const clayMix = Math.min(1, Math.max(0, (slope - 0.09) * 2.8));
      if (clayMix > 0.01) {
        tmpColor.lerp(earthTerracotta, clayMix * 0.85);
      }

      const rockMix = Math.min(1, Math.max(0, (slope - 0.32) * 2.4 + (elevRatio - 0.72) * 0.5));
      if (rockMix > 0.01) {
        tmpColor.lerp(rockOchre, rockMix * 0.65);
      }
    }

    // Road shoulders expose warm dusty earth, darker volcanic mineral scree, and dark ravine pit clay
    if (!isWater && dist <= city.worldRadius + 40) {
      let minRoadDist = Infinity;
      for (let r = 0; r < city.roads.length; r++) {
        const d = minDistToPointsPolyline(x, z, city.roads[r].points);
        if (d < minRoadDist) minRoadDist = d;
      }
      if (minRoadDist < 10.5) {
        const shoulderMix = Math.max(0, 1 - minRoadDist / 10.5);
        tmpColor.lerp(soilWarm, shoulderMix * 0.72);
        const bermInfo = sampleDirtBermInfo(city.elevation, city.roads, x, z);
        if (bermInfo.rusticFactor > 0.15) {
          tmpColor.lerp(volcanicBasalt, Math.min(0.82, bermInfo.rusticFactor * 0.78 * shoulderMix));
        }
      }
      const jumpEval = evalGapJumpOffset(city.jumpZones, x, z, true);
      if (jumpEval.inPitVoid) {
        tmpColor.lerp(pitAbyssClay, 0.85);
      } else if (jumpEval.inJumpSpan) {
        tmpColor.lerp(earthTerracotta, 0.55 * jumpEval.blendWeight);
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
    normalScale: new THREE.Vector2(1.45, 1.45),
    vertexColors: true,
    roughness: 0.92,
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

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1a759f,
    roughness: 0.16,
    metalness: 0.18,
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
  road: CityRoad,
  elevation: CityWorldData['elevation'],
  yOffset: number
): THREE.BufferGeometry | null {
  const points = road.points;
  const width = road.width;
  const isDirt = road.kind === 'dirt';
  const stepLen = isDirt ? 0.92 : 2.6;
  // Subdivide dirt roads finely so concave berm walls ("curvas huecas") & jump kickers remain silky smooth
  const dense: Array<{ x: number; z: number; segIdx: number; segT: number }> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < 0.25) continue;
    const steps = Math.max(1, Math.ceil(dist / stepLen));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        segIdx: i,
        segT: t,
      });
    }
  }
  if (points.length > 1) {
    const last = points[points.length - 1];
    dense.push({
      x: last.x,
      z: last.z,
      segIdx: points.length - 2,
      segT: 1,
    });
  }
  if (dense.length < 2) return null;

  const halfW = width / 2;
  const innerW = isDirt ? halfW + 0.15 : halfW;
  const baseSkirtOut = isDirt ? halfW + 2.85 : halfW + 0.58;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const colsPerRow = isDirt ? 13 : 4;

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
    // Right normal of travel direction (dx, dz)
    const nx = -dz / len;
    const nz = dx / len;
    const vCoord = accumDist / 12;
    const centerY = sampleSmoothedRoadElevation(elevation, road, curr.segIdx, curr.segT) + yOffset;

    if (isDirt) {
      // Gentle organic undulation ONLY on outer verge skirts beyond barriers; inside +-4.32m stays exact
      const wobbleL = Math.sin(accumDist * 0.42 + 0.7) * 0.24 + Math.cos(accumDist * 1.09) * 0.12;
      const wobbleR = Math.cos(accumDist * 0.39 - 0.5) * 0.24 + Math.sin(accumDist * 1.17) * 0.12;
      // 13 lateral columns covering Left Skirt (-5.35m) -> Berm Wall / Track (-4.32m..+4.32m) -> Right Skirt (+5.35m)
      const latOffsets = [
        -(baseSkirtOut + wobbleL),
        -4.32,
        -3.5,
        -2.65,
        -1.8,
        -0.9,
        0,
        0.9,
        1.8,
        2.65,
        3.5,
        4.32,
        baseSkirtOut + wobbleR,
      ];
      // Columns 1..11 map inside [0.17..0.83] where dirtMap alpha = 1.0 (zero soft holes inside riding bowl)
      const uCoords = [0.0, 0.17, 0.23, 0.3, 0.37, 0.435, 0.5, 0.565, 0.63, 0.7, 0.77, 0.83, 1.0];

      for (let c = 0; c < latOffsets.length; c++) {
        const lat = latOffsets[c];
        const wx = curr.x + nx * lat;
        const wz = curr.z + nz * lat;
        const jumpEval = evalGapJumpOffset(road.jumpZones, wx, wz, false);
        const prof = evalDirtProfileOffset(
          road,
          elevation,
          curr.segIdx,
          curr.segT,
          lat,
          jumpEval.blendWeight
        );

        let vy = centerY + prof.verticalDelta + jumpEval.deltaY;
        if (c === 0 || c === latOffsets.length - 1) {
          vy -= 0.56;
        }
        positions.push(wx, vy, wz);
        uvs.push(uCoords[c], vCoord);

        // Enhanced concave bowl contrast: deeper groove in trough, sunlit clay highlight climbing berm wall
        const grooveAO = Math.abs(lat) < 1.3 ? -0.07 : 0;
        const wallLiftShade = Math.max(-0.1, Math.min(0.22, prof.verticalDelta * 0.17 + grooveAO));
        const rDark = 1.0 - prof.rusticFactor * 0.44;
        const gDark = 1.0 - prof.rusticFactor * 0.42;
        const bDark = 1.0 - prof.rusticFactor * 0.38;
        const pitShade = jumpEval.inPitVoid ? 0.56 : 1.0;
        colors.push(
          Math.max(0.25, Math.min(1.16, (0.95 + wallLiftShade) * rDark * pitShade)),
          Math.max(0.25, Math.min(1.12, (0.92 + wallLiftShade * 0.9) * gDark * pitShade)),
          Math.max(0.25, Math.min(1.08, (0.88 + wallLiftShade * 0.78) * bDark * pitShade))
        );
      }
    } else {
      const lsx = curr.x - nx * baseSkirtOut;
      const lsz = curr.z - nz * baseSkirtOut;
      const lx = curr.x - nx * innerW;
      const lz = curr.z - nz * innerW;
      const rx = curr.x + nx * innerW;
      const rz = curr.z + nz * innerW;
      const rsx = curr.x + nx * baseSkirtOut;
      const rsz = curr.z + nz * baseSkirtOut;

      positions.push(
        lsx, centerY - 0.52, lsz,
        lx, centerY, lz,
        rx, centerY, rz,
        rsx, centerY - 0.52, rsz
      );
      uvs.push(
        0.01, vCoord,
        0.03, vCoord,
        0.97, vCoord,
        0.99, vCoord
      );
    }

    if (i < dense.length - 1) {
      const b0 = i * colsPerRow;
      const b1 = (i + 1) * colsPerRow;
      for (let q = 0; q < colsPerRow - 1; q++) {
        indices.push(b0 + q, b0 + q + 1, b1 + q);
        indices.push(b0 + q + 1, b1 + q + 1, b1 + q);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (isDirt) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRoadsMeshes(city: CityWorldData, textures: ProceduralTextureSet): THREE.Mesh[] {
  const asphaltGeos: THREE.BufferGeometry[] = [];
  const urbanAveGeos: THREE.BufferGeometry[] = [];
  const cycleGeos: THREE.BufferGeometry[] = [];
  const dirtGeos: THREE.BufferGeometry[] = [];

  for (const road of city.roads) {
    const isCycle = road.kind === 'cycleway';
    const isDirt = road.kind === 'dirt';
    const isSecondaryAve = road.kind === 'secondary';
    const yOffset = isDirt
      ? DIRT_SURFACE_OFFSET
      : isCycle
      ? ROAD_SURFACE_OFFSET + 0.02
      : isSecondaryAve
      ? ROAD_SURFACE_OFFSET + 0.015
      : road.kind === 'primary'
      ? ROAD_SURFACE_OFFSET + 0.01
      : ROAD_SURFACE_OFFSET;
    const geo = buildRoadRibbonGeometry(road, city.elevation, yOffset);
    if (!geo) continue;
    if (isDirt) dirtGeos.push(geo);
    else if (isCycle) cycleGeos.push(geo);
    else if (isSecondaryAve) urbanAveGeos.push(geo);
    else asphaltGeos.push(geo);
  }

  const meshes: THREE.Mesh[] = [];

  if (asphaltGeos.length > 0) {
    const merged = mergeGeometries(asphaltGeos, false);
    asphaltGeos.forEach((g) => g.dispose());
    if (merged) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.asphaltMap,
        normalMap: textures.asphaltNormalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughness: 0.84,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }

  if (urbanAveGeos.length > 0) {
    const merged = mergeGeometries(urbanAveGeos, false);
    urbanAveGeos.forEach((g) => g.dispose());
    if (merged) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.urbanAvenueMap,
        roughness: 0.82,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: -2.5,
        polygonOffsetUnits: -2.5,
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
        normalMap: textures.dirtNormalMap,
        normalScale: new THREE.Vector2(1.75, 1.75),
        roughnessMap: textures.dirtRoughnessMap,
        roughness: 0.96,
        metalness: 0.01,
        vertexColors: true,
        transparent: true,
        alphaTest: 0.08,
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      meshes.push(mesh);
    }
  }

  return meshes;
}

function buildBuildingsMeshes(city: CityWorldData, textures: ProceduralTextureSet): THREE.Mesh[] {
  if (city.buildings.length === 0) return [];

  // Multi-part realistic Urbanismo apartment blocks: facade body + weathered moss-concrete roof + concrete foundation plinth
  const facadeBuckets = new Map<string, THREE.BufferGeometry[]>();
  const roofGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];

  for (const b of city.buildings) {
    if (b.polygon.length < 3) continue;
    // Never render any building overlapping the enclosed cycling corridor
    if (city.circuitPath && city.circuitPath.length >= 2) {
      if (minDistToPointsPolyline(b.centerX, b.centerZ, city.circuitPath) < b.radius + CORRIDOR_HALF_WIDTH + 2.0) {
        continue;
      }
    }

    let minY = sampleGroundHeight(city.elevation, b.centerX, b.centerZ);
    let maxY = minY;
    for (const p of b.polygon) {
      const h = sampleGroundHeight(city.elevation, p.x, p.z);
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }

    const embedDepth = 2.4;
    const totalHeight = b.height + (maxY - minY) + embedDepth;

    const shape = new THREE.Shape();
    shape.moveTo(b.polygon[0].x, -b.polygon[0].z);
    for (let i = 1; i < b.polygon.length; i++) {
      shape.lineTo(b.polygon[i].x, -b.polygon[i].z);
    }
    shape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: totalHeight,
      bevelEnabled: false,
      steps: 1,
    });
    bodyGeo.rotateX(-Math.PI / 2);
    bodyGeo.translate(0, minY - embedDepth, 0);

    // Scale UVs cleanly so apartment stories & window bays align naturally to building size
    const uvAttr = bodyGeo.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, uvAttr.getX(i) * 0.085, uvAttr.getY(i) * 0.068);
      }
    }

    const nonIndexed = bodyGeo.index ? bodyGeo.toNonIndexed() : bodyGeo;
    if (nonIndexed !== bodyGeo) bodyGeo.dispose();

    const list = facadeBuckets.get(b.color) ?? [];
    list.push(nonIndexed);
    facadeBuckets.set(b.color, list);

    // Weathered olive-concrete roof cap & parapet rim sitting cleanly on top of each apartment block
    const roofY = minY - embedDepth + totalHeight;
    const roofGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.45,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.22,
      bevelThickness: 0.12,
    });
    roofGeo.rotateX(-Math.PI / 2);
    roofGeo.translate(0, roofY - 0.05, 0);
    const roofUv = roofGeo.attributes.uv;
    if (roofUv) {
      for (let i = 0; i < roofUv.count; i++) {
        roofUv.setXY(i, roofUv.getX(i) * 0.04, roofUv.getY(i) * 0.04);
      }
    }
    const roofNonIdx = roofGeo.index ? roofGeo.toNonIndexed() : roofGeo;
    if (roofNonIdx !== roofGeo) roofGeo.dispose();
    roofGeos.push(roofNonIdx);

    // Subtle concrete ground plinth collar
    const plinthGeo = new THREE.ExtrudeGeometry(shape, {
      depth: maxY - minY + embedDepth + 0.65,
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: 0.28,
      bevelThickness: 0.14,
    });
    plinthGeo.rotateX(-Math.PI / 2);
    plinthGeo.translate(0, minY - embedDepth, 0);
    const plinthNonIdx = plinthGeo.index ? plinthGeo.toNonIndexed() : plinthGeo;
    if (plinthNonIdx !== plinthGeo) plinthGeo.dispose();
    plinthGeos.push(plinthNonIdx);
  }

  const meshes: THREE.Mesh[] = [];
  for (const [hexColor, geos] of facadeBuckets.entries()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hexColor),
      map: textures.buildingFacadeMap,
      roughness: 0.78,
      metalness: 0.06,
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }

  if (roofGeos.length > 0) {
    const mergedRoofs = mergeGeometries(roofGeos, false);
    roofGeos.forEach((g) => g.dispose());
    if (mergedRoofs) {
      const mat = new THREE.MeshStandardMaterial({
        map: textures.roofMap,
        roughness: 0.92,
        metalness: 0.03,
      });
      const mesh = new THREE.Mesh(mergedRoofs, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
  }

  if (plinthGeos.length > 0) {
    const mergedPlinths = mergeGeometries(plinthGeos, false);
    plinthGeos.forEach((g) => g.dispose());
    if (mergedPlinths) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x6b7075,
        roughness: 0.9,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(mergedPlinths, mat);
      mesh.receiveShadow = true;
      meshes.push(mesh);
    }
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

function perturbOrganicFoliageGeometry(geo: THREE.BufferGeometry, amount: number, seedOffset: number): void {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 3.7 + y * 2.9 + seedOffset) *
      Math.cos(z * 3.3 - y * 2.1 + seedOffset * 0.7);
    const scale = 1 + n * amount;
    pos.setXYZ(i, x * scale, y * (1 + n * amount * 0.45), z * scale);
  }
  geo.computeVertexNormals();
}

function buildInstancedTrees(
  city: CityWorldData,
  textures: ProceduralTextureSet
): THREE.Object3D[] {
  const treePositions: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
  const bushPositions: Array<{ x: number; y: number; z: number; scale: number; tint: number }> = [];
  const parks = city.areas.filter((a) => a.kind === 'park');
  const waters = city.areas.filter((a) => a.kind === 'water');
  const maxTrees = 720;

  // Spatial bucket index for O(1) tree spacing checks
  const cellSize = 4.6;
  const gridBuckets = new Map<string, Array<{ x: number; z: number }>>();

  const tryAddTree = (tx: number, tz: number, scaleBase: number, seed: number) => {
    if (treePositions.length >= maxTrees) return;
    if (!isSpotClearForNature(tx, tz, city, waters)) return;
    const cx = Math.floor(tx / cellSize);
    const cz = Math.floor(tz / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cell = gridBuckets.get(`${cx + dx},${cz + dz}`);
        if (!cell) continue;
        for (const existing of cell) {
          if (Math.hypot(tx - existing.x, tz - existing.z) < 4.5) return;
        }
      }
    }
    const key = `${cx},${cz}`;
    const arr = gridBuckets.get(key) ?? [];
    arr.push({ x: tx, z: tz });
    gridBuckets.set(key, arr);

    const ty = sampleBenchTerrainHeight(city.elevation, city.roads, tx, tz);
    const tint = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
    treePositions.push({
      x: tx,
      y: ty,
      z: tz,
      scale: scaleBase,
      tint,
    });

    if (bushPositions.length < 380 && (treePositions.length % 2 === 0 || tint > 0.55)) {
      const bx = tx + Math.cos(seed * 4.3) * 1.6;
      const bz = tz + Math.sin(seed * 4.3) * 1.6;
      if (isSpotClearForNature(bx, bz, city, waters)) {
        bushPositions.push({
          x: bx,
          y: sampleBenchTerrainHeight(city.elevation, city.roads, bx, bz),
          z: bz,
          scale: 0.75 + tint * 0.65,
          tint,
        });
      }
    }
  };

  // 1. Dense forest framing both sides of the enclosed cycling path & slopes
  if (city.circuitPath && city.circuitPath.length >= 2) {
    const path = city.circuitPath;
    for (let i = 0; i < path.length - 1 && treePositions.length < 440; i++) {
      const a = path[i];
      const b = path[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(1, Math.floor(len / 8.5));

      for (let s = 0; s < steps; s++) {
        const t = (s + 0.35) / steps;
        const bx = a.x + dx * t;
        const bz = a.z + dz * t;
        for (const side of [-1, 1]) {
          const jitter = Math.abs(Math.sin(bx * 0.17 + bz * 0.23 + side));
          const distNear = CORRIDOR_HALF_WIDTH + 3.6 + jitter * 7.5;
          tryAddTree(
            bx + nx * distNear * side,
            bz + nz * distNear * side,
            0.88 + jitter * 0.55,
            i * 7 + s * 3 + side
          );
          const distMid = CORRIDOR_HALF_WIDTH + 13.5 + ((jitter * 5.7) % 1) * 14;
          tryAddTree(
            bx + nx * distMid * side + Math.cos(i + s) * 3.5,
            bz + nz * distMid * side + Math.sin(i - s) * 3.5,
            0.95 + jitter * 0.65,
            i * 11 + s * 5 + side
          );
          if ((i + s) % 2 === 0) {
            const distFar = CORRIDOR_HALF_WIDTH + 30 + ((jitter * 9.3) % 1) * 28;
            tryAddTree(
              bx + nx * distFar * side + Math.sin(i * 1.7 + s) * 5,
              bz + nz * distFar * side + Math.cos(i * 1.3 - s) * 5,
              1.0 + jitter * 0.7,
              i * 17 + s * 9 + side
            );
          }
        }
      }
    }
  }

  // 2. Dense woodland inside real forest parks (bosque norte & bosque sur)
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
    const step = 14;
    for (let x = minX + 5; x < maxX - 5 && treePositions.length < 620; x += step) {
      for (let z = minZ + 5; z < maxZ - 5 && treePositions.length < 620; z += step) {
        const jx = x + Math.sin(x * 0.37 + z) * 4.8;
        const jz = z + Math.cos(z * 0.41 - x) * 4.8;
        if (!pointInPolygon(jx, jz, park.polygon)) continue;
        tryAddTree(jx, jz, 0.88 + Math.abs(Math.sin(jx * 1.7 + jz)) * 0.55, jx * 0.13 + jz * 0.17);
      }
    }
  }

  // 3. Natural wooded mountain pockets surrounding the Urbanismo & ravines
  for (let gx = -440; gx <= 380 && treePositions.length < maxTrees; gx += 22) {
    for (let gz = -360; gz <= 260 && treePositions.length < maxTrees; gz += 22) {
      const forestPatch = Math.sin(gx * 0.019 + 0.7) * Math.cos(gz * 0.023 - 0.4);
      if (forestPatch < -0.15) continue;
      const jx = gx + Math.sin(gx * 0.31 + gz * 0.19) * 7.5;
      const jz = gz + Math.cos(gz * 0.29 - gx * 0.21) * 7.5;
      tryAddTree(jx, jz, 0.9 + Math.abs(forestPatch) * 0.55, gx * 0.09 + gz * 0.11);
    }
  }

  // 4. Boulevard & hillside trees along city roads
  for (const road of city.roads) {
    for (let i = 0; i < road.points.length - 1 && treePositions.length < maxTrees; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 8) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const side = i % 2 === 0 ? 1 : -1;
      const offset = road.width * 0.5 + 4.8 + (i % 3) * 3.5;
      tryAddTree(
        (a.x + b.x) * 0.5 + nx * offset * side,
        (a.z + b.z) * 0.5 + nz * offset * side,
        0.84 + (i % 4) * 0.13,
        i * 0.31
      );
    }
  }

  if (treePositions.length === 0) return [];

  // Split trees into tropical broadleaf canopies + mountain pines matching real slopes
  const broadTrees = treePositions.filter((_, idx) => idx % 3 !== 0);
  const pineTrees = treePositions.filter((_, idx) => idx % 3 === 0);

  const objects: THREE.Object3D[] = [];
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x8f755d,
    map: textures.barkMap,
    roughness: 0.95,
    metalness: 0.0,
  });
  const broadCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.leafCanopyMap,
    roughness: 0.88,
    metalness: 0.01,
  });
  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.pineNeedleMap,
    roughness: 0.9,
    metalness: 0.01,
  });

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  if (broadTrees.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.36, 3.8, 7);
    trunkGeo.translate(0, 1.8, 0);

    const lowGeo = new THREE.IcosahedronGeometry(2.0, 2);
    lowGeo.scale(1.18, 0.76, 1.12);
    perturbOrganicFoliageGeometry(lowGeo, 0.16, 1.2);
    lowGeo.translate(0.18, 4.15, -0.1);

    const midGeo = new THREE.IcosahedronGeometry(1.58, 2);
    midGeo.scale(1.08, 0.84, 1.14);
    perturbOrganicFoliageGeometry(midGeo, 0.16, 2.7);
    midGeo.translate(-0.24, 5.28, 0.16);

    const topGeo = new THREE.IcosahedronGeometry(1.16, 2);
    topGeo.scale(1.02, 0.88, 1.02);
    perturbOrganicFoliageGeometry(topGeo, 0.15, 4.1);
    topGeo.translate(0.06, 6.32, 0.0);

    const mergedCanopyGeo = mergeGeometries([lowGeo, midGeo, topGeo], false);
    lowGeo.dispose();
    midGeo.dispose();
    topGeo.dispose();

    if (mergedCanopyGeo) {
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, broadTrees.length);
      const canopies = new THREE.InstancedMesh(mergedCanopyGeo, broadCanopyMat, broadTrees.length);
      trunks.castShadow = true;
      trunks.receiveShadow = true;
      canopies.castShadow = true;
      canopies.receiveShadow = true;

      for (let i = 0; i < broadTrees.length; i++) {
        const t = broadTrees[i];
        dummy.position.set(t.x, t.y - 0.2, t.z);
        dummy.rotation.set(
          (t.tint - 0.5) * 0.06,
          (i * 1.37) % (Math.PI * 2),
          ((t.tint * 3.1) % 1 - 0.5) * 0.06
        );
        dummy.scale.set(t.scale, t.scale * (0.94 + t.tint * 0.25), t.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        canopies.setMatrixAt(i, dummy.matrix);

        // Warm sun-kissed olive & chaparral foliage variation
        const hue = 0.23 + (t.tint - 0.5) * 0.06;
        const sat = 0.42 + t.tint * 0.16;
        const light = 0.48 + t.tint * 0.16;
        color.setHSL(hue, sat, light);
        canopies.setColorAt(i, color);
      }

      trunks.instanceMatrix.needsUpdate = true;
      canopies.instanceMatrix.needsUpdate = true;
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      canopies.computeBoundingSphere();
      objects.push(trunks, canopies);
    }
  }

  if (pineTrees.length > 0) {
    const pTrunkGeo = new THREE.CylinderGeometry(0.12, 0.3, 4.8, 7);
    pTrunkGeo.translate(0, 2.3, 0);

    // 5 organic irregular pine needle tiers for tall mountain conifer silhouette
    const pineTiers: THREE.BufferGeometry[] = [];
    const tierSpecs: Array<[number, number, number]> = [
      [2.15, 2.5, 3.6],
      [1.82, 2.35, 5.0],
      [1.46, 2.2, 6.3],
      [1.08, 1.95, 7.5],
      [0.68, 1.65, 8.6],
    ];
    for (let ti = 0; ti < tierSpecs.length; ti++) {
      const [rad, h, ty] = tierSpecs[ti];
      const cone = new THREE.ConeGeometry(rad, h, 10, 2);
      perturbOrganicFoliageGeometry(cone, 0.14, ti * 1.7 + 0.5);
      cone.translate(0, ty, 0);
      pineTiers.push(cone);
    }
    const mergedPineGeo = mergeGeometries(pineTiers, false);
    pineTiers.forEach((g) => g.dispose());

    if (mergedPineGeo) {
      const pTrunks = new THREE.InstancedMesh(pTrunkGeo, trunkMat, pineTrees.length);
      const pCanopies = new THREE.InstancedMesh(mergedPineGeo, pineCanopyMat, pineTrees.length);
      pTrunks.castShadow = true;
      pTrunks.receiveShadow = true;
      pCanopies.castShadow = true;
      pCanopies.receiveShadow = true;

      for (let i = 0; i < pineTrees.length; i++) {
        const t = pineTrees[i];
        dummy.position.set(t.x, t.y - 0.2, t.z);
        dummy.rotation.set(
          (t.tint - 0.5) * 0.05,
          (i * 1.91) % (Math.PI * 2),
          ((t.tint * 2.7) % 1 - 0.5) * 0.05
        );
        dummy.scale.set(t.scale * 0.94, t.scale * (1.06 + t.tint * 0.3), t.scale * 0.94);
        dummy.updateMatrix();
        pTrunks.setMatrixAt(i, dummy.matrix);
        pCanopies.setMatrixAt(i, dummy.matrix);

        const hue = 0.25 + (t.tint - 0.5) * 0.05;
        const sat = 0.38 + t.tint * 0.14;
        const light = 0.44 + t.tint * 0.16;
        color.setHSL(hue, sat, light);
        pCanopies.setColorAt(i, color);
      }

      pTrunks.instanceMatrix.needsUpdate = true;
      pCanopies.instanceMatrix.needsUpdate = true;
      if (pCanopies.instanceColor) pCanopies.instanceColor.needsUpdate = true;
      pTrunks.computeBoundingSphere();
      pCanopies.computeBoundingSphere();
      objects.push(pTrunks, pCanopies);
    }
  }

  if (bushPositions.length > 0) {
    const bushGeo = new THREE.IcosahedronGeometry(0.95, 1);
    bushGeo.scale(1.25, 0.72, 1.2);
    perturbOrganicFoliageGeometry(bushGeo, 0.18, 5.2);
    bushGeo.translate(0, 0.42, 0);
    const bushInst = new THREE.InstancedMesh(bushGeo, broadCanopyMat, bushPositions.length);
    bushInst.castShadow = false;
    bushInst.receiveShadow = true;

    for (let i = 0; i < bushPositions.length; i++) {
      const b = bushPositions[i];
      dummy.position.set(b.x, b.y - 0.1, b.z);
      dummy.rotation.set(0, (i * 2.13) % (Math.PI * 2), 0);
      dummy.scale.set(b.scale, b.scale * (0.85 + b.tint * 0.3), b.scale);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);

      color.setHSL(0.24 + (b.tint - 0.5) * 0.05, 0.42, 0.44 + b.tint * 0.16);
      bushInst.setColorAt(i, color);
    }

    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    bushInst.computeBoundingSphere();
    objects.push(bushInst);
  }

  return objects;
}

function buildTracksideGrassTufts(
  city: CityWorldData,
  textures: ProceduralTextureSet
): THREE.Object3D[] {
  const path = city.circuitPath;
  if (!path || path.length < 2) return [];

  const tufts: Array<{ x: number; y: number; z: number; yaw: number; scale: number; tint: number }> = [];
  for (let i = 0; i < path.length - 1 && tufts.length < 1050; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1.5) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const steps = Math.max(1, Math.floor(len / 2.8));
    for (let s = 0; s < steps && tufts.length < 1050; s++) {
      const t = (s + 0.3) / steps;
      const bx = a.x + dx * t;
      const bz = a.z + dz * t;
      for (const side of [-1, 1]) {
        const seed = Math.abs(Math.sin(bx * 0.37 + bz * 0.29 + side * 2.3));
        const offset = CORRIDOR_HALF_WIDTH + 0.1 + seed * 3.45;
        const gx = bx + nx * offset * side;
        const gz = bz + nz * offset * side;
        const jumpHit = evalGapJumpOffset(city.jumpZones, gx, gz, false);
        if (jumpHit.inPitVoid) continue;
        const gy = Math.max(
          sampleBenchTerrainHeight(city.elevation, city.roads, gx, gz),
          sampleRideSurfaceHeight(city.elevation, city.roads, gx, gz)
        );
        tufts.push({
          x: gx,
          y: gy - 0.04,
          z: gz,
          yaw: seed * Math.PI * 2,
          scale: 0.7 + seed * 0.75,
          tint: seed,
        });
      }
    }
  }

  if (tufts.length === 0) return [];

  const p1 = new THREE.PlaneGeometry(0.95, 0.62);
  p1.translate(0, 0.3, 0);
  const p2 = new THREE.PlaneGeometry(0.95, 0.62);
  p2.rotateY(Math.PI * 0.42);
  p2.translate(0, 0.3, 0);
  const tuftGeo = mergeGeometries([p1, p2], false);
  p1.dispose();
  p2.dispose();
  if (!tuftGeo) return [];

  const tuftMat = new THREE.MeshStandardMaterial({
    map: textures.grassTuftMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
  });

  const inst = new THREE.InstancedMesh(tuftGeo, tuftMat, tufts.length);
  inst.castShadow = false;
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < tufts.length; i++) {
    const tf = tufts[i];
    dummy.position.set(tf.x, tf.y, tf.z);
    dummy.rotation.set(0, tf.yaw, 0);
    dummy.scale.set(tf.scale, tf.scale * (0.88 + tf.tint * 0.34), tf.scale);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);

    color.setHSL(0.2 + (tf.tint - 0.5) * 0.06, 0.35 + tf.tint * 0.14, 0.68 + tf.tint * 0.22);
    inst.setColorAt(i, color);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();

  return [inst];
}

function buildUrbanismoLandmarks(city: CityWorldData): THREE.Object3D[] {
  const objects: THREE.Object3D[] = [];

  // 1. Redoma Comuna Roundabout Central Island + Iconic Spreading Shade Tree (image_db2657ee.png)
  const rx = 105;
  const rz = 4;
  const ry = sampleRideSurfaceHeight(city.elevation, city.roads, rx, rz);
  const roundabout = new THREE.Group();
  roundabout.position.set(rx, ry, rz);

  const curbMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(5.2, 5.5, 0.55, 24),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.88 })
  );
  curbMesh.position.y = 0.15;
  curbMesh.receiveShadow = true;

  const lawnMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(4.6, 4.6, 0.25, 24),
    new THREE.MeshStandardMaterial({ color: 0x456b32, roughness: 0.94 })
  );
  lawnMesh.position.y = 0.38;
  lawnMesh.receiveShadow = true;

  const samanTrunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.72, 4.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.95 })
  );
  samanTrunk.position.y = 2.4;

  const c1 = new THREE.IcosahedronGeometry(3.8, 1);
  c1.scale(1.45, 0.55, 1.35);
  c1.translate(0, 5.4, 0);
  const c2 = new THREE.IcosahedronGeometry(2.6, 1);
  c2.scale(1.3, 0.58, 1.25);
  c2.translate(-2.2, 4.7, 1.4);
  const c3 = new THREE.IcosahedronGeometry(2.5, 1);
  c3.scale(1.28, 0.56, 1.28);
  c3.translate(2.3, 4.8, -1.2);
  const mergedSamanCrown = mergeGeometries([c1, c2, c3], false);
  c1.dispose();
  c2.dispose();
  c3.dispose();
  if (mergedSamanCrown) {
    const crownMesh = new THREE.Mesh(
      mergedSamanCrown,
      new THREE.MeshStandardMaterial({ color: 0x2f5425, roughness: 0.88 })
    );
    crownMesh.castShadow = true;
    crownMesh.receiveShadow = true;
    roundabout.add(crownMesh);
  }
  roundabout.add(curbMesh, lawnMesh, samanTrunk);
  objects.push(roundabout);

  // 2. White Community Event Tents (Carpas Blancas) along Comuna plaza (image_db2657ee.png)
  const tentSpots = [
    { x: 84, z: 6, rot: 0.22 },
    { x: 90, z: 14, rot: 0.25 },
    { x: 76, z: 14, rot: 0.18 },
    { x: 118, z: 10, rot: -0.3 },
  ];
  const tentRoofMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.65,
    metalness: 0.05,
  });
  const tentPoleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 });
  const tentRoofGeo = new THREE.ConeGeometry(3.1, 1.45, 4);
  tentRoofGeo.rotateY(Math.PI / 4);
  const tentLegGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.3, 6);

  for (const ts of tentSpots) {
    const ty = sampleBenchTerrainHeight(city.elevation, city.roads, ts.x, ts.z);
    const tent = new THREE.Group();
    tent.position.set(ts.x, ty, ts.z);
    tent.rotation.y = ts.rot;
    const roof = new THREE.Mesh(tentRoofGeo, tentRoofMat);
    roof.position.y = 2.95;
    roof.castShadow = true;
    tent.add(roof);
    for (const lx of [-1.75, 1.75]) {
      for (const lz of [-1.75, 1.75]) {
        const leg = new THREE.Mesh(tentLegGeo, tentPoleMat);
        leg.position.set(lx, 1.15, lz);
        tent.add(leg);
      }
    }
    objects.push(tent);
  }

  // 3. High-Voltage Steel Lattice Transmission Tower overlooking Terraza D & Urbanismo (image_db2657ee.png)
  const tx = 315;
  const tz = -52;
  const ty = sampleBenchTerrainHeight(city.elevation, city.roads, tx, tz);
  const tower = new THREE.Group();
  tower.position.set(tx, ty - 0.5, tz);
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.42,
    metalness: 0.78,
    wireframe: true,
  });
  const solidSteelMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.45,
    metalness: 0.75,
  });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 3.8, 36, 4, 8), steelMat);
  mast.position.y = 18;
  const crossArm1 = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.7, 1.2), solidSteelMat);
  crossArm1.position.y = 26;
  const crossArm2 = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.6, 1.0), solidSteelMat);
  crossArm2.position.y = 32;
  tower.add(mast, crossArm1, crossArm2);
  objects.push(tower);

  // 4. Boulevard Streetlight Poles along Av. Urbanismo Felipe Acosta
  const ave = city.roads.find((r) => r.id === 'fa-av-acosta');
  if (ave && ave.points.length >= 2) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.13, 6.2, 6);
    const armGeo = new THREE.BoxGeometry(1.4, 0.1, 0.1);
    const bulbGeo = new THREE.BoxGeometry(0.42, 0.12, 0.24);

    for (let i = 0; i < ave.points.length - 1; i++) {
      const a = ave.points[i];
      const b = ave.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const px = (a.x + b.x) * 0.5 + nx * (ave.width * 0.5 + 0.75);
      const pz = (a.z + b.z) * 0.5 + nz * (ave.width * 0.5 + 0.75);
      const py = sampleBenchTerrainHeight(city.elevation, city.roads, px, pz);

      const post = new THREE.Group();
      post.position.set(px, py, pz);
      post.rotation.y = Math.atan2(-dx, -dz);

      const shaft = new THREE.Mesh(poleGeo, poleMat);
      shaft.position.y = 3.1;
      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(-0.65, 6.1, 0);
      const bulb = new THREE.Mesh(bulbGeo, lampMat);
      bulb.position.set(-1.25, 6.02, 0);
      post.add(shaft, arm, bulb);
      objects.push(post);
    }
  }

  return objects;
}

function buildTerrainRocks(city: CityWorldData): THREE.Object3D[] {
  const path = city.circuitPath;
  if (!path || path.length < 2) return [];

  const waters = city.areas.filter((a) => a.kind === 'water');
  const rocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tone: number; rustic: number }> = [];

  for (let i = 0; i < path.length - 1 && rocks.length < 210; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 2.2) continue;
    const nx = -dz / len;
    const nz = dx / len;

    for (const side of [-1, 1]) {
      const seed = Math.abs(Math.sin(a.x * 0.31 + a.z * 0.47 + side * 1.9));
      if (seed < 0.28) continue;
      const offset = CORRIDOR_HALF_WIDTH + 0.85 + seed * 7.5;
      const rx = (a.x + b.x) * 0.5 + nx * offset * side;
      const rz = (a.z + b.z) * 0.5 + nz * offset * side;
      if (!isSpotClearForNature(rx, rz, city, waters)) continue;
      const jHit = evalGapJumpOffset(city.jumpZones, rx, rz, false);
      if (jHit.inJumpSpan && jHit.absLat < 3.4) continue;

      const bermInfo = sampleDirtBermInfo(city.elevation, city.roads, rx, rz);
      const ry = sampleBenchTerrainHeight(city.elevation, city.roads, rx, rz);
      rocks.push({
        x: rx,
        y: ry - 0.16,
        z: rz,
        sx: 0.65 + seed * 1.25,
        sy: 0.42 + ((seed * 3.7) % 1) * 0.72,
        sz: 0.65 + ((seed * 7.1) % 1) * 1.15,
        yaw: seed * Math.PI * 2,
        tone: seed,
        rustic: bermInfo.rusticFactor,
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
  inst.castShadow = false;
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

    const darkMin = 1 - r.rustic * 0.36;
    color.setRGB(
      (0.42 + r.tone * 0.14) * darkMin,
      (0.39 + r.tone * 0.12) * darkMin,
      (0.35 + r.tone * 0.1) * darkMin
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
    const y = sampleRideSurfaceHeight(city.elevation, city.roads, cp.x, cp.z);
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

function createGateBannerTexture(label: string, accentColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);

  // Checkered borders on left & right
  const sq = 16;
  for (let side = 0; side < 2; side++) {
    const startX = side === 0 ? 0 : 416;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 6; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#1e293b';
        ctx.fillRect(startX + c * sq, r * sq, sq, sq);
      }
    }
  }

  ctx.fillStyle = accentColor;
  ctx.fillRect(96, 8, 320, 8);
  ctx.fillRect(96, 112, 320, 8);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckeredLineTexture(primary: string, secondary: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = 256 / cols;
  const ch = 64 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? primary : secondary;
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGateArch(
  x: number,
  z: number,
  heading: number,
  city: CityWorldData,
  label: string,
  accentHex: string,
  linePrimary: string,
  lineSecondary: string
): THREE.Group {
  const g = new THREE.Group();
  const y = sampleRideSurfaceHeight(city.elevation, city.roads, x, z);
  g.position.set(x, y, z);
  g.rotation.y = heading;

  const span = 7.6;
  const timberPostMat = new THREE.MeshStandardMaterial({
    color: 0x26211e,
    roughness: 0.78,
    metalness: 0.18,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    map: createGateBannerTexture(label, accentHex),
    roughness: 0.48,
    metalness: 0.08,
  });
  const lineMat = new THREE.MeshStandardMaterial({
    map: createCheckeredLineTexture(linePrimary, lineSecondary),
    transparent: true,
    opacity: 0.82,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const tireStackMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.88,
    metalness: 0.06,
  });
  const hayMat = new THREE.MeshStandardMaterial({
    color: 0xc29642,
    roughness: 0.95,
    metalness: 0.0,
  });

  // Heavy square timber/steel gantry posts with diagonal corner braces
  const postGeo = new THREE.BoxGeometry(0.32, 4.6, 0.32);
  const leftPost = new THREE.Mesh(postGeo, timberPostMat);
  leftPost.position.set(-span / 2, 2.25, 0);
  leftPost.castShadow = true;
  leftPost.receiveShadow = true;

  const rightPost = new THREE.Mesh(postGeo, timberPostMat);
  rightPost.position.set(span / 2, 2.25, 0);
  rightPost.castShadow = true;
  rightPost.receiveShadow = true;

  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.7, 0.24, 0.3), timberPostMat);
  topBeam.position.set(0, 4.55, 0);
  topBeam.castShadow = true;

  const banner = new THREE.Mesh(new THREE.BoxGeometry(span + 0.45, 1.18, 0.18), bannerMat);
  banner.position.set(0, 3.92, 0);
  banner.castShadow = true;

  // Stacked safety tires beside the posts & golden hay bales flanking the approach
  const tireGeo = new THREE.TorusGeometry(0.32, 0.14, 10, 18);
  tireGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    for (let t = 0; t < 2; t++) {
      const tire = new THREE.Mesh(tireGeo, tireStackMat);
      tire.position.set(side * (span / 2 - 0.42), 0.14 + t * 0.26, 0.28);
      tire.castShadow = true;
      tire.receiveShadow = true;
      g.add(tire);
    }
    const hay = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 1.35), hayMat);
    hay.position.set(side * (span / 2 + 0.65), 0.28, -2.2);
    hay.rotation.y = side * 0.18;
    hay.castShadow = true;
    hay.receiveShadow = true;
    g.add(hay);
  }

  const groundStrip = new THREE.Mesh(new THREE.PlaneGeometry(span - 0.8, 1.25), lineMat);
  groundStrip.rotation.x = -Math.PI / 2;
  groundStrip.position.set(0, 0.035, 0);
  groundStrip.receiveShadow = true;
  groundStrip.renderOrder = 3;

  g.add(leftPost, rightPost, topBeam, banner, groundStrip);
  return g;
}

function buildStartAndFinishGates(city: CityWorldData): THREE.Group[] {
  const gates: THREE.Group[] = [];
  const path = city.circuitPath;
  if (!path || path.length < 4) return gates;

  // 1. Start Line (Línea de Inicio) placed 14m ahead of spawn along initial heading so all 4 grid rows sit clearly behind it
  const sHeading = city.spawn.heading;
  const fx = -Math.sin(sHeading);
  const fz = -Math.cos(sHeading);
  gates.push(
    buildGateArch(
      city.spawn.x + fx * 14.0,
      city.spawn.z + fz * 14.0,
      sHeading,
      city,
      'INICIO · LA FUGA',
      '#10b981',
      '#f8fafc',
      '#10b981'
    )
  );

  // 2. Finish Line (Meta · Salida) placed at final checkpoint arrival
  const lastCp = city.checkpoints[city.checkpoints.length - 1];
  const prevRef = path[path.length - 3] ?? path[0];
  if (lastCp) {
    const fdx = lastCp.x - prevRef.x;
    const fdz = lastCp.z - prevRef.z;
    const fHeading = Math.hypot(fdx, fdz) > 0.5 ? Math.atan2(-fdx, -fdz) : sHeading;
    gates.push(
      buildGateArch(
        lastCp.x,
        lastCp.z,
        fHeading,
        city,
        'META · SALIDA',
        '#f59e0b',
        '#ffffff',
        '#0f172a'
      )
    );
  }

  return gates;
}

function createWaterPuddleTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Soft outer mud-soaked perimeter fading cleanly into trail dirt
  const mudGrad = ctx.createRadialGradient(128, 128, 36, 128, 128, 124);
  mudGrad.addColorStop(0, 'rgba(20, 78, 99, 0.94)');
  mudGrad.addColorStop(0.55, 'rgba(30, 102, 128, 0.86)');
  mudGrad.addColorStop(0.78, 'rgba(54, 44, 34, 0.72)');
  mudGrad.addColorStop(0.92, 'rgba(72, 54, 38, 0.36)');
  mudGrad.addColorStop(1, 'rgba(72, 54, 38, 0)');
  ctx.fillStyle = mudGrad;
  ctx.fillRect(0, 0, 256, 256);

  // Organic puddle lobes + subtle sky sheen & ripple rings
  ctx.fillStyle = 'rgba(56, 152, 189, 0.42)';
  ctx.beginPath();
  ctx.ellipse(116, 120, 62, 46, 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(224, 242, 254, 0.36)';
  ctx.lineWidth = 2.2;
  for (const r of [24, 42, 62]) {
    ctx.beginPath();
    ctx.ellipse(128, 128, r, r * 0.78, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, anisotropy);
  return tex;
}

function createStonePathTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Irregular eroded earth & crushed-gravel soil bed matching the brown circuit dirt (never a flat grey rectangle)
  const bedGrad = ctx.createLinearGradient(0, 0, 256, 0);
  bedGrad.addColorStop(0, 'rgba(94, 76, 56, 0)');
  bedGrad.addColorStop(0.22, 'rgba(96, 77, 57, 0.56)');
  bedGrad.addColorStop(0.5, 'rgba(84, 67, 49, 0.68)');
  bedGrad.addColorStop(0.78, 'rgba(96, 77, 57, 0.56)');
  bedGrad.addColorStop(1, 'rgba(94, 76, 56, 0)');
  ctx.fillStyle = bedGrad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle dark dirt crevices and crushed mineral grit around embedded cobbles
  for (let i = 0; i < 240; i++) {
    const px = 28 + ((i * 73) % 200);
    const py = 10 + ((i * 137) % 236);
    const rx = 3 + (i % 6);
    const ry = 2 + ((i * 3) % 4);
    const dark = i % 3 === 0;
    ctx.fillStyle = dark ? 'rgba(54, 42, 30, 0.45)' : 'rgba(138, 120, 98, 0.34)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, (i % 6) * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  // Organic ragged fade at ends & flanks
  ctx.globalCompositeOperation = 'destination-in';
  const endFade = ctx.createLinearGradient(0, 0, 0, 256);
  endFade.addColorStop(0, 'rgba(255,255,255,0)');
  endFade.addColorStop(0.14, 'rgba(255,255,255,0.92)');
  endFade.addColorStop(0.86, 'rgba(255,255,255,0.92)');
  endFade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = endFade;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, anisotropy);
  return tex;
}

function createSculptedRockGeometry(radius: number, seedOffset: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / (radius || 1);
    const ny = y / (radius || 1);
    const nz = z / (radius || 1);
    const crag =
      1 +
      Math.sin(nx * 4.3 + seedOffset) * 0.18 +
      Math.cos(nz * 4.9 - seedOffset * 0.8) * 0.16 +
      Math.sin((nx + nz) * 6.2 + ny * 3.1) * 0.09;
    x *= crag;
    z *= crag;
    // Flatten underside slightly so rock sits embedded naturally into dirt trail
    y = y < 0 ? y * 0.52 : y * (0.78 + crag * 0.18);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildConformedStripGeometry(
  city: CityWorldData,
  cx: number,
  cz: number,
  heading: number,
  length: number,
  width: number,
  yOffset: number,
  segL = 12,
  segW = 6
): THREE.BufferGeometry {
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = -Math.sin(heading);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let il = 0; il <= segL; il++) {
    const u = il / segL;
    const lon = (u - 0.5) * length;
    for (let iw = 0; iw <= segW; iw++) {
      const v = iw / segW;
      const lat = (v - 0.5) * width;
      const wx = cx + fx * lon + rx * lat;
      const wz = cz + fz * lon + rz * lat;
      const wy = sampleRideSurfaceHeight(city.elevation, city.roads, wx, wz) + yOffset;
      positions.push(wx, wy, wz);
      uvs.push(v, u);
    }
  }

  const stride = segW + 1;
  for (let il = 0; il < segL; il++) {
    for (let iw = 0; iw < segW; iw++) {
      const a = il * stride + iw;
      const b = (il + 1) * stride + iw;
      const c = il * stride + (iw + 1);
      const d = (il + 1) * stride + (iw + 1);
      indices.push(a, c, b, c, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildTerrainHazards(
  city: CityWorldData,
  textures: ProceduralTextureSet
): { objects: THREE.Object3D[]; textures: THREE.Texture[] } {
  const anisotropy = textures.dirtMap.anisotropy || 1;
  const objects: THREE.Object3D[] = [];
  const outTextures: THREE.Texture[] = [];
  const hazards = city.hazards ?? [];
  if (hazards.length === 0) return { objects, textures: outTextures };

  const waterTex = createWaterPuddleTexture(anisotropy);
  const stoneBedTex = createStonePathTexture(anisotropy);
  outTextures.push(waterTex, stoneBedTex);

  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    transparent: true,
    roughness: 0.08,
    metalness: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -7,
    polygonOffsetUnits: -7,
    side: THREE.DoubleSide,
  });

  const stoneBedMat = new THREE.MeshStandardMaterial({
    map: stoneBedTex,
    transparent: true,
    roughness: 0.96,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
    side: THREE.DoubleSide,
  });

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.rockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.88,
    metalness: 0.04,
  });

  // 3 distinct sculpted procedural rock archetypes (river cobbles, angular trail boulders, crushed stones)
  const rockGeoLarge = createSculptedRockGeometry(0.24, 1.3);
  const rockGeoMed = createSculptedRockGeometry(0.18, 3.7);
  const rockGeoSmall = createSculptedRockGeometry(0.11, 5.9);

  const dummy = new THREE.Object3D();
  const stoneColor = new THREE.Color();

  const stoneZones = hazards.filter((h) => h.kind === 'stones');
  const largePerZone = 75;
  const medPerZone = 95;
  const smallPerZone = 110;

  let largeInst: THREE.InstancedMesh | null = null;
  let medInst: THREE.InstancedMesh | null = null;
  let smallInst: THREE.InstancedMesh | null = null;
  let largeIdx = 0;
  let medIdx = 0;
  let smallIdx = 0;

  if (stoneZones.length > 0) {
    largeInst = new THREE.InstancedMesh(rockGeoLarge, rockMat, stoneZones.length * largePerZone);
    largeInst.castShadow = true;
    largeInst.receiveShadow = true;

    medInst = new THREE.InstancedMesh(rockGeoMed, rockMat, stoneZones.length * medPerZone);
    medInst.castShadow = true;
    medInst.receiveShadow = true;

    smallInst = new THREE.InstancedMesh(rockGeoSmall, rockMat, stoneZones.length * smallPerZone);
    smallInst.castShadow = false;
    smallInst.receiveShadow = true;
  }

  for (let zi = 0; zi < hazards.length; zi++) {
    const h = hazards[zi];
    if (h.kind === 'water') {
      const geo = buildConformedStripGeometry(
        city,
        h.x,
        h.z,
        h.heading,
        h.length * 1.12,
        h.width * 1.14,
        0.045,
        12,
        8
      );
      const puddleMesh = new THREE.Mesh(geo, waterMat);
      puddleMesh.receiveShadow = true;
      puddleMesh.renderOrder = 3;
      objects.push(puddleMesh);
    } else {
      const geo = buildConformedStripGeometry(
        city,
        h.x,
        h.z,
        h.heading,
        h.length,
        h.width,
        0.032,
        14,
        6
      );
      const bedMesh = new THREE.Mesh(geo, stoneBedMat);
      bedMesh.receiveShadow = true;
      bedMesh.renderOrder = 2;
      objects.push(bedMesh);

      const fx = -Math.sin(h.heading);
      const fz = -Math.cos(h.heading);
      const rx = Math.cos(h.heading);
      const rz = -Math.sin(h.heading);

      const populateTier = (
        inst: THREE.InstancedMesh | null,
        count: number,
        seedSalt: number,
        embedOffset: number,
        sxMin: number,
        sxRange: number,
        syMin: number,
        syRange: number,
        getIdx: () => number,
        incIdx: () => void
      ) => {
        if (!inst) return;
        for (let k = 0; k < count; k++) {
          const seedA = Math.sin((zi + 1) * 91.7 + k * 17.3 + seedSalt) * 43758.5453;
          const seedB = Math.sin((zi + 1) * 47.1 + k * 31.9 + seedSalt * 1.7) * 24634.6345;
          const seedC = Math.sin((zi + 1) * 23.4 + k * 53.1 + seedSalt * 2.3) * 19532.4123;
          const u = seedA - Math.floor(seedA);
          const v = seedB - Math.floor(seedB);
          const w = seedC - Math.floor(seedC);

          // Slightly organic ellipse clustering so rocks thin naturally toward ends & edges
          const lon = (u - 0.5) * (h.length * 0.94);
          const lat = (v - 0.5) * (h.width * 0.9);
          const sx = h.x + fx * lon + rx * lat;
          const sz = h.z + fz * lon + rz * lat;
          const sy = sampleRideSurfaceHeight(city.elevation, city.roads, sx, sz) + embedOffset;

          dummy.position.set(sx, sy, sz);
          dummy.rotation.set((u - 0.5) * 0.45, w * Math.PI * 2, (v - 0.5) * 0.45);
          dummy.scale.set(
            sxMin + u * sxRange,
            syMin + v * syRange,
            sxMin + w * sxRange
          );
          dummy.updateMatrix();
          const idx = getIdx();
          inst.setMatrixAt(idx, dummy.matrix);

          // Natural mountain rock variation: warm ochre sandstone, weathered slate grey, dusty brown
          if (w > 0.65) {
            stoneColor.setRGB(0.56 + u * 0.16, 0.5 + u * 0.14, 0.42 + u * 0.1);
          } else if (w > 0.3) {
            const gVal = 0.44 + u * 0.18;
            stoneColor.setRGB(gVal + 0.02, gVal + 0.01, gVal);
          } else {
            stoneColor.setRGB(0.46 + u * 0.14, 0.41 + u * 0.12, 0.34 + u * 0.1);
          }
          inst.setColorAt(idx, stoneColor);
          incIdx();
        }
      };

      populateTier(
        largeInst,
        largePerZone,
        1.1,
        0.035,
        0.85,
        0.95,
        0.52,
        0.48,
        () => largeIdx,
        () => {
          largeIdx += 1;
        }
      );
      populateTier(
        medInst,
        medPerZone,
        4.7,
        0.028,
        0.8,
        0.85,
        0.48,
        0.42,
        () => medIdx,
        () => {
          medIdx += 1;
        }
      );
      populateTier(
        smallInst,
        smallPerZone,
        8.3,
        0.02,
        0.75,
        0.85,
        0.45,
        0.35,
        () => smallIdx,
        () => {
          smallIdx += 1;
        }
      );
    }
  }

  for (const inst of [largeInst, medInst, smallInst]) {
    if (inst) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      objects.push(inst);
    }
  }

  return { objects, textures: outTextures };
}

function createJumpDeckChevronTexture(isTakeoff: boolean, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Semi-transparent earthy dirt strip tinted with weathered amber/emerald chevron spray-paint lines
  const stripeColor = isTakeoff ? 'rgba(251, 146, 60, 0.78)' : 'rgba(52, 211, 153, 0.62)';
  const outlineColor = 'rgba(15, 23, 42, 0.45)';
  for (let row = 0; row < 3; row++) {
    const cy = 54 + row * 74;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(46, cy + 28);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(210, cy + 28);
    ctx.stroke();

    ctx.strokeStyle = stripeColor;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(46, cy + 28);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(210, cy + 28);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, anisotropy);
  return tex;
}

function buildGapJumpStructures(
  city: CityWorldData,
  textures: ProceduralTextureSet
): { objects: THREE.Object3D[]; textures: THREE.Texture[] } {
  const jumps = city.jumpZones ?? [];
  if (jumps.length === 0) return { objects: [], textures: [] };

  const anisotropy = textures.dirtMap.anisotropy || 1;
  const takeoffTex = createJumpDeckChevronTexture(true, anisotropy);
  const landTex = createJumpDeckChevronTexture(false, anisotropy);
  const outTextures: THREE.Texture[] = [takeoffTex, landTex];

  const timberMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: 0x7c5c3e,
    roughness: 0.9,
    metalness: 0.04,
  });
  const plankMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: 0x9b744d,
    roughness: 0.85,
    metalness: 0.04,
  });
  const pitRockMat = new THREE.MeshStandardMaterial({
    map: textures.rockMap,
    normalMap: textures.rockNormalMap,
    color: 0x5c4c3f,
    roughness: 0.94,
    metalness: 0.03,
  });
  const hazardOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xc2410c,
    emissiveIntensity: 0.28,
    roughness: 0.45,
  });
  const hazardWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
  });
  const takeoffDecalMat = new THREE.MeshStandardMaterial({
    map: takeoffTex,
    transparent: true,
    depthWrite: false,
    roughness: 0.86,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const landDecalMat = new THREE.MeshStandardMaterial({
    map: landTex,
    transparent: true,
    depthWrite: false,
    roughness: 0.86,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });

  const dirtRoad = city.roads.find((r) => r.kind === 'dirt') ?? city.roads[0];
  const objects: THREE.Object3D[] = [];

  for (const jmp of jumps) {
    const g = new THREE.Group();
    const baseSurfaceY = sampleRideSurfaceHeight(
      city.elevation,
      dirtRoad ? [dirtRoad] : city.roads,
      jmp.x - (-Math.sin(jmp.heading)) * (jmp.gapLength * 0.5 + jmp.rampLength + 4),
      jmp.z - (-Math.cos(jmp.heading)) * (jmp.gapLength * 0.5 + jmp.rampLength + 4)
    );
    // Re-evaluate precise smoothed centerline Y at jump pit center
    const centerGroundY = dirtRoad
      ? (() => {
          // Estimate base center Y at jump midpoint from pre-ramp & post-land terrain anchors
          const fx = -Math.sin(jmp.heading);
          const fz = -Math.cos(jmp.heading);
          const preDist = jmp.gapLength * 0.5 + jmp.rampLength + 2.5;
          const postDist = jmp.gapLength * 0.5 + jmp.landingLength + 2.5;
          const yPre = sampleRideSurfaceHeight(
            city.elevation,
            city.roads,
            jmp.x - fx * preDist,
            jmp.z - fz * preDist
          );
          const yPost = sampleRideSurfaceHeight(
            city.elevation,
            city.roads,
            jmp.x + fx * postDist,
            jmp.z + fz * postDist
          );
          return (yPre + yPost) * 0.5;
        })()
      : baseSurfaceY;

    g.position.set(jmp.x, centerGroundY, jmp.z);
    g.rotation.y = jmp.heading;

    const halfW = jmp.width * 0.5;
    const gapHalf = jmp.gapLength * 0.5;

    // Note: in local group space, -Z is forward (+lon), so takeoff lip is at z = +gapHalf, landing lip is at z = -gapHalf
    // 1. Vertical timber & rock abutment wall under Takeoff Lip (z = +gapHalf)
    const wallH = jmp.rampHeight - jmp.pitDepth;
    const takeoffFaceWall = new THREE.Mesh(
      new THREE.BoxGeometry(jmp.width + 0.5, wallH, 0.55),
      plankMat
    );
    takeoffFaceWall.position.set(0, jmp.pitDepth + wallH * 0.5 - 0.04, gapHalf + 0.25);
    takeoffFaceWall.castShadow = true;
    takeoffFaceWall.receiveShadow = true;
    g.add(takeoffFaceWall);

    // 2. Vertical timber & rock abutment wall under Landing Lip (z = -gapHalf)
    const landWallH = jmp.landingHeight - jmp.pitDepth;
    const landingFaceWall = new THREE.Mesh(
      new THREE.BoxGeometry(jmp.width + 0.5, landWallH, 0.55),
      plankMat
    );
    landingFaceWall.position.set(0, jmp.pitDepth + landWallH * 0.5 - 0.04, -gapHalf - 0.25);
    landingFaceWall.castShadow = true;
    landingFaceWall.receiveShadow = true;
    g.add(landingFaceWall);

    // 3. Heavy timber bridge support bents + side log rails along Kicker & Landing
    const postGeo = new THREE.CylinderGeometry(0.14, 0.17, 1, 7);
    for (const side of [-1, 1]) {
      const rx = side * (halfW + 0.16);
      // Tall lip support posts
      for (const zPos of [gapHalf + 0.45, gapHalf + 3.8, gapHalf + 7.2]) {
        const u = Math.max(0, Math.min(1, (gapHalf + jmp.rampLength - zPos) / jmp.rampLength));
        const topY = jmp.rampHeight * (0.25 * u * u + 0.75 * Math.pow(u, 1.55));
        const postH = topY - jmp.pitDepth * 0.65 + 0.25;
        const post = new THREE.Mesh(postGeo, timberMat);
        post.scale.set(1, postH, 1);
        post.position.set(rx, jmp.pitDepth * 0.65 + postH * 0.5 - 0.1, zPos);
        post.castShadow = true;
        g.add(post);
      }

      // Landing support posts
      for (const zPos of [-gapHalf - 0.45, -gapHalf - 4.4]) {
        const u = Math.max(0, Math.min(1, (-zPos - gapHalf) / jmp.landingLength));
        const s = u * u * (3 - 2 * u);
        const topY = jmp.landingHeight * (1 - s);
        const postH = topY - jmp.pitDepth * 0.65 + 0.25;
        const post = new THREE.Mesh(postGeo, timberMat);
        post.scale.set(1, postH, 1);
        post.position.set(rx, jmp.pitDepth * 0.65 + postH * 0.5 - 0.1, zPos);
        post.castShadow = true;
        g.add(post);
      }

      // Timber side curb logs along top edges of kicker lip
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.13, jmp.rampLength * 0.85, 7),
        timberMat
      );
      beam.rotation.x = Math.PI * 0.5 - Math.atan2(jmp.rampHeight, jmp.rampLength);
      beam.position.set(rx, jmp.rampHeight * 0.52 + 0.08, gapHalf + jmp.rampLength * 0.48);
      beam.castShadow = true;
      g.add(beam);

      // Orange-White high-visibility hazard bollards marking the open ravine lip
      for (const lipZ of [gapHalf + 0.1, -gapHalf - 0.1]) {
        const baseLipY = lipZ > 0 ? jmp.rampHeight : jmp.landingHeight;
        const bollard = new THREE.Group();
        bollard.position.set(side * (halfW + 0.35), baseLipY, lipZ);
        const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.65, 8), hazardOrangeMat);
        lower.position.y = 0.325;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 8), hazardWhiteMat);
        cap.position.y = 0.77;
        const topTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.18, 8), hazardOrangeMat);
        topTip.position.y = 0.98;
        bollard.add(lower, cap, topTip);
        g.add(bollard);
      }
    }

    // Horizontal timber header beams on takeoff and landing lips
    const takeoffLipBeam = new THREE.Mesh(
      new THREE.BoxGeometry(jmp.width + 0.65, 0.22, 0.28),
      timberMat
    );
    takeoffLipBeam.position.set(0, jmp.rampHeight - 0.06, gapHalf + 0.08);
    takeoffLipBeam.castShadow = true;
    g.add(takeoffLipBeam);

    const landingLipBeam = new THREE.Mesh(
      new THREE.BoxGeometry(jmp.width + 0.65, 0.22, 0.28),
      timberMat
    );
    landingLipBeam.position.set(0, jmp.landingHeight - 0.06, -gapHalf - 0.08);
    landingLipBeam.castShadow = true;
    g.add(landingLipBeam);

    // 4. Conformed sprayed chevron strips right on top of Takeoff Lip and Landing Catcher
    const buildRampOverlay = (zStart: number, zEnd: number, mat: THREE.Material) => {
      const segs = 10;
      const posArr: number[] = [];
      const uvArr: number[] = [];
      const idxArr: number[] = [];
      const wHalf = jmp.width * 0.42;
      for (let i = 0; i <= segs; i++) {
        const frac = i / segs;
        const lz = zStart + (zEnd - zStart) * frac;
        const lon = -lz;
        const wxL = jmp.x + Math.cos(jmp.heading) * -wHalf - Math.sin(jmp.heading) * lon;
        const wzL = jmp.z - Math.sin(jmp.heading) * -wHalf - Math.cos(jmp.heading) * lon;
        const wxR = jmp.x + Math.cos(jmp.heading) * wHalf - Math.sin(jmp.heading) * lon;
        const wzR = jmp.z - Math.sin(jmp.heading) * wHalf - Math.cos(jmp.heading) * lon;
        const wyL = sampleRideSurfaceHeight(city.elevation, city.roads, wxL, wzL) - centerGroundY + 0.045;
        const wyR = sampleRideSurfaceHeight(city.elevation, city.roads, wxR, wzR) - centerGroundY + 0.045;
        posArr.push(-wHalf, wyL, lz, wHalf, wyR, lz);
        uvArr.push(0, frac, 1, frac);
        if (i < segs) {
          const b = i * 2;
          idxArr.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      geo.setIndex(idxArr);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 3;
      g.add(mesh);
    };

    buildRampOverlay(gapHalf + 6.2, gapHalf + 0.25, takeoffDecalMat);
    buildRampOverlay(-gapHalf - 0.3, -gapHalf - 6.8, landDecalMat);

    // 5. Rugged rocks scattered along the deep pit canyon floor
    const pitRockGeo = createSculptedRockGeometry(0.48, 2.7);
    for (let r = 0; r < 10; r++) {
      const u = (r / 9) * 2 - 1;
      const rx = u * (halfW * 0.85);
      const rz = Math.sin(r * 2.1) * (gapHalf * 0.55);
      const rk = new THREE.Mesh(pitRockGeo, pitRockMat);
      rk.position.set(rx, jmp.pitDepth + 0.05, rz);
      rk.scale.set(1.1 + (r % 3) * 0.35, 0.65 + (r % 2) * 0.3, 1.0 + ((r + 1) % 3) * 0.3);
      rk.rotation.set(0.2, r * 1.1, 0.15);
      rk.receiveShadow = true;
      g.add(rk);
    }

    objects.push(g);
  }

  return { objects, textures: outTextures };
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
  for (const t of buildInstancedTrees(city, textures)) {
    group.add(t);
  }
  for (const tuft of buildTracksideGrassTufts(city, textures)) {
    group.add(tuft);
  }
  for (const landmark of buildUrbanismoLandmarks(city)) {
    group.add(landmark);
  }
  for (const rock of buildTerrainRocks(city)) {
    group.add(rock);
  }
  for (const barrier of buildRouteBarriers(city, textures.dirtMap.anisotropy || 1)) {
    group.add(barrier);
  }
  const { objects: signObjects, textures: signTextures } = buildTrailAndUrbanSigns(
    city,
    textures.dirtMap.anisotropy || 1
  );
  for (const sign of signObjects) {
    group.add(sign);
  }
  for (const gate of buildStartAndFinishGates(city)) {
    group.add(gate);
  }

  const { objects: hazardObjects, textures: hazardTextures } = buildTerrainHazards(
    city,
    textures
  );
  for (const haz of hazardObjects) {
    group.add(haz);
  }

  const { objects: jumpObjects, textures: jumpTextures } = buildGapJumpStructures(
    city,
    textures
  );
  for (const jmp of jumpObjects) {
    group.add(jmp);
  }

  const checkpointMeshes = buildCheckpoints(city);
  for (const cp of checkpointMeshes) {
    group.add(cp);
  }

  return {
    group,
    checkpointMeshes,
    dispose: () => {
      signTextures.forEach((t) => t.dispose());
      hazardTextures.forEach((t) => t.dispose());
      jumpTextures.forEach((t) => t.dispose());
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
