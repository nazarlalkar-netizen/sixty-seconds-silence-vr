import * as THREE from 'three';
import { computeNavPath } from './navgraph';
import type { ProceduralTextures } from './textures';

type AlienMode = 'patrol' | 'stalk' | 'sprint' | 'listen' | 'blinded';

interface AlienRig {
  id: number;
  root: THREE.Group;
  contactShadow: THREE.Mesh;
  pelvis: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftUpperArm: THREE.Group;
  leftForeArm: THREE.Group;
  rightUpperArm: THREE.Group;
  rightForeArm: THREE.Group;
  leftThigh: THREE.Group;
  leftShin: THREE.Group;
  rightThigh: THREE.Group;
  rightShin: THREE.Group;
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
  spawnSingleOnHelipad: () => void;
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

const KEEP_OUT_RADIUS = 1.5; // Hard keep-out distance so alien NEVER clips inside player's camera!
const HUNT_POINTS: [number, number][] = [
  [0.0, -27.5],
  [-4.2, -25.2],
  [4.6, -26.5],
  [0.0, -13.5],
  [0.0, -7.8],
  [-0.4, -2.0],
  [0.9, 4.0],
  [-4.8, -1.8],
  [-12.2, 0.5],
  [2.8, -3.2],
];

const _toGoal = new THREE.Vector3();
const _toAlien = new THREE.Vector3();
const _tmpOut = new THREE.Vector3();

function buildOrganicAlien(
  index: number,
  skinMat: THREE.Material,
  eyeMat: THREE.Material,
  shadowMat: THREE.Material,
  geos: THREE.BufferGeometry[],
): AlienRig {
  const track = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const root = new THREE.Group();
  root.name = `alien_stalker_${index}`;

  const contactShadow = new THREE.Mesh(track(new THREE.CircleGeometry(0.46, 12)), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  // Smooth slender organic humanoid proportions (~2.02m, zero boxy jaws or neon stripes!)
  const pelvis = new THREE.Group();
  pelvis.position.y = 1.04;
  const pMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.088, 0.13, 6, 10)), skinMat);
  pMesh.rotation.z = Math.PI / 2;
  pelvis.add(pMesh);
  root.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.09;
  const tMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.082, 0.62, 12)), skinMat);
  tMesh.position.y = 0.31;
  tMesh.scale.set(1.12, 1, 0.72);
  torso.add(tMesh);
  pelvis.add(torso);

  const neck = new THREE.Group();
  neck.position.set(0, 0.62, 0.03);
  const nm = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.044, 0.15, 5, 8)), skinMat);
  nm.position.set(0, 0.09, 0.01);
  nm.rotation.x = 0.18;
  neck.add(nm);
  torso.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.17, 0.04);
  // Smooth eerie elongated teardrop cranium
  const skull = new THREE.Mesh(track(new THREE.SphereGeometry(0.115, 16, 12)), skinMat);
  skull.scale.set(0.84, 1.08, 1.38);
  skull.position.set(0, 0.08, -0.02);
  head.add(skull);

  // Deep-set dark obsidian glossy eyes (catch flashlight glint only — zero neon glow!)
  for (const ex of [-0.038, 0.038]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.019, 8, 6)), eyeMat);
    eye.scale.set(1.25, 0.65, 0.48);
    eye.position.set(ex, 0.075, 0.118);
    eye.rotation.z = ex < 0 ? 0.25 : -0.25;
    head.add(eye);
  }
  neck.add(head);

  const makeArm = (side: -1 | 1) => {
    const upperArm = new THREE.Group();
    upperArm.position.set(side * 0.19, 0.56, 0);
    const ua = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.036, 0.36, 5, 8)), skinMat);
    ua.position.y = -0.2;
    upperArm.add(ua);
    const foreArm = new THREE.Group();
    foreArm.position.set(0, -0.39, 0);
    const fa = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.026, 0.42, 5, 8)), skinMat);
    fa.position.y = -0.22;
    foreArm.add(fa);
    upperArm.add(foreArm);
    torso.add(upperArm);
    return { upperArm, foreArm };
  };

  const makeLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.1, -0.02, 0);
    const th = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.052, 0.41, 5, 8)), skinMat);
    th.position.y = -0.23;
    thigh.add(th);
    const shin = new THREE.Group();
    shin.position.set(0, -0.45, 0);
    const sh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.035, 0.48, 5, 8)), skinMat);
    sh.position.set(0, -0.25, 0.01);
    shin.add(sh);
    thigh.add(shin);
    pelvis.add(thigh);
    return { thigh, shin };
  };

  const la = makeArm(-1); const ra = makeArm(1);
  const ll = makeLeg(-1); const rl = makeLeg(1);

  return {
    id: index, root, contactShadow, pelvis, torso, neck, head,
    leftUpperArm: la.upperArm, leftForeArm: la.foreArm, rightUpperArm: ra.upperArm, rightForeArm: ra.foreArm,
    leftThigh: ll.thigh, leftShin: ll.shin, rightThigh: rl.thigh, rightShin: rl.shin,
    pos: new THREE.Vector3(), navPath: [], mode: 'patrol', modeTimer: 2,
    walkPhase: index * 1.9, breathPhase: index * 2.3,
    headTwitchTimer: 1.2 + index * 0.6, headTwitchYaw: 0, headTwitchRoll: 0,
    alertPos: null, alertTimer: 0, blindedTimer: 0, hissCooldown: 0, strikeCooldown: 0, active: false,
  };
}

