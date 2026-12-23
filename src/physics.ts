import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { FxSystemHandle } from './fx';
import type { ProceduralTextures } from './textures';
import {
  DIFFICULTIES,
  type CollisionImpactEvent,
  type DifficultyId,
  type PropKind,
  type StaticBoxColliderDef,
  type UfoBeamState,
} from './types';
import type { PourEmitter } from './water';

interface PropDef {
  id: string;
  kind: PropKind;
  position: [number, number, number];
  rotation: [number, number, number];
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
}

export interface PhysicsProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Group;
  hitMeshes: THREE.Mesh[];
  shadowDecal?: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  initial: PropDef;
  grabbedBy: string | null;
  squeeze: number;
  bounceSpring: number;
  broken: boolean;
  shards: ShardItem[];
  gadgetActive: boolean;
  spotLight?: THREE.SpotLight;
  spotCone?: THREE.Mesh;
  pointLight?: THREE.PointLight;
  lastVel: THREE.Vector3;
}

export interface PhysicsWorldHandle {
  group: THREE.Group;
  props: PhysicsProp[];
  hitMeshes: THREE.Mesh[];
  getDifficulty: () => DifficultyId;
  setDifficulty: (id: DifficultyId) => void;
  getPropByMesh: (obj: THREE.Object3D) => PhysicsProp | null;
  findNearestProp: (worldPos: THREE.Vector3, maxDist: number) => PhysicsProp | null;
  isHeavyProp: (prop: PhysicsProp) => boolean;
  grabProp: (prop: PhysicsProp, handId: string) => void;
  moveGrabbedProp: (prop: PhysicsProp, targetPos: THREE.Vector3, targetQuat?: THREE.Quaternion, twoHanded?: boolean) => void;
  setPropSqueeze: (prop: PhysicsProp, squeezeValue: number) => void;
  setPropGadgetActive: (prop: PhysicsProp, active: boolean) => void;
  togglePropGadget: (prop: PhysicsProp) => boolean;
  releaseProp: (prop: PhysicsProp, throwVel: THREE.Vector3) => void;
  shovePropAt: (prop: PhysicsProp, impulse: THREE.Vector3) => void;
  spawnDynamicProp: (kind: PropKind, pos: THREE.Vector3) => PhysicsProp;
  clearSpawnedProps: () => void;
  resetAllProps: () => void;
  getWaterEmitters: () => PourEmitter[];
  update: (delta: number, elapsed: number, sampleFloorY: (x: number, z: number) => number, ufoBeam?: UfoBeamState) => void;
  dispose: () => void;
}

const GRAVITY_Y = -9.81;
const METAL_KINDS = new Set<string>(['barrel', 'battery', 'extinguisher', 'flashlight', 'crush_can', 'monitor']);

