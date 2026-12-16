import * as THREE from 'three';
import type { TimeOfDay } from '../types/city';

export interface SkyDomeHandle {
  group: THREE.Group;
  update: (elapsed: number, centerX: number, centerZ: number, timeOfDay: TimeOfDay) => void;
  dispose: () => void;
}

const SKY_PRESETS: Record<
  TimeOfDay,
  {
    topColor: THREE.Color;
    horizonColor: THREE.Color;
    hazeColor: THREE.Color;
    cloudLit: THREE.Color;
    cloudShade: THREE.Color;
    sunColor: THREE.Color;
    sunDir: THREE.Vector3;
    nightFactor: number;
    ridgeFarColor: THREE.Color;
    ridgeMidColor: THREE.Color;
    ridgeNearColor: THREE.Color;
  }
> = {
  morning: {
    topColor: new THREE.Color('#2a63ab'),
    horizonColor: new THREE.Color('#e8dcc6'),
    hazeColor: new THREE.Color('#f7d9aa'),
    cloudLit: new THREE.Color('#fff9ee'),
    cloudShade: new THREE.Color('#97abbf'),
    sunColor: new THREE.Color('#ffdfa3'),
    sunDir: new THREE.Vector3(0.42, 0.34, -0.84).normalize(),
    nightFactor: 0.0,
    ridgeFarColor: new THREE.Color('#8ea2b4'),
    ridgeMidColor: new THREE.Color('#6a8286'),
    ridgeNearColor: new THREE.Color('#4a664b'),
  },
  sunset: {
    topColor: new THREE.Color('#283766'),
    horizonColor: new THREE.Color('#f39c6b'),
    hazeColor: new THREE.Color('#ffbd7a'),
    cloudLit: new THREE.Color('#ffd9b0'),
    cloudShade: new THREE.Color('#6e5370'),
    sunColor: new THREE.Color('#ffaa5c'),
    sunDir: new THREE.Vector3(-0.74, 0.2, -0.64).normalize(),
    nightFactor: 0.12,
    ridgeFarColor: new THREE.Color('#7c677f'),
    ridgeMidColor: new THREE.Color('#5a4b63'),
    ridgeNearColor: new THREE.Color('#3e394a'),
  },
  night: {
    topColor: new THREE.Color('#060b18'),
    horizonColor: new THREE.Color('#16233d'),
    hazeColor: new THREE.Color('#22355c'),
    cloudLit: new THREE.Color('#304368'),
    cloudShade: new THREE.Color('#11192c'),
    sunColor: new THREE.Color('#b8cfff'),
    sunDir: new THREE.Vector3(0.45, 0.65, -0.52).normalize(),
    nightFactor: 1.0,
    ridgeFarColor: new THREE.Color('#15223d'),
    ridgeMidColor: new THREE.Color('#101a30'),
    ridgeNearColor: new THREE.Color('#0b1323'),
  },
};

