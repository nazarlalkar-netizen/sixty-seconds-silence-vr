import * as THREE from 'three';
import { computeNavPath } from './navgraph';
import type { ProceduralTextures } from './textures';

type AlienMode = 'patrol' | 'stalk' | 'sprint' | 'listen' | 'blinded';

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
  navPath: THREE.Vector2[];
  mode: AlienMode;
  modeTimer: number;
  walkPhase: number;
  breathPhase: number;
  headTwitchTimer: number;
  headTwitchYaw: number;
  headTwitchRoll: number;
  alertPos: THREE.Vector3 | null;
  alertTimer: number;
  blindedTimer: number;
  hissCooldown: number;
  strikeCooldown: number;
  active: boolean;
}

export interface AliensHandle {
  group: THREE.Group;
  spawnSquad: (invadeMainRoof?: boolean) => void;
  sendToMainRoof: () => void;
  hideAll: () => void;
  distractAt: (worldPos: THREE.Vector3, durationSec?: number) => void;
  checkFlashlightGlare: (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3, onHiss?: () => void) => void;
  getNearestAlienPos: (from: THREE.Vector3) => THREE.Vector3 | null;
  getNearestAlienDist: (from: THREE.Vector3) => number;
  getAllActivePositions: () => THREE.Vector3[];
  isAnyVisible: () => boolean;
  update: (
    elapsed: number,
    delta: number,
    playerPos: THREE.Vector3,
    playerCrouching: boolean,
    playerLoud: boolean,
    npcPositions: { id: 'zhenya' | 'viktor' | 'yaroslav'; pos: THREE.Vector3 }[],
    sampleGroundHeight: (x: number, z: number) => number,
    onStrikeNpc: (id: 'zhenya' | 'viktor' | 'yaroslav', dirX: number, dirZ: number) => void,
    onShoveNear?: (pos: THREE.Vector3, dirX: number, dirZ: number) => void,
  ) => void;
  dispose: () => void;
}

// Full-map roaming nodes (helipad, bridge, main roof, shack doorway, lower terrace!)
const HUNT_POINTS: [number, number][] = [
  [0.0, -27.5],
  [-4.2, -25.2],
  [4.6, -26.5],
  [0.0, -13.5],
  [0.0, -7.8],
  [-0.4, -2.0],
  [0.9, 4.0], // peering into shack doorway!
  [3.6, 4.0], // entering shack!
  [-4.8, -1.8],
  [-12.2, 0.5], // lower terrace!
  [2.8, -3.2],
  [-0.6, 3.6],
];

const _toGoal = new THREE.Vector3();
const _toAlien = new THREE.Vector3();
const _tmpOut = new THREE.Vector3();

