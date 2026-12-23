import * as THREE from 'three';
import type { ChronoDomeState, TimeMode } from './types';

interface WaterDrop {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
}

export interface PourEmitter {
  mouthWorldPos: THREE.Vector3;
  mouthWorldDir: THREE.Vector3;
  tiltStrength: number; // 0..1
}

export interface WaterStreamHandle {
  group: THREE.Group;
  clear: () => void;
  update: (
    delta: number,
    emitters: PourEmitter[],
    timeMode: TimeMode,
    chronoDomes: ChronoDomeState[],
    sampleFloorY: (x: number, z: number) => number,
  ) => void;
  dispose: () => void;
}

const MAX_DROPS = 220;

function getTimeScale(pos: THREE.Vector3, timeMode: TimeMode, domes: ChronoDomeState[]): number {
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

export function createWaterStreamSystem(): WaterStreamHandle {
  const group = new THREE.Group();
  group.name = 'water_stream_particles';

  // Glossy translucent water droplets (1 single InstancedMesh draw call!)
  const geo = new THREE.SphereGeometry(0.024, 7, 6);
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#a8cbe0',
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.78,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_DROPS);
  mesh.frustumCulled = false;
  group.add(mesh);

  const drops: WaterDrop[] = Array.from({ length: MAX_DROPS }, () => ({
    active: false,
    pos: new THREE.Vector3(0, -50, 0),
    vel: new THREE.Vector3(),
    age: 0,
  }));
  let writeCursor = 0;
  let emitAcc = 0;
  const dummy = new THREE.Object3D();

  const spawnDrop = (origin: THREE.Vector3, dir: THREE.Vector3, strength: number) => {
    const d = drops[writeCursor];
    writeCursor = (writeCursor + 1) % MAX_DROPS;
    d.active = true;
    d.pos.copy(origin);
    const spread = 0.25;
    d.vel.copy(dir).normalize().multiplyScalar(0.8 + strength * 1.4);
    d.vel.x += (Math.random() - 0.5) * spread;
    d.vel.y += (Math.random() - 0.5) * spread * 0.6;
    d.vel.z += (Math.random() - 0.5) * spread;
    d.age = 0;
  };

  const clear = () => {
    for (const d of drops) {
      d.active = false;
      d.pos.set(0, -50, 0);
    }
  };

  const update = (
    delta: number,
    emitters: PourEmitter[],
    timeMode: TimeMode,
    chronoDomes: ChronoDomeState[],
    sampleFloorY: (x: number, z: number) => number,
  ) => {
    const clampedDt = Math.min(delta, 0.05);

    if (timeMode === 'running') {
      emitAcc += clampedDt;
      if (emitAcc >= 0.022) {
        emitAcc = 0;
        for (const em of emitters) {
          if (em.tiltStrength > 0.15) {
            spawnDrop(em.mouthWorldPos, em.mouthWorldDir, em.tiltStrength);
            if (em.tiltStrength > 0.65) {
              spawnDrop(em.mouthWorldPos, em.mouthWorldDir, em.tiltStrength);
            }
          }
        }
      }
    }

    for (let i = 0; i < MAX_DROPS; i++) {
      const d = drops[i];
      if (!d.active) {
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      const scale = getTimeScale(d.pos, timeMode, chronoDomes);
      const dt = clampedDt * scale;
      if (dt !== 0) {
        d.age += dt;
        d.vel.y -= 9.81 * dt;
        d.pos.addScaledVector(d.vel, dt);

        const floorY = sampleFloorY(d.pos.x, d.pos.z) + 0.014;
        if (d.pos.y <= floorY && d.vel.y < 0) {
          d.pos.y = floorY;
          d.vel.y = -d.vel.y * 0.22;
          d.vel.x *= 0.62;
          d.vel.z *= 0.62;
        }
        if (d.age > 4.2 || d.age < 0) {
          d.active = false;
        }
      }

      // Stretch fast-falling droplets slightly along velocity for photoreal look
      const speed = d.vel.length();
      dummy.position.copy(d.pos);
      if (d.pos.y < sampleFloorY(d.pos.x, d.pos.z) + 0.03) {
        dummy.scale.set(1.65, 0.35, 1.65); // flattened splash puddle bead
      } else {
        const stretch = 1 + Math.min(1.6, speed * 0.2);
        dummy.scale.set(0.85, stretch, 0.85);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { group, clear, update, dispose };
}
