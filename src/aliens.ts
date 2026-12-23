import * as THREE from 'three';
import type { ChronoDomeState, TimeMode } from './types';

interface AlienEntity {
  id: number;
  root: THREE.Group;
  head: THREE.Group;
  torso: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  walkPhase: number;
  breathPhase: number;
  alertDistraction: THREE.Vector3 | null;
  distractionTimer: number;
  blindedTimer: number;
  active: boolean;
}

export interface AliensHandle {
  group: THREE.Group;
  spawnSquad: (centerZ?: number) => void;
  hideAll: () => void;
  distractAt: (worldPos: THREE.Vector3, durationSec?: number) => void;
  checkFlashlightGlare: (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3) => void;
  isAnyVisible: () => boolean;
  update: (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    chronoDomes: ChronoDomeState[],
  ) => void;
  dispose: () => void;
}

function createAlienMesh(index: number, skinMat: THREE.Material, eyeMat: THREE.Material): AlienEntity {
  const root = new THREE.Group();
  root.name = `alien_entity_${index}`;

  // Tall thin predatory biomechanical humanoid (~2.32m!) with wet dark exoskeleton
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.14, 4, 10), skinMat);
  pelvis.position.y = 1.08;
  pelvis.rotation.z = Math.PI / 2;
  pelvis.castShadow = true;
  root.add(pelvis);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.085, 0.72, 12), skinMat);
  torso.position.y = 1.48;
  torso.castShadow = true;
  root.add(torso);

  // Subtle dorsal biomechanical spine ridge
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.62, 0.08), skinMat);
  ridge.position.set(0, 1.5, -0.11);
  ridge.castShadow = true;
  root.add(ridge);

  const head = new THREE.Group();
  head.position.set(0, 1.96, 0.05);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), skinMat);
  skull.scale.set(0.8, 1.32, 1.12);
  skull.position.y = 0.09;
  skull.castShadow = true;
  head.add(skull);

  for (const ex of [-0.046, 0.046]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), eyeMat);
    eye.scale.set(1.3, 0.55, 0.5);
    eye.position.set(ex, 0.1, 0.13);
    head.add(eye);
  }
  root.add(head);

  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.21, 1.78, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.48, 4, 8), skinMat);
    upper.position.y = -0.27;
    upper.castShadow = true;
    arm.add(upper);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.52, 4, 8), skinMat);
    fore.position.set(side * 0.02, -0.74, 0.08);
    fore.rotation.x = -0.28;
    fore.castShadow = true;
    arm.add(fore);
    root.add(arm);
    return arm;
  };

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 1.06, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.52, 4, 8), skinMat);
    thigh.position.y = -0.28;
    thigh.castShadow = true;
    leg.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.5, 4, 8), skinMat);
    shin.position.set(0, -0.8, -0.02);
    shin.castShadow = true;
    leg.add(shin);
    root.add(leg);
    return leg;
  };

  return {
    id: index,
    root,
    head,
    torso,
    leftArm: makeArm(-1),
    rightArm: makeArm(1),
    leftLeg: makeLeg(-1),
    rightLeg: makeLeg(1),
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    walkPhase: index * 1.9,
    breathPhase: index * 2.3,
    alertDistraction: null,
    distractionTimer: 0,
    blindedTimer: 0,
    active: false,
  };
}

function localTimeScale(pos: THREE.Vector3, timeMode: TimeMode, domes: ChronoDomeState[]): number {
  if (timeMode === 'frozen') return 0;
  if (timeMode === 'rewinding') return -0.8;
  for (const d of domes) {
    const dx = pos.x - d.x;
    const dy = pos.y - d.y;
    const dz = pos.z - d.z;
    if (dx * dx + dy * dy + dz * dz < d.radius * d.radius) return 0.1;
  }
  return 1;
}

