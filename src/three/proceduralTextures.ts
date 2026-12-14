import * as THREE from 'three';

export interface ProceduralTextureSet {
  terrainMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.DataTexture;
  asphaltMap: THREE.CanvasTexture;
  urbanAvenueMap: THREE.CanvasTexture;
  cyclewayMap: THREE.CanvasTexture;
  dirtMap: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  roofMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Fast integer bit-hash for crisp high-resolution seamless procedural textures
function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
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
    tileableValueNoise(u, v, 8, 1) * 0.40 +
    tileableValueNoise(u, v, 20, 2) * 0.28 +
    tileableValueNoise(u, v, 48, 3) * 0.20 +
    tileableValueNoise(u, v, 96, 4) * 0.12
  );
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

      // Balanced warm earth-mineral luminance so vertex colors render rich hillside grass & terracotta clay
      const base = 158 + h * 84 + (micro - 0.5) * 34;
      const idx = (y * size + x) * 4;
      tImg.data[idx] = Math.max(0, Math.min(255, Math.round(base * 1.03)));
      tImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base * 0.99)));
      tImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base * 0.91)));
      tImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);

  // Add realistic soil clods, mineral pebbles, and fine mountain grass blades
  for (let i = 0; i < 16000; i++) {
    const px = hash2(i, 1, 11) * size;
    const py = hash2(i, 2, 13) * size;
    const pick = hash2(i, 3, 17);
    tCtx.fillStyle =
      pick > 0.72
        ? 'rgba(228, 210, 184, 0.24)'
        : pick > 0.38
        ? 'rgba(96, 65, 44, 0.24)'
        : 'rgba(64, 78, 44, 0.22)';
    tCtx.fillRect(px, py, pick > 0.82 ? 2.5 : 1.5, pick > 0.5 ? 2 : 1.5);
  }

  const terrainMap = new THREE.CanvasTexture(terrainCanvas);
  terrainMap.wrapS = THREE.RepeatWrapping;
  terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(175, 175);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.anisotropy = maxAnisotropy;

  // Build crisp tangent-space normal map from heightField
  const normalData = new Uint8Array(size * size * 4);
  const strength = 7.2;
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
  terrainNormalMap.repeat.set(175, 175);
  terrainNormalMap.anisotropy = maxAnisotropy;
  terrainNormalMap.needsUpdate = true;

  // 2. Highway asphalt road texture (Panamericana & service roads)
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rCtx = roadCanvas.getContext('2d')!;
  rCtx.fillStyle = '#383e47';
  rCtx.fillRect(0, 0, 256, 256);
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

  // 2b. Urbanismo Felipe Acosta Concrete Boulevard + Red Side Bike/Walk Strip (matching real photos)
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
  // Subtle concrete slab joints
  aCtx.fillStyle = 'rgba(72, 78, 86, 0.22)';
  aCtx.fillRect(0, 126, 256, 3);
  aCtx.fillRect(0, 253, 256, 3);
  // Red painted side lane / sidewalk curb strip seen along Urbanismo Felipe Acosta
  aCtx.fillStyle = '#b44139';
  aCtx.fillRect(212, 0, 36, 256);
  aCtx.fillStyle = '#facc15';
  aCtx.fillRect(209, 0, 3, 256);
  // White curb & center dashed line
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

  // 3b. High-resolution packed terracotta-ochre earth trail texture (512x512)
  const dirtCanvas = document.createElement('canvas');
  dirtCanvas.width = 512;
  dirtCanvas.height = 512;
  const dCtx = dirtCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const v = y / 512;
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const n = fbmTileable(u, v);
      const micro = tileableValueNoise(u, v, 80, 9);
      const rutL = Math.exp(-Math.pow((u - 0.33) * 11, 2));
      const rutR = Math.exp(-Math.pow((u - 0.67) * 11, 2));
      const rutShade = 1 - (rutL + rutR) * 0.14;
      const edgeHighlight = Math.exp(-Math.pow(Math.min(u, 1 - u) * 14, 2)) * 18;
      const lum = (126 + n * 48 + (micro - 0.5) * 26) * rutShade + edgeHighlight;
      const idx = (y * 512 + x) * 4;
      dImg.data[idx] = Math.max(0, Math.min(255, Math.round(lum * 1.12)));
      dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(lum * 0.74)));
      dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(lum * 0.51)));
      dImg.data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  for (let i = 0; i < 11000; i++) {
    const x = hash2(i, 1, 51) * 512;
    const y = hash2(i, 2, 52) * 512;
    const tone = hash2(i, 3, 53);
    dCtx.fillStyle =
      tone > 0.76
        ? 'rgba(205, 168, 130, 0.34)'
        : tone > 0.36
        ? 'rgba(112, 68, 44, 0.3)'
        : 'rgba(84, 52, 34, 0.28)';
    dCtx.fillRect(x, y, tone > 0.85 ? 2.5 : 1.5, 1.5);
  }

  const dirtMap = new THREE.CanvasTexture(dirtCanvas);
  dirtMap.wrapS = THREE.ClampToEdgeWrapping;
  dirtMap.wrapT = THREE.RepeatWrapping;
  dirtMap.colorSpace = THREE.SRGBColorSpace;
  dirtMap.anisotropy = maxAnisotropy;

  // 4. Photoreal Urbanismo Felipe Acosta multi-story concrete apartment facade texture
  const facadeCanvas = document.createElement('canvas');
  facadeCanvas.width = 256;
  facadeCanvas.height = 256;
  const fCtx = facadeCanvas.getContext('2d')!;
  fCtx.fillStyle = '#ece9e1';
  fCtx.fillRect(0, 0, 256, 256);
  // Subtle stucco grain & vertical weathering streaks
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
    // Concrete floor slab line
    fCtx.fillStyle = 'rgba(95, 92, 85, 0.24)';
    fCtx.fillRect(0, r * cellH, 256, 3);

    for (let c = 0; c < cols; c++) {
      const wx = c * cellW;
      const wy = r * cellH;
      if (c === 2) {
        // Recessed vertical concrete stairwell/vent shaft column
        fCtx.fillStyle = '#535862';
        fCtx.fillRect(wx + 6, wy + 4, cellW - 12, cellH - 6);
        fCtx.fillStyle = '#31363f';
        fCtx.fillRect(wx + 11, wy + 12, cellW - 22, cellH - 22);
      } else {
        // Window recess + sill + dark interior glass
        fCtx.fillStyle = '#8b8f94';
        fCtx.fillRect(wx + 5, wy + 14, cellW - 10, cellH - 24);
        fCtx.fillStyle = '#26303d';
        fCtx.fillRect(wx + 7, wy + 16, cellW - 14, cellH - 29);
        // Subtle sky reflection + aluminum mullion bar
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

  // 4b. Weathered olive-moss concrete roof slab texture (matching foreground roofs in image_db2657ee.png)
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
    urbanAvenueMap,
    cyclewayMap,
    dirtMap,
    buildingFacadeMap,
    roofMap,
    contactShadowMap,
    dispose: () => {
      terrainMap.dispose();
      terrainNormalMap.dispose();
      asphaltMap.dispose();
      urbanAvenueMap.dispose();
      cyclewayMap.dispose();
      dirtMap.dispose();
      buildingFacadeMap.dispose();
      roofMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