const INITIAL_DEFS: PropDef[] = [
  { id: 'energy_battery', kind: 'battery', position: [0.35, 0.36, -2.6], rotation: [0, 0.3, 0], size: [0.15, 0.32, 0], baseDensity: 1.4, restitution: 0.35, friction: 0.58 },
  { id: 'barrel_1', kind: 'barrel', position: [-1.45, 0.46, -3.5], rotation: [0, 0.4, 0], size: [0.28, 0.42, 0], baseDensity: 2.2, restitution: 0.28, friction: 0.62 },
  { id: 'crate_1', kind: 'crate', position: [-3.3, 0.39, -0.5], rotation: [0, 0, 0], size: [0.38, 0.38, 0.38], baseDensity: 1.8, restitution: 0.18, friction: 0.72 },
  { id: 'debris_1', kind: 'debris', position: [1.55, 0.22, -3.8], rotation: [0.2, 0.8, 0.1], size: [0.26, 0.19, 0.24], baseDensity: 3.4, restitution: 0.12, friction: 0.88 },
  { id: 'water_bottle_1', kind: 'water_bottle', position: [-0.75, 0.18, -1.95], rotation: [0, 0.3, 0], size: [0.065, 0.17, 0], baseDensity: 0.9, restitution: 0.35, friction: 0.48 },
  { id: 'water_jerrycan', kind: 'jerrycan', position: [1.15, 0.24, -1.4], rotation: [0, -0.4, 0], size: [0.16, 0.22, 0.11], baseDensity: 1.2, restitution: 0.25, friction: 0.6 },
  { id: 'glass_bottle_1', kind: 'glass_bottle', position: [0.55, 0.16, -2.0], rotation: [0, 0, 0], size: [0.055, 0.15, 0], baseDensity: 1.0, restitution: 0.2, friction: 0.42 },
  { id: 'glass_lamp_1', kind: 'glass_lamp', position: [-1.15, 0.23, -1.6], rotation: [0, 0, 0], size: [0.12, 0.22, 0.12], baseDensity: 0.8, restitution: 0.2, friction: 0.5 },
  { id: 'shack_monitor', kind: 'monitor', position: [5.95, 1.06, 5.5], rotation: [0, -1.5, 0], size: [0.22, 0.2, 0.2], baseDensity: 1.6, restitution: 0.15, friction: 0.65 },
  { id: 'gel_ball_1', kind: 'gel_ball', position: [-0.35, 0.14, -1.65], rotation: [0, 0, 0], size: [0.13, 0.13, 0.13], baseDensity: 0.7, restitution: 0.82, friction: 0.5 },
  { id: 'foam_block_1', kind: 'foam_block', position: [0.35, 0.16, -1.35], rotation: [0, 0.3, 0], size: [0.16, 0.14, 0.16], baseDensity: 0.35, restitution: 0.55, friction: 0.75 },
  { id: 'crush_can_1', kind: 'crush_can', position: [0.85, 0.1, -1.8], rotation: [0, 0.8, 0], size: [0.048, 0.085, 0], baseDensity: 0.6, restitution: 0.35, friction: 0.5 },
  { id: 'tactical_flashlight', kind: 'flashlight', position: [-0.6, 0.08, -1.15], rotation: [0, 0.2, Math.PI / 2], size: [0.04, 0.14, 0], baseDensity: 0.9, restitution: 0.2, friction: 0.6 },
  { id: 'fire_extinguisher', kind: 'extinguisher', position: [1.65, 0.29, -0.75], rotation: [0, 0, 0], size: [0.1, 0.28, 0], baseDensity: 1.9, restitution: 0.24, friction: 0.55 },
  { id: 'signal_flare', kind: 'flare', position: [0.05, 0.06, -1.15], rotation: [0, 0.5, Math.PI / 2], size: [0.032, 0.13, 0], baseDensity: 0.8, restitution: 0.2, friction: 0.65 },
  { id: 'old_radio', kind: 'radio', position: [5.95, 0.96, 4.45], rotation: [0, -1.3, 0], size: [0.08, 0.14, 0.05], baseDensity: 0.9, restitution: 0.2, friction: 0.65 },
];

// Module-scoped temp math objects (zero GC churn inside animation loop!)
const _up = new THREE.Vector3();
const _nozzle = new THREE.Vector3();
const _smokePos = new THREE.Vector3();
const _sparkPos = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _clamped = new THREE.Vector3();
const _dragVel = new THREE.Vector3();
const _finalVel = new THREE.Vector3();
const _mouthLocal = new THREE.Vector3();
const _mouthDir = new THREE.Vector3();
const _worldY = new THREE.Vector3(0, 1, 0);
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();

