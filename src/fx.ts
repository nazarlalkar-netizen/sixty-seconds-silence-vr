import * as THREE from 'three';
import type { ProceduralTextures } from './textures';

interface Puff {
  active: boolean;
  kind: 'foam' | 'smoke' | 'steam' | 'dust';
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
  emitBeamDust: (x: number, z: number, radius: number) => void;
  emitSparks: (origin: THREE.Vector3, count?: number) => void;
  clear: () => void;
  update: (delta: number) => void;
  dispose: () => void;
}

const MAX_PUFFS = 160;
const MAX_SPARKS = 80;

export function createFxSystem(textures: ProceduralTextures): FxSystemHandle {
  const group = new THREE.Group();
  group.name = 'fx_instanced_pools';

  const puffGeo = new THREE.PlaneGeometry(0.45, 0.45);
  const puffMat = new THREE.MeshBasicMaterial({
    map: textures.smokePuff,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const puffMesh = new THREE.InstancedMesh(puffGeo, puffMat, MAX_PUFFS);
  puffMesh.frustumCulled = false;
  puffMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
  group.add(puffMesh);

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
  let colorDirty = false;

  const foamColor = new THREE.Color('#dce8f0');
  const flareSmokeColor = new THREE.Color('#cc524b');
  const steamColor = new THREE.Color('#b6c2cc');
  const dustColor = new THREE.Color('#cadcf0');
  const dummy = new THREE.Object3D();
  const tmpPos = new THREE.Vector3();
  const tmpVel = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();

  const emitPuff = (kind: Puff['kind'], origin: THREE.Vector3, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.Color) => {
    const idx = pCursor;
    pCursor = (pCursor + 1) % MAX_PUFFS;
    const p = puffs[idx];
    p.active = true;
    p.kind = kind;
    p.pos.copy(origin);
    p.vel.set(vx, vy, vz);
    p.age = 0;
    p.life = life;
    p.size = size;
    puffMesh.setColorAt(idx, color);
    colorDirty = true;
  };

  const emitFoamJet = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    tmpVel.copy(dir).normalize();
    for (let k = 0; k < 2; k++) {
      const spd = 8.5 + Math.random() * 3.2;
      emitPuff(
        'foam', origin,
        tmpVel.x * spd + (Math.random() - 0.5) * 1.4,
        tmpVel.y * spd + (Math.random() - 0.5) * 1.4,
        tmpVel.z * spd + (Math.random() - 0.5) * 1.4,
        0.45 + Math.random() * 0.35,
        0.35 + Math.random() * 0.24,
        foamColor,
      );
    }
  };

  const emitFlareSmoke = (origin: THREE.Vector3) => {
    emitPuff(
      'smoke', origin,
      (Math.random() - 0.5) * 0.8 + 0.55, 1.35 + Math.random() * 0.7, (Math.random() - 0.5) * 0.8,
      1.6 + Math.random() * 0.8, 0.45 + Math.random() * 0.3, flareSmokeColor,
    );
  };

  const emitSteam = (origin: THREE.Vector3) => {
    emitPuff(
      'steam', origin,
      0.35 + (Math.random() - 0.5) * 0.45, 0.9 + Math.random() * 0.55, (Math.random() - 0.5) * 0.35,
      2.0 + Math.random() * 0.7, 0.65 + Math.random() * 0.32, steamColor,
    );
  };

  const emitBeamDust = (x: number, z: number, radius: number) => {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * radius * 0.75;
    tmpPos.set(x + Math.cos(a) * r, 0.5 + Math.random() * 8.0, z + Math.sin(a) * r);
    emitPuff('dust', tmpPos, (Math.random() - 0.5) * 0.4, 1.8 + Math.random() * 1.6, (Math.random() - 0.5) * 0.4, 1.8, 0.28, dustColor);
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
    for (let i = 0; i < MAX_PUFFS; i++) { puffs[i].active = false; puffs[i].pos.set(0, -100, 0); }
    for (let i = 0; i < MAX_SPARKS; i++) { sparks[i].active = false; sparks[i].pos.set(0, -100, 0); }
  };

  const update = (delta: number) => {
    const dt = Math.min(delta, 0.05);
    if (colorDirty && puffMesh.instanceColor) {
      puffMesh.instanceColor.needsUpdate = true;
      colorDirty = false;
    }

    let activePuffs = 0;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffs[i];
      if (!p.active) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        puffMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      activePuffs++;
      p.age += dt;
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - Math.min(0.4, dt * (p.kind === 'foam' ? 2.2 : 0.5)));
      if (p.age > p.life) p.active = false;
      const ratio = Math.max(0, Math.min(1, p.age / p.life));
      const grow = p.size * (0.65 + ratio * 2.2) * (1 - ratio * 0.45);
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, ratio * 1.4, ratio * 0.8);
      dummy.scale.setScalar(Math.max(0, grow));
      dummy.updateMatrix();
      puffMesh.setMatrixAt(i, dummy.matrix);
    }
    puffMesh.visible = activePuffs > 0;
    if (activePuffs > 0) puffMesh.instanceMatrix.needsUpdate = true;

    let activeSparks = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -100, 0);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      activeSparks++;
      s.age += dt;
      s.vel.y -= 14.0 * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.02) { s.pos.y = 0.02; s.vel.y = Math.abs(s.vel.y) * 0.35; }
      if (s.age > s.life) s.active = false;
      dummy.position.copy(s.pos);
      tmpLook.copy(s.pos).add(s.vel);
      dummy.lookAt(tmpLook);
      dummy.scale.setScalar(Math.max(0.01, 1 - s.age / s.life));
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(i, dummy.matrix);
    }
    sparkMesh.visible = activeSparks > 0;
    if (activeSparks > 0) sparkMesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    puffGeo.dispose(); puffMat.dispose();
    sparkGeo.dispose(); sparkMat.dispose();
  };

  return { group, emitFoamJet, emitFlareSmoke, emitSteam, emitBeamDust, emitSparks, clear, update, dispose };
}