export function createAliensSystem(textures: ProceduralTextures): AliensHandle {
  const group = new THREE.Group();
  group.name = 'alien_stalkers';
  const geometries: THREE.BufferGeometry[] = [];

  // Matte-wet dark organic skin (zero white grid, zero neon emissive!)
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: textures.alienChitin.map,
    normalMap: textures.alienChitin.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.alienChitin.roughnessMap,
    color: '#171b22',
    roughness: 0.36,
    metalness: 0.08,
    clearcoat: 0.48,
    clearcoatRoughness: 0.24,
  });

  // Obsidian glossy eyes — only glint when hit by flashlight/beam!
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#06080c',
    roughness: 0.04,
    metalness: 0.92,
  });

  const shadowMat = new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.78, depthWrite: false });

  const entities: AlienRig[] = [0, 1, 2].map((i) => {
    const e = buildOrganicAlien(i, skinMat, eyeMat, shadowMat, geometries);
    e.root.visible = false;
    group.add(e.root);
    return e;
  });

  const activePosCache = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let aiTickAcc = 0;

  const setGoal = (e: AlienRig, gx: number, gz: number) => {
    e.navPath = computeNavPath(e.pos.x, e.pos.z, gx, gz);
  };

  /** Spawn ONE eerie lone scout on the neighboring helipad (used for Act 3 First Contact!). */
  const spawnSingleOnHelipad = () => {
    hideAll();
    const e = entities[0];
    e.active = true;
    e.root.visible = true;
    e.pos.set(0.0, 0, -25.8);
    e.root.position.copy(e.pos);
    e.alertPos = null;
    e.alertTimer = 0;
    e.blindedTimer = 0;
    e.mode = 'stalk';
    setGoal(e, 0.0, -14.5);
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
      e.mode = 'stalk';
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
      e.modeTimer = 0.9;
      setGoal(e, worldPos.x, worldPos.z);
    }
  };

  const checkFlashlightGlare = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3, onHiss?: () => void) => {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;
      _toAlien.set(e.pos.x, e.pos.y + 1.7, e.pos.z).sub(lightOrigin);
      const dist = _toAlien.length();
      if (dist < 22 && _toAlien.divideScalar(dist).dot(lightDir) > 0.88) {
        if (e.blindedTimer <= 0 && e.hissCooldown <= 0) {
          e.hissCooldown = 4.2;
          onHiss?.();
        }
        e.blindedTimer = 1.9;
        e.mode = 'blinded';
        const backDist = Math.max(0.01, Math.hypot(e.pos.x - lightOrigin.x, e.pos.z - lightOrigin.z));
        e.pos.x += ((e.pos.x - lightOrigin.x) / backDist) * 0.04;
        e.pos.z += ((e.pos.z - lightOrigin.z) / backDist) * 0.04;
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
    aiTickAcc += dt;
    const runAiThink = aiTickAcc >= 0.12;
    if (runAiThink) aiTickAcc = 0;

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e.active) continue;

      e.breathPhase += dt * 1.9;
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
        if (e.modeTimer <= 0) e.mode = e.alertPos ? 'stalk' : 'patrol';
      }

      const pdx = e.pos.x - playerPos.x;
      const pdz = e.pos.z - playerPos.z;
      const pDist = Math.hypot(pdx, pdz);

      if (runAiThink && e.blindedTimer <= 0 && e.mode !== 'listen') {
        const detectRange = playerLoud ? 15.0 : playerCrouching ? 3.0 : 10.5;
        if (pDist < detectRange && pDist > KEEP_OUT_RADIUS + 0.35) {
          e.mode = pDist < 5.2 ? 'sprint' : 'stalk';
          setGoal(e, playerPos.x, playerPos.z);
        } else if (e.navPath.length === 0 && pDist > KEEP_OUT_RADIUS + 0.5) {
          const [hx, hz] = HUNT_POINTS[Math.floor(Math.random() * HUNT_POINTS.length)];
          e.mode = Math.random() < 0.2 ? 'sprint' : 'stalk';
          setGoal(e, hx, hz);
        }

        if (e.strikeCooldown <= 0) {
          for (let n = 0; n < npcPositions.length; n++) {
            const np = npcPositions[n];
            const dx = np.pos.x - e.pos.x;
            const dz = np.pos.z - e.pos.z;
            const nd = Math.hypot(dx, dz);
            if (nd < 1.35) {
              e.strikeCooldown = 6.5;
              const inv = nd > 0.01 ? 1 / nd : 1;
              onStrikeNpc(np.id, dx * inv, dz * inv);
              break;
            }
          }
        }
      }

      let moving = false;
      const closeToPlayer = pDist <= KEEP_OUT_RADIUS + 0.15;
      if (!closeToPlayer && e.navPath.length > 0 && e.mode !== 'blinded' && e.mode !== 'listen') {
        const wp = e.navPath[0];
        _toGoal.set(wp.x - e.pos.x, 0, wp.y - e.pos.z);
        const dist = _toGoal.length();
        if (dist < 0.55) {
          e.navPath.shift();
        } else {
          moving = true;
          const speed = e.mode === 'sprint' ? 2.85 : e.mode === 'stalk' ? 1.45 : 0.95;
          _toGoal.divideScalar(dist);
          e.pos.x += _toGoal.x * speed * dt;
          e.pos.z += _toGoal.z * speed * dt;
          e.walkPhase += dt * speed * 3.4;
          onShoveNear?.(e.pos, _toGoal.x, _toGoal.z);

          const yaw = Math.atan2(_toGoal.x, _toGoal.z);
          let diff = yaw - e.root.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          e.root.rotation.y += diff * Math.min(1, dt * 4.5);
        }
      } else {
        const tx = e.alertPos ? e.alertPos.x : playerPos.x;
        const tz = e.alertPos ? e.alertPos.z : playerPos.z;
        const yaw = Math.atan2(tx - e.pos.x, tz - e.pos.z);
        let diff = yaw - e.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        e.root.rotation.y += diff * Math.min(1, dt * 5.0);
        // Subtle eerie side-step orbiting at keep-out distance instead of clipping inside camera!
        if (closeToPlayer && e.mode !== 'blinded') {
          const inv = pDist > 0.01 ? 1 / pDist : 1;
          const txSide = -pdz * inv;
          const tzSide = pdx * inv;
          e.pos.x += txSide * 0.45 * dt;
          e.pos.z += tzSide * 0.45 * dt;
        }
      }

      // Hard keep-out clamp: NEVER walk through player's VR camera!
      const fdx = e.pos.x - playerPos.x;
      const fdz = e.pos.z - playerPos.z;
      const fd = Math.hypot(fdx, fdz);
      if (fd > 0.001 && fd < KEEP_OUT_RADIUS) {
        e.pos.x = playerPos.x + (fdx / fd) * KEEP_OUT_RADIUS;
        e.pos.z = playerPos.z + (fdz / fd) * KEEP_OUT_RADIUS;
      }

      e.headTwitchTimer -= dt;
      if (e.headTwitchTimer <= 0) {
        e.headTwitchTimer = e.mode === 'listen' ? 0.45 + Math.random() * 0.35 : 1.5 + Math.random() * 1.8;
        e.headTwitchYaw = (Math.random() - 0.5) * (e.mode === 'listen' ? 0.72 : 0.38);
        e.headTwitchRoll = (Math.random() - 0.5) * 0.48;
      }

      const breath = Math.sin(e.breathPhase);
      const blinded = e.mode === 'blinded';
      const crouch = blinded ? -0.14 : closeToPlayer ? -0.18 : e.mode === 'stalk' ? -0.12 : -0.04;
      const floorY = sampleGroundHeight(e.pos.x, e.pos.z);
      e.pelvis.position.y = 1.04 + crouch + (moving ? Math.abs(Math.sin(e.walkPhase)) * 0.045 : breath * 0.012);
      e.root.position.set(e.pos.x, floorY, e.pos.z);

      e.torso.scale.set(1 + breath * 0.04, 1, 1 + breath * 0.06);
      e.torso.rotation.x = blinded ? 0.28 : e.mode === 'sprint' ? 0.34 : closeToPlayer ? 0.26 : 0.14;
      e.torso.rotation.y = moving ? Math.sin(e.walkPhase) * 0.1 : 0;

      e.neck.rotation.x = blinded ? -0.22 : -0.2;
      e.head.rotation.y = THREE.MathUtils.lerp(e.head.rotation.y, e.headTwitchYaw, Math.min(1, dt * 12));
      e.head.rotation.z = THREE.MathUtils.lerp(e.head.rotation.z, blinded ? 0.32 : e.mode === 'listen' ? 0.42 : e.headTwitchRoll, Math.min(1, dt * 10));

      const swing = moving ? Math.sin(e.walkPhase) * (e.mode === 'sprint' ? 0.58 : 0.38) : breath * 0.02;
      e.leftThigh.rotation.x = swing - 0.1; e.rightThigh.rotation.x = -swing - 0.1;
      e.leftShin.rotation.x = 0.2 + (moving ? Math.max(0, -Math.cos(e.walkPhase)) * 0.35 : 0.08);
      e.rightShin.rotation.x = 0.2 + (moving ? Math.max(0, Math.cos(e.walkPhase)) * 0.35 : 0.08);

      if (blinded) {
        e.leftUpperArm.rotation.set(-1.65, 0.35, -0.2); e.leftForeArm.rotation.set(-1.0, 0, -0.45);
        e.rightUpperArm.rotation.set(-1.7, -0.35, 0.2); e.rightForeArm.rotation.set(-1.0, 0, 0.45);
      } else if (closeToPlayer) {
        const swipe = Math.sin(elapsed * 2.8 + i) * 0.28;
        e.rightUpperArm.rotation.set(-1.05 + swipe, -0.1, -0.15); e.rightForeArm.rotation.set(-0.35, 0, 0);
        e.leftUpperArm.rotation.set(-0.45, 0.12, 0.18); e.leftForeArm.rotation.set(-0.4, 0, 0);
      } else {
        e.leftUpperArm.rotation.set(-swing * 0.65 - 0.14, 0.05, 0.09); e.leftForeArm.rotation.set(-0.35 - Math.abs(swing) * 0.25, 0, 0);
        e.rightUpperArm.rotation.set(swing * 0.65 - 0.14, -0.05, -0.09); e.rightForeArm.rotation.set(-0.35 - Math.abs(swing) * 0.25, 0, 0);
      }
    }
  };

  const dispose = () => {
    skinMat.dispose(); eyeMat.dispose(); shadowMat.dispose();
    for (const g of geometries) g.dispose();
  };

  return {
    group, spawnSingleOnHelipad, spawnSquad, sendToMainRoof, hideAll, distractAt, checkFlashlightGlare,
    getNearestAlienPos, getNearestAlienDist, getAllActivePositions,
    isAnyVisible: () => entities.some((e) => e.active),
    update, dispose,
  };
}