export function createAliensSystem(): AliensHandle {
  const group = new THREE.Group();
  group.name = 'alien_entities_root';

  // Wet dark biomechanical exoskeleton catching sharp moonlight & lightning speculars!
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: '#11151b',
    roughness: 0.22,
    metalness: 0.32,
    clearcoat: 0.92,
    clearcoatRoughness: 0.14,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#9ec4d8' });

  const entities: AlienEntity[] = [0, 1, 2].map((i) => {
    const e = createAlienMesh(i, skinMat, eyeMat);
    e.root.visible = false;
    group.add(e.root);
    return e;
  });

  const spawnSquad = (centerZ = -27) => {
    const offsets: [number, number][] = [[-2.0, -0.5], [2.4, -2.5], [0.2, 4.0]];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      e.active = true;
      e.root.visible = true;
      e.pos.set(offsets[i][0], 0, centerZ + offsets[i][1]);
      e.target.set(i === 2 ? 0.0 : offsets[i][0] * 0.4, 0, i === 2 ? -13.5 : centerZ + 6.5);
      e.root.position.copy(e.pos);
      e.alertDistraction = null;
      e.distractionTimer = 0;
      e.blindedTimer = 0;
    }
  };

  const hideAll = () => {
    for (const e of entities) { e.active = false; e.root.visible = false; }
  };

  const distractAt = (worldPos: THREE.Vector3, durationSec = 7.0) => {
    for (const e of entities) {
      if (!e.active) continue;
      e.alertDistraction = worldPos.clone();
      e.distractionTimer = durationSec;
    }
  };

  const checkFlashlightGlare = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3) => {
    const toAlien = new THREE.Vector3();
    for (const e of entities) {
      if (!e.active) continue;
      toAlien.copy(e.pos).add(new THREE.Vector3(0, 1.8, 0)).sub(lightOrigin);
      const dist = toAlien.length();
      if (dist < 24 && toAlien.normalize().dot(lightDir) > 0.88) {
        e.blindedTimer = 1.6;
      }
    }
  };

  const tmpLook = new THREE.Vector3();

  const update = (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    chronoDomes: ChronoDomeState[],
  ) => {
    const clampedDt = Math.min(delta, 0.05);

    for (const e of entities) {
      if (!e.active) continue;
      const dt = clampedDt * localTimeScale(e.pos, timeMode, chronoDomes);
      if (dt === 0) continue;

      e.breathPhase += Math.abs(dt) * 1.8;
      if (e.distractionTimer > 0) {
        e.distractionTimer = Math.max(0, e.distractionTimer - Math.abs(dt));
        if (e.distractionTimer === 0) e.alertDistraction = null;
      }
      if (e.blindedTimer > 0) e.blindedTimer = Math.max(0, e.blindedTimer - Math.abs(dt));

      // Stalk continuously across helipad AND onto the metal bridge!
      const goal = e.alertDistraction ?? e.target;
      const toGoal = tmpLook.copy(goal).sub(e.pos);
      toGoal.y = 0;
      const dist = toGoal.length();
      const moving = dist > 1.6 && e.blindedTimer <= 0 && !e.alertDistraction;

      if (moving) {
        toGoal.normalize();
        e.pos.addScaledVector(toGoal, dt * 1.05);
        e.walkPhase += dt * 3.1;
      } else if (!e.alertDistraction && e.blindedTimer <= 0 && Math.random() < 0.01) {
        // Pick new prowling spot across neighboring rooftop & bridge
        const onBridge = e.id === 2;
        e.target.set(
          onBridge ? (Math.random() - 0.5) * 1.4 : (Math.random() - 0.5) * 12,
          0,
          onBridge ? -10 - Math.random() * 14 : -21 - Math.random() * 12,
        );
      }

      const lookPos = e.alertDistraction ?? playerPos;
      const yaw = Math.atan2(lookPos.x - e.pos.x, lookPos.z - e.pos.z);
      e.root.rotation.y = THREE.MathUtils.lerp(e.root.rotation.y, yaw, Math.min(1, Math.abs(dt) * 2.6));

      // Predatory crouching posture + shield face when blinded by flashlight!
      e.torso.scale.set(1 + Math.sin(e.breathPhase) * 0.05, 1, 1 + Math.sin(e.breathPhase) * 0.07);
      e.torso.rotation.x = e.blindedTimer > 0 ? 0.36 : moving ? 0.22 : 0.14;
      const swing = moving ? Math.sin(e.walkPhase) * 0.42 : Math.sin(e.breathPhase * 0.7) * 0.04;
      e.leftLeg.rotation.x = swing;
      e.rightLeg.rotation.x = -swing;

      if (e.blindedTimer > 0) {
        e.rightArm.rotation.x = -1.75;
        e.leftArm.rotation.x = -1.65;
        e.head.rotation.z = 0.25;
      } else {
        e.leftArm.rotation.x = -swing * 0.8 + 0.18;
        e.rightArm.rotation.x = swing * 0.8 + 0.18;
        // Eerie head tilt listening to player voice or thrown noises!
        e.head.rotation.z = e.alertDistraction ? 0.34 : Math.sin(elapsed * 0.8 + e.id) * 0.18;
      }
      e.head.rotation.x = Math.sin(e.breathPhase * 0.7) * 0.08;

      e.pos.x = THREE.MathUtils.clamp(e.pos.x, -8.8, 8.8);
      e.pos.z = THREE.MathUtils.clamp(e.pos.z, -34.5, -10.0);
      e.root.position.set(e.pos.x, Math.abs(Math.sin(e.walkPhase)) * (moving ? 0.045 : 0) - (e.blindedTimer > 0 ? 0.14 : 0), e.pos.z);
    }
  };

  const dispose = () => { skinMat.dispose(); eyeMat.dispose(); };

  return {
    group,
    spawnSquad,
    hideAll,
    distractAt,
    checkFlashlightGlare,
    isAnyVisible: () => entities.some((e) => e.active),
    update,
    dispose,
  };
}
