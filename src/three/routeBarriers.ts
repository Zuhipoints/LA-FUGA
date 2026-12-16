import * as THREE from 'three';
import type { CityWorldData, Point2D } from '../types/city';
import { evalGapJumpOffset, sampleRideSurfaceHeight } from '../world/terrainMath';

export const CORRIDOR_HALF_WIDTH = 4.3;

function minDistanceToCircuitOutsideWindow(
  x: number,
  z: number,
  pts: Point2D[],
  currentIdx: number,
  skipRadius: number
): number {
  let minSq = Infinity;
  const lastIdx = pts.length - 1;
  for (let i = 0; i < lastIdx; i++) {
    if (Math.abs(i - currentIdx) <= skipRadius) continue;
    // Also handle closed loop wraparound near start/end
    if (
      (currentIdx < skipRadius && i > lastIdx - skipRadius) ||
      (currentIdx > lastIdx - skipRadius && i < skipRadius)
    ) {
      continue;
    }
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

function minDistanceToEntireCircuit(x: number, z: number, pts: Point2D[]): number {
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

function createBarrierBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 64);

  // Diagonal dark charcoal/black hazard stripes like real MTB trail tape
  ctx.fillStyle = '#18181b';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x + 44, 64);
    ctx.lineTo(x + 22, 64);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle fabric crease highlight along top/bottom edge
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, 0, 256, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(0, 60, 256, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildRouteBarriers(
  city: CityWorldData,
  maxAnisotropy: number
): THREE.Object3D[] {
  const path = city.circuitPath;
  if (!path || path.length < 2) return [];

  // Resample circuit centerline evenly every ~4.8m for smooth continuous barrier coverage around every turn
  const resampled: Point2D[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < 0.5) continue;
    const steps = Math.max(1, Math.round(dist / 4.8));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      resampled.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  resampled.push(path[path.length - 1]);

  interface PostTransform {
    x: number;
    y: number;
    z: number;
  }
  interface RailTransform {
    mx: number;
    my: number;
    mz: number;
    yaw: number;
    pitch: number;
    length: number;
  }

  const posts: PostTransform[] = [];
  const rails: RailTransform[] = [];
  const safeMinDistFromPath = CORRIDOR_HALF_WIDTH - 0.45;

  for (const side of [-1, 1]) {
    let prevPost: PostTransform | null = null;

    for (let i = 0; i < resampled.length; i++) {
      const curr = resampled[i];
      const prev = i > 0 ? resampled[i - 1] : curr;
      const next = i < resampled.length - 1 ? resampled[i + 1] : curr;

      // Miter normal across incoming & outgoing segments keeps width clean at sharp hairpins
      const ax = curr.x - prev.x;
      const az = curr.z - prev.z;
      const aLen = Math.hypot(ax, az);
      const bx = next.x - curr.x;
      const bz = next.z - curr.z;
      const bLen = Math.hypot(bx, bz);

      let nx = 0;
      let nz = 0;
      if (aLen > 0.1 && bLen > 0.1) {
        const nax = -az / aLen;
        const naz = ax / aLen;
        const nbx = -bz / bLen;
        const nbz = bx / bLen;
        const mx = nax + nbx;
        const mz = naz + nbz;
        const mLen = Math.hypot(mx, mz) || 1;
        const ux = mx / mLen;
        const uz = mz / mLen;
        const cosHalf = Math.max(0.58, ux * nbx + uz * nbz);
        const miterScale = Math.min(1.45, 1 / cosHalf);
        nx = ux * miterScale;
        nz = uz * miterScale;
      } else {
        const dx = next.x - prev.x;
        const dz = next.z - prev.z;
        const len = Math.hypot(dx, dz) || 1;
        nx = -dz / len;
        nz = dx / len;
      }

      const px = curr.x + nx * CORRIDOR_HALF_WIDTH * side;
      const pz = curr.z + nz * CORRIDOR_HALF_WIDTH * side;

      // Never place a barrier post inside the active riding width of ANY segment, adjacent leg, or gap pit void
      const distAny = minDistanceToEntireCircuit(px, pz, resampled);
      const distOther = minDistanceToCircuitOutsideWindow(px, pz, resampled, i, 5);
      const pitHit = evalGapJumpOffset(city.jumpZones, px, pz, false);
      if (distAny < safeMinDistFromPath || distOther < CORRIDOR_HALF_WIDTH + 0.1 || pitHit.inPitVoid) {
        prevPost = null;
        continue;
      }

      const py = sampleRideSurfaceHeight(city.elevation, city.roads, px, pz);
      const currPost: PostTransform = { x: px, y: py, z: pz };
      posts.push(currPost);

      if (prevPost) {
        const segDx = currPost.x - prevPost.x;
        const segDy = currPost.y - prevPost.y;
        const segDz = currPost.z - prevPost.z;
        const segHoriz = Math.hypot(segDx, segDz);
        const segLen = Math.hypot(segDx, segDy, segDz);
        const mx = (prevPost.x + currPost.x) * 0.5;
        const mz = (prevPost.z + currPost.z) * 0.5;

        if (
          segLen > 0.8 &&
          segLen < 14.0 &&
          minDistanceToEntireCircuit(mx, mz, resampled) >= safeMinDistFromPath - 0.5
        ) {
          const yaw = Math.atan2(segDx, segDz);
          const pitch = -Math.atan2(segDy, segHoriz);
          rails.push({
            mx,
            my: (prevPost.y + currPost.y) * 0.5 + 0.88,
            mz,
            yaw,
            pitch,
            length: segLen + 0.08,
          });
        }
      }
      prevPost = currPost;
    }
  }

  const objects: THREE.Object3D[] = [];

  if (posts.length > 0) {
    // Weathered wooden trail stakes with natural slight lean variation
    const postGeo = new THREE.CylinderGeometry(0.058, 0.072, 1.32, 7);
    postGeo.translate(0, 0.52, 0);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x6b4d35,
      metalness: 0.02,
      roughness: 0.92,
    });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, posts.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    posts.forEach((p, idx) => {
      const lean = Math.sin(p.x * 0.9 + p.z * 0.7) * 0.045;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(lean, (idx * 0.8) % (Math.PI * 2), -lean * 0.6);
      dummy.scale.set(1, 0.94 + ((idx * 7) % 10) * 0.014, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
    });
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    objects.push(postInst);
  }

  if (rails.length > 0) {
    // Taut MTB race hazard tape strung neatly between wooden stakes
    const railGeo = new THREE.BoxGeometry(0.024, 0.145, 1.0);
    const bannerTex = createBarrierBannerTexture(maxAnisotropy);
    const railMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.58,
      metalness: 0.05,
    });

    const railInst = new THREE.InstancedMesh(railGeo, railMat, rails.length);
    railInst.castShadow = true;
    railInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
    rails.forEach((r, idx) => {
      dummy.position.set(r.mx, r.my, r.mz);
      dummy.rotation.set(r.pitch, r.yaw, 0);
      dummy.scale.set(1, 1, r.length);
      dummy.updateMatrix();
      railInst.setMatrixAt(idx, dummy.matrix);
    });
    railInst.instanceMatrix.needsUpdate = true;
    railInst.computeBoundingSphere();
    objects.push(railInst);
  }

  return objects;
}
