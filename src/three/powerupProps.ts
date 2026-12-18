import * as THREE from 'three';

export interface RedBullNpcHandle {
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  pickupRadius: number;
  update: (elapsed: number, coolingDown: boolean) => void;
  dispose: () => void;
}

interface SharedPropTextures {
  canLabelTex: THREE.CanvasTexture;
  jerseyTex: THREE.CanvasTexture;
  faceTex: THREE.CanvasTexture;
  sneakerTex: THREE.CanvasTexture;
  clothNormal: THREE.DataTexture;
  skinNormal: THREE.DataTexture;
}

let _sharedPropTextures: SharedPropTextures | null = null;

function createSharedNormalMap(size: number, freq: number, strength: number): THREE.DataTexture {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      heights[y * size + x] =
        Math.sin((u + v) * Math.PI * freq) * 0.25 +
        Math.cos((u - v) * Math.PI * freq) * 0.2 +
        Math.sin(u * Math.PI * 4 + v * 2.0) * 0.16;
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
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function getSharedPropTextures(): SharedPropTextures {
  if (_sharedPropTextures) return _sharedPropTextures;

  // 1. Metallic Red Bull style aluminum can label texture
  const canCanvas = document.createElement('canvas');
  canCanvas.width = 256;
  canCanvas.height = 256;
  const canCtx = canCanvas.getContext('2d');
  if (canCtx) {
    // 4-panel classic silver & cobalt blue diamond grid
    canCtx.fillStyle = '#1d4ed8';
    canCtx.fillRect(0, 0, 256, 256);

    const silverGrad = canCtx.createLinearGradient(0, 0, 128, 256);
    silverGrad.addColorStop(0, '#f1f5f9');
    silverGrad.addColorStop(0.5, '#cbd5e1');
    silverGrad.addColorStop(1, '#94a3b8');
    canCtx.fillStyle = silverGrad;
    canCtx.fillRect(0, 0, 128, 128);
    canCtx.fillRect(128, 128, 128, 128);

    // Top metallic rim & bold yellow-gold sun band
    canCtx.fillStyle = '#e2e8f0';
    canCtx.fillRect(0, 0, 256, 16);
    canCtx.fillRect(0, 240, 256, 16);

    for (const cx of [64, 192]) {
      canCtx.fillStyle = '#facc15';
      canCtx.beginPath();
      canCtx.arc(cx, 128, 26, 0, Math.PI * 2);
      canCtx.fill();

      // Twin charging silhouette accents
      canCtx.fillStyle = '#dc2626';
      canCtx.beginPath();
      canCtx.ellipse(cx - 18, 128, 15, 7, -0.15, 0, Math.PI * 2);
      canCtx.ellipse(cx + 18, 128, 15, 7, 0.15, 0, Math.PI * 2);
      canCtx.fill();

      canCtx.fillStyle = '#0f172a';
      canCtx.font = '900 18px "Oxanium", Arial, sans-serif';
      canCtx.textAlign = 'center';
      canCtx.fillText('TURBO', cx, 174);
    }
  }
  const canLabelTex = new THREE.CanvasTexture(canCanvas);
  canLabelTex.colorSpace = THREE.SRGBColorSpace;
  canLabelTex.wrapS = THREE.RepeatWrapping;
  canLabelTex.anisotropy = 4;

  // 2. Crew technical athletic jersey texture (raglan dark shoulder fade + cloth folds + chest/back crests)
  const shirtCanvas = document.createElement('canvas');
  shirtCanvas.width = 512;
  shirtCanvas.height = 256;
  const sCtx = shirtCanvas.getContext('2d');
  if (sCtx) {
    const baseGrad = sCtx.createLinearGradient(0, 0, 0, 256);
    baseGrad.addColorStop(0, '#1e3a8a');
    baseGrad.addColorStop(0.55, '#172554');
    baseGrad.addColorStop(1, '#091128');
    sCtx.fillStyle = baseGrad;
    sCtx.fillRect(0, 0, 512, 256);

    // Raglan dark charcoal shoulder & upper sleeve gradient (image_55b1da4b.png styling)
    for (const sx of [128, 384]) {
      const ragGrad = sCtx.createRadialGradient(sx, 38, 12, sx, 68, 122);
      ragGrad.addColorStop(0, 'rgba(9, 13, 24, 0.92)');
      ragGrad.addColorStop(0.58, 'rgba(15, 23, 42, 0.56)');
      ragGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      sCtx.fillStyle = ragGrad;
      sCtx.fillRect(0, 0, 512, 256);
    }

    // Diagonal & oblique baked garment tension creases (matching Unity URP cloth fold realism)
    for (let i = 0; i < 16; i++) {
      const fy = 46 + i * 12;
      const fx = 28 + ((i * 73) % 456);
      sCtx.strokeStyle = i % 2 === 0 ? 'rgba(6, 10, 22, 0.34)' : 'rgba(148, 163, 184, 0.16)';
      sCtx.lineWidth = 2.0 + (i % 3);
      sCtx.beginPath();
      sCtx.moveTo(fx - 38, fy + (i % 2 === 0 ? -7 : 7));
      sCtx.quadraticCurveTo(fx, fy + (i % 3 === 0 ? 5 : -5), fx + 38, fy + (i % 2 === 0 ? 6 : -6));
      sCtx.stroke();
    }

    // Sculpted pectoral & abdominal seam definition (u=0.5 front = x=256)
    const pecGrad = sCtx.createRadialGradient(256, 86, 14, 256, 98, 92);
    pecGrad.addColorStop(0, 'rgba(59, 130, 246, 0.24)');
    pecGrad.addColorStop(1, 'rgba(9, 17, 40, 0)');
    sCtx.fillStyle = pecGrad;
    sCtx.fillRect(150, 25, 212, 160);

    // Athletic silver & crimson side trim panels
    sCtx.fillStyle = '#cbd5e1';
    sCtx.fillRect(114, 52, 26, 188);
    sCtx.fillRect(372, 52, 26, 188);
    sCtx.fillStyle = '#dc2626';
    sCtx.fillRect(140, 52, 8, 188);
    sCtx.fillRect(364, 52, 8, 188);

    // Chest crest & event graphic (u=0.5 front = x=256 facing -Z toward track)
    sCtx.fillStyle = '#0f172a';
    sCtx.beginPath();
    sCtx.arc(256, 96, 30, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.strokeStyle = '#facc15';
    sCtx.lineWidth = 3.2;
    sCtx.stroke();

    sCtx.fillStyle = '#facc15';
    sCtx.beginPath();
    sCtx.arc(256, 96, 19, 0, Math.PI * 2);
    sCtx.fill();
    sCtx.fillStyle = '#dc2626';
    sCtx.fillRect(212, 90, 88, 12);
    sCtx.fillStyle = '#ffffff';
    sCtx.font = '900 17px "Oxanium", Arial, sans-serif';
    sCtx.textAlign = 'center';
    sCtx.fillText('BOOST CREW', 256, 144);

    // Upper back circular crest split across u=0 / u=1 seam (x=0 & x=512 facing +Z)
    for (const bx of [0, 512]) {
      sCtx.fillStyle = '#0f172a';
      sCtx.beginPath();
      sCtx.arc(bx, 90, 32, 0, Math.PI * 2);
      sCtx.fill();
      sCtx.strokeStyle = '#ef4444';
      sCtx.lineWidth = 3.2;
      sCtx.stroke();
      sCtx.fillStyle = '#f8fafc';
      sCtx.font = '900 15px "Oxanium", Arial, sans-serif';
      sCtx.fillText('BOOST 01', bx, 95);
    }

    // Quarter zip placket + stitched hem shadow
    sCtx.fillStyle = '#090d16';
    sCtx.fillRect(253, 8, 6, 50);
    sCtx.fillStyle = 'rgba(0,0,0,0.4)';
    sCtx.fillRect(0, 240, 512, 16);
  }
  const jerseyTex = new THREE.CanvasTexture(shirtCanvas);
  jerseyTex.colorSpace = THREE.SRGBColorSpace;
  jerseyTex.wrapS = THREE.RepeatWrapping;
  jerseyTex.anisotropy = 4;

  // 3. Detailed URP Promoter Face Texture (warm skin gradient, temple fade, brow & lip realism)
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 256;
  faceCanvas.height = 256;
  const fCtx = faceCanvas.getContext('2d');
  if (fCtx) {
    fCtx.fillStyle = '#d99b72';
    fCtx.fillRect(0, 0, 256, 256);

    const cheekGlow = fCtx.createRadialGradient(128, 134, 14, 128, 134, 96);
    cheekGlow.addColorStop(0, 'rgba(255, 218, 194, 0.36)');
    cheekGlow.addColorStop(0.65, 'rgba(217, 132, 102, 0.14)');
    cheekGlow.addColorStop(1, 'rgba(98, 46, 28, 0.2)');
    fCtx.fillStyle = cheekGlow;
    fCtx.fillRect(0, 0, 256, 256);

    // Hair across back & sides (u=0.5 is front face)
    fCtx.fillStyle = '#1d1410';
    fCtx.fillRect(0, 0, 256, 86);
    fCtx.fillRect(0, 72, 74, 118);
    fCtx.fillRect(182, 72, 74, 118);

    // Forehead skin reveal + subtle brow ridge shadow
    fCtx.fillStyle = '#d99b72';
    fCtx.beginPath();
    fCtx.ellipse(128, 102, 46, 24, 0, Math.PI, Math.PI * 2);
    fCtx.fill();

    // Subtle cheek & nostril shadow
    fCtx.fillStyle = 'rgba(130, 62, 40, 0.22)';
    fCtx.beginPath();
    fCtx.ellipse(124, 143, 3.5, 2.2, 0, 0, Math.PI * 2);
    fCtx.ellipse(132, 143, 3.5, 2.2, 0, 0, Math.PI * 2);
    fCtx.fill();

    // Brows + Eyes with iris depth & catchlights
    fCtx.strokeStyle = '#1d1410';
    fCtx.lineWidth = 3.6;
    fCtx.lineCap = 'round';
    for (const ex of [112, 144]) {
      fCtx.beginPath();
      fCtx.moveTo(ex - 9, 118);
      fCtx.quadraticCurveTo(ex, 113, ex + 9, 118);
      fCtx.stroke();

      fCtx.fillStyle = '#f8fafc';
      fCtx.beginPath();
      fCtx.ellipse(ex, 128, 6.5, 3.5, 0, 0, Math.PI * 2);
      fCtx.fill();
      fCtx.fillStyle = '#3b2418';
      fCtx.beginPath();
      fCtx.arc(ex, 128, 2.9, 0, Math.PI * 2);
      fCtx.fill();
      fCtx.fillStyle = '#0f172a';
      fCtx.beginPath();
      fCtx.arc(ex, 128, 1.5, 0, Math.PI * 2);
      fCtx.fill();
      fCtx.fillStyle = '#ffffff';
      fCtx.beginPath();
      fCtx.arc(ex - 1, 127, 0.9, 0, Math.PI * 2);
      fCtx.fill();
    }

    // Friendly confident grin + lower lip shade
    fCtx.strokeStyle = '#7c2d23';
    fCtx.lineWidth = 2.4;
    fCtx.beginPath();
    fCtx.arc(128, 154, 14, 0.25, Math.PI - 0.25);
    fCtx.stroke();
    fCtx.strokeStyle = 'rgba(255, 224, 210, 0.35)';
    fCtx.lineWidth = 1.6;
    fCtx.beginPath();
    fCtx.arc(128, 156, 10, 0.4, Math.PI - 0.4);
    fCtx.stroke();
  }
  const faceTex = new THREE.CanvasTexture(faceCanvas);
  faceTex.colorSpace = THREE.SRGBColorSpace;

  // 4. Athletic Trail Sneaker Texture (dark breathable mesh + crimson/gold TPU side stripes & heel cage)
  const shoeCanvas = document.createElement('canvas');
  shoeCanvas.width = 256;
  shoeCanvas.height = 128;
  const shCtx = shoeCanvas.getContext('2d');
  if (shCtx) {
    const meshGrad = shCtx.createLinearGradient(0, 0, 256, 128);
    meshGrad.addColorStop(0, '#1e293b');
    meshGrad.addColorStop(0.5, '#0f172a');
    meshGrad.addColorStop(1, '#111827');
    shCtx.fillStyle = meshGrad;
    shCtx.fillRect(0, 0, 256, 128);

    // Subtle knit dots
    shCtx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    for (let my = 8; my < 120; my += 8) {
      for (let mx = (my % 16 === 0 ? 4 : 8); mx < 252; mx += 10) {
        shCtx.fillRect(mx, my, 2, 2);
      }
    }

    // Crimson & gold TPU side stripes (image_55b1da4b.png style)
    shCtx.fillStyle = '#dc2626';
    shCtx.fillRect(0, 74, 256, 22);
    shCtx.fillStyle = '#ef4444';
    for (const sx of [52, 92, 164, 204]) {
      shCtx.save();
      shCtx.translate(sx, 60);
      shCtx.rotate(-0.34);
      shCtx.fillRect(-10, -28, 18, 62);
      shCtx.restore();
    }
    shCtx.fillStyle = '#facc15';
    shCtx.fillRect(0, 96, 256, 6);
    shCtx.fillStyle = '#090d16';
    shCtx.fillRect(0, 102, 256, 26);
  }
  const sneakerTex = new THREE.CanvasTexture(shoeCanvas);
  sneakerTex.colorSpace = THREE.SRGBColorSpace;
  sneakerTex.wrapS = THREE.RepeatWrapping;
  sneakerTex.wrapT = THREE.ClampToEdgeWrapping;
  sneakerTex.anisotropy = 4;

  _sharedPropTextures = {
    canLabelTex,
    jerseyTex,
    faceTex,
    sneakerTex,
    clothNormal: createSharedNormalMap(64, 26, 1.0),
    skinNormal: createSharedNormalMap(64, 18, 0.45),
  };
  return _sharedPropTextures;
}

function applyPromoterUrpShader(mat: THREE.Material, mode: 'skin' | 'cloth'): void {
  mat.customProgramCacheKey = () => `promoter_urp_${mode}_v1`;
  mat.onBeforeCompile = (shader) => {
    const hook =
      mode === 'skin'
        ? `#include <lights_fragment_end>
        vec3 pViewDir = normalize(vViewPosition);
        float pNdotV = clamp(abs(dot(normal, pViewDir)), 0.0, 1.0);
        float pRim = pow(1.0 - pNdotV, 2.25);
        float pLuma = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)) + 0.18, 0.08, 1.0);
        vec3 pSss = mix(vec3(0.95, 0.36, 0.22), diffuseColor.rgb * 1.15, 0.45);
        reflectedLight.indirectDiffuse += pSss * (0.09 + 0.25 * pRim) * pLuma;`
        : `#include <lights_fragment_end>
        vec3 pViewDir = normalize(vViewPosition);
        float pNdotV = clamp(abs(dot(normal, pViewDir)), 0.0, 1.0);
        float pRim = pow(1.0 - pNdotV, 2.75);
        float pLuma = clamp(dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.333)) + 0.12, 0.06, 1.0);
        reflectedLight.indirectDiffuse += mix(diffuseColor.rgb, vec3(1.0), 0.24) * pRim * 0.16 * pLuma;`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', hook);
  };
}

export function createRedBullCanMesh(scale = 1): THREE.Group {
  const can = new THREE.Group();
  const { canLabelTex } = getSharedPropTextures();

  const bodyMat = new THREE.MeshStandardMaterial({
    map: canLabelTex,
    color: 0xffffff,
    metalness: 0.72,
    roughness: 0.24,
    emissive: 0x0f172a,
    emissiveIntensity: 0.16,
  });
  const rimSilverMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.9,
    roughness: 0.16,
  });

  // Sculpted aluminum beverage can Lathe profile
  const canPts = [
    new THREE.Vector2(0.0, -0.106),
    new THREE.Vector2(0.044, -0.106),
    new THREE.Vector2(0.055, -0.092),
    new THREE.Vector2(0.056, 0.088),
    new THREE.Vector2(0.046, 0.106),
    new THREE.Vector2(0.048, 0.112),
    new THREE.Vector2(0.0, 0.112),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(canPts, 18), bodyMat);
  body.castShadow = true;
  can.add(body);

  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.038), rimSilverMat);
  tab.position.set(0, 0.114, -0.01);
  can.add(tab);

  can.scale.setScalar(scale);
  return can;
}

