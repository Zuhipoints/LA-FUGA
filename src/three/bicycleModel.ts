import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BIKE_MODELS,
  FORK_OPTIONS,
  HANDLEBAR_OPTIONS,
  PAINT_FINISHES,
  RIDER_PRESETS,
  WHEEL_OPTIONS,
  type CharacterSkinSetId,
  type PlayerLoadout,
} from '../types/customization';

export interface BicycleRig {
  root: THREE.Group;
  tiltGroup: THREE.Group;
  frontAssembly: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  crankGroup: THREE.Group;
  riderTorso: THREE.Group;
  leftThigh: THREE.Group;
  rightThigh: THREE.Group;
  headlight: THREE.SpotLight;
  headlightBeam: THREE.Mesh;
  firstPersonAnchor: THREE.Object3D;
  updateAnimation: (params: {
    wheelSpinAngle: number;
    crankAngle: number;
    steerAngle: number;
    leanAngle: number;
    driftYaw?: number;
    spin360Angle?: number;
    jumpHeight?: number;
    wideElbowActive?: boolean;
    sprintFactor: number;
    isNightOrSunset: boolean;
    elbowStrikeSide?: -1 | 0 | 1;
    elbowStrikeProgress?: number;
  }) => void;
  updateGuidanceArrow: (params: {
    visible: boolean;
    localYaw: number;
    isWrongWay: boolean;
    bobTime: number;
  }) => void;
  setRiderVisible: (visible: boolean) => void;
  setFirstPersonMode: (enabled: boolean) => void;
  dispose: () => void;
}

const _upAxis = new THREE.Vector3(0, 1, 0);

interface LoftShapeSample {
  rxMul: number;
  rzMul: number;
  dR?: number;
  dF?: number;
}

interface LoftRing {
  center: THREE.Vector3;
  right: THREE.Vector3;
  forward: THREE.Vector3;
  rx: number;
  rz: number;
  v: number;
  uShift?: number;
  ao?: number;
  aoFn?: (theta: number) => number;
  stripMatIndex?: number;
  boneWeights: ReadonlyArray<readonly [number, number]>;
  shapeFn?: (theta: number) => LoftShapeSample;
}

class SkinnedBodyBuilder {
  private positions: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  private skinIndices: number[] = [];
  private skinWeights: number[] = [];
  private indicesByMat = new Map<number, number[]>();
  private seamPairs: Array<[number, number]> = [];
  private vertexCount = 0;

  private pushVertex(
    px: number,
    py: number,
    pz: number,
    u: number,
    v: number,
    ao: number,
    boneWeights: ReadonlyArray<readonly [number, number]>
  ): number {
    this.positions.push(px, py, pz);
    this.uvs.push(u, v);
    // Warm subtle crevice AO tint (slightly cooler/warmer shadow in deep folds)
    this.colors.push(ao, ao * 0.985 + 0.015, ao * 0.97 + 0.03);

    const bIdx = [0, 0, 0, 0];
    const bWt = [0, 0, 0, 0];
    let totalW = 0;
    const count = Math.min(4, boneWeights.length);
    for (let k = 0; k < count; k++) {
      bIdx[k] = boneWeights[k][0];
      bWt[k] = Math.max(0, boneWeights[k][1]);
      totalW += bWt[k];
    }
    if (totalW > 1e-6) {
      for (let k = 0; k < 4; k++) bWt[k] /= totalW;
    } else {
      bWt[0] = 1;
    }
    this.skinIndices.push(bIdx[0], bIdx[1], bIdx[2], bIdx[3]);
    this.skinWeights.push(bWt[0], bWt[1], bWt[2], bWt[3]);
    return this.vertexCount++;
  }

  private addTriangle(matIndex: number, i0: number, i1: number, i2: number): void {
    let list = this.indicesByMat.get(matIndex);
    if (!list) {
      list = [];
      this.indicesByMat.set(matIndex, list);
    }
    list.push(i0, i1, i2);
  }

  addLoftStrip(
    rings: ReadonlyArray<LoftRing>,
    radialSegs: number,
    defaultMatIndex: number,
    capStart = false,
    capEnd = false
  ): void {
    if (rings.length < 2) return;
    const ringRows: number[][] = [];
    const stride = radialSegs + 1;

    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      const row: number[] = [];
      const uShift = ring.uShift ?? 0;
      for (let j = 0; j <= radialSegs; j++) {
        const uRaw = j / radialSegs;
        const theta = uRaw * Math.PI * 2;
        const shape = ring.shapeFn ? ring.shapeFn(theta) : null;
        const rx = ring.rx * (shape ? shape.rxMul : 1);
        const rz = ring.rz * (shape ? shape.rzMul : 1);
        const dR = shape?.dR ?? 0;
        const dF = shape?.dF ?? 0;
        // u=0/1 -> Back (-forward = +Z), u=0.5 -> Front (+forward = -Z)
        const sR = Math.sin(theta) * rx + dR;
        const sF = -Math.cos(theta) * rz + dF;
        const px = ring.center.x + ring.right.x * sR + ring.forward.x * sF;
        const py = ring.center.y + ring.right.y * sR + ring.forward.y * sF;
        const pz = ring.center.z + ring.right.z * sR + ring.forward.z * sF;
        const aoVal = ring.aoFn ? ring.aoFn(theta) : ring.ao ?? 1.0;
        row.push(this.pushVertex(px, py, pz, uRaw + uShift, ring.v, aoVal, ring.boneWeights));
      }
      this.seamPairs.push([row[0], row[stride - 1]]);
      ringRows.push(row);
    }

    // Auto-verify triangle winding against outward radial direction of first quad
    let flipWinding = false;
    {
      const a = ringRows[0][0];
      const b = ringRows[0][1];
      const d = ringRows[1][0];
      const ax = this.positions[a * 3], ay = this.positions[a * 3 + 1], az = this.positions[a * 3 + 2];
      const bx = this.positions[b * 3], by = this.positions[b * 3 + 1], bz = this.positions[b * 3 + 2];
      const dx = this.positions[d * 3], dy = this.positions[d * 3 + 1], dz = this.positions[d * 3 + 2];
      const e1x = dx - ax, e1y = dy - ay, e1z = dz - az;
      const e2x = bx - ax, e2y = by - ay, e2z = bz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const outX = ax - rings[0].center.x;
      const outY = ay - rings[0].center.y;
      const outZ = az - rings[0].center.z;
      if (nx * outX + ny * outY + nz * outZ < 0) flipWinding = true;
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const matIdx = rings[i].stripMatIndex ?? defaultMatIndex;
      const r0 = ringRows[i];
      const r1 = ringRows[i + 1];
      for (let j = 0; j < radialSegs; j++) {
        const a = r0[j];
        const b = r0[j + 1];
        const c = r1[j + 1];
        const d = r1[j];
        if (!flipWinding) {
          this.addTriangle(matIdx, a, d, b);
          this.addTriangle(matIdx, b, d, c);
        } else {
          this.addTriangle(matIdx, a, b, d);
          this.addTriangle(matIdx, b, c, d);
        }
      }
    }

    if (capStart) {
      const firstRing = rings[0];
      const capMat = firstRing.stripMatIndex ?? defaultMatIndex;
      const cIdx = this.pushVertex(
        firstRing.center.x,
        firstRing.center.y,
        firstRing.center.z,
        0.5,
        firstRing.v,
        firstRing.ao ?? 0.92,
        firstRing.boneWeights
      );
      const r0 = ringRows[0];
      for (let j = 0; j < radialSegs; j++) {
        if (!flipWinding) this.addTriangle(capMat, cIdx, r0[j], r0[j + 1]);
        else this.addTriangle(capMat, cIdx, r0[j + 1], r0[j]);
      }
    }

    if (capEnd) {
      const lastIdx = rings.length - 1;
      const lastRing = rings[lastIdx];
      const capMat = rings[lastIdx - 1].stripMatIndex ?? defaultMatIndex;
      const cIdx = this.pushVertex(
        lastRing.center.x,
        lastRing.center.y,
        lastRing.center.z,
        0.5,
        lastRing.v,
        lastRing.ao ?? 0.95,
        lastRing.boneWeights
      );
      const rN = ringRows[lastIdx];
      for (let j = 0; j < radialSegs; j++) {
        if (!flipWinding) this.addTriangle(capMat, cIdx, rN[j + 1], rN[j]);
        else this.addTriangle(capMat, cIdx, rN[j], rN[j + 1]);
      }
    }
  }

  addGeometryPart(
    rawGeo: THREE.BufferGeometry,
    matIndex: number,
    weightFn: (x: number, y: number, z: number) => ReadonlyArray<readonly [number, number]>,
    aoFn?: (x: number, y: number, z: number) => number
  ): void {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    const pos = geo.attributes.position;
    const uvAttr = geo.attributes.uv;
    const baseVertex = this.vertexCount;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const u = uvAttr ? uvAttr.getX(i) : 0.5;
      const v = uvAttr ? uvAttr.getY(i) : 0.5;
      const ao = aoFn ? aoFn(x, y, z) : 1.0;
      this.pushVertex(x, y, z, u, v, ao, weightFn(x, y, z));
    }
    for (let i = 0; i + 2 < pos.count; i += 3) {
      this.addTriangle(matIndex, baseVertex + i, baseVertex + i + 1, baseVertex + i + 2);
    }
    if (geo !== rawGeo) geo.dispose();
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const combinedIndices: number[] = [];
    const sortedMatIndices = Array.from(this.indicesByMat.keys()).sort((a, b) => a - b);

    for (const matIdx of sortedMatIndices) {
      const list = this.indicesByMat.get(matIdx)!;
      const start = combinedIndices.length;
      for (let i = 0; i < list.length; i++) combinedIndices.push(list[i]);
      geo.addGroup(start, list.length, matIdx);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeights, 4));
    geo.setIndex(combinedIndices);
    geo.computeVertexNormals();

    // Average normals across UV wrap seams so lighting has zero vertical crease line
    const normAttr = geo.attributes.normal;
    for (const [v0, v1] of this.seamPairs) {
      const nx = normAttr.getX(v0) + normAttr.getX(v1);
      const ny = normAttr.getY(v0) + normAttr.getY(v1);
      const nz = normAttr.getZ(v0) + normAttr.getZ(v1);
      const len = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(v0, nx / len, ny / len, nz / len);
      normAttr.setXYZ(v1, nx / len, ny / len, nz / len);
    }
    normAttr.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function computeParallelTransportFrames(
  tangents: THREE.Vector3[],
  initialRight: THREE.Vector3
): { rights: THREE.Vector3[]; forwards: THREE.Vector3[] } {
  const rights: THREE.Vector3[] = [];
  const forwards: THREE.Vector3[] = [];
  let r = initialRight.clone();
  r.addScaledVector(tangents[0], -r.dot(tangents[0]));
  if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
  r.normalize();

  for (let i = 0; i < tangents.length; i++) {
    const t = tangents[i];
    if (i > 0) {
      r = r.clone().addScaledVector(t, -r.dot(t));
      if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
      r.normalize();
    }
    // Cross(R, T) gives forward axis so u=0.5 faces outward consistently
    const f = new THREE.Vector3().crossVectors(t, r).normalize();
    rights.push(r);
    forwards.push(f);
  }
  return { rights, forwards };
}

function buildSculptedHeadGeometry(isHulk: boolean, isMasked: boolean): THREE.BufferGeometry {
  const segU = 34;
  const segV = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const seamPairs: Array<[number, number]> = [];

  const rxBase = isHulk ? 0.094 : 0.081;
  const ryBase = isHulk ? 0.112 : 0.098;
  const rzBase = isHulk ? 0.096 : 0.091;

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = bottom throat/chin, 1 = top crown
    const lat = (v - 0.5) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const rowIndices: number[] = [];

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const lon = (u - 0.5) * Math.PI * 2; // u=0.5 -> lon=0 -> front -Z

      // Unit direction aligned directly with createFaceSkinTexture equirectangular map
      const nx = -cosLat * Math.sin(lon);
      const ny = sinLat;
      const nz = -cosLat * Math.cos(lon);

      const frontMask = Math.max(0, -nz);
      let x = nx * rxBase;
      let y = ny * ryBase;
      let z = nz * rzBase;

      if (!isMasked) {
        // Taper lower jaw & chin smoothly into anatomical jawline (eliminates sphere/jaw seam)
        if (ny < -0.1) {
          const jawT = smoothstep01((-ny - 0.1) / 0.78);
          const sideTaper = 1.0 - jawT * (isHulk ? 0.18 : 0.34);
          x *= sideTaper;
          // Angular mandibular corner + forward chin projection
          const chinFocus = Math.exp(-Math.pow(lon / 0.42, 2)) * frontMask;
          const chinBump = Math.exp(-Math.pow((ny + 0.68) / 0.2, 2)) * chinFocus * 0.013;
          z -= chinBump;
          // Tuck submental throat inward cleanly toward neck column
          if (ny < -0.72) {
            const throatT = smoothstep01((-ny - 0.72) / 0.28);
            z += throatT * 0.02 * frontMask;
          }
        }

        // Temple narrowing above cheekbones
        const templeMask = Math.exp(-Math.pow((ny - 0.12) / 0.28, 2)) * Math.exp(-Math.pow((Math.abs(lon) - 0.75) / 0.35, 2));
        x *= 1.0 - templeMask * 0.075;

        // Supraorbital brow ridge
        const browMask =
          Math.exp(-Math.pow((ny - 0.17) / 0.11, 2)) *
          Math.exp(-Math.pow(lon / 0.56, 2)) *
          frontMask;
        z -= browMask * (isHulk ? 0.011 : 0.0062);

        // Orbital eye socket hollows (sits naturally beneath brow)
        const eyeMirror = Math.abs(Math.abs(lon) - 0.31);
        const orbitMask =
          Math.exp(-Math.pow(ny / 0.1, 2)) *
          Math.exp(-Math.pow(eyeMirror / 0.16, 2)) *
          frontMask;
        z += orbitMask * 0.0048;

        // Cheekbone zygomatic prominence
        const cheekMirror = Math.abs(Math.abs(lon) - 0.54);
        const cheekMask =
          Math.exp(-Math.pow((ny + 0.18) / 0.14, 2)) *
          Math.exp(-Math.pow(cheekMirror / 0.22, 2)) *
          frontMask;
        z -= cheekMask * 0.0052;
        x += Math.sign(x || 1) * cheekMask * 0.0025;

        // Sculpted continuous anatomical nose bridge + tip (zero separate cylinder/sphere!)
        const noseSide = Math.exp(-Math.pow(lon / (isHulk ? 0.17 : 0.13), 2));
        const noseBridge =
          Math.exp(-Math.pow((ny + 0.12) / 0.18, 2)) *
          smoothstep01((ny + 0.33) / 0.12) *
          (1 - smoothstep01((ny - 0.08) / 0.12));
        const noseTip = Math.exp(-Math.pow((ny + 0.22) / 0.075, 2)) * Math.exp(-Math.pow(lon / 0.14, 2));
        z -= (noseBridge * 0.0085 + noseTip * 0.011) * noseSide * frontMask;

        // Subtle contoured upper/lower lips & mouth cleft
        const mouthWide = Math.exp(-Math.pow(lon / 0.22, 2)) * frontMask;
        const upperLip = Math.exp(-Math.pow((ny + 0.38) / 0.04, 2)) * mouthWide;
        const lowerLip = Math.exp(-Math.pow((ny + 0.46) / 0.042, 2)) * mouthWide;
        z -= (upperLip * 0.0038 + lowerLip * 0.0034);
      } else {
        // Spider-Man sleek contoured athletic masked head & chin
        if (ny < -0.14) {
          const jawT = smoothstep01((-ny - 0.14) / 0.74);
          x *= 1.0 - jawT * 0.3;
          const chinFocus = Math.exp(-Math.pow(lon / 0.4, 2)) * frontMask;
          z -= Math.exp(-Math.pow((ny + 0.66) / 0.2, 2)) * chinFocus * 0.01;
        }
        const noseHint = Math.exp(-Math.pow((ny + 0.18) / 0.12, 2)) * Math.exp(-Math.pow(lon / 0.13, 2)) * frontMask;
        z -= noseHint * 0.007;
      }

      const idx = positions.length / 3;
      positions.push(x, y, z);
      uvs.push(u, v);
      rowIndices.push(idx);
    }
    seamPairs.push([rowIndices[0], rowIndices[segU]]);
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu + 1;
      const d = (iv + 1) * stride + iu;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const normAttr = geo.attributes.normal;
  for (const [v0, v1] of seamPairs) {
    const nx = normAttr.getX(v0) + normAttr.getX(v1);
    const ny = normAttr.getY(v0) + normAttr.getY(v1);
    const nz = normAttr.getZ(v0) + normAttr.getZ(v1);
    const len = Math.hypot(nx, ny, nz) || 1;
    normAttr.setXYZ(v0, nx / len, ny / len, nz / len);
    normAttr.setXYZ(v1, nx / len, ny / len, nz / len);
  }
  normAttr.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function makeTubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  castShadow = true,
  radialSegs = 8
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegs);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_upAxis, dir.normalize());
  mesh.castShadow = castShadow;
  return mesh;
}

function makeTaperedSegment(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rTop: number,
  rBottom: number,
  material: THREE.Material,
  castShadow = true
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(rTop, rBottom, len, 10);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(_upAxis, dir.normalize());
  mesh.castShadow = castShadow;
  return mesh;
}

function makeCurvedTube(
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  tubularSegments = 16,
  radialSegments = 10,
  castShadow = true
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  return mesh;
}

interface SharedRiderTextureCache {
  clothNormalMap: THREE.DataTexture;
  skinNormalMap: THREE.DataTexture;
  leatherNormalMap: THREE.DataTexture;
  carbonNormalMap: THREE.DataTexture;
  tireRubberTex: THREE.CanvasTexture;
  rotorTex: THREE.CanvasTexture;
}

let _sharedRiderTextures: SharedRiderTextureCache | null = null;

function buildNormalMapFromHeight(
  size: number,
  heightFn: (x: number, y: number) => number,
  repeat: number,
  strength = 1.0
): THREE.DataTexture {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] = heightFn(x, y);
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.needsUpdate = true;
  return tex;
}

function getSharedRiderTextures(): SharedRiderTextureCache {
  if (_sharedRiderTextures) return _sharedRiderTextures;

  // 1. Diagonal twill + soft fabric tension fold normal map
  const clothNormalMap = buildNormalMapFromHeight(
    128,
    (x, y) => {
      const u = x / 128;
      const v = y / 128;
      const twill = Math.sin((u + v) * Math.PI * 36) * 0.18 + Math.cos((u - v) * Math.PI * 36) * 0.14;
      const fold =
        Math.sin(u * Math.PI * 4 + Math.sin(v * Math.PI * 2) * 1.4) * 0.34 +
        Math.cos(v * Math.PI * 6 + u * 2.1) * 0.16;
      return twill + fold;
    },
    5,
    1.15
  );

  // 2. Organic dermal skin pore + subtle collagen micro-relief normal map
  const skinNormalMap = buildNormalMapFromHeight(
    128,
    (x, y) => {
      const u = x / 128;
      const v = y / 128;
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const micro = (hash - Math.floor(hash) - 0.5) * 0.22;
      const pore =
        Math.sin(u * Math.PI * 28) * Math.cos(v * Math.PI * 28) * 0.1 +
        Math.sin((u * 0.7 + v * 1.3) * Math.PI * 16) * 0.08;
      return micro + pore;
    },
    3,
    0.72
  );

  // 3. Pebbled leather / suede grain normal map for sneakers, boots & gloves
  const leatherNormalMap = buildNormalMapFromHeight(
    128,
    (x, y) => {
      const u = x / 128;
      const v = y / 128;
      const cell =
        Math.sin(u * Math.PI * 22 + Math.cos(v * Math.PI * 18) * 1.2) *
        Math.cos(v * Math.PI * 22 - Math.sin(u * Math.PI * 14) * 1.1);
      const grain = Math.sin(x * 0.9 + y * 1.7) * 0.14;
      return cell * 0.35 + grain;
    },
    4,
    1.25
  );

  // 4. 3K twill carbon fiber weave normal map
  const carbonNormalMap = buildNormalMapFromHeight(
    64,
    (x, y) => {
      const u = x / 64;
      const v = y / 64;
      const warp = Math.sin((u + v) * Math.PI * 16);
      const weft = Math.cos((u - v) * Math.PI * 16);
      return warp * 0.25 + weft * 0.2;
    },
    6,
    1.3
  );

  _sharedRiderTextures = {
    clothNormalMap,
    skinNormalMap,
    leatherNormalMap,
    carbonNormalMap,
    tireRubberTex: createTireRubberTexture(),
    rotorTex: createRotorTexture(),
  };
  return _sharedRiderTextures;
}

function applyUrpCharacterShader(
  mat: THREE.Material,
  mode: 'skin' | 'cloth'
): void {
  mat.customProgramCacheKey = () => `urp_char_${mode}_v1`;
  mat.onBeforeCompile = (shader) => {
    const injectSnippet =
      mode === 'skin'
        ? `#include <lights_fragment_end>
        vec3 urpViewDir = normalize(vViewPosition);
        float urpNdotV = clamp(abs(dot(normal, urpViewDir)), 0.0, 1.0);
        float urpRim = pow(1.0 - urpNdotV, 2.25);
        float urpSkyUp = clamp(normal.y * 0.45 + 0.55, 0.2, 1.0);
        float urpSceneLuma = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)) * 1.15 + 0.18, 0.08, 1.0);
        vec3 urpDermalTint = mix(vec3(0.94, 0.35, 0.22), diffuseColor.rgb * 1.18, 0.45);
        reflectedLight.indirectDiffuse += urpDermalTint * (0.095 + 0.26 * urpRim) * urpSkyUp * urpSceneLuma;`
        : `#include <lights_fragment_end>
        vec3 urpClothView = normalize(vViewPosition);
        float urpClothNdotV = clamp(abs(dot(normal, urpClothView)), 0.0, 1.0);
        float urpClothRim = pow(1.0 - urpClothNdotV, 2.75);
        float urpClothLuma = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)) + 0.12, 0.06, 1.0);
        reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, vec3(1.0), 0.24) * urpClothRim * 0.16 * urpClothLuma;`;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      injectSnippet
    );
  };
}

