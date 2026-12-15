import * as THREE from 'three';
import {
  BIKE_MODELS,
  FORK_OPTIONS,
  HANDLEBAR_OPTIONS,
  PAINT_FINISHES,
  RIDER_PRESETS,
  WHEEL_OPTIONS,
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

function buildWheel(
  radius: number,
  tireThickness: number,
  deepRim: boolean,
  spokeCount: number,
  tireMat: THREE.Material,
  rimMat: THREE.Material,
  carbonRimMat: THREE.Material,
  spokeMat: THREE.Material,
  accentRingMat?: THREE.Material
): THREE.Group {
  const wheel = new THREE.Group();

  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tireThickness, 10, 24),
    tireMat
  );
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  const rimTube = deepRim ? 0.04 : 0.018;
  const rimRadius = radius - tireThickness * 0.72 - (deepRim ? 0.025 : 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, rimTube, 8, 24),
    deepRim ? carbonRimMat : rimMat
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  if (accentRingMat) {
    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(0.14, rimRadius - 0.022), 0.011, 6, 24),
      accentRingMat
    );
    accentRing.rotation.y = Math.PI / 2;
    wheel.add(accentRing);
  }

  if (tireThickness >= 0.048) {
    const knobGeo = new THREE.BoxGeometry(tireThickness * 1.4, 0.015, 0.028);
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const knob = new THREE.Mesh(knobGeo, tireMat);
      knob.position.set(
        0,
        Math.cos(angle) * (radius + tireThickness),
        Math.sin(angle) * (radius + tireThickness)
      );
      knob.rotation.x = -angle;
      wheel.add(knob);
    }
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.11, 10), rimMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  const spokeGeo = new THREE.CylinderGeometry(0.004, 0.004, (rimRadius - 0.01) * 2, 4);
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.Mesh(spokeGeo, spokeMat);
    spoke.rotation.x = (i / spokeCount) * Math.PI;
    wheel.add(spoke);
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

  const isProNeon = bikeModel.id === 'pro-neon';
  const isProGold = bikeModel.id === 'pro-dorada';

  // Use MeshStandardMaterial (no expensive clearcoat shader passes) for high FPS
  const frameMat = isProNeon
    ? new THREE.MeshStandardMaterial({
        color: 0x0b1020,
        metalness: 0.78,
        roughness: 0.22,
        emissive: 0x083344,
        emissiveIntensity: 0.35,
      })
    : isProGold
    ? new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.94,
        roughness: 0.14,
        emissive: 0x713f12,
        emissiveIntensity: 0.22,
      })
    : new THREE.MeshStandardMaterial({
        color: new THREE.Color(paint.hex),
        metalness: Math.min(0.85, paint.metalness + 0.15),
        roughness: Math.max(0.18, paint.roughness * 0.85),
      });

  const proNeonCyanMat = isProNeon
    ? new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x00f5d4,
        emissiveIntensity: 1.5,
        metalness: 0.3,
        roughness: 0.2,
      })
    : null;
  const proNeonMagentaMat = isProNeon
    ? new THREE.MeshStandardMaterial({
        color: 0xf472b6,
        emissive: 0xf72585,
        emissiveIntensity: 1.3,
        metalness: 0.3,
        roughness: 0.22,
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

  const carbonMat = new THREE.MeshStandardMaterial({
    color: isProGold ? 0x0f172a : 0x1e293b,
    metalness: 0.35,
    roughness: 0.52,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: isProNeon ? 0x22d3ee : isProGold ? 0xfde047 : 0xfbbf24,
    emissive: isProNeon ? 0x06b6d4 : 0x000000,
    emissiveIntensity: isProNeon ? 0.65 : 0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: isProGold ? 0xfacc15 : isProNeon ? 0x38bdf8 : 0xe2e8f0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    metalness: 0.05,
    roughness: 0.86,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.jerseyColor),
    metalness: 0.06,
    roughness: 0.72,
  });
  const jerseyAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.helmetColor),
    metalness: 0.12,
    roughness: 0.55,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.shortsColor),
    metalness: 0.05,
    roughness: 0.82,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.skinColor),
    metalness: 0.02,
    roughness: 0.68,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.helmetColor),
    metalness: 0.24,
    roughness: 0.22,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.visorColor),
    roughness: 0.14,
    metalness: 0.78,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.18,
    roughness: 0.48,
  });

  // Raise axle by tireThickness so tire bottom touches y = 0 flush without sinking
  const wheelRadius = bikeModel.tireRadius;
  const axleY = wheelRadius + wheelOpt.tireThickness;
  const yLift = wheelOpt.tireThickness * 0.55;
  const ts = bikeModel.tubeScale;
  const isSloping =
    bikeModel.id === 'mtb-enduro' ||
    bikeModel.id === 'downhill-pro' ||
    isProNeon;

  const rearAxle = new THREE.Vector3(0, axleY, 0.56);
  const frontAxle = new THREE.Vector3(0, axleY, -0.58);
  const bbPos = new THREE.Vector3(0, 0.34 + yLift, 0.06);
  const seatCluster = new THREE.Vector3(0, (isSloping ? 0.71 : 0.81) + yLift, 0.24);
  const headTop = new THREE.Vector3(0, (isSloping ? 0.84 : 0.81) + yLift, -0.44);
  const headBottom = new THREE.Vector3(0, 0.68 + yLift, -0.48);

  const wheelAccentMat = proNeonCyanMat ?? proGoldHighlightMat ?? undefined;
  const rimDeepMat = proGoldHighlightMat ?? carbonMat;

  // Rear Wheel
  const rearWheel = buildWheel(
    wheelRadius,
    wheelOpt.tireThickness,
    wheelOpt.deepRim || isProNeon || isProGold,
    wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    rimDeepMat,
    alloyMat,
    wheelAccentMat
  );
  rearWheel.position.copy(rearAxle);
  tiltGroup.add(rearWheel);

  // Frame Tubes
  tiltGroup.add(makeTubeBetween(bbPos, seatCluster, 0.023 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(seatCluster, headTop, 0.023 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(bbPos, headBottom, 0.028 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(headBottom, headTop, 0.026 * ts, frameMat));

  if (proNeonCyanMat && proNeonMagentaMat) {
    // Emissive cyber LED strips along top tube, down tube & rear seatstays
    tiltGroup.add(
      makeTubeBetween(
        new THREE.Vector3(0, seatCluster.y + 0.012, seatCluster.z - 0.03),
        new THREE.Vector3(0, headTop.y + 0.012, headTop.z + 0.03),
        0.0085,
        proNeonCyanMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(0, bbPos.y + 0.018, bbPos.z - 0.03),
        new THREE.Vector3(0, headBottom.y - 0.01, headBottom.z + 0.02),
        0.0095,
        proNeonMagentaMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(0, 0.64 + yLift, -0.06),
        new THREE.Vector3(0, 0.43 + yLift, 0.14),
        0.02,
        proNeonCyanMat,
        false
      )
    );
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
  }

  if (bikeModel.id === 'downhill-pro' || bikeModel.id === 'mtb-enduro') {
    const shockTop = new THREE.Vector3(0, 0.62 + yLift, -0.05);
    const shockBot = new THREE.Vector3(0, 0.41 + yLift, 0.14);
    tiltGroup.add(makeTubeBetween(shockTop, shockBot, 0.022, stanchionMat));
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

  // Chainstays & Seatstays
  const rearLeft = new THREE.Vector3(-0.055, axleY, 0.56);
  const rearRight = new THREE.Vector3(0.055, axleY, 0.56);
  const stayMat = proNeonMagentaMat ?? frameMat;
  tiltGroup.add(
    makeTubeBetween(new THREE.Vector3(-0.03, bbPos.y, bbPos.z), rearLeft, 0.014 * ts, frameMat, false),
    makeTubeBetween(new THREE.Vector3(0.03, bbPos.y, bbPos.z), rearRight, 0.014 * ts, frameMat, false),
    makeTubeBetween(seatCluster, rearLeft, 0.012 * ts, stayMat, false),
    makeTubeBetween(seatCluster, rearRight, 0.012 * ts, stayMat, false)
  );

  // Seatpost & Saddle
  const saddleY = 0.97 + yLift;
  const saddlePos = new THREE.Vector3(0, saddleY - 0.01, 0.29);
  tiltGroup.add(makeTubeBetween(seatCluster, saddlePos, 0.016, carbonMat, false));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.042, 0.27), carbonMat);
  saddle.position.set(0, saddleY, 0.31);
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
    wheelOpt.deepRim || isProNeon || isProGold,
    wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    rimDeepMat,
    alloyMat,
    wheelAccentMat
  );
  frontWheel.position.copy(localAxle);
  frontAssembly.add(frontWheel);

  // Fork
  const forkCrown = new THREE.Vector3(0, -0.14, -0.04);
  const forkTopY = forkOpt.isDoubleCrown ? 0.09 : 0;
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, forkTopY, 0), forkCrown, 0.022, carbonMat));
  const bladeMat = forkOpt.isSuspension ? stanchionMat : carbonMat;
  const lowerMat = forkOpt.isSuspension ? carbonMat : frameMat;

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
    frontAssembly.add(makeTubeBetween(midJoint, axlePt, forkOpt.isSuspension ? 0.022 : 0.014, lowerMat));
  }
  if (forkOpt.isSuspension) {
    frontAssembly.add(
      makeTubeBetween(
        new THREE.Vector3(-0.058, -0.25, -0.075),
        new THREE.Vector3(0.058, -0.25, -0.075),
        0.014,
        carbonMat,
        false
      )
    );
  }

  // Stem & Custom Handlebars
  const stemTop = new THREE.Vector3(0, 0.1 + barOpt.rise * 0.5, 0);
  const stemFront = new THREE.Vector3(0, 0.12 + barOpt.rise, -0.1);
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, 0, 0), stemTop, 0.016, alloyMat, false));
  frontAssembly.add(makeTubeBetween(stemTop, stemFront, 0.018, alloyMat, false));

  const halfBar = barOpt.width / 2;
  if (barOpt.isDrop) {
    const barCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, barOpt.width, 8), carbonMat);
    barCenter.rotation.z = Math.PI / 2;
    barCenter.position.copy(stemFront);
    frontAssembly.add(barCenter);

    for (const side of [-1, 1]) {
      const flare = barOpt.id === 'flared-gravel' ? 0.04 * side : 0;
      const shoulder = new THREE.Vector3(side * halfBar, stemFront.y, stemFront.z);
      const hood = new THREE.Vector3(side * halfBar + flare * 0.4, stemFront.y - 0.02, stemFront.z - 0.09);
      const dropEnd = new THREE.Vector3(side * halfBar + flare, stemFront.y - 0.13, stemFront.z - 0.02);
      frontAssembly.add(makeTubeBetween(shoulder, hood, 0.014, tireMat, false));
      frontAssembly.add(makeTubeBetween(hood, dropEnd, 0.014, tireMat, false));
    }
  } else {
    const centerPt = new THREE.Vector3(0, stemFront.y, stemFront.z);
    const leftTip = new THREE.Vector3(-halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    const rightTip = new THREE.Vector3(halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    frontAssembly.add(
      makeTubeBetween(centerPt, leftTip, 0.016, carbonMat, false),
      makeTubeBetween(centerPt, rightTip, 0.016, carbonMat, false),
      makeTubeBetween(
        new THREE.Vector3(-halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
        leftTip,
        0.021,
        tireMat,
        false
      ),
      makeTubeBetween(
        new THREE.Vector3(halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
        rightTip,
        0.021,
        tireMat,
        false
      )
    );
  }

  // Headlight + SpotLight
  const lampHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.032, 0.07, 8),
    alloyMat
  );
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, stemFront.y - 0.03, stemFront.z - 0.04);
  frontAssembly.add(lampHousing);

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

  // Crankset & Pedals
  const crankRadius = 0.16;
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(bbPos);
  tiltGroup.add(crankGroup);

  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.015, 14), alloyMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.04;
  crankGroup.add(chainring);

  crankGroup.add(
    makeTubeBetween(new THREE.Vector3(-0.06, 0, 0), new THREE.Vector3(-0.06, -crankRadius, 0), 0.012, alloyMat, false),
    makeTubeBetween(new THREE.Vector3(0.06, 0, 0), new THREE.Vector3(0.06, crankRadius, 0), 0.012, alloyMat, false)
  );

  const leftPedal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.09), carbonMat);
  leftPedal.position.set(-0.09, -crankRadius, 0);
  const rightPedal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.09), carbonMat);
  rightPedal.position.set(0.09, crankRadius, 0);
  crankGroup.add(leftPedal, rightPedal);

  // ===========================================================================
  // SCULPTED ATHLETIC CYCLIST ANATOMY (Forward aero tuck, attached shoulders,
  // sculpted arms, cycling gloves + visible fingers/thumbs gripping handlebars)
  // ===========================================================================
  const riderRoot = new THREE.Group();
  tiltGroup.add(riderRoot);

  const torsoBaseY = saddleY + 0.03;
  const torsoBaseZ = 0.28;
  const riderTorso = new THREE.Group();
  riderTorso.position.set(0, torsoBaseY, torsoBaseZ);
  riderRoot.add(riderTorso);

  // Pelvis / padded cycling shorts
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.098, 0.15, 12), shortsMat);
  pelvis.scale.set(1.24, 1, 0.88);
  pelvis.position.set(0, 0.03, 0);
  pelvis.rotation.x = -0.35;
  pelvis.castShadow = true;
  riderTorso.add(pelvis);

  // Forward aero lean angle (-X rotation tilts +Y forward toward -Z handlebars!)
  const leanPitch = barOpt.isDrop ? 0.72 : 0.58;
  const spineGroup = new THREE.Group();
  spineGroup.position.set(0, 0.06, -0.02);
  spineGroup.rotation.x = -leanPitch;
  riderTorso.add(spineGroup);

  // Lower abdomen / tapered athletic waist
  const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.096, 0.22, 12), jerseyMat);
  abdomen.scale.set(1.18, 1, 0.78);
  abdomen.position.set(0, 0.11, 0);
  abdomen.castShadow = true;
  spineGroup.add(abdomen);

  // Ribcage / upper chest & back (broad athletic V-taper)
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.108, 0.24, 12), jerseyMat);
  chest.scale.set(1.24, 1, 0.75);
  chest.position.set(0, 0.295, 0);
  chest.castShadow = true;
  spineGroup.add(chest);

  // Dorsal jersey stripe & rear jersey pockets (+Z = cyclist's back)
  const jerseyStripe = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.34, 0.022), jerseyAccentMat);
  jerseyStripe.position.set(0, 0.215, 0.092);
  spineGroup.add(jerseyStripe);

  const rearPockets = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.09, 0.026), shortsMat);
  rearPockets.position.set(0, 0.085, 0.08);
  spineGroup.add(rearPockets);

  // Broad Shoulder Yoke + Collar
  const shoulderYoke = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.08, 0.13), jerseyMat);
  shoulderYoke.position.set(0, 0.39, 0);
  shoulderYoke.castShadow = true;
  spineGroup.add(shoulderYoke);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.066, 0.048, 10), jerseyAccentMat);
  collar.position.set(0, 0.435, -0.005);
  spineGroup.add(collar);

  // Neck + Sculpted Head + Vented Aero Helmet
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.1, 10), skinMat);
  neck.position.set(0, 0.47, -0.01);
  neck.rotation.x = 0.26;
  spineGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.545, -0.032);
  // Counter-rotate +leanPitch so cyclist looks forward along the trail
  headGroup.rotation.x = leanPitch - 0.12;
  spineGroup.add(headGroup);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), skinMat);
  cranium.scale.set(0.92, 1.05, 1.04);
  cranium.castShadow = true;
  headGroup.add(cranium);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), skinMat);
  jaw.scale.set(0.88, 0.92, 1.05);
  jaw.position.set(0, -0.048, -0.025);
  headGroup.add(jaw);

  // Helmet outer shell & aero tail
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.106, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    helmetMat
  );
  helmet.position.set(0, 0.02, 0.008);
  helmet.rotation.x = -0.14;
  helmet.scale.set(0.98, 0.92, rider.helmetStyle === 'aero' ? 1.34 : 1.18);
  helmet.castShadow = true;
  headGroup.add(helmet);

  for (const vx of [-0.036, 0, 0.036]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.14), carbonMat);
    vent.position.set(vx, 0.095, 0.01);
    headGroup.add(vent);
  }

  if (rider.helmetStyle === 'enduro' || rider.helmetStyle === 'fullface') {
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.015, 0.085), helmetMat);
    peak.position.set(0, 0.068, -0.1);
    peak.rotation.x = 0.14;
    headGroup.add(peak);
  }
  if (rider.helmetStyle === 'fullface') {
    const chinbar = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.018, 8, 14, Math.PI), helmetMat);
    chinbar.rotation.x = Math.PI / 2 + 0.2;
    chinbar.rotation.z = Math.PI;
    chinbar.position.set(0, -0.05, -0.025);
    headGroup.add(chinbar);
  }

  // Wrap-around sunglasses visor
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.034, 0.065), visorMat);
  visor.position.set(0, 0.012, -0.075);
  headGroup.add(visor);

  // Articulated 2-Segment Arms (shoulderPivot -> elbow -> forearmPivot -> hand) for handlebar grip + elbow strikes
  interface ArmStrikeRig {
    side: -1 | 1;
    shoulderPivot: THREE.Group;
    forearmPivot: THREE.Group;
  }
  const armRigs: ArmStrikeRig[] = [];

  for (const side of [-1, 1] as const) {
    // Shoulder socket matched directly to spineGroup shoulderYoke edge (rotated by -leanPitch)
    const shoulder = new THREE.Vector3(
      side * 0.165,
      0.06 + Math.cos(leanPitch) * 0.39,
      -0.02 - Math.sin(leanPitch) * 0.39
    );
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.copy(shoulder);
    riderTorso.add(shoulderPivot);

    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), jerseyMat);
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
      headTop.z + gripLocalZ - torsoBaseZ + 0.028
    );

    const elbow = new THREE.Vector3()
      .addVectors(shoulder, wrist)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(side * 0.04, -0.075, 0.075));

    const relElbow = elbow.clone().sub(shoulder);
    const relSleeveEnd = new THREE.Vector3().lerpVectors(new THREE.Vector3(0, 0, 0), relElbow, 0.62);
    shoulderPivot.add(
      makeTaperedSegment(new THREE.Vector3(0, 0, 0), relSleeveEnd, 0.048, 0.04, jerseyMat),
      makeTaperedSegment(relSleeveEnd, relElbow, 0.039, 0.035, skinMat)
    );

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), skinMat);
    elbowJoint.position.copy(relElbow);
    shoulderPivot.add(elbowJoint);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.copy(relElbow);
    shoulderPivot.add(forearmPivot);

    const relWrist = wrist.clone().sub(elbow);
    forearmPivot.add(
      makeTaperedSegment(new THREE.Vector3(0, 0, 0), relWrist, 0.035, 0.027, skinMat)
    );

    // Sculpted Glove + Hand + Fingers + Thumb wrapped onto handlebar grip
    const handGroup = new THREE.Group();
    handGroup.position.set(
      gripLocalX - elbow.x,
      headTop.y + gripLocalY - torsoBaseY - elbow.y,
      headTop.z + gripLocalZ - torsoBaseZ - elbow.z
    );

    const glovePalm = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.04, 0.062), jerseyAccentMat);
    glovePalm.position.set(0, 0.012, 0.015);

    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.034, 0.052), skinMat);
    fingers.position.set(0, -0.002, -0.016);
    fingers.rotation.x = 0.45;

    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.044), skinMat);
    thumb.position.set(-side * 0.026, 0.006, -0.004);
    thumb.rotation.y = side * 0.35;

    handGroup.add(glovePalm, fingers, thumb);
    forearmPivot.add(handGroup);

    armRigs.push({ side, shoulderPivot, forearmPivot });
  }

  // ===========================================================================
  // ARTICULATED 2-BONE IK LEGS + SOCKS + CYCLING SHOES
  // ===========================================================================
  const hipY = saddleY - 0.015;
  const hipZ = 0.27;
  const thighLen = 0.39;
  const shinLen = 0.38;

  const buildLegRig = (sideX: number) => {
    const thighGroup = new THREE.Group();
    thighGroup.position.set(sideX, hipY, hipZ);
    riderRoot.add(thighGroup);

    const shortsLeg = makeTaperedSegment(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -thighLen * 0.68, 0),
      0.064,
      0.052,
      shortsMat
    );
    const lowerThigh = makeTaperedSegment(
      new THREE.Vector3(0, -thighLen * 0.68, 0),
      new THREE.Vector3(0, -thighLen, 0),
      0.05,
      0.042,
      skinMat
    );
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), skinMat);
    knee.position.set(0, -thighLen, 0);
    thighGroup.add(shortsLeg, lowerThigh, knee);

    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -thighLen, 0);
    thighGroup.add(shinGroup);

    const calf = makeTaperedSegment(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -shinLen * 0.78, 0),
      0.043,
      0.03,
      skinMat
    );
    const sock = makeTaperedSegment(
      new THREE.Vector3(0, -shinLen * 0.78, 0),
      new THREE.Vector3(0, -shinLen, 0),
      0.031,
      0.029,
      jerseyAccentMat
    );
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.056, 0.19), shoeMat);
    shoe.position.set(0, -shinLen - 0.015, -0.045);
    shoe.castShadow = true;

    const shoeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.016, 0.14), jerseyAccentMat);
    shoeStripe.position.set(0, -shinLen - 0.015, -0.04);
    shinGroup.add(calf, sock, shoe, shoeStripe);

    return { thighGroup, shinGroup };
  };

  const leftLeg = buildLegRig(-0.09);
  const rightLeg = buildLegRig(0.09);

  // Solve 2-bone leg IK in the YZ plane so rider's feet smoothly follow the pedals
  const solveLegIK = (
    thighGroup: THREE.Group,
    shinGroup: THREE.Group,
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

      solveLegIK(leftLeg.thighGroup, leftLeg.shinGroup, lPedalY + 0.04, lPedalZ);
      solveLegIK(rightLeg.thighGroup, rightLeg.shinGroup, rPedalY + 0.04, rPedalZ);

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
    },
  };
}
