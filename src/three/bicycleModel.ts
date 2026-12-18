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

function makeSculptedLimbBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiiStops: ReadonlyArray<[number, number]>,
  material: THREE.Material,
  radialSegs = 12,
  castShadow = true
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const half = len * 0.5;
  const pts = radiiStops.map(([t, r]) => new THREE.Vector2(r, (0.5 - t) * len));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  // t=0 sits at +half (+Y) -> point +Y from b back toward a so a is t=0 and b is t=1
  const upToA = new THREE.Vector3().subVectors(a, b).normalize();
  mesh.quaternion.setFromUnitVectors(_upAxis, upToA);
  mesh.castShadow = castShadow;
  void half;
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
        : new THREE.CylinderGeometry(0.024, 0.024, 0.014, 4),
      buckleMat
    );
    buckle.rotation.x = Math.PI / 2 - 0.32;
    if (legsSkin !== 'vaquero') {
      buckle.rotation.y = Math.PI / 4;
      buckle.scale.set(1.2, 1, 0.85);
    }
    buckle.position.set(0, 0.04, -0.125);
    riderTorso.add(buckle);

    if (legsSkin === 'policia') {
      for (const side of [-1, 1]) {
        const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.021, 0.024, 4, 8), beltMat);
        pouch.scale.set(0.85, 1.0, 1.25);
        pouch.position.set(side * 0.146, 0.052, 0.01);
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

  // Smooth anatomical curved-spine Lathe torso (waist -> ribcage -> broad pecs/lats -> shoulder trap slope -> neck)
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
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 26);
  // Subtle athletic dorsal spinal curve matching natural forward riding arch
  const tPos = torsoGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const ty = tPos.getY(i);
    const tNorm = Math.max(0, Math.min(1, ty / 0.442));
    const spinalArch = Math.sin(tNorm * Math.PI) * 0.022;
    tPos.setZ(i, tPos.getZ(i) + spinalArch);
  }
  torsoGeo.computeVertexNormals();
  const sculptedTorso = new THREE.Mesh(torsoGeo, torsoJerseyMat);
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
        normalMap: clothNormalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.7,
        metalness: 0.12,
      });
      const packAccentMat = new THREE.MeshStandardMaterial({
        color: effectiveChestAccentColor,
        roughness: 0.45,
        metalness: 0.25,
      });
      const hoseMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.3,
        metalness: 0.12,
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

      // Hydration bite-valve drink tube routed over right shoulder strap
      spineGroup.add(
        makeCurvedTube(
          [
            new THREE.Vector3(0.068, 0.378, 0.1),
            new THREE.Vector3(0.105, 0.422, -0.01),
            new THREE.Vector3(0.094, 0.32, -0.114),
            new THREE.Vector3(0.065, 0.275, -0.118),
          ],
          0.0075,
          hoseMat,
          10,
          6,
          false
        )
      );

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

  // Chest-specific hero/uniform 3D accessories (seamless sculpted drape, zero floating planes/boxes)
  if (chestSkin === 'policia') {
    const radioMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42 });
    const lapelMic = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.022, 4, 8), radioMat);
    lapelMic.position.set(0.092, 0.382, -0.056);
    lapelMic.rotation.z = 0.22;
    spineGroup.add(lapelMic);

    spineGroup.add(
      makeCurvedTube(
        [
          new THREE.Vector3(0.092, 0.368, -0.052),
          new THREE.Vector3(0.115, 0.28, -0.042),
          new THREE.Vector3(0.12, 0.12, 0.004),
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
    // Subdivided billowing Kryptonian cape sculpted organically over trapezius & spine
    const capeGeo = new THREE.PlaneGeometry(0.44, 0.68, 10, 12);
    const cPos = capeGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const lx = cPos.getX(i);
      const ly = cPos.getY(i);
      // tDown: 0 at shoulder collar (ly = +0.34), 1 at fluttering bottom hem (ly = -0.34)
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
    capeMesh.position.set(0, 0.095, 0.102);
    capeMesh.rotation.x = 0.16;
    capeMesh.castShadow = true;
    spineGroup.add(capeMesh);

    const claspMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.85,
      roughness: 0.2,
    });
    for (const side of [-1, 1]) {
      const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), claspMat);
      clasp.scale.set(1.1, 0.7, 0.7);
      clasp.position.set(side * 0.118, 0.415, 0.028);
      spineGroup.add(clasp);
    }
  }

  if (chestSkin === 'vaquero') {
    // Softly draped crimson neckerchief folded naturally around collar (zero cone pyramid!)
    const bandanaMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      normalMap: clothNormalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.76,
    });
    const neckWrap = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 8, 20), bandanaMat);
    neckWrap.rotation.x = Math.PI / 2 + 0.2;
    neckWrap.scale.set(1.08, 0.94, 1);
    neckWrap.position.set(0, 0.432, -0.012);
    spineGroup.add(neckWrap);

    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), bandanaMat);
    knot.position.set(0, 0.408, -0.072);
    spineGroup.add(knot);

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
    scarfDrop.position.set(0, 0.406, -0.084);
    scarfDrop.rotation.x = -0.18;
    spineGroup.add(scarfDrop);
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
    // Sculpted almond teardrop Spider-Man lenses projected flush around front ellipsoid contour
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
        // Project smoothly onto cranium ellipsoid surface (rx=0.084, ry=0.094, rz=0.076)
        const nx = vx / 0.084;
        const ny = vy / 0.094;
        const baseZ = -Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny)) * 0.076;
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
    // Full-head mask already contoured above
  } else if (headSkin === 'superman') {
    // Swept hero dark hair crown + sculpted CatmullRom forelock S-curl
    const topHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.094, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      hairMat
    );
    topHair.position.set(0, 0.02, 0.004);
    topHair.scale.set(0.99, 1.04, 0.97);
    headGroup.add(topHair);

    headGroup.add(
      makeCurvedTube(
        [
          new THREE.Vector3(-0.018, 0.068, -0.062),
          new THREE.Vector3(0.005, 0.048, -0.085),
          new THREE.Vector3(0.014, 0.032, -0.082),
          new THREE.Vector3(0.001, 0.038, -0.076),
        ],
        0.0065,
        hairMat,
        12,
        7,
        false
      )
    );
  } else if (headSkin === 'hulk') {
    // Smooth sculpted supraorbital brow ridge + organic wavy wild black hair crown (zero cones!)
    const browCurve = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.094, 6, 10), headSkinMat);
    browCurve.rotation.z = Math.PI / 2;
    browCurve.position.set(0, 0.026, -0.08);
    browCurve.scale.set(1, 0.85, 0.9);
    headGroup.add(browCurve);

    const hulkHairGeo = new THREE.SphereGeometry(0.104, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.58);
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
    hulkHair.position.set(0, 0.02, 0.006);
    hulkHair.scale.set(1.12, 1.05, 1.04);
    hulkHair.castShadow = true;
    headGroup.add(hulkHair);
  } else if (headSkin === 'policia') {
    // Official Navy 8-Point Police Cap + Glossy Black Visor + Gold Shield + Curved Aviator Sunglasses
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

    // Sleek wrap-around aviator sunglasses (no BoxGeometry blocks!)
    const aviatorFrame = new THREE.Mesh(
      new THREE.CylinderGeometry(0.091, 0.091, 0.028, 20, 1, true, Math.PI * 0.74, Math.PI * 0.52),
      goldBrassMat
    );
    aviatorFrame.position.set(0, 0.01, -0.004);
    headGroup.add(aviatorFrame);
    const aviatorGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.092, 0.092, 0.024, 20, 1, true, Math.PI * 0.76, Math.PI * 0.48),
      patentBlackMat
    );
    aviatorGlass.position.set(0, 0.009, -0.005);
    headGroup.add(aviatorGlass);
  } else if (headSkin === 'vaquero') {
    // Classic Cowboy Hat (Sombrero Texano) with true vertex-sculpted curved Stetson felt brim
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
    hatCrown.position.set(0, 0.034, 0.006);
    hatCrown.scale.set(0.96, 1, 1.1);
    hatCrown.castShadow = true;
    headGroup.add(hatCrown);

    const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.009, 8, 22), hatBandMat);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.scale.set(0.98, 1.12, 1);
    hatBand.position.set(0, 0.044, 0.006);
    headGroup.add(hatBand);

    // Sculpted single-piece rolled Stetson brim (side edges curl up cleanly, zero boxes!)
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
    hatBrim.scale.set(0.94, 1, 1.12);
    hatBrim.position.set(0, 0.034, 0.004);
    hatBrim.rotation.x = -0.05;
    hatBrim.castShadow = true;
    headGroup.add(hatBrim);

    const hatBuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.01, 12), brassMat);
    hatBuckle.rotation.z = Math.PI / 2;
    hatBuckle.position.set(-0.094, 0.045, -0.012);
    headGroup.add(hatBuckle);
  } else if (rider.helmetStyle === 'urban') {
    // Realistic 6-panel Street Flat-Brim Cap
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

    const capButton = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), helmetMat);
    capButton.position.set(0, 0.125, 0.014);
    headGroup.add(capButton);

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

    const shadeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.022, 16, 1, true, Math.PI * 0.77, Math.PI * 0.46),
      visorMat
    );
    shadeLens.position.set(0, 0.012, -0.004);
    headGroup.add(shadeLens);
  } else {
    // Sleek Two-Layer Aero/Enduro Pro Cycling Helmet (Dark Inner EPS Foam + Sculpted Grooved Outer Polycarbonate Shell)
    const shellScaleZ = rider.helmetStyle === 'aero' ? 1.28 : 1.16;

    // Inner dark EPS foam liner visible inside carved aero vent grooves
    const epsLiner = new THREE.Mesh(
      new THREE.SphereGeometry(0.097, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.57),
      carbonMat
    );
    epsLiner.position.set(0, 0.021, 0.008);
    epsLiner.rotation.x = -0.1;
    epsLiner.scale.set(0.955, 0.92, shellScaleZ * 0.985);
    headGroup.add(epsLiner);

    // Outer polycarbonate helmet shell with real recessed longitudinal aero vent channels!
    const shellGeo = new THREE.SphereGeometry(0.104, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.57);
    const sPos = shellGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sy = sPos.getY(i);
      const sz = sPos.getZ(i);
      if (sy > 0.028) {
        // Carve 4 sleek longitudinal aero vent grooves along X bands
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
    helmetShell.position.set(0, 0.022, 0.008);
    helmetShell.rotation.x = -0.1;
    helmetShell.scale.set(0.96, 0.94, shellScaleZ);
    helmetShell.castShadow = true;
    headGroup.add(helmetShell);

    // Sleek lower rear occipital cradle & adjustment dial
    const rearCradle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.072, 0.044, 16, 1, false, -Math.PI * 0.45, Math.PI * 0.9),
      carbonMat
    );
    rearCradle.position.set(0, -0.012, 0.022);
    headGroup.add(rearCradle);

    // Y-chin helmet strap webbing + side buckle clasp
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
      peakMesh.position.set(0, 0.072, -0.068);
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
      chinbar.position.set(0, -0.05, -0.024);
      chinbar.castShadow = true;
      headGroup.add(chinbar);

      const chinVent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.026, 0.044, 10),
        carbonMat
      );
      chinVent.rotation.z = Math.PI / 2;
      chinVent.position.set(0, -0.048, -0.104);
      headGroup.add(chinVent);
    }

    // Wrap-around Curved MTB Goggles / Aero Cycling Shield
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
    normalMap: carbonNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.72,
    metalness: 0.12,
  });
  const gloveMat =
    chestSkin === 'spiderman'
      ? new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 })
      : isStandardKit
      ? new THREE.MeshStandardMaterial({
          color: 0x14171f,
          normalMap: leatherNormalMap,
          normalScale: new THREE.Vector2(0.5, 0.5),
          roughness: 0.62,
          metalness: 0.06,
        })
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
      new THREE.SphereGeometry(0.056 * armScale, 14, 10),
      isHulkChest ? armSkinMat : jerseyMat
    );
    deltoid.scale.set(0.95, 1.08, 1.0);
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

    // Draped sculpted sleeve + anatomical bicep/tricep bulge
    const upperSleeveMat = isHulkChest ? armSkinMat : jerseyMat;
    const sleeveMesh = makeSculptedLimbBetween(
      new THREE.Vector3(0, 0, 0),
      relSleeveEnd,
      [
        [0.0, 0.056 * armScale],
        [0.35, 0.055 * armScale],
        [0.85, (hasLongSleeves ? 0.048 : 0.052) * armScale],
        [1.0, (hasLongSleeves ? 0.042 : 0.051) * armScale],
      ],
      upperSleeveMat,
      12
    );
    shoulderPivot.add(sleeveMesh);
    if (!hasLongSleeves) {
      const bicepMesh = makeSculptedLimbBetween(
        relSleeveEnd,
        relElbow,
        [
          [0.0, 0.044 * armScale],
          [0.42, 0.047 * armScale],
          [0.82, 0.039 * armScale],
          [1.0, 0.036 * armScale],
        ],
        armSkinMat,
        12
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
    // Anatomical sculpted forearm (thick brachioradialis belly near elbow tapering down to wrist)
    const forearmMesh = makeSculptedLimbBetween(
      new THREE.Vector3(0, 0, 0),
      relWrist,
      [
        [0.0, 0.037 * armScale],
        [0.24, 0.043 * armScale],
        [0.58, 0.033 * armScale],
        [0.88, 0.026 * armScale],
        [1.0, 0.024 * armScale],
      ],
      forearmMat,
      12
    );
    forearmPivot.add(forearmMesh);

    if (isStandardKit) {
      const padCuff = makeTaperedSegment(
        new THREE.Vector3(0, 0, 0),
        relWrist.clone().multiplyScalar(0.28),
        0.042,
        0.038,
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

    // Upper thigh (sculpted shorts or full pants with natural hem transition)
    const shortsLeg = makeSculptedLimbBetween(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -thighLen * (hasFullPants ? 0.96 : 0.72), 0),
      hasFullPants
        ? [
            [0.0, 0.074 * legBulk],
            [0.45, 0.064 * legBulk],
            [0.85, 0.052 * legBulk],
            [1.0, 0.048 * legBulk],
          ]
        : [
            [0.0, 0.076 * legBulk],
            [0.42, 0.071 * legBulk],
            [0.86, 0.068 * legBulk],
            [1.0, 0.072 * legBulk],
          ],
      upperLegMat,
      14,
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
        0.014,
        0.011,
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
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.76 }),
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
      // Padded ankle collar + athletic sneaker lace bars
      const collarCuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.041, 0.011, 7, 14),
        shoeMat
      );
      collarCuff.rotation.x = Math.PI / 2;
      collarCuff.scale.set(0.95, 1.28, 1);
      collarCuff.position.set(0, 0.022, 0.006);
      ankleGroup.add(collarCuff);

      const laceMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
      for (let l = 0; l < 3; l++) {
        const lace = new THREE.Mesh(new THREE.CapsuleGeometry(0.004, 0.036, 3, 6), laceMat);
        lace.rotation.z = Math.PI / 2;
        lace.position.set(0, 0.027 + l * 0.006, -0.088 + l * 0.02);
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