function createTorsoJerseyTexture(
  jerseyColor: string,
  accentColor: string,
  chestSkin?: CharacterSkinSetId
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // UV mapping on LatheGeometry: u=0/1 (x=0,512) is BACK spine (+Z), u=0.5 (x=256) is FRONT chest (-Z), y=0 neck, y=256 waist
    if (chestSkin === 'spiderman') {
      // Tactical Crimson & Cobalt Spider-Suit with integrated front/back emblems & muscle shading
      const blueGrad = ctx.createLinearGradient(0, 0, 0, 256);
      blueGrad.addColorStop(0, '#1d4ed8');
      blueGrad.addColorStop(0.55, '#1e3a8a');
      blueGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = blueGrad;
      ctx.fillRect(0, 0, 512, 256);

      const drawRedPanelGrad = (x0: number, y0: number, w: number, h: number) => {
        const rg = ctx.createLinearGradient(0, y0, 0, y0 + h);
        rg.addColorStop(0, '#ef4444');
        rg.addColorStop(0.5, '#dc2626');
        rg.addColorStop(1, '#991b1b');
        ctx.fillStyle = rg;
        ctx.fillRect(x0, y0, w, h);
      };

      // Front crimson chest/abs diamond & shoulder yoke (x=256)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(132, 0);
      ctx.lineTo(380, 0);
      ctx.lineTo(342, 74);
      ctx.lineTo(306, 152);
      ctx.lineTo(296, 256);
      ctx.lineTo(216, 256);
      ctx.lineTo(206, 152);
      ctx.lineTo(170, 74);
      ctx.closePath();
      ctx.clip();
      drawRedPanelGrad(128, 0, 256, 256);
      ctx.restore();

      // Back crimson upper yoke + tapered spine panel (wraps across x=0 / x=512 seam)
      for (const cx of [0, 512]) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx - 120, 0);
        ctx.lineTo(cx + 120, 0);
        ctx.lineTo(cx + 82, 86);
        ctx.lineTo(cx + 52, 200);
        ctx.lineTo(cx + 38, 256);
        ctx.lineTo(cx - 38, 256);
        ctx.lineTo(cx - 52, 200);
        ctx.lineTo(cx - 82, 86);
        ctx.closePath();
        ctx.clip();
        drawRedPanelGrad(cx - 125, 0, 250, 256);
        ctx.restore();
      }

      // Red waist belt band
      drawRedPanelGrad(0, 224, 512, 32);

      // Clean web grid over suit + dark muscle contour shading
      ctx.strokeStyle = 'rgba(9, 13, 22, 0.72)';
      ctx.lineWidth = 1.6;
      for (let y = 18; y < 248; y += 22) {
        ctx.beginPath();
        for (let x = 0; x <= 512; x += 16) {
          const sag = Math.abs(Math.sin((x / 512) * Math.PI * 8)) * 4.5;
          if (x === 0) ctx.moveTo(x, y + sag);
          else ctx.lineTo(x, y + sag);
        }
        ctx.stroke();
      }
      for (let x = 16; x < 512; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 256);
        ctx.stroke();
      }

      // Crisp black piping outlines along suit panel edges
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(170, 74);
      ctx.lineTo(206, 152);
      ctx.lineTo(216, 256);
      ctx.moveTo(342, 74);
      ctx.lineTo(306, 152);
      ctx.lineTo(296, 256);
      ctx.stroke();

      // Pectoral & six-pack contour shading
      ctx.strokeStyle = 'rgba(5, 8, 15, 0.38)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(192, 92);
      ctx.quadraticCurveTo(226, 114, 256, 98);
      ctx.quadraticCurveTo(286, 114, 320, 92);
      ctx.stroke();

      // Integrated Front Chest Black Spider Emblem (x=256, y=94)
      ctx.fillStyle = '#05070c';
      ctx.strokeStyle = '#05070c';
      ctx.lineCap = 'round';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(256, 102, 10, 16, 0, 0, Math.PI * 2);
      ctx.ellipse(256, 80, 6, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const side of [-1, 1]) {
        const legs = [
          [8, -14, 24, -34, 32, -48],
          [10, -5, 32, -14, 42, -26],
          [10, 6, 32, 18, 40, 34],
          [7, 14, 22, 34, 28, 52],
        ];
        for (const [x1, y1, x2, y2, x3, y3] of legs) {
          ctx.beginPath();
          ctx.moveTo(256 + side * x1, 94 + y1);
          ctx.lineTo(256 + side * x2, 94 + y2);
          ctx.lineTo(256 + side * x3, 94 + y3);
          ctx.stroke();
        }
      }

      // Integrated Back Spider Emblem across x=0 / x=512
      for (const cx of [0, 512]) {
        ctx.fillStyle = '#05070c';
        ctx.strokeStyle = '#05070c';
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.ellipse(cx, 108, 14, 20, 0, 0, Math.PI * 2);
        ctx.ellipse(cx, 82, 8, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        for (const side of [-1, 1]) {
          const bLegs = [
            [10, -16, 32, -38, 42, -56],
            [12, -6, 38, -18, 50, -32],
            [12, 8, 38, 22, 48, 42],
            [9, 18, 28, 40, 34, 62],
          ];
          for (const [x1, y1, x2, y2, x3, y3] of bLegs) {
            ctx.beginPath();
            ctx.moveTo(cx + side * x1, 98 + y1);
            ctx.lineTo(cx + side * x2, 98 + y2);
            ctx.lineTo(cx + side * x3, 98 + y3);
            ctx.stroke();
          }
        }
      }
    } else if (chestSkin === 'superman') {
      // Sculpted Kryptonian royal-blue armor-weave suit + integrated S-crest
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#2563eb');
      grad.addColorStop(0.5, '#1d4ed8');
      grad.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 256);

      // Subtle Kryptonian hexagonal armor weave
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let y = 0; y < 256; y += 10) {
        for (let x = 0; x < 512; x += 14) {
          ctx.strokeRect(x + ((y / 10) % 2) * 7, y, 10, 8);
        }
      }

      // Metallic seam piping & sculpted pectoral/ribcage/lat shading
      ctx.strokeStyle = 'rgba(9, 18, 48, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(188, 92);
      ctx.quadraticCurveTo(222, 118, 256, 102);
      ctx.quadraticCurveTo(290, 118, 324, 92);
      ctx.moveTo(256, 104);
      ctx.lineTo(256, 232);
      ctx.stroke();

      for (const ay of [136, 168, 200]) {
        ctx.strokeStyle = 'rgba(9, 18, 48, 0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(220, ay);
        ctx.quadraticCurveTo(256, ay + 6, 292, ay);
        ctx.stroke();
      }

      // Oblique metallic armor trim along flanks
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(156, 48);
      ctx.quadraticCurveTo(186, 148, 208, 248);
      ctx.moveTo(356, 48);
      ctx.quadraticCurveTo(326, 148, 304, 248);
      ctx.stroke();

      // Integrated Crimson & Gold Pentagonal 'S' Crest at chest (x=256, y=90)
      ctx.save();
      ctx.translate(256, 88);
      ctx.beginPath();
      ctx.moveTo(-42, -32);
      ctx.lineTo(42, -32);
      ctx.lineTo(58, -8);
      ctx.lineTo(0, 42);
      ctx.lineTo(-58, -8);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();

      ctx.fillStyle = '#dc2626';
      ctx.font = '900 54px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('S', 0, 2);
      ctx.restore();
    } else if (chestSkin === 'policia') {
      // Tactical Police Cycling Patrol Uniform (stitched pockets, painted tie, shield, and back POLICÍA lettering)
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#1e3a5f');
      grad.addColorStop(0.5, '#172554');
      grad.addColorStop(1, '#091128');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 256);

      // Dark tactical shoulder raglan panels
      ctx.fillStyle = 'rgba(9, 13, 24, 0.55)';
      ctx.fillRect(80, 0, 74, 86);
      ctx.fillRect(358, 0, 74, 86);

      // Tailored chest placket & silk tie seamlessly integrated into chest
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      ctx.moveTo(246, 20);
      ctx.lineTo(266, 20);
      ctx.lineTo(269, 178);
      ctx.lineTo(256, 196);
      ctx.lineTo(243, 178);
      ctx.closePath();
      ctx.fill();

      // Gold tie bar
      ctx.fillStyle = '#facc15';
      ctx.fillRect(245, 114, 22, 5);

      // Pleated buttoned chest pockets
      for (const px of [184, 286]) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.fillRect(px, 78, 46, 48);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px, 78, 46, 48);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(px + 23, 92, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Integrated Gold Shield Badge on left chest (rider's right = x=206, y=68)
      ctx.save();
      ctx.translate(207, 68);
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(16, -12, 20, -2);
      ctx.quadraticCurveTo(16, 18, 0, 24);
      ctx.quadraticCurveTo(-16, 18, -20, -2);
      ctx.quadraticCurveTo(-16, -12, 0, -18);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#78350f';
      ctx.stroke();
      ctx.fillStyle = '#1e3a8a';
      ctx.font = '900 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 2);
      ctx.restore();

      // High-visibility POLICÍA reflex band on back (split cleanly at x=0 / x=512)
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 62, 108, 36);
      ctx.fillRect(404, 62, 108, 36);
      ctx.fillStyle = '#091128';
      ctx.font = '900 22px "Oxanium", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('POLICÍA', 0, 81);
      ctx.fillText('POLICÍA', 512, 81);
    } else if (chestSkin === 'hulk') {
      // Sculpted Gamma-Green Muscular Anatomy + Torn Purple Waist Transition
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#65a30d');
      grad.addColorStop(0.55, '#4d8b31');
      grad.addColorStop(1, '#366522');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 256);

      // Pectoral & six-pack shadow depth + dorsal spine furrow
      ctx.strokeStyle = 'rgba(20, 48, 12, 0.5)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(166, 86);
      ctx.quadraticCurveTo(212, 118, 256, 98);
      ctx.quadraticCurveTo(300, 118, 346, 86);
      ctx.moveTo(256, 74);
      ctx.lineTo(256, 218);
      ctx.stroke();

      for (const ay of [130, 162, 192]) {
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(216, ay);
        ctx.quadraticCurveTo(256, ay + 6, 296, ay);
        ctx.stroke();
      }
      // Serratus ribs along flanks
      ctx.lineWidth = 4;
      for (let r = 0; r < 3; r++) {
        ctx.beginPath();
        ctx.moveTo(176, 126 + r * 22);
        ctx.lineTo(202, 138 + r * 22);
        ctx.moveTo(336, 126 + r * 22);
        ctx.lineTo(310, 138 + r * 22);
        ctx.stroke();
      }
      // Spine groove on back (x=0 / x=512)
      for (const bx of [0, 512]) {
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(bx, 38);
        ctx.lineTo(bx, 216);
        ctx.stroke();
      }
      // Subtle gamma veins
      ctx.strokeStyle = 'rgba(132, 204, 22, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(194, 52);
      ctx.quadraticCurveTo(212, 74, 226, 92);
      ctx.moveTo(318, 52);
      ctx.quadraticCurveTo(300, 74, 286, 92);
      ctx.stroke();
    } else if (chestSkin === 'vaquero') {
      // Woven Western Plaid Shirt + Tailored Stitched Leather Vest integrated into torso UVs
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
      for (let i = 0; i < 512; i += 32) ctx.fillRect(i, 0, 10, 256);
      for (let j = 0; j < 256; j += 32) ctx.fillRect(0, j, 512, 10);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
      for (let i = 16; i < 512; i += 32) ctx.fillRect(i, 0, 5, 256);
      for (let j = 16; j < 256; j += 32) ctx.fillRect(0, j, 512, 5);

      // Tailored Dark Distressed Leather Vest Panels (open front V placket at x=240..272)
      const leatherGrad = ctx.createLinearGradient(0, 26, 0, 245);
      leatherGrad.addColorStop(0, '#78350f');
      leatherGrad.addColorStop(0.5, '#5c260a');
      leatherGrad.addColorStop(1, '#451a03');
      ctx.fillStyle = leatherGrad;
      ctx.fillRect(156, 36, 86, 210);
      ctx.fillRect(270, 36, 86, 210);
      ctx.fillRect(0, 34, 114, 212);
      ctx.fillRect(398, 34, 114, 212);

      // Saddle leather border stitching & brass snap buttons
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(160, 40, 78, 202);
      ctx.strokeRect(274, 40, 78, 202);
      ctx.setLineDash([]);

      for (const by of [86, 134, 182]) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(234, by, 4, 0, Math.PI * 2);
        ctx.arc(278, by, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // Red bandana scarf collar wrap
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, 0, 512, 34);
    } else {
      // Standard Realistic URP Enduro / Trail Jersey matching attached reference screenshots
      const base = new THREE.Color(jerseyColor);
      const topLit = base.clone().lerp(new THREE.Color('#ffffff'), 0.08);
      const shaded = base.clone().lerp(new THREE.Color('#090d16'), 0.34);
      const darkRaglan = base.clone().lerp(new THREE.Color('#0b0f19'), 0.65);

      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, `#${topLit.getHexString()}`);
      grad.addColorStop(0.55, `#${base.getHexString()}`);
      grad.addColorStop(1, `#${shaded.getHexString()}`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 256);

      // Dark raglan shoulder transition gradients (u=0.2..0.34 and u=0.66..0.80)
      for (const sx of [128, 384]) {
        const sGrad = ctx.createRadialGradient(sx, 54, 12, sx, 74, 92);
        sGrad.addColorStop(0, `#${darkRaglan.getHexString()}`);
        sGrad.addColorStop(1, 'rgba(9, 13, 22, 0)');
        ctx.fillStyle = sGrad;
        ctx.fillRect(sx - 96, 0, 192, 196);
      }

      // Baked multi-directional cloth tension folds & lumbar creases (reduces cylinder look!)
      ctx.lineCap = 'round';
      for (let f = 0; f < 6; f++) {
        const fy = 122 + f * 20;
        const fGrad = ctx.createLinearGradient(0, fy - 7, 0, fy + 7);
        fGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        fGrad.addColorStop(0.5, 'rgba(5, 8, 16, 0.22)');
        fGrad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
        ctx.fillStyle = fGrad;
        ctx.beginPath();
        ctx.moveTo(0, fy - 4);
        ctx.bezierCurveTo(130, fy + (f % 2 === 0 ? 11 : -9), 380, fy + (f % 2 === 0 ? -9 : 11), 512, fy - 4);
        ctx.lineTo(512, fy + 9);
        ctx.bezierCurveTo(380, fy + (f % 2 === 0 ? 4 : 22), 130, fy + (f % 2 === 0 ? 22 : 4), 0, fy + 9);
        ctx.closePath();
        ctx.fill();
      }

      // Side breathable mesh panels
      ctx.fillStyle = 'rgba(10, 14, 23, 0.42)';
      ctx.fillRect(102, 52, 54, 184);
      ctx.fillRect(356, 52, 54, 184);
      ctx.fillStyle = 'rgba(248, 250, 252, 0.09)';
      for (let py = 58; py < 230; py += 7) {
        for (let px = 108; px < 152; px += 7) ctx.fillRect(px, py, 2, 2);
        for (let px = 362; px < 406; px += 7) ctx.fillRect(px, py, 2, 2);
      }

      // Quarter-zip chest track & front medallion crest (x=256)
      ctx.fillStyle = 'rgba(10, 14, 23, 0.62)';
      ctx.fillRect(254, 8, 4, 62);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(253, 58, 6, 8);

      ctx.fillStyle = 'rgba(10, 14, 23, 0.78)';
      ctx.beginPath();
      ctx.arc(256, 98, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 17px "Oxanium", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LA FUGA', 256, 98);

      // Bold Circular Racing Medallion on UPPER BACK (wraps seamlessly at x=0 / x=512 like image_c51e845c.png!)
      for (const bx of [0, 512]) {
        ctx.fillStyle = 'rgba(10, 14, 23, 0.85)';
        ctx.beginPath();
        ctx.arc(bx, 98, 48, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 5;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = '900 18px "Oxanium", "Segoe UI", Arial, sans-serif';
        ctx.fillText('LA FUGA', bx, 86);
        ctx.fillStyle = accentColor;
        ctx.font = '900 24px "JetBrains Mono", monospace';
        ctx.fillText('07', bx, 114);
      }

      // Rear jersey pockets seam line
      ctx.fillStyle = 'rgba(10, 14, 23, 0.34)';
      ctx.fillRect(0, 174, 62, 60);
      ctx.fillRect(450, 174, 62, 60);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 172, 62, 2.5);
      ctx.fillRect(450, 172, 62, 2.5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createFrameBrandDecalTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = 'italic 800 30px "Oxanium", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LA FUGA', 128, 30);
    ctx.fillStyle = accentHex;
    ctx.fillRect(36, 48, 184, 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRotorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(64, 64, 62, 0, Math.PI * 2);
    ctx.fill();

    // Inner spider cutout
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(64, 64, 34, 0, Math.PI * 2);
    ctx.fill();

    // Cooling vents along rotor braking track
    ctx.fillStyle = '#0f172a';
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const r = i % 2 === 0 ? 48 : 54;
      ctx.beginPath();
      ctx.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Unused legacy normal map removed in favor of getSharedRiderTextures()

function createTireRubberTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle ribbed rubber tread & dusty brown trail tire wear
  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = 'rgba(10, 12, 16, 0.55)';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = 'rgba(116, 94, 72, 0.16)';
    ctx.fillRect(0, y + 4, 128, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  return tex;
}

function createFaceSkinTexture(
  skinHex: string,
  hairHex: string,
  hasStubble: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(skinHex);
    const warmCheek = base.clone().lerp(new THREE.Color('#c85542'), 0.34);
    const shadowTone = base.clone().lerp(new THREE.Color('#4a2318'), 0.38);
    const highlightTone = base.clone().lerp(new THREE.Color('#ffe8d8'), 0.26);

    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle sunlit forehead, brow bone & nose-bridge dermal specular zone
    const foreGrad = ctx.createRadialGradient(256, 208, 12, 256, 208, 134);
    foreGrad.addColorStop(0, `rgba(${Math.round(highlightTone.r * 255)},${Math.round(highlightTone.g * 255)},${Math.round(highlightTone.b * 255)},0.58)`);
    foreGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = foreGrad;
    ctx.fillRect(96, 108, 320, 204);

    // Warm capillary flush on cheekbones, ears & nose bridge
    for (const cx of [212, 300]) {
      const cheekGrad = ctx.createRadialGradient(cx, 286, 4, cx, 286, 40);
      cheekGrad.addColorStop(0, `rgba(${Math.round(warmCheek.r * 255)},${Math.round(warmCheek.g * 255)},${Math.round(warmCheek.b * 255)},0.48)`);
      cheekGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cheekGrad;
      ctx.fillRect(cx - 46, 240, 92, 96);
    }

    // Subtle nasolabial & zygomatic hollow shading for URP portrait depth
    ctx.strokeStyle = `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.18)`;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(256 + side * 14, 294);
      ctx.quadraticCurveTo(256 + side * 24, 308, 256 + side * 22, 326);
      ctx.stroke();
    }

    // Jawline & lower chin subtle ambient occlusion
    const jawGrad = ctx.createLinearGradient(0, 330, 0, 495);
    jawGrad.addColorStop(0, 'rgba(0,0,0,0)');
    jawGrad.addColorStop(0.55, `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.32)`);
    jawGrad.addColorStop(1, `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.56)`);
    ctx.fillStyle = jawGrad;
    ctx.fillRect(0, 330, 512, 182);

    // Hair cap across scalp top & back/sides with fine feathered hair strands
    ctx.fillStyle = hairHex;
    ctx.fillRect(0, 0, 512, 174);
    ctx.fillRect(0, 150, 152, 225);
    ctx.fillRect(360, 150, 152, 225);
    ctx.beginPath();
    ctx.moveTo(152, 165);
    ctx.lineTo(176, 170);
    ctx.lineTo(168, 296);
    ctx.lineTo(148, 296);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(360, 165);
    ctx.lineTo(336, 170);
    ctx.lineTo(344, 296);
    ctx.lineTo(364, 296);
    ctx.closePath();
    ctx.fill();

    // Soft forehead hairline curve + subtle baby-hair feathering
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(256, 202, 86, 46, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hairHex;
    ctx.lineWidth = 1.6;
    for (let sx = 188; sx <= 324; sx += 8) {
      ctx.beginPath();
      ctx.moveTo(sx, 168);
      ctx.lineTo(sx + (sx - 256) * 0.06, 180 + Math.abs(sx - 256) * 0.08);
      ctx.stroke();
    }

    // Athletic 5-o'clock stubble with micro-speckle texture along lower jaw
    if (hasStubble) {
      ctx.fillStyle = 'rgba(20, 16, 16, 0.16)';
      ctx.beginPath();
      ctx.ellipse(256, 368, 72, 48, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = 'rgba(15, 12, 12, 0.22)';
      for (let sy = 334; sy < 394; sy += 5) {
        for (let sx = 196; sx < 316; sx += 6) {
          if (((sx * 7 + sy * 13) % 5) === 0) ctx.fillRect(sx, sy, 1.5, 1.5);
        }
      }
    }

    // Natural multi-stroke eyebrows
    ctx.strokeStyle = hairHex;
    ctx.lineCap = 'round';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(211, 240);
    ctx.quadraticCurveTo(227, 231, 243, 239);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(269, 239);
    ctx.quadraticCurveTo(285, 231, 301, 240);
    ctx.stroke();

    // Realistic eyes (soft orbit AO, shaded upper sclera, limbal iris ring, pupil, dual catchlights)
    for (const ex of [227, 285]) {
      ctx.fillStyle = `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.36)`;
      ctx.beginPath();
      ctx.ellipse(ex, 255, 17, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f3efec';
      ctx.beginPath();
      ctx.ellipse(ex, 256, 12.6, 6.9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Upper lid ambient shadow over sclera
      ctx.fillStyle = 'rgba(30, 20, 18, 0.22)';
      ctx.beginPath();
      ctx.ellipse(ex, 252.5, 12.2, 3.2, 0, 0, Math.PI);
      ctx.fill();

      // Outer limbal ring + detailed iris
      ctx.fillStyle = '#1b110c';
      ctx.beginPath();
      ctx.arc(ex, 256, 6.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#4a2e1f';
      ctx.beginPath();
      ctx.arc(ex, 256, 5.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(ex, 256, 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex - 1.9, 254.1, 1.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + 2.0, 257.6, 0.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#1a110d';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(ex, 255.5, 13, 6.8, 0, Math.PI + 0.22, Math.PI * 2 - 0.22);
      ctx.stroke();
    }

    // Subtle nose base shadow & nostril dimples
    ctx.fillStyle = `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.36)`;
    ctx.beginPath();
    ctx.ellipse(256, 297, 11.5, 5.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Realistic contoured lips with soft chin shadow underneath
    const upperLip = base.clone().lerp(new THREE.Color('#96423d'), 0.5);
    const lowerLip = base.clone().lerp(new THREE.Color('#c76b63'), 0.44);
    ctx.fillStyle = `#${upperLip.getHexString()}`;
    ctx.beginPath();
    ctx.moveTo(239, 323);
    ctx.quadraticCurveTo(249, 316, 256, 319);
    ctx.quadraticCurveTo(263, 316, 273, 323);
    ctx.quadraticCurveTo(256, 326, 239, 323);
    ctx.fill();

    ctx.fillStyle = `#${lowerLip.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(256, 326.5, 14, 4.5, 0, 0, Math.PI);
    ctx.fill();

    ctx.strokeStyle = 'rgba(55, 22, 18, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(240, 323);
    ctx.lineTo(272, 323);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createLimbSkinTexture(skinHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(skinHex);
    const sunlit = base.clone().lerp(new THREE.Color('#ffd9c2'), 0.14);
    const tanned = base.clone().lerp(new THREE.Color('#c25d3f'), 0.24);
    const deep = base.clone().lerp(new THREE.Color('#703522'), 0.22);
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, `#${sunlit.getHexString()}`);
    grad.addColorStop(0.35, `#${tanned.getHexString()}`);
    grad.addColorStop(0.7, `#${base.getHexString()}`);
    grad.addColorStop(1, `#${deep.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle organic dermal warmth & tendon/muscle contour tone variation
    const musGrad = ctx.createRadialGradient(128, 96, 12, 128, 96, 118);
    musGrad.addColorStop(0, 'rgba(255, 226, 204, 0.14)');
    musGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = musGrad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClothWeaveTexture(
  clothHex: string,
  isDenim = false,
  stripeHex?: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(clothHex);
    const light = base.clone().lerp(new THREE.Color('#ffffff'), isDenim ? 0.14 : 0.1);
    const dark = base.clone().lerp(new THREE.Color('#000000'), isDenim ? 0.28 : 0.22);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, `#${light.getHexString()}`);
    grad.addColorStop(0.55, `#${base.getHexString()}`);
    grad.addColorStop(1, `#${dark.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Technical weave & diagonal garment crease shadows
    ctx.fillStyle = 'rgba(255, 255, 255, 0.036)';
    for (let y = 0; y < 256; y += 3) ctx.fillRect(0, y, 256, 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.048)';
    for (let x = 0; x < 256; x += 3) ctx.fillRect(x, 0, 1, 256);

    for (const fy of [76, 134, 188]) {
      const fGrad = ctx.createLinearGradient(0, fy - 6, 0, fy + 6);
      fGrad.addColorStop(0, 'rgba(0,0,0,0)');
      fGrad.addColorStop(0.5, 'rgba(6, 8, 14, 0.18)');
      fGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fGrad;
      ctx.fillRect(0, fy - 6, 256, 12);
    }

    // Vertical athletic side stripes (visible on outer thigh panels)
    if (stripeHex) {
      ctx.fillStyle = stripeHex;
      ctx.fillRect(54, 0, 8, 240);
      ctx.fillRect(66, 0, 5, 240);
      ctx.fillRect(184, 0, 5, 240);
      ctx.fillRect(193, 0, 8, 240);
    }

    // Stitched hem band near bottom edge
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, 238);
    ctx.lineTo(256, 238);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function createAthleticSneakerTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    // Ballistic breathable shoe mesh micro-grid
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let y = 6; y < 250; y += 6) {
      for (let x = 6; x < 250; x += 6) ctx.fillRect(x, y, 2, 2);
    }
    // Bold TPU welded racing stripes & heel cup overlay
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.moveTo(16, 170);
    ctx.lineTo(132, 92);
    ctx.lineTo(164, 92);
    ctx.lineTo(64, 170);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(10, 14, 23, 0.6)';
    ctx.fillRect(0, 198, 256, 58);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createHydrationPackTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#1e2533');
    grad.addColorStop(0.5, '#151b26');
    grad.addColorStop(1, '#0d111a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Ripstop ballistic diamond grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 256; i += 10) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }

    // Center molded zip channel & ergonomic accent trim (centered at u=0 / u=0.5)
    for (const cx of [0, 128, 256]) {
      ctx.fillStyle = 'rgba(8, 11, 18, 0.65)';
      ctx.fillRect(cx - 24, 34, 48, 182);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 24, 48);
      ctx.lineTo(cx - 16, 206);
      ctx.moveTo(cx + 24, 48);
      ctx.lineTo(cx + 16, 206);
      ctx.stroke();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.fillRect(cx - 2, 42, 4, 152);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createCapLogoTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 96);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(22, 26);
    ctx.lineTo(38, 48);
    ctx.lineTo(90, 48);
    ctx.lineTo(106, 26);
    ctx.stroke();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(52, 48);
    ctx.lineTo(64, 68);
    ctx.lineTo(76, 48);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 18px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LA FUGA', 64, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSpiderWebTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 165);
    grad.addColorStop(0, '#dc2626');
    grad.addColorStop(0.65, '#991b1b');
    grad.addColorStop(1, '#111827');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(128, 128);
      ctx.lineTo(128 + Math.cos(a) * 180, 128 + Math.sin(a) * 180);
      ctx.stroke();
    }
    for (const r of [24, 48, 76, 108, 142]) {
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const px = 128 + Math.cos(a) * r;
        const py = 128 + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.quadraticCurveTo(128 + Math.cos(a - Math.PI / 12) * (r * 0.88), 128 + Math.sin(a - Math.PI / 12) * (r * 0.88), px, py);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSpiderSuitLimbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#1d4ed8');
    grad.addColorStop(0.55, '#1e3a8a');
    grad.addColorStop(1, '#1e40af');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle muscle shadow & tactical honeycomb fabric texture
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (let y = 0; y < 256; y += 12) {
      for (let x = 0; x < 256; x += 12) ctx.strokeRect(x, y, 8, 8);
    }
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(108, 0, 40, 256);
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 3;
    ctx.strokeRect(108, -4, 40, 264);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSpiderMaskFaceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 250, 24, 256, 256, 280);
    grad.addColorStop(0, '#ef4444');
    grad.addColorStop(0.58, '#dc2626');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // True equirectangular spherical projection centered on nose bridge (lon=0, lat=-0.06)
    // eliminates pole pinching when wrapped around cranium SphereGeometry!
    const projectSphere = (dirX: number, dirY: number, dirZ: number): [number, number] => {
      const len = Math.hypot(dirX, dirY, dirZ) || 1;
      const nx = dirX / len;
      const ny = Math.max(-0.999, Math.min(0.999, dirY / len));
      const nz = dirZ / len;
      const lon = Math.atan2(nx, nz); // [-PI, PI], front nose is lon=0 -> u=0.5 -> x=256
      const lat = Math.asin(ny); // [-PI/2, PI/2], top is +PI/2 -> y=0
      const u = 0.5 + lon / (Math.PI * 2);
      const v = 0.5 - lat / Math.PI;
      return [u * 512, v * 512];
    };

    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';

    const spokes = 12;
    for (let i = 0; i < spokes; i++) {
      const ang = (i / spokes) * Math.PI * 2;
      ctx.beginPath();
      let started = false;
      let prevX = 0;
      for (let step = 0; step <= 26; step++) {
        const theta = (step / 26) * Math.PI * 0.92;
        const dx = Math.sin(theta) * Math.cos(ang);
        const dy = Math.sin(theta) * Math.sin(ang);
        const dz = Math.cos(theta);
        const [px, py] = projectSphere(dx, dy, dz);
        if (!started || Math.abs(px - prevX) > 220) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
        prevX = px;
      }
      ctx.stroke();
    }

    for (const ringDeg of [16, 32, 50, 70, 92, 116, 142]) {
      const theta = (ringDeg * Math.PI) / 180;
      ctx.beginPath();
      let prevX = 0;
      for (let s = 0; s <= 48; s++) {
        const ang = (s / 48) * Math.PI * 2;
        const sag = Math.abs(Math.sin(ang * (spokes * 0.5))) * 0.05;
        const rt = Math.min(Math.PI - 0.12, theta - sag);
        const [px, py] = projectSphere(
          Math.sin(rt) * Math.cos(ang),
          Math.sin(rt) * Math.sin(ang),
          Math.cos(rt)
        );
        if (s === 0 || Math.abs(px - prevX) > 220) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        prevX = px;
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createThemedFaceTexture(
  theme: Exclude<CharacterSkinSetId, 'spiderman'>,
  fallbackSkin: string,
  fallbackHair: string
): THREE.CanvasTexture {
  const skinHex =
    theme === 'hulk'
      ? '#4d8b31'
      : theme === 'superman'
      ? '#e6b696'
      : theme === 'vaquero'
      ? '#cf8e67'
      : fallbackSkin;
  const hairHex =
    theme === 'hulk'
      ? '#0b0d10'
      : theme === 'superman'
      ? '#0f172a'
      : theme === 'vaquero'
      ? '#2b1810'
      : fallbackHair;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(skinHex);
    const shadowTone = base.clone().lerp(new THREE.Color(theme === 'hulk' ? '#1a3812' : '#5a2d1e'), 0.36);
    const highlightTone = base.clone().lerp(new THREE.Color(theme === 'hulk' ? '#84cc16' : '#ffe6d5'), 0.2);

    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, 512, 512);

    const foreGrad = ctx.createRadialGradient(256, 210, 14, 256, 210, 136);
    foreGrad.addColorStop(
      0,
      `rgba(${Math.round(highlightTone.r * 255)},${Math.round(highlightTone.g * 255)},${Math.round(
        highlightTone.b * 255
      )},0.48)`
    );
    foreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = foreGrad;
    ctx.fillRect(96, 110, 320, 210);

    const jawGrad = ctx.createLinearGradient(0, 330, 0, 490);
    jawGrad.addColorStop(0, 'rgba(0,0,0,0)');
    jawGrad.addColorStop(
      1,
      `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(
        shadowTone.b * 255
      )},0.52)`
    );
    ctx.fillStyle = jawGrad;
    ctx.fillRect(0, 330, 512, 182);

    // Hair cap across scalp top & back/sides
    ctx.fillStyle = hairHex;
    ctx.fillRect(0, 0, 512, 174);
    ctx.fillRect(0, 150, 152, 225);
    ctx.fillRect(360, 150, 152, 225);

    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(256, 202, 86, 46, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    if (theme === 'vaquero') {
      ctx.fillStyle = 'rgba(28, 16, 10, 0.2)';
      ctx.beginPath();
      ctx.ellipse(256, 366, 74, 48, 0, 0, Math.PI);
      ctx.fill();

      ctx.fillStyle = '#2b1810';
      ctx.beginPath();
      ctx.moveTo(256, 306);
      ctx.quadraticCurveTo(234, 302, 218, 322);
      ctx.quadraticCurveTo(238, 318, 256, 314);
      ctx.quadraticCurveTo(274, 318, 294, 322);
      ctx.quadraticCurveTo(278, 302, 256, 306);
      ctx.fill();
    }

    ctx.strokeStyle = hairHex;
    ctx.lineCap = 'round';
    ctx.lineWidth = theme === 'hulk' ? 9.5 : 6.5;
    ctx.beginPath();
    ctx.moveTo(212, theme === 'hulk' ? 232 : 240);
    ctx.quadraticCurveTo(227, theme === 'hulk' ? 236 : 232, 243, theme === 'hulk' ? 248 : 239);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(269, theme === 'hulk' ? 248 : 239);
    ctx.quadraticCurveTo(285, theme === 'hulk' ? 236 : 232, 300, theme === 'hulk' ? 232 : 240);
    ctx.stroke();

    const irisHex = theme === 'superman' ? '#1d4ed8' : theme === 'hulk' ? '#15803d' : '#2d1c14';
    for (const ex of [227, 285]) {
      ctx.fillStyle = '#f8f5f2';
      ctx.beginPath();
      ctx.ellipse(ex, 256, 12.5, theme === 'hulk' ? 5.8 : 6.8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = irisHex;
      ctx.beginPath();
      ctx.arc(ex, 256, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(ex, 256, 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex - 1.8, 254.2, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (theme === 'hulk') {
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.roundRect(228, 316, 56, 18, 6);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(232, 319, 48, 11);
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 1.6;
      for (let tx = 240; tx <= 272; tx += 8) {
        ctx.beginPath();
        ctx.moveTo(tx, 319);
        ctx.lineTo(tx, 330);
        ctx.stroke();
      }
    } else {
      const upperLip = base.clone().lerp(new THREE.Color('#9e4742'), 0.45);
      const lowerLip = base.clone().lerp(new THREE.Color('#c26860'), 0.4);
      ctx.fillStyle = `#${upperLip.getHexString()}`;
      ctx.beginPath();
      ctx.moveTo(239, 323);
      ctx.quadraticCurveTo(256, 317, 273, 323);
      ctx.quadraticCurveTo(256, 326, 239, 323);
      ctx.fill();
      ctx.fillStyle = `#${lowerLip.getHexString()}`;
      ctx.beginPath();
      ctx.ellipse(256, 326.5, 14, 4.5, 0, 0, Math.PI);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createVaqueroPlaidTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
    for (let i = 0; i < 128; i += 32) {
      ctx.fillRect(i, 0, 12, 128);
      ctx.fillRect(0, i, 128, 12);
    }
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    for (let i = 16; i < 128; i += 32) {
      ctx.fillRect(i, 0, 6, 128);
      ctx.fillRect(0, i, 128, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStripedPaintTexture(baseHex: string, stripeHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);

    // Bold twin longitudinal racing stripes + crisp highlight pins
    ctx.fillStyle = stripeHex;
    ctx.fillRect(24, 0, 22, 128);
    ctx.fillRect(82, 0, 22, 128);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(20, 0, 3, 128);
    ctx.fillRect(105, 0, 3, 128);

    // Subtle circumferential band so stripes read clearly from side & front views
    ctx.fillStyle = stripeHex;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, 56, 128, 16);
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function buildWheel(
  radius: number,
  tireThickness: number,
  deepRim: boolean,
  spokeCount: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  carbonRimMat: THREE.Material,
  spokeMat: THREE.Material,
  rotorMat: THREE.Material,
  isRearWheel: boolean,
  accentRingMat?: THREE.Material,
  secondaryRingMat?: THREE.Material,
  altSpokeMat?: THREE.Material
): THREE.Group {
  const wheel = new THREE.Group();

  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tireThickness, 14, 32),
    tireMat
  );
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  const rimTube = deepRim ? 0.04 : 0.018;
  const rimRadius = radius - tireThickness * 0.72 - (deepRim ? 0.025 : 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, rimTube, 10, 32),
    deepRim ? carbonRimMat : rimMat
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  if (accentRingMat) {
    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(0.14, rimRadius - 0.016), 0.012, 6, 30),
      accentRingMat
    );
    accentRing.rotation.y = Math.PI / 2;
    wheel.add(accentRing);
  }

  if (secondaryRingMat) {
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(0.11, rimRadius - 0.056), 0.009, 6, 30),
      secondaryRingMat
    );
    innerRing.rotation.y = Math.PI / 2;
    wheel.add(innerRing);
  }

  // Aggressive knobby MTB tread lugs merged into a single GPU-friendly mesh
  if (tireThickness >= 0.045) {
    const lugCount = 26;
    const lugGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < lugCount; i++) {
      const angle = (i / lugCount) * Math.PI * 2;
      const latOffset = i % 2 === 0 ? 0 : (i % 4 === 1 ? -1 : 1) * tireThickness * 0.42;
      const lug = new THREE.BoxGeometry(tireThickness * 0.85, 0.016, 0.026);
      lug.rotateX(-angle);
      lug.translate(
        latOffset,
        Math.cos(angle) * (radius + tireThickness * 0.94),
        Math.sin(angle) * (radius + tireThickness * 0.94)
      );
      lugGeos.push(lug);
    }
    const mergedLugs = mergeGeometries(lugGeos, false);
    lugGeos.forEach((g) => g.dispose());
    if (mergedLugs) {
      const lugsMesh = new THREE.Mesh(mergedLugs, tireMat);
      lugsMesh.castShadow = true;
      wheel.add(lugsMesh);
    }
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.118, 14), rimMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  // Left & Right hub spoke flanges for true 3D crossed-spoke wheel depth
  for (const fx of [-0.032, 0.032]) {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.008, 14), rimMat);
    flange.rotation.z = Math.PI / 2;
    flange.position.x = fx;
    wheel.add(flange);
  }

  // Hydraulic slotted disc brake rotor on left side (-X)
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.0045, 22), rotorMat);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = -0.044;
  wheel.add(rotor);

  // Anodized Presta valve stem pointing inward from rim
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.026, 6), rimMat);
  valve.position.set(0, rimRadius - 0.022, 0);
  wheel.add(valve);

  // Rear multi-speed wide-range MTB cassette cogset on drive side (+X)
  if (isRearWheel) {
    const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.078, 0.028, 16), rotorMat);
    cassette.rotation.z = -Math.PI / 2;
    cassette.position.x = 0.042;
    wheel.add(cassette);
  }

  // Tangential cross-laced spokes from left & right hub flanges to rim center
  const effectiveSpokes = Math.max(spokeCount * 2, 16);
  const spokeRStart = 0.034;
  const spokeREnd = Math.max(0.14, rimRadius - 0.01);
  for (let i = 0; i < effectiveSpokes; i++) {
    const isLeftFlange = i % 2 === 0;
    const flangeX = isLeftFlange ? -0.031 : 0.031;
    const baseAngle = (i / effectiveSpokes) * Math.PI * 2;
    const crossOffset = (i % 4 < 2 ? 1 : -1) * 0.24;
    const pHub = new THREE.Vector3(
      flangeX,
      Math.cos(baseAngle) * spokeRStart,
      Math.sin(baseAngle) * spokeRStart
    );
    const pRim = new THREE.Vector3(
      0,
      Math.cos(baseAngle + crossOffset) * spokeREnd,
      Math.sin(baseAngle + crossOffset) * spokeREnd
    );
    const mat = altSpokeMat && i % 2 === 1 ? altSpokeMat : spokeMat;
    wheel.add(makeTubeBetween(pHub, pRim, 0.0024, mat, false, 5));
  }

  return wheel;
}

