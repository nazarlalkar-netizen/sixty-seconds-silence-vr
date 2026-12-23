import * as THREE from 'three';
import type { ChronoDomeState, TimeMode, WalkableZone, WeatherMode } from './types';

export interface WeatherHandle {
  group: THREE.Group;
  getMode: () => WeatherMode;
  setMode: (mode: WeatherMode) => void;
  toggleMode: () => WeatherMode;
  update: (
    delta: number,
    playerPos: THREE.Vector3,
    timeMode: TimeMode,
    chronoDomes: ChronoDomeState[],
    zones: WalkableZone[],
    ufoBeam?: { active: boolean; x: number; z: number; radius: number },
  ) => void;
  dispose: () => void;
}

const RAIN_COUNT = 420;
const RIPPLE_COUNT = 44;

interface DropState {
  ox: number;
  oy: number;
  oz: number;
  speed: number;
  len: number;
}

interface RippleState {
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  maxScale: number;
}

function getLocalTimeScale(
  x: number,
  y: number,
  z: number,
  timeMode: TimeMode,
  domes: ChronoDomeState[],
): number {
  if (timeMode === 'frozen') return 0;
  if (timeMode === 'rewinding') return -1.8;
  for (const d of domes) {
    const dx = x - d.x;
    const dy = y - d.y;
    const dz = z - d.z;
    if (dx * dx + dy * dy + dz * dz < d.radius * d.radius) {
      return 0.1; // cinematic 10x slow-motion inside Chrono-Dome!
    }
  }
  return 1;
}

function isSheltered(x: number, y: number, z: number, zones: WalkableZone[]): boolean {
  for (const zDef of zones) {
    if (
      zDef.roofY !== undefined &&
      x >= zDef.minX &&
      x <= zDef.maxX &&
      z >= zDef.minZ &&
      z <= zDef.maxZ &&
      y < zDef.roofY
    ) {
      return true;
    }
  }
  return false;
}

