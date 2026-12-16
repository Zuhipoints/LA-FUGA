import * as THREE from 'three';
import type { CityWorldData, Point2D } from '../types/city';
import { CORRIDOR_HALF_WIDTH } from './routeBarriers';
import { sampleBenchTerrainHeight, sampleGroundHeight } from '../world/terrainMath';

type WarningKind = 'curve' | 'downhill' | 'uphill' | 'rocky' | 'jump';

function minDistanceToNonAdjacent(
  x: number,
  z: number,
  pts: Point2D[],
  skipIdx: number,
  skipRadius: number
): number {
  let minSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    if (Math.abs(i - skipIdx) <= skipRadius) continue;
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

function createWarningSignTexture(
  kind: WarningKind,
  subLabel: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  // Reflective amber-yellow road sign plate with dark border (orange-gold tint for jumps)
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 320);

  ctx.fillStyle = kind === 'jump' ? '#fb923c' : '#facc15';
  ctx.fillRect(10, 10, 236, 210);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, 220, 194);

  // Draw crisp hazard graphic centered at (128, 115)
  ctx.save();
  ctx.translate(128, 115);
  ctx.strokeStyle = '#111827';
  ctx.fillStyle = '#111827';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'jump') {
    // Launch kicker + pit gap + landing slope + airborne arc arrow
    ctx.beginPath();
    ctx.moveTo(-84, 58);
    ctx.lineTo(-18, 58);
    ctx.lineTo(-18, 8);
    ctx.quadraticCurveTo(-48, 34, -84, 58);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(22, 58);
    ctx.lineTo(84, 58);
    ctx.lineTo(22, 22);
    ctx.closePath();
    ctx.fill();

    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-48, -2);
    ctx.quadraticCurveTo(0, -68, 54, -8);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(64, 4);
    ctx.lineTo(36, -6);
    ctx.lineTo(54, -26);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'curve') {
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(-42, 58);
    ctx.lineTo(-42, 0);
    ctx.quadraticCurveTo(-42, -46, 26, -46);
    ctx.stroke();

    // Arrowhead
    ctx.beginPath();
    ctx.moveTo(54, -46);
    ctx.lineTo(14, -74);
    ctx.lineTo(14, -18);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'downhill' || kind === 'uphill') {
    const isDown = kind === 'downhill';
    // Slope wedge
    ctx.beginPath();
    if (isDown) {
      ctx.moveTo(-70, 56);
      ctx.lineTo(70, 56);
      ctx.lineTo(-70, -14);
    } else {
      ctx.moveTo(-70, 56);
      ctx.lineTo(70, 56);
      ctx.lineTo(70, -14);
    }
    ctx.closePath();
    ctx.fill();

    // Bike silhouette & slope arrow
    ctx.lineWidth = 10;
    ctx.beginPath();
    if (isDown) {
      ctx.moveTo(-48, -42);
      ctx.lineTo(48, 8);
    } else {
      ctx.moveTo(-48, 8);
      ctx.lineTo(48, -42);
    }
    ctx.stroke();

    ctx.beginPath();
    if (isDown) {
      ctx.moveTo(62, 15);
      ctx.lineTo(30, 16);
      ctx.lineTo(43, -9);
    } else {
      ctx.moveTo(62, -49);
      ctx.lineTo(30, -48);
      ctx.lineTo(43, -23);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    // Rocky trail / loose stones hazard
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-64, 58);
    ctx.lineTo(64, 58);
    ctx.stroke();

    // Jagged rocks
    const rocks = [
      { x: -34, y: 26, r: 22 },
      { x: 10, y: 30, r: 26 },
      { x: 42, y: 36, r: 16 },
      { x: -12, y: -14, r: 14 },
      { x: 24, y: -26, r: 12 },
    ];
    for (const rk of rocks) {
      ctx.beginPath();
      ctx.arc(rk.x, rk.y, rk.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Bottom title band
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(10, 224, 236, 86);
  ctx.fillStyle = kind === 'jump' ? '#fb923c' : '#facc15';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const title =
    kind === 'jump'
      ? 'SALTO ELEVADO'
      : kind === 'curve'
      ? 'CURVA CERRADA'
      : kind === 'downhill'
      ? 'BAJADA FUERTE'
      : kind === 'uphill'
      ? 'SUBIDA FUERTE'
      : 'CAMINO ROCOSO';
  ctx.fillText(title, 128, 254);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText(subLabel, 128, 287);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createUrbanBillboardTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  badgeText: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 224;
  const ctx = canvas.getContext('2d')!;

  // Clean architectural signboard backdrop
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 224);

  // Outer light border
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 208);

  // Top color accent strip
  ctx.fillStyle = accentHex;
  ctx.fillRect(12, 12, 488, 44);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 26, 35);

  // Main title
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 118);

  // Subtitle
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 21px sans-serif';
  ctx.fillText(subtitle, 256, 168);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildWarningPost(
  x: number,
  y: number,
  z: number,
  yaw: number,
  tex: THREE.CanvasTexture,
  poleMat: THREE.Material,
  backMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y - 0.15, z);
  g.rotation.y = yaw;

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.35, 6), poleMat);
  pole.position.y = 1.175;

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 1.08, 0.06),
    [
      backMat,
      backMat,
      backMat,
      backMat,
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 }),
      backMat,
    ]
  );
  board.position.set(0, 2.02, 0.03);
  board.castShadow = true;

  g.add(pole, board);
  return g;
}

