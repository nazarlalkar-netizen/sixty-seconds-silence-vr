import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { FxSystemHandle } from './fx';
import type { ProceduralTextures } from './textures';
import {
  DIFFICULTIES,
  type ChronoDomeState,
  type CollisionImpactEvent,
  type DifficultyId,
  type PropKind,
  type SpotTimeAction,
  type StaticBoxColliderDef,
  type TimeMode,
} from './types';
import type { PourEmitter } from './water';

interface PropDef {
  id: string;
  kind: PropKind;
  position: [number, number, number];
  rotation: [number, number, number];
  linvel: [number, number, number];
  angvel: [number, number, number];
  size: [number, number, number];
  baseDensity: number;
  restitution: number;
  friction: number;
  spawned?: boolean;
}

interface ShardItem {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  initialOffset: THREE.Vector3;
  parent: PhysicsProp;
}

interface SinglePropHistoryEntry {
  pos: [number, number, number];
  quat: [number, number, number, number];
  linvel: [number, number, number];
  angvel: [number, number, number];
  broken: boolean;
}

export interface PhysicsProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Group;
  hitMeshes: THREE.Mesh[];
  glowMat: THREE.MeshStandardMaterial;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  initial: PropDef;
  storedLinvel: THREE.Vector3;
  storedAngvel: THREE.Vector3;
  grabbedBy: string | null;
  thawFactor: number;
  wasThawed: boolean;
  spotFrozen: boolean;
  spotAccelTimer: number;
  spotRewindTimer: number;
  squeeze: number; // 0..1 soft-body trigger squash
  bounceSpring: number;
  broken: boolean;
  shards: ShardItem[];
  // Gadget states
  gadgetActive: boolean;
  spotLight?: THREE.SpotLight;
  spotCone?: THREE.Mesh;
  pointLight?: THREE.PointLight;
  chronoArmed?: boolean;
  history: SinglePropHistoryEntry[];
  arrow: THREE.ArrowHelper;
  trajLine: THREE.Line;
  trajDots: THREE.InstancedMesh;
}

interface GlobalSnapshot {
  time: number;
  props: SinglePropHistoryEntry[];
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
  moveGrabbedProp: (prop: PhysicsProp, targetPos: THREE.Vector3, targetQuat?: THREE.Quaternion, twoHanded?: boolean) => void;
  isHeavyProp: (prop: PhysicsProp) => boolean;
  setPropSqueeze: (prop: PhysicsProp, squeezeValue: number) => void;
  setPropGadgetActive: (prop: PhysicsProp, active: boolean) => void;
  togglePropGadget: (prop: PhysicsProp) => boolean;
  releaseProp: (prop: PhysicsProp, throwVel: THREE.Vector3, angVel?: THREE.Vector3) => void;
  applySpotTime: (prop: PhysicsProp, action: SpotTimeAction) => void;
  spawnDynamicProp: (kind: PropKind, pos: THREE.Vector3) => PhysicsProp;
  clearSpawnedProps: () => void;
  getWaterEmitters: () => PourEmitter[];
  updateHandProximity: (handPositions: THREE.Vector3[], onThaw?: (p: PhysicsProp, h: number) => void) => number[];
  update: (
    delta: number,
    elapsed: number,
    chronoDomes: ChronoDomeState[],
    ufoBeam?: { active: boolean; x: number; z: number; radius: number },
  ) => void;
  dispose: () => void;
}

const GRAVITY_Y = -9.81;
const TRAJ_PTS = 30;
const TRAJ_DT = 0.055;
const MAX_GLOBAL_SNAPS = 360;
const MAX_PROP_HIST = 90;

const INITIAL_DEFS: PropDef[] = [
  // Hero battery hovering near center plaza
  { id: 'energy_battery', kind: 'battery', position: [0.0, 1.38, -2.5], rotation: [0.22, 0.3, -0.2], linvel: [0.0, 1.8, -2.1], angvel: [0.6, 1.1, -0.4], size: [0.15, 0.32, 0], baseDensity: 1.5, restitution: 0.4, friction: 0.55 },
  // Rusted metal barrel & crate
  { id: 'barrel_1', kind: 'barrel', position: [-1.4, 1.48, -3.5], rotation: [0.65, 0.4, -0.5], linvel: [1.3, 2.2, 0.6], angvel: [1.2, -0.8, 1.3], size: [0.28, 0.42, 0], baseDensity: 2.3, restitution: 0.28, friction: 0.6 },
  { id: 'crate_1', kind: 'crate', position: [-3.3, 0.38, -0.5], rotation: [0, 0.25, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.38, 0.38, 0.38], baseDensity: 1.8, restitution: 0.18, friction: 0.72 },
  { id: 'debris_1', kind: 'debris', position: [1.4, 1.85, -3.6], rotation: [0.4, 0.8, -0.2], linvel: [-0.9, 1.5, 0.5], angvel: [1.1, -0.9, 0.8], size: [0.26, 0.19, 0.24], baseDensity: 3.8, restitution: 0.12, friction: 0.88 },
  // Pouring water containers!
  { id: 'water_bottle_1', kind: 'water_bottle', position: [-0.75, 1.15, -1.95], rotation: [1.25, 0.3, -0.4], linvel: [0.2, 0.4, -0.1], angvel: [0.4, 0.1, 0.5], size: [0.065, 0.17, 0], baseDensity: 0.9, restitution: 0.35, friction: 0.45 },
  { id: 'water_jerrycan', kind: 'jerrycan', position: [1.15, 0.24, -1.4], rotation: [0, -0.4, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.16, 0.22, 0.11], baseDensity: 1.2, restitution: 0.25, friction: 0.6 },
  // Breakable items!
  { id: 'glass_bottle_1', kind: 'glass_bottle', position: [0.55, 1.15, -2.0], rotation: [0.2, 0, -0.35], linvel: [-0.4, 1.4, -0.8], angvel: [1.2, 0.3, -1.0], size: [0.055, 0.15, 0], baseDensity: 1.0, restitution: 0.2, friction: 0.4 },
  { id: 'glass_lamp_1', kind: 'glass_lamp', position: [-1.15, 0.26, -1.6], rotation: [0, 0, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.12, 0.22, 0.12], baseDensity: 0.8, restitution: 0.2, friction: 0.5 },
  { id: 'shack_monitor', kind: 'monitor', position: [5.95, 1.12, 5.5], rotation: [0, -1.5, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.22, 0.2, 0.2], baseDensity: 1.6, restitution: 0.15, friction: 0.65 },
  // Soft-body squeezable objects!
  { id: 'gel_ball_1', kind: 'gel_ball', position: [-0.35, 1.1, -1.65], rotation: [0, 0, 0], linvel: [0.4, 1.2, 0.2], angvel: [0.2, 0.4, 0.1], size: [0.13, 0.13, 0.13], baseDensity: 0.7, restitution: 0.82, friction: 0.5 },
  { id: 'foam_block_1', kind: 'foam_block', position: [0.35, 0.18, -1.35], rotation: [0, 0.3, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.16, 0.14, 0.16], baseDensity: 0.35, restitution: 0.55, friction: 0.75 },
  { id: 'crush_can_1', kind: 'crush_can', position: [0.85, 0.14, -1.8], rotation: [0, 0.8, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.048, 0.085, 0], baseDensity: 0.6, restitution: 0.35, friction: 0.5 },
  // Cool Interactive Gadgets!
  { id: 'tactical_flashlight', kind: 'flashlight', position: [-0.6, 0.12, -1.15], rotation: [0, 0.2, Math.PI / 2], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.04, 0.14, 0], baseDensity: 0.9, restitution: 0.2, friction: 0.6 },
  { id: 'fire_extinguisher', kind: 'extinguisher', position: [1.65, 0.32, -0.75], rotation: [0, 0, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.1, 0.28, 0], baseDensity: 1.9, restitution: 0.24, friction: 0.55 },
  { id: 'signal_flare', kind: 'flare', position: [0.05, 0.08, -1.15], rotation: [0, 0.5, Math.PI / 2], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.032, 0.13, 0], baseDensity: 0.8, restitution: 0.2, friction: 0.65 },
  { id: 'old_radio', kind: 'radio', position: [5.95, 0.96, 4.45], rotation: [0, -1.3, 0], linvel: [0, 0, 0], angvel: [0, 0, 0], size: [0.08, 0.14, 0.05], baseDensity: 0.9, restitution: 0.2, friction: 0.65 },
  { id: 'chrono_grenade_1', kind: 'chrono_grenade', position: [-0.15, 0.92, -1.5], rotation: [0, 0, 0], linvel: [0, 0.6, -0.4], angvel: [0.5, 0.9, 0.2], size: [0.09, 0.09, 0.09], baseDensity: 1.3, restitution: 0.35, friction: 0.5 },
];