export function createBicycleRig(
  contactShadowMap: THREE.Texture,
  loadout: PlayerLoadout
): BicycleRig {
  const rider = RIDER_PRESETS.find((r) => r.id === loadout.riderId) ?? RIDER_PRESETS[0];
  const bikeModel = BIKE_MODELS.find((b) => b.id === loadout.bikeModelId) ?? BIKE_MODELS[0];
  const paint = PAINT_FINISHES.find((p) => p.id === loadout.paintId) ?? PAINT_FINISHES[0];
  const wheelOpt = WHEEL_OPTIONS.find((w) => w.id === loadout.wheelId) ?? WHEEL_OPTIONS[0];
  const barOpt = HANDLEBAR_OPTIONS.find((h) => h.id === loadout.handlebarId) ?? HANDLEBAR_OPTIONS[0];
  const forkOpt = FORK_OPTIONS.find((f) => f.id === loadout.forkId) ?? FORK_OPTIONS[0];

  const root = new THREE.Group();

  // Contact shadow grounding plane
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 2.3),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.025;
  root.add(shadowPlane);

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.order = 'YXZ';
  root.add(tiltGroup);

  const createdTextures: THREE.Texture[] = [];

  const isProNeon = bikeModel.id === 'pro-neon';
  const isProGold = bikeModel.id === 'pro-dorada';
  const isProSpiderman = bikeModel.id === 'pro-spiderman';

  // Automotive Clearcoat MeshPhysicalMaterial for painted alloy/carbon frames
  const frameMat = isProNeon
    ? new THREE.MeshStandardMaterial({
        color: 0x061326,
        metalness: 0.72,
        roughness: 0.18,
        emissive: 0x00d9ff,
        emissiveIntensity: 0.95,
      })
    : isProGold
    ? new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.94,
        roughness: 0.14,
        emissive: 0x713f12,
        emissiveIntensity: 0.22,
      })
    : isProSpiderman
    ? new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        metalness: 0.78,
        roughness: 0.2,
        emissive: 0x450a0a,
        emissiveIntensity: 0.18,
      })
    : paint.stripeHex
    ? (() => {
        const tex = createStripedPaintTexture(paint.hex, paint.stripeHex);
        createdTextures.push(tex);
        return new THREE.MeshPhysicalMaterial({
          map: tex,
          color: 0xffffff,
          metalness: Math.min(0.84, paint.metalness + 0.12),
          roughness: Math.max(0.18, paint.roughness * 0.85),
          clearcoat: 0.65,
          clearcoatRoughness: 0.16,
        });
      })()
    : new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(paint.hex),
        metalness: Math.min(0.82, paint.metalness + 0.1),
        roughness: Math.max(0.18, paint.roughness * 0.85),
        clearcoat: paint.id === 'carbon' ? 0.22 : 0.68,
        clearcoatRoughness: paint.id === 'carbon' ? 0.42 : 0.15,
      });

  // Self-lit LED materials for Apex PRO Neon (toneMapped: false makes LED strips pop brightly!)
  const proNeonCyanLedMat = isProNeon
    ? new THREE.MeshBasicMaterial({
        color: 0x00f5ff,
        toneMapped: false,
      })
    : null;
  const proNeonMagentaLedMat = isProNeon
    ? new THREE.MeshBasicMaterial({
        color: 0xff2a9d,
        toneMapped: false,
      })
    : null;
  const proNeonLimeLedMat = isProNeon
    ? new THREE.MeshBasicMaterial({
        color: 0x38ff8c,
        toneMapped: false,
      })
    : null;

  const proGoldHighlightMat = isProGold
    ? new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        metalness: 0.96,
        roughness: 0.12,
        emissive: 0x854d0e,
        emissiveIntensity: 0.25,
      })
    : null;

  const spideyBlueMat = isProSpiderman
    ? new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        metalness: 0.82,
        roughness: 0.2,
        emissive: 0x0f172a,
        emissiveIntensity: 0.15,
      })
    : null;
  const spideyWebMat = isProSpiderman
    ? (() => {
        const tex = createSpiderWebTexture();
        createdTextures.push(tex);
        return new THREE.MeshStandardMaterial({
          map: tex,
          metalness: 0.48,
          roughness: 0.28,
          side: THREE.DoubleSide,
        });
      })()
    : null;
  const spideyEyeLedMat = isProSpiderman
    ? new THREE.MeshBasicMaterial({
        color: 0xf8fafc,
        toneMapped: false,
      })
    : null;

  const sharedTextures = getSharedRiderTextures();
  const { clothNormalMap, skinNormalMap, leatherNormalMap, carbonNormalMap } = sharedTextures;

  const carbonMat = new THREE.MeshStandardMaterial({
    color: isProGold ? 0x0f172a : isProNeon ? 0x050814 : 0x1e293b,
    normalMap: carbonNormalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.35,
    roughness: 0.48,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: isProNeon ? 0x22d3ee : isProGold ? 0xfde047 : isProSpiderman ? 0x2563eb : 0xfbbf24,
    emissive: isProNeon ? 0x00e5ff : 0x000000,
    emissiveIntensity: isProNeon ? 1.35 : 0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: isProGold ? 0xfacc15 : isProNeon ? 0x38bdf8 : isProSpiderman ? 0xdc2626 : 0xe2e8f0,
    emissive: isProNeon ? 0x0284c7 : 0x000000,
    emissiveIntensity: isProNeon ? 0.55 : 0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const tireRubberTex = sharedTextures.tireRubberTex;

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tireRubberTex,
    metalness: 0.04,
    roughness: 0.88,
  });
  const rotorTex = sharedTextures.rotorTex;
  const rotorMat = new THREE.MeshStandardMaterial({
    map: rotorTex,
    color: 0xe2e8f0,
    metalness: 0.9,
    roughness: 0.22,
  });
  const headSkin = loadout.headSkinId;
  const chestSkin = loadout.chestSkinId;
  const legsSkin = loadout.legsSkinId;
  const shoesSkin = loadout.shoesSkinId;

  const effectiveChestJerseyColor =
    chestSkin === 'spiderman'
      ? '#dc2626'
      : chestSkin === 'superman'
      ? '#1d4ed8'
      : chestSkin === 'policia'
      ? '#1e3a5f'
      : chestSkin === 'hulk'
      ? '#4d8b31'
      : chestSkin === 'vaquero'
      ? '#b91c1c'
      : rider.jerseyColor;

  const effectiveChestAccentColor =
    chestSkin === 'spiderman'
      ? '#1d4ed8'
      : chestSkin === 'superman'
      ? '#facc15'
      : chestSkin === 'policia'
      ? '#facc15'
      : chestSkin === 'hulk'
      ? '#7c3aed'
      : chestSkin === 'vaquero'
      ? '#f59e0b'
      : rider.helmetColor === '#151922'
      ? '#f59e0b'
      : rider.helmetColor;

  const jerseyClothTex = createTorsoJerseyTexture(
    effectiveChestJerseyColor,
    effectiveChestAccentColor,
    chestSkin
  );
  const sleeveClothTex =
    chestSkin === 'spiderman'
      ? createSpiderSuitLimbTexture()
      : chestSkin === 'hulk'
      ? createLimbSkinTexture('#4d8b31')
      : chestSkin === 'vaquero'
      ? createVaqueroPlaidTexture()
      : createClothWeaveTexture(
          effectiveChestJerseyColor,
          false,
          chestSkin ? undefined : effectiveChestAccentColor
        );

  const effectiveShortsColor =
    legsSkin === 'spiderman'
      ? '#1d4ed8'
      : legsSkin === 'superman'
      ? '#1d4ed8'
      : legsSkin === 'policia'
      ? '#172554'
      : legsSkin === 'hulk'
      ? '#6d28d9'
      : legsSkin === 'vaquero'
      ? '#1e3a8a'
      : rider.shortsColor;
  const shortsClothTex = createClothWeaveTexture(
    effectiveShortsColor,
    true,
    legsSkin ? undefined : effectiveChestAccentColor
  );

  const sneakerUpperTex =
    shoesSkin === 'hulk'
      ? createLimbSkinTexture('#4d8b31')
      : createAthleticSneakerTexture(
          shoesSkin === 'spiderman' || shoesSkin === 'superman'
            ? '#b91c1c'
            : shoesSkin === 'policia'
            ? '#0f172a'
            : shoesSkin === 'vaquero'
            ? '#7c2d12'
            : '#161b26',
          shoesSkin ? '#e2e8f0' : effectiveChestAccentColor
        );

  const headSkinColor =
    headSkin === 'hulk'
      ? '#4d8b31'
      : headSkin === 'superman'
      ? '#e6b696'
      : headSkin === 'vaquero'
      ? '#cf8e67'
      : rider.skinColor;
  const headSkinTex = createLimbSkinTexture(headSkinColor);
  const armSkinTex = createLimbSkinTexture(
    chestSkin === 'hulk' ? '#4d8b31' : rider.skinColor
  );
  const legSkinTex = createLimbSkinTexture(
    legsSkin === 'hulk' ? '#4d8b31' : rider.skinColor
  );
  const footSkinTex = createLimbSkinTexture(
    shoesSkin === 'hulk' ? '#4d8b31' : rider.skinColor
  );

  const faceSkinTex =
    headSkin === 'spiderman'
      ? createSpiderMaskFaceTexture()
      : headSkin
      ? createThemedFaceTexture(
          headSkin,
          rider.skinColor,
          rider.hairColor || '#181414'
        )
      : createFaceSkinTexture(
          rider.skinColor,
          rider.hairColor || '#181414',
          Boolean(rider.hasStubble)
        );
  createdTextures.push(
    jerseyClothTex,
    sleeveClothTex,
    shortsClothTex,
    sneakerUpperTex,
    headSkinTex,
    armSkinTex,
    legSkinTex,
    footSkinTex,
    faceSkinTex
  );

  const torsoJerseyMat = new THREE.MeshPhysicalMaterial({
    map: jerseyClothTex,
    normalMap: chestSkin === 'hulk' ? skinNormalMap : clothNormalMap,
    normalScale: new THREE.Vector2(chestSkin === 'hulk' ? 0.35 : 0.62, chestSkin === 'hulk' ? 0.35 : 0.62),
    color: 0xffffff,
    metalness: chestSkin === 'spiderman' || chestSkin === 'superman' ? 0.1 : 0.02,
    roughness: chestSkin === 'hulk' ? 0.52 : 0.78,
    sheen: chestSkin === 'hulk' ? 0 : 0.42,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color('#fef3c7'),
  });
  applyUrpCharacterShader(torsoJerseyMat, chestSkin === 'hulk' ? 'skin' : 'cloth');

  const jerseyMat = new THREE.MeshPhysicalMaterial({
    map: sleeveClothTex,
    normalMap: chestSkin === 'hulk' ? skinNormalMap : clothNormalMap,
    normalScale: new THREE.Vector2(chestSkin === 'hulk' ? 0.35 : 0.62, chestSkin === 'hulk' ? 0.35 : 0.62),
    color: 0xffffff,
    metalness: chestSkin === 'spiderman' || chestSkin === 'superman' ? 0.1 : 0.02,
    roughness: chestSkin === 'hulk' ? 0.52 : 0.78,
    sheen: chestSkin === 'hulk' ? 0 : 0.42,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color('#fef3c7'),
  });
  applyUrpCharacterShader(jerseyMat, chestSkin === 'hulk' ? 'skin' : 'cloth');

  const jerseyAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(effectiveChestAccentColor),
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    metalness: 0.14,
    roughness: 0.52,
  });
  const shortsMat = new THREE.MeshPhysicalMaterial({
    map: shortsClothTex,
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.85,
    sheen: 0.3,
    sheenRoughness: 0.76,
    sheenColor: new THREE.Color('#cbd5e1'),
  });
  applyUrpCharacterShader(shortsMat, 'cloth');

  const headSkinMat = new THREE.MeshStandardMaterial({
    map: headSkinTex,
    normalMap: skinNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.52,
  });
  applyUrpCharacterShader(headSkinMat, 'skin');

  const armSkinMat = new THREE.MeshStandardMaterial({
    map: armSkinTex,
    normalMap: skinNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.52,
  });
  applyUrpCharacterShader(armSkinMat, 'skin');

  const legSkinMat = new THREE.MeshStandardMaterial({
    map: legSkinTex,
    normalMap: skinNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.52,
  });
  applyUrpCharacterShader(legSkinMat, 'skin');

  const footSkinMat = new THREE.MeshStandardMaterial({
    map: footSkinTex,
    normalMap: skinNormalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.54,
  });
  applyUrpCharacterShader(footSkinMat, 'skin');

  const faceSkinMat = new THREE.MeshStandardMaterial({
    map: faceSkinTex,
    normalMap: headSkin === 'spiderman' ? clothNormalMap : skinNormalMap,
    normalScale: new THREE.Vector2(headSkin === 'spiderman' ? 0.45 : 0.22, headSkin === 'spiderman' ? 0.45 : 0.22),
    color: 0xffffff,
    metalness: headSkin === 'spiderman' ? 0.08 : 0.02,
    roughness: headSkin === 'spiderman' ? 0.62 : 0.49,
  });
  applyUrpCharacterShader(faceSkinMat, headSkin === 'spiderman' ? 'cloth' : 'skin');

  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(
      headSkin === 'hulk'
        ? '#0b0d10'
        : headSkin === 'superman'
        ? '#0f172a'
        : headSkin === 'vaquero'
        ? '#2b1810'
        : rider.hairColor || '#181414'
    ),
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.04,
    roughness: 0.84,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(rider.helmetColor),
    normalMap: rider.helmetStyle === 'urban' ? clothNormalMap : carbonNormalMap,
    normalScale: new THREE.Vector2(rider.helmetStyle === 'urban' ? 0.42 : 0.22, rider.helmetStyle === 'urban' ? 0.42 : 0.22),
    metalness: rider.helmetStyle === 'urban' ? 0.06 : 0.28,
    roughness: rider.helmetStyle === 'urban' ? 0.78 : 0.24,
    clearcoat: rider.helmetStyle === 'urban' ? 0.0 : 0.65,
    clearcoatRoughness: 0.16,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.visorColor),
    roughness: 0.14,
    metalness: 0.78,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    map: sneakerUpperTex,
    color: 0xffffff,
    normalMap: leatherNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    metalness: shoesSkin === 'policia' ? 0.24 : 0.08,
    roughness: shoesSkin === 'policia' ? 0.24 : shoesSkin === 'vaquero' ? 0.48 : 0.62,
  });
  const shoeSoleMat = new THREE.MeshStandardMaterial({
    color:
      shoesSkin === 'spiderman' || shoesSkin === 'policia'
        ? 0x0f172a
        : shoesSkin === 'superman'
        ? 0x991b1b
        : shoesSkin === 'hulk'
        ? 0x366522
        : shoesSkin === 'vaquero'
        ? 0x3b1708
        : 0x1e293b,
    metalness: 0.06,
    roughness: 0.72,
  });

  // Raise axle by tireThickness so tire bottom touches y = 0 flush without sinking
  const wheelRadius = bikeModel.tireRadius;
  const axleY = wheelRadius + wheelOpt.tireThickness;
  const yLift = wheelOpt.tireThickness * 0.55;
  const ts = bikeModel.tubeScale;
  const isSloping =
    bikeModel.id === 'mtb-enduro' ||
    bikeModel.id === 'downhill-pro' ||
    isProNeon ||
    isProSpiderman;

  const rearAxle = new THREE.Vector3(0, axleY, 0.56);
  const frontAxle = new THREE.Vector3(0, axleY, -0.58);
  const bbPos = new THREE.Vector3(0, 0.34 + yLift, 0.06);
  const seatCluster = new THREE.Vector3(0, (isSloping ? 0.71 : 0.81) + yLift, 0.24);
  const headTop = new THREE.Vector3(0, (isSloping ? 0.84 : 0.81) + yLift, -0.44);
  const headBottom = new THREE.Vector3(0, 0.68 + yLift, -0.48);

  const stripeAccentMat =
    !isProNeon && !isProGold && !isProSpiderman && paint.stripeHex
      ? new THREE.MeshStandardMaterial({
          color: new THREE.Color(paint.stripeHex),
          metalness: 0.86,
          roughness: 0.18,
        })
      : undefined;
  const wheelAccentMat = proNeonCyanLedMat ?? proGoldHighlightMat ?? frameMat;
  const wheelSecondaryMat = proNeonMagentaLedMat ?? spideyBlueMat ?? stripeAccentMat;
  const rimDeepMat = proGoldHighlightMat ?? spideyBlueMat ?? carbonMat;
  const wheelSpokeMat = proNeonCyanLedMat ?? alloyMat;
  const wheelAltSpokeMat = proNeonMagentaLedMat ?? (isProSpiderman ? frameMat : undefined);

  // Rear Wheel
  const rearWheel = buildWheel(
    wheelRadius,
    wheelOpt.tireThickness,
    wheelOpt.deepRim || isProNeon || isProGold || isProSpiderman,
    isProNeon ? Math.max(10, wheelOpt.spokeCount) : wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    rimDeepMat,
    wheelSpokeMat,
    rotorMat,
    true,
    wheelAccentMat,
    wheelSecondaryMat,
    wheelAltSpokeMat
  );
  rearWheel.position.copy(rearAxle);
  tiltGroup.add(rearWheel);

  // Hydroformed Sculpted Frame Tubes (Curved Downtube, Gusseted Top Tube, Seatstay/Chainstay & BB Shell)
  tiltGroup.add(makeTaperedSegment(bbPos, seatCluster, 0.021 * ts, 0.026 * ts, frameMat));
  tiltGroup.add(
    makeCurvedTube(
      [
        seatCluster.clone(),
        new THREE.Vector3(0, (seatCluster.y + headTop.y) * 0.5 + 0.014, (seatCluster.z + headTop.z) * 0.5),
        headTop.clone(),
      ],
      0.022 * ts,
      frameMat,
      14,
      10
    )
  );
  const downMid = new THREE.Vector3(
    0,
    bbPos.y * 0.62 + headBottom.y * 0.38 - 0.032,
    bbPos.z * 0.55 + headBottom.z * 0.45 - 0.025
  );
  tiltGroup.add(
    makeCurvedTube([bbPos.clone(), downMid, headBottom.clone()], 0.029 * ts, frameMat, 16, 12)
  );
  tiltGroup.add(makeTubeBetween(headBottom, headTop, 0.029 * ts, spideyBlueMat ?? frameMat, true, 12));

  // Downtube racing decal badge on left & right frame sides (non-Spider-Man frames)
  if (!isProNeon && !isProSpiderman) {
    const dtDecalTex = createFrameBrandDecalTexture(
      isProGold ? '#090d14' : paint.stripeHex || '#f59e0b'
    );
    createdTextures.push(dtDecalTex);
    const dtDecalMat = new THREE.MeshStandardMaterial({
      map: dtDecalTex,
      transparent: true,
      roughness: 0.3,
      metalness: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const dtDir = new THREE.Vector3().subVectors(headBottom, bbPos);
    const dtPitch = Math.atan2(dtDir.y, -dtDir.z);
    for (const side of [-1, 1] as const) {
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.044), dtDecalMat);
      decal.position.set(side * (0.03 * ts + 0.002), downMid.y + 0.028, downMid.z - 0.018);
      decal.rotation.order = 'YXZ';
      decal.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      decal.rotation.z = side > 0 ? dtPitch : -dtPitch;
      tiltGroup.add(decal);
    }
  }

  // Anodized seat collar & BB bearing cups
  const seatCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.023 * ts, 0.0055, 6, 16),
    stanchionMat
  );
  seatCollar.rotation.x = Math.PI / 2 - 0.28;
  seatCollar.position.copy(seatCluster);
  tiltGroup.add(seatCollar);

  const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.084, 14), carbonMat);
  bbShell.rotation.z = Math.PI / 2;
  bbShell.position.copy(bbPos);
  tiltGroup.add(bbShell);

  if (proNeonCyanLedMat && proNeonMagentaLedMat && proNeonLimeLedMat) {
    // Full LED Neon wrap: top tube rails, down tube LED core, seat tube LED, head tube LED rings, shock & underglow PointLight
    for (const side of [-1, 1]) {
      tiltGroup.add(
        makeTubeBetween(
          new THREE.Vector3(side * 0.02, seatCluster.y + 0.01, seatCluster.z - 0.02),
          new THREE.Vector3(side * 0.02, headTop.y + 0.01, headTop.z + 0.02),
          0.0085,
          proNeonCyanLedMat,
          false
        ),
        makeTubeBetween(
          new THREE.Vector3(side * 0.022, bbPos.y + 0.018, bbPos.z - 0.02),
          new THREE.Vector3(side * 0.022, headBottom.y - 0.01, headBottom.z + 0.015),
          0.0095,
          proNeonMagentaLedMat,
          false
        )
      );
    }
    tiltGroup.add(
      makeTubeBetween(
        new THREE.Vector3(0, seatCluster.y + 0.02, seatCluster.z - 0.02),
        new THREE.Vector3(0, headTop.y + 0.02, headTop.z + 0.02),
        0.01,
        proNeonCyanLedMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(0, bbPos.y + 0.02, bbPos.z + 0.015),
        new THREE.Vector3(0, seatCluster.y - 0.02, seatCluster.z + 0.015),
        0.009,
        proNeonLimeLedMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(0, 0.64 + yLift, -0.06),
        new THREE.Vector3(0, 0.43 + yLift, 0.14),
        0.021,
        proNeonCyanLedMat,
        false
      )
    );

    // Glowing LED rings around head tube
    for (const htPos of [headTop, headBottom]) {
      const ledCollar = new THREE.Mesh(
        new THREE.TorusGeometry(0.036 * ts, 0.008, 6, 18),
        proNeonMagentaLedMat
      );
      ledCollar.rotation.x = Math.PI / 2 - 0.25;
      ledCollar.position.copy(htPos);
      tiltGroup.add(ledCollar);
    }

    // Real LED underglow PointLight illuminating ground & rider
    const neonUnderglow = new THREE.PointLight(0x00f5ff, 2.2, 6.5, 1.5);
    neonUnderglow.position.set(0, 0.42 + yLift, 0.06);
    tiltGroup.add(neonUnderglow);
  } else if (proGoldHighlightMat) {
    // Sovereign 24K Gold double-aero brace + sculpted gold shock link
    tiltGroup.add(
      makeTubeBetween(
        new THREE.Vector3(0, 0.72 + yLift, -0.28),
        new THREE.Vector3(0, 0.56 + yLift, -0.34),
        0.017 * ts,
        proGoldHighlightMat
      ),
      makeTubeBetween(
        new THREE.Vector3(0, 0.55 + yLift, 0.12),
        new THREE.Vector3(0, 0.72 + yLift, 0.2),
        0.014,
        carbonMat,
        false
      )
    );
  } else if (spideyBlueMat && spideyWebMat) {
    // Spider-Man Aero Web Gusset Plate inside main frame triangle + blue-black spider accents
    const webShape = new THREE.Shape();
    webShape.moveTo(bbPos.z + 0.01, bbPos.y + 0.04);
    webShape.lineTo(seatCluster.z - 0.03, seatCluster.y - 0.03);
    webShape.lineTo(headTop.z + 0.06, headTop.y - 0.04);
    webShape.lineTo(headBottom.z + 0.05, headBottom.y - 0.01);
    webShape.closePath();
    const webGeo = new THREE.ShapeGeometry(webShape);
    // Remap planar UVs into [0,1] for the procedural spiderweb texture
    const uvAttr = webGeo.attributes.uv;
    const posAttr = webGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      uvAttr.setXY(i, (x + 0.52) / 0.85, (y - 0.3) / 0.65);
    }
    const webPlate = new THREE.Mesh(webGeo, spideyWebMat);
    // Shape uses (Z, Y) -> rotate Y by -PI/2 so shape X maps to +Z and stays centered in X=0
    webPlate.rotation.y = -Math.PI / 2;
    tiltGroup.add(webPlate);

    // Blue & Red Spider-badge on headtube front
    const headBadge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.018, 12),
      frameMat
    );
    headBadge.rotation.x = Math.PI / 2;
    headBadge.position.set(0, (headTop.y + headBottom.y) * 0.5, (headTop.z + headBottom.z) * 0.5 - 0.025);
    tiltGroup.add(headBadge);
  }

  const hasRearSuspension =
    bikeModel.id === 'downhill-pro' ||
    bikeModel.id === 'mtb-enduro' ||
    isProGold ||
    isProNeon;

  if (hasRearSuspension) {
    // Detailed Coil-Spring Rear Shock + Piggyback Air Can + CNC Twin Rocker Link
    const shockTop = new THREE.Vector3(0, 0.62 + yLift, -0.04);
    const shockBot = new THREE.Vector3(0, 0.41 + yLift, 0.14);
    const shockMid = new THREE.Vector3().lerpVectors(shockTop, shockBot, 0.5);
    const shockDir = new THREE.Vector3().subVectors(shockTop, shockBot).normalize();
    const shockQuat = new THREE.Quaternion().setFromUnitVectors(_upAxis, shockDir);

    // Inner damper stanchion + outer spring body
    tiltGroup.add(makeTubeBetween(shockTop, shockBot, 0.013, stanchionMat));
    const shockBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.12, 12),
      carbonMat
    );
    shockBody.position.lerpVectors(shockTop, shockMid, 0.55);
    shockBody.quaternion.copy(shockQuat);
    tiltGroup.add(shockBody);

    // Piggyback reservoir cylinder
    const piggyback = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.075, 10), stanchionMat);
    piggyback.position.set(0, shockTop.y - 0.045, shockTop.z + 0.034);
    piggyback.quaternion.copy(shockQuat);
    tiltGroup.add(piggyback);

    // Coiled spring rings around lower shock
    const coilMat = isProNeon ? proNeonCyanLedMat ?? stanchionMat : frameMat;
    for (let c = 0; c < 6; c++) {
      const coilRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0055, 6, 14), coilMat);
      coilRing.position.lerpVectors(shockBot, shockMid, 0.18 + c * 0.14);
      coilRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), shockDir);
      tiltGroup.add(coilRing);
    }

    // CNC twin rocker linkage arms connecting seat tube to seatstays
    const rockerFront = new THREE.Vector3(0, shockTop.y + 0.01, shockTop.z + 0.04);
    const rockerPivot = new THREE.Vector3(0, seatCluster.y - 0.09, seatCluster.z - 0.04);
    for (const side of [-1, 1] as const) {
      tiltGroup.add(
        makeTubeBetween(
          new THREE.Vector3(side * 0.024, shockTop.y, shockTop.z),
          new THREE.Vector3(side * 0.028, rockerPivot.y, rockerPivot.z),
          0.011,
          carbonMat,
          false
        ),
        makeTubeBetween(
          new THREE.Vector3(side * 0.028, rockerFront.y, rockerFront.z),
          new THREE.Vector3(side * 0.028, seatCluster.y - 0.04, seatCluster.z + 0.04),
          0.01,
          alloyMat,
          false
        )
      );
    }

    if (bikeModel.id === 'downhill-pro') {
      tiltGroup.add(
        makeTubeBetween(
          new THREE.Vector3(0, 0.74 + yLift, -0.34),
          new THREE.Vector3(0, 0.6 + yLift, -0.37),
          0.018 * ts,
          frameMat
        )
      );
    }
  }

  // Water Bottle Cage + Trail Bidon mounted cleanly inside the front triangle (skip Spider-Man gusset)
  if (!spideyWebMat) {
    const bottleGroup = new THREE.Group();
    bottleGroup.position.set(0, downMid.y + 0.072, downMid.z - 0.02);
    bottleGroup.rotation.x = -0.68;
    const cageMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.115, 12, 1, true),
      carbonMat
    );
    bottleGroup.add(cageMesh);

    const bottleMat = new THREE.MeshStandardMaterial({
      color: isProGold ? 0x111827 : 0x1e293b,
      roughness: 0.42,
      metalness: 0.12,
    });
    const bottleBody = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.032, 0.15, 14), bottleMat);
    bottleBody.position.y = 0.02;
    const bottleNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.033, 0.032, 14), alloyMat);
    bottleNeck.position.y = 0.105;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.024, 10), frameMat);
    nozzle.position.y = 0.128;
    bottleGroup.add(bottleBody, bottleNeck, nozzle);
    tiltGroup.add(bottleGroup);
  }

  // Chainstays & Seatstays + CNC Rear Dropouts + Rear Hydraulic Caliper
  const rearLeft = new THREE.Vector3(-0.055, axleY, 0.56);
  const rearRight = new THREE.Vector3(0.055, axleY, 0.56);
  const chainStayMat = proNeonCyanLedMat ?? spideyBlueMat ?? frameMat;
  const seatStayMat = proNeonMagentaLedMat ?? frameMat;
  tiltGroup.add(
    makeTubeBetween(new THREE.Vector3(-0.032, bbPos.y, bbPos.z), rearLeft, 0.015 * ts, chainStayMat, false),
    makeTubeBetween(new THREE.Vector3(0.032, bbPos.y, bbPos.z), rearRight, 0.015 * ts, chainStayMat, false),
    makeCurvedTube(
      [
        seatCluster.clone(),
        new THREE.Vector3(-0.044, (seatCluster.y + rearLeft.y) * 0.5 + 0.015, (seatCluster.z + rearLeft.z) * 0.5),
        rearLeft.clone(),
      ],
      0.012 * ts,
      seatStayMat,
      10,
      8,
      false
    ),
    makeCurvedTube(
      [
        seatCluster.clone(),
        new THREE.Vector3(0.044, (seatCluster.y + rearRight.y) * 0.5 + 0.015, (seatCluster.z + rearRight.z) * 0.5),
        rearRight.clone(),
      ],
      0.012 * ts,
      seatStayMat,
      10,
      8,
      false
    )
  );

  // Rear Left Disc Brake Caliper gripping the rear rotor
  const rearCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.046, 0.042), carbonMat);
  rearCaliper.position.set(-0.045, rearAxle.y + 0.072, rearAxle.z - 0.034);
  rearCaliper.rotation.x = 0.45;
  tiltGroup.add(rearCaliper);

  // Hanging Rear Derailleur & Twin Jockey Pulley Cage on Drive Side (+X)
  const deraArm = makeTubeBetween(
    new THREE.Vector3(0.058, rearAxle.y - 0.015, rearAxle.z + 0.008),
    new THREE.Vector3(0.056, rearAxle.y - 0.112, rearAxle.z + 0.036),
    0.0085,
    carbonMat,
    false
  );
  const pulleyUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.01, 10), alloyMat);
  pulleyUpper.rotation.z = Math.PI / 2;
  pulleyUpper.position.set(0.056, rearAxle.y - 0.062, rearAxle.z + 0.016);
  const pulleyLower = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 10), stanchionMat);
  pulleyLower.rotation.z = Math.PI / 2;
  pulleyLower.position.set(0.056, rearAxle.y - 0.112, rearAxle.z + 0.038);
  tiltGroup.add(deraArm, pulleyUpper, pulleyLower);

  // Metallic Drive Chain connecting Crank Chainring -> Rear Cassette & Derailleur (+X = 0.045)
  const chainMat = isProGold ? proGoldHighlightMat ?? alloyMat : alloyMat;
  tiltGroup.add(
    makeTubeBetween(
      new THREE.Vector3(0.046, bbPos.y + 0.095, bbPos.z + 0.01),
      new THREE.Vector3(0.046, rearAxle.y + 0.052, rearAxle.z - 0.01),
      0.0048,
      chainMat,
      false,
      6
    ),
    makeTubeBetween(
      new THREE.Vector3(0.046, bbPos.y - 0.092, bbPos.z + 0.01),
      new THREE.Vector3(0.054, rearAxle.y - 0.112, rearAxle.z + 0.034),
      0.0046,
      chainMat,
      false,
      6
    )
  );

  // Dropper Seatpost + Anodized Stanchion & Contoured Ergonomic Saddle
  const saddleY = 0.97 + yLift;
  const dropperMid = new THREE.Vector3().lerpVectors(seatCluster, new THREE.Vector3(0, saddleY - 0.01, 0.29), 0.45);
  const saddlePos = new THREE.Vector3(0, saddleY - 0.01, 0.29);
  tiltGroup.add(
    makeTubeBetween(seatCluster, dropperMid, 0.017, carbonMat, false),
    makeTubeBetween(dropperMid, saddlePos, 0.0135, bikeModel.id === 'mtb-enduro' || bikeModel.id === 'downhill-pro' ? stanchionMat : carbonMat, false)
  );

  const saddleShape = new THREE.Shape();
  saddleShape.moveTo(0, -0.145);
  saddleShape.quadraticCurveTo(0.025, -0.135, 0.03, -0.04);
  saddleShape.quadraticCurveTo(0.072, 0.03, 0.068, 0.115);
  saddleShape.quadraticCurveTo(0, 0.138, -0.068, 0.115);
  saddleShape.quadraticCurveTo(-0.072, 0.03, -0.03, -0.04);
  saddleShape.quadraticCurveTo(-0.025, -0.135, 0, -0.145);
  const saddleGeo = new THREE.ExtrudeGeometry(saddleShape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  saddleGeo.rotateX(Math.PI / 2);
  const saddle = new THREE.Mesh(saddleGeo, carbonMat);
  saddle.position.set(0, saddleY + 0.016, 0.305);
  saddle.castShadow = true;
  tiltGroup.add(saddle);

  const tailLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.028, 0.028),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    })
  );
  tailLight.position.set(0, saddleY - 0.06, 0.34);
  tiltGroup.add(tailLight);

  // Steerable Front Assembly
  const frontAssembly = new THREE.Group();
  frontAssembly.position.copy(headTop);
  tiltGroup.add(frontAssembly);

  const localAxle = frontAxle.clone().sub(headTop);
  const frontWheel = buildWheel(
    wheelRadius,
    wheelOpt.tireThickness,
    wheelOpt.deepRim || isProNeon || isProGold || isProSpiderman,
    isProNeon ? Math.max(10, wheelOpt.spokeCount) : wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    rimDeepMat,
    wheelSpokeMat,
    rotorMat,
    false,
    wheelAccentMat,
    wheelSecondaryMat,
    wheelAltSpokeMat
  );
  frontWheel.position.copy(localAxle);
  frontAssembly.add(frontWheel);

  // Fork
  const forkCrown = new THREE.Vector3(0, -0.14, -0.04);
  const forkTopY = forkOpt.isDoubleCrown ? 0.09 : 0;
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, forkTopY, 0), forkCrown, 0.022, carbonMat));
  const bladeMat = proNeonCyanLedMat ?? (forkOpt.isSuspension ? stanchionMat : spideyBlueMat ?? carbonMat);
  const lowerMat = proNeonMagentaLedMat ?? (forkOpt.isSuspension ? carbonMat : frameMat);

  for (const side of [-1, 1]) {
    const xOff = side * 0.058;
    const upperStart = new THREE.Vector3(
      xOff,
      forkOpt.isDoubleCrown ? 0.09 : -0.14,
      forkOpt.isDoubleCrown ? -0.01 : -0.04
    );
    const midJoint = new THREE.Vector3(xOff, -0.26, -0.08);
    const axlePt = new THREE.Vector3(xOff, localAxle.y, localAxle.z);
    frontAssembly.add(makeTubeBetween(upperStart, midJoint, forkOpt.isSuspension ? 0.018 : 0.015, bladeMat));
    frontAssembly.add(makeTubeBetween(midJoint, axlePt, forkOpt.isSuspension ? 0.023 : 0.0145, lowerMat));

    if (forkOpt.isSuspension) {
      // Fork dust wiper seal ring at lower leg junction
      const wiper = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 14), carbonMat);
      wiper.rotation.x = Math.PI / 2 - 0.28;
      wiper.position.copy(midJoint);
      frontAssembly.add(wiper);
    }
  }
  // Front Hydraulic Disc Brake Caliper gripping front rotor (-X)
  const frontCaliper = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.046, 0.04), carbonMat);
  frontCaliper.position.set(-0.046, localAxle.y + 0.068, localAxle.z + 0.046);
  frontCaliper.rotation.x = -0.35;
  frontAssembly.add(frontCaliper);

  if (forkOpt.isSuspension || isProNeon) {
    frontAssembly.add(
      makeTubeBetween(
        new THREE.Vector3(-0.058, -0.25, -0.075),
        new THREE.Vector3(0.058, -0.25, -0.075),
        0.014,
        proNeonCyanLedMat ?? carbonMat,
        false
      )
    );
  }

  // Stem, Headset Spacers & Custom Handlebars + Brake Levers & Routing Cables
  const stemTop = new THREE.Vector3(0, 0.1 + barOpt.rise * 0.5, 0);
  const stemFront = new THREE.Vector3(0, 0.12 + barOpt.rise, -0.1);
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, 0, 0), stemTop, 0.017, carbonMat, false));
  frontAssembly.add(makeTubeBetween(stemTop, stemFront, 0.019, proNeonCyanLedMat ?? alloyMat, false));

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.55 });

  const halfBar = barOpt.width / 2;
  if (barOpt.isDrop) {
    const barCenter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, barOpt.width, 8),
      proNeonCyanLedMat ?? carbonMat
    );
    barCenter.rotation.z = Math.PI / 2;
    barCenter.position.copy(stemFront);
    frontAssembly.add(barCenter);

    for (const side of [-1, 1]) {
      const flare = barOpt.id === 'flared-gravel' ? 0.04 * side : 0;
      const shoulder = new THREE.Vector3(side * halfBar, stemFront.y, stemFront.z);
      const hood = new THREE.Vector3(side * halfBar + flare * 0.4, stemFront.y - 0.02, stemFront.z - 0.09);
      const dropEnd = new THREE.Vector3(side * halfBar + flare, stemFront.y - 0.13, stemFront.z - 0.02);
      frontAssembly.add(makeTubeBetween(shoulder, hood, 0.014, spideyBlueMat ?? tireMat, false));
      frontAssembly.add(makeTubeBetween(hood, dropEnd, 0.014, proNeonMagentaLedMat ?? tireMat, false));

      // Brake lever & curved routing hose down toward headtube
      const leverTip = new THREE.Vector3(hood.x, hood.y - 0.065, hood.z - 0.022);
      frontAssembly.add(makeTubeBetween(hood, leverTip, 0.0055, alloyMat, false, 6));
      frontAssembly.add(
        makeCurvedTube(
          [
            hood.clone(),
            new THREE.Vector3(side * halfBar * 0.35, stemFront.y - 0.09, stemFront.z - 0.03),
            new THREE.Vector3(side * 0.032, -0.09, -0.02),
          ],
          0.0038,
          cableMat,
          10,
          5,
          false
        )
      );
    }
  } else {
    const centerPt = new THREE.Vector3(0, stemFront.y, stemFront.z);
    const leftTip = new THREE.Vector3(-halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    const rightTip = new THREE.Vector3(halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    frontAssembly.add(
      makeTubeBetween(centerPt, leftTip, 0.016, proNeonCyanLedMat ?? carbonMat, false),
      makeTubeBetween(centerPt, rightTip, 0.016, proNeonCyanLedMat ?? carbonMat, false),
      makeTubeBetween(
        new THREE.Vector3(-halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
        leftTip,
        0.021,
        proNeonMagentaLedMat ?? tireMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
        rightTip,
        0.021,
        proNeonMagentaLedMat ?? tireMat,
        false
      )
    );

    // Hydraulic Brake Levers + Curved Brake/Shift Cables looping cleanly past headtube
    for (const side of [-1, 1] as const) {
      const clampPt = new THREE.Vector3(
        side * halfBar * 0.54,
        stemFront.y + barOpt.rise * 0.25,
        stemFront.z + 0.012
      );
      const leverEnd = new THREE.Vector3(
        side * halfBar * 0.72,
        clampPt.y - 0.012,
        clampPt.z - 0.044
      );
      frontAssembly.add(makeTubeBetween(clampPt, leverEnd, 0.006, alloyMat, false, 6));
      frontAssembly.add(
        makeCurvedTube(
          [
            new THREE.Vector3(clampPt.x, clampPt.y - 0.008, clampPt.z - 0.025),
            new THREE.Vector3(side * 0.11, clampPt.y - 0.08, -0.145),
            new THREE.Vector3(side * 0.034, -0.095, -0.024),
          ],
          0.0038,
          cableMat,
          10,
          5,
          false
        )
      );
    }
  }

  // Headlight + SpotLight (or Spider-Man Dual Glowing Eye LEDs)
  if (spideyEyeLedMat) {
    const maskFairing = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.068, 0.06),
      frameMat
    );
    maskFairing.position.set(0, stemFront.y - 0.03, stemFront.z - 0.045);
    frontAssembly.add(maskFairing);

    for (const side of [-1, 1]) {
      const eyeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.022, 0.02), spideyEyeLedMat);
      eyeMesh.position.set(side * 0.036, stemFront.y - 0.024, stemFront.z - 0.072);
      eyeMesh.rotation.z = side * 0.34;
      frontAssembly.add(eyeMesh);
    }
  } else {
    const lampHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, 0.07, 8),
      proNeonCyanLedMat ?? alloyMat
    );
    lampHousing.rotation.x = Math.PI / 2;
    lampHousing.position.set(0, stemFront.y - 0.03, stemFront.z - 0.04);
    frontAssembly.add(lampHousing);
  }

  const headlight = new THREE.SpotLight(0xfffbeb, 0, 36, Math.PI / 5, 0.55, 1.5);
  headlight.position.set(0, stemFront.y - 0.03, stemFront.z - 0.08);
  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, -0.5, -14);
  frontAssembly.add(headlightTarget);
  headlight.target = headlightTarget;
  frontAssembly.add(headlight);

  const headlightBeam = new THREE.Mesh(
    new THREE.ConeGeometry(2.5, 9.5, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, stemFront.y - 0.3, stemFront.z - 4.9);
  headlightBeam.visible = false;
  frontAssembly.add(headlightBeam);

  // First-person cockpit camera anchor positioned forward over stem/bars with zero head obstruction
  const firstPersonAnchor = new THREE.Object3D();
  firstPersonAnchor.position.set(0, 1.44 + yLift, -0.34);
  tiltGroup.add(firstPersonAnchor);

  // Crankset, 5-Arm Spider, Outer Bashguard & Platform MTB Pedals
  const crankRadius = 0.16;
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(bbPos);
  tiltGroup.add(crankGroup);

  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.01, 20), rotorMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.044;
  crankGroup.add(chainring);

  for (let s = 0; s < 5; s++) {
    const sa = (s / 5) * Math.PI * 2;
    crankGroup.add(
      makeTubeBetween(
        new THREE.Vector3(0.051, 0, 0),
        new THREE.Vector3(0.048, Math.cos(sa) * 0.088, Math.sin(sa) * 0.088),
        0.008,
        carbonMat,
        false,
        6
      )
    );
  }

  crankGroup.add(
    makeTaperedSegment(new THREE.Vector3(-0.064, 0, 0), new THREE.Vector3(-0.064, -crankRadius, 0), 0.014, 0.01, alloyMat, false),
    makeTaperedSegment(new THREE.Vector3(0.064, 0, 0), new THREE.Vector3(0.064, crankRadius, 0), 0.014, 0.01, alloyMat, false)
  );

  const leftPedal = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.018, 0.095), carbonMat);
  leftPedal.position.set(-0.094, -crankRadius, 0);
  const rightPedal = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.018, 0.095), carbonMat);
  rightPedal.position.set(0.094, crankRadius, 0);
  crankGroup.add(leftPedal, rightPedal);

  // ===========================================================================
  // REALISTIC UNIFIED SKINNED ANATOMICAL CYCLIST
  // (Single multi-material SkinnedMesh with smooth bone-blended joints,
  //  anatomical pectoral/spine/glute/calf/forearm sculpting, continuous
  //  wrist-to-hand fingers, contoured hydration vest, & unified sculpted head)
  // ===========================================================================
  const riderRoot = new THREE.Group();
  tiltGroup.add(riderRoot);

  const torsoBaseY = saddleY + 0.025;
  const torsoBaseZ = 0.28;
  const leanPitch = barOpt.isDrop ? 0.7 : 0.56;
  const isHulkChest = chestSkin === 'hulk';
  const isStandardKit = !chestSkin;
  const hasLongSleeves =
    chestSkin === 'spiderman' || chestSkin === 'superman' || chestSkin === 'policia';
  const armScale = isHulkChest ? 1.26 : 1.0;

  const hipOffsetX = 0.092;
  const hipY = saddleY - 0.013;
  const hipZ = 0.27;
  const thighLen = 0.39;
  const shinLen = 0.38;
  const legBulk = legsSkin === 'hulk' ? 1.26 : 1.0;

  const isBareHulkFeet = shoesSkin === 'hulk';
  const isTallBoot =
    shoesSkin === 'superman' ||
    shoesSkin === 'policia' ||
    shoesSkin === 'vaquero' ||
    shoesSkin === 'spiderman';
  const hasFullPants =
    legsSkin === 'spiderman' ||
    legsSkin === 'superman' ||
    legsSkin === 'policia' ||
    legsSkin === 'vaquero';

  // --- Skeleton Bones (0..15) ---
  const B_ROOT = 0;
  const B_SPINE_MID = 1;
  const B_CHEST = 2;
  const B_NECK = 3;
  const B_L_SHOULDER = 4;
  const B_L_ELBOW = 5;
  const B_L_WRIST = 6;
  const B_R_SHOULDER = 7;
  const B_R_ELBOW = 8;
  const B_R_WRIST = 9;
  const B_L_HIP = 10;
  const B_L_KNEE = 11;
  const B_L_ANKLE = 12;
  const B_R_HIP = 13;
  const B_R_KNEE = 14;
  const B_R_ANKLE = 15;

  const bones: THREE.Bone[] = Array.from({ length: 16 }, () => new THREE.Bone());
  const rootBone = bones[B_ROOT];
  const spineMidBone = bones[B_SPINE_MID];
  const chestBone = bones[B_CHEST];
  const neckBone = bones[B_NECK];

  rootBone.position.set(0, torsoBaseY, torsoBaseZ);
  riderRoot.add(rootBone);

  spineMidBone.position.set(0, 0.055, -0.02);
  spineMidBone.rotation.x = -leanPitch * 0.55;
  rootBone.add(spineMidBone);

  chestBone.position.set(0, 0.21, 0);
  chestBone.rotation.x = -leanPitch * 0.45;
  spineMidBone.add(chestBone);

  neckBone.position.set(0, 0.23, 0);
  neckBone.rotation.x = leanPitch * 0.88;
  chestBone.add(neckBone);

  // Mid-stroke leg bind pose (~35 deg thigh forward, ~55 deg knee flex) minimizes joint deformation
  const hipBindPitch = 0.62;
  const kneeBindPitch = -0.95;
  const ankleBindPitch = -(hipBindPitch + kneeBindPitch) * 0.9;

  for (const side of [-1, 1] as const) {
    const hipBone = bones[side < 0 ? B_L_HIP : B_R_HIP];
    const kneeBone = bones[side < 0 ? B_L_KNEE : B_R_KNEE];
    const ankleBone = bones[side < 0 ? B_L_ANKLE : B_R_ANKLE];
    hipBone.position.set(side * hipOffsetX, hipY - torsoBaseY, hipZ - torsoBaseZ);
    hipBone.rotation.x = hipBindPitch;
    rootBone.add(hipBone);

    kneeBone.position.set(0, -thighLen, 0);
    kneeBone.rotation.x = kneeBindPitch;
    hipBone.add(kneeBone);

    ankleBone.position.set(0, -shinLen, 0);
    ankleBone.rotation.x = ankleBindPitch;
    kneeBone.add(ankleBone);
  }

  riderRoot.updateMatrixWorld(true);

  // Compute exact arm bone bind poses aligning directly to handlebar grips
  const chestWorldQuat = new THREE.Quaternion().setFromRotationMatrix(chestBone.matrixWorld);
  const chestWorldQuatInv = chestWorldQuat.clone().invert();
  const downAxis = new THREE.Vector3(0, -1, 0);

  interface ArmBindData {
    side: -1 | 1;
    shoulderBone: THREE.Bone;
    elbowBone: THREE.Bone;
    wristBone: THREE.Bone;
    shoulderRestQuat: THREE.Quaternion;
    elbowRestQuat: THREE.Quaternion;
    shoulderSocketWorld: THREE.Vector3;
    deltoidWorld: THREE.Vector3;
    elbowWorld: THREE.Vector3;
    wristWorld: THREE.Vector3;
    gripWorld: THREE.Vector3;
  }
  const armBindList: ArmBindData[] = [];

  for (const side of [-1, 1] as const) {
    const shoulderBone = bones[side < 0 ? B_L_SHOULDER : B_R_SHOULDER];
    const elbowBone = bones[side < 0 ? B_L_ELBOW : B_R_ELBOW];
    const wristBone = bones[side < 0 ? B_L_WRIST : B_R_WRIST];

    const shoulderChestX = side * (isHulkChest ? 0.188 : 0.162);
    shoulderBone.position.set(shoulderChestX, 0.164, -0.015);
    chestBone.add(shoulderBone);

    const shoulderSocketWorld = new THREE.Vector3(
      side * (isHulkChest ? 0.15 : 0.128),
      0.152,
      -0.015
    ).applyMatrix4(chestBone.matrixWorld);

    const deltoidWorld = new THREE.Vector3(shoulderChestX, 0.164, -0.015).applyMatrix4(
      chestBone.matrixWorld
    );

    const flare = barOpt.id === 'flared-gravel' ? 0.04 * side : 0;
    const gripLocalX = barOpt.isDrop
      ? side * halfBar + flare * 0.35
      : side * Math.min(0.32, halfBar * 0.84);
    const gripLocalY = barOpt.isDrop
      ? stemFront.y - 0.015
      : stemFront.y + barOpt.rise * 0.41;
    const gripLocalZ = barOpt.isDrop ? stemFront.z - 0.075 : stemFront.z + 0.025;

    const gripWorld = new THREE.Vector3(
      gripLocalX,
      headTop.y + gripLocalY,
      headTop.z + gripLocalZ
    );
    const wristWorld = new THREE.Vector3(
      gripLocalX,
      headTop.y + gripLocalY + 0.016,
      headTop.z + gripLocalZ + 0.024
    );

    const elbowWorld = new THREE.Vector3()
      .addVectors(deltoidWorld, wristWorld)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(side * 0.046, -0.068, 0.068));

    const upperVec = elbowWorld.clone().sub(deltoidWorld);
    const upperLen = Math.max(0.05, upperVec.length());
    const forearmVec = wristWorld.clone().sub(elbowWorld);
    const forearmLen = Math.max(0.05, forearmVec.length());

    const upperTargetQuat = new THREE.Quaternion().setFromUnitVectors(
      downAxis,
      upperVec.clone().normalize()
    );
    shoulderBone.quaternion.copy(chestWorldQuatInv).multiply(upperTargetQuat);
    shoulderBone.updateMatrixWorld(true);

    elbowBone.position.set(0, -upperLen, 0);
    const shoulderWorldQuat = new THREE.Quaternion().setFromRotationMatrix(
      shoulderBone.matrixWorld
    );
    const forearmTargetQuat = new THREE.Quaternion().setFromUnitVectors(
      downAxis,
      forearmVec.clone().normalize()
    );
    elbowBone.quaternion.copy(shoulderWorldQuat.clone().invert()).multiply(forearmTargetQuat);
    shoulderBone.add(elbowBone);
    elbowBone.updateMatrixWorld(true);

    wristBone.position.set(0, -forearmLen, 0);
    elbowBone.add(wristBone);
    wristBone.updateMatrixWorld(true);

    armBindList.push({
      side,
      shoulderBone,
      elbowBone,
      wristBone,
      shoulderRestQuat: shoulderBone.quaternion.clone(),
      elbowRestQuat: elbowBone.quaternion.clone(),
      shoulderSocketWorld,
      deltoidWorld,
      elbowWorld,
      wristWorld,
      gripWorld,
    });
  }

  riderRoot.updateMatrixWorld(true);

  // --- Body Materials for Unified SkinnedMesh (vertexColors: true for baked crevice AO) ---
  const MAT_TORSO = 0;
  const MAT_SLEEVE = 1;
  const MAT_SHORTS = 2;
  const MAT_ARM_SKIN = 3;
  const MAT_LEG_SKIN = 4;
  const MAT_GLOVE = 5;
  const MAT_HAND_SKIN = 6;
  const MAT_SHOE = 7;
  const MAT_SOLE = 8;
  const MAT_PACK = 9;
  const MAT_PAD = 10;
  const MAT_ACCENT = 11;
  const MAT_TRIM = 12;
  const MAT_NECK = 13;
  const MAT_PELVIS = 14;
  const MAT_FOOT_SKIN = 15;

  const packTex = createHydrationPackTexture(effectiveChestAccentColor);
  createdTextures.push(packTex);

  const bodyTorsoMat = torsoJerseyMat;
  bodyTorsoMat.vertexColors = true;

  let bodySleeveMat: THREE.MeshPhysicalMaterial;
  if (chestSkin === 'spiderman') {
    jerseyMat.dispose();
    bodySleeveMat = new THREE.MeshPhysicalMaterial({
      map: sleeveClothTex,
      normalMap: clothNormalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: 0xffffff,
      metalness: 0.08,
      roughness: 0.72,
      sheen: 0.35,
      sheenRoughness: 0.7,
      vertexColors: true,
    });
    applyUrpCharacterShader(bodySleeveMat, 'cloth');
  } else {
    bodySleeveMat = jerseyMat;
    bodySleeveMat.vertexColors = true;
  }

  const bodyShortsMat = shortsMat;
  bodyShortsMat.vertexColors = true;

  const bodyArmSkinMat = armSkinMat;
  bodyArmSkinMat.vertexColors = true;

  const bodyLegSkinMat = legSkinMat;
  bodyLegSkinMat.vertexColors = true;

  const bodyFootSkinMat = footSkinMat;
  bodyFootSkinMat.vertexColors = true;

  const bodyGloveMat =
    chestSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({
          color: 0xdc2626,
          normalMap: clothNormalMap,
          normalScale: new THREE.Vector2(0.4, 0.4),
          roughness: 0.65,
          vertexColors: true,
        })
      : isStandardKit
      ? new THREE.MeshStandardMaterial({
          color: 0x161a24,
          normalMap: leatherNormalMap,
          normalScale: new THREE.Vector2(0.55, 0.55),
          roughness: 0.58,
          metalness: 0.08,
          vertexColors: true,
        })
      : bodyArmSkinMat;

  const bodyHandMat =
    chestSkin === 'spiderman'
      ? bodyGloveMat
      : isStandardKit
      ? new THREE.MeshStandardMaterial({
          color: 0x1b202b,
          normalMap: leatherNormalMap,
          normalScale: new THREE.Vector2(0.42, 0.42),
          roughness: 0.62,
          vertexColors: true,
        })
      : bodyArmSkinMat;

  const bodyShoeMat = shoeMat;
  bodyShoeMat.vertexColors = true;

  const bodySoleMat = shoeSoleMat;
  bodySoleMat.vertexColors = true;

  const bodyPackMat = new THREE.MeshPhysicalMaterial({
    map: packTex,
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.1,
    sheen: 0.25,
    sheenColor: new THREE.Color('#94a3b8'),
    vertexColors: true,
  });

  const bodyPadMat = new THREE.MeshStandardMaterial({
    color: 0x181b23,
    normalMap: carbonNormalMap,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughness: 0.62,
    metalness: 0.18,
    vertexColors: true,
  });

  const bodyAccentMat = jerseyAccentMat;
  bodyAccentMat.vertexColors = true;

  const bodyTrimMat = new THREE.MeshStandardMaterial({
    color:
      shoesSkin === 'superman' || legsSkin === 'superman'
        ? 0xfacc15
        : shoesSkin === 'vaquero'
        ? 0x78350f
        : shoesSkin === 'policia'
        ? 0x0f172a
        : 0xe2e8f0,
    metalness: shoesSkin === 'superman' || legsSkin === 'superman' ? 0.62 : 0.12,
    roughness: shoesSkin === 'superman' || legsSkin === 'superman' ? 0.26 : 0.68,
    vertexColors: true,
  });

  const bodyNeckMat =
    headSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.68, vertexColors: true })
      : (() => {
          const m = (headSkin ? headSkinMat : chestSkin === 'hulk' ? armSkinMat : headSkinMat).clone();
          m.vertexColors = true;
          applyUrpCharacterShader(m, 'skin');
          return m;
        })();

  const bodyPelvisMat =
    legsSkin === 'superman'
      ? new THREE.MeshStandardMaterial({
          color: 0xdc2626,
          normalMap: clothNormalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          roughness: 0.64,
          metalness: 0.08,
          vertexColors: true,
        })
      : bodyShortsMat;

  const bodyMaterials: THREE.Material[] = [
    bodyTorsoMat,
    bodySleeveMat,
    bodyShortsMat,
    bodyArmSkinMat,
    bodyLegSkinMat,
    bodyGloveMat,
    bodyHandMat,
    bodyShoeMat,
    bodySoleMat,
    bodyPackMat,
    bodyPadMat,
    bodyAccentMat,
    bodyTrimMat,
    bodyNeckMat,
    bodyPelvisMat,
    bodyFootSkinMat,
  ];

  const builder = new SkinnedBodyBuilder();

  // =========================================================================
  // 1. CONTINUOUS SCULPTED PELVIS -> WAIST -> TORSO -> COLLAR -> NECK
  //    (Eliminates pelvis sphere, shirtHem torus, & collar torus!)
  // =========================================================================
  {
    const wPelvisBot = new THREE.Vector3(0, torsoBaseY - 0.048, torsoBaseZ + 0.012);
    const wHip = new THREE.Vector3(0, torsoBaseY - 0.004, torsoBaseZ - 0.004);
    const wSpineBase = new THREE.Vector3().setFromMatrixPosition(spineMidBone.matrixWorld);
    const wChest = new THREE.Vector3().setFromMatrixPosition(chestBone.matrixWorld);
    const wNeckBase = new THREE.Vector3().setFromMatrixPosition(neckBone.matrixWorld);
    const wHeadBase = new THREE.Vector3(0, 0.095, -0.008).applyMatrix4(neckBone.matrixWorld);

    const torsoSpline = new THREE.CatmullRomCurve3([
      wPelvisBot,
      wHip,
      wSpineBase,
      wSpineBase.clone().lerp(wChest, 0.52),
      wChest,
      wNeckBase,
      wHeadBase,
    ]);

    const tSamples = 17;
    const bulkX = isHulkChest ? 1.38 : 1.18;
    const bulkZ = isHulkChest ? 1.0 : 0.84;

    const spinePoints: THREE.Vector3[] = [];
    const spineTangents: THREE.Vector3[] = [];
    for (let i = 0; i <= tSamples; i++) {
      const s = i / tSamples;
      spinePoints.push(torsoSpline.getPoint(s));
      spineTangents.push(torsoSpline.getTangent(s).normalize());
    }
    const { rights, forwards } = computeParallelTransportFrames(
      spineTangents,
      new THREE.Vector3(1, 0, 0)
    );

    const torsoRings: LoftRing[] = [];
    for (let i = 0; i <= tSamples; i++) {
      const s = i / tSamples;
      // Material transitions seamlessly along exact shared ring boundaries
      const isShortsZone = s < 0.235; // 0..3 -> shorts/pelvis, 4..13 -> jersey, 14..17 -> neck
      const isNeckZone = s >= 0.82;
      const stripMat = isShortsZone
        ? MAT_PELVIS
        : isNeckZone
        ? MAT_NECK
        : MAT_TORSO;

      // Cross-section width & depth envelope (athletic V-taper + glutes + traps + neck)
      let rx = 0.098;
      let rz = 0.09;
      let vCoord = 0.5;
      let ao = 1.0;

      if (s < 0.24) {
        // Glutes / hip shorts cup smoothly transitioning to waist
        const k = s / 0.24;
        rx = THREE.MathUtils.lerp(0.098, 0.114, smoothstep01(k * 1.4)) * (k > 0.7 ? 0.94 : 1.0);
        rz = THREE.MathUtils.lerp(0.072, 0.096, smoothstep01(k * 1.25));
        vCoord = 0.08 + k * 0.82;
        ao = THREE.MathUtils.lerp(0.76, 0.92, k);
      } else if (s < 0.82) {
        // Jersey torso (waist -> obliques -> lat/ribcage V-taper -> chest/traps -> collar)
        const k = (s - 0.24) / (0.82 - 0.24);
        if (k < 0.08) {
          // Tailored jersey hem overlapping shorts cleanly (3mm fabric tuck, zero torus!)
          rx = THREE.MathUtils.lerp(0.106, 0.109, k / 0.08);
          rz = THREE.MathUtils.lerp(0.084, 0.089, k / 0.08);
          ao = 0.86;
        } else if (k < 0.58) {
          const m = (k - 0.08) / 0.5;
          rx = THREE.MathUtils.lerp(0.108, 0.136, smoothstep01(m));
          rz = THREE.MathUtils.lerp(0.088, 0.108, smoothstep01(m));
        } else if (k < 0.84) {
          const m = (k - 0.58) / 0.26;
          rx = THREE.MathUtils.lerp(0.136, 0.122, m * m);
          rz = THREE.MathUtils.lerp(0.108, 0.096, m);
        } else {
          // Trapezius slope narrowing cleanly to crewneck collar edge
          const m = (k - 0.84) / 0.16;
          rx = THREE.MathUtils.lerp(0.122, 0.056, smoothstep01(m));
          rz = THREE.MathUtils.lerp(0.096, 0.054, smoothstep01(m));
          ao = THREE.MathUtils.lerp(1.0, 0.86, m);
        }
        vCoord = k;
      } else {
        // Smooth trapezius-to-neck column up under sculpted jaw/skull base
        const k = (s - 0.82) / 0.18;
        rx = THREE.MathUtils.lerp(0.048, 0.043, k) * (headSkin === 'hulk' ? 1.24 : 1.0);
        rz = THREE.MathUtils.lerp(0.05, 0.045, k) * (headSkin === 'hulk' ? 1.2 : 1.0);
        vCoord = 0.5;
        ao = THREE.MathUtils.lerp(0.84, 0.96, k);
      }

      rx *= isNeckZone ? 1.0 : bulkX;
      rz *= isNeckZone ? 1.0 : bulkZ;

      // Smooth multi-bone weights along spine
      let boneWeights: Array<[number, number]>;
      if (s < 0.22) {
        const w = smoothstep01(s / 0.22) * 0.45;
        boneWeights = [
          [B_ROOT, 1 - w],
          [B_SPINE_MID, w],
        ];
      } else if (s < 0.52) {
        const w = smoothstep01((s - 0.22) / 0.3);
        boneWeights = [
          [B_ROOT, Math.max(0, 0.55 * (1 - w))],
          [B_SPINE_MID, 0.45 + 0.55 * (1 - Math.abs(w - 0.5))],
          [B_CHEST, w * 0.72],
        ];
      } else if (s < 0.78) {
        const w = smoothstep01((s - 0.52) / 0.26);
        boneWeights = [
          [B_SPINE_MID, (1 - w) * 0.4],
          [B_CHEST, 0.6 + w * 0.4],
        ];
      } else if (s < 0.88) {
        const w = smoothstep01((s - 0.78) / 0.1);
        boneWeights = [
          [B_CHEST, 1 - w * 0.85],
          [B_NECK, w * 0.85],
        ];
      } else {
        boneWeights = [[B_NECK, 1.0]];
      }

      // Anatomical radial sculpting (glutes, spinal valley, scapulae, pectorals, sternum!)
      const gluteFactor = s < 0.22 ? Math.sin((s / 0.22) * Math.PI) : 0;
      const chestFactor = s >= 0.4 && s < 0.8 ? Math.sin(((s - 0.4) / 0.4) * Math.PI) : 0;
      const backFactor = s >= 0.32 && s < 0.8 ? Math.sin(((s - 0.32) / 0.48) * Math.PI) : 0;

      const shapeFn = (theta: number): LoftShapeSample => {
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const backMask = Math.max(0, cosT);
        const frontMask = Math.max(0, -cosT);

        let rxMul = 1.0;
        let rzMul = 1.0;
        let dF = 0;

        if (gluteFactor > 0.01) {
          const lobe =
            Math.exp(-Math.pow((sinT - 0.5) / 0.36, 2)) +
            Math.exp(-Math.pow((sinT + 0.5) / 0.36, 2));
          const cleft = Math.exp(-Math.pow(sinT / 0.18, 2));
          dF -= backMask * gluteFactor * (lobe * 0.016 - cleft * 0.012);
        }
        if (chestFactor > 0.01) {
          const pec =
            Math.exp(-Math.pow((sinT - 0.48) / 0.36, 2)) +
            Math.exp(-Math.pow((sinT + 0.48) / 0.36, 2));
          const sternum = Math.exp(-Math.pow(sinT / 0.16, 2));
          dF += frontMask * chestFactor * (pec * (isHulkChest ? 0.019 : 0.011) - sternum * 0.005);
          // Athletic broad ribcage lateral squareness
          rxMul += Math.pow(Math.abs(sinT), 2) * 0.06 * chestFactor;
        }
        if (backFactor > 0.01) {
          const scapula =
            Math.exp(-Math.pow((sinT - 0.54) / 0.34, 2)) +
            Math.exp(-Math.pow((sinT + 0.54) / 0.34, 2));
          const spineFurrow = Math.exp(-Math.pow(sinT / 0.2, 2));
          dF -= backMask * backFactor * (scapula * 0.01 - spineFurrow * 0.0085);
        }
        return { rxMul, rzMul, dF };
      };

      // Subtly darken armpit side seams & spinal furrow for high-res URP self-shadowing
      const aoFn = (theta: number) => {
        const armpitDark =
          s > 0.56 && s < 0.78 ? Math.pow(Math.abs(Math.sin(theta)), 4) * 0.16 : 0;
        const spineDark =
          s > 0.3 && s < 0.78 && Math.cos(theta) > 0.75
            ? Math.exp(-Math.pow(Math.sin(theta) / 0.22, 2)) * 0.08
            : 0;
        return Math.max(0.7, ao - armpitDark - spineDark);
      };

      torsoRings.push({
        center: spinePoints[i],
        right: rights[i],
        forward: forwards[i],
        rx,
        rz,
        v: vCoord,
        aoFn,
        stripMatIndex: stripMat,
        boneWeights,
        shapeFn,
      });
    }

    builder.addLoftStrip(torsoRings, 28, MAT_TORSO, true, true);

    // Sculpted flush waist belt for Superman / Policía / Vaquero (zero floating torus!)
    if (legsSkin === 'superman' || legsSkin === 'policia' || legsSkin === 'vaquero') {
      const beltRingIdx0 = 3;
      const beltRingIdx1 = 4;
      const bCenter = torsoRings[beltRingIdx0].center
        .clone()
        .lerp(torsoRings[beltRingIdx1].center, 0.55);
      const bR = torsoRings[beltRingIdx0].right;
      const bF = torsoRings[beltRingIdx0].forward;
      const bUp = new THREE.Vector3().crossVectors(bF, bR).normalize();
      const bRx = torsoRings[beltRingIdx0].rx * 1.045;
      const bRz = torsoRings[beltRingIdx0].rz * 1.06;

      builder.addLoftStrip(
        [
          {
            center: bCenter.clone().addScaledVector(bUp, -0.018),
            right: bR,
            forward: bF,
            rx: bRx,
            rz: bRz,
            v: 0,
            ao: 0.88,
            boneWeights: [[B_ROOT, 0.7], [B_SPINE_MID, 0.3]],
          },
          {
            center: bCenter.clone().addScaledVector(bUp, 0.018),
            right: bR,
            forward: bF,
            rx: bRx,
            rz: bRz,
            v: 1,
            ao: 0.96,
            boneWeights: [[B_ROOT, 0.65], [B_SPINE_MID, 0.35]],
          },
        ],
        24,
        MAT_TRIM,
        false,
        false
      );

      // Flush belt buckle plate
      const buckleGeo = new THREE.BoxGeometry(0.044, 0.036, 0.014);
      buckleGeo.translate(0, 0, bRz + 0.004);
      const buckleMatrix = new THREE.Matrix4().makeBasis(bR, bUp, bF);
      buckleMatrix.setPosition(bCenter);
      buckleGeo.applyMatrix4(buckleMatrix);
      builder.addGeometryPart(buckleGeo, MAT_TRIM, () => [[B_ROOT, 0.7], [B_SPINE_MID, 0.3]]);
      buckleGeo.dispose();
    }
  }

  // =========================================================================
  // 2. SLEEK CONTOURED HYDRATION VEST ("ESPALDAR") FOR STANDARD CYCLISTS
  //    (Replaces clunky box extrude + floating strapBar + floating sternum)
  // =========================================================================
  if (!isHulkChest && chestSkin !== 'superman' && isStandardKit) {
    const packSpline = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.055, 0.088).applyMatrix4(spineMidBone.matrixWorld),
      new THREE.Vector3(0, 0.145, 0.098).applyMatrix4(spineMidBone.matrixWorld),
      new THREE.Vector3(0, 0.045, 0.098).applyMatrix4(chestBone.matrixWorld),
      new THREE.Vector3(0, 0.135, 0.088).applyMatrix4(chestBone.matrixWorld),
      new THREE.Vector3(0, 0.195, 0.068).applyMatrix4(chestBone.matrixWorld),
    ]);

    const packSegs = 8;
    const pPts: THREE.Vector3[] = [];
    const pTans: THREE.Vector3[] = [];
    for (let i = 0; i <= packSegs; i++) {
      const s = i / packSegs;
      pPts.push(packSpline.getPoint(s));
      pTans.push(packSpline.getTangent(s).normalize());
    }
    const pFrames = computeParallelTransportFrames(pTans, new THREE.Vector3(1, 0, 0));
    const packRings: LoftRing[] = [];
    for (let i = 0; i <= packSegs; i++) {
      const s = i / packSegs;
      const env = Math.sin(Math.pow(s, 0.78) * Math.PI);
      const rx = 0.045 + env * 0.048;
      const rz = 0.014 + env * 0.024;
      const wChest = smoothstep01(s);
      packRings.push({
        center: pPts[i],
        right: pFrames.rights[i],
        forward: pFrames.forwards[i],
        rx,
        rz,
        v: 1 - s,
        ao: THREE.MathUtils.lerp(0.84, 1.0, env),
        boneWeights: [
          [B_SPINE_MID, (1 - wChest) * 0.75],
          [B_CHEST, 0.25 + wChest * 0.75],
        ],
        shapeFn: (theta) => {
          // Flatten front contact against jersey back while keeping soft rounded rear pack shell
          const isAgainstJersey = Math.max(0, -Math.cos(theta));
          return {
            rxMul: 1.0 + 0.12 * Math.pow(Math.abs(Math.sin(theta)), 2),
            rzMul: isAgainstJersey > 0.2 ? 0.55 : 1.05,
          };
        },
      });
    }
    builder.addLoftStrip(packRings, 16, MAT_PACK, true, true);

    // Ergonomic flat vest shoulder straps wrapping flush over collarbone onto chest
    for (const side of [-1, 1] as const) {
      const strapPts = [
        new THREE.Vector3(side * 0.056, 0.185, 0.072).applyMatrix4(chestBone.matrixWorld),
        new THREE.Vector3(side * 0.088, 0.205, 0.0).applyMatrix4(chestBone.matrixWorld),
        new THREE.Vector3(side * 0.086, 0.125, -0.095).applyMatrix4(chestBone.matrixWorld),
        new THREE.Vector3(side * 0.098, 0.015, -0.082).applyMatrix4(chestBone.matrixWorld),
      ];
      const strapCurve = new THREE.CatmullRomCurve3(strapPts);
      const sSegs = 8;
      const pts: THREE.Vector3[] = [];
      const tans: THREE.Vector3[] = [];
      for (let i = 0; i <= sSegs; i++) {
        pts.push(strapCurve.getPoint(i / sSegs));
        tans.push(strapCurve.getTangent(i / sSegs).normalize());
      }
      const frames = computeParallelTransportFrames(tans, new THREE.Vector3(1, 0, 0));
      const strapRings: LoftRing[] = pts.map((pt, idx) => ({
        center: pt,
        right: frames.rights[idx],
        forward: frames.forwards[idx],
        rx: 0.018,
        rz: 0.0055,
        v: idx / sSegs,
        ao: 0.9,
        boneWeights: [[B_CHEST, 0.88], [B_SPINE_MID, 0.12]],
      }));
      builder.addLoftStrip(strapRings, 8, MAT_PACK, true, true);
    }

    // Hydration bite-valve hose tucked neatly over right shoulder strap
    const hosePts = [
      new THREE.Vector3(0.064, 0.185, 0.074).applyMatrix4(chestBone.matrixWorld),
      new THREE.Vector3(0.098, 0.208, -0.005).applyMatrix4(chestBone.matrixWorld),
      new THREE.Vector3(0.094, 0.115, -0.104).applyMatrix4(chestBone.matrixWorld),
      new THREE.Vector3(0.066, 0.075, -0.108).applyMatrix4(chestBone.matrixWorld),
    ];
    const hoseGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePts), 12, 0.0055, 6, false);
    builder.addGeometryPart(hoseGeo, MAT_ACCENT, () => [[B_CHEST, 0.92], [B_SPINE_MID, 0.08]]);
    hoseGeo.dispose();
  }

  // =========================================================================
  // 3. CONTINUOUS SKINNED ARMS -> WRISTS -> HANDS -> CURVED GRIP FINGERS
  //    (Eliminates deltoid spheres, elbow balls, wrist cutoffs & palm balls!)
  // =========================================================================
  for (const arm of armBindList) {
    const {
      side,
      shoulderSocketWorld,
      deltoidWorld,
      elbowWorld,
      wristWorld,
      gripWorld,
    } = arm;
    const sIdx = side < 0 ? B_L_SHOULDER : B_R_SHOULDER;
    const eIdx = side < 0 ? B_L_ELBOW : B_R_ELBOW;
    const wIdx = side < 0 ? B_L_WRIST : B_R_WRIST;

    const bicepMid = shoulderSocketWorld.clone().lerp(elbowWorld, 0.56);
    const forearmMid = elbowWorld.clone().lerp(wristWorld, 0.45);
    const handPalmCenter = wristWorld.clone().lerp(gripWorld, 0.58);
    const knuckleEnd = wristWorld.clone().lerp(gripWorld, 1.02);

    const armCurve = new THREE.CatmullRomCurve3([
      shoulderSocketWorld,
      deltoidWorld,
      bicepMid,
      elbowWorld,
      forearmMid,
      wristWorld,
      handPalmCenter,
      knuckleEnd,
    ]);

    const armSteps = 22;
    const aPts: THREE.Vector3[] = [];
    const aTans: THREE.Vector3[] = [];
    for (let i = 0; i <= armSteps; i++) {
      const s = i / armSteps;
      aPts.push(armCurve.getPoint(s));
      aTans.push(armCurve.getTangent(s).normalize());
    }
    const aFrames = computeParallelTransportFrames(aTans, new THREE.Vector3(1, 0, 0));

    const armRings: LoftRing[] = [];
    for (let i = 0; i <= armSteps; i++) {
      const s = i / armSteps;
      // Material segments: 0..5 sleeve, 6..16 forearm/bicep, 17..22 glove/hand
      let matIdx: number;
      if (s < 0.27 || (hasLongSleeves && s < 0.77)) {
        matIdx = isHulkChest ? MAT_ARM_SKIN : MAT_SLEEVE;
      } else if (s < 0.77) {
        matIdx = MAT_ARM_SKIN;
      } else {
        matIdx = MAT_GLOVE;
      }

      // Anatomical radii (rx = horizontal along handlebar X, rz = vertical thickness)
      let rx = 0.036;
      let rz = 0.036;
      let ao = 1.0;

      if (s < 0.1) {
        const k = s / 0.1;
        rx = THREE.MathUtils.lerp(0.056, 0.051, k) * armScale;
        rz = THREE.MathUtils.lerp(0.062, 0.054, k) * armScale;
        ao = THREE.MathUtils.lerp(0.76, 0.96, k);
      } else if (s < 0.28) {
        const k = (s - 0.1) / 0.18;
        rx = THREE.MathUtils.lerp(0.051, hasLongSleeves ? 0.044 : 0.048, k) * armScale;
        rz = THREE.MathUtils.lerp(0.054, hasLongSleeves ? 0.046 : 0.05, k) * armScale;
        if (!hasLongSleeves && !isHulkChest && k > 0.85) ao = 0.84;
      } else if (s < 0.44) {
        // Bicep / tricep muscle belly tapering toward elbow
        const k = (s - 0.28) / 0.16;
        const tuck = !hasLongSleeves && !isHulkChest && k < 0.15 ? 0.92 : 1.0;
        rx = THREE.MathUtils.lerp(0.042, 0.035, k) * tuck * armScale;
        rz = THREE.MathUtils.lerp(0.046, 0.037, k) * tuck * armScale;
        if (!hasLongSleeves && k < 0.18) ao = 0.82;
      } else if (s < 0.56) {
        // Smooth elbow bend zone
        const k = (s - 0.44) / 0.12;
        rx = THREE.MathUtils.lerp(0.035, 0.038, Math.sin(k * Math.PI)) * armScale;
        rz = 0.036 * armScale;
        ao = 0.94;
      } else if (s < 0.78) {
        // Forearm brachioradialis fullness tapering into wide flat oval wrist
        const k = (s - 0.56) / 0.22;
        const belly = Math.sin(Math.pow(k, 0.7) * Math.PI * 0.85);
        rx = THREE.MathUtils.lerp(0.037, 0.028, k) * (1 + belly * 0.18) * armScale;
        rz = THREE.MathUtils.lerp(0.035, 0.02, k) * (1 + belly * 0.15) * armScale;
      } else if (s < 0.86) {
        // Wrist -> glove cuff seamless transition
        const k = (s - 0.78) / 0.08;
        rx = THREE.MathUtils.lerp(0.028, 0.034, k) * armScale;
        rz = THREE.MathUtils.lerp(0.02, 0.019, k) * armScale;
        ao = 0.88;
      } else {
        // Continuous flattened anatomical palm widening cleanly across horizontal knuckles
        const k = (s - 0.86) / 0.14;
        rx = THREE.MathUtils.lerp(0.035, 0.043, Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.6)) * armScale;
        rz = THREE.MathUtils.lerp(0.019, 0.015, k) * armScale;
      }

      // Smooth 4-bone linear blend skinning along arm (Chest -> Shoulder -> Elbow -> Wrist)
      let boneWeights: Array<[number, number]>;
      if (s < 0.16) {
        const w = smoothstep01(s / 0.16);
        boneWeights = [
          [B_CHEST, (1 - w) * 0.75],
          [sIdx, 0.25 + w * 0.75],
        ];
      } else if (s < 0.42) {
        boneWeights = [[sIdx, 1.0]];
      } else if (s < 0.58) {
        const w = smoothstep01((s - 0.42) / 0.16);
        boneWeights = [
          [sIdx, 1 - w],
          [eIdx, w],
        ];
      } else if (s < 0.77) {
        boneWeights = [[eIdx, 1.0]];
      } else if (s < 0.88) {
        const w = smoothstep01((s - 0.77) / 0.11);
        boneWeights = [
          [eIdx, 1 - w],
          [wIdx, w],
        ];
      } else {
        boneWeights = [[wIdx, 1.0]];
      }

      armRings.push({
        center: aPts[i],
        right: aFrames.rights[i],
        forward: aFrames.forwards[i],
        rx,
        rz,
        v: s,
        ao,
        stripMatIndex: matIdx,
        boneWeights,
      });
    }
    builder.addLoftStrip(armRings, 14, MAT_ARM_SKIN, true, true);

    // 4 Continuous Sculpted Curved Fingers + Opposable Thumb gripping across the handlebar X axis
    const palmForward = aFrames.forwards[armSteps].clone();
    const palmRight = aFrames.rights[armSteps].clone();
    const gripTangent = new THREE.Vector3().subVectors(gripWorld, wristWorld).normalize();
    for (let f = 0; f < 4; f++) {
      const fOff = (f - 1.5) * 0.0155 * armScale;
      const fRoot = knuckleEnd.clone().addScaledVector(palmRight, fOff);
      const fMid1 = fRoot
        .clone()
        .addScaledVector(gripTangent, 0.018)
        .add(new THREE.Vector3(0, -0.014, -0.012));
      const fMid2 = fMid1.clone().add(new THREE.Vector3(0, -0.016, 0.008));
      const fTip = fMid2.clone().add(new THREE.Vector3(0, -0.005, 0.016));
      const fCurve = new THREE.CatmullRomCurve3([fRoot, fMid1, fMid2, fTip]);
      const fPts = [0, 0.35, 0.72, 1.0].map((t) => fCurve.getPoint(t));
      const fTans = [0, 0.35, 0.72, 1.0].map((t) => fCurve.getTangent(t).normalize());
      const fFrames = computeParallelTransportFrames(fTans, palmRight);
      const fRadii = [0.0074, 0.0068, 0.0058, 0.0044];
      builder.addLoftStrip(
        fPts.map((pt, idx) => ({
          center: pt,
          right: fFrames.rights[idx],
          forward: fFrames.forwards[idx],
          rx: fRadii[idx] * armScale,
          rz: fRadii[idx] * armScale,
          v: idx / 3,
          ao: 0.94 - idx * 0.03,
          boneWeights: [[wIdx, 1.0]],
        })),
        7,
        MAT_HAND_SKIN,
        true,
        true
      );
    }

    // Opposable Thumb wrapping inside grip toward stem
    const thumbRoot = handPalmCenter
      .clone()
      .addScaledVector(palmRight, -side * 0.03 * armScale)
      .addScaledVector(palmForward, 0.006);
    const thumbMid = thumbRoot.clone().add(new THREE.Vector3(-side * 0.018, -0.008, -0.014));
    const thumbTip = thumbMid.clone().add(new THREE.Vector3(-side * 0.01, -0.012, -0.006));
    const tCurve = new THREE.CatmullRomCurve3([thumbRoot, thumbMid, thumbTip]);
    const tPts = [0, 0.5, 1.0].map((t) => tCurve.getPoint(t));
    const tTans = [0, 0.5, 1.0].map((t) => tCurve.getTangent(t).normalize());
    const tFrames = computeParallelTransportFrames(tTans, palmForward);
    builder.addLoftStrip(
      tPts.map((pt, idx) => ({
        center: pt,
        right: tFrames.rights[idx],
        forward: tFrames.forwards[idx],
        rx: (0.0088 - idx * 0.0018) * armScale,
        rz: (0.0088 - idx * 0.0018) * armScale,
        v: idx / 2,
        ao: 0.94,
        boneWeights: [[wIdx, 1.0]],
      })),
      7,
      MAT_HAND_SKIN,
      true,
      true
    );

    // Sleek Low-Profile Anatomical Posterior Elbow Guard (standard kit only — NO round ball!)
    if (isStandardKit) {
      const padCurve = new THREE.CatmullRomCurve3([
        elbowWorld.clone().lerp(bicepMid, 0.2),
        elbowWorld.clone().add(new THREE.Vector3(side * 0.006, 0.0, 0.008)),
        elbowWorld.clone().lerp(forearmMid, 0.34),
      ]);
      const pSegs = 5;
      const ePts: THREE.Vector3[] = [];
      const eTans: THREE.Vector3[] = [];
      for (let i = 0; i <= pSegs; i++) {
        ePts.push(padCurve.getPoint(i / pSegs));
        eTans.push(padCurve.getTangent(i / pSegs).normalize());
      }
      const eFrames = computeParallelTransportFrames(eTans, new THREE.Vector3(1, 0, 0));
      builder.addLoftStrip(
        ePts.map((pt, idx) => {
          const s = idx / pSegs;
          const bulge = Math.sin(s * Math.PI);
          const wE = smoothstep01(s);
          return {
            center: pt,
            right: eFrames.rights[idx],
            forward: eFrames.forwards[idx],
            rx: 0.036 + bulge * 0.005,
            rz: 0.035 + bulge * 0.006,
            v: s,
            ao: 0.88 + bulge * 0.08,
            boneWeights: [
              [sIdx, (1 - wE) * 0.45],
              [eIdx, 0.55 + wE * 0.45],
            ],
          };
        }),
        12,
        MAT_PAD,
        true,
        true
      );
    }
  }

  // =========================================================================
  // 4. CONTINUOUS SKINNED LEGS (HIP -> THIGH -> KNEE -> CALF -> ANKLE -> SHOE)
  //    (Eliminates knee spheres, kneePad sphere/torus, sock torus & ankle rings!)
  // =========================================================================
  const sneakerBodyShape = new THREE.Shape();
  sneakerBodyShape.moveTo(0.052, -0.022);
  sneakerBodyShape.lineTo(isBareHulkFeet ? -0.158 : -0.145, -0.022);
  sneakerBodyShape.quadraticCurveTo(
    isBareHulkFeet ? -0.175 : -0.16,
    -0.002,
    isBareHulkFeet ? -0.15 : -0.14,
    0.016
  );
  sneakerBodyShape.lineTo(-0.068, 0.028);
  sneakerBodyShape.lineTo(-0.022, 0.044);
  sneakerBodyShape.lineTo(0.044, 0.036);
  sneakerBodyShape.quadraticCurveTo(0.062, 0.01, 0.052, -0.022);
  const sneakerUpperGeoBase = new THREE.ExtrudeGeometry(sneakerBodyShape, {
    depth: isBareHulkFeet ? 0.095 : 0.072,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  sneakerUpperGeoBase.translate(0, 0, isBareHulkFeet ? -0.0475 : -0.036);
  sneakerUpperGeoBase.rotateY(-Math.PI / 2);

  const sneakerSoleShape = new THREE.Shape();
  sneakerSoleShape.moveTo(0.056, -0.044);
  sneakerSoleShape.lineTo(isBareHulkFeet ? -0.162 : -0.152, -0.044);
  sneakerSoleShape.quadraticCurveTo(
    isBareHulkFeet ? -0.174 : -0.164,
    -0.032,
    isBareHulkFeet ? -0.162 : -0.152,
    -0.018
  );
  sneakerSoleShape.lineTo(0.056, -0.018);
  sneakerSoleShape.closePath();
  const sneakerSoleGeoBase = new THREE.ExtrudeGeometry(sneakerSoleShape, {
    depth: isBareHulkFeet ? 0.098 : 0.078,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  sneakerSoleGeoBase.translate(0, 0, isBareHulkFeet ? -0.049 : -0.039);
  sneakerSoleGeoBase.rotateY(-Math.PI / 2);

  const tmpHipWorld = new THREE.Vector3();
  const tmpKneeWorld = new THREE.Vector3();
  const tmpAnkleWorld = new THREE.Vector3();

  for (const side of [-1, 1] as const) {
    const hIdx = side < 0 ? B_L_HIP : B_R_HIP;
    const kIdx = side < 0 ? B_L_KNEE : B_R_KNEE;
    const aIdx = side < 0 ? B_L_ANKLE : B_R_ANKLE;

    const hipBone = bones[hIdx];
    const kneeBone = bones[kIdx];
    const ankleBone = bones[aIdx];

    hipBone.getWorldPosition(tmpHipWorld);
    kneeBone.getWorldPosition(tmpKneeWorld);
    ankleBone.getWorldPosition(tmpAnkleWorld);

    // Tuck upper thigh cleanly inside contoured shorts pelvis cup
    const hipRoot = new THREE.Vector3(
      tmpHipWorld.x - side * 0.006,
      tmpHipWorld.y + 0.032,
      tmpHipWorld.z + 0.008
    );
    const thighMid = tmpHipWorld.clone().lerp(tmpKneeWorld, 0.5);
    const calfMid = tmpKneeWorld.clone().lerp(tmpAnkleWorld, 0.36);
    const legSpline = new THREE.CatmullRomCurve3([
      hipRoot,
      tmpHipWorld,
      thighMid,
      tmpKneeWorld,
      calfMid,
      tmpAnkleWorld,
    ]);

    const legSegs = 22;
    const lPts: THREE.Vector3[] = [];
    const lTans: THREE.Vector3[] = [];
    for (let i = 0; i <= legSegs; i++) {
      const s = i / legSegs;
      lPts.push(legSpline.getPoint(s));
      lTans.push(legSpline.getTangent(s).normalize());
    }
    const lFrames = computeParallelTransportFrames(lTans, new THREE.Vector3(1, 0, 0));

    const legRings: LoftRing[] = [];
    for (let i = 0; i <= legSegs; i++) {
      const s = i / legSegs;
      const shortsEndS = hasFullPants ? 0.85 : 0.34;
      const sockStartS = 0.86;
      const lowerLegMat = hasFullPants ? MAT_SHORTS : MAT_LEG_SKIN;

      let matIdx: number;
      if (s < shortsEndS) {
        matIdx = MAT_SHORTS;
      } else if (isTallBoot && s >= 0.72) {
        matIdx = shoesSkin === 'vaquero' ? MAT_TRIM : MAT_SHOE;
      } else if (!isTallBoot && !isBareHulkFeet && s >= sockStartS) {
        matIdx = MAT_TRIM;
      } else {
        matIdx = lowerLegMat;
      }

      let rx = 0.05;
      let rz = 0.05;
      let ao = 1.0;

      if (s < shortsEndS) {
        const k = s / shortsEndS;
        rx = THREE.MathUtils.lerp(0.078, hasFullPants ? 0.04 : 0.064, k) * legBulk;
        rz = THREE.MathUtils.lerp(0.084, hasFullPants ? 0.042 : 0.068, k) * legBulk;
        if (s < 0.08) ao = 0.78;
        else if (!hasFullPants && k > 0.88) ao = 0.85;
      } else if (s < 0.45) {
        // Quadriceps & patella transition
        const k = (s - shortsEndS) / Math.max(0.05, 0.45 - shortsEndS);
        const tuck = !hasFullPants && k < 0.16 ? 0.91 : 1.0;
        rx = THREE.MathUtils.lerp(0.056, 0.043, k) * tuck * legBulk;
        rz = THREE.MathUtils.lerp(0.06, 0.046, k) * tuck * legBulk;
        if (!hasFullPants && k < 0.2) ao = 0.82;
      } else if (s < 0.56) {
        // Smooth anatomical knee bend zone (zero sphere!)
        const k = (s - 0.45) / 0.11;
        rx = THREE.MathUtils.lerp(0.043, 0.045, Math.sin(k * Math.PI)) * legBulk;
        rz = 0.046 * legBulk;
        ao = 0.94;
      } else if (s < 0.86) {
        // Sculpted gastrocnemius calf tapering smoothly to Achilles tendon
        const k = (s - 0.56) / 0.3;
        const calfSwell = Math.sin(Math.pow(k, 0.65) * Math.PI * 0.92);
        rx = THREE.MathUtils.lerp(0.043, 0.03, k) * (1 + calfSwell * 0.14) * legBulk;
        rz = THREE.MathUtils.lerp(0.045, 0.032, k) * (1 + calfSwell * 0.22) * legBulk;
      } else {
        // Ankle & boot/sock collar into shoe
        const k = (s - 0.86) / 0.14;
        rx = THREE.MathUtils.lerp(0.031, 0.035, k) * legBulk;
        rz = THREE.MathUtils.lerp(0.033, 0.042, k) * legBulk;
        ao = 0.86;
      }

      // Smooth 4-bone blending: Root -> Hip -> Knee -> Ankle
      let boneWeights: Array<[number, number]>;
      if (s < 0.14) {
        const w = smoothstep01(s / 0.14);
        boneWeights = [
          [B_ROOT, (1 - w) * 0.7],
          [hIdx, 0.3 + w * 0.7],
        ];
      } else if (s < 0.41) {
        boneWeights = [[hIdx, 1.0]];
      } else if (s < 0.58) {
        const w = smoothstep01((s - 0.41) / 0.17);
        boneWeights = [
          [hIdx, 1 - w],
          [kIdx, w],
        ];
      } else if (s < 0.9) {
        boneWeights = [[kIdx, 1.0]];
      } else {
        const w = smoothstep01((s - 0.9) / 0.1);
        boneWeights = [
          [kIdx, 1 - w],
          [aIdx, w],
        ];
      }

      const calfShape = s > 0.56 && s < 0.86 ? Math.sin(((s - 0.56) / 0.3) * Math.PI) : 0;
      const shapeFn = (theta: number): LoftShapeSample => {
        // Leg spline descends (-Y), so forward = +Z (back) -> cos(theta) < 0 points to back of calf
        const backMask = Math.max(0, -Math.cos(theta));
        const sinT = Math.sin(theta);
        let dF = 0;
        if (calfShape > 0.01) {
          // Twin gastrocnemius calf muscle bellies in back (+Z)
          const gastro =
            Math.exp(-Math.pow((sinT - 0.45) / 0.35, 2)) +
            Math.exp(-Math.pow((sinT + 0.45) / 0.35, 2));
          dF += backMask * calfShape * gastro * 0.012 * legBulk;
        }
        return { rxMul: 1.0, rzMul: 1.0, dF };
      };

      legRings.push({
        center: lPts[i],
        right: lFrames.rights[i],
        forward: lFrames.forwards[i],
        rx,
        rz,
        v: s,
        ao,
        stripMatIndex: matIdx,
        boneWeights,
        shapeFn,
      });
    }
    builder.addLoftStrip(legRings, 14, MAT_LEG_SKIN, true, true);

    // Low-profile Contoured D3O MTB Knee Guard (curved front shell only — zero sphere & zero torus!)
    if (!hasFullPants && legsSkin !== 'hulk') {
      const kpCurve = new THREE.CatmullRomCurve3([
        tmpKneeWorld.clone().lerp(thighMid, 0.18).add(new THREE.Vector3(0, 0, -0.008)),
        tmpKneeWorld.clone().add(new THREE.Vector3(0, -0.005, -0.012)),
        tmpKneeWorld.clone().lerp(calfMid, 0.45).add(new THREE.Vector3(0, 0, -0.008)),
      ]);
      const kpPts = [0, 0.33, 0.66, 1.0].map((t) => kpCurve.getPoint(t));
      const kpTans = [0, 0.33, 0.66, 1.0].map((t) => kpCurve.getTangent(t).normalize());
      const kpFrames = computeParallelTransportFrames(kpTans, new THREE.Vector3(1, 0, 0));
      builder.addLoftStrip(
        kpPts.map((pt, idx) => {
          const s = idx / 3;
          const bulge = Math.sin(s * Math.PI);
          const wK = smoothstep01(s);
          return {
            center: pt,
            right: kpFrames.rights[idx],
            forward: kpFrames.forwards[idx],
            rx: 0.041 + bulge * 0.007,
            rz: 0.042 + bulge * 0.01,
            v: s,
            ao: 0.9 + bulge * 0.08,
            boneWeights: [
              [hIdx, (1 - wK) * 0.35],
              [kIdx, 0.65 + wK * 0.35],
            ],
            shapeFn: (theta) => ({
              // Hug front patella (-Z -> cos(theta) > 0) while tapering flush against sides/back
              rxMul: Math.cos(theta) > 0 ? 1.06 : 0.86,
              rzMul: Math.cos(theta) > 0 ? 1.12 : 0.84,
            }),
          };
        }),
        12,
        MAT_PAD,
        true,
        true
      );
    }

    // Bake Sculpted Cycling Sneaker / Tall Boot directly into SkinnedMesh bound to ankleBone
    const upperClone = sneakerUpperGeoBase.clone();
    upperClone.applyMatrix4(ankleBone.matrixWorld);
    builder.addGeometryPart(
      upperClone,
      isBareHulkFeet ? MAT_FOOT_SKIN : MAT_SHOE,
      () => [[aIdx, 1.0]],
      (_x, y) => (y < tmpAnkleWorld.y ? 0.94 : 1.0)
    );
    upperClone.dispose();

    const soleClone = sneakerSoleGeoBase.clone();
    soleClone.applyMatrix4(ankleBone.matrixWorld);
    builder.addGeometryPart(soleClone, MAT_SOLE, () => [[aIdx, 1.0]]);
    soleClone.dispose();

    if (isBareHulkFeet) {
      for (let t = 0; t < 5; t++) {
        const toeGeo = new THREE.SphereGeometry(0.012, 8, 6);
        toeGeo.scale(0.85, 0.85, 1.35);
        toeGeo.translate((t - 2) * 0.017, -0.01, -0.165);
        toeGeo.applyMatrix4(ankleBone.matrixWorld);
        builder.addGeometryPart(toeGeo, MAT_FOOT_SKIN, () => [[aIdx, 1.0]]);
        toeGeo.dispose();
      }
    }
  }
  sneakerUpperGeoBase.dispose();
  sneakerSoleGeoBase.dispose();

  // Build Single Unified SkinnedMesh + Skeleton
  const bodyGeometry = builder.build();
  const bodySkeleton = new THREE.Skeleton(bones);
  const bodySkinnedMesh = new THREE.SkinnedMesh(bodyGeometry, bodyMaterials);
  bodySkinnedMesh.castShadow = true;
  bodySkinnedMesh.frustumCulled = false;
  bodySkinnedMesh.bind(bodySkeleton, new THREE.Matrix4());
  riderRoot.add(bodySkinnedMesh);

  // Chest-specific hero 3D accessories attached cleanly to chestBone
  if (chestSkin === 'policia') {
    const radioMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42 });
    const lapelMic = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.022, 4, 8), radioMat);
    lapelMic.position.set(0.09, 0.17, -0.056);
    lapelMic.rotation.z = 0.22;
    chestBone.add(lapelMic);

    chestBone.add(
      makeCurvedTube(
        [
          new THREE.Vector3(0.09, 0.158, -0.052),
          new THREE.Vector3(0.112, 0.07, -0.042),
          new THREE.Vector3(0.118, -0.08, 0.004),
        ],
        0.0042,
        radioMat,
        8,
        5,
        false
      )
    );
  }

  if (chestSkin === 'superman') {
    const capeGeo = new THREE.PlaneGeometry(0.44, 0.68, 10, 12);
    const cPos = capeGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const lx = cPos.getX(i);
      const ly = cPos.getY(i);
      const tDown = Math.max(0, Math.min(1, (0.34 - ly) / 0.68));
      const shoulderWidthScale = 0.62 + tDown * 0.66;
      const archCurve = -Math.pow(lx / 0.22, 2) * (0.045 - tDown * 0.02);
      const windWave =
        Math.sin(tDown * Math.PI * 1.8) * 0.042 +
        Math.sin(lx * 14 + tDown * 5) * 0.018 * tDown;
      cPos.setX(i, lx * shoulderWidthScale);
      cPos.setZ(i, archCurve + windWave + tDown * 0.15);
    }
    capeGeo.computeVertexNormals();

    const capeMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      normalMap: clothNormalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughness: 0.72,
      metalness: 0.04,
      sheen: 0.45,
      sheenColor: new THREE.Color('#fca5a5'),
      side: THREE.DoubleSide,
    });
    const capeMesh = new THREE.Mesh(capeGeo, capeMat);
    capeMesh.position.set(0, -0.115, 0.102);
    capeMesh.rotation.x = 0.16;
    capeMesh.castShadow = true;
    chestBone.add(capeMesh);
  }

  if (chestSkin === 'vaquero') {
    const bandanaMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      normalMap: clothNormalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.76,
    });
    const scarfShape = new THREE.Shape();
    scarfShape.moveTo(-0.026, 0);
    scarfShape.lineTo(0.026, 0);
    scarfShape.quadraticCurveTo(0.02, -0.048, 0, -0.072);
    scarfShape.quadraticCurveTo(-0.02, -0.048, -0.026, 0);
    const scarfDrop = new THREE.Mesh(
      new THREE.ExtrudeGeometry(scarfShape, {
        depth: 0.008,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.002,
        bevelSegments: 2,
      }),
      bandanaMat
    );
    scarfDrop.position.set(0, 0.198, -0.078);
    scarfDrop.rotation.x = -0.18;
    chestBone.add(scarfDrop);
  }

  // =========================================================================
  // 5. UNIFIED SCULPTED ANATOMICAL HEAD & HELMET/HAT/GOGGLES (attached to neckBone)
  //    (Replaces separate cranium/jaw/nose/ear spheres with one sculpted head mesh)
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.12, -0.01);
  headGroup.rotation.x = -0.02;
  neckBone.add(headGroup);

  const craniumGeo = buildSculptedHeadGeometry(
    headSkin === 'hulk',
    headSkin === 'spiderman'
  );
  const cranium = new THREE.Mesh(craniumGeo, faceSkinMat);
  cranium.castShadow = true;
  headGroup.add(cranium);

  if (headSkin === 'spiderman') {
    const eyeRimMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.45 });
    const eyeGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      emissive: 0xe2e8f0,
      emissiveIntensity: 0.18,
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 0.95,
    });

    const makeContouredEye = (side: -1 | 1, scale: number, radiusOffset: number) => {
      const s = new THREE.Shape();
      s.moveTo(-0.021 * side * scale, -0.008 * scale);
      s.quadraticCurveTo(0.003 * side * scale, 0.017 * scale, 0.024 * side * scale, 0.014 * scale);
      s.quadraticCurveTo(0.018 * side * scale, -0.015 * scale, -0.021 * side * scale, -0.008 * scale);
      const geo = new THREE.ExtrudeGeometry(s, {
        depth: 0.004,
        bevelEnabled: true,
        bevelThickness: 0.0015,
        bevelSize: 0.0015,
        bevelSegments: 2,
      });
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + side * 0.031;
        const vy = pos.getY(i) + 0.008;
        const vz = pos.getZ(i);
        const nx = vx / 0.081;
        const ny = vy / 0.098;
        const baseZ = -Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny)) * 0.091;
        pos.setXYZ(i, vx, vy, baseZ - radiusOffset - vz * 0.5);
      }
      geo.computeVertexNormals();
      return geo;
    };

    for (const side of [-1, 1] as const) {
      headGroup.add(new THREE.Mesh(makeContouredEye(side, 1.0, 0.0015), eyeRimMat));
      headGroup.add(new THREE.Mesh(makeContouredEye(side, 0.72, 0.0032), eyeGlassMat));
    }
  } else {
    // Low-profile anatomical ears tucked smoothly into temple contours
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.018, 4, 8), headSkinMat);
      ear.scale.set(0.55, 1.1, 0.85);
      ear.position.set(side * (headSkin === 'hulk' ? 0.091 : 0.079), -0.006, 0.006);
      ear.rotation.z = -side * 0.12;
      headGroup.add(ear);
    }

    const napeHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.086, 18, 12, 0, Math.PI * 2, 0.15, Math.PI * 0.52),
      hairMat
    );
    napeHair.position.set(0, 0.008, 0.016);
    napeHair.scale.set(headSkin === 'hulk' ? 1.1 : 0.96, 1.04, 1.05);
    headGroup.add(napeHair);
  }

  if (headSkin === 'spiderman') {
    // Full-head contoured mask above
  } else if (headSkin === 'superman') {
    const topHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.093, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      hairMat
    );
    topHair.position.set(0, 0.02, 0.004);
    topHair.scale.set(0.95, 1.05, 1.02);
    headGroup.add(topHair);

    headGroup.add(
      makeCurvedTube(
        [
          new THREE.Vector3(-0.018, 0.068, -0.066),
          new THREE.Vector3(0.005, 0.048, -0.09),
          new THREE.Vector3(0.014, 0.032, -0.086),
          new THREE.Vector3(0.001, 0.038, -0.08),
        ],
        0.0062,
        hairMat,
        12,
        7,
        false
      )
    );
  } else if (headSkin === 'hulk') {
    const hulkHairGeo = new THREE.SphereGeometry(0.104, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const hPos = hulkHairGeo.attributes.position;
    for (let i = 0; i < hPos.count; i++) {
      const hx = hPos.getX(i);
      const hy = hPos.getY(i);
      const hz = hPos.getZ(i);
      const ang = Math.atan2(hz, hx);
      const wave =
        Math.sin(ang * 5.0 + hy * 22.0) * 0.014 +
        Math.cos(ang * 3.0 - hy * 14.0) * 0.01;
      hPos.setXYZ(i, hx * (1 + wave * 2.1), hy * (1.06 + wave * 1.4), hz * (1 + wave * 2.1));
    }
    hulkHairGeo.computeVertexNormals();
    const hulkHair = new THREE.Mesh(hulkHairGeo, hairMat);
    hulkHair.position.set(0, 0.022, 0.006);
    hulkHair.scale.set(1.06, 1.06, 1.04);
    hulkHair.castShadow = true;
    headGroup.add(hulkHair);
  } else if (headSkin === 'policia') {
    const policeNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.62 });
    const patentBlackMat = new THREE.MeshStandardMaterial({
      color: 0x090d14,
      roughness: 0.14,
      metalness: 0.35,
    });
    const goldBrassMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.85,
      roughness: 0.22,
    });

    const capProfile = [
      new THREE.Vector2(0.095, -0.005),
      new THREE.Vector2(0.097, 0.028),
      new THREE.Vector2(0.115, 0.068),
      new THREE.Vector2(0.111, 0.092),
      new THREE.Vector2(0.0, 0.098),
    ];
    const policeCrown = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 22), policeNavyMat);
    policeCrown.position.set(0, 0.032, 0.004);
    policeCrown.rotation.x = -0.08;
    policeCrown.castShadow = true;
    headGroup.add(policeCrown);

    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.024, 20), patentBlackMat);
    capBand.position.set(0, 0.046, 0.003);
    capBand.rotation.x = -0.08;
    headGroup.add(capBand);

    const visorShape = new THREE.Shape();
    visorShape.moveTo(-0.088, 0);
    visorShape.quadraticCurveTo(-0.085, -0.082, 0, -0.095);
    visorShape.quadraticCurveTo(0.085, -0.082, 0.088, 0);
    visorShape.closePath();
    const visorMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(visorShape, {
        depth: 0.006,
        bevelEnabled: true,
        bevelThickness: 0.002,
        bevelSize: 0.002,
        bevelSegments: 2,
      }),
      patentBlackMat
    );
    visorMesh.rotation.x = Math.PI / 2 + 0.14;
    visorMesh.position.set(0, 0.038, -0.072);
    headGroup.add(visorMesh);

    const capBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.008, 8), goldBrassMat);
    capBadge.rotation.x = Math.PI / 2 - 0.18;
    capBadge.position.set(0, 0.076, -0.106);
    headGroup.add(capBadge);

    const aviatorFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.094, 0.094, 0.028, 20, 1, true, Math.PI * 0.74, Math.PI * 0.52),
      goldBrassMat
    );
    aviatorFrame.position.set(0, 0.01, -0.006);
    headGroup.add(aviatorFrame);
    const aviatorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.024, 20, 1, true, Math.PI * 0.76, Math.PI * 0.48),
      patentBlackMat
    );
    aviatorGlass.position.set(0, 0.009, -0.007);
    headGroup.add(aviatorGlass);
  } else if (headSkin === 'vaquero') {
    const hatSuedeMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      normalMap: clothNormalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.85,
    });
    const hatBandMat = new THREE.MeshStandardMaterial({ color: 0x291509, roughness: 0.55 });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.86,
      roughness: 0.22,
    });

    const hatProfile = [
      new THREE.Vector2(0.095, 0.0),
      new THREE.Vector2(0.094, 0.03),
      new THREE.Vector2(0.084, 0.085),
      new THREE.Vector2(0.066, 0.112),
      new THREE.Vector2(0.0, 0.104),
    ];
    const hatCrown = new THREE.Mesh(new THREE.LatheGeometry(hatProfile, 24), hatSuedeMat);
    hatCrown.position.set(0, 0.036, 0.004);
    hatCrown.scale.set(0.95, 1, 1.12);
    hatCrown.castShadow = true;
    headGroup.add(hatCrown);

    const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.009, 8, 22), hatBandMat);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.scale.set(0.97, 1.14, 1);
    hatBand.position.set(0, 0.046, 0.004);
    headGroup.add(hatBand);

    const brimPts = [
      new THREE.Vector2(0.09, 0.0),
      new THREE.Vector2(0.135, -0.002),
      new THREE.Vector2(0.185, 0.004),
      new THREE.Vector2(0.194, 0.011),
      new THREE.Vector2(0.185, 0.013),
      new THREE.Vector2(0.09, 0.008),
    ];
    const brimGeo = new THREE.LatheGeometry(brimPts, 36);
    const bPos = brimGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      const bx = bPos.getX(i);
      const by = bPos.getY(i);
      const bz = bPos.getZ(i);
      const rOuter = Math.max(0, (Math.hypot(bx, bz) - 0.09) / 0.105);
      const sideCurl = Math.pow(Math.abs(bx) / 0.195, 1.7) * 0.048;
      const frontDip = (bz < 0 ? -bz : bz * 0.5) * 0.045 * rOuter;
      bPos.setY(i, by + sideCurl - frontDip);
    }
    brimGeo.computeVertexNormals();
    const hatBrim = new THREE.Mesh(brimGeo, hatSuedeMat);
    hatBrim.scale.set(0.93, 1, 1.14);
    hatBrim.position.set(0, 0.036, 0.002);
    hatBrim.rotation.x = -0.05;
    hatBrim.castShadow = true;
    headGroup.add(hatBrim);

    const hatBuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.01, 12), brassMat);
    hatBuckle.rotation.z = Math.PI / 2;
    hatBuckle.position.set(-0.093, 0.046, -0.012);
    headGroup.add(hatBuckle);
  } else if (rider.helmetStyle === 'urban') {
    const capProfile = [
      new THREE.Vector2(0.094, -0.008),
      new THREE.Vector2(0.094, 0.035),
      new THREE.Vector2(0.083, 0.072),
      new THREE.Vector2(0.056, 0.096),
      new THREE.Vector2(0.0, 0.104),
    ];
    const capCrown = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 22), helmetMat);
    capCrown.position.set(0, 0.024, 0.004);
    capCrown.rotation.x = -0.1;
    capCrown.scale.set(0.93, 1, 1.07);
    capCrown.castShadow = true;
    headGroup.add(capCrown);

    const brimShape = new THREE.Shape();
    brimShape.moveTo(-0.086, 0);
    brimShape.quadraticCurveTo(-0.09, -0.098, 0, -0.114);
    brimShape.quadraticCurveTo(0.09, -0.098, 0.086, 0);
    brimShape.quadraticCurveTo(0, 0.016, -0.086, 0);
    const brimGeo = new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.007,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    });
    const capBrim = new THREE.Mesh(brimGeo, helmetMat);
    capBrim.rotation.x = Math.PI / 2 - 0.05;
    capBrim.position.set(0, 0.04, -0.072);
    capBrim.castShadow = true;
    headGroup.add(capBrim);

    const capLogoTex = createCapLogoTexture(
      rider.helmetColor === '#151922' ? '#38bdf8' : '#f59e0b'
    );
    createdTextures.push(capLogoTex);
    const capBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.062, 0.046),
      new THREE.MeshStandardMaterial({
        map: capLogoTex,
        transparent: true,
        roughness: 0.7,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    capBadge.rotation.y = Math.PI;
    capBadge.rotation.x = 0.24;
    capBadge.position.set(0, 0.068, -0.1);
    headGroup.add(capBadge);

    const shadeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.093, 0.093, 0.022, 16, 1, true, Math.PI * 0.77, Math.PI * 0.46),
      visorMat
    );
    shadeLens.position.set(0, 0.012, -0.008);
    headGroup.add(shadeLens);
  } else {
    const shellScaleZ = rider.helmetStyle === 'aero' ? 1.28 : 1.18;

    const epsLiner = new THREE.Mesh(
      new THREE.SphereGeometry(0.097, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.57),
      carbonMat
    );
    epsLiner.position.set(0, 0.023, 0.006);
    epsLiner.rotation.x = -0.1;
    epsLiner.scale.set(0.955, 0.92, shellScaleZ * 0.985);
    headGroup.add(epsLiner);

    const shellGeo = new THREE.SphereGeometry(0.104, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.57);
    const sPos = shellGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sy = sPos.getY(i);
      const sz = sPos.getZ(i);
      if (sy > 0.028) {
        const absX = Math.abs(sx);
        const ventBand1 = Math.exp(-Math.pow((absX - 0.026) / 0.01, 2));
        const ventBand2 = Math.exp(-Math.pow((absX - 0.058) / 0.009, 2));
        const groove = (ventBand1 + ventBand2) * 0.009;
        const rLen = Math.hypot(sx, sy, sz) || 1;
        const scaleR = (rLen - groove) / rLen;
        sPos.setXYZ(i, sx * scaleR, sy * scaleR, sz * scaleR);
      }
    }
    shellGeo.computeVertexNormals();
    const helmetShell = new THREE.Mesh(shellGeo, helmetMat);
    helmetShell.position.set(0, 0.024, 0.006);
    helmetShell.rotation.x = -0.1;
    helmetShell.scale.set(0.96, 0.94, shellScaleZ);
    helmetShell.castShadow = true;
    headGroup.add(helmetShell);

    const rearCradle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.072, 0.044, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9),
      carbonMat
    );
    rearCradle.position.set(0, -0.012, 0.022);
    headGroup.add(rearCradle);

    for (const side of [-1, 1] as const) {
      headGroup.add(
        makeTubeBetween(
          new THREE.Vector3(side * 0.084, 0.018, -0.01),
          new THREE.Vector3(side * 0.032, -0.078, -0.026),
          0.0042,
          carbonMat,
          false,
          5
        )
      );
    }

    if (rider.helmetStyle === 'enduro' || rider.helmetStyle === 'fullface') {
      const peakShape = new THREE.Shape();
      peakShape.moveTo(-0.082, 0);
      peakShape.quadraticCurveTo(-0.072, -0.084, 0, -0.098);
      peakShape.quadraticCurveTo(0.072, -0.084, 0.082, 0);
      peakShape.closePath();
      const peakMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(peakShape, {
          depth: 0.007,
          bevelEnabled: true,
          bevelThickness: 0.0025,
          bevelSize: 0.002,
          bevelSegments: 2,
        }),
        helmetMat
      );
      peakMesh.rotation.x = Math.PI / 2 + 0.14;
      peakMesh.position.set(0, 0.074, -0.072);
      peakMesh.castShadow = true;
      headGroup.add(peakMesh);
    }

    if (rider.helmetStyle === 'fullface') {
      const chinbar = new THREE.Mesh(
        new THREE.TorusGeometry(0.092, 0.019, 10, 20, Math.PI),
        helmetMat
      );
      chinbar.rotation.x = Math.PI / 2 + 0.18;
      chinbar.rotation.z = Math.PI;
      chinbar.position.set(0, -0.05, -0.026);
      chinbar.castShadow = true;
      headGroup.add(chinbar);

      const chinVent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.044, 10),
        carbonMat
      );
      chinVent.rotation.z = Math.PI / 2;
      chinVent.position.set(0, -0.048, -0.106);
      headGroup.add(chinVent);
    }

    const goggleGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(rider.visorColor),
      metalness: 0.45,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const goggleRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.094, 0.094, 0.036, 20, 1, true, Math.PI * 0.72, Math.PI * 0.56),
      carbonMat
    );
    goggleRim.position.set(0, 0.012, -0.008);
    headGroup.add(goggleRim);

    const goggleLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 0.028, 20, 1, true, Math.PI * 0.75, Math.PI * 0.5),
      goggleGlassMat
    );
    goggleLens.position.set(0, 0.012, -0.009);
    headGroup.add(goggleLens);

    const goggleStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.098, 0.01, 6, 24),
      visorMat
    );
    goggleStrap.rotation.x = Math.PI / 2 - 0.06;
    goggleStrap.scale.set(1.0, shellScaleZ * 0.96, 1);
    goggleStrap.position.set(0, 0.016, 0.006);
    headGroup.add(goggleStrap);
  }

  // Dummy compatibility groups for BicycleRig interface
  const riderTorso = new THREE.Group();
  const compatLeftThigh = new THREE.Group();
  const compatRightThigh = new THREE.Group();

  // Solve 2-bone leg IK in the YZ plane driving the SkinnedMesh leg bones smoothly
  const solveLegIK = (
    hipBone: THREE.Bone,
    kneeBone: THREE.Bone,
    ankleBone: THREE.Bone,
    pedalY: number,
    pedalZ: number
  ) => {
    const dy = pedalY - hipY;
    const dz = pedalZ - hipZ;
    const rawDist = Math.hypot(dy, dz);
    const maxReach = (thighLen + shinLen) * 0.985;
    const minReach = Math.abs(thighLen - shinLen) + 0.04;
    const d = Math.max(minReach, Math.min(maxReach, rawDist));

    const baseAngle = Math.atan2(-dz, -dy);
    const cosThigh = Math.max(
      -1,
      Math.min(1, (thighLen * thighLen + d * d - shinLen * shinLen) / (2 * thighLen * d))
    );
    const alpha = Math.acos(cosThigh);
    const thighPitch = baseAngle + alpha;

    const cosKnee = Math.max(
      -1,
      Math.min(1, (thighLen * thighLen + shinLen * shinLen - d * d) / (2 * thighLen * shinLen))
    );
    const interiorKnee = Math.acos(cosKnee);
    const shinRelPitch = -(Math.PI - interiorKnee);

    hipBone.rotation.x = thighPitch;
    kneeBone.rotation.x = shinRelPitch;
    ankleBone.rotation.x = -(thighPitch + shinRelPitch) * 0.9;
  };

  // Pre-allocated animation math objects (zero GC in render loop)
  const _animEuler = new THREE.Euler();
  const _animQuat = new THREE.Quaternion();

  // ===========================================================================
  // FLOATING OVERHEAD GREEN / RED DIRECTIONAL GUIDANCE ARROW
  // ===========================================================================
  const guidanceArrowPivot = new THREE.Group();
  guidanceArrowPivot.position.set(0, 2.24 + yLift, 0);
  guidanceArrowPivot.visible = false;
  root.add(guidanceArrowPivot);

  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.15,
  });

  const arrowShaft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.075, 0.34), arrowMat);
  arrowShaft.position.set(0, 0, 0.14);
  guidanceArrowPivot.add(arrowShaft);

  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.38, 4), arrowMat);
  arrowHead.rotation.x = -Math.PI / 2;
  arrowHead.rotation.y = Math.PI / 4;
  arrowHead.scale.set(1.1, 1.1, 0.55);
  arrowHead.position.set(0, 0, -0.18);
  guidanceArrowPivot.add(arrowHead);

  // Glowing shockwave ring shown during Wide Elbow powerup
  const wideElbowRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wideElbowRing = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.35, 32), wideElbowRingMat);
  wideElbowRing.rotation.x = -Math.PI / 2;
  wideElbowRing.position.y = 0.72 + yLift;
  wideElbowRing.visible = false;
  tiltGroup.add(wideElbowRing);

  return {
    root,
    tiltGroup,
    frontAssembly,
    frontWheel,
    rearWheel,
    crankGroup,
    riderTorso,
    leftThigh: compatLeftThigh,
    rightThigh: compatRightThigh,
    headlight,
    headlightBeam,
    firstPersonAnchor,
    updateAnimation: ({
      wheelSpinAngle,
      crankAngle,
      steerAngle,
      leanAngle,
      driftYaw = 0,
      spin360Angle = 0,
      jumpHeight = 0,
      wideElbowActive = false,
      sprintFactor,
      isNightOrSunset,
      elbowStrikeSide = 0,
      elbowStrikeProgress = 0,
    }) => {
      frontWheel.rotation.x = -wheelSpinAngle;
      rearWheel.rotation.x = -wheelSpinAngle;
      frontAssembly.rotation.y = steerAngle;
      tiltGroup.position.y = jumpHeight;
      tiltGroup.rotation.y = driftYaw + spin360Angle;
      tiltGroup.rotation.z = leanAngle;
      crankGroup.rotation.x = -crankAngle;

      wideElbowRing.visible = wideElbowActive || (elbowStrikeSide !== 0 && elbowStrikeProgress > 0 && wideElbowActive);
      if (wideElbowActive) {
        const pulse = elbowStrikeSide !== 0 && elbowStrikeProgress > 0
          ? 1 + Math.sin(elbowStrikeProgress * Math.PI) * 2.1
          : 1 + Math.sin(wheelSpinAngle * 0.4) * 0.08;
        wideElbowRing.scale.setScalar(pulse);
        wideElbowRingMat.opacity = elbowStrikeSide !== 0 ? 0.72 : 0.34;
      }

      const lPedalY = bbPos.y - Math.cos(crankAngle) * crankRadius;
      const lPedalZ = bbPos.z + Math.sin(crankAngle) * crankRadius;
      const rPedalY = bbPos.y + Math.cos(crankAngle) * crankRadius;
      const rPedalZ = bbPos.z - Math.sin(crankAngle) * crankRadius;

      solveLegIK(bones[B_L_HIP], bones[B_L_KNEE], bones[B_L_ANKLE], lPedalY + 0.04, lPedalZ);
      solveLegIK(bones[B_R_HIP], bones[B_R_KNEE], bones[B_R_ANKLE], rPedalY + 0.04, rPedalZ);

      const jab =
        elbowStrikeSide !== 0 && elbowStrikeProgress > 0
          ? Math.sin(Math.min(1, Math.max(0, elbowStrikeProgress)) * Math.PI)
          : 0;
      const bob = Math.abs(Math.sin(crankAngle)) * 0.008;
      rootBone.position.y = torsoBaseY + bob;
      spineMidBone.rotation.x = -leanPitch * 0.55 - sprintFactor * 0.05;
      chestBone.rotation.x = -leanPitch * 0.45 - sprintFactor * 0.05;
      chestBone.rotation.z = -elbowStrikeSide * jab * 0.2;
      neckBone.rotation.x = leanPitch * 0.88 + sprintFactor * 0.09;

      for (const arm of armBindList) {
        if (arm.side === elbowStrikeSide && jab > 0.001) {
          _animEuler.set(jab * 0.26, -arm.side * jab * 0.38, arm.side * jab * 0.92);
          _animQuat.setFromEuler(_animEuler);
          arm.shoulderBone.quaternion.copy(_animQuat).multiply(arm.shoulderRestQuat);

          _animEuler.set(0, arm.side * jab * 0.45, -arm.side * jab * 0.68);
          _animQuat.setFromEuler(_animEuler);
          arm.elbowBone.quaternion.copy(_animQuat).multiply(arm.elbowRestQuat);
        } else {
          arm.shoulderBone.quaternion.copy(arm.shoulderRestQuat);
          arm.elbowBone.quaternion.copy(arm.elbowRestQuat);
        }
      }

      headlight.intensity = isNightOrSunset ? 4.2 : 0;
      headlightBeam.visible = isNightOrSunset;
    },
    updateGuidanceArrow: ({ visible, localYaw, isWrongWay, bobTime }) => {
      guidanceArrowPivot.visible = visible;
      if (!visible) return;
      guidanceArrowPivot.rotation.y = localYaw;
      guidanceArrowPivot.position.y = 2.26 + yLift + Math.sin(bobTime * 4.4) * 0.065;
      if (isWrongWay) {
        arrowMat.color.setHex(0xef4444);
        arrowMat.emissive.setHex(0xdc2626);
      } else {
        arrowMat.color.setHex(0x22c55e);
        arrowMat.emissive.setHex(0x16a34a);
      }
    },
    setRiderVisible: (visible: boolean) => {
      riderRoot.visible = visible;
    },
    setFirstPersonMode: (enabled: boolean) => {
      headGroup.visible = !enabled;
    },
    dispose: () => {
      bodySkeleton.dispose();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      createdTextures.forEach((tex) => tex.dispose());
    },
  };
}
