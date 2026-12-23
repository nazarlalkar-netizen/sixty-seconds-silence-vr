import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
  launchPropToward: (prop: PhysicsProp, targetPos: THREE.Vector3) => void;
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
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.62, depthWrite: false });
  const shadowInstanced = new THREE.InstancedMesh(shadowGeo, shadowMat, 32);
  shadowInstanced.count = 0;
  shadowInstanced.frustumCulled = false;
  group.add(shadowInstanced);
  const _shadowDummy = new THREE.Object3D();
  let shadowDirty = true;
  const shardGeo = new THREE.TetrahedronGeometry(0.045, 0);
  const emitterPool: PourEmitter[] = [];

  const isHeavyProp = (p: PhysicsProp) =>
    p.kind === 'barrel' || p.kind === 'crate' || p.kind === 'debris' || p.kind === 'battery' || p.kind === 'monitor';

  const propSolidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54, metalness: 0.34 });
  const propGlassMat = new THREE.MeshPhysicalMaterial({ color: '#a8cbe0', roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.58, clearcoat: 1.0 });
  const propGreenGlassMat = new THREE.MeshPhysicalMaterial({ color: '#6b9472', roughness: 0.09, metalness: 0.08, transparent: true, opacity: 0.68, clearcoat: 1.0 });

  // Merge multiple colored sub-parts into ONE draw call per prop!
  const bakeColoredPart = (
    geo: THREE.BufferGeometry,
    hex: string,
    tx = 0,
    ty = 0,
    tz = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.BufferGeometry => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (rx || ry || rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
      g.applyMatrix4(m);
    }
    if (tx || ty || tz) g.translate(tx, ty, tz);
    const c = new THREE.Color(hex);
    const count = g.attributes.position.count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  };

  const makeProp = (def: PropDef): PhysicsProp => {
    const g = new THREE.Group();
    g.name = `prop_${def.id}`;
    const hit: THREE.Mesh[] = [];
    let spotLight: THREE.SpotLight | undefined;
    let spotCone: THREE.Mesh | undefined;
    let pointLight: THREE.PointLight | undefined;

    const solidParts: THREE.BufferGeometry[] = [];

    if (def.kind === 'barrel') {
      // Realistic olive-drab & rusted 200L industrial drum with rolled ribs + bung caps
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(def.size[0], def.size[0], def.size[1] * 2, 14), '#3b4a3f'));
      for (const y of [-def.size[1] + 0.02, -0.14, 0.14, def.size[1] - 0.02]) {
        solidParts.push(bakeColoredPart(new THREE.TorusGeometry(def.size[0] * 1.01, 0.018, 5, 14), '#272c2a', 0, y, 0, Math.PI / 2));
      }
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.032, 0.032, 0.035, 8), '#7a4b32', 0.13, def.size[1] + 0.01, 0.06));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), '#1c1f22', -0.14, def.size[1] + 0.01, -0.05));
    } else if (def.kind === 'crate') {
      // Tactical steel-framed supply crate with reinforced corner brackets & side handles
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(def.size[0] * 2, def.size[1] * 2, def.size[2] * 2), '#4e4133'));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(def.size[0] * 2.04, 0.06, def.size[2] * 2.04), '#24292e', 0, def.size[1] - 0.04, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(def.size[0] * 2.04, 0.06, def.size[2] * 2.04), '#24292e', 0, -def.size[1] + 0.04, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.14, 0.08, 0.04), '#808890', 0, 0.16, def.size[2] + 0.015));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.14, 0.08, 0.04), '#808890', 0, 0.16, -def.size[2] - 0.015));
    } else if (def.kind === 'debris') {
      solidParts.push(bakeColoredPart(new THREE.DodecahedronGeometry(0.24, 0), '#3d4147'));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.32, 0.12, 0.18), '#32363c', 0.08, -0.04, 0.04, 0.2, 0.4, 0.1));
    } else if (def.kind === 'battery') {
      // Heavy industrial portable power case (pelican-style case with carry handle + muted LED strip)
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.28, 0.44, 0.22), '#2b333a', 0, -0.04, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.31, 0.06, 0.25), '#171b20', 0, 0.16, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.31, 0.06, 0.25), '#171b20', 0, -0.24, 0));
      // Top carry handle
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.18, 0.032, 0.04), '#171b20', 0, 0.26, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.03, 0.08, 0.035), '#5b6670', -0.08, 0.22, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.03, 0.08, 0.035), '#5b6670', 0.08, 0.22, 0));
      // Muted teal charge indicator bar baked into merged prop geometry
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.16, 0.025, 0.02), '#63b4cc', 0, 0.06, 0.112));
    } else if (def.kind === 'water_bottle') {
      const prof = [
        new THREE.Vector2(0, -0.15), new THREE.Vector2(0.056, -0.15),
        new THREE.Vector2(0.06, -0.04), new THREE.Vector2(0.056, 0.06),
        new THREE.Vector2(0.025, 0.13), new THREE.Vector2(0.025, 0.17),
      ];
      const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 10), propGlassMat);
      g.add(b); hit.push(b);
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.027, 0.027, 0.032, 8), '#265c8a', 0, 0.175, 0));
    } else if (def.kind === 'jerrycan') {
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.3, 0.38, 0.2), '#2a4a5e', 0, -0.02, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.16, 0.04, 0.05), '#172834', -0.04, 0.2, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.028, 0.032, 0.09, 8), '#1c2026', 0.08, 0.21, 0, 0, 0, -0.25));
    } else if (def.kind === 'glass_bottle') {
      const prof = [
        new THREE.Vector2(0, -0.14), new THREE.Vector2(0.05, -0.14),
        new THREE.Vector2(0.052, 0.01), new THREE.Vector2(0.02, 0.11),
        new THREE.Vector2(0.02, 0.165),
      ];
      const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 10), propGreenGlassMat);
      g.add(b); hit.push(b);
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.022, 0.022, 0.025, 8), '#c8b16a', 0, 0.17, 0));
    } else if (def.kind === 'glass_lamp') {
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.11, 0.12, 0.07, 10), '#1f252c', 0, -0.13, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.1, 0.11, 0.05, 10), '#1f252c', 0, 0.13, 0));
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.22, 10), new THREE.MeshStandardMaterial({ color: '#c4b18e', roughness: 0.25, emissive: '#e8b978', emissiveIntensity: 0.65 }));
      g.add(bulb); hit.push(bulb);
    } else if (def.kind === 'monitor') {
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.42, 0.34, 0.34), '#2a2f36'));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.38, 0.26, 0.04), '#171b20', 0, 0, 0.16));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.32, 0.2, 0.008), '#587888', 0, 0, 0.184));
    } else if (def.kind === 'gel_ball') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: '#5497a6', roughness: 0.18, metalness: 0.08, transparent: true, opacity: 0.85 }));
      g.add(m); hit.push(m);
    } else if (def.kind === 'foam_block') {
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.32, 0.26, 0.32), '#8c7e58'));
    } else if (def.kind === 'crush_can') {
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.044, 0.044, 0.15, 10), '#8f99a3'));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.042, 0.044, 0.015, 10), '#2d3238', 0, 0.08, 0));
    } else if (def.kind === 'flashlight') {
      // Knurled tactical flashlight with flared reflector head, tail cap, and side button
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 10), '#1f242b', 0, -0.02, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.042, 0.027, 0.075, 10), '#282f38', 0, 0.115, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.028, 0.026, 0.032, 8), '#4a525c', 0, -0.125, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.016, 0.028, 0.012), '#963028', 0, 0.04, 0.026));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.034, 0.034, 0.008, 10), '#dce6f2', 0, 0.152, 0));
      spotLight = new THREE.SpotLight('#e8f1ff', 0, 28, Math.PI * 0.2, 0.48, 1.3);
      spotLight.position.set(0, 0.17, 0);
      spotLight.castShadow = false;
      const sTarget = new THREE.Object3D();
      sTarget.position.set(0, 5.0, 0);
      g.add(sTarget);
      spotLight.target = sTarget;
      g.add(spotLight);
      spotCone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 1.3, 5.8, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: '#dce9f7', transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      spotCone.position.y = 3.05; spotCone.visible = false; g.add(spotCone);
    } else if (def.kind === 'extinguisher') {
      // Detailed CO2 fire extinguisher: crimson tank, dome collar, squeeze handle, pressure gauge, hose + flared nozzle
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.092, 0.092, 0.44, 12), '#8c2320', 0, -0.02, 0));
      solidParts.push(bakeColoredPart(new THREE.SphereGeometry(0.092, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#8c2320', 0, 0.2, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.028, 0.034, 0.055, 8), '#23282e', 0, 0.285, 0));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.11, 0.018, 0.024), '#171b20', -0.04, 0.32, 0, 0, 0, -0.18));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.08, 0.024, 0.022), '#c8cfd6', 0.04, 0.295, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.014, 0.026, 0.16, 8), '#181c20', 0.12, 0.24, 0, 0, 0, -1.25));
    } else if (def.kind === 'flare') {
      // Rugged ribbed road flare with striker cap
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.028, 0.028, 0.24, 10), '#942822'));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.031, 0.031, 0.045, 10), '#1f2328', 0, -0.11, 0));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), '#2b3036', 0, 0.115, 0));
      solidParts.push(bakeColoredPart(new THREE.SphereGeometry(0.028, 8, 6), '#ff5240', 0, 0.14, 0));
      pointLight = new THREE.PointLight('#ff3b30', 0, 14, 1.5);
      pointLight.position.y = 0.18; g.add(pointLight);
    } else {
      // Tactical walkie-talkie with speaker grille, side PTT, and rubber whip antenna
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.11, 0.2, 0.055), '#262c32'));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.075, 0.045, 0.01), '#5c786e', 0, 0.04, 0.028));
      solidParts.push(bakeColoredPart(new THREE.BoxGeometry(0.078, 0.06, 0.01), '#171b20', 0, -0.04, 0.028));
      solidParts.push(bakeColoredPart(new THREE.CylinderGeometry(0.006, 0.009, 0.22, 6), '#171a1f', 0.035, 0.2, 0));
    }

    if (solidParts.length > 0) {
      const merged = mergeGeometries(solidParts, false);
      for (const sp of solidParts) sp.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, propSolidMat);
        mesh.receiveShadow = true;
        mesh.castShadow = false; // Crisp contact shadows keep Quest 3 under 70 draw calls!
        g.add(mesh);
        hit.push(mesh);
      }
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
    if (heavy) shadowDirty = true;

    const prop: PhysicsProp = {
      id: def.id, kind: def.kind, mesh: g, hitMeshes: hit, body, collider, initial: def,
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
    shadowDirty = true;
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
      shadowDirty = true;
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
      shadowDirty = true;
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
        p.spotLight.castShadow = false;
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
          if (isHeavyProp(p)) shadowDirty = true;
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

    if (shadowDirty) {
      shadowDirty = false;
      let count = 0;
      for (let i = 0; i < props.length && count < 32; i++) {
        const p = props[i];
        if (p.broken || !isHeavyProp(p)) continue;
        const tx = p.mesh.position.x;
        const ty = p.mesh.position.y;
        const tz = p.mesh.position.z;
        const fy = sampleFloorY(tx, tz);
        const h = Math.max(0, ty - fy);
        if (h >= 3.5) continue;
        const sc = p.kind === 'crate' ? 1.45 : p.kind === 'barrel' ? 1.1 : 0.85;
        _shadowDummy.position.set(tx, fy + 0.013, tz);
        _shadowDummy.rotation.set(0, 0, 0);
        _shadowDummy.scale.set(sc, 1, sc);
        _shadowDummy.updateMatrix();
        shadowInstanced.setMatrixAt(count++, _shadowDummy.matrix);
      }
      shadowInstanced.count = count;
      shadowInstanced.instanceMatrix.needsUpdate = true;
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
    launchPropToward: (p, targetPos) => {
      if (p.broken) return;
      p.grabbedBy = null;
      const t = p.body.translation();
      const dx = targetPos.x - t.x;
      const dy = targetPos.y - t.y + 0.14;
      const dz = targetPos.z - t.z;
      const peakLift = Math.max(0.45, dy + 0.42);
      const g = Math.abs(GRAVITY_Y);
      const vy = Math.sqrt(2 * g * peakLift);
      const tUp = vy / g;
      const tDown = Math.sqrt(Math.max(0.05, 2 * Math.max(0.08, peakLift - dy)) / g);
      const totalT = Math.max(0.32, Math.min(0.9, tUp + tDown));
      const vx = THREE.MathUtils.clamp(dx / totalT, -10, 10);
      const vz = THREE.MathUtils.clamp(dz / totalT, -10, 10);
      p.body.setLinvel({ x: vx, y: vy, z: vz }, true);
      p.body.setAngvel({ x: (Math.random() - 0.5) * 4, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 4 }, true);
      p.body.wakeUp();
    },
    spawnDynamicProp, clearSpawnedProps, resetAllProps, getWaterEmitters, update,
    dispose: () => {
      eventQueue.free();
      world.free();
      propSolidMat.dispose(); propGlassMat.dispose(); propGreenGlassMat.dispose();
      shadowGeo.dispose(); shadowMat.dispose(); shardGeo.dispose();
    },
  };
}