function buildArticulatedAlien(
  index: number,
  skinMat: THREE.Material,
  eyeMat: THREE.Material,
  shadowMat: THREE.Material,
  geos: THREE.BufferGeometry[],
): AlienRig {
  const track = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const root = new THREE.Group();
  root.name = `alien_hunter_${index}`;

  const contactShadow = new THREE.Mesh(track(new THREE.CircleGeometry(0.46, 14)), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  const pelvis = new THREE.Group();
  pelvis.position.y = 1.06;
  const pMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.088, 0.14, 4, 8)), skinMat);
  pMesh.rotation.z = Math.PI / 2;
  pMesh.castShadow = true;
  pelvis.add(pMesh);
  root.add(pelvis);

  const spine1 = new THREE.Group();
  spine1.position.y = 0.08;
  const s1m = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.068, 0.22, 8)), skinMat);
  s1m.position.y = 0.11; spine1.add(s1m);
  pelvis.add(spine1);

  const spine2 = new THREE.Group();
  spine2.position.y = 0.22;
  const s2m = new THREE.Mesh(track(new THREE.CylinderGeometry(0.145, 0.08, 0.28, 10)), skinMat);
  s2m.position.y = 0.14; s2m.scale.set(1.12, 1, 0.78); s2m.castShadow = true; spine2.add(s2m);
  for (let r = 0; r < 3; r++) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.06, 0.095)), skinMat);
    fin.position.set(0, 0.06 + r * 0.09, -0.115); fin.rotation.x = -0.35;
    spine2.add(fin);
  }
  spine1.add(spine2);

  const spine3 = new THREE.Group();
  spine3.position.y = 0.27;
  const s3m = new THREE.Mesh(track(new THREE.CylinderGeometry(0.17, 0.14, 0.2, 10)), skinMat);
  s3m.position.y = 0.09; s3m.scale.set(1.18, 1, 0.72); spine3.add(s3m);
  spine2.add(spine3);

  const neck = new THREE.Group();
  neck.position.set(0, 0.19, 0.04);
  const nm = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.042, 0.17, 4, 8)), skinMat);
  nm.position.set(0, 0.09, 0.02); nm.rotation.x = 0.24; neck.add(nm);
  spine3.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.19, 0.05);
  const skull = new THREE.Mesh(track(new THREE.SphereGeometry(0.115, 14, 10)), skinMat);
  skull.scale.set(0.84, 0.96, 1.5); skull.position.set(0, 0.07, -0.02); skull.castShadow = true; head.add(skull);
  const crest = new THREE.Mesh(track(new THREE.ConeGeometry(0.088, 0.36, 8)), skinMat);
  crest.rotation.x = -1.25; crest.position.set(0, 0.1, -0.18); head.add(crest);
  const jaw = new THREE.Mesh(track(new THREE.BoxGeometry(0.085, 0.065, 0.14)), skinMat);
  jaw.position.set(0, 0, 0.07); head.add(jaw);
  for (const ex of [-0.042, 0.042]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.015, 6, 5)), eyeMat);
    eye.scale.set(1.5, 0.44, 0.5); eye.position.set(ex, 0.08, 0.128); head.add(eye);
  }
  neck.add(head);

  const makeArm = (side: -1 | 1) => {
    const upperArm = new THREE.Group();
    upperArm.position.set(side * 0.21, 0.14, 0);
    const ua = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.031, 0.42, 4, 7)), skinMat);
    ua.position.y = -0.22; upperArm.add(ua);
    const foreArm = new THREE.Group();
    foreArm.position.set(0, -0.45, 0);
    const fa = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.024, 0.46, 4, 7)), skinMat);
    fa.position.y = -0.24; foreArm.add(fa);
    const palm = new THREE.Mesh(track(new THREE.BoxGeometry(0.044, 0.075, 0.024)), skinMat);
    palm.position.y = -0.49; foreArm.add(palm);
    for (const cIdx of [-1, 0, 1]) {
      const claw = new THREE.Mesh(track(new THREE.ConeGeometry(0.008, 0.13, 5)), skinMat);
      claw.position.set(cIdx * 0.016, -0.56, 0.018);
      claw.rotation.x = Math.PI + 0.38; claw.rotation.z = cIdx * -0.14;
      foreArm.add(claw);
    }
    upperArm.add(foreArm); spine3.add(upperArm);
    return { upperArm, foreArm };
  };

  const makeLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.11, -0.03, 0);
    const th = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.046, 0.42, 4, 7)), skinMat);
    th.position.set(0, -0.23, 0.02); th.castShadow = true; thigh.add(th);
    const shin = new THREE.Group();
    shin.position.set(0, -0.46, 0.04);
    const sh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.03, 0.44, 4, 7)), skinMat);
    sh.position.set(0, -0.22, -0.04); sh.rotation.x = 0.2; shin.add(sh);
    const foot = new THREE.Group();
    foot.position.set(0, -0.45, -0.08);
    const meta = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.022, 0.18, 4, 5)), skinMat);
    meta.position.set(0, -0.07, 0.06); meta.rotation.x = -0.58; foot.add(meta);
    const toes = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.025, 0.13)), skinMat);
    toes.position.set(0, -0.14, 0.14); foot.add(toes);
    shin.add(foot); thigh.add(shin); pelvis.add(thigh);
    return { thigh, shin, foot };
  };

  const la = makeArm(-1); const ra = makeArm(1);
  const ll = makeLeg(-1); const rl = makeLeg(1);

  return {
    id: index, root, contactShadow, pelvis, spine1, spine2, spine3, neck, head,
    leftUpperArm: la.upperArm, leftForeArm: la.foreArm, rightUpperArm: ra.upperArm, rightForeArm: ra.foreArm,
    leftThigh: ll.thigh, leftShin: ll.shin, leftFoot: ll.foot, rightThigh: rl.thigh, rightShin: rl.shin, rightFoot: rl.foot,
    pos: new THREE.Vector3(), navPath: [], mode: 'patrol', modeTimer: 2,
    walkPhase: index * 1.9, breathPhase: index * 2.3,
    headTwitchTimer: 1.2 + index * 0.6, headTwitchYaw: 0, headTwitchRoll: 0,
    alertPos: null, alertTimer: 0, blindedTimer: 0, hissCooldown: 0, strikeCooldown: 0, active: false,
  };
}