export function createWeatherSystem(): WeatherHandle {
  const group = new THREE.Group();
  group.name = 'night_weather';

  let mode: WeatherMode = 'storm';

  // Sleek translucent slanted rain streaks (1 single InstancedMesh draw call!)
  const dropGeo = new THREE.PlaneGeometry(0.011, 0.62);
  const dropMat = new THREE.MeshBasicMaterial({
    color: '#9db4cc',
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, RAIN_COUNT);
  rainMesh.frustumCulled = false;
  group.add(rainMesh);

  const drops: DropState[] = [];
  for (let i = 0; i < RAIN_COUNT; i++) {
    drops.push({
      ox: (Math.random() - 0.5) * 24,
      oy: Math.random() * 14,
      oz: (Math.random() - 0.5) * 24,
      speed: 11.5 + Math.random() * 5.0,
      len: 0.72 + Math.random() * 0.65,
    });
  }

  // Puddle ripple rings on wet concrete surfaces (1 InstancedMesh draw call!)
  const rippleGeo = new THREE.RingGeometry(0.06, 0.088, 18);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: '#a8bed4',
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleMesh.frustumCulled = false;
  group.add(rippleMesh);

  const ripples: RippleState[] = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    ripples.push({
      x: (Math.random() - 0.5) * 14,
      y: 0.012,
      z: (Math.random() - 0.5) * 14,
      age: Math.random() * 1.1,
      life: 0.65 + Math.random() * 0.55,
      maxScale: 1.4 + Math.random() * 1.9,
    });
  }

  // Tiny raindrop surface splash crowns bursting off puddles (1 InstancedMesh!)
  const splashGeo = new THREE.ConeGeometry(0.055, 0.09, 6, 1, true);
  const splashMat = new THREE.MeshBasicMaterial({
    color: '#bcd2e6',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, RIPPLE_COUNT);
  splashMesh.frustumCulled = false;
  group.add(splashMesh);

  const dummy = new THREE.Object3D();

  const update = (
    delta: number,
    playerPos: THREE.Vector3,
    timeMode: TimeMode,
    chronoDomes: ChronoDomeState[],
    zones: WalkableZone[],
    ufoBeam?: { active: boolean; x: number; z: number; radius: number },
  ) => {
    const dt = Math.min(delta, 0.05);
    const active = mode === 'storm';
    rainMesh.visible = active;
    rippleMesh.visible = active;
    splashMesh.visible = active;
    if (!active) return;

    const windX = 1.4;
    const windZ = 0.7;

    for (let i = 0; i < RAIN_COUNT; i++) {
      const dr = drops[i];
      const wx = playerPos.x + dr.ox;
      const wy = Math.max(-2, playerPos.y - 1.5) + dr.oy;
      const wz = playerPos.z + dr.oz;

      const scale = getLocalTimeScale(wx, wy, wz, timeMode, chronoDomes);
      if (scale !== 0) {
        const inBeam =
          ufoBeam?.active &&
          Math.hypot(wx - ufoBeam.x, wz - ufoBeam.z) < ufoBeam.radius;
        if (inBeam) {
          // Antigravity under UFO beam: raindrops float upward toward the craft!
          dr.oy += dr.speed * 0.42 * dt * scale;
        } else {
          dr.oy -= dr.speed * dt * scale;
        }
        dr.ox += windX * dt * scale;
        dr.oz += windZ * dt * scale;
      }

      if (dr.oy < -1.5) {
        dr.oy = 12.5 + Math.random() * 2;
        dr.ox = (Math.random() - 0.5) * 24;
        dr.oz = (Math.random() - 0.5) * 24;
      } else if (dr.oy > 14.5) {
        dr.oy = -1.2;
      }
      if (dr.ox > 12) dr.ox -= 24;
      if (dr.ox < -12) dr.ox += 24;
      if (dr.oz > 12) dr.oz -= 24;
      if (dr.oz < -12) dr.oz += 24;

      const fwx = playerPos.x + dr.ox;
      const fwy = Math.max(-2, playerPos.y - 1.5) + dr.oy;
      const fwz = playerPos.z + dr.oz;

      // Shelter check: rain never falls inside the technical shack!
      if (isSheltered(fwx, fwy, fwz, zones)) {
        dummy.scale.setScalar(0);
      } else {
        dummy.position.set(fwx, fwy, fwz);
        dummy.rotation.set(0.05, 0, -0.1);
        const streakLen = timeMode === 'frozen' || scale < 0.2 ? dr.len * 0.45 : dr.len;
        dummy.scale.set(1, streakLen, 1);
      }
      dummy.updateMatrix();
      rainMesh.setMatrixAt(i, dummy.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;

    // Expanding raindrop ripples + micro surface splashes on puddles across main roof & helipad
    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const rp = ripples[i];
      const scale = getLocalTimeScale(rp.x, rp.y, rp.z, timeMode, chronoDomes);
      rp.age += dt * scale;

      if (rp.age >= rp.life || rp.age < 0) {
        rp.age = scale < 0 ? rp.life - 0.01 : 0;
        const onHelipad = i > RIPPLE_COUNT * 0.65;
        rp.x = onHelipad ? (Math.random() - 0.5) * 16 : (Math.random() - 0.5) * 14.5;
        rp.z = onHelipad ? -27 + (Math.random() - 0.5) * 14 : (Math.random() - 0.5) * 14.5;
        rp.y = 0.016;
        // Skip spawning ripple inside shack
        if (isSheltered(rp.x, rp.y, rp.z, zones)) {
          rp.x = -3.2;
          rp.z = -1.5;
        }
      }

      const progress = Math.max(0, Math.min(1, rp.age / rp.life));
      const s = 0.25 + progress * rp.maxScale;
      dummy.position.set(rp.x, rp.y, rp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      rippleMesh.setMatrixAt(i, dummy.matrix);

      // Brief splash crown right when drop hits surface (first 24% of ripple life)
      if (progress < 0.24) {
        const sp = Math.sin((progress / 0.24) * Math.PI);
        dummy.position.set(rp.x, rp.y + sp * 0.045, rp.z);
        dummy.rotation.set(Math.PI, i * 0.7, 0);
        dummy.scale.set(0.6 + sp * 1.1, 0.5 + sp * 1.1, 0.6 + sp * 1.1);
      } else {
        dummy.scale.setScalar(0);
      }
      dummy.updateMatrix();
      splashMesh.setMatrixAt(i, dummy.matrix);
    }
    rippleMesh.instanceMatrix.needsUpdate = true;
    splashMesh.instanceMatrix.needsUpdate = true;
  };

  const dispose = () => {
    dropGeo.dispose();
    dropMat.dispose();
    rippleGeo.dispose();
    rippleMat.dispose();
    splashGeo.dispose();
    splashMat.dispose();
  };

  return {
    group,
    getMode: () => mode,
    setMode: (m) => {
      mode = m;
    },
    toggleMode: () => {
      mode = mode === 'storm' ? 'calm' : 'storm';
      return mode;
    },
    update,
    dispose,
  };
}
