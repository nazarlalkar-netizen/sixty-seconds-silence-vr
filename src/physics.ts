import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { StaticBoxColliderDef } from './environment';
import type { ProceduralTextures } from './textures';
import {
  DIFFICULTIES,
  type CollisionImpactEvent,
  type DifficultyId,
  type PropKind,
  type TimeMode,
} from './types';

interface InitialPropDef {
  id: string;
  kind: PropKind;
  position: [number, number, number];
  rotation: [number, number, number];
  linvel: [number, number, number];
  angvel: [number, number, number];
  size: [number, number, number]; // cylinder: [radius, halfHeight, 0]; box: [hx, hy, hz]
  baseDensity: number;
  restitution: number;
  friction: number;
  variant?: number;
}

export interface PhysicsProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Group;
  hitMeshes: THREE.Mesh[];
  glowMaterial: THREE.MeshStandardMaterial;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  initial: InitialPropDef;
  storedLinvel: THREE.Vector3;
  storedAngvel: THREE.Vector3;
  grabbedBy: string | null;
  thawFactor: number;
  wasThawed: boolean;
  arrow: THREE.ArrowHelper;
  trajectoryLine: THREE.Line;
  trajectoryDots: THREE.InstancedMesh;
}

interface PropSnapshot {
  pos: [number, number, number];
  quat: [number, number, number, number];
  linvel: [number, number, number];
  angvel: [number, number, number];
}

interface FrameSnapshot {
  time: number;
  props: PropSnapshot[];
}

export interface PhysicsWorldHandle {
  group: THREE.Group;
  props: PhysicsProp[];
  hitMeshes: THREE.Mesh[];
  getTimeMode: () => TimeMode;
  setTimeMode: (mode: TimeMode) => void;
  toggleRunPause: () => void;
  startRewind: () => void;
  getRemainingTime: () => number;
  getTimeLimit: () => number;
  getDifficulty: () => DifficultyId;
  setDifficulty: (id: DifficultyId) => void;
  getPropByMesh: (obj: THREE.Object3D) => PhysicsProp | null;
  findNearestProp: (worldPos: THREE.Vector3, maxDist: number) => PhysicsProp | null;
  grabProp: (prop: PhysicsProp, handId: string) => void;
  moveGrabbedProp: (prop: PhysicsProp, targetPos: THREE.Vector3, targetQuat?: THREE.Quaternion) => void;
  releaseProp: (prop: PhysicsProp, throwVelocity: THREE.Vector3, angularVel?: THREE.Vector3) => void;
  updateHandProximity: (handPositions: THREE.Vector3[], onThawEnter?: (prop: PhysicsProp, handIndex: number) => void) => number[];
  update: (delta: number, elapsed: number) => void;
  dispose: () => void;
}

const GRAVITY_Y = -9.81;
const TRAJECTORY_POINTS = 34;
const TRAJECTORY_DT = 0.055;
const MAX_SNAPSHOTS = 420; // ~7-14s sampled at 30Hz -> fast rewind to t=0

