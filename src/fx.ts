import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { ChronoDomeState, TimeMode } from './types';

interface Puff {
  active: boolean;
  isSmoke: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

export interface FxSystemHandle {
  group: THREE.Group;
  emitFoamJet: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
  emitFlareSmoke: (origin: THREE.Vector3) => void;
  clear: () => void;
  update: (delta: number, timeMode: TimeMode, chronoDomes: ChronoDomeState[]) => void;
  dispose: () => void;
}

const MAX_PUFFS = 110;

function getScale(pos: THREE.Vector3, timeMode: TimeMode, domes: ChronoDomeState[]): number {
  if (timeMode === 'frozen') return 0;
  if (timeMode === 'rewinding') return -1.5;
  for (const d of domes) {
    const dx = pos.x - d.x;
    const dy = pos.y - d.y;
    const dz = pos.z - d.z;
    if (dx * dx + dy * dy + dz * dz < d.radius * d.radius) return 0.1;
  }
  return 1;
}

export function createFxSystem(textures: ProceduralTextures): FxSystemHandle {
  const group = new THREE.Group();
  group.name = 'gadget_fx_particles';

  // Single InstancedMesh for both CO2 extinguisher foam and red flare smoke using instanceColor!
  const geo = new THREE.PlaneGeometry(0.45, 0.45);
  const mat = new THREE.MeshBasicMaterial({
    map: textures.smokePuff,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_PUFFS);
  mesh.frustumCulled = false;
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  group.add(mesh);

  const puffs: Puff[] = Array.from({ length: MAX_PUFFS }, () => ({
    active: false,
    isSmoke: false,
    pos: new THREE.Vector3(0, -100, 0),
    vel: new THREE.Vector3(),
    age: 0,
    life: 1,
    size: 0.5,
  }));
  let cursor = 0;

  const foamColor = new THREE.Color('#dbe6ee');
  const flareSmokeColor = new THREE.Color('#cc524b');
  const dummy = new THREE.Object3D();

  const emitFoamJet = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    for (let k = 0; k < 2; k++) {
      const p = puffs[cursor];
      cursor = (cursor + 1) % MAX_PUFFS;
      p.active = true;
      p.isSmoke = false;
      p.pos.copy(origin);
      p.vel.copy(dir).normalize().multiplyScalar(8.5 + Math.random() * 3.5);
      p.vel.x += (Math.random() - 0.5) * 1.4;
      p.vel.y += (Math.random() - 0.5) * 1.4;
      p.vel.z += (Math.random() - 0.5) * 1.4;
      p.age = 0;
      p.life = 0.45 + Math.random() * 0.35;
      p.size = 0.35 + Math.random() * 0.25;
      mesh.setColorAt(cursor === 0 ? MAX_PUFFS - 1 : cursor - 1, foamColor);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const emitFlareSmoke = (origin: THREE.Vector3) => {
    const p = puffs[cursor];
    const idx = cursor;
    cursor = (cursor + 1) % MAX_PUFFS;
    p.active = true;
    p.isSmoke = true;
    p.pos.copy(origin);
    p.vel.set((Math.random() - 0.5) * 0.8 + 0.55, 1.35 + Math.random() * 0.7, (Math.random() - 0.5) * 0.8);
    p.age = 0;
    p.life = 1.6 + Math.random() * 0.8;
    p.size = 0.45 + Math.random() * 0.3;
    mesh.setColorAt(idx, flareSmokeColor);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const clear = () => {
    for (const p of puffs) {
      p.active = false;
      p.pos.set(0, -100, 0);
    }
  };

  const update = (delta: number, timeMode: TimeMode, chronoDomes: ChronoDomeState[]) => {
    const clampedDt = Math.min(delta, 0.05);
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffs[i];
      if (!p.active) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const scale = getScale(p.pos, timeMode, chronoDomes);
      const dt = clampedDt * scale;
      if (dt !== 0) {
        p.age += dt;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(1 - Math.min(0.4, Math.abs(dt) * (p.isSmoke ? 0.6 : 2.2)));
        if (p.age > p.life || p.age < 0) p.active = false;
      }

      const ratio = Math.max(0, Math.min(1, p.age / p.life));
      const grow = p.size * (0.65 + ratio * 2.4) * (1 - ratio * 0.4);
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, ratio * 1.4, ratio * 0.8);
      dummy.scale.setScalar(Math.max(0, grow));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { group, emitFoamJet, emitFlareSmoke, clear, update, dispose };
}