export async function createPhysicsWorld(
  staticColliders: StaticBoxColliderDef[],
  textures: ProceduralTextures,
  fx: FxSystemHandle,
  chronoSpawnFn: (pos: THREE.Vector3) => void,
  callbacks: {
    onImpact: (evt: CollisionImpactEvent) => void;
    onShatter: (kind: PropKind, pos: THREE.Vector3) => void;
    onFlareAlert: (pos: THREE.Vector3) => void;
    onModeChange: (mode: TimeMode) => void;
    onDifficultyChange: (id: DifficultyId) => void;
  },
): Promise<PhysicsWorldHandle> {
  await RAPIER.init();

  const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);
  const group = new THREE.Group();
  group.name = 'physics_world_root';

  const handleToProp = new Map<number, PhysicsProp>();
  const handleToKind = new Map<number, PropKind | 'shard' | 'static'>();
  const handleToBody = new Map<number, RAPIER.RigidBody>();
  const meshToProp = new Map<THREE.Object3D, PhysicsProp>();

  for (const sc of staticColliders) {
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(sc.center[0], sc.center[1], sc.center[2]));
    const col = world.createCollider(
      RAPIER.ColliderDesc.cuboid(sc.halfExtents[0], sc.halfExtents[1], sc.halfExtents[2]).setFriction(0.78).setRestitution(0.18),
      rb,
    );
    handleToKind.set(col.handle, 'static');
    handleToBody.set(col.handle, rb);
  }

  const dotGeo = new THREE.SphereGeometry(0.025, 6, 6);
  const dotMat = new THREE.MeshBasicMaterial({ color: '#9cd2ee', transparent: true, opacity: 0.85, depthWrite: false });
  const shardGeo = new THREE.TetrahedronGeometry(0.065, 0);
  const dummy = new THREE.Object3D();

  const props: PhysicsProp[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  let spawnCounter = 0;

  let timeMode: TimeMode = 'frozen';
  let difficulty: DifficultyId = 'realism';
  let timeLimit = DIFFICULTIES[difficulty].timeLimit;
  let remainingTime = timeLimit;
  let globalSnapTimer = 0;
  let lastImpactMs = 0;
  const globalSnaps: GlobalSnapshot[] = [];

  const createVisuals = (def: PropDef) => {
    const g = new THREE.Group();
    g.name = def.id;
    const hit: THREE.Mesh[] = [];
    const baseEmissive = new THREE.Color('#000000');
    let baseEmissiveIntensity = 0;
    let glowMat = new THREE.MeshStandardMaterial({ color: '#7a838e', roughness: 0.6, metalness: 0.3 });
    let spotLight: THREE.SpotLight | undefined;
    let spotCone: THREE.Mesh | undefined;
    let pointLight: THREE.PointLight | undefined;

    if (def.kind === 'barrel') {
      glowMat = new THREE.MeshStandardMaterial({
        map: textures.rustedMetal.map,
        normalMap: textures.rustedMetal.normalMap,
        roughnessMap: textures.rustedMetal.roughnessMap,
        color: '#8c493e',
        roughness: 0.56,
        metalness: 0.72,
      });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 16), glowMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      hit.push(m);
      const lipMat = new THREE.MeshStandardMaterial({ color: '#1b2128', roughness: 0.4, metalness: 0.88 });
      for (const y of [-def.size[1], 0, def.size[1]]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(def.size[0] * 0.99, 0.016, 6, 18), lipMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = y;
        g.add(rim);
      }
    } else if (def.kind === 'crate') {
      glowMat = new THREE.MeshStandardMaterial({
        map: textures.crateWood.map,
        normalMap: textures.crateWood.normalMap,
        roughnessMap: textures.crateWood.roughnessMap,
        roughness: 0.9,
        metalness: 0.08,
      });
      const m = new THREE.Mesh(new THREE.BoxGeometry(def.size[0] * 2, def.size[1] * 2, def.size[2] * 2), glowMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'debris') {
      glowMat = new THREE.MeshStandardMaterial({
        map: textures.concreteWall.map,
        normalMap: textures.concreteWall.normalMap,
        roughness: 0.96,
      });
      const geo = new THREE.DodecahedronGeometry(0.26, 0);
      const m = new THREE.Mesh(geo, glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'battery') {
      baseEmissive.set('#6caac4');
      baseEmissiveIntensity = 0.72;
      glowMat = new THREE.MeshStandardMaterial({
        color: '#202930',
        roughness: 0.34,
        metalness: 0.86,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity,
      });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 14), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
      const ribMat = new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.3, metalness: 0.92 });
      for (const y of [-def.size[1] + 0.04, -0.1, 0.1, def.size[1] - 0.04]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0] * 1.12, def.size[0] * 1.12, 0.06, 14), ribMat);
        cap.position.y = y;
        g.add(cap);
      }
    } else if (def.kind === 'water_bottle') {
      glowMat = new THREE.MeshStandardMaterial({
        color: '#a8cbe0',
        roughness: 0.12,
        metalness: 0.05,
        transparent: true,
        opacity: 0.62,
      });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.065, 0.28, 12), glowMat);
      g.add(m);
      hit.push(m);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.055, 0.07, 10), glowMat);
      neck.position.y = 0.175;
      g.add(neck);
    } else if (def.kind === 'jerrycan') {
      glowMat = new THREE.MeshStandardMaterial({
        color: '#344c59',
        roughness: 0.52,
        metalness: 0.25,
      });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.22), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.08, 8), new THREE.MeshStandardMaterial({ color: '#1b2126' }));
      spout.position.set(0.08, 0.23, 0);
      g.add(spout);
    } else if (def.kind === 'glass_bottle') {
      glowMat = new THREE.MeshStandardMaterial({
        color: '#7da882',
        roughness: 0.09,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
      });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.22, 12), glowMat);
      g.add(m);
      hit.push(m);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.048, 0.1, 10), glowMat);
      neck.position.y = 0.16;
      g.add(neck);
    } else if (def.kind === 'glass_lamp') {
      baseEmissive.set('#e8c18a');
      baseEmissiveIntensity = 0.85;
      glowMat = new THREE.MeshStandardMaterial({
        color: '#d9c8ae',
        roughness: 0.2,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity,
      });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.34, 12), glowMat);
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'monitor') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.5, metalness: 0.35 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.36), glowMat);
      body.castShadow = true;
      g.add(body);
      hit.push(body);
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.24),
        new THREE.MeshBasicMaterial({ color: '#7ea4b5' }),
      );
      screen.position.z = 0.185;
      g.add(screen);
    } else if (def.kind === 'gel_ball') {
      baseEmissive.set('#3f7a8a');
      baseEmissiveIntensity = 0.35;
      glowMat = new THREE.MeshStandardMaterial({
        color: '#6ec4cc',
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.84,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity,
      });
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'foam_block') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#9c8b5e', roughness: 0.96, metalness: 0.0 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.32), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'crush_can') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#9aa4ad', roughness: 0.32, metalness: 0.88 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.16, 14), glowMat);
      g.add(m);
      hit.push(m);
    } else if (def.kind === 'flashlight') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#24292e', roughness: 0.4, metalness: 0.85 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.26, 12), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(0.033, 12),
        new THREE.MeshBasicMaterial({ color: '#eef4ff' }),
      );
      lens.rotation.x = -Math.PI / 2;
      lens.position.y = 0.132;
      g.add(lens);

      spotLight = new THREE.SpotLight('#e8f1ff', 0, 26, Math.PI * 0.19, 0.48, 1.3);
      spotLight.position.set(0, 0.15, 0);
      spotLight.castShadow = false;
      spotLight.shadow.mapSize.set(512, 512);
      const sTarget = new THREE.Object3D();
      sTarget.position.set(0, 5.0, 0);
      g.add(sTarget);
      spotLight.target = sTarget;
      g.add(spotLight);

      spotCone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 1.5, 6.2, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#dce9f7',
          transparent: true,
          opacity: 0.1,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      spotCone.position.y = 3.2;
      spotCone.visible = false;
      g.add(spotCone);
    } else if (def.kind === 'extinguisher') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#8f2924', roughness: 0.4, metalness: 0.55 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.5, 14), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
      const nozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.025, 0.12, 8),
        new THREE.MeshStandardMaterial({ color: '#1b2026' }),
      );
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(0.09, 0.25, 0);
      g.add(nozzle);
    } else if (def.kind === 'flare') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#8f3028', roughness: 0.72, metalness: 0.1 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.24, 10), glowMat);
      g.add(m);
      hit.push(m);
      pointLight = new THREE.PointLight('#ff3b2f', 0, 14, 1.5);
      pointLight.position.set(0, 0.14, 0);
      g.add(pointLight);
    } else if (def.kind === 'radio') {
      glowMat = new THREE.MeshStandardMaterial({ color: '#2b302d', roughness: 0.65, metalness: 0.25 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.21, 0.065), glowMat);
      g.add(m);
      hit.push(m);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.22, 6), glowMat);
      ant.position.set(-0.03, 0.2, 0);
      g.add(ant);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: '#6fe090' }));
      led.position.set(0.03, 0.1, 0.035);
      g.add(led);
    } else {
      // Chrono-Grenade!
      baseEmissive.set('#80c4e8');
      baseEmissiveIntensity = 1.1;
      glowMat = new THREE.MeshStandardMaterial({
        color: '#222b35',
        roughness: 0.28,
        metalness: 0.9,
        emissive: baseEmissive.clone(),
        emissiveIntensity: baseEmissiveIntensity,
      });
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 1), glowMat);
      m.castShadow = true;
      g.add(m);
      hit.push(m);
    }

    return { g, hit, glowMat, baseEmissive, baseEmissiveIntensity, spotLight, spotCone, pointLight };
  };

  const addPropFromDef = (def: PropDef): PhysicsProp => {
    const vis = createVisuals(def);
    const eul = new THREE.Euler(def.rotation[0], def.rotation[1], def.rotation[2]);
    const q = new THREE.Quaternion().setFromEuler(eul);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(def.position[0], def.position[1], def.position[2])
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.06)
        .setAngularDamping(0.1)
        .setCanSleep(true),
    );

    const isCyl =
      def.kind === 'barrel' ||
      def.kind === 'battery' ||
      def.kind === 'water_bottle' ||
      def.kind === 'glass_bottle' ||
      def.kind === 'crush_can' ||
      def.kind === 'flashlight' ||
      def.kind === 'extinguisher' ||
      def.kind === 'flare';

    const colDesc = isCyl
      ? RAPIER.ColliderDesc.cylinder(def.size[1], def.size[0])
      : def.kind === 'gel_ball' || def.kind === 'chrono_grenade'
        ? RAPIER.ColliderDesc.ball(def.size[0])
        : RAPIER.ColliderDesc.cuboid(def.size[0], def.size[1], def.size[2]);

    colDesc
      .setDensity(def.baseDensity * DIFFICULTIES[difficulty].massMultiplier)
      .setRestitution(def.restitution)
      .setFriction(def.friction)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = world.createCollider(colDesc, body);

    vis.g.position.set(def.position[0], def.position[1], def.position[2]);
    vis.g.quaternion.copy(q);
    group.add(vis.g);

    const dir = new THREE.Vector3(def.linvel[0], def.linvel[1], def.linvel[2]);
    const arrow = new THREE.ArrowHelper(
      dir.lengthSq() > 0.01 ? dir.clone().normalize() : new THREE.Vector3(0, 1, 0),
      vis.g.position.clone(),
      0.45,
      0x9cd2ee,
      0.14,
      0.08,
    );
    arrow.visible = false;
    group.add(arrow);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAJ_PTS * 3), 3));
    const trajLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: '#9cd2ee', transparent: true, opacity: 0.78, depthWrite: false }),
    );
    trajLine.visible = false;
    trajLine.frustumCulled = false;
    group.add(trajLine);

    const trajDots = new THREE.InstancedMesh(dotGeo, dotMat, Math.floor(TRAJ_PTS / 3));
    trajDots.visible = false;
    trajDots.frustumCulled = false;
    group.add(trajDots);

    const prop: PhysicsProp = {
      id: def.id,
      kind: def.kind,
      mesh: vis.g,
      hitMeshes: vis.hit,
      glowMat: vis.glowMat,
      baseEmissive: vis.baseEmissive,
      baseEmissiveIntensity: vis.baseEmissiveIntensity,
      body,
      collider,
      initial: def,
      storedLinvel: new THREE.Vector3(def.linvel[0], def.linvel[1], def.linvel[2]),
      storedAngvel: new THREE.Vector3(def.angvel[0], def.angvel[1], def.angvel[2]),
      grabbedBy: null,
      thawFactor: 0,
      wasThawed: false,
      spotFrozen: false,
      spotAccelTimer: 0,
      spotRewindTimer: 0,
      squeeze: 0,
      bounceSpring: 0,
      broken: false,
      shards: [],
      gadgetActive: false,
      spotLight: vis.spotLight,
      spotCone: vis.spotCone,
      pointLight: vis.pointLight,
      chronoArmed: false,
      history: [],
      arrow,
      trajLine,
      trajDots,
    };

    props.push(prop);
    handleToProp.set(collider.handle, prop);
    handleToKind.set(collider.handle, def.kind);
    handleToBody.set(collider.handle, body);
    meshToProp.set(vis.g, prop);
    for (const h of vis.hit) {
      hitMeshes.push(h);
      meshToProp.set(h, prop);
    }
    return prop;
  };

  for (const def of INITIAL_DEFS) {
    addPropFromDef(def);
  }

  const shatterProp = (p: PhysicsProp, impactSpeed: number) => {
    if (p.broken) return;
    p.broken = true;
    p.mesh.visible = false;
    p.collider.setEnabled(false);

    const shardMat = new THREE.MeshStandardMaterial({
      color: p.kind === 'glass_bottle' ? '#7da882' : p.kind === 'monitor' ? '#363c44' : '#e6d1a8',
      roughness: 0.14,
      metalness: 0.12,
      transparent: p.kind !== 'monitor',
      opacity: 0.85,
    });

    const basePos = p.mesh.position.clone();
    if (p.shards.length === 0) {
      for (let i = 0; i < 8; i++) {
        const ox = (Math.random() - 0.5) * 0.18;
        const oy = (Math.random() - 0.5) * 0.2;
        const oz = (Math.random() - 0.5) * 0.18;
        const sm = new THREE.Mesh(shardGeo, shardMat);
        sm.position.set(basePos.x + ox, basePos.y + oy, basePos.z + oz);
        sm.castShadow = true;
        group.add(sm);

        const sBody = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic().setTranslation(basePos.x + ox, basePos.y + oy, basePos.z + oz),
        );
        const sCol = world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.04, 0.04, 0.04).setDensity(1.4).setRestitution(0.28).setFriction(0.55),
          sBody,
        );
        handleToKind.set(sCol.handle, 'shard');
        handleToBody.set(sCol.handle, sBody);
        p.shards.push({
          mesh: sm,
          body: sBody,
          collider: sCol,
          initialOffset: new THREE.Vector3(ox, oy, oz),
          parent: p,
        });
      }
    }

    for (const s of p.shards) {
      s.mesh.visible = true;
      s.collider.setEnabled(true);
      const sx = basePos.x + s.initialOffset.x;
      const sy = Math.max(0.05, basePos.y + s.initialOffset.y);
      const sz = basePos.z + s.initialOffset.z;
      s.body.setTranslation({ x: sx, y: sy, z: sz }, true);
      const burst = Math.min(6.0, impactSpeed * 0.65);
      s.body.setLinvel(
        {
          x: s.initialOffset.x * 16 + (Math.random() - 0.5) * burst,
          y: Math.random() * burst * 0.7 + 1.2,
          z: s.initialOffset.z * 16 + (Math.random() - 0.5) * burst,
        },
        true,
      );
      s.body.setAngvel({ x: (Math.random() - 0.5) * 10, y: (Math.random() - 0.5) * 10, z: (Math.random() - 0.5) * 10 }, true);
      s.body.wakeUp();
    }

    callbacks.onShatter(p.kind, basePos);
  };

  const restoreIntact = (p: PhysicsProp) => {
    if (!p.broken) return;
    p.broken = false;
    p.mesh.visible = true;
    p.collider.setEnabled(true);
    for (const s of p.shards) {
      s.mesh.visible = false;
      s.collider.setEnabled(false);
    }
  };

  const captureEntry = (p: PhysicsProp): SinglePropHistoryEntry => {
    const t = p.body.translation();
    const r = p.body.rotation();
    return {
      pos: [t.x, t.y, t.z],
      quat: [r.x, r.y, r.z, r.w],
      linvel: [p.storedLinvel.x, p.storedLinvel.y, p.storedLinvel.z],
      angvel: [p.storedAngvel.x, p.storedAngvel.y, p.storedAngvel.z],
      broken: p.broken,
    };
  };

  const applyEntry = (p: PhysicsProp, e: SinglePropHistoryEntry) => {
    if (!e.broken && p.broken) restoreIntact(p);
    if (e.broken && !p.broken) shatterProp(p, 1.5);
    p.body.setTranslation({ x: e.pos[0], y: e.pos[1], z: e.pos[2] }, true);
    p.body.setRotation({ x: e.quat[0], y: e.quat[1], z: e.quat[2], w: e.quat[3] }, true);
    p.storedLinvel.set(e.linvel[0], e.linvel[1], e.linvel[2]);
    p.storedAngvel.set(e.angvel[0], e.angvel[1], e.angvel[2]);
    p.body.setLinvel({ x: e.linvel[0], y: e.linvel[1], z: e.linvel[2] }, false);
    p.body.setAngvel({ x: e.angvel[0], y: e.angvel[1], z: e.angvel[2] }, false);
    p.mesh.position.set(e.pos[0], e.pos[1], e.pos[2]);
    p.mesh.quaternion.set(e.quat[0], e.quat[1], e.quat[2], e.quat[3]);
  };

  const resetAll = () => {
    globalSnaps.length = 0;
    remainingTime = timeLimit;
    for (const p of props) {
      restoreIntact(p);
      const d = p.initial;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(d.rotation[0], d.rotation[1], d.rotation[2]));
      p.body.setTranslation({ x: d.position[0], y: d.position[1], z: d.position[2] }, true);
      p.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      p.storedLinvel.set(d.linvel[0], d.linvel[1], d.linvel[2]);
      p.storedAngvel.set(d.angvel[0], d.angvel[1], d.angvel[2]);
      p.mesh.position.set(d.position[0], d.position[1], d.position[2]);
      p.mesh.quaternion.copy(q);
      p.spotFrozen = false;
      p.spotAccelTimer = 0;
      p.spotRewindTimer = 0;
      p.gadgetActive = false;
      p.chronoArmed = false;
      p.history.length = 0;
      p.trajLine.visible = false;
      p.trajDots.visible = false;
    }
  };

  const predictTrajectory = (p: PhysicsProp, show: boolean) => {
    if (!show || p.broken || p.storedLinvel.lengthSq() < 0.05) {
      p.trajLine.visible = false;
      p.trajDots.visible = false;
      return;
    }
    const pos = p.mesh.position.clone();
    const vel = p.storedLinvel.clone();
    const attr = p.trajLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let dotIdx = 0;
    for (let i = 0; i < TRAJ_PTS; i++) {
      arr[i * 3] = pos.x;
      arr[i * 3 + 1] = pos.y;
      arr[i * 3 + 2] = pos.z;
      if (i > 0 && i % 3 === 0 && dotIdx < p.trajDots.count) {
        dummy.position.copy(pos);
        dummy.scale.setScalar(1.1 - (i / TRAJ_PTS) * 0.6);
        dummy.updateMatrix();
        p.trajDots.setMatrixAt(dotIdx++, dummy.matrix);
      }
      vel.y += GRAVITY_Y * TRAJ_DT;
      pos.addScaledVector(vel, TRAJ_DT);
      if (pos.y < 0.08 && vel.y < 0) {
        pos.y = 0.08;
        vel.y = -vel.y * p.initial.restitution;
        vel.x *= 0.78;
        vel.z *= 0.78;
      }
    }
    attr.needsUpdate = true;
    p.trajDots.instanceMatrix.needsUpdate = true;
    p.trajLine.visible = true;
    p.trajDots.visible = true;
  };

  const setTimeMode = (next: TimeMode) => {
    if (next === timeMode) return;
    if (next === 'running') {
      if (remainingTime <= 0.05) resetAll();
      if (globalSnaps.length === 0) {
        globalSnaps.push({ time: remainingTime, props: props.map(captureEntry) });
      }
      for (const p of props) {
        p.grabbedBy = null;
        if (!p.spotFrozen && !p.broken) {
          p.body.setLinvel({ x: p.storedLinvel.x, y: p.storedLinvel.y, z: p.storedLinvel.z }, true);
          p.body.setAngvel({ x: p.storedAngvel.x, y: p.storedAngvel.y, z: p.storedAngvel.z }, true);
          p.body.wakeUp();
        }
        p.trajLine.visible = false;
        p.trajDots.visible = false;
        p.arrow.visible = false;
      }
    } else if (next === 'frozen') {
      for (const p of props) {
        const lv = p.body.linvel();
        const av = p.body.angvel();
        p.storedLinvel.set(lv.x, lv.y, lv.z);
        p.storedAngvel.set(av.x, av.y, av.z);
      }
    }
    timeMode = next;
    callbacks.onModeChange(next);
  };

  const getLocalDomeScale = (pos: THREE.Vector3, domes: ChronoDomeState[]): number => {
    for (const d of domes) {
      const dx = pos.x - d.x;
      const dy = pos.y - d.y;
      const dz = pos.z - d.z;
      if (dx * dx + dy * dy + dz * dz < d.radius * d.radius) return 0.1;
    }
    return 1;
  };

  const getWaterEmitters = (): PourEmitter[] => {
    const out: PourEmitter[] = [];
    const up = new THREE.Vector3();
    const pos = new THREE.Vector3();
    for (const p of props) {
      if ((p.kind !== 'water_bottle' && p.kind !== 'jerrycan') || p.broken) continue;
      up.set(0, 1, 0).applyQuaternion(p.mesh.quaternion);
      // Tilt past ~52 degrees starts pouring!
      if (up.y < 0.62) {
        const strength = THREE.MathUtils.clamp((0.62 - up.y) / 1.1, 0, 1);
        pos.copy(p.mesh.position).addScaledVector(up, p.kind === 'jerrycan' ? 0.24 : 0.21);
        out.push({ mouthWorldPos: pos, mouthWorldDir: up.clone().add(new THREE.Vector3(0, -0.35, 0)), tiltStrength: strength });
      }
    }
    return out;
  };

  const spawnDynamicProp = (kind: PropKind, pos: THREE.Vector3): PhysicsProp => {
    spawnCounter++;
    const sizeMap: Record<PropKind, [number, number, number]> = {
      barrel: [0.28, 0.42, 0],
      crate: [0.36, 0.36, 0.36],
      debris: [0.24, 0.18, 0.22],
      battery: [0.15, 0.32, 0],
      glass_bottle: [0.055, 0.15, 0],
      glass_lamp: [0.12, 0.22, 0.12],
      monitor: [0.22, 0.2, 0.2],
      water_bottle: [0.065, 0.17, 0],
      jerrycan: [0.16, 0.22, 0.11],
      gel_ball: [0.13, 0.13, 0.13],
      foam_block: [0.16, 0.14, 0.16],
      crush_can: [0.048, 0.085, 0],
      flashlight: [0.04, 0.14, 0],
      extinguisher: [0.1, 0.28, 0],
      flare: [0.032, 0.13, 0],
      radio: [0.08, 0.14, 0.05],
      chrono_grenade: [0.09, 0.09, 0.09],
    };
    const p = addPropFromDef({
      id: `spawned_${kind}_${spawnCounter}`,
      kind,
      position: [pos.x, pos.y, pos.z],
      rotation: [0, Math.random() * Math.PI, 0],
      linvel: [0, 0.3, 0],
      angvel: [0, 0, 0],
      size: sizeMap[kind],
      baseDensity: kind === 'foam_block' ? 0.35 : kind === 'debris' ? 3.5 : 1.1,
      restitution: kind === 'gel_ball' ? 0.85 : 0.3,
      friction: 0.55,
      spawned: true,
    });
    p.body.wakeUp();
    return p;
  };

  const clearSpawnedProps = () => {
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (!p.initial.spawned) continue;
      props.splice(i, 1);
      handleToProp.delete(p.collider.handle);
      handleToKind.delete(p.collider.handle);
      handleToBody.delete(p.collider.handle);
      world.removeRigidBody(p.body);
      for (const s of p.shards) {
        group.remove(s.mesh);
        world.removeRigidBody(s.body);
      }
      group.remove(p.mesh);
      group.remove(p.arrow);
      group.remove(p.trajLine);
      group.remove(p.trajDots);
      for (const hm of p.hitMeshes) {
        const hi = hitMeshes.indexOf(hm);
        if (hi >= 0) hitMeshes.splice(hi, 1);
        meshToProp.delete(hm);
      }
      meshToProp.delete(p.mesh);
    }
  };

  const applySpotTime = (p: PhysicsProp, action: SpotTimeAction) => {
    if (action === 'freeze') {
      p.spotFrozen = !p.spotFrozen;
      if (p.spotFrozen) {
        const lv = p.body.linvel();
        const av = p.body.angvel();
        p.storedLinvel.set(lv.x, lv.y, lv.z);
        p.storedAngvel.set(av.x, av.y, av.z);
        p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
        p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
        p.body.sleep();
      } else {
        p.body.setLinvel({ x: p.storedLinvel.x, y: p.storedLinvel.y, z: p.storedLinvel.z }, true);
        p.body.wakeUp();
      }
    } else if (action === 'accelerate') {
      p.spotFrozen = false;
      p.spotAccelTimer = 2.5;
      p.body.setLinvel(
        { x: p.storedLinvel.x * 2.4, y: p.storedLinvel.y * 1.8 + 1.5, z: p.storedLinvel.z * 2.4 },
        true,
      );
      p.body.wakeUp();
    } else {
      // Single-object rewind (reassembles broken glass/monitor!)
      p.spotFrozen = false;
      p.spotRewindTimer = 1.6;
      if (p.broken && p.history.length === 0) {
        restoreIntact(p);
      }
    }
  };

  const setPropGadgetActive = (p: PhysicsProp, active: boolean) => {
    p.gadgetActive = active;
    if (p.kind === 'flare' && active) {
      callbacks.onFlareAlert(p.mesh.position.clone());
    }
  };

  const togglePropGadget = (p: PhysicsProp): boolean => {
    setPropGadgetActive(p, !p.gadgetActive);
    return p.gadgetActive;
  };

  const update = (
    delta: number,
    elapsed: number,
    chronoDomes: ChronoDomeState[],
    ufoBeam?: { active: boolean; x: number; z: number; radius: number },
  ) => {
    const dt = Math.min(delta, 0.045);
    const upVec = new THREE.Vector3();

    if (timeMode === 'running') {
      remainingTime = Math.max(0, remainingTime - dt);

      // Update active gadgets (flashlight beam, extinguisher thrust, flare smoke!)
      for (const p of props) {
        if (p.broken) continue;
        if (p.kind === 'flashlight' && p.spotLight && p.spotCone) {
          p.spotLight.intensity = p.gadgetActive ? 34 : 0;
          p.spotLight.castShadow = p.gadgetActive;
          p.spotCone.visible = p.gadgetActive;
        }
        if (p.kind === 'flare' && p.pointLight) {
          p.pointLight.intensity = p.gadgetActive ? 14 + Math.sin(elapsed * 26) * 4.5 : 0;
          if (p.gadgetActive && Math.random() < 0.45) {
            fx.emitFlareSmoke(p.mesh.position.clone().add(new THREE.Vector3(0, 0.14, 0)));
          }
        }
        if (p.kind === 'extinguisher' && p.gadgetActive) {
          upVec.set(1, 0, 0).applyQuaternion(p.mesh.quaternion).normalize();
          const nozzleWorld = p.mesh.position.clone().addScaledVector(upVec, 0.14).add(new THREE.Vector3(0, 0.22, 0));
          fx.emitFoamJet(nozzleWorld, upVec);
          if (!p.grabbedBy && !p.spotFrozen) {
            const recoil = upVec.clone().multiplyScalar(-dt * 12.5);
            p.body.applyImpulse({ x: recoil.x, y: recoil.y * 0.4 + dt * 2.2, z: recoil.z }, true);
            p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 0.08, y: dt * 1.1, z: (Math.random() - 0.5) * 0.08 }, true);
          }
        }

        if (p.spotRewindTimer > 0) {
          p.spotRewindTimer -= dt;
          const snap = p.history.pop();
          if (snap) applyEntry(p, snap);
          else restoreIntact(p);
          continue;
        }

        if (p.spotFrozen) {
          p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
          p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
          continue;
        }

        // Antigravity tug inside UFO searchlight beam: lifts loose objects eerily off the wet roof!
        if (
          ufoBeam?.active &&
          !p.grabbedBy &&
          Math.hypot(p.mesh.position.x - ufoBeam.x, p.mesh.position.z - ufoBeam.z) < ufoBeam.radius &&
          p.mesh.position.y < 14
        ) {
          const mass = Math.max(0.5, p.body.mass());
          p.body.applyImpulse({ x: 0, y: mass * 11.4 * dt, z: 0 }, true);
          p.body.wakeUp();
        }

        const localScale = getLocalDomeScale(p.mesh.position, chronoDomes);
        if (localScale < 0.5) {
          const lv = p.body.linvel();
          p.body.setLinearDamping(8.0);
          p.body.setLinvel({ x: lv.x * 0.94, y: Math.max(-0.5, lv.y * 0.94), z: lv.z * 0.94 }, true);
        } else {
          p.body.setLinearDamping(p.spotAccelTimer > 0 ? 0.01 : 0.06);
          if (p.spotAccelTimer > 0) p.spotAccelTimer -= dt;
        }
      }

      world.timestep = dt;
      world.step(eventQueue);

      const nowMs = performance.now();
      eventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const pA = handleToProp.get(h1);
        const pB = handleToProp.get(h2);
        const b1 = handleToBody.get(h1);
        const b2 = handleToBody.get(h2);
        if (!b1 || !b2) return;
        const v1 = b1.linvel();
        const v2 = b2.linvel();
        const relSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);

        if (relSpeed > 3.2) {
          for (const p of [pA, pB]) {
            if (p && !p.broken && (p.kind === 'glass_bottle' || p.kind === 'glass_lamp' || p.kind === 'monitor')) {
              shatterProp(p, relSpeed);
            }
          }
        }
        // Bright orange-white sparks when metal hits concrete or another metal object hard!
        if (relSpeed > 2.6) {
          const kA = handleToKind.get(h1);
          const kB = handleToKind.get(h2);
          const metalKinds = ['barrel', 'battery', 'extinguisher', 'flashlight', 'crush_can', 'monitor'];
          if ((kA && metalKinds.includes(kA)) || (kB && metalKinds.includes(kB))) {
            const t = b1.translation();
            fx.emitSparks(new THREE.Vector3(t.x, t.y, t.z), 12);
          }
        }
        for (const p of [pA, pB]) {
          if (p && p.kind === 'chrono_grenade' && p.chronoArmed && relSpeed > 0.65) {
            p.chronoArmed = false;
            chronoSpawnFn(p.mesh.position.clone());
          }
        }

        if (nowMs - lastImpactMs > 50 && relSpeed > 0.9) {
          lastImpactMs = nowMs;
          const t = b1.translation();
          callbacks.onImpact({
            kindA: handleToKind.get(h1) ?? 'static',
            kindB: handleToKind.get(h2) ?? 'static',
            speed: relSpeed,
            x: t.x,
            y: t.y,
            z: t.z,
          });
        }
      });

      // Sync meshes & record history
      globalSnapTimer += dt;
      const recordNow = globalSnapTimer >= 0.05;
      if (recordNow) globalSnapTimer = 0;

      for (const p of props) {
        if (!p.grabbedBy && !p.broken && !p.spotFrozen && p.spotRewindTimer <= 0) {
          const t = p.body.translation();
          const r = p.body.rotation();
          p.mesh.position.set(t.x, t.y, t.z);
          p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
          const lv = p.body.linvel();
          const av = p.body.angvel();
          p.storedLinvel.set(lv.x, lv.y, lv.z);
          p.storedAngvel.set(av.x, av.y, av.z);
          if (t.y < -45) {
            p.body.setTranslation({ x: p.initial.position[0], y: p.initial.position[1] + 0.5, z: p.initial.position[2] }, true);
            p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          }
        }
        // Sync active shatter shards
        if (p.broken) {
          for (const s of p.shards) {
            const st = s.body.translation();
            const sr = s.body.rotation();
            s.mesh.position.set(st.x, st.y, st.z);
            s.mesh.quaternion.set(sr.x, sr.y, sr.z, sr.w);
          }
        }
        if (recordNow) {
          p.history.push(captureEntry(p));
          if (p.history.length > MAX_PROP_HIST) p.history.shift();
        }
      }
      if (recordNow) {
        globalSnaps.push({ time: remainingTime, props: props.map(captureEntry) });
        if (globalSnaps.length > MAX_GLOBAL_SNAPS) globalSnaps.shift();
      }
      if (remainingTime <= 0) setTimeMode('frozen');
    } else if (timeMode === 'rewinding') {
      let snap: GlobalSnapshot | undefined;
      for (let k = 0; k < 2; k++) {
        if (globalSnaps.length > 0) snap = globalSnaps.pop();
      }
      if (snap) {
        remainingTime = snap.time;
        for (let i = 0; i < props.length && i < snap.props.length; i++) {
          applyEntry(props[i], snap.props[i]);
        }
      } else {
        resetAll();
        timeMode = 'frozen';
        callbacks.onModeChange('frozen');
      }
    }

    // Soft-body squeeze deformation + thaw glow + velocity arrows
    for (const p of props) {
      if (p.kind === 'gel_ball' || p.kind === 'foam_block' || p.kind === 'crush_can') {
        p.bounceSpring *= 0.86;
        const sq = p.squeeze * 0.42 + p.bounceSpring * 0.25;
        const squashY = Math.max(0.45, 1 - sq);
        const expandXZ = 1 / Math.sqrt(squashY);
        p.mesh.scale.set(expandXZ, squashY, expandXZ);
      }

      if (timeMode === 'frozen' && p.thawFactor > 0.05 && !p.broken) {
        p.glowMat.emissive.set('#84bfd9');
        p.glowMat.emissiveIntensity = p.baseEmissiveIntensity + p.thawFactor * 0.55;
        if (p.storedLinvel.lengthSq() > 0.15) {
          p.arrow.position.copy(p.mesh.position);
          p.arrow.setDirection(p.storedLinvel.clone().normalize());
          p.arrow.setLength(Math.min(1.3, p.storedLinvel.length() * 0.3), 0.14, 0.08);
          p.arrow.visible = true;
          predictTrajectory(p, p.grabbedBy !== null || p.thawFactor > 0.35);
        }
      } else if (p.spotFrozen) {
        p.glowMat.emissive.set('#9fd0eb');
        p.glowMat.emissiveIntensity = p.baseEmissiveIntensity + 0.55;
      } else {
        p.glowMat.emissive.copy(p.baseEmissive);
        p.glowMat.emissiveIntensity = p.baseEmissiveIntensity;
        p.arrow.visible = false;
        if (!p.grabbedBy) {
          p.trajLine.visible = false;
          p.trajDots.visible = false;
        }
      }
    }
  };

  return {
    group,
    props,
    hitMeshes,
    getTimeMode: () => timeMode,
    setTimeMode,
    toggleRunPause: () => {
      if (timeMode === 'running') setTimeMode('frozen');
      else if (remainingTime <= 0.05) setTimeMode('rewinding');
      else setTimeMode('running');
    },
    startRewind: () => setTimeMode('rewinding'),
    getRemainingTime: () => remainingTime,
    getTimeLimit: () => timeLimit,
    getDifficulty: () => difficulty,
    setDifficulty: (id) => {
      difficulty = id;
      timeLimit = DIFFICULTIES[id].timeLimit;
      for (const p of props) {
        p.collider.setDensity(p.initial.baseDensity * DIFFICULTIES[id].massMultiplier);
      }
      resetAll();
      timeMode = 'frozen';
      callbacks.onModeChange('frozen');
      callbacks.onDifficultyChange(id);
    },
    getPropByMesh: (obj) => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        const hit = meshToProp.get(cur);
        if (hit) return hit;
        cur = cur.parent;
      }
      return null;
    },
    findNearestProp: (worldPos, maxDist) => {
      let best: PhysicsProp | null = null;
      let bestSq = maxDist * maxDist;
      for (const p of props) {
        if (p.broken) continue;
        const dSq = p.mesh.position.distanceToSquared(worldPos);
        if (dSq < bestSq) {
          bestSq = dSq;
          best = p;
        }
      }
      return best;
    },
    grabProp: (p, handId) => {
      p.grabbedBy = handId;
      p.thawFactor = 1;
      p.spotFrozen = false;
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      predictTrajectory(p, true);
    },
    isHeavyProp: (p) => p.kind === 'barrel' || p.kind === 'crate' || p.kind === 'debris' || p.kind === 'battery' || p.kind === 'monitor',
    moveGrabbedProp: (p, targetPos, targetQuat, twoHanded = false) => {
      const prev = p.mesh.position.clone();
      const clamped = targetPos.clone();
      if (clamped.y < 0.08) clamped.y = 0.08;
      const heavy = p.kind === 'barrel' || p.kind === 'crate' || p.kind === 'debris' || p.kind === 'battery' || p.kind === 'monitor';
      // Realistic physical weight lag! Heavy objects trail behind 1 hand, snap confidently with 2 hands.
      const followRate = heavy ? (twoHanded ? 0.72 : 0.16) : 0.92;
      p.mesh.position.lerp(clamped, followRate);
      if (heavy && !twoHanded) p.mesh.position.y = Math.max(0.08, p.mesh.position.y - 0.008);
      p.body.setTranslation({ x: p.mesh.position.x, y: p.mesh.position.y, z: p.mesh.position.z }, true);
      if (targetQuat) {
        p.mesh.quaternion.slerp(targetQuat, followRate);
        p.body.setRotation({ x: p.mesh.quaternion.x, y: p.mesh.quaternion.y, z: p.mesh.quaternion.z, w: p.mesh.quaternion.w }, true);
      }
      const dragVel = p.mesh.position.clone().sub(prev).multiplyScalar(18);
      if (dragVel.lengthSq() > 0.08) p.storedLinvel.lerp(dragVel, 0.35);
      predictTrajectory(p, true);
    },
    setPropSqueeze: (p, val) => {
      p.squeeze = THREE.MathUtils.clamp(val, 0, 1);
    },
    setPropGadgetActive,
    togglePropGadget,
    releaseProp: (p, throwVel, angVel) => {
      p.grabbedBy = null;
      p.squeeze = 0;
      const cfg = DIFFICULTIES[difficulty];
      const scale = THREE.MathUtils.clamp((1 / cfg.massMultiplier) * cfg.throwBoost, 0.5, 1.8);
      const finalVel = throwVel.clone().multiplyScalar(scale);
      if (finalVel.length() > 16) finalVel.setLength(16);
      if (finalVel.length() > 0.25) p.storedLinvel.copy(finalVel);
      if (angVel) p.storedAngvel.copy(angVel);
      if (p.kind === 'chrono_grenade' && finalVel.length() > 1.2) {
        p.chronoArmed = true;
      }
      if (p.kind === 'flare' && finalVel.length() > 1.2) {
        setPropGadgetActive(p, true);
      }
      if (timeMode === 'running') {
        p.body.setLinvel({ x: p.storedLinvel.x, y: p.storedLinvel.y, z: p.storedLinvel.z }, true);
        p.body.setAngvel({ x: p.storedAngvel.x, y: p.storedAngvel.y, z: p.storedAngvel.z }, true);
        p.body.wakeUp();
        p.trajLine.visible = false;
        p.trajDots.visible = false;
      } else {
        predictTrajectory(p, true);
      }
    },
    applySpotTime,
    spawnDynamicProp,
    clearSpawnedProps,
    getWaterEmitters,
    updateHandProximity: (handPositions, onThaw) => {
      const thawRadius = DIFFICULTIES[difficulty].thawRadius;
      const peaks = handPositions.map(() => 0);
      for (const p of props) {
        if (p.broken) continue;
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
            if (t > peaks[i]) peaks[i] = t;
          }
        }
        const was = p.wasThawed;
        p.thawFactor = THREE.MathUtils.lerp(p.thawFactor, best, 0.22);
        p.wasThawed = best > 0.16;
        if (!was && p.wasThawed && bestHand >= 0 && timeMode === 'frozen' && onThaw) {
          onThaw(p, bestHand);
        }
      }
      return peaks;
    },
    update,
    dispose: () => {
      eventQueue.free();
      world.free();
      dotGeo.dispose();
      dotMat.dispose();
      shardGeo.dispose();
    },
  };
}
