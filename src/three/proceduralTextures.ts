import * as THREE from 'three';

export interface ProceduralTextureSet {
  terrainMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.DataTexture;
  asphaltMap: THREE.CanvasTexture;
  cyclewayMap: THREE.CanvasTexture;
  dirtMap: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Deterministic pseudo-random helper for seamless tileable procedural terrain grain
function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % freq) + freq) % freq;
  const y0 = ((iy % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbmTileable(u: number, v: number): number {
  return (
    tileableValueNoise(u, v, 6, 1) * 0.45 +
    tileableValueNoise(u, v, 14, 2) * 0.3 +
    tileableValueNoise(u, v, 32, 3) * 0.17 +
    tileableValueNoise(u, v, 64, 4) * 0.08
  );
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. High-detail seamless organic terrain albedo & tangent-space normal map (512x512)
  const size = 512;
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = size;
  terrainCanvas.height = size;
  const tCtx = terrainCanvas.getContext('2d')!;
  const tImg = tCtx.createImageData(size, size);
  const heightField = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbmTileable(u, v);
      const micro = tileableValueNoise(u, v, 96, 7);
      const h = n * 0.78 + micro * 0.22;
      heightField[y * size + x] = h;

      // Neutral-warm stone/foliage luminance base so vertex colors tint richly without washing out
      const base = 165 + h * 78 + (micro - 0.5) * 26;
      const idx = (y * size + x) * 4;
      tImg.data[idx] = Math.max(0, Math.min(255, Math.round(base * 1.01)));
      tImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base * 1.02)));
      tImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base * 0.94)));
      tImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);

  // Add subtle grass blade & pebble flecks on top
  for (let i = 0; i < 6500; i++) {
    const px = hash2(i, 1, 11) * size;
    const py = hash2(i, 2, 13) * size;
    const bright = hash2(i, 3, 17);
    tCtx.fillStyle =
      bright > 0.55
        ? 'rgba(245, 248, 232, 0.22)'
        : bright > 0.25
        ? 'rgba(72, 84, 62, 0.24)'
        : 'rgba(128, 98, 74, 0.22)';
    tCtx.fillRect(px, py, 2, bright > 0.6 ? 3 : 2);
  }

  const terrainMap = new THREE.CanvasTexture(terrainCanvas);
  terrainMap.wrapS = THREE.RepeatWrapping;
  terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(54, 54);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.anisotropy = maxAnisotropy;

  // Build tangent-space normal map from heightField (linear NoColorSpace)
  const normalData = new Uint8Array(size * size * 4);
  const strength = 5.8;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const hL = heightField[y * size + xm];
      const hR = heightField[y * size + xp];
      const hD = heightField[ym * size + x];
      const hU = heightField[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }
  const terrainNormalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  terrainNormalMap.wrapS = THREE.RepeatWrapping;
  terrainNormalMap.wrapT = THREE.RepeatWrapping;
  terrainNormalMap.repeat.set(54, 54);
  terrainNormalMap.anisotropy = maxAnisotropy;
  terrainNormalMap.needsUpdate = true;

  // 2. Asphalt road texture with crisp white edge lines & dashed center line
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rCtx = roadCanvas.getContext('2d')!;
  rCtx.fillStyle = '#2d323b';
  rCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 36 + Math.floor(Math.random() * 26);
    rCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    rCtx.fillRect(x, y, 2, 2);
  }
  rCtx.fillStyle = '#cbd5e1';
  rCtx.fillRect(10, 0, 5, 256);
  rCtx.fillRect(241, 0, 5, 256);
  rCtx.fillStyle = '#f8fafc';
  rCtx.fillRect(125, 16, 6, 92);
  rCtx.fillRect(125, 144, 6, 92);

  const asphaltMap = new THREE.CanvasTexture(roadCanvas);
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.anisotropy = maxAnisotropy;

  // 3. Cycleway green lane texture
  const cycleCanvas = document.createElement('canvas');
  cycleCanvas.width = 256;
  cycleCanvas.height = 256;
  const cCtx = cycleCanvas.getContext('2d')!;
  cCtx.fillStyle = '#1f6f54';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    cCtx.fillStyle = Math.random() > 0.5 ? '#237b5d' : '#1b634b';
    cCtx.fillRect(x, y, 2, 2);
  }
  cCtx.fillStyle = '#ecfdf5';
  cCtx.fillRect(12, 0, 6, 256);
  cCtx.fillRect(238, 0, 6, 256);
  cCtx.fillStyle = 'rgba(236, 253, 245, 0.85)';
  cCtx.fillRect(125, 24, 6, 80);
  cCtx.fillRect(125, 152, 6, 80);

  const cyclewayMap = new THREE.CanvasTexture(cycleCanvas);
  cyclewayMap.wrapS = THREE.ClampToEdgeWrapping;
  cyclewayMap.wrapT = THREE.RepeatWrapping;
  cyclewayMap.colorSpace = THREE.SRGBColorSpace;
  cyclewayMap.anisotropy = maxAnisotropy;

  // 3b. Packed earth / mountain-bike terrace trail texture with pebbles & tire tracks
  const dirtCanvas = document.createElement('canvas');
  dirtCanvas.width = 256;
  dirtCanvas.height = 256;
  const dCtx = dirtCanvas.getContext('2d')!;
  dCtx.fillStyle = '#8b6d50';
  dCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const tone = Math.random();
    dCtx.fillStyle =
      tone > 0.72 ? '#a68768' : tone > 0.36 ? '#7b6046' : tone > 0.14 ? '#695039' : '#b7a087';
    dCtx.fillRect(x, y, tone > 0.86 ? 3 : 2, 2);
  }
  // Subtle tire track wear lines & shoulder grit down the bench trail
  dCtx.fillStyle = 'rgba(62, 45, 30, 0.28)';
  dCtx.fillRect(76, 0, 20, 256);
  dCtx.fillRect(160, 0, 20, 256);
  dCtx.fillStyle = 'rgba(206, 182, 152, 0.32)';
  dCtx.fillRect(6, 0, 10, 256);
  dCtx.fillRect(240, 0, 10, 256);

  const dirtMap = new THREE.CanvasTexture(dirtCanvas);
  dirtMap.wrapS = THREE.ClampToEdgeWrapping;
  dirtMap.wrapT = THREE.RepeatWrapping;
  dirtMap.colorSpace = THREE.SRGBColorSpace;
  dirtMap.anisotropy = maxAnisotropy;

  // 4. Architectural building window facade texture
  const facadeCanvas = document.createElement('canvas');
  facadeCanvas.width = 256;
  facadeCanvas.height = 256;
  const fCtx = facadeCanvas.getContext('2d')!;
  fCtx.fillStyle = '#e5e7eb';
  fCtx.fillRect(0, 0, 256, 256);
  const cols = 8;
  const rows = 8;
  const cellW = 256 / cols;
  const cellH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = ((r * 7 + c * 13) % 11) < 3;
      fCtx.fillStyle = lit ? '#fde68a' : '#475569';
      fCtx.fillRect(c * cellW + 5, r * cellH + 6, cellW - 10, cellH - 12);
      fCtx.fillStyle = 'rgba(255,255,255,0.16)';
      fCtx.fillRect(c * cellW + 5, r * cellH + 6, (cellW - 10) * 0.45, cellH - 12);
    }
  }
  const buildingFacadeMap = new THREE.CanvasTexture(facadeCanvas);
  buildingFacadeMap.wrapS = THREE.RepeatWrapping;
  buildingFacadeMap.wrapT = THREE.RepeatWrapping;
  buildingFacadeMap.colorSpace = THREE.SRGBColorSpace;
  buildingFacadeMap.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow for bicycle grounding
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  return {
    terrainMap,
    terrainNormalMap,
    asphaltMap,
    cyclewayMap,
    dirtMap,
    buildingFacadeMap,
    contactShadowMap,
    dispose: () => {
      terrainMap.dispose();
      terrainNormalMap.dispose();
      asphaltMap.dispose();
      cyclewayMap.dispose();
      dirtMap.dispose();
      buildingFacadeMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
