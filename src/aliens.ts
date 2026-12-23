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
  active: boolean;
}

export interface AliensHandle {
  group: THREE.Group;
  spawnSquad: (centerZ?: number) => void;
  hideAll: () => void;
  distractAt: (worldPos: THREE.Vector3, durationSec?: number) => void;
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

  // Slender tall eerie humanoid silhouette (~2.25m!)
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.16, 4, 10), skinMat);
  pelvis.position.y = 1.08;
  pelvis.rotation.z = Math.PI / 2;
  pelvis.castShadow = true;
  root.add(pelvis);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.1, 0.68, 12), skinMat);
  torso.position.y = 1.46;
  torso.castShadow = true;
  root.add(torso);

  // Faint bioluminescent sternum slit (very dim, realistic eerie glow!)
  const chestGlow = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.025), eyeMat);
  chestGlow.position.set(0, 1.54, 0.13);
  root.add(chestGlow);

  // Head group tracking player / distractions smoothly
  const head = new THREE.Group();
  head.position.set(0, 1.92, 0.02);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), skinMat);
  skull.scale.set(0.84, 1.24, 1.02);
  skull.position.y = 0.1;
  skull.castShadow = true;
  head.add(skull);

  // Subtle recessed pale-amber/ice-white bioluminescent eyes
  for (const ex of [-0.048, 0.048]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 6), eyeMat);
    eye.scale.set(1.25, 0.62, 0.5);
    eye.position.set(ex, 0.11, 0.125);
    head.add(eye);
  }
  root.add(head);

  // Elongated arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.2, 1.72, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.44, 4, 8), skinMat);
    upper.position.y = -0.25;
    upper.castShadow = true;
    arm.add(upper);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.46, 4, 8), skinMat);
    fore.position.set(side * 0.02, -0.68, 0.06);
    fore.rotation.x = -0.2;
    fore.castShadow = true;
    arm.add(fore);
    root.add(arm);
    return arm;
  };

  // Elongated legs
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 1.06, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.48, 4, 8), skinMat);
    thigh.position.y = -0.28;
    thigh.castShadow = true;
    leg.add(thigh);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.48, 4, 8), skinMat);
    shin.position.set(0, -0.78, -0.02);
    shin.castShadow = true;
    leg.add(shin);
    root.add(leg);
    return leg;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    id: index,
    root,
    head,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    walkPhase: index * 1.8,
    breathPhase: index * 2.3,
    alertDistraction: null,
    distractionTimer: 0,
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

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: '#181c22',
    roughness: 0.34,
    metalness: 0.18,
    clearcoat: 0.55,
    clearcoatRoughness: 0.25,
  });

  const eyeMat = new THREE.MeshBasicMaterial({ color: '#9fcce0' });

  const entities: AlienEntity[] = [0, 1, 2].map((i) => {
    const e = createAlienMesh(i, skinMat, eyeMat);
    e.root.visible = false;
    group.add(e.root);
    return e;
  });

  const spawnSquad = (centerZ = -27) => {
    const offsets: [number, number][] = [
      [-1.8, 0],
      [2.6, -2.1],
      [0.4, 3.2],
    ];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      e.active = true;
      e.root.visible = true;
      e.pos.set(offsets[i][0], 0, centerZ + offsets[i][1]);
      e.target.set(offsets[i][0] * 0.65, 0, centerZ + 4.5 + i * 1.4);
      e.root.position.copy(e.pos);
      e.alertDistraction = null;
      e.distractionTimer = 0;
    }
  };

  const hideAll = () => {
    for (const e of entities) {
      e.active = false;
      e.root.visible = false;
    }
  };

  const distractAt = (worldPos: THREE.Vector3, durationSec = 7.0) => {
    for (const e of entities) {
      if (!e.active) continue;
      e.alertDistraction = worldPos.clone();
      e.distractionTimer = durationSec;
    }
  };

  const tmpLook = new THREE.Vector3();

  const update = (
    _elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    chronoDomes: ChronoDomeState[],
  ) => {
    const clampedDt = Math.min(delta, 0.05);

    for (const e of entities) {
      if (!e.active) continue;
      const tScale = localTimeScale(e.pos, timeMode, chronoDomes);
      const dt = clampedDt * tScale;

      if (dt !== 0) {
        e.breathPhase += Math.abs(dt) * 1.6;
        if (e.distractionTimer > 0) {
          e.distractionTimer = Math.max(0, e.distractionTimer - Math.abs(dt));
          if (e.distractionTimer === 0) e.alertDistraction = null;
        }

        const goal = e.alertDistraction ?? e.target;
        const toGoal = tmpLook.copy(goal).sub(e.pos);
        toGoal.y = 0;
        const dist = toGoal.length();

        const isMoving = dist > 1.8 && !e.alertDistraction;
        if (isMoving) {
          toGoal.normalize();
          e.pos.addScaledVector(toGoal, dt * 1.15);
          e.walkPhase += dt * 3.4;
        } else {
          // Subtle idle shift
          e.walkPhase += dt * 0.25;
        }

        // Smooth facing angle toward distraction or player
        const lookPos = e.alertDistraction ?? playerPos;
        const yaw = Math.atan2(lookPos.x - e.pos.x, lookPos.z - e.pos.z);
        e.root.rotation.y = THREE.MathUtils.lerp(e.root.rotation.y, yaw, Math.min(1, Math.abs(dt) * 2.4));

        // Breathing & bipedal stride limb articulation
        e.torso.scale.set(
          1 + Math.sin(e.breathPhase) * 0.04,
          1,
          1 + Math.sin(e.breathPhase) * 0.06,
        );
        const swing = isMoving ? Math.sin(e.walkPhase) * 0.36 : Math.sin(e.breathPhase * 0.6) * 0.04;
        e.leftLeg.rotation.x = swing;
        e.rightLeg.rotation.x = -swing;
        e.leftArm.rotation.x = -swing * 0.7;
        e.rightArm.rotation.x = swing * 0.7;
        e.head.rotation.x = Math.sin(e.breathPhase * 0.7) * 0.07;
        e.head.rotation.z = Math.cos(e.breathPhase * 0.5) * 0.05;

        // Keep on helipad roof cleanly
        e.pos.x = THREE.MathUtils.clamp(e.pos.x, -8.5, 8.5);
        e.pos.z = THREE.MathUtils.clamp(e.pos.z, -34.5, -20.5);
        e.root.position.set(e.pos.x, Math.abs(Math.sin(e.walkPhase)) * (isMoving ? 0.04 : 0), e.pos.z);
      }
    }
  };

  const dispose = () => {
    skinMat.dispose();
    eyeMat.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  };

  return {
    group,
    spawnSquad,
    hideAll,
    distractAt,
    isAnyVisible: () => entities.some((e) => e.active),
    update,
    dispose,
  };
}
