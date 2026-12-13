import * as THREE from 'three';
import type { CityWorldData, Point2D } from '../types/city';
import { sampleGroundHeight } from '../world/terrainMath';

export const CORRIDOR_HALF_WIDTH = 5.2;

function minDistanceToPolyline(x: number, z: number, pts: Point2D[]): number {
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

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);

  // Diagonal amber/crimson racing chevrons
  ctx.fillStyle = '#f59e0b';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 24, 0);
    ctx.lineTo(x + 48, 64);
    ctx.lineTo(x + 24, 64);
    ctx.closePath();
    ctx.fill();
  }

  // Dark border top & bottom
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillRect(0, 57, 256, 7);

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

  // Resample circuit centerline evenly every ~7.5m for crisp barrier spacing
  const resampled: Point2D[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < 0.5) continue;
    const steps = Math.max(1, Math.round(dist / 7.5));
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

  for (const side of [-1, 1]) {
    let prevPost: PostTransform | null = null;

    for (let i = 0; i < resampled.length; i++) {
      const curr = resampled[i];
      const prev = i > 0 ? resampled[i - 1] : curr;
      const next = i < resampled.length - 1 ? resampled[i + 1] : curr;
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;

      const nx = -dz / len;
      const nz = dx / len;

      const px = curr.x + nx * CORRIDOR_HALF_WIDTH * side;
      const pz = curr.z + nz * CORRIDOR_HALF_WIDTH * side;

      // Never place a barrier post inside another switchback leg of the track
      const distToTrack = minDistanceToPolyline(px, pz, path);
      if (distToTrack < CORRIDOR_HALF_WIDTH - 0.95) {
        prevPost = null;
        continue;
      }

      const py = sampleGroundHeight(city.elevation, px, pz);
      const currPost: PostTransform = { x: px, y: py, z: pz };
      posts.push(currPost);

      if (prevPost) {
        const segDx = currPost.x - prevPost.x;
        const segDy = currPost.y - prevPost.y;
        const segDz = currPost.z - prevPost.z;
        const segHoriz = Math.hypot(segDx, segDz);
        const segLen = Math.hypot(segDx, segDy, segDz);

        if (segLen > 1.5 && segLen < 12.5) {
          const yaw = Math.atan2(segDx, segDz);
          const pitch = -Math.atan2(segDy, segHoriz);
          rails.push({
            mx: (prevPost.x + currPost.x) * 0.5,
            my: (prevPost.y + currPost.y) * 0.5 + 0.72,
            mz: (prevPost.z + currPost.z) * 0.5,
            yaw,
            pitch,
            length: segLen + 0.12,
          });
        }
      }
      prevPost = currPost;
    }
  }

  const objects: THREE.Object3D[] = [];

  if (posts.length > 0) {
    const postGeo = new THREE.CylinderGeometry(0.08, 0.095, 1.35, 8);
    postGeo.translate(0, 0.52, 0); // embed base 0.15m into terrain
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.72,
      roughness: 0.35,
    });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, posts.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    posts.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
    });
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    objects.push(postInst);
  }

  if (rails.length > 0) {
    const railGeo = new THREE.BoxGeometry(0.09, 0.42, 1.0);
    const bannerTex = createBarrierBannerTexture(maxAnisotropy);
    const railMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.5,
      metalness: 0.15,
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
