import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { ChronoDomeState, TimeMode } from './types';

interface AlienRig {
  id: number;
  root: THREE.Group;
  contactShadow: THREE.Mesh;
  pelvis: THREE.Group;
  spine1: THREE.Group;
  spine2: THREE.Group;
  spine3: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftUpperArm: THREE.Group;
  leftForeArm: THREE.Group;
  rightUpperArm: THREE.Group;
  rightForeArm: THREE.Group;
  leftThigh: THREE.Group;
  leftShin: THREE.Group;
  leftFoot: THREE.Group;
  rightThigh: THREE.Group;
  rightShin: THREE.Group;
  rightFoot: THREE.Group;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  walkPhase: number;
  breathPhase: number;
  headTwitchTimer: number;
  headTwitchTargetYaw: number;
  headTwitchTargetRoll: number;
  alertDistraction: THREE.Vector3 | null;
  distractionTimer: number;
  blindedTimer: number;
  hissCooldown: number;
  active: boolean;
}

export interface AliensHandle {
  group: THREE.Group;
  spawnSquad: (centerZ?: number) => void;
  hideAll: () => void;
  distractAt: (worldPos: THREE.Vector3, durationSec?: number) => void;
  checkFlashlightGlare: (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3, onHiss?: () => void) => void;
  getNearestAlienPos: (from: THREE.Vector3) => THREE.Vector3 | null;
  isAnyVisible: () => boolean;
  update: (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    chronoDomes: ChronoDomeState[],
    sampleGroundHeight?: (x: number, z: number) => number,
  ) => void;
  dispose: () => void;
}

/**
 * Multi-jointed biomechanical predator (~2.15m tall):
 * pelvis -> spine1..3 -> neck -> elongated swept head -> clawed arms -> digitigrade legs!
 */