export function createBananaPeelMesh(): THREE.Group {
  const peel = new THREE.Group();

  const yellowMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0x854d0e,
    emissiveIntensity: 0.28,
    roughness: 0.42,
    metalness: 0.05,
  });
  const stemMat = new THREE.MeshStandardMaterial({
    color: 0x713f12,
    roughness: 0.85,
  });
  const glowRingMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const centerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.12, 8), yellowMat);
  centerHub.position.y = 0.12;
  peel.add(centerHub);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.04, 0.08, 7), stemMat);
  stem.position.y = 0.21;
  peel.add(stem);

  // 3 splayed curled peel petals resting on the road
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2 + 0.3;
    const petalPivot = new THREE.Group();
    petalPivot.rotation.y = ang;
    petalPivot.position.y = 0.08;

    const innerSlope = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.26), yellowMat);
    innerSlope.position.set(0, -0.02, 0.12);
    innerSlope.rotation.x = 0.38;
    innerSlope.castShadow = true;
    petalPivot.add(innerSlope);

    const outerTip = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.028, 0.22), yellowMat);
    outerTip.position.set(0, -0.06, 0.31);
    outerTip.rotation.x = -0.08;
    outerTip.castShadow = true;
    petalPivot.add(outerTip);

    peel.add(petalPivot);
  }

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.56, 20), glowRingMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  peel.add(ring);

  return peel;
}