export async function createPhysicsWorld(
  staticColliders: StaticBoxColliderDef[],
  textures: ProceduralTextures,
  fx: FxSystemHandle,
  callbacks: {
    onImpact: (evt: CollisionImpactEvent) => void;
    onShatter: () => void;
    onFlareAlert: (pos: THREE.Vector3) => void;
    onDifficultyChange: (d: DifficultyId) => void;
  },
): Promise<PhysicsWorldHandle> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);

  const group = new THREE.Group();
  group.name = 'rapier_physics_props';
  const props: PhysicsProp[] = [];
  const hitMeshes: THREE.Mesh[] = [];
  const meshToProp = new Map<THREE.Object3D, PhysicsProp>();
  const handleToProp = new Map<number, PhysicsProp>();
  const handleToBody = new Map<number, RAPIER.RigidBody>();
  const handleToKind = new Map<number, PropKind | 'shard' | 'static'>();

  let difficulty: DifficultyId = 'realism';
  let lastImpactMs = 0;

  for (let i = 0; i < staticColliders.length; i++) {
    const c = staticColliders[i];
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.center[0], c.center[1], c.center[2]));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(c.halfExtents[0], c.halfExtents[1], c.halfExtents[2]).setFriction(0.7), body);
    handleToBody.set(col.handle, body);
    handleToKind.set(col.handle, 'static');
  }

  const shadowGeo = new THREE.CircleGeometry(0.42, 12);
  const shadowMat = new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.62, depthWrite: false });
  const shardGeo = new THREE.TetrahedronGeometry(0.045, 0);
  const emitterPool: PourEmitter[] = [];

  const isHeavyProp = (p: PhysicsProp) =>
    p.kind === 'barrel' || p.kind === 'crate' || p.kind === 'debris' || p.kind === 'battery' || p.kind === 'monitor';

  const makeProp = (def: PropDef): PhysicsProp => {
    const g = new THREE.Group();
    g.name = `prop_${def.id}`;
    const hit: THREE.Mesh[] = [];
    let spotLight: THREE.SpotLight | undefined;
    let spotCone: THREE.Mesh | undefined;
    let pointLight: THREE.PointLight | undefined;

    if (def.kind === 'barrel') {
      const mat = new THREE.MeshStandardMaterial({ map: textures.rustedMetal.map, normalMap: textures.rustedMetal.normalMap, roughnessMap: textures.rustedMetal.roughnessMap, color: '#8c493e', roughness: 0.56, metalness: 0.72 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 14), mat);
      m.castShadow = true; m.receiveShadow = true; g.add(m); hit.push(m);
      const lipMat = new THREE.MeshStandardMaterial({ color: '#1b2128', roughness: 0.4, metalness: 0.88 });
      for (const y of [-def.size[1], 0, def.size[1]]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(def.size[0] * 0.99, 0.016, 6, 16), lipMat);
        rim.rotation.x = Math.PI / 2; rim.position.y = y; g.add(rim);
      }
    } else if (def.kind === 'crate') {
      const mat = new THREE.MeshStandardMaterial({ map: textures.crateWood.map, normalMap: textures.crateWood.normalMap, roughnessMap: textures.crateWood.roughnessMap, roughness: 0.9, metalness: 0.08 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(def.size[0] * 2, def.size[1] * 2, def.size[2] * 2), mat);
      m.castShadow = true; m.receiveShadow = true; g.add(m); hit.push(m);
    } else if (def.kind === 'debris') {
      const mat = new THREE.MeshStandardMaterial({ map: textures.concreteWall.map, normalMap: textures.concreteWall.normalMap, roughness: 0.96 });
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), mat);
      m.castShadow = true; g.add(m); hit.push(m);
    } else if (def.kind === 'battery') {
      const mat = new THREE.MeshStandardMaterial({ color: '#202930', roughness: 0.34, metalness: 0.86, emissive: '#6caac4', emissiveIntensity: 0.72 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 12), mat);
      m.castShadow = true; g.add(m); hit.push(m);
      const ribMat = new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.3, metalness: 0.92 });
      for (const y of [-def.size[1] + 0.04, -0.1, 0.1, def.size[1] - 0.04]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(def.size[0] * 1.12, def.size[0] * 1.12, 0.06, 12), ribMat);
        cap.position.y = y; g.add(cap);
      }
    } else if (def.kind === 'water_bottle') {
      const mat = new THREE.MeshStandardMaterial({ color: '#a8cbe0', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.62 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.065, 0.28, 10), mat);
      g.add(m); hit.push(m);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.055, 0.07, 8), mat);
      neck.position.y = 0.175; g.add(neck);
    } else if (def.kind === 'jerrycan') {
      const mat = new THREE.MeshStandardMaterial({ color: '#344c59', roughness: 0.52, metalness: 0.25 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.22), mat);
      m.castShadow = true; g.add(m); hit.push(m);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.08, 8), new THREE.MeshStandardMaterial({ color: '#1b2126' }));
      spout.position.set(0.08, 0.23, 0); g.add(spout);
    } else if (def.kind === 'glass_bottle') {
      const mat = new THREE.MeshStandardMaterial({ color: '#7da882', roughness: 0.09, metalness: 0.1, transparent: true, opacity: 0.72 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.22, 10), mat);
      g.add(m); hit.push(m);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.048, 0.1, 8), mat);
      neck.position.y = 0.16; g.add(neck);
    } else if (def.kind === 'glass_lamp') {
      const mat = new THREE.MeshStandardMaterial({ color: '#d9c8ae', roughness: 0.2, emissive: '#e8c18a', emissiveIntensity: 0.85 });
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.34, 10), mat);
      g.add(m); hit.push(m);
    } else if (def.kind === 'monitor') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.36), new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.5, metalness: 0.35 }));
      body.castShadow = true; g.add(body); hit.push(body);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.24), new THREE.MeshBasicMaterial({ color: '#7ea4b5' }));
      screen.position.z = 0.185; g.add(screen);
    } else if (def.kind === 'gel_ball') {
      const mat = new THREE.MeshStandardMaterial({ color: '#6ec4cc', roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.84, emissive: '#3f7a8a', emissiveIntensity: 0.35 });
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), mat);
      m.castShadow = true; g.add(m); hit.push(m);
    } else if (def.kind === 'foam_block') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.32), new THREE.MeshStandardMaterial({ color: '#9c8b5e', roughness: 0.96 }));
      m.castShadow = true; g.add(m); hit.push(m);
    } else if (def.kind === 'crush_can') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.16, 12), new THREE.MeshStandardMaterial({ color: '#9aa4ad', roughness: 0.32, metalness: 0.88 }));
      g.add(m); hit.push(m);
    } else if (def.kind === 'flashlight') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.26, 10), new THREE.MeshStandardMaterial({ color: '#24292e', roughness: 0.4, metalness: 0.85 }));
      m.castShadow = true; g.add(m); hit.push(m);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.033, 10), new THREE.MeshBasicMaterial({ color: '#eef4ff' }));
      lens.rotation.x = -Math.PI / 2; lens.position.y = 0.132; g.add(lens);
      spotLight = new THREE.SpotLight('#e8f1ff', 0, 28, Math.PI * 0.2, 0.48, 1.3);
      spotLight.position.set(0, 0.15, 0);
      spotLight.castShadow = false;
      spotLight.shadow.mapSize.set(512, 512);
      const sTarget = new THREE.Object3D();
      sTarget.position.set(0, 5.0, 0);
      g.add(sTarget);
      spotLight.target = sTarget;
      g.add(spotLight);
      spotCone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 1.5, 6.2, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: '#dce9f7', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      spotCone.position.y = 3.2; spotCone.visible = false; g.add(spotCone);
    } else if (def.kind === 'extinguisher') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#8f2924', roughness: 0.4, metalness: 0.55 }));
      m.castShadow = true; g.add(m); hit.push(m);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.12, 8), new THREE.MeshStandardMaterial({ color: '#1b2026' }));
      nozzle.rotation.z = Math.PI / 2; nozzle.position.set(0.09, 0.25, 0); g.add(nozzle);
    } else if (def.kind === 'flare') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.26, 10), new THREE.MeshStandardMaterial({ color: '#9e2620', roughness: 0.55 }));
      g.add(m); hit.push(m);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff5240' }));
      tip.position.y = 0.14; g.add(tip);
      pointLight = new THREE.PointLight('#ff3b30', 0, 14, 1.5);
      pointLight.position.y = 0.18; g.add(pointLight);
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.08), new THREE.MeshStandardMaterial({ color: '#2b3136', roughness: 0.72 }));
      g.add(m); hit.push(m);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.24, 6), new THREE.MeshStandardMaterial({ color: '#1a1e24' }));
      ant.position.set(0.04, 0.22, 0); g.add(ant);
    }

    _tmpEuler.set(def.rotation[0], def.rotation[1], def.rotation[2]);
    _tmpQuat.setFromEuler(_tmpEuler);
    g.position.set(def.position[0], def.position[1], def.position[2]);
    g.quaternion.copy(_tmpQuat);
    group.add(g);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(def.position[0], def.position[1], def.position[2])
        .setRotation({ x: _tmpQuat.x, y: _tmpQuat.y, z: _tmpQuat.z, w: _tmpQuat.w })
        .setLinearDamping(0.08)
        .setAngularDamping(0.14)
        .setCanSleep(true),
    );

    const isCyl =
      def.kind === 'barrel' || def.kind === 'battery' || def.kind === 'water_bottle' ||
      def.kind === 'glass_bottle' || def.kind === 'crush_can' || def.kind === 'flashlight' ||
      def.kind === 'extinguisher' || def.kind === 'flare';

    const colDesc = isCyl
      ? RAPIER.ColliderDesc.cylinder(def.size[1], def.size[0])
      : def.kind === 'gel_ball'
        ? RAPIER.ColliderDesc.ball(def.size[0])
        : RAPIER.ColliderDesc.cuboid(def.size[0], def.size[1], def.size[2]);

    colDesc
      .setDensity(def.baseDensity * DIFFICULTIES[difficulty].massMultiplier)
      .setRestitution(def.restitution)
      .setFriction(def.friction)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = world.createCollider(colDesc, body);

    const heavy = def.kind === 'barrel' || def.kind === 'crate' || def.kind === 'debris' || def.kind === 'battery' || def.kind === 'monitor';
    let shadowDecal: THREE.Mesh | undefined;
    if (heavy) {
      shadowDecal = new THREE.Mesh(shadowGeo, shadowMat);
      shadowDecal.rotation.x = -Math.PI / 2;
      shadowDecal.position.set(def.position[0], 0.013, def.position[2]);
      const sc = def.kind === 'crate' ? 1.45 : def.kind === 'barrel' ? 1.1 : 0.85;
      shadowDecal.scale.set(sc, sc, 1);
      group.add(shadowDecal);
    }

    const prop: PhysicsProp = {
      id: def.id, kind: def.kind, mesh: g, hitMeshes: hit, shadowDecal, body, collider, initial: def,
      grabbedBy: null, squeeze: 0, bounceSpring: 0, broken: false, shards: [],
      gadgetActive: false, spotLight, spotCone, pointLight, lastVel: new THREE.Vector3(),
    };
    props.push(prop);
    for (let i = 0; i < hit.length; i++) hitMeshes.push(hit[i]);
    meshToProp.set(g, prop);
    handleToProp.set(collider.handle, prop);
    handleToBody.set(collider.handle, body);
    handleToKind.set(collider.handle, def.kind);
    return prop;
  };

  for (let i = 0; i < INITIAL_DEFS.length; i++) makeProp(INITIAL_DEFS[i]);

  const shatterProp = (p: PhysicsProp, impactSpeed: number) => {
    p.broken = true;
    p.mesh.visible = false;
    if (p.shadowDecal) p.shadowDecal.visible = false;
    p.collider.setSensor(true);
    p.body.sleep();
    const pos = p.body.translation();
    const shardMat = new THREE.MeshStandardMaterial({
      color: p.kind === 'glass_bottle' ? '#7da882' : p.kind === 'glass_lamp' ? '#ebd6a7' : '#6c8594',
      roughness: 0.14,
      metalness: 0.25,
      transparent: true,
      opacity: 0.78,
    });
    for (let i = 0; i < 6; i++) {
      const sm = new THREE.Mesh(shardGeo, shardMat);
      const ox = (Math.random() - 0.5) * 0.14;
      const oy = (Math.random() - 0.5) * 0.18;
      const oz = (Math.random() - 0.5) * 0.14;
      sm.position.set(pos.x + ox, pos.y + oy, pos.z + oz);
      group.add(sm);
      const sb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pos.x + ox, pos.y + oy, pos.z + oz)
          .setLinvel((Math.random() - 0.5) * impactSpeed * 0.7, Math.random() * 2.2 + 0.8, (Math.random() - 0.5) * impactSpeed * 0.7)
          .setCanSleep(true),
      );
      const sc = world.createCollider(RAPIER.ColliderDesc.ball(0.032).setDensity(1.5).setRestitution(0.28).setFriction(0.6), sb);
      p.shards.push({ mesh: sm, body: sb, collider: sc });
      handleToBody.set(sc.handle, sb);
      handleToKind.set(sc.handle, 'shard');
    }
    callbacks.onShatter();
  };

  const setPropGadgetActive = (p: PhysicsProp, active: boolean) => {
    p.gadgetActive = active;
    if (p.kind === 'flare' && active) callbacks.onFlareAlert(p.mesh.position);
  };

  const getWaterEmitters = (): PourEmitter[] => {
    emitterPool.length = 0;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.broken || (p.kind !== 'water_bottle' && p.kind !== 'jerrycan')) continue;
      _up.copy(_worldY).applyQuaternion(p.mesh.quaternion);
      const tilt = THREE.MathUtils.clamp((0.68 - _up.y) / 1.15, 0, 1);
      if (tilt > 0.14) {
        _mouthLocal.set(p.kind === 'jerrycan' ? 0.08 : 0, p.kind === 'jerrycan' ? 0.24 : 0.2, 0).applyQuaternion(p.mesh.quaternion).add(p.mesh.position);
        _mouthDir.copy(_up).normalize();
        emitterPool.push({ mouthWorldPos: _mouthLocal.clone(), mouthWorldDir: _mouthDir.clone(), tiltStrength: tilt });
      }
    }
    return emitterPool;
  };

  const resetAllProps = () => {
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      for (const s of p.shards) {
        group.remove(s.mesh);
        world.removeRigidBody(s.body);
      }
      p.shards.length = 0;
      p.broken = false;
      p.mesh.visible = true;
      if (p.shadowDecal) p.shadowDecal.visible = true;
      p.collider.setSensor(false);
      p.gadgetActive = false;
      if (p.spotLight) { p.spotLight.intensity = 0; p.spotLight.castShadow = false; }
      if (p.spotCone) p.spotCone.visible = false;
      if (p.pointLight) p.pointLight.intensity = 0;
      _tmpEuler.set(p.initial.rotation[0], p.initial.rotation[1], p.initial.rotation[2]);
      _tmpQuat.setFromEuler(_tmpEuler);
      p.body.setTranslation({ x: p.initial.position[0], y: p.initial.position[1], z: p.initial.position[2] }, true);
      p.body.setRotation({ x: _tmpQuat.x, y: _tmpQuat.y, z: _tmpQuat.z, w: _tmpQuat.w }, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      p.body.sleep();
    }
  };

  const spawnDynamicProp = (kind: PropKind, pos: THREE.Vector3): PhysicsProp => {
    const def = INITIAL_DEFS.find((d) => d.kind === kind) ?? INITIAL_DEFS[4];
    const np = makeProp({
      ...def,
      id: `spawned_${kind}_${Date.now()}_${Math.floor(Math.random() * 99)}`,
      position: [pos.x, pos.y, pos.z],
      rotation: [0, Math.random() * Math.PI, 0],
      spawned: true,
    });
    np.body.wakeUp();
    return np;
  };

  const clearSpawnedProps = () => {
    for (let i = props.length - 1; i >= 0; i--) {
      const p = props[i];
      if (!p.initial.spawned) continue;
      for (const s of p.shards) { group.remove(s.mesh); world.removeRigidBody(s.body); }
      for (const hm of p.hitMeshes) {
        const hi = hitMeshes.indexOf(hm);
        if (hi >= 0) hitMeshes.splice(hi, 1);
      }
      if (p.shadowDecal) group.remove(p.shadowDecal);
      group.remove(p.mesh);
      meshToProp.delete(p.mesh);
      handleToProp.delete(p.collider.handle);
      handleToBody.delete(p.collider.handle);
      handleToKind.delete(p.collider.handle);
      world.removeRigidBody(p.body);
      props.splice(i, 1);
    }
  };

  const update = (delta: number, elapsed: number, sampleFloorY: (x: number, z: number) => number, ufoBeam?: UfoBeamState) => {
    const dt = Math.min(delta, 0.042);
    const bActive = Boolean(ufoBeam?.active);
    const bx = ufoBeam?.x ?? 0;
    const bz = ufoBeam?.z ?? 0;
    const bRadSq = (ufoBeam?.radius ?? 0) ** 2;

    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.broken) continue;

      if (p.kind === 'flashlight' && p.spotLight && p.spotCone) {
        p.spotLight.intensity = p.gadgetActive ? 36 : 0;
        p.spotLight.castShadow = p.gadgetActive;
        p.spotCone.visible = p.gadgetActive;
      }
      if (p.kind === 'flare' && p.pointLight) {
        p.pointLight.intensity = p.gadgetActive ? 15 + Math.sin(elapsed * 26) * 4.5 : 0;
        if (p.gadgetActive && Math.random() < 0.45) {
          _smokePos.set(p.mesh.position.x, p.mesh.position.y + 0.14, p.mesh.position.z);
          fx.emitFlareSmoke(_smokePos);
        }
      }
      if (p.kind === 'extinguisher' && p.gadgetActive) {
        _up.set(1, 0, 0).applyQuaternion(p.mesh.quaternion).normalize();
        _nozzle.copy(p.mesh.position).addScaledVector(_up, 0.14);
        _nozzle.y += 0.22;
        fx.emitFoamJet(_nozzle, _up);
        if (!p.grabbedBy) {
          p.body.applyImpulse({ x: -_up.x * dt * 12, y: -_up.y * dt * 5 + dt * 2.1, z: -_up.z * dt * 12 }, true);
          p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * 0.08, y: dt * 1.1, z: (Math.random() - 0.5) * 0.08 }, true);
          p.body.wakeUp();
        }
      }

      if (bActive && !p.grabbedBy && p.mesh.position.y < 12) {
        const dx = p.mesh.position.x - bx;
        const dz = p.mesh.position.z - bz;
        if (dx * dx + dz * dz < bRadSq) {
          const mass = Math.max(0.5, p.body.mass());
          p.body.applyImpulse({ x: 0, y: mass * 11.4 * dt, z: 0 }, true);
          p.body.wakeUp();
        }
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

      if (relSpeed > 3.1) {
        if (pA && !pA.broken && (pA.kind === 'glass_bottle' || pA.kind === 'glass_lamp' || pA.kind === 'monitor')) shatterProp(pA, relSpeed);
        if (pB && !pB.broken && (pB.kind === 'glass_bottle' || pB.kind === 'glass_lamp' || pB.kind === 'monitor')) shatterProp(pB, relSpeed);
      }
      if (relSpeed > 2.6) {
        const kA = handleToKind.get(h1);
        const kB = handleToKind.get(h2);
        if ((kA && METAL_KINDS.has(kA)) || (kB && METAL_KINDS.has(kB))) {
          const t = b1.translation();
          _sparkPos.set(t.x, t.y, t.z);
          fx.emitSparks(_sparkPos, 10);
        }
      }
      if (nowMs - lastImpactMs > 55 && relSpeed > 0.9) {
        lastImpactMs = nowMs;
        const t = b1.translation();
        callbacks.onImpact({
          kindA: handleToKind.get(h1) ?? 'static',
          kindB: handleToKind.get(h2) ?? 'static',
          speed: relSpeed, x: t.x, y: t.y, z: t.z,
        });
      }
    });

    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p.grabbedBy && !p.broken) {
        if (!p.body.isSleeping()) {
          const t = p.body.translation();
          const r = p.body.rotation();
          p.mesh.position.set(t.x, t.y, t.z);
          p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
          const lv = p.body.linvel();
          p.lastVel.set(lv.x, lv.y, lv.z);
          if (t.y < -40) {
            p.body.setTranslation({ x: p.initial.position[0], y: p.initial.position[1] + 0.5, z: p.initial.position[2] }, true);
            p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          }
          if (p.shadowDecal) {
            const fy = sampleFloorY(t.x, t.z);
            const h = Math.max(0, t.y - fy);
            p.shadowDecal.position.set(t.x, fy + 0.013, t.z);
            p.shadowDecal.visible = h < 3.5;
          }
        }
      }
      if (p.broken) {
        for (let j = 0; j < p.shards.length; j++) {
          const s = p.shards[j];
          if (s.body.isSleeping()) continue;
          const st = s.body.translation();
          const sr = s.body.rotation();
          s.mesh.position.set(st.x, st.y, st.z);
          s.mesh.quaternion.set(sr.x, sr.y, sr.z, sr.w);
        }
      }
      if (p.kind === 'gel_ball' || p.kind === 'foam_block' || p.kind === 'crush_can') {
        p.bounceSpring *= 0.86;
        const sq = p.squeeze * 0.42 + p.bounceSpring * 0.25;
        const squashY = Math.max(0.45, 1 - sq);
        const expandXZ = 1 / Math.sqrt(squashY);
        p.mesh.scale.set(expandXZ, squashY, expandXZ);
      }
    }
  };

  return {
    group, props, hitMeshes,
    getDifficulty: () => difficulty,
    setDifficulty: (id) => {
      difficulty = id;
      for (const p of props) p.collider.setDensity(p.initial.baseDensity * DIFFICULTIES[id].massMultiplier);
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
      for (let i = 0; i < props.length; i++) {
        const p = props[i];
        if (p.broken) continue;
        const dSq = p.mesh.position.distanceToSquared(worldPos);
        if (dSq < bestSq) { bestSq = dSq; best = p; }
      }
      return best;
    },
    isHeavyProp,
    grabProp: (p, handId) => {
      p.grabbedBy = handId;
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      p.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      p.body.wakeUp();
    },
    moveGrabbedProp: (p, targetPos, targetQuat, twoHanded = false) => {
      _prevPos.copy(p.mesh.position);
      _clamped.copy(targetPos);
      if (_clamped.y < 0.08) _clamped.y = 0.08;
      const heavy = isHeavyProp(p);
      const followRate = heavy ? (twoHanded ? 0.72 : 0.16) : 0.92;
      p.mesh.position.lerp(_clamped, followRate);
      if (heavy && !twoHanded) p.mesh.position.y = Math.max(0.08, p.mesh.position.y - 0.008);
      p.body.setTranslation({ x: p.mesh.position.x, y: p.mesh.position.y, z: p.mesh.position.z }, true);
      if (targetQuat) {
        p.mesh.quaternion.slerp(targetQuat, followRate);
        p.body.setRotation({ x: p.mesh.quaternion.x, y: p.mesh.quaternion.y, z: p.mesh.quaternion.z, w: p.mesh.quaternion.w }, true);
      }
      _dragVel.subVectors(p.mesh.position, _prevPos).multiplyScalar(18);
      p.lastVel.lerp(_dragVel, 0.35);
    },
    setPropSqueeze: (p, val) => { p.squeeze = THREE.MathUtils.clamp(val, 0, 1); },
    setPropGadgetActive,
    togglePropGadget: (p) => { setPropGadgetActive(p, !p.gadgetActive); return p.gadgetActive; },
    releaseProp: (p, throwVel) => {
      p.grabbedBy = null;
      p.squeeze = 0;
      const cfg = DIFFICULTIES[difficulty];
      const scale = THREE.MathUtils.clamp((1 / cfg.massMultiplier) * cfg.throwBoost, 0.5, 1.8);
      _finalVel.copy(throwVel).multiplyScalar(scale);
      if (_finalVel.length() > 16) _finalVel.setLength(16);
      if (p.kind === 'flare' && _finalVel.length() > 1.2) setPropGadgetActive(p, true);
      p.lastVel.copy(_finalVel);
      p.body.setLinvel({ x: _finalVel.x, y: _finalVel.y, z: _finalVel.z }, true);
      p.body.wakeUp();
    },
    shovePropAt: (p, impulse) => {
      p.body.applyImpulse({ x: impulse.x, y: impulse.y, z: impulse.z }, true);
      p.body.wakeUp();
    },
    spawnDynamicProp, clearSpawnedProps, resetAllProps, getWaterEmitters, update,
    dispose: () => {
      eventQueue.free();
      world.free();
      shadowGeo.dispose(); shadowMat.dispose(); shardGeo.dispose();
    },
  };
}
