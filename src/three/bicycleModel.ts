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
    sprintFactor: number;
    isNightOrSunset: boolean;
  }) => void;
  setRiderVisible: (visible: boolean) => void;
  dispose: () => void;
}

function makeTubeBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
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
  spokeMat: THREE.Material
): THREE.Group {
  const wheel = new THREE.Group();

  const tire = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tireThickness, 12, 32),
    tireMat
  );
  tire.rotation.y = Math.PI / 2;
  tire.castShadow = true;
  wheel.add(tire);

  const rimTube = deepRim ? 0.042 : 0.018;
  const rimRadius = radius - tireThickness * 0.72 - (deepRim ? 0.025 : 0);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(rimRadius, rimTube, 10, 32),
    deepRim ? carbonRimMat : rimMat
  );
  rim.rotation.y = Math.PI / 2;
  wheel.add(rim);

  // Subtle knobby tread lugs for MTB tires
  if (tireThickness >= 0.048) {
    const knobGeo = new THREE.BoxGeometry(tireThickness * 1.45, 0.016, 0.03);
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2;
      const knob = new THREE.Mesh(knobGeo, tireMat);
      knob.position.set(0, Math.cos(angle) * (radius + tireThickness), Math.sin(angle) * (radius + tireThickness));
      knob.rotation.x = -angle;
      wheel.add(knob);
    }
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.11, 12), rimMat);
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);

  const spokeGeo = new THREE.CylinderGeometry(0.004, 0.004, (rimRadius - 0.01) * 2, 5);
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
    new THREE.PlaneGeometry(1.55, 2.35),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  root.add(shadowPlane);

  const tiltGroup = new THREE.Group();
  root.add(tiltGroup);

  const frameMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paint.hex),
    metalness: paint.metalness,
    roughness: paint.roughness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.35,
    roughness: 0.52,
  });
  const stanchionMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    metalness: 0.85,
    roughness: 0.2,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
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
  const shortsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.shortsColor),
    metalness: 0.05,
    roughness: 0.8,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rider.skinColor),
    metalness: 0.02,
    roughness: 0.68,
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(rider.helmetColor),
    metalness: 0.18,
    roughness: 0.2,
    clearcoat: 0.9,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(rider.visorColor),
    roughness: 0.12,
    metalness: 0.75,
  });

  const wheelRadius = bikeModel.tireRadius;
  const ts = bikeModel.tubeScale;
  const isSloping = bikeModel.id === 'mtb-enduro' || bikeModel.id === 'downhill-pro';

  const rearAxle = new THREE.Vector3(0, wheelRadius, 0.56);
  const frontAxle = new THREE.Vector3(0, wheelRadius, -0.58);
  const bbPos = new THREE.Vector3(0, 0.34, 0.06);
  const seatCluster = new THREE.Vector3(0, isSloping ? 0.71 : 0.81, 0.24);
  const headTop = new THREE.Vector3(0, isSloping ? 0.84 : 0.81, -0.44);
  const headBottom = new THREE.Vector3(0, 0.68, -0.48);

  // Rear Wheel
  const rearWheel = buildWheel(
    wheelRadius,
    wheelOpt.tireThickness,
    wheelOpt.deepRim,
    wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    carbonMat,
    alloyMat
  );
  rearWheel.position.copy(rearAxle);
  tiltGroup.add(rearWheel);

  // Frame Tubes
  tiltGroup.add(makeTubeBetween(bbPos, seatCluster, 0.023 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(seatCluster, headTop, 0.023 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(bbPos, headBottom, 0.028 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(headBottom, headTop, 0.026 * ts, frameMat));

  // Rear shock / gusset on MTB Enduro & Downhill Pro
  if (bikeModel.id === 'downhill-pro' || bikeModel.id === 'mtb-enduro') {
    const shockTop = new THREE.Vector3(0, 0.62, -0.05);
    const shockBot = new THREE.Vector3(0, 0.41, 0.14);
    tiltGroup.add(makeTubeBetween(shockTop, shockBot, 0.022, stanchionMat));
    if (bikeModel.id === 'downhill-pro') {
      tiltGroup.add(
        makeTubeBetween(
          new THREE.Vector3(0, 0.74, -0.34),
          new THREE.Vector3(0, 0.6, -0.37),
          0.018 * ts,
          frameMat
        )
      );
    }
  }

  // Chainstays & Seatstays
  const rearLeft = new THREE.Vector3(-0.055, wheelRadius, 0.56);
  const rearRight = new THREE.Vector3(0.055, wheelRadius, 0.56);
  tiltGroup.add(makeTubeBetween(new THREE.Vector3(-0.03, bbPos.y, bbPos.z), rearLeft, 0.014 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(new THREE.Vector3(0.03, bbPos.y, bbPos.z), rearRight, 0.014 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(seatCluster, rearLeft, 0.012 * ts, frameMat));
  tiltGroup.add(makeTubeBetween(seatCluster, rearRight, 0.012 * ts, frameMat));

  // Seatpost & Saddle
  const saddlePos = new THREE.Vector3(0, 0.96, 0.29);
  tiltGroup.add(makeTubeBetween(seatCluster, saddlePos, 0.016, carbonMat));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.27), carbonMat);
  saddle.position.set(0, 0.97, 0.31);
  saddle.castShadow = true;
  tiltGroup.add(saddle);

  const tailLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.03, 0.03),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.3,
    })
  );
  tailLight.position.set(0, 0.91, 0.34);
  tiltGroup.add(tailLight);

  // Steerable Front Assembly (Fork + Handlebars + Front Wheel)
  const frontAssembly = new THREE.Group();
  frontAssembly.position.copy(headTop);
  tiltGroup.add(frontAssembly);

  const localAxle = frontAxle.clone().sub(headTop);
  const frontWheel = buildWheel(
    wheelRadius,
    wheelOpt.tireThickness,
    wheelOpt.deepRim,
    wheelOpt.spokeCount,
    tireMat,
    alloyMat,
    carbonMat,
    alloyMat
  );
  frontWheel.position.copy(localAxle);
  frontAssembly.add(frontWheel);

  // Fork Geometry based on ForkOption
  const forkCrown = new THREE.Vector3(0, -0.14, -0.04);
  const forkTopY = forkOpt.isDoubleCrown ? 0.09 : 0;
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, forkTopY, 0), forkCrown, 0.022, carbonMat));
  const bladeMat = forkOpt.isSuspension ? stanchionMat : carbonMat;
  const lowerMat = forkOpt.isSuspension ? carbonMat : frameMat;

  for (const side of [-1, 1]) {
    const xOff = side * 0.058;
    const upperStart = new THREE.Vector3(xOff, forkOpt.isDoubleCrown ? 0.09 : -0.14, forkOpt.isDoubleCrown ? -0.01 : -0.04);
    const midJoint = new THREE.Vector3(xOff, -0.26, -0.08);
    const axlePt = new THREE.Vector3(xOff, localAxle.y, localAxle.z);
    frontAssembly.add(makeTubeBetween(upperStart, midJoint, forkOpt.isSuspension ? 0.018 : 0.015, bladeMat));
    frontAssembly.add(makeTubeBetween(midJoint, axlePt, forkOpt.isSuspension ? 0.022 : 0.014, lowerMat));
  }
  if (forkOpt.isSuspension) {
    // Fork bridge brace
    frontAssembly.add(
      makeTubeBetween(new THREE.Vector3(-0.058, -0.25, -0.075), new THREE.Vector3(0.058, -0.25, -0.075), 0.014, carbonMat)
    );
  }

  // Stem & Custom Handlebars
  const stemTop = new THREE.Vector3(0, 0.1 + barOpt.rise * 0.5, 0);
  const stemFront = new THREE.Vector3(0, 0.12 + barOpt.rise, -0.1);
  frontAssembly.add(makeTubeBetween(new THREE.Vector3(0, 0, 0), stemTop, 0.016, alloyMat));
  frontAssembly.add(makeTubeBetween(stemTop, stemFront, 0.018, alloyMat));

  const halfBar = barOpt.width / 2;
  if (barOpt.isDrop) {
    // Center flat section + curved forward drops
    const barCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, barOpt.width, 10), carbonMat);
    barCenter.rotation.z = Math.PI / 2;
    barCenter.position.copy(stemFront);
    frontAssembly.add(barCenter);

    for (const side of [-1, 1]) {
      const flare = barOpt.id === 'flared-gravel' ? 0.04 * side : 0;
      const shoulder = new THREE.Vector3(side * halfBar, stemFront.y, stemFront.z);
      const hood = new THREE.Vector3(side * halfBar + flare * 0.4, stemFront.y - 0.02, stemFront.z - 0.09);
      const dropEnd = new THREE.Vector3(side * halfBar + flare, stemFront.y - 0.13, stemFront.z - 0.02);
      frontAssembly.add(makeTubeBetween(shoulder, hood, 0.014, tireMat));
      frontAssembly.add(makeTubeBetween(hood, dropEnd, 0.014, tireMat));
    }
  } else {
    // Trail / Riser MTB Handlebar
    const centerPt = new THREE.Vector3(0, stemFront.y, stemFront.z);
    const leftTip = new THREE.Vector3(-halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    const rightTip = new THREE.Vector3(halfBar, stemFront.y + barOpt.rise * 0.5, stemFront.z + 0.03);
    frontAssembly.add(makeTubeBetween(centerPt, leftTip, 0.016, carbonMat));
    frontAssembly.add(makeTubeBetween(centerPt, rightTip, 0.016, carbonMat));

    const gripL = makeTubeBetween(
      new THREE.Vector3(-halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
      leftTip,
      0.021,
      tireMat
    );
    const gripR = makeTubeBetween(
      new THREE.Vector3(halfBar * 0.65, stemFront.y + barOpt.rise * 0.32, stemFront.z + 0.02),
      rightTip,
      0.021,
      tireMat
    );
    frontAssembly.add(gripL, gripR);
  }

  // Headlight + SpotLight
  const lampHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.032, 0.07, 10),
    alloyMat
  );
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, stemFront.y - 0.03, stemFront.z - 0.04);
  frontAssembly.add(lampHousing);

  const headlight = new THREE.SpotLight(0xfffbeb, 0, 38, Math.PI / 5, 0.55, 1.5);
  headlight.position.set(0, stemFront.y - 0.03, stemFront.z - 0.08);
  const headlightTarget = new THREE.Object3D();
  headlightTarget.position.set(0, -0.5, -14);
  frontAssembly.add(headlightTarget);
  headlight.target = headlightTarget;
  frontAssembly.add(headlight);

  const headlightBeam = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 10, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  headlightBeam.rotation.x = -Math.PI / 2;
  headlightBeam.position.set(0, stemFront.y - 0.3, stemFront.z - 5.1);
  headlightBeam.visible = false;
  frontAssembly.add(headlightBeam);

  // First-person cockpit camera anchor
  const firstPersonAnchor = new THREE.Object3D();
  firstPersonAnchor.position.set(0, 1.54, -0.14);
  tiltGroup.add(firstPersonAnchor);

  // Crankset & Pedals
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(bbPos);
  tiltGroup.add(crankGroup);

  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.015, 18), alloyMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.04;
  crankGroup.add(chainring);

  crankGroup.add(
    makeTubeBetween(new THREE.Vector3(-0.06, 0, 0), new THREE.Vector3(-0.06, -0.16, 0), 0.012, alloyMat),
    makeTubeBetween(new THREE.Vector3(0.06, 0, 0), new THREE.Vector3(0.06, 0.16, 0), 0.012, alloyMat)
  );

  // Articulated Cyclist (sleek athletic build so bike modifications remain clearly visible)
  const riderRoot = new THREE.Group();
  tiltGroup.add(riderRoot);

  const riderTorso = new THREE.Group();
  riderTorso.position.set(0, 1.0, 0.28);
  riderRoot.add(riderTorso);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), shortsMat);
  pelvis.scale.set(1.0, 0.82, 0.92);
  pelvis.castShadow = true;
  riderTorso.add(pelvis);

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.31, 6, 12), jerseyMat);
  chest.position.set(0, 0.26, -0.17);
  chest.rotation.x = barOpt.isDrop ? 0.78 : 0.65;
  chest.castShadow = true;
  riderTorso.add(chest);

  // Head & Styled Helmet
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.5, -0.35);
  riderTorso.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.092, 14, 12), skinMat);
  head.castShadow = true;
  headGroup.add(head);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetMat
  );
  helmet.position.y = 0.016;
  helmet.rotation.x = -0.15;
  helmet.scale.set(1, 0.95, rider.helmetStyle === 'aero' ? 1.32 : 1.16);
  helmet.castShadow = true;
  headGroup.add(helmet);

  if (rider.helmetStyle === 'enduro' || rider.helmetStyle === 'fullface') {
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.016, 0.09), helmetMat);
    peak.position.set(0, 0.068, -0.105);
    peak.rotation.x = 0.15;
    headGroup.add(peak);
  }
  if (rider.helmetStyle === 'fullface') {
    const chinbar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.02, 8, 16, Math.PI), helmetMat);
    chinbar.rotation.x = Math.PI / 2 + 0.2;
    chinbar.rotation.z = Math.PI;
    chinbar.position.set(0, -0.05, -0.025);
    headGroup.add(chinbar);
  }

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.07), visorMat);
  visor.position.set(0, 0.014, -0.082);
  headGroup.add(visor);

  // Arms reaching toward chosen handlebar width
  const handX = Math.min(0.29, halfBar * 0.82);
  const handY = -0.04 + barOpt.rise;
  const handZ = barOpt.isDrop ? -0.84 : -0.76;
  riderTorso.add(makeTubeBetween(new THREE.Vector3(-0.145, 0.38, -0.24), new THREE.Vector3(-handX, handY, handZ), 0.035, skinMat));
  riderTorso.add(makeTubeBetween(new THREE.Vector3(0.145, 0.38, -0.24), new THREE.Vector3(handX, handY, handZ), 0.035, skinMat));

  // Legs
  const leftThigh = new THREE.Group();
  leftThigh.position.set(-0.085, 0.99, 0.27);
  leftThigh.add(
    makeTubeBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.44, -0.14), 0.048, shortsMat),
    makeTubeBetween(new THREE.Vector3(0, -0.44, -0.14), new THREE.Vector3(0, -0.78, -0.06), 0.034, skinMat)
  );
  riderRoot.add(leftThigh);

  const rightThigh = new THREE.Group();
  rightThigh.position.set(0.085, 0.99, 0.27);
  rightThigh.add(
    makeTubeBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.44, -0.14), 0.048, shortsMat),
    makeTubeBetween(new THREE.Vector3(0, -0.44, -0.14), new THREE.Vector3(0, -0.78, -0.06), 0.034, skinMat)
  );
  riderRoot.add(rightThigh);

  return {
    root,
    tiltGroup,
    frontAssembly,
    frontWheel,
    rearWheel,
    crankGroup,
    riderTorso,
    leftThigh,
    rightThigh,
    headlight,
    headlightBeam,
    firstPersonAnchor,
    updateAnimation: ({
      wheelSpinAngle,
      crankAngle,
      steerAngle,
      leanAngle,
      sprintFactor,
      isNightOrSunset,
    }) => {
      frontWheel.rotation.x = -wheelSpinAngle;
      rearWheel.rotation.x = -wheelSpinAngle;
      frontAssembly.rotation.y = steerAngle;
      tiltGroup.rotation.z = leanAngle;
      crankGroup.rotation.x = -crankAngle;

      const lPhase = Math.sin(crankAngle);
      const rPhase = Math.sin(crankAngle + Math.PI);
      leftThigh.rotation.x = 0.22 + lPhase * 0.34;
      rightThigh.rotation.x = 0.22 + rPhase * 0.34;

      riderTorso.position.y = 1.0 + sprintFactor * 0.08 + Math.abs(lPhase) * 0.015;
      riderTorso.rotation.x = sprintFactor * 0.12;

      headlight.intensity = isNightOrSunset ? 4.5 : 0;
      headlightBeam.visible = isNightOrSunset;
    },
    setRiderVisible: (visible: boolean) => {
      riderRoot.visible = visible;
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