const INITIAL_PROPS: InitialPropDef[] = [
  // 1. Hero hovering energy battery dead-center ahead of player!
  {
    id: 'energy_battery',
    kind: 'battery',
    position: [0.0, 1.38, -2.35],
    rotation: [0.28, 0.4, -0.32],
    linvel: [0.0, 1.9, -2.6],
    angvel: [0.7, 1.2, -0.5],
    size: [0.16, 0.34, 0],
    baseDensity: 1.4,
    restitution: 0.45,
    friction: 0.5,
  },
  // 2–4. Metal industrial barrels (frozen mid-blast arc!)
  {
    id: 'barrel_red_1',
    kind: 'barrel',
    position: [-1.25, 1.52, -3.15],
    rotation: [0.72, 0.35, -0.55],
    linvel: [1.55, 2.5, 0.85],
    angvel: [1.4, -0.8, 1.6],
    size: [0.29, 0.44, 0],
    baseDensity: 2.2,
    restitution: 0.32,
    friction: 0.55,
    variant: 0,
  },
  {
    id: 'barrel_steel_2',
    kind: 'barrel',
    position: [1.9, 1.05, -2.6],
    rotation: [-0.4, 0.9, 0.6],
    linvel: [-1.9, 2.2, -0.4],
    angvel: [-1.1, 1.5, -0.9],
    size: [0.29, 0.44, 0],
    baseDensity: 2.5,
    restitution: 0.32,
    friction: 0.55,
    variant: 1,
  },
  {
    id: 'barrel_red_3',
    kind: 'barrel',
    position: [2.95, 0.44, -0.9],
    rotation: [0.0, 0.4, 0.0],
    linvel: [-0.45, 0.25, -1.2],
    angvel: [0.2, 0.6, 0.3],
    size: [0.29, 0.44, 0],
    baseDensity: 2.2,
    restitution: 0.3,
    friction: 0.6,
    variant: 0,
  },
  // 5–7. Wooden tactical crates
  {
    id: 'crate_1',
    kind: 'crate',
    position: [-2.45, 1.95, -4.1],
    rotation: [0.35, 0.65, 0.2],
    linvel: [2.1, 1.4, 1.4],
    angvel: [0.8, 1.1, -0.7],
    size: [0.38, 0.38, 0.38],
    baseDensity: 1.5,
    restitution: 0.22,
    friction: 0.68,
  },
  {
    id: 'crate_2',
    kind: 'crate',
    position: [1.2, 2.25, -4.0],
    rotation: [-0.5, 0.2, 0.42],
    linvel: [-1.35, 1.1, 1.55],
    angvel: [-1.2, 0.4, 0.9],
    size: [0.34, 0.34, 0.34],
    baseDensity: 1.4,
    restitution: 0.24,
    friction: 0.68,
  },
  {
    id: 'crate_3',
    kind: 'crate',
    position: [-3.1, 0.34, -0.5],
    rotation: [0.0, 0.32, 0.0],
    linvel: [0.8, 0.9, -0.75],
    angvel: [0.1, -0.8, 0.2],
    size: [0.34, 0.34, 0.34],
    baseDensity: 1.6,
    restitution: 0.2,
    friction: 0.72,
  },
  // 8–10. Heavy faceted concrete debris chunks
  {
    id: 'debris_1',
    kind: 'debris',
    position: [0.75, 2.05, -2.95],
    rotation: [0.4, 1.1, -0.35],
    linvel: [-0.9, 1.8, 0.6],
    angvel: [1.5, -1.2, 0.6],
    size: [0.28, 0.2, 0.24],
    baseDensity: 3.9,
    restitution: 0.14,
    friction: 0.85,
  },
  {
    id: 'debris_2',
    kind: 'debris',
    position: [-0.65, 2.55, -3.75],
    rotation: [-0.7, 0.4, 0.65],
    linvel: [0.65, 1.35, 1.15],
    angvel: [-0.9, 1.4, 1.2],
    size: [0.32, 0.22, 0.26],
    baseDensity: 4.1,
    restitution: 0.12,
    friction: 0.86,
  },
  {
    id: 'debris_3',
    kind: 'debris',
    position: [2.55, 1.85, -3.4],
    rotation: [0.9, -0.5, 0.2],
    linvel: [-1.75, 1.2, 0.85],
    angvel: [0.7, 0.9, -1.3],
    size: [0.24, 0.19, 0.22],
    baseDensity: 3.8,
    restitution: 0.15,
    friction: 0.82,
  },
  // 11–12. Reflective futuristic glass cubes (lightweight translucent shader = 90 FPS on Quest 3!)
  {
    id: 'glass_cube_1',
    kind: 'glass',
    position: [0.95, 1.18, -1.9],
    rotation: [0.42, 0.72, 0.18],
    linvel: [-1.15, 2.3, -1.1],
    angvel: [1.2, 1.8, -0.8],
    size: [0.24, 0.24, 0.24],
    baseDensity: 1.1,
    restitution: 0.58,
    friction: 0.35,
  },
  {
    id: 'glass_cube_2',
    kind: 'glass',
    position: [-0.85, 1.02, -2.05],
    rotation: [-0.32, 0.52, -0.45],
    linvel: [1.05, 2.6, -1.25],
    angvel: [-1.1, 0.9, 1.4],
    size: [0.22, 0.22, 0.22],
    baseDensity: 1.05,
    restitution: 0.58,
    friction: 0.35,
  },
];

