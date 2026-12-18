import * as THREE from 'three';

export interface ProceduralTextureSet {
  terrainMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.DataTexture;
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.DataTexture;
  urbanAvenueMap: THREE.CanvasTexture;
  cyclewayMap: THREE.CanvasTexture;
  dirtMap: THREE.CanvasTexture;
  dirtNormalMap: THREE.DataTexture;
  dirtRoughnessMap: THREE.DataTexture;
  dustPuffMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockNormalMap: THREE.DataTexture;
  grassTuftMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  pineNeedleMap: THREE.CanvasTexture;
  leafCanopyMap: THREE.CanvasTexture;
  leafClusterMap: THREE.CanvasTexture;
  pineFrondMap: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  roofMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Fast integer bit-hash for crisp high-resolution seamless procedural textures
function hash2(x: number, y: number, seed: number): number {
  let h =
    (Math.imul(x | 0, 374761393) +
      Math.imul(y | 0, 668265263) +
      Math.imul(seed | 0, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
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
    tileableValueNoise(u, v, 8, 1) * 0.4 +
    tileableValueNoise(u, v, 20, 2) * 0.28 +
    tileableValueNoise(u, v, 48, 3) * 0.2 +
    tileableValueNoise(u, v, 96, 4) * 0.12
  );
}

function buildNormalFromHeightField(
  heightField: Float32Array,
  size: number,
  strength: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping
): THREE.DataTexture {
  const normalData = new Uint8Array(size * size * 4);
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
  const tex = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  tex.wrapS = wrapS;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. High-detail seamless earth/soil & chaparral terrain texture + crisp normal map (768x768)
  const size = 768;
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
      const micro = tileableValueNoise(u, v, 140, 7);
      const grit = hash2(x, y, 19);
      const h = n * 0.68 + micro * 0.24 + grit * 0.08;
      heightField[y * size + x] = h;

      const base = 158 + h * 84 + (micro - 0.5) * 34;
      const idx = (y * size + x) * 4;
      tImg.data[idx] = Math.max(0, Math.min(255, Math.round(base * 1.03)));
      tImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base * 0.99)));
      tImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base * 0.91)));
      tImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);

  for (let i = 0; i < 18000; i++) {
    const px = hash2(i, 1, 11) * size;
    const py = hash2(i, 2, 13) * size;
    const pick = hash2(i, 3, 17);
    tCtx.fillStyle =
      pick > 0.72
        ? 'rgba(228, 210, 184, 0.26)'
        : pick > 0.38
        ? 'rgba(96, 65, 44, 0.25)'
        : 'rgba(64, 78, 44, 0.24)';
    tCtx.fillRect(px, py, pick > 0.82 ? 2.5 : 1.5, pick > 0.5 ? 2 : 1.5);
  }

  const terrainMap = new THREE.CanvasTexture(terrainCanvas);
  terrainMap.wrapS = THREE.RepeatWrapping;
  terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(175, 175);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.anisotropy = maxAnisotropy;

  const terrainNormalMap = buildNormalFromHeightField(heightField, size, 7.8, maxAnisotropy, 175, 175);

  // 2. Highway asphalt road texture + normal map
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rCtx = roadCanvas.getContext('2d')!;
  rCtx.fillStyle = '#383e47';
  rCtx.fillRect(0, 0, 256, 256);
  const asphaltHeight = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      asphaltHeight[y * 256 + x] = hash2(x, y, 25) * 0.55 + tileableValueNoise(x / 256, y / 256, 48, 27) * 0.45;
    }
  }
  for (let i = 0; i < 4200; i++) {
    const x = hash2(i, 4, 21) * 256;
    const y = hash2(i, 5, 22) * 256;
    const v = 46 + Math.floor(hash2(i, 6, 23) * 28);
    rCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    rCtx.fillRect(x, y, 2, 2);
  }
  rCtx.fillStyle = '#d1d5db';
  rCtx.fillRect(10, 0, 5, 256);
  rCtx.fillRect(241, 0, 5, 256);
  rCtx.fillStyle = '#eab308';
  rCtx.fillRect(123, 0, 4, 256);
  rCtx.fillRect(130, 0, 4, 256);

  const asphaltMap = new THREE.CanvasTexture(roadCanvas);
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.anisotropy = maxAnisotropy;

  const asphaltNormalMap = buildNormalFromHeightField(
    asphaltHeight,
    256,
    4.5,
    maxAnisotropy,
    1,
    1,
    THREE.ClampToEdgeWrapping
  );

  // 2b. Urbanismo Felipe Acosta Concrete Boulevard + Red Side Bike/Walk Strip
  const aveCanvas = document.createElement('canvas');
  aveCanvas.width = 256;
  aveCanvas.height = 256;
  const aCtx = aveCanvas.getContext('2d')!;
  aCtx.fillStyle = '#a8aeb5';
  aCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3800; i++) {
    const x = hash2(i, 1, 31) * 256;
    const y = hash2(i, 2, 32) * 256;
    const v = 148 + Math.floor(hash2(i, 3, 33) * 34);
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 3})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  aCtx.fillStyle = 'rgba(72, 78, 86, 0.22)';
  aCtx.fillRect(0, 126, 256, 3);
  aCtx.fillRect(0, 253, 256, 3);
  aCtx.fillStyle = '#b44139';
  aCtx.fillRect(212, 0, 36, 256);
  aCtx.fillStyle = '#facc15';
  aCtx.fillRect(209, 0, 3, 256);
  aCtx.fillStyle = '#e2e8f0';
  aCtx.fillRect(8, 0, 5, 256);
  aCtx.fillRect(108, 16, 5, 86);
  aCtx.fillRect(108, 144, 5, 86);

  const urbanAvenueMap = new THREE.CanvasTexture(aveCanvas);
  urbanAvenueMap.wrapS = THREE.ClampToEdgeWrapping;
  urbanAvenueMap.wrapT = THREE.RepeatWrapping;
  urbanAvenueMap.colorSpace = THREE.SRGBColorSpace;
  urbanAvenueMap.anisotropy = maxAnisotropy;

  // 3. Cycleway green lane texture
  const cycleCanvas = document.createElement('canvas');
  cycleCanvas.width = 256;
  cycleCanvas.height = 256;
  const cCtx = cycleCanvas.getContext('2d')!;
  cCtx.fillStyle = '#1f6f54';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = hash2(i, 1, 41) * 256;
    const y = hash2(i, 2, 42) * 256;
    cCtx.fillStyle = hash2(i, 3, 43) > 0.5 ? '#237b5d' : '#1b634b';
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

  // 3b. Photoreal Packed Mountain Dirt Trail Texture + Feathered Alpha Verge + Normal/Roughness (768x768)
  const dirtSize = 768;
  const dirtCanvas = document.createElement('canvas');
  dirtCanvas.width = dirtSize;
  dirtCanvas.height = dirtSize;
  const dCtx = dirtCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(dirtSize, dirtSize);
  const dirtHeight = new Float32Array(dirtSize * dirtSize);
  const dirtRoughData = new Uint8Array(dirtSize * dirtSize * 4);

  for (let y = 0; y < dirtSize; y++) {
    const v = y / dirtSize;
    // Wavy organic outer border noise along the trail length so road never shows a straight polygon edge
    const edgeNoiseL =
      tileableValueNoise(0.21, v, 10, 71) * 0.065 +
      tileableValueNoise(0.43, v, 28, 72) * 0.032;
    const edgeNoiseR =
      tileableValueNoise(0.79, v, 10, 73) * 0.065 +
      tileableValueNoise(0.57, v, 28, 74) * 0.032;

    for (let x = 0; x < dirtSize; x++) {
      const u = x / dirtSize;
      const n = fbmTileable(u, v);
      const streak = tileableValueNoise(u * 2.4, v * 0.55, 26, 15);
      const micro = tileableValueNoise(u, v, 110, 9);
      const pebble = hash2(x, y, 59);

      // Twin compacted MTB tire ruts + subtle center ridge + wide dusty shoulders
      const rutWobble = Math.sin(v * Math.PI * 4) * 0.014;
      const rutL = Math.exp(-Math.pow((u - (0.37 + rutWobble)) * 12.5, 2));
      const rutR = Math.exp(-Math.pow((u - (0.63 - rutWobble * 0.8)) * 12.5, 2));
      const rutCenter = Math.exp(-Math.pow((u - 0.5) * 18, 2)) * 0.28;
      const rutDepth = Math.min(1, rutL + rutR + rutCenter);
      const shoulderMask = Math.exp(-Math.pow(Math.max(0, Math.abs(u - 0.5) - 0.22) * 7.5, 2));

      // Washboard braking ripples inside ruts + granular gravel height
      const washboard = Math.sin(v * Math.PI * 36 + u * 5) * 0.042 * rutDepth;
      const h =
        0.55 +
        n * 0.3 +
        micro * 0.2 +
        pebble * 0.09 -
        rutDepth * 0.34 +
        (1 - shoulderMask) * 0.14 +
        washboard;
      dirtHeight[y * dirtSize + x] = h;

      // Natural earthy mountain circuit palette: dusty warm taupe-brown earth, deeper compacted ruts, lighter sandy dust verges
      const outerDry = Math.min(1, Math.max(0, (Math.abs(u - 0.5) - 0.2) * 3.8));
      const lum =
        (124 + n * 38 + (streak - 0.5) * 18 + (micro - 0.5) * 28) * (1 - rutDepth * 0.24) +
        outerDry * 18;

      const idx = (y * dirtSize + x) * 4;
      dImg.data[idx] = Math.max(0, Math.min(255, Math.round(lum * 1.09)));
      dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(lum * 0.91)));
      dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(lum * 0.72)));

      // Smooth organic alpha feathering along outer 22% borders so trail blends seamlessly into hillside grass
      const distFromEdgeL = u - edgeNoiseL;
      const distFromEdgeR = 1 - u - edgeNoiseR;
      const edgeFadeDist = Math.min(distFromEdgeL, distFromEdgeR);
      const tAlpha = Math.max(0, Math.min(1, (edgeFadeDist - 0.015) / 0.165));
      const smoothAlpha = tAlpha * tAlpha * (3 - 2 * tAlpha);
      dImg.data[idx + 3] = Math.round(smoothAlpha * 255);

      // Roughness: compacted tire tracks ~0.78, loose dusty edges ~0.97
      const rVal = Math.round(Math.max(175, Math.min(250, 238 - rutDepth * 44 + micro * 16)));
      dirtRoughData[idx] = rVal;
      dirtRoughData[idx + 1] = rVal;
      dirtRoughData[idx + 2] = rVal;
      dirtRoughData[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  // Scatter trail pebbles, mineral grit & dry twigs while preserving the wavy feathered border alpha
  dCtx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 20000; i++) {
    const x = hash2(i, 1, 51) * dirtSize;
    const y = hash2(i, 2, 52) * dirtSize;
    const tone = hash2(i, 3, 53);
    const sz = tone > 0.92 ? 3.4 : tone > 0.72 ? 2.2 : 1.4;
    dCtx.fillStyle =
      tone > 0.84
        ? 'rgba(208, 190, 164, 0.42)'
        : tone > 0.46
        ? 'rgba(104, 82, 60, 0.36)'
        : 'rgba(68, 52, 38, 0.34)';
    dCtx.beginPath();
    dCtx.ellipse(x, y, sz, sz * 0.78, tone * 3.1, 0, Math.PI * 2);
    dCtx.fill();

    if (tone > 0.85) {
      const ix = Math.min(dirtSize - 1, Math.max(0, Math.floor(x)));
      const iy = Math.min(dirtSize - 1, Math.max(0, Math.floor(y)));
      dirtHeight[iy * dirtSize + ix] += 0.24;
    }
  }
  dCtx.globalCompositeOperation = 'source-over';

  const dirtMap = new THREE.CanvasTexture(dirtCanvas);
  dirtMap.wrapS = THREE.ClampToEdgeWrapping;
  dirtMap.wrapT = THREE.RepeatWrapping;
  dirtMap.colorSpace = THREE.SRGBColorSpace;
  dirtMap.anisotropy = maxAnisotropy;

  const dirtNormalMap = buildNormalFromHeightField(
    dirtHeight,
    dirtSize,
    9.2,
    maxAnisotropy,
    1,
    1,
    THREE.ClampToEdgeWrapping
  );

  const dirtRoughnessMap = new THREE.DataTexture(dirtRoughData, dirtSize, dirtSize, THREE.RGBAFormat);
  dirtRoughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  dirtRoughnessMap.wrapT = THREE.RepeatWrapping;
  dirtRoughnessMap.anisotropy = maxAnisotropy;
  dirtRoughnessMap.needsUpdate = true;

  // 3b-ii. Soft volumetric trail dust puff texture (128x128)
  const puffCanvas = document.createElement('canvas');
  puffCanvas.width = 128;
  puffCanvas.height = 128;
  const pfCtx = puffCanvas.getContext('2d')!;
  const pfImg = pfCtx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    const dy = (y - 64) / 64;
    for (let x = 0; x < 128; x++) {
      const dx = (x - 64) / 64;
      const r = Math.hypot(dx, dy);
      const wisp = tileableValueNoise(x / 128, y / 128, 6, 88) * 0.34;
      const radial = Math.max(0, 1 - (r + wisp * 0.55));
      const soft = radial * radial * (3 - 2 * radial);
      const idx = (y * 128 + x) * 4;
      pfImg.data[idx] = 232;
      pfImg.data[idx + 1] = 214;
      pfImg.data[idx + 2] = 188;
      pfImg.data[idx + 3] = Math.round(soft * 215);
    }
  }
  pfCtx.putImageData(pfImg, 0, 0);
  const dustPuffMap = new THREE.CanvasTexture(puffCanvas);
  dustPuffMap.colorSpace = THREE.SRGBColorSpace;

  // 3b-iii. Granite & Sandstone Mountain Rock Albedo + Normal Map (256x256)
  const rockSize = 256;
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = rockSize;
  rockCanvas.height = rockSize;
  const rkCtx = rockCanvas.getContext('2d')!;
  const rkImg = rkCtx.createImageData(rockSize, rockSize);
  const rockHeight = new Float32Array(rockSize * rockSize);
  for (let y = 0; y < rockSize; y++) {
    const v = y / rockSize;
    for (let x = 0; x < rockSize; x++) {
      const u = x / rockSize;
      const coarse = tileableValueNoise(u, v, 8, 141);
      const med = tileableValueNoise(u, v, 24, 142);
      const grain = hash2(x, y, 143);
      const crack = Math.abs(tileableValueNoise(u, v, 12, 144) - 0.5) < 0.035 ? -0.25 : 0;
      const h = coarse * 0.52 + med * 0.32 + grain * 0.16 + crack;
      rockHeight[y * rockSize + x] = h;
      const base = 132 + h * 76 + (grain - 0.5) * 26;
      const idx = (y * rockSize + x) * 4;
      rkImg.data[idx] = Math.max(0, Math.min(255, Math.round(base * 1.02)));
      rkImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base * 0.99)));
      rkImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base * 0.94)));
      rkImg.data[idx + 3] = 255;
    }
  }
  rkCtx.putImageData(rkImg, 0, 0);
  const rockMap = new THREE.CanvasTexture(rockCanvas);
  rockMap.wrapS = THREE.RepeatWrapping;
  rockMap.wrapT = THREE.RepeatWrapping;
  rockMap.colorSpace = THREE.SRGBColorSpace;
  rockMap.anisotropy = maxAnisotropy;

  const rockNormalMap = buildNormalFromHeightField(
    rockHeight,
    rockSize,
    7.2,
    maxAnisotropy
  );

  // 3c. Track-Edge Wild Grass & Weed Tuft Alpha Texture (256x256)
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 256;
  grassCanvas.height = 256;
  const gCtx = grassCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  for (let b = 0; b < 44; b++) {
    const t = hash2(b, 1, 91);
    const startX = 24 + t * 208;
    const h = 115 + hash2(b, 2, 92) * 120;
    const lean = (hash2(b, 3, 93) - 0.5) * 76;
    const baseW = 5 + hash2(b, 4, 94) * 5;
    const bladeGrad = gCtx.createLinearGradient(startX, 256, startX + lean, 256 - h);
    const isDry = hash2(b, 5, 95) > 0.58;
    bladeGrad.addColorStop(0, isDry ? '#4f552e' : '#324b24');
    bladeGrad.addColorStop(0.55, isDry ? '#8b8347' : '#5e7a36');
    bladeGrad.addColorStop(1, isDry ? '#c7b269' : '#8da34e');
    gCtx.fillStyle = bladeGrad;
    gCtx.beginPath();
    gCtx.moveTo(startX - baseW, 256);
    gCtx.quadraticCurveTo(startX + lean * 0.45 - baseW * 0.35, 256 - h * 0.55, startX + lean, 256 - h);
    gCtx.quadraticCurveTo(startX + lean * 0.45 + baseW * 0.35, 256 - h * 0.55, startX + baseW, 256);
    gCtx.closePath();
    gCtx.fill();
  }
  const grassTuftMap = new THREE.CanvasTexture(grassCanvas);
  grassTuftMap.colorSpace = THREE.SRGBColorSpace;
  grassTuftMap.anisotropy = maxAnisotropy;

  // 3d. Organic Furrowed Mountain Tree Bark Texture (256x256)
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 256;
  barkCanvas.height = 256;
  const bCtx = barkCanvas.getContext('2d')!;
  bCtx.fillStyle = '#4e3a2b';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 950; i++) {
    const x = hash2(i, 1, 101) * 256;
    const y = hash2(i, 2, 102) * 256;
    const h = 20 + hash2(i, 3, 103) * 48;
    const tone = hash2(i, 4, 104);
    bCtx.fillStyle =
      tone > 0.72
        ? 'rgba(132, 106, 82, 0.44)'
        : tone > 0.34
        ? 'rgba(54, 38, 26, 0.56)'
        : 'rgba(26, 18, 12, 0.64)';
    bCtx.fillRect(x, y, 2.5 + tone * 4.5, h);
  }
  const barkMap = new THREE.CanvasTexture(barkCanvas);
  barkMap.wrapS = THREE.RepeatWrapping;
  barkMap.wrapT = THREE.RepeatWrapping;
  barkMap.colorSpace = THREE.SRGBColorSpace;
  barkMap.anisotropy = maxAnisotropy;

  // 3e. Layered Pine Needle & Leaf Canopy Textures (256x256)
  const pineCanvas = document.createElement('canvas');
  pineCanvas.width = 256;
  pineCanvas.height = 256;
  const pCtx = pineCanvas.getContext('2d')!;
  pCtx.fillStyle = '#2d4726';
  pCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = hash2(i, 1, 111) * 256;
    const y = hash2(i, 2, 112) * 256;
    const ang = (hash2(i, 3, 113) - 0.5) * 1.4;
    const len = 8 + hash2(i, 4, 114) * 12;
    const tone = hash2(i, 5, 115);
    pCtx.strokeStyle =
      tone > 0.72
        ? 'rgba(134, 166, 92, 0.62)'
        : tone > 0.35
        ? 'rgba(72, 108, 56, 0.65)'
        : 'rgba(26, 46, 24, 0.68)';
    pCtx.lineWidth = 2.2;
    pCtx.beginPath();
    pCtx.moveTo(x, y);
    pCtx.lineTo(x + Math.sin(ang) * len, y + Math.cos(ang) * len);
    pCtx.stroke();
  }
  const pineNeedleMap = new THREE.CanvasTexture(pineCanvas);
  pineNeedleMap.wrapS = THREE.RepeatWrapping;
  pineNeedleMap.wrapT = THREE.RepeatWrapping;
  pineNeedleMap.colorSpace = THREE.SRGBColorSpace;
  pineNeedleMap.anisotropy = maxAnisotropy;

  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = 256;
  leafCanvas.height = 256;
  const lCtx = leafCanvas.getContext('2d')!;
  lCtx.fillStyle = '#4f6d37';
  lCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = hash2(i, 1, 121) * 256;
    const y = hash2(i, 2, 122) * 256;
    const rx = 4 + hash2(i, 3, 123) * 6;
    const ry = 2.5 + hash2(i, 4, 124) * 4;
    const tone = hash2(i, 5, 125);
    lCtx.fillStyle =
      tone > 0.72
        ? 'rgba(154, 178, 92, 0.52)'
        : tone > 0.36
        ? 'rgba(92, 122, 58, 0.56)'
        : 'rgba(38, 60, 28, 0.58)';
    lCtx.beginPath();
    lCtx.ellipse(x, y, rx, ry, tone * Math.PI, 0, Math.PI * 2);
    lCtx.fill();
  }
  const leafCanopyMap = new THREE.CanvasTexture(leafCanvas);
  leafCanopyMap.wrapS = THREE.RepeatWrapping;
  leafCanopyMap.wrapT = THREE.RepeatWrapping;
  leafCanopyMap.colorSpace = THREE.SRGBColorSpace;
  leafCanopyMap.anisotropy = maxAnisotropy;

  // 3e-ii. Crisp Alpha-Cutout Broadleaf Twig Cluster Texture for URP-style Tree Cards (256x256)
  const clusterCanvas = document.createElement('canvas');
  clusterCanvas.width = 256;
  clusterCanvas.height = 256;
  const clCtx = clusterCanvas.getContext('2d')!;
  clCtx.clearRect(0, 0, 256, 256);

  // Inner woody branching twigs
  clCtx.strokeStyle = '#4e3b28';
  clCtx.lineCap = 'round';
  clCtx.lineWidth = 4;
  clCtx.beginPath();
  clCtx.moveTo(128, 232);
  clCtx.quadraticCurveTo(126, 158, 128, 86);
  clCtx.stroke();
  for (let t = 0; t < 6; t++) {
    const ang = -Math.PI * 0.85 + (t / 5) * Math.PI * 0.7;
    const startY = 178 - (t % 3) * 28;
    clCtx.lineWidth = 2.6;
    clCtx.beginPath();
    clCtx.moveTo(128, startY);
    clCtx.lineTo(128 + Math.cos(ang) * 74, startY + Math.sin(ang) * 68);
    clCtx.stroke();
  }

  // Paint 120 crisp pointed serrated leaves with sunlit gradient + light midrib veins and airy sky gaps
  for (let i = 0; i < 120; i++) {
    const ring = Math.sqrt(hash2(i, 1, 211));
    const theta = hash2(i, 2, 212) * Math.PI * 2;
    const rad = 14 + ring * 94;
    const lx = 128 + Math.cos(theta) * rad;
    const ly = 126 + Math.sin(theta) * rad * 0.92;
    const leafLen = 18 + hash2(i, 3, 213) * 18;
    const leafWid = leafLen * (0.42 + hash2(i, 4, 214) * 0.16);
    const leafAngle = theta + (hash2(i, 5, 215) - 0.5) * 0.85;
    const tone = hash2(i, 6, 216);

    clCtx.save();
    clCtx.translate(lx, ly);
    clCtx.rotate(leafAngle);

    const grad = clCtx.createLinearGradient(-leafLen * 0.4, 0, leafLen * 0.7, 0);
    if (tone > 0.68) {
      grad.addColorStop(0, '#6a8e36');
      grad.addColorStop(1, '#a9c75a');
    } else if (tone > 0.3) {
      grad.addColorStop(0, '#446b28');
      grad.addColorStop(1, '#7ca342');
    } else {
      grad.addColorStop(0, '#2a4a1b');
      grad.addColorStop(1, '#527c2f');
    }

    clCtx.fillStyle = grad;
    clCtx.beginPath();
    clCtx.moveTo(-leafLen * 0.35, 0);
    clCtx.quadraticCurveTo(leafLen * 0.12, -leafWid, leafLen * 0.72, 0);
    clCtx.quadraticCurveTo(leafLen * 0.12, leafWid, -leafLen * 0.35, 0);
    clCtx.closePath();
    clCtx.fill();

    // Fine sunlit leaf spine
    clCtx.strokeStyle = 'rgba(218, 236, 152, 0.32)';
    clCtx.lineWidth = 1;
    clCtx.beginPath();
    clCtx.moveTo(-leafLen * 0.28, 0);
    clCtx.lineTo(leafLen * 0.56, 0);
    clCtx.stroke();

    clCtx.restore();
  }
  const leafClusterMap = new THREE.CanvasTexture(clusterCanvas);
  leafClusterMap.colorSpace = THREE.SRGBColorSpace;
  leafClusterMap.anisotropy = maxAnisotropy;

  // 3e-iii. Crisp Alpha-Cutout Conifer Pine Frond Bough Texture (256x256)
  const frondCanvas = document.createElement('canvas');
  frondCanvas.width = 256;
  frondCanvas.height = 256;
  const frCtx = frondCanvas.getContext('2d')!;
  frCtx.clearRect(0, 0, 256, 256);

  // Main woody pine bough spine from bottom-center (128, 248) to tip (128, 18)
  frCtx.strokeStyle = '#4c3826';
  frCtx.lineWidth = 5;
  frCtx.lineCap = 'round';
  frCtx.beginPath();
  frCtx.moveTo(128, 248);
  frCtx.lineTo(128, 22);
  frCtx.stroke();

  // Side sub-branches & dense layered pine needle sprays tapering to a point
  for (let row = 0; row < 16; row++) {
    const t = row / 15; // 0 at base -> 1 at tip
    const yBase = 236 - t * 204;
    const span = (1 - t * 0.84) * 102;
    for (const side of [-1, 1]) {
      const subLen = span * (0.85 + hash2(row, side + 2, 231) * 0.25);
      const endX = 128 + side * subLen;
      const endY = yBase - subLen * 0.34;
      frCtx.strokeStyle = '#463322';
      frCtx.lineWidth = Math.max(1.4, (1 - t) * 3.2);
      frCtx.beginPath();
      frCtx.moveTo(128, yBase);
      frCtx.lineTo(endX, endY);
      frCtx.stroke();

      const needleCount = Math.max(12, Math.round(subLen * 0.48));
      for (let k = 0; k < needleCount; k++) {
        const u = k / needleCount;
        const bx = 128 + (endX - 128) * u;
        const by = yBase + (endY - yBase) * u;
        const fan = (hash2(row * 31 + k, side + 4, 233) - 0.5) * 1.45;
        const nLen = 11 + hash2(row * 17 + k, 7, 234) * 16;
        const tone = hash2(row * 23 + k, 9, 235);
        const dirAng = Math.atan2(endX - 128, -(endY - yBase)) + fan;

        frCtx.strokeStyle =
          tone > 0.72
            ? '#7fa34f'
            : tone > 0.34
            ? '#476e33'
            : '#223e21';
        frCtx.lineWidth = 1.9;
        frCtx.beginPath();
        frCtx.moveTo(bx, by);
        frCtx.lineTo(bx + Math.sin(dirAng) * nLen, by - Math.cos(dirAng) * nLen);
        frCtx.stroke();
      }
    }
  }
  // Tip crown needles
  for (let k = 0; k < 28; k++) {
    const ang = (hash2(k, 1, 241) - 0.5) * 1.1;
    const nLen = 12 + hash2(k, 2, 242) * 14;
    frCtx.strokeStyle = k % 3 === 0 ? '#85a953' : '#4a7236';
    frCtx.lineWidth = 1.9;
    frCtx.beginPath();
    frCtx.moveTo(128, 28);
    frCtx.lineTo(128 + Math.sin(ang) * nLen, 28 - Math.cos(ang) * nLen);
    frCtx.stroke();
  }
  const pineFrondMap = new THREE.CanvasTexture(frondCanvas);
  pineFrondMap.colorSpace = THREE.SRGBColorSpace;
  pineFrondMap.anisotropy = maxAnisotropy;

  // 4. Photoreal Urbanismo Felipe Acosta multi-story concrete apartment facade texture
  const facadeCanvas = document.createElement('canvas');
  facadeCanvas.width = 256;
  facadeCanvas.height = 256;
  const fCtx = facadeCanvas.getContext('2d')!;
  fCtx.fillStyle = '#ece9e1';
  fCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = hash2(i, 1, 61) * 256;
    const y = hash2(i, 2, 62) * 256;
    const d = 212 + Math.floor(hash2(i, 3, 63) * 32);
    fCtx.fillStyle = `rgb(${d},${d - 2},${d - 7})`;
    fCtx.fillRect(x, y, 2, 3);
  }
  const cols = 6;
  const rows = 4;
  const cellW = 256 / cols;
  const cellH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    fCtx.fillStyle = 'rgba(95, 92, 85, 0.24)';
    fCtx.fillRect(0, r * cellH, 256, 3);

    for (let c = 0; c < cols; c++) {
      const wx = c * cellW;
      const wy = r * cellH;
      if (c === 2) {
        fCtx.fillStyle = '#535862';
        fCtx.fillRect(wx + 6, wy + 4, cellW - 12, cellH - 6);
        fCtx.fillStyle = '#31363f';
        fCtx.fillRect(wx + 11, wy + 12, cellW - 22, cellH - 22);
      } else {
        fCtx.fillStyle = '#8b8f94';
        fCtx.fillRect(wx + 5, wy + 14, cellW - 10, cellH - 24);
        fCtx.fillStyle = '#26303d';
        fCtx.fillRect(wx + 7, wy + 16, cellW - 14, cellH - 29);
        fCtx.fillStyle = 'rgba(186, 214, 240, 0.22)';
        fCtx.fillRect(wx + 8, wy + 17, (cellW - 16) * 0.45, cellH - 31);
        fCtx.fillStyle = '#94a3b8';
        fCtx.fillRect(wx + cellW * 0.5 - 1, wy + 16, 2, cellH - 29);
      }
    }
  }
  const buildingFacadeMap = new THREE.CanvasTexture(facadeCanvas);
  buildingFacadeMap.wrapS = THREE.RepeatWrapping;
  buildingFacadeMap.wrapT = THREE.RepeatWrapping;
  buildingFacadeMap.colorSpace = THREE.SRGBColorSpace;
  buildingFacadeMap.anisotropy = maxAnisotropy;

  // 4b. Weathered olive-moss concrete roof slab texture
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = 256;
  roofCanvas.height = 256;
  const rfCtx = roofCanvas.getContext('2d')!;
  rfCtx.fillStyle = '#9b9e6e';
  rfCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = hash2(i, 1, 71) * 256;
    const y = hash2(i, 2, 72) * 256;
    const t = hash2(i, 3, 73);
    rfCtx.fillStyle = t > 0.65 ? '#878b5e' : t > 0.3 ? '#a8aa78' : '#6f734d';
    rfCtx.fillRect(x, y, 4, 4);
  }
  rfCtx.strokeStyle = 'rgba(65, 68, 48, 0.35)';
  rfCtx.lineWidth = 4;
  rfCtx.strokeRect(4, 4, 248, 248);

  const roofMap = new THREE.CanvasTexture(roofCanvas);
  roofMap.wrapS = THREE.RepeatWrapping;
  roofMap.wrapT = THREE.RepeatWrapping;
  roofMap.colorSpace = THREE.SRGBColorSpace;
  roofMap.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow for bicycle grounding
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  return {
    terrainMap,
    terrainNormalMap,
    asphaltMap,
    asphaltNormalMap,
    urbanAvenueMap,
    cyclewayMap,
    dirtMap,
    dirtNormalMap,
    dirtRoughnessMap,
    dustPuffMap,
    rockMap,
    rockNormalMap,
    grassTuftMap,
    barkMap,
    pineNeedleMap,
    leafCanopyMap,
    leafClusterMap,
    pineFrondMap,
    buildingFacadeMap,
    roofMap,
    contactShadowMap,
    dispose: () => {
      terrainMap.dispose();
      terrainNormalMap.dispose();
      asphaltMap.dispose();
      asphaltNormalMap.dispose();
      urbanAvenueMap.dispose();
      cyclewayMap.dispose();
      dirtMap.dispose();
      dirtNormalMap.dispose();
      dirtRoughnessMap.dispose();
      dustPuffMap.dispose();
      rockMap.dispose();
      rockNormalMap.dispose();
      grassTuftMap.dispose();
      barkMap.dispose();
      pineNeedleMap.dispose();
      leafCanopyMap.dispose();
      leafClusterMap.dispose();
      pineFrondMap.dispose();
      buildingFacadeMap.dispose();
      roofMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