function createMountainRidgeRing(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  baseY: number,
  freqA: number,
  freqB: number,
  phase: number,
  ampScale: number
): THREE.BufferGeometry {
  const ridgeSegs = 128;
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, ridgeSegs, 1, true);
  geo.translate(0, baseY, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > baseY + 12) {
      const ang = Math.atan2(z, x);
      const ridgeH =
        (68 +
          Math.sin(ang * freqA + phase) * 30 +
          Math.cos(ang * freqB - phase * 1.4) * 18 +
          Math.sin(ang * (freqB * 2.1) + 0.5) * 9) *
        ampScale;
      pos.setY(i, ridgeH);
    } else {
      pos.setY(i, -75);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

export function createRealisticSkyDome(): SkyDomeHandle {
  const group = new THREE.Group();

  const initial = SKY_PRESETS.morning;
  const uniforms = {
    uTime: { value: 0 },
    uTopColor: { value: initial.topColor.clone() },
    uHorizonColor: { value: initial.horizonColor.clone() },
    uHazeColor: { value: initial.hazeColor.clone() },
    uCloudLit: { value: initial.cloudLit.clone() },
    uCloudShade: { value: initial.cloudShade.clone() },
    uSunColor: { value: initial.sunColor.clone() },
    uSunDir: { value: initial.sunDir.clone() },
    uNightFactor: { value: initial.nightFactor },
  };

  const skyGeo = new THREE.SphereGeometry(1220, 40, 26);
  const skyMat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uHazeColor;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShade;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uNightFactor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          val += amp * noise2(p);
          p = rot * p * 2.04 + vec2(11.3, 7.1);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = clamp(dir.y, -0.15, 1.0);
        float horizonT = pow(clamp(1.0 - max(elev, 0.0), 0.0, 1.0), 2.15);

        vec3 sky = mix(uTopColor, uHorizonColor, horizonT);

        // Warm Mie atmospheric scatter & golden sunbeam wash near horizon toward sun
        vec3 sunN = normalize(uSunDir);
        float sunDot = max(dot(dir, sunN), 0.0);
        float mieWash = pow(sunDot, 3.2) * (0.28 + horizonT * 0.42) * (1.0 - uNightFactor * 0.75);
        sky = mix(sky, uHazeColor, clamp(mieWash, 0.0, 0.65));

        float sunHalo = pow(sunDot, 12.0) * 0.34 + pow(sunDot, 96.0) * 0.58;
        float sunDisc = smoothstep(0.9982, 0.9995, sunDot);
        sky += uSunColor * (sunHalo * (1.0 - uNightFactor * 0.6) + sunDisc * 1.4);

        // Subtle starfield at night
        if (uNightFactor > 0.25 && elev > 0.08) {
          vec2 starUv = dir.xz / (elev + 0.35) * 95.0;
          float star = step(0.996, hash21(floor(starUv)));
          float starFade = smoothstep(0.08, 0.35, elev);
          sky += vec3(0.85, 0.92, 1.0) * star * starFade * uNightFactor * 0.9;
        }

        // Soft layered cumulus clouds with warm sunlit rims
        if (elev > 0.02) {
          float planeT = 1.0 / (elev + 0.14);
          vec2 cloudUv = dir.xz * planeT * 0.58;
          cloudUv += vec2(uTime * 0.008, uTime * 0.003);

          float baseShape = fbm(cloudUv * 1.3);
          float detail = fbm(cloudUv * 3.0 - vec2(uTime * 0.0035, 0.0));
          float density = smoothstep(0.47, 0.80, baseShape * 0.76 + detail * 0.28);

          float litShift = fbm((cloudUv + sunN.xz * 0.08) * 1.3);
          float lightMix = clamp(0.38 + (baseShape - litShift) * 2.1 + sunDot * 0.4, 0.0, 1.0);
          vec3 cloudCol = mix(uCloudShade, uCloudLit, lightMix);

          float cloudFade = smoothstep(0.02, 0.22, elev) * (1.0 - pow(horizonT, 2.8) * 0.62);
          sky = mix(sky, cloudCol, density * cloudFade * 0.88);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);

  // 3 overlapping atmospheric mountain ridge layers for valley depth
  const ridgeFarGeo = createMountainRidgeRing(1040, 1100, 210, 34, 4, 9, 0.6, 1.28);
  const ridgeFarMat = new THREE.MeshBasicMaterial({
    color: initial.ridgeFarColor.clone(),
    side: THREE.BackSide,
    fog: true,
    transparent: true,
    opacity: 0.72,
  });
  const ridgeFarMesh = new THREE.Mesh(ridgeFarGeo, ridgeFarMat);
  ridgeFarMesh.frustumCulled = false;
  group.add(ridgeFarMesh);

  const ridgeMidGeo = createMountainRidgeRing(880, 940, 180, 22, 6, 13, 1.9, 0.95);
  const ridgeMidMat = new THREE.MeshBasicMaterial({
    color: initial.ridgeMidColor.clone(),
    side: THREE.BackSide,
    fog: true,
    transparent: true,
    opacity: 0.84,
  });
  const ridgeMidMesh = new THREE.Mesh(ridgeMidGeo, ridgeMidMat);
  ridgeMidMesh.frustumCulled = false;
  group.add(ridgeMidMesh);

  const ridgeNearGeo = createMountainRidgeRing(730, 790, 145, 14, 7, 17, 3.1, 0.68);
  const ridgeNearMat = new THREE.MeshBasicMaterial({
    color: initial.ridgeNearColor.clone(),
    side: THREE.BackSide,
    fog: true,
    transparent: true,
    opacity: 0.92,
  });
  const ridgeNearMesh = new THREE.Mesh(ridgeNearGeo, ridgeNearMat);
  ridgeNearMesh.frustumCulled = false;
  group.add(ridgeNearMesh);

  return {
    group,
    update: (elapsed: number, centerX: number, centerZ: number, timeOfDay: TimeOfDay) => {
      group.position.set(centerX, 0, centerZ);
      uniforms.uTime.value = elapsed;
      const p = SKY_PRESETS[timeOfDay];
      uniforms.uTopColor.value.copy(p.topColor);
      uniforms.uHorizonColor.value.copy(p.horizonColor);
      uniforms.uHazeColor.value.copy(p.hazeColor);
      uniforms.uCloudLit.value.copy(p.cloudLit);
      uniforms.uCloudShade.value.copy(p.cloudShade);
      uniforms.uSunColor.value.copy(p.sunColor);
      uniforms.uSunDir.value.copy(p.sunDir);
      uniforms.uNightFactor.value = p.nightFactor;
      ridgeFarMat.color.copy(p.ridgeFarColor);
      ridgeMidMat.color.copy(p.ridgeMidColor);
      ridgeNearMat.color.copy(p.ridgeNearColor);
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      ridgeFarGeo.dispose();
      ridgeFarMat.dispose();
      ridgeMidGeo.dispose();
      ridgeMidMat.dispose();
      ridgeNearGeo.dispose();
      ridgeNearMat.dispose();
    },
  };
}
