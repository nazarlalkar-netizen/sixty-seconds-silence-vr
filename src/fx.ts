import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { ChronoDomeState, TimeMode } from './types';

interface Puff {
  active: boolean;
  kind: 'foam' | 'smoke' | 'steam';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

interface Spark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
}

export interface FxSystemHandle {
  group: THREE.Group;
  emitFoamJet: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
  emitFlareSmoke: (origin: THREE.Vector3) => void;
  emitSteam: (origin: THREE.Vector3) => void;
  emitSparks: (origin: THREE.Vector3, count?: number) => void;
  clear: () => void;
  update: (delta: number, timeMode: TimeMode, chronoDomes: ChronoDomeState[]) => void;
  dispose: () => void;
}

const MAX_PUFFS = 140;
const MAX_SPARKS = 80;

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
  group.name = 'nextgen_fx_particles';

  // Puff pool: extinguisher foam, red flare smoke, and rooftop vent steam!
  const puffGeo = new THREE.PlaneGeometry(0.45, 0.45);
  const puffMat = new THREE.MeshBasicMaterial({
    map: textures.smokePuff,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
  puffMesh.frustumCulled = false;
  puffMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  group.add(puffMesh);

  // Hot orange-white spark pool for metal collisions & damaged rooftop electrical box!
  const sparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.09);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: '#ffd68a',
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.frustumCulled = false;
  group.add(sparkMesh);

  const puffs: Puff[] = Array.from({ length: MAX_PUFFS }, () => ({
    active: false, kind: 'smoke', pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), age: 0, life: 1, size: 0.5,
  }));
  const sparks: Spark[] = Array.from({ length: MAX_SPARKS }, () => ({
    active: false, pos: new THREE.Vector3(0, -100, 0), vel: new THREE.Vector3(), age: 0, life: 0.4,
  }));
  let pCursor = 0;
  let sCursor = 0;

  const foamColor = new THREE.Color('#dce8f0');
  const flareSmokeColor = new THREE.Color('#cc524b');
  const steamColor = new THREE.Color('#b6c2cc');
  const dummy = new THREE.Object3D();

  const emitPuff = (kind: Puff['kind'], origin: THREE.Vector3, vel: THREE.Vector3, life: number, size: number, color: THREE.Color) => {
    const idx = pCursor;
    pCursor = (pCursor + 1) % MAX_PUFFS;
    const p = puffs[idx];
    p.active = true;
    p.kind = kind;
    p.pos.copy(origin);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.size = size;
    puffMesh.setColorAt(idx, color);
    if (puffMesh.instanceColor) puffMesh.instanceColor.needsUpdate = true;
  };

  const emitFoamJet = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    for (let k = 0; k < 2; k++) {
      const v = dir.clone().normalize().multiplyScalar(8.5 + Math.random() * 3.5);
      v.x += (Math.random() - 0.5) * 1.4;
      v.y += (Math.random() - 0.5) * 1.4;
      v.z += (Math.random() - 0.5) * 1.4;
      emitPuff('foam', origin, v, 0.45 + Math.random() * 0.35, 0.35 + Math.random() * 0.25, foamColor);
    }
  };

  const emitFlareSmoke = (origin: THREE.Vector3) => {
    emitPuff(
      'smoke', origin,
      new THREE.Vector3((Math.random() - 0.5) * 0.8 + 0.55, 1.35 + Math.random() * 0.7, (Math.random() - 0.5) * 0.8),
      1.6 + Math.random() * 0.8, 0.45 + Math.random() * 0.3, flareSmokeColor,
    );
  };

  const emitSteam = (origin: THREE.Vector3) => {
    emitPuff(
      'steam', origin,
      new THREE.Vector3(0.35 + (Math.random() - 0.5) * 0.45, 0.9 + Math.random() * 0.55, (Math.random() - 0.5) * 0.35),
      2.1 + Math.random() * 0.8, 0.65 + Math.random() * 0.35, steamColor,
    );
  };

  const emitSparks = (origin: THREE.Vector3, count = 10) => {
    for (let i = 0; i < count; i++) {
      const s = sparks[sCursor];
      sCursor = (sCursor + 1) % MAX_SPARKS;
      s.active = true;
      s.pos.copy(origin);
      s.vel.set((Math.random() - 0.5) * 5.8, 1.8 + Math.random() * 4.4, (Math.random() - 0.5) * 5.8);
      s.age = 0;
      s.life = 0.25 + Math.random() * 0.28;
    }
  };

  const clear = () => {
    for (const p of puffs) { p.active = false; p.pos.set(0, -100, 0); }
    for (const s of sparks) { s.active = false; s.pos.set(0, -100, 0); }
  };

  const update = (delta: number, timeMode: TimeMode, chronoDomes: ChronoDomeState[]) => {
    const clampedDt = Math.min(delta, 0.05);
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffs[i];
      if (!p.active) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        puffMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const dt = clampedDt * getScale(p.pos, timeMode, chronoDomes);
      if (dt !== 0) {
        p.age += dt;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(1 - Math.min(0.4, Math.abs(dt) * (p.kind === 'foam' ? 2.2 : 0.55)));
        if (p.age > p.life || p.age < 0) p.active = false;
      }
      const ratio = Math.max(0, Math.min(1, p.age / p.life));
      const grow = p.size * (0.65 + ratio * 2.4) * (1 - ratio * 0.45);
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, ratio * 1.4, ratio * 0.8);
      dummy.scale.setScalar(Math.max(0, grow));
      dummy.updateMatrix();
      puffMesh.setMatrixAt(i, dummy.matrix);
    }
    puffMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const dt = clampedDt * getScale(s.pos, timeMode, chronoDomes);
      if (dt !== 0) {
        s.age += dt;
        s.vel.y -= 14.0 * dt;
        s.pos.addScaledVector(s.vel, dt);
        if (s.pos.y < 0.02) { s.pos.y = 0.02; s.vel.y = Math.abs(s.vel.y) * 0.35; }
        if (s.age > s.life || s.age < 0) s.active = false;
      }
      dummy.position.copy(s.pos);
      dummy.lookAt(s.pos.clone().add(s.vel));
      dummy.scale.setScalar(Math.max(0.01, 1 - s.age / s.life));
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(i, dummy.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    puffGeo.dispose(); puffMat.dispose();
    sparkGeo.dispose(); sparkMat.dispose();
  };

  return { group, emitFoamJet, emitFlareSmoke, emitSteam, emitSparks, clear, update, dispose };
}
