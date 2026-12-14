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
    cloudLit: THREE.Color;
    cloudShade: THREE.Color;
    sunColor: THREE.Color;
    sunDir: THREE.Vector3;
    nightFactor: number;
    ridgeColor: THREE.Color;
  }
> = {
  morning: {
    topColor: new THREE.Color('#2768ba'),
    horizonColor: new THREE.Color('#b9daf2'),
    cloudLit: new THREE.Color('#ffffff'),
    cloudShade: new THREE.Color('#8ca0b5'),
    sunColor: new THREE.Color('#fff7dc'),
    sunDir: new THREE.Vector3(0.55, 0.62, 0.42).normalize(),
    nightFactor: 0.0,
    ridgeColor: new THREE.Color('#47677e'),
  },
  sunset: {
    topColor: new THREE.Color('#2c3c6b'),
    horizonColor: new THREE.Color('#f09565'),
    cloudLit: new THREE.Color('#ffd3a8'),
    cloudShade: new THREE.Color('#70536e'),
    sunColor: new THREE.Color('#ffae62'),
    sunDir: new THREE.Vector3(-0.78, 0.24, 0.48).normalize(),
    nightFactor: 0.12,
    ridgeColor: new THREE.Color('#5a4b63'),
  },
  night: {
    topColor: new THREE.Color('#060b18'),
    horizonColor: new THREE.Color('#16233d'),
    cloudLit: new THREE.Color('#304368'),
    cloudShade: new THREE.Color('#11192c'),
    sunColor: new THREE.Color('#b8cfff'),
    sunDir: new THREE.Vector3(0.45, 0.65, -0.52).normalize(),
    nightFactor: 1.0,
    ridgeColor: new THREE.Color('#0d1629'),
  },
};

export function createRealisticSkyDome(): SkyDomeHandle {
  const group = new THREE.Group();

  const initial = SKY_PRESETS.morning;
  const uniforms = {
    uTime: { value: 0 },
    uTopColor: { value: initial.topColor.clone() },
    uHorizonColor: { value: initial.horizonColor.clone() },
    uCloudLit: { value: initial.cloudLit.clone() },
    uCloudShade: { value: initial.cloudShade.clone() },
    uSunColor: { value: initial.sunColor.clone() },
    uSunDir: { value: initial.sunDir.clone() },
    uNightFactor: { value: initial.nightFactor },
  };

  const skyGeo = new THREE.SphereGeometry(1180, 36, 24);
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
        float horizonT = pow(clamp(1.0 - max(elev, 0.0), 0.0, 1.0), 2.35);

        vec3 sky = mix(uTopColor, uHorizonColor, horizonT);

        // Sun / Moon atmospheric scatter + disc
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunHalo = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 120.0) * 0.45;
        float sunDisc = smoothstep(0.9985, 0.9996, sunDot);
        sky += uSunColor * (sunHalo * (1.0 - uNightFactor * 0.55) + sunDisc * 1.15);

        // Subtle starfield at night
        if (uNightFactor > 0.25 && elev > 0.08) {
          vec2 starUv = dir.xz / (elev + 0.35) * 95.0;
          float star = step(0.996, hash21(floor(starUv)));
          float starFade = smoothstep(0.08, 0.35, elev);
          sky += vec3(0.85, 0.92, 1.0) * star * starFade * uNightFactor * 0.9;
        }

        // Volumetric-look layered cumulus clouds projected onto cloud plane
        if (elev > 0.025) {
          float planeT = 1.0 / (elev + 0.14);
          vec2 cloudUv = dir.xz * planeT * 0.62;
          cloudUv += vec2(uTime * 0.009, uTime * 0.0035);

          float baseShape = fbm(cloudUv * 1.35);
          float detail = fbm(cloudUv * 3.1 - vec2(uTime * 0.004, 0.0));
          float density = smoothstep(0.45, 0.78, baseShape * 0.78 + detail * 0.28);

          // Cloud self-shadowing: darker underside near sun-opposite / lower density edge
          float litShift = fbm((cloudUv + uSunDir.xz * 0.08) * 1.35);
          float lightMix = clamp(0.35 + (baseShape - litShift) * 2.1 + sunDot * 0.35, 0.0, 1.0);
          vec3 cloudCol = mix(uCloudShade, uCloudLit, lightMix);

          // Horizon mist blend so distant cloud bands fade softly into the mountain air
          float cloudFade = smoothstep(0.025, 0.20, elev) * (1.0 - pow(horizonT, 3.0) * 0.55);
          sky = mix(sky, cloudCol, density * cloudFade * 0.92);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);

  // Distant mountain horizon ring (layered Caracas/Miranda valley silhouette around outer perimeter)
  const ridgeSegs = 96;
  const ridgeGeo = new THREE.CylinderGeometry(960, 1020, 175, ridgeSegs, 1, true);
  ridgeGeo.translate(0, 26, 0);
  const rPos = ridgeGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const z = rPos.getZ(i);
    if (y > 40) {
      const ang = Math.atan2(z, x);
      const ridgeH =
        78 +
        Math.sin(ang * 5.0 + 0.6) * 28 +
        Math.cos(ang * 11.0 - 1.1) * 16 +
        Math.sin(ang * 21.0) * 9;
      rPos.setY(i, ridgeH);
    } else {
      rPos.setY(i, -65);
    }
  }
  ridgeGeo.computeVertexNormals();

  const ridgeMat = new THREE.MeshBasicMaterial({
    color: initial.ridgeColor.clone(),
    side: THREE.BackSide,
    fog: true,
    transparent: true,
    opacity: 0.78,
  });
  const ridgeMesh = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridgeMesh.frustumCulled = false;
  group.add(ridgeMesh);

  return {
    group,
    update: (elapsed: number, centerX: number, centerZ: number, timeOfDay: TimeOfDay) => {
      group.position.set(centerX, 0, centerZ);
      uniforms.uTime.value = elapsed;
      const p = SKY_PRESETS[timeOfDay];
      uniforms.uTopColor.value.copy(p.topColor);
      uniforms.uHorizonColor.value.copy(p.horizonColor);
      uniforms.uCloudLit.value.copy(p.cloudLit);
      uniforms.uCloudShade.value.copy(p.cloudShade);
      uniforms.uSunColor.value.copy(p.sunColor);
      uniforms.uSunDir.value.copy(p.sunDir);
      uniforms.uNightFactor.value = p.nightFactor;
      ridgeMat.color.copy(p.ridgeColor);
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      ridgeGeo.dispose();
      ridgeMat.dispose();
    },
  };
}