function buildPropVisuals(
  def: InitialPropDef,
  textures: ProceduralTextures,
): { group: THREE.Group; hitMeshes: THREE.Mesh[]; glowMat: THREE.MeshStandardMaterial; baseEmissive: THREE.Color; baseEmissiveIntensity: number } {
  const g = new THREE.Group();
  g.name = def.id;
  const hitMeshes: THREE.Mesh[] = [];
  let glowMat: THREE.MeshStandardMaterial;
  const baseEmissive = new THREE.Color('#000000');
  let baseEmissiveIntensity = 0;

  if (def.kind === 'barrel') {
    const texSet = def.variant === 1 ? textures.barrelSteel : textures.barrelRed;
    glowMat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      roughnessMap: texSet.roughnessMap,
      bumpMap: texSet.bumpMap,
      bumpScale: 0.03,
      roughness: 0.58,
      metalness: 0.72,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 18),
      glowMat,
    );
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    g.add(cyl);
    hitMeshes.push(cyl);

    // Top/bottom rim lip rings for crisp silhouette
    const rimMat = new THREE.MeshStandardMaterial({ color: '#1b222c', roughness: 0.4, metalness: 0.85 });
    for (const y of [-def.size[1], def.size[1]]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(def.size[0] * 0.98, 0.018, 6, 18), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = y;
      g.add(rim);
    }
  } else if (def.kind === 'crate') {
    glowMat = new THREE.MeshStandardMaterial({
      map: textures.crate.map,
      roughnessMap: textures.crate.roughnessMap,
      bumpMap: textures.crate.bumpMap,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.12,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(def.size[0] * 2, def.size[1] * 2, def.size[2] * 2),
      glowMat,
    );
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
    hitMeshes.push(box);
  } else if (def.kind === 'debris') {
    glowMat = new THREE.MeshStandardMaterial({
      map: textures.concreteDebris.map,
      roughnessMap: textures.concreteDebris.roughnessMap,
      bumpMap: textures.concreteDebris.bumpMap,
      bumpScale: 0.055,
      roughness: 0.96,
      metalness: 0.04,
      emissive: new THREE.Color('#000000'),
      emissiveIntensity: 0,
    });
    // Slightly chamfered/irregular dodecahedron scaled to box collider dimensions
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) * def.size[0] * 1.16;
      const y = pos.getY(i) * def.size[1] * 1.16;
      const z = pos.getZ(i) * def.size[2] * 1.16;
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, glowMat);
    rock.castShadow = true;
    rock.receiveShadow = true;
    g.add(rock);
    hitMeshes.push(rock);
  } else if (def.kind === 'glass') {
    baseEmissive.set('#2aa9e0');
    baseEmissiveIntensity = 0.25;
    glowMat = new THREE.MeshStandardMaterial({
      color: '#a8e4ff',
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.44,
      emissive: baseEmissive.clone(),
      emissiveIntensity: baseEmissiveIntensity,
      envMapIntensity: 1.8,
      depthWrite: false,
    });
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(def.size[0] * 2, def.size[1] * 2, def.size[2] * 2),
      glowMat,
    );
    cube.castShadow = false;
    g.add(cube);
    hitMeshes.push(cube);

    // Crisp illuminated edge wireframe inside cube so it reads vividly against night sky
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(cube.geometry),
      new THREE.LineBasicMaterial({ color: '#9ee8ff', transparent: true, opacity: 0.8 }),
    );
    g.add(edges);
  } else {
    // Energy battery canister
    baseEmissive.set('#47d5ff');
    baseEmissiveIntensity = 1.45;
    glowMat = new THREE.MeshStandardMaterial({
      map: textures.energyBattery.map,
      roughnessMap: textures.energyBattery.roughnessMap,
      bumpMap: textures.energyBattery.bumpMap,
      bumpScale: 0.025,
      emissive: baseEmissive.clone(),
      emissiveMap: textures.energyBattery.emissiveMap,
      emissiveIntensity: baseEmissiveIntensity,
      roughness: 0.28,
      metalness: 0.8,
    });
    const coreCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 12),
      glowMat,
    );
    coreCyl.castShadow = true;
    g.add(coreCyl);
    hitMeshes.push(coreCyl);

    const capMat = new THREE.MeshStandardMaterial({ color: '#8ea0b2', roughness: 0.25, metalness: 0.92 });
    for (const y of [-def.size[1] + 0.03, def.size[1] - 0.03]) {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(def.size[0] * 1.12, def.size[0] * 1.12, 0.07, 12),
        capMat,
      );
      cap.position.y = y;
      g.add(cap);
    }
  }

  return { group: g, hitMeshes, glowMat, baseEmissive, baseEmissiveIntensity };
}