function buildPlaceBillboard(
  x: number,
  y: number,
  z: number,
  yaw: number,
  tex: THREE.CanvasTexture,
  poleMat: THREE.Material,
  frameMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y - 0.2, z);
  g.rotation.y = yaw;

  const legGeo = new THREE.CylinderGeometry(0.09, 0.11, 3.6, 8);
  const leftLeg = new THREE.Mesh(legGeo, poleMat);
  leftLeg.position.set(-1.5, 1.8, 0);
  const rightLeg = new THREE.Mesh(legGeo, poleMat);
  rightLeg.position.set(1.5, 1.8, 0);

  const faceMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.42,
    metalness: 0.08,
  });

  const panel = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.66, 0.12), [
    frameMat,
    frameMat,
    frameMat,
    frameMat,
    faceMat,
    faceMat,
  ]);
  panel.position.set(0, 2.9, 0);
  panel.castShadow = true;
  panel.receiveShadow = true;

  g.add(leftLeg, rightLeg, panel);
  return g;
}

export function buildTrailAndUrbanSigns(
  city: CityWorldData,
  maxAnisotropy: number
): { objects: THREE.Object3D[]; textures: THREE.CanvasTexture[] } {
  const objects: THREE.Object3D[] = [];
  const textures: THREE.CanvasTexture[] = [];

  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.72,
    roughness: 0.35,
  });
  const backMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.4,
    roughness: 0.65,
  });

  const texCache = new Map<string, THREE.CanvasTexture>();
  const getWarningTex = (kind: WarningKind, sub: string) => {
    const key = `${kind}:${sub}`;
    let t = texCache.get(key);
    if (!t) {
      t = createWarningSignTexture(kind, sub, maxAnisotropy);
      texCache.set(key, t);
      textures.push(t);
    }
    return t;
  };

  // 1. Roadside Warning Signs along the Cycling Circuit
  const path = city.circuitPath;
  if (path && path.length >= 6) {
    const placedWarningCoords: Point2D[] = [];
    const rockyIndices = new Set([9, 21, 34]);

    const tooCloseToWarning = (wx: number, wz: number) =>
      placedWarningCoords.some((p) => Math.hypot(p.x - wx, p.z - wz) < 28);

    for (let i = 1; i < path.length - 2; i++) {
      const prev = path[i - 1];
      const curr = path[i];
      const next = path[i + 1];

      const v1x = curr.x - prev.x;
      const v1z = curr.z - prev.z;
      const len1 = Math.hypot(v1x, v1z);
      const v2x = next.x - curr.x;
      const v2z = next.z - curr.z;
      const len2 = Math.hypot(v2x, v2z);
      if (len1 < 8 || len2 < 8) continue;

      const u1x = v1x / len1;
      const u1z = v1z / len1;
      const u2x = v2x / len2;
      const u2z = v2z / len2;

      const dot = Math.max(-1, Math.min(1, u1x * u2x + u1z * u2z));
      const turnDeg = (Math.acos(dot) * 180) / Math.PI;

      // Height slope along leg i -> i+1
      const hCurr = sampleGroundHeight(city.elevation, curr.x, curr.z);
      const hNext = sampleGroundHeight(city.elevation, next.x, next.z);
      const gradePct = ((hNext - hCurr) / len2) * 100;

      let chosen: { kind: WarningKind; sub: string; anchorDistBack: number } | null = null;
      if (rockyIndices.has(i)) {
        chosen = { kind: 'rocky', sub: 'PRECAUCIÓN TIERRA', anchorDistBack: Math.min(18, len1 * 0.45) };
      } else if (turnDeg >= 42) {
        chosen = {
          kind: 'curve',
          sub: turnDeg > 95 ? 'HORQUILLA 180°' : 'REDUCE VELOCIDAD',
          anchorDistBack: Math.min(20, len1 * 0.45),
        };
      } else if (gradePct <= -7.0) {
        chosen = {
          kind: 'downhill',
          sub: `PENDIENTE ${Math.round(Math.abs(gradePct))}%`,
          anchorDistBack: Math.min(14, len1 * 0.35),
        };
      } else if (gradePct >= 7.0) {
        chosen = {
          kind: 'uphill',
          sub: `ASCENSO ${Math.round(gradePct)}%`,
          anchorDistBack: Math.min(14, len1 * 0.35),
        };
      }

      if (!chosen) continue;

      // Place sign ahead of curve on approach leg (curr - u1 * anchorDistBack)
      const ax = curr.x - u1x * chosen.anchorDistBack;
      const az = curr.z - u1z * chosen.anchorDistBack;
      // Right-hand side normal of travel direction (-u1z, u1x)
      const rx = -u1z;
      const rz = u1x;

      let sx = ax + rx * (CORRIDOR_HALF_WIDTH + 0.55);
      let sz = az + rz * (CORRIDOR_HALF_WIDTH + 0.55);

      if (minDistanceToNonAdjacent(sx, sz, path, i, 3) < CORRIDOR_HALF_WIDTH + 0.4) {
        sx = ax - rx * (CORRIDOR_HALF_WIDTH + 0.55);
        sz = az - rz * (CORRIDOR_HALF_WIDTH + 0.55);
        if (minDistanceToNonAdjacent(sx, sz, path, i, 3) < CORRIDOR_HALF_WIDTH + 0.4) {
          continue;
        }
      }

      if (tooCloseToWarning(sx, sz)) continue;
      placedWarningCoords.push({ x: sx, z: sz });

      const sy = sampleBenchTerrainHeight(city.elevation, city.roads, sx, sz);
      // Face approaching cyclist (-u1 direction) angled slightly toward track center
      const faceYaw = Math.atan2(-u1x, -u1z);
      const tex = getWarningTex(chosen.kind, chosen.sub);
      objects.push(buildWarningPost(sx, sy, sz, faceYaw, tex, poleMat, backMat));
    }

    // 2. Visible rocky gravel/boulder clusters beside the 3 rocky trail sectors
    const stonePositions: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }> = [];
    for (const idx of rockyIndices) {
      const a = path[idx];
      const b = path[idx + 1];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;

      for (let s = 0; s < 16; s++) {
        const t = 0.1 + (s / 16) * 0.78;
        const side = s % 2 === 0 ? 1 : -1;
        const jitter = Math.abs(Math.sin(idx * 3.7 + s * 2.1));
        const offset = 2.75 + jitter * 1.65;
        const px = a.x + dx * t + nx * offset * side;
        const pz = a.z + dz * t + nz * offset * side;
        const py = sampleBenchTerrainHeight(city.elevation, city.roads, px, pz);
        stonePositions.push({
          x: px,
          y: py + 0.04,
          z: pz,
          sx: 0.28 + jitter * 0.36,
          sy: 0.16 + ((jitter * 2.3) % 1) * 0.22,
          sz: 0.28 + ((jitter * 5.1) % 1) * 0.35,
          yaw: jitter * Math.PI * 2,
        });
      }
    }

    if (stonePositions.length > 0) {
      const stoneGeo = new THREE.DodecahedronGeometry(0.65, 0);
      const stoneMat = new THREE.MeshStandardMaterial({
        color: 0x78716c,
        roughness: 0.92,
        metalness: 0.05,
      });
      const stoneInst = new THREE.InstancedMesh(stoneGeo, stoneMat, stonePositions.length);
      stoneInst.receiveShadow = true;
      const dummy = new THREE.Object3D();
      stonePositions.forEach((st, idx) => {
        dummy.position.set(st.x, st.y, st.z);
        dummy.rotation.set(0.2, st.yaw, 0.15);
        dummy.scale.set(st.sx, st.sy, st.sz);
        dummy.updateMatrix();
        stoneInst.setMatrixAt(idx, dummy.matrix);
      });
      stoneInst.instanceMatrix.needsUpdate = true;
      stoneInst.computeBoundingSphere();
      objects.push(stoneInst);
    }
  }

  // 2b. Dedicated Jump Warning Signs ("SALTO ELEVADO · VELOCIDAD") placed ~16m before every GapJumpZone ramp
  if (city.jumpZones && city.jumpZones.length > 0) {
    const jumpTex = getWarningTex('jump', '¡TOMA VELOCIDAD!');
    for (const jmp of city.jumpZones) {
      const fx = -Math.sin(jmp.heading);
      const fz = -Math.cos(jmp.heading);
      const rx = Math.cos(jmp.heading);
      const rz = -Math.sin(jmp.heading);
      const distBack = jmp.gapLength * 0.5 + jmp.rampLength + 10.5;
      const sx = jmp.x - fx * distBack + rx * (CORRIDOR_HALF_WIDTH + 0.35);
      const sz = jmp.z - fz * distBack + rz * (CORRIDOR_HALF_WIDTH + 0.35);
      const sy = sampleBenchTerrainHeight(city.elevation, city.roads, sx, sz);
      const faceYaw = Math.atan2(-fx, -fz);
      objects.push(buildWarningPost(sx, sy, sz, faceYaw, jumpTex, poleMat, backMat));
    }
  }

  // 3. Community & Urbanismo Place Signs along the Upper Avenue, Buildings & Cycling Track
  const placeSigns: Array<{
    x: number;
    z: number;
    yaw: number;
    title: string;
    subtitle: string;
    accent: string;
    badge: string;
  }> = [
    {
      x: -350,
      z: -134,
      yaw: 0.55,
      title: 'LA FUGA',
      subtitle: 'BIKE PARK · CIRCUITO 3.4 KM',
      accent: '#f59e0b',
      badge: 'SECTOR OESTE · PANAMERICANA',
    },
    {
      x: -246,
      z: -42,
      yaw: 0.18,
      title: 'URBANISMO FELIPE ACOSTA',
      subtitle: 'CONJUNTO RESIDENCIAL Y TERRAZAS',
      accent: '#38bdf8',
      badge: 'MIRANDA · VÍA PRINCIPAL',
    },
    {
      x: -170,
      z: -36,
      yaw: 0.14,
      title: 'MIRADOR FELIPE ACOSTA',
      subtitle: 'ZONA PANORÁMICA · ALTITUD 1.150 M',
      accent: '#f59e0b',
      badge: 'MIRADOR DE MONTAÑA',
    },
    {
      x: -98,
      z: -24,
      yaw: -0.18,
      title: 'URBANISMO FELIPE ACOSTA',
      subtitle: 'BLOQUES RESIDENCIALES · AV. ACOSTA',
      accent: '#38bdf8',
      badge: 'URBANISMO CARLEZ',
    },
    {
      x: 82,
      z: -8,
      yaw: -0.45,
      title: 'COMUNA TURÍSTICA',
      subtitle: 'FELIPE ACOSTA · PLAZA Y REDOMA',
      accent: '#10b981',
      badge: 'ZONA COMUNAL Y TURISMO',
    },
    {
      x: 136,
      z: -16,
      yaw: -0.68,
      title: 'LA FUGA · PISTA CICLISTA',
      subtitle: 'ENTRADA CIRCUITO DE MONTAÑA',
      accent: '#f59e0b',
      badge: 'RUTA DE CICLISMO',
    },
    {
      x: 215,
      z: -84,
      yaw: -0.52,
      title: 'TERRAZA D · FELIPE ACOSTA',
      subtitle: 'SECTOR ESTE · TORRES VERDES',
      accent: '#34d399',
      badge: 'URBANISMO SECTOR ESTE',
    },
  ];

  for (const ps of placeSigns) {
    if (path && path.length >= 2 && minDistanceToNonAdjacent(ps.x, ps.z, path, -999, 0) < CORRIDOR_HALF_WIDTH + 1.5) {
      continue;
    }
    const tex = createUrbanBillboardTexture(
      ps.title,
      ps.subtitle,
      ps.accent,
      ps.badge,
      maxAnisotropy
    );
    textures.push(tex);
    const py = sampleBenchTerrainHeight(city.elevation, city.roads, ps.x, ps.z);
    objects.push(buildPlaceBillboard(ps.x, py, ps.z, ps.yaw, tex, poleMat, backMat));
  }

  return { objects, textures };
}