function buildArticulatedAlien(
  index: number,
  skinMat: THREE.Material,
  eyeMat: THREE.Material,
  shadowMat: THREE.Material,
  geometries: THREE.BufferGeometry[],
): AlienRig {
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const root = new THREE.Group();
  root.name = `alien_articulated_${index}`;

  const contactShadow = new THREE.Mesh(track(new THREE.CircleGeometry(0.46, 16)), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  const pelvis = new THREE.Group();
  pelvis.position.y = 1.06;
  const pelvisMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.088, 0.14, 4, 10)), skinMat);
  pelvisMesh.rotation.z = Math.PI / 2;
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);
  root.add(pelvis);

  // Articulated arched biomechanical spine (3 segments)
  const spine1 = new THREE.Group();
  spine1.position.y = 0.08;
  const s1Mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.068, 0.22, 10)), skinMat);
  s1Mesh.position.y = 0.11;
  s1Mesh.castShadow = true;
  spine1.add(s1Mesh);
  pelvis.add(spine1);

  const spine2 = new THREE.Group();
  spine2.position.y = 0.22;
  const s2Mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.145, 0.08, 0.28, 12)), skinMat);
  s2Mesh.position.y = 0.14;
  s2Mesh.scale.set(1.12, 1, 0.78);
  s2Mesh.castShadow = true;
  spine2.add(s2Mesh);
  // Dorsal biomechanical rib ridge
  for (let r = 0; r < 3; r++) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.06, 0.095)), skinMat);
    fin.position.set(0, 0.06 + r * 0.09, -0.115);
    fin.rotation.x = -0.35;
    fin.castShadow = true;
    spine2.add(fin);
  }
  spine1.add(spine2);

  const spine3 = new THREE.Group();
  spine3.position.y = 0.27;
  const s3Mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.17, 0.14, 0.2, 12)), skinMat);
  s3Mesh.position.y = 0.09;
  s3Mesh.scale.set(1.18, 1, 0.72);
  s3Mesh.castShadow = true;
  spine3.add(s3Mesh);
  spine2.add(spine3);

  // Elongated neck + swept biomechanical cranium + recessed glowing eye slits
  const neck = new THREE.Group();
  neck.position.set(0, 0.19, 0.04);
  const neckMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.045, 0.15, 4, 8)), skinMat);
  neckMesh.position.set(0, 0.09, 0.02);
  neckMesh.rotation.x = 0.22;
  neckMesh.castShadow = true;
  neck.add(neckMesh);
  spine3.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.18, 0.05);
  const skull = new THREE.Mesh(track(new THREE.SphereGeometry(0.115, 16, 12)), skinMat);
  skull.scale.set(0.84, 0.96, 1.48);
  skull.position.set(0, 0.07, -0.02);
  skull.castShadow = true;
  head.add(skull);
  // Rear cranial crest
  const crest = new THREE.Mesh(track(new THREE.ConeGeometry(0.088, 0.34, 10)), skinMat);
  crest.rotation.x = -1.25;
  crest.position.set(0, 0.1, -0.17);
  crest.castShadow = true;
  head.add(crest);
  // Subtle recessed jaw
  const jaw = new THREE.Mesh(track(new THREE.BoxGeometry(0.085, 0.065, 0.14)), skinMat);
  jaw.position.set(0, 0.0, 0.07);
  head.add(jaw);
  for (const ex of [-0.042, 0.042]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.015, 8, 6)), eyeMat);
    eye.scale.set(1.45, 0.45, 0.5);
    eye.position.set(ex, 0.08, 0.125);
    head.add(eye);
  }
  neck.add(head);

  // Clawed elongated predator arms (shoulder -> upperArm -> foreArm -> 3 curved claws)
  const makeArm = (side: -1 | 1) => {
    const upperArm = new THREE.Group();
    upperArm.position.set(side * 0.21, 0.14, 0.0);
    const uaMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.032, 0.4, 4, 8)), skinMat);
    uaMesh.position.y = -0.22;
    uaMesh.castShadow = true;
    upperArm.add(uaMesh);

    const foreArm = new THREE.Group();
    foreArm.position.set(0, -0.44, 0);
    const faMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.025, 0.44, 4, 8)), skinMat);
    faMesh.position.y = -0.24;
    faMesh.castShadow = true;
    foreArm.add(faMesh);

    // Palm + 3 elongated curved claws
    const hand = new THREE.Group();
    hand.position.set(0, -0.47, 0.01);
    const palm = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.075, 0.025)), skinMat);
    palm.position.y = -0.02;
    hand.add(palm);
    for (const cIdx of [-1, 0, 1]) {
      const claw = new THREE.Mesh(track(new THREE.ConeGeometry(0.008, 0.12, 5)), skinMat);
      claw.position.set(cIdx * 0.016, -0.09, 0.018);
      claw.rotation.x = Math.PI + 0.38;
      claw.rotation.z = cIdx * -0.14;
      hand.add(claw);
    }
    foreArm.add(hand);
    upperArm.add(foreArm);
    spine3.add(upperArm);
    return { upperArm, foreArm };
  };

  // Digitigrade reverse-joint predator legs (thigh -> shin -> digitigrade foot)
  const makeLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.11, -0.03, 0);
    const thMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.048, 0.42, 4, 8)), skinMat);
    thMesh.position.set(0, -0.23, 0.02);
    thMesh.castShadow = true;
    thigh.add(thMesh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.46, 0.04);
    const shMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.031, 0.44, 4, 8)), skinMat);
    shMesh.position.set(0, -0.22, -0.04);
    shMesh.rotation.x = 0.2;
    shMesh.castShadow = true;
    shin.add(shMesh);

    const foot = new THREE.Group();
    foot.position.set(0, -0.45, -0.08);
    const metatarsal = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.022, 0.18, 4, 6)), skinMat);
    metatarsal.position.set(0, -0.07, 0.06);
    metatarsal.rotation.x = -0.58;
    foot.add(metatarsal);
    const toes = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.025, 0.13)), skinMat);
    toes.position.set(0, -0.14, 0.14);
    foot.add(toes);
    shin.add(foot);
    thigh.add(shin);
    pelvis.add(thigh);
    return { thigh, shin, foot };
  };

  const la = makeArm(-1);
  const ra = makeArm(1);
  const ll = makeLeg(-1);
  const rl = makeLeg(1);

  return {
    id: index,
    root,
    contactShadow,
    pelvis,
    spine1,
    spine2,
    spine3,
    neck,
    head,
    leftUpperArm: la.upperArm,
    leftForeArm: la.foreArm,
    rightUpperArm: ra.upperArm,
    rightForeArm: ra.foreArm,
    leftThigh: ll.thigh,
    leftShin: ll.shin,
    leftFoot: ll.foot,
    rightThigh: rl.thigh,
    rightShin: rl.shin,
    rightFoot: rl.foot,
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    walkPhase: index * 1.9,
    breathPhase: index * 2.3,
    headTwitchTimer: 1.5 + index * 0.7,
    headTwitchTargetYaw: 0,
    headTwitchTargetRoll: 0,
    alertDistraction: null,
    distractionTimer: 0,
    blindedTimer: 0,
    hissCooldown: 0,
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

export function createAliensSystem(textures: ProceduralTextures): AliensHandle {
  const group = new THREE.Group();
  group.name = 'alien_entities_root';
  const geometries: THREE.BufferGeometry[] = [];

  // Wet ribbed biomechanical exoskeleton catching moonlight, lightning & faint pulsing veins!
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: textures.alienChitin.map,
    normalMap: textures.alienChitin.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.alienChitin.roughnessMap,
    emissive: new THREE.Color('#4ca8c4'),
    emissiveMap: textures.alienChitin.emissiveMap,
    emissiveIntensity: 0.45,
    color: '#1b222c',
    roughness: 0.18,
    metalness: 0.36,
    clearcoat: 0.96,
    clearcoatRoughness: 0.1,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#9ed8ec' });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const entities: AlienRig[] = [0, 1, 2].map((i) => {
    const e = buildArticulatedAlien(i, skinMat, eyeMat, shadowMat, geometries);
    e.root.visible = false;
    group.add(e.root);
    return e;
  });

  const spawnSquad = (centerZ = -27) => {
    const offsets: [number, number][] = [[-2.4, -1.2], [2.6, -2.5], [0.1, 4.6]];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      e.active = true;
      e.root.visible = true;
      e.pos.set(offsets[i][0], 0, centerZ + offsets[i][1]);
      e.target.set(i === 2 ? 0.0 : offsets[i][0] * 0.5, 0, i === 2 ? -12.5 : centerZ + 6.0);
      e.root.position.copy(e.pos);
      e.alertDistraction = null;
      e.distractionTimer = 0;
      e.blindedTimer = 0;
    }
  };

  const hideAll = () => {
    for (const e of entities) {
      e.active = false;
      e.root.visible = false;
    }
  };

  const distractAt = (worldPos: THREE.Vector3, durationSec = 7.5) => {
    for (const e of entities) {
      if (!e.active) continue;
      e.alertDistraction = worldPos.clone();
      e.distractionTimer = durationSec;
    }
  };

  const checkFlashlightGlare = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3, onHiss?: () => void) => {
    const toAlien = new THREE.Vector3();
    for (const e of entities) {
      if (!e.active) continue;
      toAlien.copy(e.pos).add(new THREE.Vector3(0, 1.75, 0)).sub(lightOrigin);
      const dist = toAlien.length();
      if (dist < 24 && toAlien.normalize().dot(lightDir) > 0.88) {
        if (e.blindedTimer <= 0 && e.hissCooldown <= 0) {
          e.hissCooldown = 4.0;
          onHiss?.();
        }
        e.blindedTimer = 1.9;
        // Back away slightly from flashlight beam
        e.pos.z = THREE.MathUtils.clamp(e.pos.z - 0.025, -34.5, -10.0);
      }
    }
  };

  const getNearestAlienPos = (from: THREE.Vector3): THREE.Vector3 | null => {
    let best: THREE.Vector3 | null = null;
    let bestDist = Infinity;
    for (const e of entities) {
      if (!e.active) continue;
      const d = e.pos.distanceTo(from);
      if (d < bestDist) {
        bestDist = d;
        best = e.pos.clone();
      }
    }
    return best;
  };

  const tmpLook = new THREE.Vector3();

  const update = (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    chronoDomes: ChronoDomeState[],
    sampleGroundHeight: (x: number, z: number) => number = () => 0,
  ) => {
    const clampedDt = Math.min(delta, 0.05);
    // Subtle bioluminescent vein pulse tied to global time
    if (timeMode === 'running') {
      skinMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 2.1) * 0.16;
    }

    for (const e of entities) {
      if (!e.active) continue;
      const scale = localTimeScale(e.pos, timeMode, chronoDomes);
      const dt = clampedDt * scale;
      if (dt === 0) continue;

      const absDt = Math.abs(dt);
      e.breathPhase += absDt * 2.1;
      if (e.hissCooldown > 0) e.hissCooldown = Math.max(0, e.hissCooldown - absDt);
      if (e.distractionTimer > 0) {
        e.distractionTimer = Math.max(0, e.distractionTimer - absDt);
        if (e.distractionTimer === 0) e.alertDistraction = null;
      }
      if (e.blindedTimer > 0) e.blindedTimer = Math.max(0, e.blindedTimer - absDt);

      // Stalk continuously across helipad and onto bridge (no static mannequins!)
      const goal = e.alertDistraction ?? e.target;
      const toGoal = tmpLook.copy(goal).sub(e.pos);
      toGoal.y = 0;
      const dist = toGoal.length();
      const moving = dist > 1.25 && e.blindedTimer <= 0;

      if (moving) {
        toGoal.normalize();
        const speed = e.alertDistraction ? 1.48 : 1.12;
        const nx = THREE.MathUtils.clamp(e.pos.x + toGoal.x * speed * dt, -8.8, 8.8);
        const nz = THREE.MathUtils.clamp(e.pos.z + toGoal.z * speed * dt, -34.5, -9.2);
        // Keep bridge prowler inside bridge rails when Z > -18.8
        e.pos.x = nz > -18.8 ? THREE.MathUtils.clamp(nx, -1.05, 1.05) : nx;
        e.pos.z = nz;
        e.walkPhase += dt * (speed * 3.4);
      } else if (!e.alertDistraction && e.blindedTimer <= 0) {
        const onBridge = e.id === 2;
        e.target.set(
          onBridge ? (Math.random() - 0.5) * 1.1 : (Math.random() - 0.5) * 12.5,
          0,
          onBridge ? -9.8 - Math.random() * 14.0 : -20.5 - Math.random() * 12.5,
        );
      }

      // Smooth body yaw toward movement goal or player
      const lookTarget = e.alertDistraction ?? (moving ? e.target : playerPos);
      const yaw = Math.atan2(lookTarget.x - e.pos.x, lookTarget.z - e.pos.z);
      e.root.rotation.y = THREE.MathUtils.lerp(e.root.rotation.y, yaw, Math.min(1, absDt * 3.0));

      // Creepy jerky predatory head twitches toward player / distractions
      e.headTwitchTimer -= absDt;
      if (e.headTwitchTimer <= 0) {
        e.headTwitchTimer = e.alertDistraction ? 0.65 + Math.random() * 0.5 : 1.3 + Math.random() * 1.8;
        e.headTwitchTargetYaw = (Math.random() - 0.5) * (e.alertDistraction ? 0.65 : 0.45);
        e.headTwitchTargetRoll = (Math.random() - 0.5) * 0.52;
      }

      const breath = Math.sin(e.breathPhase);
      const blinded = e.blindedTimer > 0;
      const crouch = blinded ? -0.18 : moving ? -0.06 : -0.1;

      // Grounding + subtle stalking bob
      const floorY = sampleGroundHeight(e.pos.x, e.pos.z);
      const bob = moving ? Math.abs(Math.sin(e.walkPhase)) * 0.055 : breath * 0.015;
      e.pelvis.position.y = 1.06 + crouch + bob;
      e.root.position.set(e.pos.x, floorY, e.pos.z);

      // Ribcage breathing & arched predator spine
      e.spine1.rotation.x = blinded ? 0.25 : moving ? 0.14 : 0.1;
      e.spine2.scale.set(1 + breath * 0.06, 1, 1 + breath * 0.08);
      e.spine2.rotation.x = blinded ? 0.22 : moving ? 0.18 : 0.14;
      e.spine3.rotation.x = blinded ? 0.15 : 0.12;
      e.spine3.rotation.y = Math.sin(e.walkPhase) * (moving ? 0.09 : 0.02);

      // Jerky snapping head tracking
      e.neck.rotation.x = blinded ? -0.25 : -0.26;
      e.head.rotation.y = THREE.MathUtils.lerp(e.head.rotation.y, e.headTwitchTargetYaw, Math.min(1, absDt * 14));
      e.head.rotation.z = THREE.MathUtils.lerp(
        e.head.rotation.z,
        blinded ? 0.34 : e.alertDistraction ? 0.42 : e.headTwitchTargetRoll,
        Math.min(1, absDt * 12),
      );
      e.head.rotation.x = Math.sin(e.breathPhase * 0.8) * 0.08;

      // Digitigrade leg stride
      const swing = moving ? Math.sin(e.walkPhase) * 0.52 : breath * 0.03;
      const liftL = moving ? Math.max(0, -Math.cos(e.walkPhase)) * 0.42 : 0.14;
      const liftR = moving ? Math.max(0, Math.cos(e.walkPhase)) * 0.42 : 0.14;
      e.leftThigh.rotation.x = swing - 0.18;
      e.rightThigh.rotation.x = -swing - 0.18;
      e.leftShin.rotation.x = 0.24 + liftL;
      e.rightShin.rotation.x = 0.24 + liftR;
      e.leftFoot.rotation.x = -0.15 - liftL * 0.5;
      e.rightFoot.rotation.x = -0.15 - liftR * 0.5;

      // Arms: shield face + recoil from flashlight glare, or sinister prowling swing!
      if (blinded) {
        e.leftUpperArm.rotation.set(-1.75, 0.35, -0.2);
        e.leftForeArm.rotation.set(-1.05, 0, -0.45);
        e.rightUpperArm.rotation.set(-1.85, -0.35, 0.2);
        e.rightForeArm.rotation.set(-1.05, 0, 0.45);
      } else {
        e.leftUpperArm.rotation.set(-swing * 0.72 - 0.25, 0.08, 0.12);
        e.leftForeArm.rotation.set(-0.48 - Math.abs(swing) * 0.28, 0, 0);
        e.rightUpperArm.rotation.set(swing * 0.72 - 0.25, -0.08, -0.12);
        e.rightForeArm.rotation.set(-0.48 - Math.abs(swing) * 0.28, 0, 0);
      }
    }
  };

  const dispose = () => {
    skinMat.dispose();
    eyeMat.dispose();
    shadowMat.dispose();
    for (const g of geometries) g.dispose();
  };

  return {
    group,
    spawnSquad,
    hideAll,
    distractAt,
    checkFlashlightGlare,
    getNearestAlienPos,
    isAnyVisible: () => entities.some((e) => e.active),
    update,
    dispose,
  };
}
