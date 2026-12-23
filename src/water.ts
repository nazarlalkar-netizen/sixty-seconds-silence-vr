import * as THREE from 'three';

interface WaterDrop {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
}

export interface PourEmitter {
  mouthWorldPos: THREE.Vector3;
  mouthWorldDir: THREE.Vector3;
  tiltStrength: number;
}

export interface WaterStreamHandle {
  group: THREE.Group;
  clear: () => void;
  update: (delta: number, emitters: PourEmitter[], sampleFloorY: (x: number, z: number) => number) => void;
  dispose: () => void;
}

const MAX_DROPS = 180;

export function createWaterStreamSystem(): WaterStreamHandle {
  const group = new THREE.Group();
  group.name = 'water_stream_particles';

  const geo = new THREE.SphereGeometry(0.023, 6, 5);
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
    const spread = 0.24;
    d.vel.copy(dir).normalize().multiplyScalar(0.85 + strength * 1.45);
    d.vel.x += (Math.random() - 0.5) * spread;
    d.vel.y += (Math.random() - 0.5) * spread * 0.55;
    d.vel.z += (Math.random() - 0.5) * spread;
    d.age = 0;
  };

  const clear = () => {
    for (let i = 0; i < MAX_DROPS; i++) {
      drops[i].active = false;
      drops[i].pos.set(0, -50, 0);
    }
  };

  const update = (delta: number, emitters: PourEmitter[], sampleFloorY: (x: number, z: number) => number) => {
    const dt = Math.min(delta, 0.05);
    emitAcc += dt;
    if (emitAcc >= 0.024) {
      emitAcc = 0;
      for (let i = 0; i < emitters.length; i++) {
        const em = emitters[i];
        if (em.tiltStrength > 0.15) {
          spawnDrop(em.mouthWorldPos, em.mouthWorldDir, em.tiltStrength);
          if (em.tiltStrength > 0.65) spawnDrop(em.mouthWorldPos, em.mouthWorldDir, em.tiltStrength);
        }
      }
    }

    let activeCount = 0;
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = drops[i];
      if (!d.active) {
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }

      activeCount++;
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
      if (d.age > 3.6) d.active = false;

      const speed = d.vel.length();
      dummy.position.copy(d.pos);
      if (d.pos.y < floorY + 0.02) {
        dummy.scale.set(1.6, 0.35, 1.6);
      } else {
        const stretch = 1 + Math.min(1.5, speed * 0.18);
        dummy.scale.set(0.85, stretch, 0.85);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.visible = activeCount > 0;
    if (activeCount > 0) mesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { group, clear, update, dispose };
}