export function createAliensSystem(textures: ProceduralTextures): AliensHandle {
  const group = new THREE.Group();
  group.name = 'alien_hunters_fullmap';
  const geometries: THREE.BufferGeometry[] = [];

  const skinMat = new THREE.MeshPhysicalMaterial({
    map: textures.alienChitin.map,
    normalMap: textures.alienChitin.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.alienChitin.roughnessMap,
    emissive: new THREE.Color('#4ca8c4'),
    emissiveMap: textures.alienChitin.emissiveMap,
    emissiveIntensity: 0.42,
    color: '#1b222c',
    roughness: 0.18,
    metalness: 0.36,
    clearcoat: 0.96,
    clearcoatRoughness: 0.1,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#a5def0' });
  const shadowMat = new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.72, depthWrite: false });

  const entities: AlienRig[] = [0, 1, 2].map((i) => {
    const e = buildArticulatedAlien(i, skinMat, eyeMat, shadowMat, geometries);
    e.root.visible = false;
    group.add(e.root);
    return e;
  });

  const activePosCache = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let aiTickAcc = 0;

  const setGoal = (e: AlienRig, gx: number, gz: number) => {
    e.navPath = computeNavPath(e.pos.x, e.pos.z, gx, gz);
  };

  const spawnSquad = (invadeMainRoof = false) => {
    const spawns: [number, number][] = [[-2.6, -27.2], [3.1, -26.4], [0.0, -19.5]];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      e.active = true;
      e.root.visible = true;
      e.pos.set(spawns[i][0], 0, spawns[i][1]);
      e.root.position.copy(e.pos);
      e.alertPos = null;
      e.alertTimer = 0;
      e.blindedTimer = 0;
      e.mode = invadeMainRoof && i === 2 ? 'stalk' : 'patrol';
      if (invadeMainRoof) {
        const tgt: [number, number] = i === 2 ? [-0.4, -2.0] : i === 0 ? [0.0, -13.0] : [0.9, 4.0];
        setGoal(e, tgt[0], tgt[1]);
      } else {
        setGoal(e, i === 2 ? 0.0 : spawns[i][0], i === 2 ? -10.5 : -22.5);
      }
    }
  };

  const sendToMainRoof = () => {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) {
        e.active = true;
        e.root.visible = true;
        e.pos.set(i === 0 ? -1.5 : 1.5, 0, -24 - i * 2);
      }
      e.mode = i === 2 ? 'sprint' : 'stalk';
      const goal: [number, number] = i === 0 ? [-0.4, -2.0] : i === 1 ? [0.9, 4.0] : [-4.2, -1.8];
      setGoal(e, goal[0], goal[1]);
    }
  };

  const hideAll = () => {
    for (let i = 0; i < entities.length; i++) {
      entities[i].active = false;
      entities[i].root.visible = false;
    }
  };

  const distractAt = (worldPos: THREE.Vector3, durationSec = 8.0) => {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;
      if (!e.alertPos) e.alertPos = new THREE.Vector3();
      e.alertPos.copy(worldPos);
      e.alertTimer = durationSec;
      e.mode = 'listen';
      e.modeTimer = 0.85;
      setGoal(e, worldPos.x, worldPos.z);
    }
  };

  const checkFlashlightGlare = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3, onHiss?: () => void) => {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;
      _toAlien.set(e.pos.x, e.pos.y + 1.75, e.pos.z).sub(lightOrigin);
      const dist = _toAlien.length();
      if (dist < 22 && _toAlien.divideScalar(dist).dot(lightDir) > 0.88) {
        if (e.blindedTimer <= 0 && e.hissCooldown <= 0) {
          e.hissCooldown = 4.2;
          onHiss?.();
        }
        e.blindedTimer = 1.9;
        e.mode = 'blinded';
        e.pos.z -= 0.04;
      }
    }
  };

  const getNearestAlienPos = (from: THREE.Vector3): THREE.Vector3 | null => {
    let best: AlienRig | null = null;
    let bestSq = Infinity;
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;
      const dSq = e.pos.distanceToSquared(from);
      if (dSq < bestSq) { bestSq = dSq; best = e; }
    }
    if (!best) return null;
    return _tmpOut.copy(best.pos);
  };

  const getNearestAlienDist = (from: THREE.Vector3): number => {
    let bestSq = Infinity;
    for (let i = 0; i < entities.length; i++) {
      if (!entities[i].active) continue;
      const dSq = entities[i].pos.distanceToSquared(from);
      if (dSq < bestSq) bestSq = dSq;
    }
    return bestSq === Infinity ? 999 : Math.sqrt(bestSq);
  };

  const getAllActivePositions = () => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < entities.length; i++) {
      if (entities[i].active) {
        activePosCache[i].copy(entities[i].pos);
        out.push(activePosCache[i]);
      }
    }
    return out;
  };

  const update = (
    elapsed: number,
    delta: number,
    playerPos: THREE.Vector3,
    playerCrouching: boolean,
    playerLoud: boolean,
    npcPositions: { id: 'zhenya' | 'viktor' | 'yaroslav'; pos: THREE.Vector3 }[],
    sampleGroundHeight: (x: number, z: number) => number,
    onStrikeNpc: (id: 'zhenya' | 'viktor' | 'yaroslav', dirX: number, dirZ: number) => void,
    onShoveNear?: (pos: THREE.Vector3, dirX: number, dirZ: number) => void,
  ) => {
    const dt = Math.min(delta, 0.05);
    skinMat.emissiveIntensity = 0.28 + Math.sin(elapsed * 2.1) * 0.16;

    // Throttled 10Hz AI sensing & NavGraph planning (Quest 3 CPU savings!)
    aiTickAcc += dt;
    const runAiThink = aiTickAcc >= 0.1;
    if (runAiThink) aiTickAcc = 0;

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;

      e.breathPhase += dt * 2.1;
      if (e.hissCooldown > 0) e.hissCooldown -= dt;
      if (e.strikeCooldown > 0) e.strikeCooldown -= dt;
      if (e.alertTimer > 0) {
        e.alertTimer -= dt;
        if (e.alertTimer <= 0) e.alertPos = null;
      }
      if (e.blindedTimer > 0) {
        e.blindedTimer -= dt;
        if (e.blindedTimer <= 0) e.mode = 'stalk';
      }
      if (e.mode === 'listen') {
        e.modeTimer -= dt;
        if (e.modeTimer <= 0) e.mode = e.alertPos ? 'sprint' : 'stalk';
      }

      if (runAiThink && e.blindedTimer <= 0 && e.mode !== 'listen') {
        // Stealth detection: crouching quiet player hides within 3.2m; standing/loud gets hunted from 13m!
        const detectRange = playerLoud ? 16 : playerCrouching ? 2.8 : 11.5;
        const pd = Math.hypot(playerPos.x - e.pos.x, playerPos.z - e.pos.z);
        if (pd < detectRange) {
          e.mode = pd < 6.0 ? 'sprint' : 'stalk';
          setGoal(e, playerPos.x, playerPos.z);
        } else if (e.navPath.length === 0) {
          const [hx, hz] = HUNT_POINTS[Math.floor(Math.random() * HUNT_POINTS.length)];
          e.mode = Math.random() < 0.25 ? 'sprint' : Math.random() < 0.65 ? 'stalk' : 'patrol';
          setGoal(e, hx, hz);
        }

        // Physical strike on nearby NPCs -> triggers Euphoria Knockdown!
        if (e.strikeCooldown <= 0) {
          for (let n = 0; n < npcPositions.length; n++) {
            const np = npcPositions[n];
            const dx = np.pos.x - e.pos.x;
            const dz = np.pos.z - e.pos.z;
            const nd = Math.hypot(dx, dz);
            if (nd < 1.35) {
              e.strikeCooldown = 5.5;
              const inv = nd > 0.01 ? 1 / nd : 1;
              onStrikeNpc(np.id, dx * inv, dz * inv);
              break;
            }
          }
        }
      }

      // Full-map NavGraph waypoint following (crosses bridge, enters shack, walks stairs!)
      let moving = false;
      if (e.navPath.length > 0 && e.mode !== 'blinded' && e.mode !== 'listen') {
        const wp = e.navPath[0];
        _toGoal.set(wp.x - e.pos.x, 0, wp.y - e.pos.z);
        const dist = _toGoal.length();
        if (dist < 0.55) {
          e.navPath.shift();
        } else {
          moving = true;
          const speed = e.mode === 'sprint' ? 3.1 : e.mode === 'stalk' ? 1.55 : 1.05;
          _toGoal.divideScalar(dist);
          e.pos.x += _toGoal.x * speed * dt;
          e.pos.z += _toGoal.z * speed * dt;
          e.walkPhase += dt * speed * 3.5;
          onShoveNear?.(e.pos, _toGoal.x, _toGoal.z);

          const yaw = Math.atan2(_toGoal.x, _toGoal.z);
          let diff = yaw - e.root.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          e.root.rotation.y += diff * Math.min(1, dt * 4.5);
        }
      } else if (e.alertPos || !moving) {
        const tx = e.alertPos ? e.alertPos.x : playerPos.x;
        const tz = e.alertPos ? e.alertPos.z : playerPos.z;
        const yaw = Math.atan2(tx - e.pos.x, tz - e.pos.z);
        let diff = yaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 5.0);
      }

      e.headTwitchTimer -= dt;
      if (e.headTwitchTimer <= 0) {
        e.headTwitchTimer = e.mode === 'listen' ? 0.35 + Math.random() * 0.3 : 1.2 + Math.random() * 1.6;
        e.headTwitchYaw = (Math.random() - 0.5) * (e.mode === 'listen' ? 0.85 : 0.45);
        e.headTwitchRoll = (Math.random() - 0.5) * 0.6;
      }

      const breath = Math.sin(e.breathPhase);
      const blinded = e.mode === 'blinded';
      const crouch = blinded ? -0.18 : e.mode === 'stalk' ? -0.16 : e.mode === 'sprint' ? -0.12 : -0.05;
      const floorY = sampleGroundHeight(e.pos.x, e.pos.z);
      e.pelvis.position.y = 1.06 + crouch + (moving ? Math.abs(Math.sin(e.walkPhase)) * 0.055 : breath * 0.015);
      e.root.position.set(e.pos.x, floorY, e.pos.z);

      e.spine1.rotation.x = blinded ? 0.25 : e.mode === 'sprint' ? 0.32 : e.mode === 'stalk' ? 0.22 : 0.1;
      e.spine2.scale.set(1 + breath * 0.07, 1, 1 + breath * 0.09);
      e.spine2.rotation.x = blinded ? 0.22 : e.mode === 'sprint' ? 0.28 : 0.14;
      e.spine3.rotation.x = 0.14;
      e.spine3.rotation.y = moving ? Math.sin(e.walkPhase) * 0.11 : 0;

      e.neck.rotation.x = blinded ? -0.25 : -0.28;
      e.head.rotation.y = THREE.MathUtils.lerp(e.head.rotation.y, e.headTwitchYaw, Math.min(1, dt * 16));
      e.head.rotation.z = THREE.MathUtils.lerp(e.head.rotation.z, blinded ? 0.36 : e.mode === 'listen' ? 0.48 : e.headTwitchRoll, Math.min(1, dt * 14));

      const swing = moving ? Math.sin(e.walkPhase) * (e.mode === 'sprint' ? 0.68 : 0.48) : breath * 0.03;
      const liftL = moving ? Math.max(0, -Math.cos(e.walkPhase)) * 0.45 : 0.14;
      const liftR = moving ? Math.max(0, Math.cos(e.walkPhase)) * 0.45 : 0.14;
      e.leftThigh.rotation.x = swing - 0.18; e.rightThigh.rotation.x = -swing - 0.18;
      e.leftShin.rotation.x = 0.24 + liftL; e.rightShin.rotation.x = 0.24 + liftR;
      e.leftFoot.rotation.x = -0.15 - liftL * 0.5; e.rightFoot.rotation.x = -0.15 - liftR * 0.5;

      if (blinded) {
        e.leftUpperArm.rotation.set(-1.78, 0.35, -0.2); e.leftForeArm.rotation.set(-1.05, 0, -0.45);
        e.rightUpperArm.rotation.set(-1.85, -0.35, 0.2); e.rightForeArm.rotation.set(-1.05, 0, 0.45);
      } else {
        e.leftUpperArm.rotation.set(-swing * 0.78 - 0.26, 0.08, 0.12);
        e.leftForeArm.rotation.set(-0.5 - Math.abs(swing) * 0.3, 0, 0);
        e.rightUpperArm.rotation.set(swing * 0.78 - 0.26, -0.08, -0.12);
        e.rightForeArm.rotation.set(-0.5 - Math.abs(swing) * 0.3, 0, 0);
      }
    }
  };

  const dispose = () => {
    skinMat.dispose(); eyeMat.dispose(); shadowMat.dispose();
    for (const g of geometries) g.dispose();
  };

  return {
    group, spawnSquad, sendToMainRoof, hideAll, distractAt, checkFlashlightGlare,
    getNearestAlienPos, getNearestAlienDist, getAllActivePositions,
    isAnyVisible: () => entities.some((e) => e.active),
    update, dispose,
  };
}