export async function createPhysicsWorld(
  staticColliders: StaticBoxColliderDef[],
  textures: ProceduralTextures,
  callbacks: {
    onImpact: (evt: CollisionImpactEvent) => void;
    onModeChange: (mode: TimeMode) => void;
    onDifficultyChange: (id: DifficultyId) => void;
  },
): Promise<PhysicsWorldHandle> {
  await RAPIER.init();

  const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);

  const group = new THREE.Group();
  group.name = 'physics_props_root';

  // Static deck & rooftop architecture colliders
  const colliderHandleToKind = new Map<number, PropKind | 'static'>();
  const colliderHandleToBody = new Map<number, RAPIER.RigidBody>();

  for (const sc of staticColliders) {
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(sc.center[0], sc.center[1], sc.center[2]),
    );
    const col = world.createCollider(
      RAPIER.ColliderDesc.cuboid(sc.halfExtents[0], sc.halfExtents[1], sc.halfExtents[2])
        .setFriction(0.75)
        .setRestitution(0.2),
      rb,
    );
    colliderHandleToKind.set(col.handle, 'static');
    colliderHandleToBody.set(col.handle, rb);
  }

  // Shared geometry/material for trajectory dots
  const dotGeo = new THREE.SphereGeometry(0.028, 6, 6);
  const dotMat = new THREE.MeshBasicMaterial({
    color: '#7fd4ff',
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  const props: PhysicsProp[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const meshToProp = new Map<THREE.Object3D, PhysicsProp>();
  const dummyObj = new THREE.Object3D();

  const euler = new THREE.Euler();
  const initQuat = new THREE.Quaternion();

  for (const def of INITIAL_PROPS) {
    const visuals = buildPropVisuals(def, textures);
    euler.set(def.rotation[0], def.rotation[1], def.rotation[2]);
    initQuat.setFromEuler(euler);

    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(def.position[0], def.position[1], def.position[2])
      .setRotation({ x: initQuat.x, y: initQuat.y, z: initQuat.z, w: initQuat.w })
      .setLinearDamping(0.06)
      .setAngularDamping(0.08);
    const body = world.createRigidBody(rbDesc);

    const colDesc =
      def.kind === 'barrel' || def.kind === 'battery'
        ? RAPIER.ColliderDesc.cylinder(def.size[1], def.size[0])
        : RAPIER.ColliderDesc.cuboid(def.size[0], def.size[1], def.size[2]);

    colDesc
      .setDensity(def.baseDensity)
      .setRestitution(def.restitution)
      .setFriction(def.friction)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = world.createCollider(colDesc, body);
    colliderHandleToKind.set(collider.handle, def.kind);
    colliderHandleToBody.set(collider.handle, body);

    visuals.group.position.set(def.position[0], def.position[1], def.position[2]);
    visuals.group.quaternion.copy(initQuat);
    group.add(visuals.group);

    // Subtle velocity preview arrow shown when frozen & thawed/hovered
    const dir = new THREE.Vector3(def.linvel[0], def.linvel[1], def.linvel[2]);
    const arrowLen = Math.max(0.35, dir.length() * 0.28);
    const arrow = new THREE.ArrowHelper(
      dir.clone().normalize(),
      visuals.group.position.clone(),
      arrowLen,
      0x7fd4ff,
      0.16,
      0.1,
    );
    arrow.visible = false;
    group.add(arrow);

    // Glowing future parabolic trajectory line + bead dots
    const lineGeo = new THREE.BufferGeometry();
    const linePositions = new Float32Array(TRAJECTORY_POINTS * 3);
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: def.kind === 'battery' ? '#8bf2ff' : '#7fd4ff',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trajectoryLine = new THREE.Line(lineGeo, lineMat);
    trajectoryLine.visible = false;
    trajectoryLine.frustumCulled = false;
    group.add(trajectoryLine);

    const trajectoryDots = new THREE.InstancedMesh(dotGeo, dotMat, Math.floor(TRAJECTORY_POINTS / 3));
    trajectoryDots.visible = false;
    trajectoryDots.frustumCulled = false;
    group.add(trajectoryDots);

    const prop: PhysicsProp = {
      id: def.id,
      kind: def.kind,
      mesh: visuals.group,
      hitMeshes: visuals.hitMeshes,
      glowMaterial: visuals.glowMat,
      baseEmissive: visuals.baseEmissive,
      baseEmissiveIntensity: visuals.baseEmissiveIntensity,
      body,
      collider,
      initial: def,
      storedLinvel: new THREE.Vector3(def.linvel[0], def.linvel[1], def.linvel[2]),
      storedAngvel: new THREE.Vector3(def.angvel[0], def.angvel[1], def.angvel[2]),
      grabbedBy: null,
      thawFactor: 0,
      wasThawed: false,
      arrow,
      trajectoryLine,
      trajectoryDots,
    };

    props.push(prop);
    for (const hm of visuals.hitMeshes) {
      hitMeshes.push(hm);
      meshToProp.set(hm, prop);
    }
    meshToProp.set(visuals.group, prop);
  }

  let timeMode: TimeMode = 'frozen';
  let difficulty: DifficultyId = 'realism';
  let timeLimit = DIFFICULTIES[difficulty].timeLimit;
  let remainingTime = timeLimit;
  let snapshotTimer = 0;
  let rewindTimer = 0;
  let lastImpactAudioMs = 0;
  const snapshots: FrameSnapshot[] = [];

  const captureSnapshot = (timeVal: number): FrameSnapshot => ({
    time: timeVal,
    props: props.map((p) => {
      const t = p.body.translation();
      const r = p.body.rotation();
      return {
        pos: [t.x, t.y, t.z],
        quat: [r.x, r.y, r.z, r.w],
        linvel: [p.storedLinvel.x, p.storedLinvel.y, p.storedLinvel.z],
        angvel: [p.storedAngvel.x, p.storedAngvel.y, p.storedAngvel.z],
      };
    }),
  });

  const applySnapshot = (snap: FrameSnapshot) => {
    remainingTime = snap.time;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const sp = snap.props[i];
      p.body.setTranslation({ x: sp.pos[0], y: sp.pos[1], z: sp.pos[2] }, true);
      p.body.setRotation({ x: sp.quat[0], y: sp.quat[1], z: sp.quat[2], w: sp.quat[3] }, true);
      p.storedLinvel.set(sp.linvel[0], sp.linvel[1], sp.linvel[2]);
      p.storedAngvel.set(sp.angvel[0], sp.angvel[1], sp.angvel[2]);
      p.body.setLinvel({ x: sp.linvel[0], y: sp.linvel[1], z: sp.linvel[2] }, false);
      p.body.setAngvel({ x: sp.angvel[0], y: sp.angvel[1], z: sp.angvel[2] }, false);
      p.mesh.position.set(sp.pos[0], sp.pos[1], sp.pos[2]);
      p.mesh.quaternion.set(sp.quat[0], sp.quat[1], sp.quat[2], sp.quat[3]);
    }
  };

  const resetToInitialPose = () => {
    snapshots.length = 0;
    remainingTime = timeLimit;
    for (const p of props) {
      const def = p.initial;
      euler.set(def.rotation[0], def.rotation[1], def.rotation[2]);
      initQuat.setFromEuler(euler);
      p.body.setTranslation({ x: def.position[0], y: def.position[1], z: def.position[2] }, true);
      p.body.setRotation({ x: initQuat.x, y: initQuat.y, z: initQuat.z, w: initQuat.w }, true);
      p.storedLinvel.set(def.linvel[0], def.linvel[1], def.linvel[2]);
      p.storedAngvel.set(def.angvel[0], def.angvel[1], def.angvel[2]);
      p.body.setLinvel({ x: def.linvel[0], y: def.linvel[1], z: def.linvel[2] }, false);
      p.body.setAngvel({ x: def.angvel[0], y: def.angvel[1], z: def.angvel[2] }, false);
      p.mesh.position.set(def.position[0], def.position[1], def.position[2]);
      p.mesh.quaternion.copy(initQuat);
      p.grabbedBy = null;
      p.trajectoryLine.visible = false;
      p.trajectoryDots.visible = false;
    }
  };

  // Seed initial t=0 state
  const initialSnapshot = captureSnapshot(timeLimit);

  const predictTrajectory = (p: PhysicsProp, show: boolean) => {
    if (!show || p.storedLinvel.lengthSq() < 0.04) {
      p.trajectoryLine.visible = false;
      p.trajectoryDots.visible = false;
      return;
    }

    const pos = p.mesh.position.clone();
    const vel = p.storedLinvel.clone();
    const attr = p.trajectoryLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const radiusFloor = p.initial.kind === 'barrel' || p.initial.kind === 'battery' ? p.initial.size[0] : p.initial.size[1];

    let dotIdx = 0;
    for (let i = 0; i < TRAJECTORY_POINTS; i++) {
      arr[i * 3] = pos.x;
      arr[i * 3 + 1] = pos.y;
      arr[i * 3 + 2] = pos.z;

      if (i > 0 && i % 3 === 0 && dotIdx < p.trajectoryDots.count) {
        dummyObj.position.copy(pos);
        const s = 1.15 - (i / TRAJECTORY_POINTS) * 0.65;
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();
        p.trajectoryDots.setMatrixAt(dotIdx++, dummyObj.matrix);
      }

      vel.y += GRAVITY_Y * TRAJECTORY_DT;
      pos.addScaledVector(vel, TRAJECTORY_DT);

      // Simple visual bounce preview on rooftop deck
      if (pos.y < radiusFloor && Math.abs(pos.x) < 7.8 && Math.abs(pos.z) < 7.8 && vel.y < 0) {
        pos.y = radiusFloor;
        vel.y = -vel.y * p.initial.restitution;
        vel.x *= 0.78;
        vel.z *= 0.78;
      }
    }
    attr.needsUpdate = true;
    p.trajectoryDots.instanceMatrix.needsUpdate = true;
    p.trajectoryLine.visible = true;
    p.trajectoryDots.visible = true;
  };

  const setTimeMode = (nextMode: TimeMode) => {
    if (nextMode === timeMode) return;

    if (nextMode === 'running') {
      if (remainingTime <= 0.05) {
        resetToInitialPose();
      }
      // Snapshot before running so rewind can always pull back here cleanly
      if (snapshots.length === 0) {
        snapshots.push(captureSnapshot(remainingTime));
      }
      for (const p of props) {
        p.grabbedBy = null;
        p.body.setLinvel({ x: p.storedLinvel.x, y: p.storedLinvel.y, z: p.storedLinvel.z }, true);
        p.body.setAngvel({ x: p.storedAngvel.x, y: p.storedAngvel.y, z: p.storedAngvel.z }, true);
        p.body.wakeUp();
        p.trajectoryLine.visible = false;
        p.trajectoryDots.visible = false;
        p.arrow.visible = false;
      }
      timeMode = 'running';
    } else if (nextMode === 'frozen') {
      for (const p of props) {
        const lv = p.body.linvel();
        const av = p.body.angvel();
        p.storedLinvel.set(lv.x, lv.y, lv.z);
        p.storedAngvel.set(av.x, av.y, av.z);
      }
      timeMode = 'frozen';
    } else {
      // Rewinding
      for (const p of props) {
        p.grabbedBy = null;
        p.trajectoryLine.visible = false;
        p.trajectoryDots.visible = false;
        p.arrow.visible = false;
      }
      timeMode = 'rewinding';
    }

    callbacks.onModeChange(timeMode);
  };

  const toggleRunPause = () => {
    if (timeMode === 'running') {
      setTimeMode('frozen');
    } else if (timeMode === 'frozen') {
      if (remainingTime <= 0.05) {
        startRewind();
      } else {
        setTimeMode('running');
      }
    } else {
      // Stop rewinding early -> freeze right there
      setTimeMode('frozen');
    }
  };

  const startRewind = () => {
    if (snapshots.length <= 1 && Math.abs(remainingTime - timeLimit) < 0.05) {
      resetToInitialPose();
      timeMode = 'frozen';
      callbacks.onModeChange('frozen');
      return;
    }
    setTimeMode('rewinding');
  };

  const setDifficulty = (id: DifficultyId) => {
    difficulty = id;
    const cfg = DIFFICULTIES[id];
    timeLimit = cfg.timeLimit;
    for (const p of props) {
      p.collider.setDensity(p.initial.baseDensity * cfg.massMultiplier);
    }
    // Reset timer cleanly when switching difficulty while paused/at start
    resetToInitialPose();
    timeMode = 'frozen';
    callbacks.onModeChange('frozen');
    callbacks.onDifficultyChange(id);
  };

  const getPropByMesh = (obj: THREE.Object3D): PhysicsProp | null => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      const hit = meshToProp.get(cur);
      if (hit) return hit;
      cur = cur.parent;
    }
    return null;
  };

  const findNearestProp = (worldPos: THREE.Vector3, maxDist: number): PhysicsProp | null => {
    let best: PhysicsProp | null = null;
    let bestDistSq = maxDist * maxDist;
    for (const p of props) {
      const dSq = p.mesh.position.distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = p;
      }
    }
    return best;
  };

  const grabProp = (prop: PhysicsProp, handId: string) => {
    prop.grabbedBy = handId;
    prop.thawFactor = 1;
    prop.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    prop.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    predictTrajectory(prop, true);
  };

  const moveGrabbedProp = (prop: PhysicsProp, targetPos: THREE.Vector3, targetQuat?: THREE.Quaternion) => {
    const prevPos = prop.mesh.position.clone();
    // Keep slightly above rooftop deck so objects never clip through concrete
    const floorY = prop.initial.kind === 'barrel' || prop.initial.kind === 'battery' ? prop.initial.size[0] : prop.initial.size[1];
    const clampedPos = targetPos.clone();
    if (clampedPos.y < floorY) clampedPos.y = floorY;

    prop.mesh.position.copy(clampedPos);
    prop.body.setTranslation({ x: clampedPos.x, y: clampedPos.y, z: clampedPos.z }, true);
    if (targetQuat) {
      prop.mesh.quaternion.copy(targetQuat);
      prop.body.setRotation({ x: targetQuat.x, y: targetQuat.y, z: targetQuat.z, w: targetQuat.w }, true);
    }

    // Approximate live drag velocity for immediate trajectory visualization
    const dragVel = clampedPos.clone().sub(prevPos).multiplyScalar(18);
    if (dragVel.lengthSq() > 0.08) {
      prop.storedLinvel.lerp(dragVel, 0.32);
    }
    if (timeMode === 'running') {
      prop.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    predictTrajectory(prop, true);
  };

  const releaseProp = (prop: PhysicsProp, throwVelocity: THREE.Vector3, angularVel?: THREE.Vector3) => {
    const cfg = DIFFICULTIES[difficulty];
    prop.grabbedBy = null;

    // Heavier objects resist rapid flicks in Realism / Hardcore!
    const invMassScale = THREE.MathUtils.clamp(
      (1 / cfg.massMultiplier) * cfg.throwBoost * (prop.kind === 'debris' ? 0.72 : prop.kind === 'glass' ? 1.15 : 1.0),
      0.45,
      1.85,
    );

    const finalVel = throwVelocity.clone().multiplyScalar(invMassScale);
    if (finalVel.length() > 16) finalVel.setLength(16);

    if (finalVel.length() > 0.25) {
      prop.storedLinvel.copy(finalVel);
    }
    if (angularVel) {
      prop.storedAngvel.copy(angularVel);
    } else if (finalVel.length() > 0.3) {
      prop.storedAngvel.set(-finalVel.z * 0.45, finalVel.x * 0.25, finalVel.x * 0.4);
    }

    if (timeMode === 'running') {
      prop.body.setLinvel({ x: prop.storedLinvel.x, y: prop.storedLinvel.y, z: prop.storedLinvel.z }, true);
      prop.body.setAngvel({ x: prop.storedAngvel.x, y: prop.storedAngvel.y, z: prop.storedAngvel.z }, true);
      prop.body.wakeUp();
      prop.trajectoryLine.visible = false;
      prop.trajectoryDots.visible = false;
    } else {
      // Keep trajectory glowing visibly after release in frozen mode so player can inspect their shot!
      predictTrajectory(prop, true);
    }
  };

  const updateHandProximity = (
    handPositions: THREE.Vector3[],
    onThawEnter?: (prop: PhysicsProp, handIndex: number) => void,
  ): number[] => {
    const thawRadius = DIFFICULTIES[difficulty].thawRadius;
    const handPeakThaw = handPositions.map(() => 0);

    for (const p of props) {
      let best = p.grabbedBy ? 1 : 0;
      let bestHand = -1;
      for (let i = 0; i < handPositions.length; i++) {
        const d = p.mesh.position.distanceTo(handPositions[i]);
        if (d < thawRadius) {
          const t = 1 - d / thawRadius;
          if (t > best) {
            best = t;
            bestHand = i;
          }
          if (t > handPeakThaw[i]) {
            handPeakThaw[i] = t;
          }
        }
      }

      const was = p.wasThawed;
      p.thawFactor = THREE.MathUtils.lerp(p.thawFactor, best, 0.2);
      p.wasThawed = best > 0.14;
      if (!was && p.wasThawed && bestHand >= 0 && timeMode === 'frozen' && onThawEnter) {
        onThawEnter(p, bestHand);
      }
    }

    return handPeakThaw;
  };

  const thawCyan = new THREE.Color('#6fe2ff');
  const tmpColor = new THREE.Color();

  const update = (delta: number, elapsed: number) => {
    const clampedDt = Math.min(delta, 0.05);

    if (timeMode === 'running') {
      remainingTime = Math.max(0, remainingTime - clampedDt);

      // Step Rapier physics
      world.timestep = clampedDt;
      world.step(eventQueue);

      // Process collision audio / haptics
      const nowMs = performance.now();
      eventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started || nowMs - lastImpactAudioMs < 48) return;
        const kindA = colliderHandleToKind.get(h1);
        const kindB = colliderHandleToKind.get(h2);
        const b1 = colliderHandleToBody.get(h1);
        const b2 = colliderHandleToBody.get(h2);
        if (!kindA || !kindB || !b1 || !b2) return;

        const v1 = b1.linvel();
        const v2 = b2.linvel();
        const relSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);
        if (relSpeed > 0.85) {
          lastImpactAudioMs = nowMs;
          callbacks.onImpact({ kindA, kindB, speed: relSpeed });
        }
      });

      // Sync meshes from Rapier
      for (const p of props) {
        if (p.grabbedBy) continue;
        const t = p.body.translation();
        const r = p.body.rotation();
        p.mesh.position.set(t.x, t.y, t.z);
        p.mesh.quaternion.set(r.x, r.y, r.z, r.w);

        const lv = p.body.linvel();
        const av = p.body.angvel();
        p.storedLinvel.set(lv.x, lv.y, lv.z);
        p.storedAngvel.set(av.x, av.y, av.z);

        // Respawn guard if an object falls way off the skyscraper edge
        if (t.y < -45) {
          p.body.setTranslation({ x: p.initial.position[0], y: p.initial.position[1] + 0.5, z: p.initial.position[2] }, true);
          p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        }
      }

      // Record snapshots for smooth rewind
      snapshotTimer += clampedDt;
      if (snapshotTimer >= 0.035) {
        snapshotTimer = 0;
        snapshots.push(captureSnapshot(remainingTime));
        if (snapshots.length > MAX_SNAPSHOTS) snapshots.shift();
      }

      // Auto-freeze when 60 seconds run out!
      if (remainingTime <= 0) {
        setTimeMode('frozen');
      }
    } else if (timeMode === 'rewinding') {
      rewindTimer += clampedDt;
      if (rewindTimer >= 0.016) {
        rewindTimer = 0;
        // Pop 3 snapshots per tick for crisp fast-rewind cinema feel
        let snap: FrameSnapshot | undefined;
        for (let k = 0; k < 3; k++) {
          if (snapshots.length > 0) snap = snapshots.pop();
        }
        if (snap) {
          applySnapshot(snap);
        } else {
          applySnapshot({ ...initialSnapshot, time: timeLimit });
          resetToInitialPose();
          timeMode = 'frozen';
          callbacks.onModeChange('frozen');
        }
      }
    }

    // Update thaw glow, frozen micro-tremor, and trajectory/arrow helpers
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const showThaw = timeMode === 'frozen' && p.thawFactor > 0.04;

      if (showThaw) {
        tmpColor.copy(p.baseEmissive).lerp(thawCyan, 0.72);
        p.glowMaterial.emissive.copy(tmpColor);
        p.glowMaterial.emissiveIntensity = p.baseEmissiveIntensity + p.thawFactor * 0.9;

        // Subtle localized time tremor on mesh only (leaves physics pose clean!)
        if (!p.grabbedBy) {
          const jitter = p.thawFactor * 0.01;
          const t = p.body.translation();
          p.mesh.position.set(
            t.x + Math.sin(elapsed * 24 + i) * jitter,
            t.y + Math.cos(elapsed * 21 + i * 2) * jitter,
            t.z,
          );
        }

        // Update stored velocity arrow & trajectory while thawed/hovered
        if (p.storedLinvel.lengthSq() > 0.12) {
          const len = Math.min(1.5, Math.max(0.4, p.storedLinvel.length() * 0.34));
          p.arrow.position.copy(p.mesh.position);
          p.arrow.setDirection(p.storedLinvel.clone().normalize());
          p.arrow.setLength(len, 0.16, 0.09);
          p.arrow.visible = true;
          predictTrajectory(p, p.grabbedBy !== null || p.thawFactor > 0.35);
        }
      } else {
        p.glowMaterial.emissive.copy(p.baseEmissive);
        p.glowMaterial.emissiveIntensity =
          p.kind === 'battery'
            ? p.baseEmissiveIntensity + Math.sin(elapsed * 3.4) * 0.25
            : p.baseEmissiveIntensity;
        p.arrow.visible = false;
        if (timeMode !== 'frozen' || p.grabbedBy === null) {
          if (timeMode === 'frozen' && p.trajectoryLine.visible && p.thawFactor <= 0.04) {
            // Keep fading/visible briefly only if user just threw it? Actually keep clean unless near/grabbed
          }
          p.trajectoryLine.visible = false;
          p.trajectoryDots.visible = false;
        }
      }
    }
  };

  const dispose = () => {
    eventQueue.free();
    world.free();
    dotGeo.dispose();
    dotMat.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return {
    group,
    props,
    hitMeshes,
    getTimeMode: () => timeMode,
    setTimeMode,
    toggleRunPause,
    startRewind,
    getRemainingTime: () => remainingTime,
    getTimeLimit: () => timeLimit,
    getDifficulty: () => difficulty,
    setDifficulty,
    getPropByMesh,
    findNearestProp,
    grabProp,
    moveGrabbedProp,
    releaseProp,
    updateHandProximity,
    update,
    dispose,
  };
}