export function createRedBullNpcRig(
  x: number,
  y: number,
  z: number,
  faceYaw: number,
  pickupRadius = 4.4
): RedBullNpcHandle {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = faceYaw;

  const { jerseyTex, faceTex, sneakerTex, clothNormal, skinNormal } = getSharedPropTextures();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd99b72,
    normalMap: skinNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.52,
    metalness: 0.02,
  });
  applyPromoterUrpShader(skinMat, 'skin');

  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    normalMap: skinNormal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    color: 0xffffff,
    roughness: 0.48,
    metalness: 0.02,
  });
  applyPromoterUrpShader(faceMat, 'skin');

  const shortsMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    normalMap: clothNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.82,
    metalness: 0.03,
  });
  applyPromoterUrpShader(shortsMat, 'cloth');

  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.56,
    metalness: 0.05,
  });

  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    normalMap: clothNormal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    color: 0xffffff,
    metalness: 0.08,
    roughness: 0.65,
  });
  applyPromoterUrpShader(jerseyMat, 'cloth');

  const shoeMat = new THREE.MeshStandardMaterial({
    map: sneakerTex,
    color: 0xffffff,
    normalMap: clothNormal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.48,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.78,
    metalness: 0.05,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    normalMap: clothNormal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    emissive: 0x450a0a,
    emissiveIntensity: 0.14,
    roughness: 0.52,
  });
  const badgeGoldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    metalness: 0.55,
    roughness: 0.28,
  });
  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0x090d14,
    metalness: 0.78,
    roughness: 0.14,
  });

  // Ground pickup zone ring + beacon column
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pickupRing = new THREE.Mesh(
    new THREE.RingGeometry(pickupRadius * 0.88, pickupRadius * 0.96, 36),
    ringMat
  );
  pickupRing.rotation.x = -Math.PI / 2;
  pickupRing.position.y = 0.06;
  group.add(pickupRing);

  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.7, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.07;
  group.add(innerRing);

  // NPC Sculpted Anatomical Body (grounded bottom-center, facing -Z toward the track!)
  const actor = new THREE.Group();
  group.add(actor);

  const shoeShape = new THREE.Shape();
  shoeShape.moveTo(0.052, 0.016);
  shoeShape.lineTo(-0.145, 0.016);
  shoeShape.quadraticCurveTo(-0.165, 0.036, -0.142, 0.054);
  shoeShape.lineTo(-0.065, 0.066);
  shoeShape.lineTo(-0.015, 0.084);
  shoeShape.lineTo(0.05, 0.072);
  shoeShape.closePath();
  const shoeGeo = new THREE.ExtrudeGeometry(shoeShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  shoeGeo.translate(0, 0, -0.04);
  shoeGeo.rotateY(-Math.PI / 2);

  const soleShape = new THREE.Shape();
  soleShape.moveTo(0.056, 0);
  soleShape.lineTo(-0.152, 0);
  soleShape.quadraticCurveTo(-0.168, 0.01, -0.152, 0.02);
  soleShape.lineTo(0.056, 0.02);
  soleShape.closePath();
  const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: 0.086,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 1,
  });
  soleGeo.translate(0, 0, -0.043);
  soleGeo.rotateY(-Math.PI / 2);

  const calfGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.036, 0.0),
      new THREE.Vector2(0.042, 0.11),
      new THREE.Vector2(0.058, 0.24),
      new THREE.Vector2(0.054, 0.34),
      new THREE.Vector2(0.046, 0.42),
    ],
    12
  );
  // Loose flared athletic shorts sleeve (matching image_55b1da4b.png silhouette)
  const shortsSleeveGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.078, 0.0),
      new THREE.Vector2(0.074, 0.14),
      new THREE.Vector2(0.078, 0.31),
      new THREE.Vector2(0.084, 0.42),
    ],
    12
  );
  const ankleCollarGeo = new THREE.TorusGeometry(0.04, 0.012, 8, 12);
  ankleCollarGeo.rotateX(Math.PI / 2);
  const kneeCapGeo = new THREE.SphereGeometry(0.049, 10, 8);
  kneeCapGeo.scale(0.95, 1.0, 1.08);
  const stripeGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.36, 6);

  // Natural athletic wide staggered S-stance facing -Z toward track
  for (const side of [-1, 1] as const) {
    const footX = side * 0.145;
    const footZ = side === -1 ? -0.042 : 0.028;
    const kneeX = side * 0.135;
    const kneeY = 0.485;
    const kneeZ = footZ - 0.056;
    const hipX = side * 0.104;
    const hipY = 0.875;
    const hipZ = 0.0;
    const footYaw = side * 0.22;

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(footX, 0, footZ);
    shoe.rotation.y = footYaw;
    shoe.castShadow = true;
    actor.add(shoe);

    const sole = new THREE.Mesh(soleGeo, soleMat);
    sole.position.set(footX, 0, footZ);
    sole.rotation.y = footYaw;
    actor.add(sole);

    const ankleCollar = new THREE.Mesh(ankleCollarGeo, soleMat);
    ankleCollar.position.set(footX, 0.075, footZ);
    actor.add(ankleCollar);

    const calf = new THREE.Mesh(calfGeo, skinMat);
    const shinDir = new THREE.Vector3(kneeX - footX, kneeY - 0.065, kneeZ - footZ).normalize();
    calf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), shinDir);
    calf.position.set(footX, 0.065, footZ);
    calf.castShadow = true;
    actor.add(calf);

    const kneeCap = new THREE.Mesh(kneeCapGeo, skinMat);
    kneeCap.position.set(kneeX, kneeY, kneeZ);
    actor.add(kneeCap);

    const thigh = new THREE.Mesh(shortsSleeveGeo, shortsMat);
    const thighDir = new THREE.Vector3(hipX - kneeX, hipY - (kneeY - 0.01), hipZ - kneeZ).normalize();
    const thighQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), thighDir);
    thigh.quaternion.copy(thighQuat);
    thigh.position.set(kneeX, kneeY - 0.01, kneeZ);
    thigh.castShadow = true;
    actor.add(thigh);

    const sideStripe = new THREE.Mesh(stripeGeo, stripeMat);
    sideStripe.quaternion.copy(thighQuat);
    sideStripe.position.set((kneeX + hipX) * 0.5 + side * 0.072, (kneeY + hipY) * 0.5, (kneeZ + hipZ) * 0.5);
    actor.add(sideStripe);
  }

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), shortsMat);
  pelvis.scale.set(1.18, 0.72, 0.84);
  pelvis.position.set(0, 0.88, 0);
  actor.add(pelvis);

  // Upper body group for subtle athletic lean + breathing motion
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.89, -0.01);
  actor.add(upperBody);

  const torsoPts = [
    new THREE.Vector2(0.126, 0.0),
    new THREE.Vector2(0.124, 0.11),
    new THREE.Vector2(0.148, 0.26),
    new THREE.Vector2(0.168, 0.4),
    new THREE.Vector2(0.145, 0.46),
    new THREE.Vector2(0.056, 0.5),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 20);
  torsoGeo.rotateX(-0.045);
  const torso = new THREE.Mesh(torsoGeo, jerseyMat);
  torso.scale.set(1.18, 1.0, 0.8);
  torso.castShadow = true;
  upperBody.add(torso);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.014, 8, 18), jerseyMat);
  collar.rotation.x = Math.PI / 2 - 0.05;
  collar.scale.set(1.1, 0.9, 1);
  collar.position.set(0, 0.495, -0.016);
  upperBody.add(collar);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.054, 0.1, 12), skinMat);
  neck.position.set(0, 0.54, 0);
  upperBody.add(neck);

  // Sculpted head + jawline + 3D nose + ears + curved cap + sport shades
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.67, -0.01);
  upperBody.add(headPivot);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.114, 18, 14), faceMat);
  cranium.rotation.y = Math.PI / 2;
  cranium.scale.set(0.92, 1.06, 0.96);
  cranium.castShadow = true;
  headPivot.add(cranium);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.078, 14, 10), skinMat);
  jaw.scale.set(0.84, 0.94, 0.92);
  jaw.position.set(0, -0.058, -0.016);
  headPivot.add(jaw);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.044, 8), skinMat);
  nose.rotation.x = -Math.PI * 0.42;
  nose.position.set(0, -0.008, -0.112);
  headPivot.add(nose);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skinMat);
    ear.scale.set(0.45, 1.15, 0.72);
    ear.position.set(side * 0.105, -0.006, 0.006);
    headPivot.add(ear);
  }

  // Curved sport wrap sunglasses
  const shades = new THREE.Mesh(
    new THREE.CylinderGeometry(0.116, 0.116, 0.032, 16, 1, true, Math.PI * 0.76, Math.PI * 0.48),
    shadeMat
  );
  shades.position.set(0, 0.014, -0.006);
  headPivot.add(shades);

  // Sculpted Lathe Sports Cap + Extruded Curved Brim
  const capCrownPts = [
    new THREE.Vector2(0.118, -0.008),
    new THREE.Vector2(0.118, 0.042),
    new THREE.Vector2(0.102, 0.088),
    new THREE.Vector2(0.068, 0.118),
    new THREE.Vector2(0.0, 0.126),
  ];
  const capCrown = new THREE.Mesh(new THREE.LatheGeometry(capCrownPts, 18), capMat);
  capCrown.position.set(0, 0.028, 0.006);
  capCrown.scale.set(0.95, 1.0, 1.04);
  capCrown.castShadow = true;
  headPivot.add(capCrown);

  const brimShape = new THREE.Shape();
  brimShape.moveTo(-0.102, 0);
  brimShape.quadraticCurveTo(-0.105, -0.11, 0, -0.13);
  brimShape.quadraticCurveTo(0.105, -0.11, 0.102, 0);
  brimShape.closePath();
  const capBrim = new THREE.Mesh(
    new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.007,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    }),
    capMat
  );
  capBrim.rotation.x = Math.PI / 2 - 0.06;
  capBrim.position.set(0, 0.044, -0.086);
  capBrim.castShadow = true;
  headPivot.add(capBrim);

  const capBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 12), badgeGoldMat);
  capBadge.rotation.x = Math.PI / 2;
  capBadge.position.set(0, 0.085, -0.105);
  headPivot.add(capBadge);

  // Left resting arm (sculpted sleeve + bicep/forearm + hand)
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.205, 0.42, 0);
  leftShoulder.rotation.z = -0.22;
  upperBody.add(leftShoulder);

  const lSleeve = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.056, 0),
        new THREE.Vector2(0.052, -0.11),
        new THREE.Vector2(0.048, -0.2),
      ],
      12
    ),
    jerseyMat
  );
  leftShoulder.add(lSleeve);

  const lForearm = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.042, -0.19),
        new THREE.Vector2(0.044, -0.28),
        new THREE.Vector2(0.028, -0.49),
      ],
      12
    ),
    skinMat
  );
  lForearm.rotation.x = -0.14;
  leftShoulder.add(lForearm);

  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), skinMat);
  lHand.scale.set(0.85, 1.15, 0.72);
  lHand.position.set(0, -0.5, -0.065);
  leftShoulder.add(lHand);

  // Extended right arm holding giant visible Red Bull can toward the road!
  const offerArmPivot = new THREE.Group();
  offerArmPivot.position.set(0.205, 0.42, 0);
  upperBody.add(offerArmPivot);

  const rSleeve = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.056, 0),
        new THREE.Vector2(0.052, -0.11),
        new THREE.Vector2(0.048, -0.2),
      ],
      12
    ),
    jerseyMat
  );
  rSleeve.rotation.x = Math.PI / 2 - 0.14;
  offerArmPivot.add(rSleeve);

  const rForearm = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.042, -0.19),
        new THREE.Vector2(0.044, -0.29),
        new THREE.Vector2(0.028, -0.5),
      ],
      12
    ),
    skinMat
  );
  rForearm.rotation.x = Math.PI / 2 - 0.14;
  offerArmPivot.add(rForearm);

  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), skinMat);
  rHand.scale.set(0.92, 0.85, 1.1);
  rHand.position.set(0.01, -0.06, -0.51);
  offerArmPivot.add(rHand);

  const heldCan = createRedBullCanMesh(2.2);
  heldCan.position.set(0.02, 0.04, -0.56);
  heldCan.rotation.z = 0.14;
  offerArmPivot.add(heldCan);

  // Floating overhead giant spinning Red Bull signifier so riders spot the NPC from afar!
  const floatingCan = createRedBullCanMesh(3.2);
  floatingCan.position.set(0, 2.35, 0);
  group.add(floatingCan);

  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.58, 24), haloMat);
  halo.position.set(0, 2.35, 0);
  group.add(halo);

  return {
    group,
    x,
    y,
    z,
    pickupRadius,
    update: (elapsed: number, coolingDown: boolean) => {
      upperBody.position.y = 0.88 + Math.sin(elapsed * 2.6) * 0.012;
      headPivot.rotation.y = Math.sin(elapsed * 1.4) * 0.14;
      headPivot.rotation.x = Math.sin(elapsed * 2.6) * 0.05;
      offerArmPivot.rotation.x = Math.sin(elapsed * 3.2) * 0.16;
      offerArmPivot.rotation.y = Math.cos(elapsed * 2.1) * 0.14;
      heldCan.rotation.y = elapsed * 2.4;

      floatingCan.visible = !coolingDown;
      halo.visible = !coolingDown;
      if (!coolingDown) {
        floatingCan.position.y = 2.35 + Math.sin(elapsed * 3.4) * 0.14;
        floatingCan.rotation.y = elapsed * 1.9;
        halo.position.y = floatingCan.position.y;
        halo.rotation.y = -elapsed * 1.4;
      }

      ringMat.opacity = coolingDown ? 0.2 : 0.48 + Math.sin(elapsed * 4.5) * 0.18;
      ringMat.color.setHex(coolingDown ? 0x64748b : 0x38bdf8);
    },
    dispose: () => {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (!disposedGeos.has(obj.geometry)) {
            obj.geometry.dispose();
            disposedGeos.add(obj.geometry);
          }
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => {
              if (!disposedMats.has(m)) {
                m.dispose();
                disposedMats.add(m);
              }
            });
          } else if (obj.material && !disposedMats.has(obj.material)) {
            obj.material.dispose();
            disposedMats.add(obj.material);
          }
        }
      });
    },
  };
}
