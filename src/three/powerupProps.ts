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

export function createRedBullCanMesh(scale = 1): THREE.Group {
  const can = new THREE.Group();

  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    metalness: 0.72,
    roughness: 0.24,
    emissive: 0x0f172a,
    emissiveIntensity: 0.2,
  });
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.88,
    roughness: 0.18,
  });
  const redAccentMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.45,
    metalness: 0.25,
    roughness: 0.35,
  });
  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.35,
    metalness: 0.65,
    roughness: 0.28,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.19, 14), blueMat);
  body.castShadow = true;
  can.add(body);

  const silverBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0565, 0.0565, 0.075, 14), silverMat);
  silverBand.position.y = 0.015;
  can.add(silverBand);

  const bullStripe = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.032, 0.028), redAccentMat);
  bullStripe.position.y = 0.015;
  can.add(bullStripe);

  const sunDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.116, 10), goldAccentMat);
  sunDisc.rotation.z = Math.PI / 2;
  sunDisc.position.y = 0.015;
  can.add(sunDisc);

  const topRim = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.022, 14), silverMat);
  topRim.position.y = 0.105;
  can.add(topRim);

  const bottomRim = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.018, 14), silverMat);
  bottomRim.position.y = -0.104;
  can.add(bottomRim);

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

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd99b72, roughness: 0.65 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72 });
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    metalness: 0.25,
    roughness: 0.42,
  });
  const silverVestMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.5,
    roughness: 0.3,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.22,
    roughness: 0.45,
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

  // NPC Body (grounded bottom-center)
  const actor = new THREE.Group();
  group.add(actor);

  for (const sx of [-0.11, 0.11]) {
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.23), capMat);
    shoe.position.set(sx, 0.04, -0.04);
    shoe.castShadow = true;
    actor.add(shoe);

    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.78, 10), shortsMat);
    leg.position.set(sx, 0.45, 0);
    leg.castShadow = true;
    actor.add(leg);
  }

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.62, 12), jerseyMat);
  torso.scale.set(1.15, 1, 0.72);
  torso.position.set(0, 1.12, 0);
  torso.castShadow = true;
  actor.add(torso);

  const chestBadge = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.25), silverVestMat);
  chestBadge.position.set(0, 1.18, 0);
  actor.add(chestBadge);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skinMat);
  head.position.set(0, 1.58, 0);
  head.castShadow = true;
  actor.add(head);

  const capDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    capMat
  );
  capDome.position.set(0, 1.62, 0);
  actor.add(capDome);

  const capBrim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.13), capMat);
  capBrim.position.set(0, 1.63, -0.13);
  actor.add(capBrim);

  // Left resting arm
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.52, 8), skinMat);
  leftArm.position.set(-0.26, 1.1, 0);
  leftArm.rotation.z = -0.18;
  actor.add(leftArm);

  // Extended right arm holding giant visible Red Bull can toward the road!
  const offerArmPivot = new THREE.Group();
  offerArmPivot.position.set(0.24, 1.34, 0);
  actor.add(offerArmPivot);

  const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.52, 8), skinMat);
  upperArm.rotation.x = Math.PI / 2;
  upperArm.position.set(0.03, 0, -0.25);
  offerArmPivot.add(upperArm);

  const heldCan = createRedBullCanMesh(2.2);
  heldCan.position.set(0.04, 0.06, -0.56);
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
      group.traverse((obj) => {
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
