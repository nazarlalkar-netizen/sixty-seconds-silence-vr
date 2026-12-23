import * as THREE from 'three';
import type { UfoBeamState, WalkableZone, WeatherMode } from './types';

export interface WeatherHandle {
  group: THREE.Group;
  getMode: () => WeatherMode;
  setMode: (mode: WeatherMode) => void;
  toggleMode: () => WeatherMode;
  update: (delta: number, playerPos: THREE.Vector3, zones: WalkableZone[], ufoBeam?: UfoBeamState) => void;
  dispose: () => void;
}

const RAIN_COUNT = 380;
const RIPPLE_COUNT = 42;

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

function isSheltered(x: number, y: number, z: number, zones: WalkableZone[]): boolean {
  for (let i = 0; i < zones.length; i++) {
    const zDef = zones[i];
    if (zDef.roofY !== undefined && x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ && y < zDef.roofY) {
      return true;
    }
  }
  return false;
}

export function createWeatherSystem(): WeatherHandle {
  const group = new THREE.Group();
  group.name = 'night_weather';
  let mode: WeatherMode = 'storm';

  const dropGeo = new THREE.PlaneGeometry(0.011, 0.62);
  const dropMat = new THREE.MeshBasicMaterial({
    color: '#a6bdd4',
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, RAIN_COUNT);
  rainMesh.frustumCulled = false;
  group.add(rainMesh);

  const drops: DropState[] = Array.from({ length: RAIN_COUNT }, () => ({
    ox: (Math.random() - 0.5) * 24,
    oy: Math.random() * 14,
    oz: (Math.random() - 0.5) * 24,
    speed: 11.8 + Math.random() * 5.0,
    len: 0.72 + Math.random() * 0.65,
  }));

  const rippleGeo = new THREE.RingGeometry(0.06, 0.088, 16);
  rippleGeo.rotateX(-Math.PI / 2);
  const rippleMat = new THREE.MeshBasicMaterial({
    color: '#b4c9de',
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLE_COUNT);
  rippleMesh.frustumCulled = false;
  group.add(rippleMesh);

  const splashGeo = new THREE.ConeGeometry(0.055, 0.09, 6, 1, true);
  const splashMat = new THREE.MeshBasicMaterial({
    color: '#c4daf0',
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, RIPPLE_COUNT);
  splashMesh.frustumCulled = false;
  group.add(splashMesh);

  const ripples: RippleState[] = Array.from({ length: RIPPLE_COUNT }, () => ({
    x: (Math.random() - 0.5) * 14,
    y: 0.015,
    z: (Math.random() - 0.5) * 14,
    age: Math.random() * 1.1,
    life: 0.62 + Math.random() * 0.52,
    maxScale: 1.4 + Math.random() * 1.9,
  }));

  const dummy = new THREE.Object3D();

  const update = (delta: number, playerPos: THREE.Vector3, zones: WalkableZone[], ufoBeam?: UfoBeamState) => {
    const dt = Math.min(delta, 0.05);
    const active = mode === 'storm';
    rainMesh.visible = active;
    rippleMesh.visible = active;
    splashMesh.visible = active;
    if (!active) return;

    const windX = 1.45;
    const windZ = 0.72;
    const basePy = Math.max(-2, playerPos.y - 1.5);
    const bActive = Boolean(ufoBeam?.active);
    const bx = ufoBeam?.x ?? 0;
    const bz = ufoBeam?.z ?? 0;
    const bRadSq = (ufoBeam?.radius ?? 0) ** 2;

    for (let i = 0; i < RAIN_COUNT; i++) {
      const dr = drops[i];
      const wx = playerPos.x + dr.ox;
      const wz = playerPos.z + dr.oz;
      const inBeam = bActive && (wx - bx) ** 2 + (wz - bz) ** 2 < bRadSq;

      dr.oy += (inBeam ? dr.speed * 0.44 : -dr.speed) * dt;
      dr.ox += windX * dt;
      dr.oz += windZ * dt;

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
      const fwy = basePy + dr.oy;
      const fwz = playerPos.z + dr.oz;

      if (dr.ox * dr.ox + dr.oz * dr.oz < 0.45 || isSheltered(fwx, fwy, fwz, zones)) {
        dummy.scale.setScalar(0);
      } else {
        dummy.position.set(fwx, fwy, fwz);
        dummy.rotation.set(0.05, 0, inBeam ? 0.04 : -0.1);
        dummy.scale.set(1, dr.len, 1);
      }
      dummy.updateMatrix();
      rainMesh.setMatrixAt(i, dummy.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < RIPPLE_COUNT; i++) {
      const rp = ripples[i];
      rp.age += dt;
      if (rp.age >= rp.life) {
        rp.age = 0;
        const onHelipad = i > RIPPLE_COUNT * 0.65;
        rp.x = onHelipad ? (Math.random() - 0.5) * 16 : (Math.random() - 0.5) * 14.5;
        rp.z = onHelipad ? -27 + (Math.random() - 0.5) * 14 : (Math.random() - 0.5) * 14.5;
        rp.y = 0.016;
        if (isSheltered(rp.x, rp.y, rp.z, zones)) {
          rp.x = -3.2;
          rp.z = -1.5;
        }
      }

      const progress = rp.age / rp.life;
      const s = 0.25 + progress * rp.maxScale;
      dummy.position.set(rp.x, rp.y, rp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      rippleMesh.setMatrixAt(i, dummy.matrix);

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
    dropGeo.dispose(); dropMat.dispose();
    rippleGeo.dispose(); rippleMat.dispose();
    splashGeo.dispose(); splashMat.dispose();
  };

  return {
    group,
    getMode: () => mode,
    setMode: (m) => { mode = m; },
    toggleMode: () => {
      mode = mode === 'storm' ? 'calm' : 'storm';
      return mode;
    },
    update,
    dispose,
  };
}
