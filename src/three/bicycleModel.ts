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
    // Base fabric tone (LatheGeometry u=0 / u=1 is BACK +Z, u=0.5 is CHEST -Z; v=1 is top, v=0 is waist)
    const base = new THREE.Color(jerseyColor);
    const shaded = base.clone().lerp(new THREE.Color('#090d16'), 0.24);
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, `#${base.getHexString()}`);
    grad.addColorStop(0.65, `#${base.getHexString()}`);
    grad.addColorStop(1, `#${shaded.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle athletic cloth weave lines
    ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
    for (let y = 0; y < 256; y += 4) ctx.fillRect(0, y, 512, 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.04)';
    for (let x = 0; x < 512; x += 4) ctx.fillRect(x, 0, 1, 256);

    if (!chestSkin) {
      // Side ergonomic mesh panels (at left/right ribs u=0.25 -> x=128 and u=0.75 -> x=384)
      ctx.fillStyle = 'rgba(10, 14, 23, 0.36)';
      ctx.fillRect(102, 54, 52, 178);
      ctx.fillRect(358, 54, 52, 178);

      // Sleek horizontal racing chest band across front (x=256)
      ctx.fillStyle = 'rgba(10, 14, 23, 0.72)';
      ctx.fillRect(172, 74, 168, 44);
      ctx.fillStyle = accentColor;
      ctx.fillRect(172, 72, 168, 3);
      ctx.fillRect(172, 118, 168, 3);

      // Front "LA FUGA" crisp athletic print baked directly into jersey UVs
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 22px "Oxanium", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LA FUGA', 256, 97);

      // Back racing shoulder band (wraps around seam u=0 -> x=0 and x=512)
      ctx.fillStyle = 'rgba(10, 14, 23, 0.72)';
      ctx.fillRect(0, 68, 86, 48);
      ctx.fillRect(426, 68, 86, 48);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 66, 86, 3);
      ctx.fillRect(426, 66, 86, 3);
      ctx.fillRect(0, 116, 86, 3);
      ctx.fillRect(426, 116, 86, 3);

      // Draw "LA FUGA" split seamlessly across x=0 / x=512 back seam
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 24px "Oxanium", "Segoe UI", Arial, sans-serif';
      ctx.fillText('LA FUGA', 0, 93);
      ctx.fillText('LA FUGA', 512, 93);

      // Subtle dorsal race number plate lower back
      ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
      ctx.fillRect(0, 146, 34, 34);
      ctx.fillRect(478, 146, 34, 34);
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 18px "JetBrains Mono", monospace';
      ctx.fillText('07', 0, 164);
      ctx.fillText('07', 512, 164);
    } else if (chestSkin === 'policia') {
      // Tactical pocket flaps & stitched shirt placket
      ctx.fillStyle = 'rgba(10, 15, 28, 0.35)';
      ctx.fillRect(194, 82, 40, 36);
      ctx.fillRect(278, 82, 40, 36);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(254, 48, 4, 180);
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

function createClothNormalMap(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wx = Math.sin((x / size) * Math.PI * 32) * 0.28;
      const wy = Math.cos((y / size) * Math.PI * 32) * 0.28;
      const inv = 1 / Math.hypot(wx, wy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((wx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((wy * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  return tex;
}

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
    const warmCheek = base.clone().lerp(new THREE.Color('#c85a48'), 0.28);
    const shadowTone = base.clone().lerp(new THREE.Color('#5a2d1e'), 0.32);
    const highlightTone = base.clone().lerp(new THREE.Color('#ffe6d5'), 0.22);

    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle sunlit forehead / nose highlight
    const foreGrad = ctx.createRadialGradient(256, 210, 12, 256, 210, 130);
    foreGrad.addColorStop(0, `rgba(${Math.round(highlightTone.r * 255)},${Math.round(highlightTone.g * 255)},${Math.round(highlightTone.b * 255)},0.55)`);
    foreGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = foreGrad;
    ctx.fillRect(100, 110, 312, 200);

    // Warm cheekbones & sun-kissed nose bridge
    for (const cx of [214, 298]) {
      const cheekGrad = ctx.createRadialGradient(cx, 286, 4, cx, 286, 36);
      cheekGrad.addColorStop(0, `rgba(${Math.round(warmCheek.r * 255)},${Math.round(warmCheek.g * 255)},${Math.round(warmCheek.b * 255)},0.45)`);
      cheekGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cheekGrad;
      ctx.fillRect(cx - 42, 240, 84, 92);
    }

    // Jawline & lower chin subtle ambient occlusion
    const jawGrad = ctx.createLinearGradient(0, 330, 0, 490);
    jawGrad.addColorStop(0, 'rgba(0,0,0,0)');
    jawGrad.addColorStop(0.55, `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.28)`);
    jawGrad.addColorStop(1, `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.5)`);
    ctx.fillStyle = jawGrad;
    ctx.fillRect(0, 330, 512, 182);

    // Hair cap across scalp top & back/sides (u=0.5 is front face, u<0.31 or u>0.69 is sides/back)
    ctx.fillStyle = hairHex;
    ctx.fillRect(0, 0, 512, 174);
    // Back of head hair panel
    ctx.fillRect(0, 150, 152, 225);
    ctx.fillRect(360, 150, 152, 225);
    // Tapered sideburns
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

    // Soft forehead hairline curve
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.beginPath();
    ctx.ellipse(256, 202, 86, 46, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    // Athletic 5-o'clock stubble along lower jaw & chin
    if (hasStubble) {
      ctx.fillStyle = 'rgba(20, 16, 16, 0.16)';
      ctx.beginPath();
      ctx.ellipse(256, 368, 72, 48, 0, 0, Math.PI);
      ctx.fill();
    }

    // Expressive eyebrows
    ctx.strokeStyle = hairHex;
    ctx.lineCap = 'round';
    ctx.lineWidth = 6.5;
    // Left eye brow
    ctx.beginPath();
    ctx.moveTo(212, 240);
    ctx.quadraticCurveTo(227, 232, 242, 239);
    ctx.stroke();
    // Right eye brow
    ctx.beginPath();
    ctx.moveTo(270, 239);
    ctx.quadraticCurveTo(285, 232, 300, 240);
    ctx.stroke();

    // Eyes (sclera, iris, pupil, specular catchlight, upper lash line)
    for (const ex of [227, 285]) {
      // Eye socket soft shadow
      ctx.fillStyle = `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.32)`;
      ctx.beginPath();
      ctx.ellipse(ex, 255, 16, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sclera
      ctx.fillStyle = '#f8f5f2';
      ctx.beginPath();
      ctx.ellipse(ex, 256, 12.5, 6.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iris
      ctx.fillStyle = '#2d1c14';
      ctx.beginPath();
      ctx.arc(ex, 256, 5.6, 0, Math.PI * 2);
      ctx.fill();

      // Pupil
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.arc(ex, 256, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Catchlight glint
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex - 1.8, 254.2, 1.4, 0, Math.PI * 2);
      ctx.fill();

      // Upper eyelid lash crease
      ctx.strokeStyle = '#1a110d';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(ex, 255.5, 13, 6.8, 0, Math.PI + 0.25, Math.PI * 2 - 0.25);
      ctx.stroke();
    }

    // Subtle nose base shadow & philtrum
    ctx.fillStyle = `rgba(${Math.round(shadowTone.r * 255)},${Math.round(shadowTone.g * 255)},${Math.round(shadowTone.b * 255)},0.34)`;
    ctx.beginPath();
    ctx.ellipse(256, 297, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Realistic lips
    const upperLip = base.clone().lerp(new THREE.Color('#9e4742'), 0.48);
    const lowerLip = base.clone().lerp(new THREE.Color('#c26860'), 0.42);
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

    ctx.strokeStyle = 'rgba(55, 22, 18, 0.45)';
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
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(skinHex);
    const tanned = base.clone().lerp(new THREE.Color('#c25d3f'), 0.22);
    const deep = base.clone().lerp(new THREE.Color('#7c3f2a'), 0.18);
    const grad = ctx.createLinearGradient(0, 0, 128, 128);
    grad.addColorStop(0, `#${tanned.getHexString()}`);
    grad.addColorStop(0.5, `#${base.getHexString()}`);
    grad.addColorStop(1, `#${deep.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClothWeaveTexture(clothHex: string, isDenim = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = new THREE.Color(clothHex);
    const light = base.clone().lerp(new THREE.Color('#ffffff'), isDenim ? 0.14 : 0.08);
    const dark = base.clone().lerp(new THREE.Color('#000000'), isDenim ? 0.22 : 0.16);
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, `#${light.getHexString()}`);
    grad.addColorStop(0.55, `#${base.getHexString()}`);
    grad.addColorStop(1, `#${dark.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    // Subtle fabric weave lines for realistic cloth texture
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let y = 0; y < 128; y += 4) {
      ctx.fillRect(0, y, 128, 1);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.045)';
    for (let x = 0; x < 128; x += 4) {
      ctx.fillRect(x, 0, 1, 128);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCapLogoTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 96);
    // Clean minimalist BMX handlebar/wing crest in white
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
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#dc2626');
    grad.addColorStop(0.6, '#b91c1c');
    grad.addColorStop(1, '#1d4ed8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    const cx = 128;
    const cy = 128;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 4;

    // Radial web spokes
    const spokes = 12;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 180, cy + Math.sin(a) * 180);
      ctx.stroke();
    }

    // Concentric scalloped web rings
    for (const r of [28, 56, 86, 118, 150]) {
      ctx.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const a0 = (i / spokes) * Math.PI * 2;
        const aMid = ((i + 0.5) / spokes) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * r;
        const y0 = cy + Math.sin(a0) * r;
        if (i === 0) {
          ctx.moveTo(x0, y0);
        } else {
          const aPrev = ((i - 0.5) / spokes) * Math.PI * 2;
          const cpx = cx + Math.cos(aPrev) * (r * 0.84);
          const cpy = cy + Math.sin(aPrev) * (r * 0.84);
          ctx.quadraticCurveTo(cpx, cpy, x0, y0);
        }
        void aMid;
      }
      ctx.stroke();
    }

    // Minimalist geometric spider silhouette at hub
    ctx.fillStyle = '#05070c';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 5, 11, 15, 0, 0, Math.PI * 2);
    ctx.ellipse(cx, cy - 12, 7, 8, 0, 0, Math.PI * 2);
    ctx.fill();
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
    const grad = ctx.createRadialGradient(256, 250, 20, 256, 256, 290);
    grad.addColorStop(0, '#ef4444');
    grad.addColorStop(0.55, '#dc2626');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    const cx = 256;
    const cy = 282;
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 4.2;

    const spokes = 14;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 380, cy + Math.sin(a) * 380);
      ctx.stroke();
    }

    for (const r of [36, 76, 122, 174, 232, 294]) {
      ctx.beginPath();
      for (let i = 0; i <= spokes; i++) {
        const a0 = (i / spokes) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * r;
        const y0 = cy + Math.sin(a0) * r;
        if (i === 0) {
          ctx.moveTo(x0, y0);
        } else {
          const aPrev = ((i - 0.5) / spokes) * Math.PI * 2;
          const cpx = cx + Math.cos(aPrev) * (r * 0.88);
          const cpy = cy + Math.sin(aPrev) * (r * 0.88);
          ctx.quadraticCurveTo(cpx, cpy, x0, y0);
        }
      }
      ctx.stroke();
    }

    // Iconic angled white Spider-Man lenses with bold black outlines
    for (const side of [-1, 1] as const) {
      ctx.save();
      ctx.translate(256 + side * 38, 252);
      ctx.rotate(side * -0.28);
      ctx.fillStyle = '#09090b';
      ctx.beginPath();
      ctx.moveTo(-26 * side, 12);
      ctx.quadraticCurveTo(2 * side, -24, 30 * side, -16);
      ctx.quadraticCurveTo(22 * side, 20, -26 * side, 12);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(-18 * side, 8);
      ctx.quadraticCurveTo(2 * side, -16, 22 * side, -10);
      ctx.quadraticCurveTo(16 * side, 13, -18 * side, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
      // Rugged cowboy stubble + bold western mustache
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

    // Expressive brows (extra intense angry V-brows for Hulk)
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

    // Eyes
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

    // Mouth / gritted roar for Hulk vs composed lips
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

function createChestEmblemTexture(
  theme: 'spiderman' | 'superman' | 'policia'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 192);
    if (theme === 'spiderman') {
      // Bold black chest spider icon
      ctx.fillStyle = '#09090b';
      ctx.strokeStyle = '#09090b';
      ctx.lineCap = 'round';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.ellipse(128, 108, 18, 28, 0, 0, Math.PI * 2);
      ctx.ellipse(128, 70, 11, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const side of [-1, 1]) {
        const legs = [
          [16, -24, 52, -56, 62, -78],
          [18, -10, 62, -26, 76, -42],
          [18, 8, 60, 28, 72, 54],
          [14, 24, 46, 56, 54, 82],
        ];
        for (const [x1, y1, x2, y2, x3, y3] of legs) {
          ctx.beginPath();
          ctx.moveTo(128 + side * x1, 96 + y1);
          ctx.lineTo(128 + side * x2, 96 + y2);
          ctx.lineTo(128 + side * x3, 96 + y3);
          ctx.stroke();
        }
      }
    } else if (theme === 'superman') {
      // Classic pentagonal hero crest in crimson & gold
      ctx.beginPath();
      ctx.moveTo(56, 44);
      ctx.lineTo(200, 44);
      ctx.lineTo(232, 84);
      ctx.lineTo(128, 168);
      ctx.lineTo(24, 84);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 11;
      ctx.strokeStyle = '#dc2626';
      ctx.stroke();

      ctx.fillStyle = '#dc2626';
      ctx.font = '900 94px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('S', 128, 98);
    } else {
      // Police gold shield badge
      ctx.beginPath();
      ctx.moveTo(128, 28);
      ctx.quadraticCurveTo(182, 42, 198, 76);
      ctx.quadraticCurveTo(188, 148, 128, 170);
      ctx.quadraticCurveTo(68, 148, 58, 76);
      ctx.quadraticCurveTo(74, 42, 128, 28);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#78350f';
      ctx.stroke();

      ctx.fillStyle = '#1e3a8a';
      ctx.font = '900 26px "Inter", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('POLICÍA', 128, 96);
      ctx.fillStyle = '#78350f';
      ctx.font = '900 32px Arial, sans-serif';
      ctx.fillText('★', 128, 134);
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

function createHulkChestTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#5ea33a');
    grad.addColorStop(0.55, '#4d8b31');
    grad.addColorStop(1, '#366522');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Sculpted pectoral & six-pack gamma shading
    ctx.strokeStyle = 'rgba(22, 54, 15, 0.42)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(42, 92);
    ctx.quadraticCurveTo(85, 118, 128, 96);
    ctx.quadraticCurveTo(171, 118, 214, 92);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(128, 72);
    ctx.lineTo(128, 220);
    ctx.stroke();

    for (const ay of [136, 168, 200]) {
      ctx.beginPath();
      ctx.moveTo(90, ay);
      ctx.lineTo(166, ay);
      ctx.stroke();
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

  const carbonMat = new THREE.MeshStandardMaterial({
    color: isProGold ? 0x0f172a : isProNeon ? 0x050814 : 0x1e293b,
    metalness: 0.35,
    roughness: 0.52,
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
  const tireRubberTex = createTireRubberTexture();
  const clothNormalMap = createClothNormalMap();
  createdTextures.push(tireRubberTex, clothNormalMap);

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tireRubberTex,
    metalness: 0.04,
    roughness: 0.88,
  });
  const rotorTex = createRotorTexture();
  createdTextures.push(rotorTex);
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

  const jerseyClothTex =
    chestSkin === 'spiderman'
      ? createSpiderWebTexture()
      : chestSkin === 'hulk'
      ? createHulkChestTexture()
      : chestSkin === 'vaquero'
      ? createVaqueroPlaidTexture()
      : createTorsoJerseyTexture(effectiveChestJerseyColor, effectiveChestAccentColor, chestSkin);
  const sleeveClothTex =
    chestSkin === 'spiderman'
      ? createSpiderWebTexture()
      : chestSkin === 'hulk'
      ? createHulkChestTexture()
      : chestSkin === 'vaquero'
      ? createVaqueroPlaidTexture()
      : createClothWeaveTexture(effectiveChestJerseyColor, false);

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
  const shortsClothTex = createClothWeaveTexture(effectiveShortsColor, true);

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
    headSkinTex,
    armSkinTex,
    legSkinTex,
    footSkinTex,
    faceSkinTex
  );

  const torsoJerseyMat = new THREE.MeshPhysicalMaterial({
    map: jerseyClothTex,
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xffffff,
    metalness: chestSkin === 'spiderman' || chestSkin === 'superman' ? 0.1 : 0.02,
    roughness: chestSkin === 'hulk' ? 0.56 : 0.78,
    sheen: chestSkin === 'hulk' ? 0 : 0.35,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color('#fef3c7'),
  });
  const jerseyMat = new THREE.MeshPhysicalMaterial({
    map: sleeveClothTex,
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xffffff,
    metalness: chestSkin === 'spiderman' || chestSkin === 'superman' ? 0.1 : 0.02,
    roughness: chestSkin === 'hulk' ? 0.56 : 0.78,
    sheen: chestSkin === 'hulk' ? 0 : 0.35,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color('#fef3c7'),
  });
  const jerseyAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(effectiveChestAccentColor),
    metalness: 0.14,
    roughness: 0.52,
  });
  const shortsMat = new THREE.MeshPhysicalMaterial({
    map: shortsClothTex,
    normalMap: clothNormalMap,
    normalScale: new THREE.Vector2(0.5, 0.5),
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.86,
    sheen: 0.25,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#cbd5e1'),
  });
  const headSkinMat = new THREE.MeshStandardMaterial({
    map: headSkinTex,
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.56,
  });
  const armSkinMat = new THREE.MeshStandardMaterial({
    map: armSkinTex,
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.56,
  });
  const legSkinMat = new THREE.MeshStandardMaterial({
    map: legSkinTex,
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.56,
  });
  const footSkinMat = new THREE.MeshStandardMaterial({
    map: footSkinTex,
    color: 0xffffff,
    metalness: 0.02,
    roughness: 0.58,
  });
  const faceSkinMat = new THREE.MeshStandardMaterial({
    map: faceSkinTex,
    color: 0xffffff,
    metalness: headSkin === 'spiderman' ? 0.08 : 0.02,
    roughness: headSkin === 'spiderman' ? 0.62 : 0.54,
  });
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
    metalness: 0.04,
    roughness: 0.86,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.helmetColor),
    metalness: rider.helmetStyle === 'urban' ? 0.06 : 0.24,
    roughness: rider.helmetStyle === 'urban' ? 0.78 : 0.24,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.visorColor),
    roughness: 0.14,
    metalness: 0.78,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color:
      shoesSkin === 'spiderman' || shoesSkin === 'superman'
        ? 0xdc2626
        : shoesSkin === 'policia'
        ? 0x090d14
        : shoesSkin === 'hulk'
        ? 0x4d8b31
        : shoesSkin === 'vaquero'
        ? 0x7c2d12
        : 0x111827,
    metalness: shoesSkin === 'policia' ? 0.24 : 0.08,
    roughness: shoesSkin === 'policia' ? 0.24 : shoesSkin === 'vaquero' ? 0.52 : 0.72,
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
        : 0xf8fafc,
    metalness: 0.04,
    roughness: 0.68,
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
  // REALISTIC ANATOMICAL CYCLIST (Sculpted Lathe torso/calves/shorts, textured
  // human face + 3D nose/ears/hair, street cap or helmet, articulated fingers,
  // and level-pedal skate/cycling sneakers)
  // ===========================================================================
  const riderRoot = new THREE.Group();
  tiltGroup.add(riderRoot);

  const torsoBaseY = saddleY + 0.03;
  const torsoBaseZ = 0.28;
  const riderTorso = new THREE.Group();
  riderTorso.position.set(0, torsoBaseY, torsoBaseZ);
  riderRoot.add(riderTorso);

  // Sculpted pelvis & themed shorts/waistband/belt
  const pelvisMat =
    legsSkin === 'superman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65, metalness: 0.08 })
      : shortsMat;
  const pelvis = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 16, 12),
    pelvisMat
  );
  pelvis.scale.set(
    legsSkin === 'hulk' ? 1.4 : 1.24,
    0.78,
    legsSkin === 'hulk' ? 1.02 : 0.92
  );
  pelvis.position.set(0, 0.025, 0.005);
  pelvis.rotation.x = -0.32;
  pelvis.castShadow = true;
  riderTorso.add(pelvis);

  if (legsSkin === 'superman' || legsSkin === 'policia' || legsSkin === 'vaquero') {
    const beltColor =
      legsSkin === 'superman' ? 0xfacc15 : legsSkin === 'policia' ? 0x0f172a : 0x78350f;
    const buckleColor = legsSkin === 'superman' ? 0xfef08a : 0xfacc15;
    const beltMat = new THREE.MeshStandardMaterial({
      color: beltColor,
      metalness: legsSkin === 'superman' ? 0.55 : 0.2,
      roughness: legsSkin === 'superman' ? 0.25 : 0.6,
    });
    const buckleMat = new THREE.MeshStandardMaterial({
      color: buckleColor,
      metalness: 0.85,
      roughness: 0.2,
    });
    const beltRing = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.016, 8, 22), beltMat);
    beltRing.rotation.x = Math.PI / 2 - 0.32;
    beltRing.scale.set(1.16, 0.88, 1);
    beltRing.position.set(0, 0.068, -0.01);
    riderTorso.add(beltRing);

    const buckle = new THREE.Mesh(
      legsSkin === 'vaquero'
        ? new THREE.CylinderGeometry(0.03, 0.03, 0.015, 16)
        : new THREE.BoxGeometry(0.044, 0.032, 0.016),
      buckleMat
    );
    if (legsSkin === 'vaquero') {
      buckle.rotation.x = Math.PI / 2 - 0.32;
    } else {
      buckle.rotation.x = -0.32;
    }
    buckle.position.set(0, 0.04, -0.125);
    riderTorso.add(buckle);

    if (legsSkin === 'policia') {
      for (const side of [-1, 1]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.055), beltMat);
        pouch.position.set(side * 0.148, 0.05, 0.01);
        riderTorso.add(pouch);
      }
    }
  }

  // Forward athletic lean angle (-X rotation tilts +Y forward toward -Z handlebars!)
  const leanPitch = barOpt.isDrop ? 0.7 : 0.56;
  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0.055, -0.02);
  spineGroup.rotation.x = -leanPitch;
  riderTorso.add(spineGroup);

  const isHulkChest = chestSkin === 'hulk';

  // Smooth anatomical Lathe torso (waist -> ribcage -> broad pecs/lats -> shoulder trap slope -> neck)
  const torsoProfile = [
    new THREE.Vector2(0.095, 0.0),
    new THREE.Vector2(0.092, 0.075),
    new THREE.Vector2(0.105, 0.165),
    new THREE.Vector2(0.126, 0.275),
    new THREE.Vector2(0.132, 0.355),
    new THREE.Vector2(0.116, 0.402),
    new THREE.Vector2(0.062, 0.436),
    new THREE.Vector2(0.048, 0.442),
  ];
  const sculptedTorso = new THREE.Mesh(
    new THREE.LatheGeometry(torsoProfile, 24),
    torsoJerseyMat
  );
  sculptedTorso.scale.set(
    isHulkChest ? 1.48 : 1.22,
    isHulkChest ? 1.05 : 1,
    isHulkChest ? 0.96 : 0.8
  );
  sculptedTorso.castShadow = true;
  spineGroup.add(sculptedTorso);

  // Sculpted shirt hem cuff & rolled crewneck collar
  const shirtHemMat = isHulkChest
    ? new THREE.MeshStandardMaterial({ color: 0x6d28d9, roughness: 0.9 })
    : jerseyMat;
  const shirtHem = new THREE.Mesh(
    new THREE.TorusGeometry(0.098, isHulkChest ? 0.02 : 0.012, 8, 22),
    shirtHemMat
  );
  shirtHem.rotation.x = Math.PI / 2;
  shirtHem.scale.set(isHulkChest ? 1.42 : 1.2, isHulkChest ? 0.94 : 0.8, 1);
  shirtHem.position.set(0, 0.015, 0);
  spineGroup.add(shirtHem);

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.056, 0.014, 10, 20),
    isHulkChest
      ? armSkinMat
      : chestSkin === 'vaquero'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72 })
      : jerseyMat
  );
  collar.rotation.x = Math.PI / 2 + 0.18;
  collar.scale.set(isHulkChest ? 1.24 : 1.08, 0.92, 1);
  collar.position.set(0, 0.438, -0.008);
  spineGroup.add(collar);

  // Contoured Enduro Hydration Trail Backpack (for Standard Cyclists) + Pocket Trim
  if (!isHulkChest && chestSkin !== 'superman') {
    if (!chestSkin) {
      const packShellMat = new THREE.MeshStandardMaterial({
        color: 0x161b26,
        roughness: 0.72,
        metalness: 0.12,
      });
      const packAccentMat = new THREE.MeshStandardMaterial({
        color: effectiveChestAccentColor,
        roughness: 0.48,
        metalness: 0.25,
      });

      // Ergonomic sculpted backpack side-profile extruded with smooth bevels
      const packShape = new THREE.Shape();
      packShape.moveTo(0, 0.08);
      packShape.quadraticCurveTo(0.072, 0.088, 0.084, 0.165);
      packShape.quadraticCurveTo(0.088, 0.285, 0.054, 0.365);
      packShape.quadraticCurveTo(0.025, 0.398, 0, 0.388);
      packShape.lineTo(0, 0.08);
      const packGeo = new THREE.ExtrudeGeometry(packShape, {
        depth: 0.19,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.016,
        bevelSegments: 3,
      });
      packGeo.translate(0, 0, -0.095);
      packGeo.rotateY(-Math.PI / 2);
      const packMesh = new THREE.Mesh(packGeo, packShellMat);
      packMesh.position.set(0, 0.01, 0.092);
      packMesh.castShadow = true;
      spineGroup.add(packMesh);

      // Sleek vertical hydration pack accent piping & compression strap
      const strapBar = new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.016, 0.028), packAccentMat);
      strapBar.position.set(0, 0.255, 0.192);
      spineGroup.add(strapBar);

      // Sculpted shoulder straps curving from pack top over shoulders
      for (const side of [-1, 1] as const) {
        spineGroup.add(
          makeCurvedTube(
            [
              new THREE.Vector3(side * 0.068, 0.378, 0.095),
              new THREE.Vector3(side * 0.098, 0.415, -0.01),
              new THREE.Vector3(side * 0.088, 0.285, -0.106),
              new THREE.Vector3(side * 0.112, 0.145, 0.02),
            ],
            0.014,
            packShellMat,
            10,
            6,
            false
          )
        );
      }
      // Sternum chest buckle connecting shoulder straps cleanly
      const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.018, 0.016), packAccentMat);
      sternum.position.set(0, 0.288, -0.112);
      spineGroup.add(sternum);
    } else {
      const rearPockets = new THREE.Mesh(
        new THREE.BoxGeometry(0.162, 0.072, 0.022),
        chestSkin === 'spiderman'
          ? new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.7 })
          : shortsMat
      );
      rearPockets.position.set(0, 0.085, 0.086);
      spineGroup.add(rearPockets);
    }
  }

  // Chest-specific hero/uniform 3D accessories & emblems
  if (chestSkin === 'spiderman' || chestSkin === 'superman' || chestSkin === 'policia') {
    const emblemTex = createChestEmblemTexture(chestSkin);
    createdTextures.push(emblemTex);
    const emblemMat = new THREE.MeshStandardMaterial({
      map: emblemTex,
      transparent: true,
      roughness: 0.45,
      metalness: chestSkin === 'policia' ? 0.55 : 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });

    if (chestSkin === 'policia') {
      const tieMat = new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.55 });
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.24, 0.016), tieMat);
      tie.position.set(0, 0.295, -0.105);
      spineGroup.add(tie);

      const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.052), emblemMat);
      badge.rotation.y = Math.PI;
      badge.position.set(-0.074, 0.35, -0.106);
      spineGroup.add(badge);

      const radioMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45 });
      const radio = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.028), radioMat);
      radio.position.set(0.105, 0.38, -0.052);
      spineGroup.add(radio);
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 6), radioMat);
      antenna.position.set(0.112, 0.425, -0.052);
      spineGroup.add(antenna);
    } else {
      const crest = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.11), emblemMat);
      crest.rotation.order = 'YXZ';
      crest.rotation.y = Math.PI;
      crest.rotation.x = 0.08;
      crest.position.set(0, 0.34, -0.113);
      spineGroup.add(crest);
    }
  }

  if (chestSkin === 'superman') {
    const capeMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const capeShape = new THREE.Shape();
    capeShape.moveTo(-0.15, 0);
    capeShape.lineTo(0.15, 0);
    capeShape.quadraticCurveTo(0.24, -0.34, 0.29, -0.62);
    capeShape.quadraticCurveTo(0, -0.66, -0.29, -0.62);
    capeShape.quadraticCurveTo(-0.24, -0.34, -0.15, 0);
    const capeMesh = new THREE.Mesh(new THREE.ShapeGeometry(capeShape), capeMat);
    capeMesh.position.set(0, 0.42, 0.075);
    capeMesh.rotation.x = 0.38;
    capeMesh.castShadow = true;
    spineGroup.add(capeMesh);

    const claspMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.85,
      roughness: 0.2,
    });
    for (const side of [-1, 1]) {
      const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), claspMat);
      clasp.position.set(side * 0.125, 0.415, 0.02);
      spineGroup.add(clasp);
    }
  }

  if (chestSkin === 'vaquero') {
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      roughness: 0.68,
      metalness: 0.08,
    });
    for (const side of [-1, 1]) {
      const vestPanel = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.29, 0.165), leatherMat);
      vestPanel.position.set(side * 0.085, 0.23, 0);
      spineGroup.add(vestPanel);
    }
    const bandanaMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72 });
    const bandanaFront = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.082, 4), bandanaMat);
    bandanaFront.rotation.z = Math.PI;
    bandanaFront.rotation.y = Math.PI / 4;
    bandanaFront.position.set(0, 0.395, -0.075);
    spineGroup.add(bandanaFront);
  }

  // Realistic Neck + Proportioned Sculpted Head (Eyes, Eyebrows, 3D Nose, Lips, Ears, Hair & Pro Helmet/Goggles)
  const neckMat =
    headSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.68 })
      : headSkin
      ? headSkinMat
      : chestSkin === 'hulk'
      ? armSkinMat
      : headSkinMat;
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(
      headSkin === 'hulk' ? 0.056 : 0.042,
      headSkin === 'hulk' ? 0.068 : 0.052,
      0.115,
      14
    ),
    neckMat
  );
  neck.position.set(0, 0.478, -0.01);
  neck.rotation.x = 0.24;
  spineGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, -0.032);
  headGroup.rotation.x = leanPitch - 0.1;
  spineGroup.add(headGroup);

  const cranium = new THREE.Mesh(
    new THREE.SphereGeometry(0.084, 24, 18),
    faceSkinMat
  );
  cranium.rotation.y = Math.PI / 2;
  cranium.scale.set(
    headSkin === 'hulk' ? 1.16 : 1.0,
    headSkin === 'hulk' ? 1.18 : 1.12,
    headSkin === 'hulk' ? 0.98 : 0.9
  );
  cranium.castShadow = true;
  headGroup.add(cranium);

  if (headSkin === 'spiderman') {
    // Raised 3D spider-lenses over mask for sharp side-angle silhouette
    const eyeRimMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.5 });
    const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false });
    for (const side of [-1, 1] as const) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.021, 0.008), eyeRimMat);
      rim.position.set(side * 0.032, 0.01, -0.078);
      rim.rotation.z = side * 0.3;
      rim.rotation.y = -side * 0.28;
      headGroup.add(rim);

      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.013, 0.009), eyeWhiteMat);
      lens.position.set(side * 0.032, 0.01, -0.08);
      lens.rotation.z = side * 0.3;
      lens.rotation.y = -side * 0.28;
      headGroup.add(lens);
    }
  } else {
    // Sculpted jawline & chin blend
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), headSkinMat);
    jaw.scale.set(
      headSkin === 'hulk' ? 1.14 : 0.84,
      headSkin === 'hulk' ? 1.04 : 0.96,
      headSkin === 'hulk' ? 1.04 : 0.94
    );
    jaw.position.set(0, -0.052, -0.02);
    headGroup.add(jaw);

    // 3D Nose bridge & tip
    const noseBridge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.013, 0.038, 10),
      headSkinMat
    );
    noseBridge.position.set(0, -0.004, -0.084);
    noseBridge.rotation.x = -0.34;
    headGroup.add(noseBridge);

    const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), headSkinMat);
    noseTip.scale.set(headSkin === 'hulk' ? 1.35 : 1.05, 0.85, 1.05);
    noseTip.position.set(0, -0.019, -0.092);
    headGroup.add(noseTip);

    // 3D Sculpted Ears on both sides
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), headSkinMat);
      ear.scale.set(0.42, 1.15, 0.72);
      ear.position.set(side * (headSkin === 'hulk' ? 0.092 : 0.081), -0.006, 0.006);
      ear.rotation.y = side * 0.18;
      headGroup.add(ear);
    }

    // Hair volume at nape & temples
    const napeHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.084, 16, 10, 0, Math.PI * 2, 0.15, Math.PI * 0.55),
      hairMat
    );
    napeHair.position.set(0, 0.004, 0.018);
    napeHair.scale.set(headSkin === 'hulk' ? 1.08 : 0.95, 1.02, 1.02);
    headGroup.add(napeHair);
  }

  if (headSkin === 'spiderman') {
    // Full-head mask already rendered above
  } else if (headSkin === 'superman') {
    // Full swept dark hero hair + iconic S-curl lock across forehead
    const topHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.094, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      hairMat
    );
    topHair.position.set(0, 0.022, 0.004);
    topHair.scale.set(0.99, 1.02, 0.96);
    headGroup.add(topHair);

    const sCurl = new THREE.Mesh(
      new THREE.TorusGeometry(0.016, 0.0055, 6, 14, Math.PI * 1.25),
      hairMat
    );
    sCurl.position.set(0.008, 0.046, -0.083);
    sCurl.rotation.z = -0.7;
    headGroup.add(sCurl);
  } else if (headSkin === 'hulk') {
    // Thick fierce green brow ridge + spiky jet-black Hulk hair tufts
    const browRidge = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.018, 0.026), headSkinMat);
    browRidge.position.set(0, 0.026, -0.084);
    headGroup.add(browRidge);

    const spikeOffsets: [number, number, number, number][] = [
      [0, 0.112, -0.015, 0.2],
      [-0.042, 0.105, -0.01, 0.3],
      [0.042, 0.105, -0.01, -0.3],
      [-0.065, 0.086, 0.012, 0.45],
      [0.065, 0.086, 0.012, -0.45],
      [0, 0.102, 0.032, 0],
    ];
    for (const [sx, sy, sz, rz] of spikeOffsets) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.068, 6), hairMat);
      tuft.position.set(sx, sy, sz);
      tuft.rotation.z = rz;
      tuft.rotation.x = -0.15;
      headGroup.add(tuft);
    }
  } else if (headSkin === 'policia') {
    // Official Navy 8-Point Police Cap + Glossy Black Visor + Gold Shield + Aviator Sunglasses
    const policeNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.62 });
    const patentBlackMat = new THREE.MeshStandardMaterial({
      color: 0x090d14,
      roughness: 0.18,
      metalness: 0.25,
    });
    const goldBrassMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.85,
      roughness: 0.22,
    });

    const capProfile = [
      new THREE.Vector2(0.096, -0.005),
      new THREE.Vector2(0.098, 0.028),
      new THREE.Vector2(0.116, 0.068),
      new THREE.Vector2(0.112, 0.092),
      new THREE.Vector2(0.0, 0.098),
    ];
    const policeCrown = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 22), policeNavyMat);
    policeCrown.position.set(0, 0.03, 0.006);
    policeCrown.rotation.x = -0.08;
    policeCrown.castShadow = true;
    headGroup.add(policeCrown);

    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.099, 0.099, 0.024, 20), patentBlackMat);
    capBand.position.set(0, 0.044, 0.005);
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
    visorMesh.position.set(0, 0.036, -0.068);
    headGroup.add(visorMesh);

    const capBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.008, 8), goldBrassMat);
    capBadge.rotation.x = Math.PI / 2 - 0.18;
    capBadge.position.set(0, 0.075, -0.104);
    headGroup.add(capBadge);

    // Tactical aviator sunglasses
    const bridgeBar = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.005, 0.008), goldBrassMat);
    bridgeBar.position.set(0, 0.012, -0.088);
    headGroup.add(bridgeBar);
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.024, 0.01), patentBlackMat);
      lens.position.set(side * 0.03, 0.004, -0.088);
      headGroup.add(lens);
    }
  } else if (headSkin === 'vaquero') {
    // Classic Cowboy Hat (Sombrero Texano) with curved wide brim, pinched crown & leather band
    const hatSuedeMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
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
    const hatCrown = new THREE.Mesh(new THREE.LatheGeometry(hatProfile, 22), hatSuedeMat);
    hatCrown.position.set(0, 0.034, 0.006);
    hatCrown.scale.set(0.96, 1, 1.1);
    hatCrown.castShadow = true;
    headGroup.add(hatCrown);

    const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.009, 8, 22), hatBandMat);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.scale.set(0.98, 1.12, 1);
    hatBand.position.set(0, 0.044, 0.006);
    headGroup.add(hatBand);

    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.188, 0.194, 0.008, 28), hatSuedeMat);
    hatBrim.scale.set(0.92, 1, 1.12);
    hatBrim.position.set(0, 0.036, 0.004);
    hatBrim.rotation.x = -0.06;
    hatBrim.castShadow = true;
    headGroup.add(hatBrim);

    // Side curled cowboy brim wings
    for (const side of [-1, 1]) {
      const brimCurl = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.009, 0.24), hatSuedeMat);
      brimCurl.position.set(side * 0.162, 0.048, 0.004);
      brimCurl.rotation.z = side * 0.38;
      headGroup.add(brimCurl);
    }

    const hatBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.018, 0.022), brassMat);
    hatBuckle.position.set(-0.095, 0.045, -0.015);
    headGroup.add(hatBuckle);
  } else if (rider.helmetStyle === 'urban') {
    // Realistic 6-panel Street Flat-Brim Cap (Gorra Urbana like the reference capture!)
    const capProfile = [
      new THREE.Vector2(0.095, -0.008),
      new THREE.Vector2(0.095, 0.035),
      new THREE.Vector2(0.084, 0.072),
      new THREE.Vector2(0.056, 0.096),
      new THREE.Vector2(0.0, 0.104),
    ];
    const capCrown = new THREE.Mesh(
      new THREE.LatheGeometry(capProfile, 22),
      helmetMat
    );
    capCrown.position.set(0, 0.022, 0.004);
    capCrown.rotation.x = -0.1;
    capCrown.scale.set(0.94, 1, 1.05);
    capCrown.castShadow = true;
    headGroup.add(capCrown);

    // Top cap button
    const capButton = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), helmetMat);
    capButton.position.set(0, 0.125, 0.014);
    headGroup.add(capButton);

    // Sculpted Flat-Brim Peak (ExtrudeGeometry arc forward toward -Z)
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
    capBrim.position.set(0, 0.038, -0.068);
    capBrim.castShadow = true;
    headGroup.add(capBrim);

    // Front embroidered emblem on cap crown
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
    capBadge.position.set(0, 0.066, -0.098);
    headGroup.add(capBadge);

    // Sleek dark sport wrap sunglasses on street rider
    const shadeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.022, 16, 1, true, Math.PI * 0.77, Math.PI * 0.46),
      visorMat
    );
    shadeLens.position.set(0, 0.012, -0.004);
    headGroup.add(shadeLens);
  } else {
    // Sculpted Modern Enduro / Aero / Full-Face Helmet + Wrap Goggles + Y-Chin Straps
    const shellScaleZ = rider.helmetStyle === 'aero' ? 1.28 : 1.16;
    const helmetShell = new THREE.Mesh(
      new THREE.SphereGeometry(0.102, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
      helmetMat
    );
    helmetShell.position.set(0, 0.022, 0.008);
    helmetShell.rotation.x = -0.1;
    helmetShell.scale.set(0.96, 0.94, shellScaleZ);
    helmetShell.castShadow = true;
    headGroup.add(helmetShell);

    // Sleek lower rear occipital cradle & vents
    const rearCradle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.072, 0.044, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9),
      carbonMat
    );
    rearCradle.position.set(0, -0.012, 0.022);
    headGroup.add(rearCradle);

    for (const vx of [-0.036, 0, 0.036]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.015, 0.135), carbonMat);
      vent.position.set(vx, 0.095, 0.012);
      headGroup.add(vent);
    }

    // Y-chin helmet strap webbing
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
      // Sculpted beveled moto/MTB peak visor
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
      peakMesh.position.set(0, 0.072, -0.068);
      peakMesh.castShadow = true;
      headGroup.add(peakMesh);
    }

    if (rider.helmetStyle === 'fullface') {
      // Full-face reinforced chin guard + front breath intake grille
      const chinbar = new THREE.Mesh(
        new THREE.TorusGeometry(0.092, 0.019, 10, 20, Math.PI),
        helmetMat
      );
      chinbar.rotation.x = Math.PI / 2 + 0.18;
      chinbar.rotation.z = Math.PI;
      chinbar.position.set(0, -0.05, -0.024);
      chinbar.castShadow = true;
      headGroup.add(chinbar);

      const chinVent = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.026, 0.028), carbonMat);
      chinVent.position.set(0, -0.048, -0.106);
      headGroup.add(chinVent);
    }

    // Wrap-around Curved MTB Goggles / Aero Cycling Shield + Elastic Goggle Strap
    const goggleGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(rider.visorColor),
      metalness: 0.45,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const goggleRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.036, 20, 1, true, Math.PI * 0.72, Math.PI * 0.56),
      carbonMat
    );
    goggleRim.position.set(0, 0.012, -0.004);
    headGroup.add(goggleRim);

    const goggleLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.092, 0.092, 0.028, 20, 1, true, Math.PI * 0.75, Math.PI * 0.5),
      goggleGlassMat
    );
    goggleLens.position.set(0, 0.012, -0.005);
    headGroup.add(goggleLens);

    const goggleStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.098, 0.01, 6, 24),
      visorMat
    );
    goggleStrap.rotation.x = Math.PI / 2 - 0.06;
    goggleStrap.scale.set(1.0, shellScaleZ * 0.96, 1);
    goggleStrap.position.set(0, 0.016, 0.008);
    headGroup.add(goggleStrap);
  }

  // Articulated Muscular 2-Segment Arms (shoulder -> short/long sleeve -> bicep -> forearm -> palm + 4 fingers + thumb)
  interface ArmStrikeRig {
    side: -1 | 1;
    shoulderPivot: THREE.Group;
    forearmPivot: THREE.Group;
  }
  const armRigs: ArmStrikeRig[] = [];

  const hasLongSleeves =
    chestSkin === 'spiderman' || chestSkin === 'superman' || chestSkin === 'policia';
  const spiderSleeveBlueMat =
    chestSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72 })
      : jerseyMat;
  const handMat =
    chestSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 })
      : armSkinMat;
  const armScale = isHulkChest ? 1.28 : 1.0;

  const isStandardKit = !chestSkin;
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.76,
    metalness: 0.08,
  });
  const gloveMat =
    chestSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 })
      : isStandardKit
      ? padMat
      : armSkinMat;

  for (const side of [-1, 1] as const) {
    // Shoulder socket matched directly to sculpted torso shoulder edge
    const shoulder = new THREE.Vector3(
      side * (isHulkChest ? 0.195 : 0.168),
      0.055 + Math.cos(leanPitch) * 0.375,
      -0.02 - Math.sin(leanPitch) * 0.375
    );
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.copy(shoulder);
    riderTorso.add(shoulderPivot);

    const deltoid = new THREE.Mesh(
      new THREE.SphereGeometry(0.055 * armScale, 14, 10),
      isHulkChest ? armSkinMat : jerseyMat
    );
    deltoid.scale.set(0.95, 1.05, 1.0);
    shoulderPivot.add(deltoid);

    // Exact grip position in tiltGroup -> converted into riderTorso space
    const flare = barOpt.id === 'flared-gravel' ? 0.04 * side : 0;
    const gripLocalX = barOpt.isDrop
      ? side * halfBar + flare * 0.35
      : side * Math.min(0.32, halfBar * 0.84);
    const gripLocalY = barOpt.isDrop
      ? stemFront.y - 0.015
      : stemFront.y + barOpt.rise * 0.41;
    const gripLocalZ = barOpt.isDrop ? stemFront.z - 0.075 : stemFront.z + 0.025;

    const wrist = new THREE.Vector3(
      gripLocalX,
      headTop.y + gripLocalY - torsoBaseY + 0.018,
      headTop.z + gripLocalZ - torsoBaseZ + 0.026
    );

    const elbow = new THREE.Vector3()
      .addVectors(shoulder, wrist)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(side * 0.045, -0.068, 0.07));

    const relElbow = elbow.clone().sub(shoulder);
    const relSleeveEnd = new THREE.Vector3().lerpVectors(
      new THREE.Vector3(0, 0, 0),
      relElbow,
      hasLongSleeves ? 1.0 : chestSkin === 'vaquero' ? 0.65 : 0.56
    );

    // Draped sleeve + bicep/tricep (or full Hulk bare green arm / hero long sleeves)
    const upperSleeveMat = isHulkChest ? armSkinMat : jerseyMat;
    const sleeveMesh = makeTaperedSegment(
      new THREE.Vector3(0, 0, 0),
      relSleeveEnd,
      0.056 * armScale,
      (hasLongSleeves ? 0.043 : 0.051) * armScale,
      upperSleeveMat
    );
    shoulderPivot.add(sleeveMesh);
    if (!hasLongSleeves) {
      const bicepMesh = makeTaperedSegment(
        relSleeveEnd,
        relElbow,
        0.042 * armScale,
        0.036 * armScale,
        armSkinMat
      );
      shoulderPivot.add(bicepMesh);
    }

    const elbowJoint = new THREE.Mesh(
      new THREE.SphereGeometry(isStandardKit ? 0.043 : 0.036 * armScale, 12, 10),
      hasLongSleeves ? spiderSleeveBlueMat : isStandardKit ? padMat : armSkinMat
    );
    elbowJoint.position.copy(relElbow);
    shoulderPivot.add(elbowJoint);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.copy(relElbow);
    shoulderPivot.add(forearmPivot);

    const relWrist = wrist.clone().sub(elbow);
    const forearmMat = hasLongSleeves ? spiderSleeveBlueMat : armSkinMat;
    const forearmMesh = makeTaperedSegment(
      new THREE.Vector3(0, 0, 0),
      relWrist,
      0.038 * armScale,
      0.025 * armScale,
      forearmMat
    );
    forearmPivot.add(forearmMesh);

    if (isStandardKit) {
      const padCuff = makeTaperedSegment(
        new THREE.Vector3(0, 0, 0),
        relWrist.clone().multiplyScalar(0.28),
        0.041,
        0.037,
        padMat,
        false
      );
      forearmPivot.add(padCuff);
    }

    // Sculpted Anatomical Hand + Cycling Gloves + 4 Fingers + Thumb gripping the handlebar
    const handGroup = new THREE.Group();
    handGroup.position.set(
      gripLocalX - elbow.x,
      headTop.y + gripLocalY - torsoBaseY - elbow.y,
      headTop.z + gripLocalZ - torsoBaseZ - elbow.z
    );

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.03 * (isHulkChest ? 1.18 : 1), 12, 10), gloveMat);
    palm.scale.set(1.05, 0.62, 1.12);
    palm.position.set(0, 0.011, 0.012);
    handGroup.add(palm);

    // 4 individual fingers wrapped smoothly around the bar grip
    const fingerGeo = new THREE.CapsuleGeometry(0.0072 * (isHulkChest ? 1.15 : 1), 0.024, 4, 6);
    for (let f = 0; f < 4; f++) {
      const fx = (f - 1.5) * 0.0135;
      const finger = new THREE.Mesh(fingerGeo, handMat);
      finger.position.set(fx, -0.001, -0.017);
      finger.rotation.x = 0.72;
      handGroup.add(finger);
    }

    const thumb = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0085 * (isHulkChest ? 1.15 : 1), 0.022, 4, 6),
      handMat
    );
    thumb.position.set(-side * 0.026, 0.005, -0.002);
    thumb.rotation.z = side * 0.55;
    thumb.rotation.x = 0.45;
    handGroup.add(thumb);

    forearmPivot.add(handGroup);

    armRigs.push({ side, shoulderPivot, forearmPivot });
  }

  // ===========================================================================
  // ARTICULATED 2-BONE IK LEGS + SHORTS/PANTS + SCULPTED CALVES + SHOES/BOOTS
  // ===========================================================================
  const hipY = saddleY - 0.015;
  const hipZ = 0.27;
  const thighLen = 0.39;
  const shinLen = 0.38;

  // Build realistic skate/BMX sneaker or boot side profile extruded & trimmed with sole
  const isBareHulkFeet = shoesSkin === 'hulk';
  const isTallBoot =
    shoesSkin === 'superman' ||
    shoesSkin === 'policia' ||
    shoesSkin === 'vaquero' ||
    shoesSkin === 'spiderman';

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
  const sneakerUpperGeo = new THREE.ExtrudeGeometry(sneakerBodyShape, {
    depth: isBareHulkFeet ? 0.095 : 0.072,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  sneakerUpperGeo.translate(0, 0, isBareHulkFeet ? -0.0475 : -0.036);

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
  const sneakerSoleGeo = new THREE.ExtrudeGeometry(sneakerSoleShape, {
    depth: isBareHulkFeet ? 0.098 : 0.078,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  sneakerSoleGeo.translate(0, 0, isBareHulkFeet ? -0.049 : -0.039);

  // Anatomical gastrocnemius calf profile (full upper calf tapering to ankle)
  const legBulk = legsSkin === 'hulk' ? 1.28 : 1.0;
  const calfProfile = [
    new THREE.Vector2(0.03 * legBulk, -shinLen),
    new THREE.Vector2(0.032 * legBulk, -shinLen * 0.78),
    new THREE.Vector2(0.046 * legBulk, -shinLen * 0.44),
    new THREE.Vector2(0.051 * legBulk, -shinLen * 0.28),
    new THREE.Vector2(0.045 * legBulk, -shinLen * 0.1),
    new THREE.Vector2(0.042 * legBulk, 0),
  ];
  const calfLatheGeo = new THREE.LatheGeometry(calfProfile, 14);

  const hasFullPants =
    legsSkin === 'spiderman' ||
    legsSkin === 'superman' ||
    legsSkin === 'policia' ||
    legsSkin === 'vaquero';

  const bootShaftMat =
    shoesSkin === 'vaquero'
      ? new THREE.MeshStandardMaterial({ color: 0x5c210e, roughness: 0.56 })
      : shoeMat;
  const bootTrimMat =
    shoesSkin === 'superman'
      ? new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.5, roughness: 0.3 })
      : shoesSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.6 })
      : shoesSkin === 'policia' || shoesSkin === 'vaquero'
      ? new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.2 })
      : shoeSoleMat;

  const buildLegRig = (sideX: number) => {
    const thighGroup = new THREE.Group();
    thighGroup.position.set(sideX, hipY, hipZ);
    riderRoot.add(thighGroup);

    const upperLegMat = shortsMat;
    const lowerLegMat = hasFullPants ? shortsMat : legSkinMat;

    // Upper thigh (shorts or full pants)
    const shortsLeg = makeTaperedSegment(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -thighLen * (hasFullPants ? 0.96 : 0.72), 0),
      0.072 * legBulk,
      (hasFullPants ? 0.052 : 0.066) * legBulk,
      upperLegMat,
      true
    );
    const lowerThigh = makeTaperedSegment(
      new THREE.Vector3(0, -thighLen * 0.68, 0),
      new THREE.Vector3(0, -thighLen, 0),
      0.052 * legBulk,
      0.043 * legBulk,
      lowerLegMat
    );
    const knee = new THREE.Mesh(
      new THREE.SphereGeometry(0.044 * legBulk, 12, 10),
      lowerLegMat
    );
    knee.scale.set(0.95, 1.0, 1.06);
    knee.position.set(0, -thighLen, -0.005);
    thighGroup.add(shortsLeg, lowerThigh, knee);

    if (legsSkin === 'spiderman') {
      const redStripe = makeTaperedSegment(
        new THREE.Vector3(Math.sign(sideX) * 0.052, -0.04, 0),
        new THREE.Vector3(Math.sign(sideX) * 0.046, -thighLen * 0.85, 0),
        0.015,
        0.012,
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 }),
        false
      );
      thighGroup.add(redStripe);
    }

    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -thighLen, 0);
    thighGroup.add(shinGroup);

    const calf = new THREE.Mesh(calfLatheGeo, lowerLegMat);
    calf.castShadow = true;
    shinGroup.add(calf);

    // Molded Enduro MTB Knee/Shin Guards for trail kits without hero pants
    if (!hasFullPants && legsSkin !== 'hulk') {
      const kneePadCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
        padMat
      );
      kneePadCap.rotation.x = -Math.PI * 0.42;
      kneePadCap.scale.set(0.95, 0.82, 1.32);
      kneePadCap.position.set(0, -0.012, -0.02);
      kneePadCap.castShadow = true;
      shinGroup.add(kneePadCap);

      const kneeStrap = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.006, 6, 16), padMat);
      kneeStrap.rotation.x = Math.PI / 2;
      kneeStrap.position.set(0, -0.045, 0);
      shinGroup.add(kneeStrap);
    }

    if (isTallBoot) {
      const bootShaft = makeTaperedSegment(
        new THREE.Vector3(0, -shinLen * 0.42, 0),
        new THREE.Vector3(0, -shinLen, 0),
        0.052,
        0.036,
        bootShaftMat,
        true
      );
      const bootCollar = new THREE.Mesh(
        new THREE.TorusGeometry(0.052, 0.008, 8, 16),
        bootTrimMat
      );
      bootCollar.rotation.x = Math.PI / 2;
      bootCollar.position.set(0, -shinLen * 0.42, 0);
      shinGroup.add(bootShaft, bootCollar);
    } else if (!isBareHulkFeet) {
      const sock = makeTaperedSegment(
        new THREE.Vector3(0, -shinLen * 0.72, 0),
        new THREE.Vector3(0, -shinLen, 0),
        0.037 * legBulk,
        0.031 * legBulk,
        shoeSoleMat,
        false
      );
      const sockStripe = new THREE.Mesh(
        new THREE.TorusGeometry(0.037 * legBulk, 0.0045, 6, 14),
        jerseyAccentMat
      );
      sockStripe.rotation.x = Math.PI / 2;
      sockStripe.position.set(0, -shinLen * 0.74, 0);
      shinGroup.add(sock, sockStripe);
    }

    const ankleGroup = new THREE.Group();
    ankleGroup.position.set(0, -shinLen, 0);

    const sneakerUpper = new THREE.Mesh(
      sneakerUpperGeo,
      isBareHulkFeet ? footSkinMat : shoeMat
    );
    sneakerUpper.rotation.y = -Math.PI / 2;
    sneakerUpper.castShadow = true;

    const sneakerSole = new THREE.Mesh(sneakerSoleGeo, shoeSoleMat);
    sneakerSole.rotation.y = -Math.PI / 2;
    ankleGroup.add(sneakerUpper, sneakerSole);

    if (isBareHulkFeet) {
      // 5 sculpted gamma-green toes on bare Hulk foot
      for (let t = 0; t < 5; t++) {
        const tx = (t - 2) * 0.017;
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), footSkinMat);
        toe.position.set(tx, -0.01, -0.165);
        toe.scale.set(0.85, 0.85, 1.35);
        ankleGroup.add(toe);
      }
    } else if (!isTallBoot) {
      // White shoelace bars on top of sneaker vamp
      for (let l = 0; l < 3; l++) {
        const lace = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.008, 0.01), shoeSoleMat);
        lace.position.set(0, 0.025 + l * 0.006, -0.088 + l * 0.02);
        ankleGroup.add(lace);
      }
    } else if (shoesSkin === 'vaquero') {
      // Cowboy boot heel spur & brass rowel
      const spurRing = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 6, 12), bootTrimMat);
      spurRing.rotation.y = Math.PI / 2;
      spurRing.position.set(0, -0.012, 0.068);
      ankleGroup.add(spurRing);
    }

    shinGroup.add(ankleGroup);

    return { thighGroup, shinGroup, ankleGroup };
  };

  const leftLeg = buildLegRig(-0.095);
  const rightLeg = buildLegRig(0.095);

  // Solve 2-bone leg IK in the YZ plane so rider's feet smoothly follow the pedals & stay level
  const solveLegIK = (
    thighGroup: THREE.Group,
    shinGroup: THREE.Group,
    ankleGroup: THREE.Group,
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

    thighGroup.rotation.x = thighPitch;
    shinGroup.rotation.x = shinRelPitch;
    // Keep sneaker sole horizontal & planted cleanly on pedal throughout crank rotation
    ankleGroup.rotation.x = -(thighPitch + shinRelPitch) * 0.9;
  };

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
    leftThigh: leftLeg.thighGroup,
    rightThigh: rightLeg.thighGroup,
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

      solveLegIK(leftLeg.thighGroup, leftLeg.shinGroup, leftLeg.ankleGroup, lPedalY + 0.04, lPedalZ);
      solveLegIK(rightLeg.thighGroup, rightLeg.shinGroup, rightLeg.ankleGroup, rPedalY + 0.04, rPedalZ);

      // Keep hands anchored cleanly on bars while body subtly leans & bobs
      const jab =
        elbowStrikeSide !== 0 && elbowStrikeProgress > 0
          ? Math.sin(Math.min(1, Math.max(0, elbowStrikeProgress)) * Math.PI)
          : 0;
      const bob = Math.abs(Math.sin(crankAngle)) * 0.008;
      riderTorso.position.y = torsoBaseY + bob;
      spineGroup.rotation.x = -leanPitch - sprintFactor * 0.1;
      spineGroup.rotation.z = -elbowStrikeSide * jab * 0.22;

      for (const arm of armRigs) {
        if (arm.side === elbowStrikeSide && jab > 0.001) {
          arm.shoulderPivot.rotation.set(
            jab * 0.26,
            -arm.side * jab * 0.38,
            arm.side * jab * 0.92
          );
          arm.forearmPivot.rotation.set(0, arm.side * jab * 0.45, -arm.side * jab * 0.68);
        } else {
          arm.shoulderPivot.rotation.set(0, 0, 0);
          arm.forearmPivot.rotation.set(0, 0, 0);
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
      collar.visible = !enabled;
      neck.visible = !enabled;
      headGroup.visible = !enabled;
    },
    dispose: () => {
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
