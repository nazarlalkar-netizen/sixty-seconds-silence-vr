import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { UfoBeamState } from './types';

interface ClothNode {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  pinned: boolean;
}

interface ClothInstance {
  id: string;
  mesh: THREE.Mesh;
  cols: number;
  rows: number;
  restLenX: number;
  restLenY: number;
  nodes: ClothNode[];
  center: THREE.Vector3;
  grabbedNodeIdx: number;
  grabHandId: string | null;
}

export interface ClothSystemHandle {
  group: THREE.Group;
  spawnCloth: (id: string, kind: 'tarp' | 'rag' | 'flag', origin: THREE.Vector3) => void;
  clearDynamic: () => void;
  getClothCenters: () => THREE.Vector3[];
  tryGrabNode: (handPos: THREE.Vector3, handId: string, maxDist?: number) => boolean;
  moveGrabbed: (handId: string, targetPos: THREE.Vector3) => void;
  releaseGrabbed: (handId: string, throwVel: THREE.Vector3) => void;
  update: (
    elapsed: number,
    delta: number,
    ufoGust: number,
    sampleFloorY: (x: number, z: number) => number,
    ufoBeam?: UfoBeamState,
  ) => void;
  dispose: () => void;
}

export function createClothSystem(textures: ProceduralTextures): ClothSystemHandle {
  const group = new THREE.Group();
  group.name = 'verlet_cloth_system';
  const clothes: ClothInstance[] = [];

  const spawnCloth = (id: string, kind: 'tarp' | 'rag' | 'flag', origin: THREE.Vector3) => {
    const cols = kind === 'rag' ? 7 : 9;
    const rows = kind === 'flag' ? 6 : 8;
    const w = kind === 'tarp' ? 1.55 : kind === 'flag' ? 1.35 : 0.72;
    const h = kind === 'tarp' ? 1.25 : kind === 'flag' ? 0.75 : 0.65;
    const restLenX = w / (cols - 1);
    const restLenY = h / (rows - 1);

    const nodes: ClothNode[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let x = origin.x;
        let y = origin.y;
        let z = origin.z;
        let pinned = false;
        if (kind === 'flag') {
          x += c * restLenX;
          y += (rows - 1 - r) * restLenY - h * 0.5;
          pinned = c === 0;
        } else if (kind === 'tarp') {
          x += c * restLenX - w * 0.5;
          z += r * restLenY - h * 0.5;
          pinned = r === 0 && (c === 0 || c === cols - 1);
        } else {
          x += c * restLenX - w * 0.5;
          z += r * restLenY - h * 0.5;
          y += Math.sin(c * 0.9) * 0.05;
        }
        nodes.push({ x, y, z, px: x, py: y, pz: z, pinned });
      }
    }

    const geo = new THREE.PlaneGeometry(w, h, cols - 1, rows - 1);
    const tint = kind === 'flag' ? '#8c3b36' : kind === 'tarp' ? '#3d4f5e' : '#5e5c57';
    const mat = new THREE.MeshStandardMaterial({
      map: textures.clothFabric.map,
      normalMap: textures.clothFabric.normalMap,
      roughnessMap: textures.clothFabric.roughnessMap,
      color: tint,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);

    clothes.push({ id, mesh, cols, rows, restLenX, restLenY, nodes, center: origin.clone(), grabbedNodeIdx: -1, grabHandId: null });
  };

  spawnCloth('antenna_flag', 'flag', new THREE.Vector3(-6.75, 7.6, -5.8));
  spawnCloth('roof_tarp', 'tarp', new THREE.Vector3(-3.3, 0.95, -0.5));
  spawnCloth('workbench_rag', 'rag', new THREE.Vector3(5.6, 0.98, 4.9));

  const tryGrabNode = (handPos: THREE.Vector3, handId: string, maxDist = 0.55): boolean => {
    let bestCloth: ClothInstance | null = null;
    let bestIdx = -1;
    let bestDistSq = maxDist * maxDist;
    for (let ci = 0; ci < clothes.length; ci++) {
      const c = clothes[ci];
      if (c.id === 'antenna_flag') continue;
      for (let i = 0; i < c.nodes.length; i++) {
        const n = c.nodes[i];
        const dSq = (n.x - handPos.x) ** 2 + (n.y - handPos.y) ** 2 + (n.z - handPos.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestCloth = c;
          bestIdx = i;
        }
      }
    }
    if (bestCloth && bestIdx >= 0) {
      bestCloth.grabbedNodeIdx = bestIdx;
      bestCloth.grabHandId = handId;
      return true;
    }
    return false;
  };

  const moveGrabbed = (handId: string, targetPos: THREE.Vector3) => {
    for (let ci = 0; ci < clothes.length; ci++) {
      const c = clothes[ci];
      if (c.grabHandId === handId && c.grabbedNodeIdx >= 0) {
        const n = c.nodes[c.grabbedNodeIdx];
        n.px = n.x; n.py = n.y; n.pz = n.z;
        n.x = targetPos.x; n.y = targetPos.y; n.z = targetPos.z;
      }
    }
  };

  const releaseGrabbed = (handId: string, throwVel: THREE.Vector3) => {
    for (let ci = 0; ci < clothes.length; ci++) {
      const c = clothes[ci];
      if (c.grabHandId === handId && c.grabbedNodeIdx >= 0) {
        const n = c.nodes[c.grabbedNodeIdx];
        n.px = n.x - throwVel.x * 0.016;
        n.py = n.y - throwVel.y * 0.016;
        n.pz = n.z - throwVel.z * 0.016;
        c.grabbedNodeIdx = -1;
        c.grabHandId = null;
      }
    }
  };

  const solvePair = (a: ClothNode, b: ClothNode, rest: number, aPinned: boolean, bPinned: boolean) => {
    if (aPinned && bPinned) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz) || 0.0001;
    const diff = (dist - rest) / dist;
    if (aPinned) {
      b.x -= dx * diff; b.y -= dy * diff; b.z -= dz * diff;
    } else if (bPinned) {
      a.x += dx * diff; a.y += dy * diff; a.z += dz * diff;
    } else {
      const hx = dx * diff * 0.5;
      const hy = dy * diff * 0.5;
      const hz = dz * diff * 0.5;
      a.x += hx; a.y += hy; a.z += hz;
      b.x -= hx; b.y -= hy; b.z -= hz;
    }
  };

  const clearDynamic = () => {
    for (let i = clothes.length - 1; i >= 0; i--) {
      if (clothes[i].id.startsWith('spawned_')) {
        const c = clothes.splice(i, 1)[0];
        group.remove(c.mesh);
        c.mesh.geometry.dispose();
        (c.mesh.material as THREE.Material).dispose();
      }
    }
  };

  const update = (
    elapsed: number,
    delta: number,
    ufoGust: number,
    sampleFloorY: (x: number, z: number) => number,
    ufoBeam?: UfoBeamState,
  ) => {
    const dt = Math.min(delta, 0.032);
    const dt2 = dt * dt;
    const bActive = Boolean(ufoBeam?.active);
    const bx = ufoBeam?.x ?? 0;
    const bz = ufoBeam?.z ?? 0;
    const bRadSq = (ufoBeam?.radius ?? 0) ** 2;

    for (let ci = 0; ci < clothes.length; ci++) {
      const c = clothes[ci];
      const windBase = 2.6 + ufoGust * 9.5;
      const wx = windBase * (0.6 + 0.4 * Math.sin(elapsed * 2.1 + c.center.x));
      const wz = windBase * 0.35 * Math.cos(elapsed * 1.7 + c.center.z);

      for (let i = 0; i < c.nodes.length; i++) {
        const n = c.nodes[i];
        if (n.pinned || i === c.grabbedNodeIdx) continue;
        const vx = (n.x - n.px) * 0.985;
        const vy = (n.y - n.py) * 0.985;
        const vz = (n.z - n.pz) * 0.985;
        n.px = n.x; n.py = n.y; n.pz = n.z;
        let gravY = c.id === 'antenna_flag' ? -3.4 : -9.81;
        if (bActive && (n.x - bx) ** 2 + (n.z - bz) ** 2 < bRadSq) {
          gravY = 3.2 + Math.sin(elapsed * 4.5 + i) * 1.4;
        }
        const flutter = Math.sin(elapsed * 6.5 + i * 0.7) * (0.8 + ufoGust * 3.0);
        n.x += vx + (wx + flutter * 0.4) * dt2;
        n.y += vy + gravY * dt2;
        n.z += vz + (wz + flutter) * dt2;
      }

      for (let iter = 0; iter < 3; iter++) {
        for (let r = 0; r < c.rows; r++) {
          for (let col = 0; col < c.cols; col++) {
            const i = r * c.cols + col;
            const n = c.nodes[i];
            if (col + 1 < c.cols) {
              const nr = c.nodes[i + 1];
              solvePair(n, nr, c.restLenX, n.pinned || i === c.grabbedNodeIdx, nr.pinned || i + 1 === c.grabbedNodeIdx);
            }
            if (r + 1 < c.rows) {
              const nd = c.nodes[i + c.cols];
              solvePair(n, nd, c.restLenY, n.pinned || i === c.grabbedNodeIdx, nd.pinned || i + c.cols === c.grabbedNodeIdx);
            }
          }
        }
        for (let i = 0; i < c.nodes.length; i++) {
          const n = c.nodes[i];
          let floorY = sampleFloorY(n.x, n.z) + 0.025;
          if (n.x >= -3.72 && n.x <= -2.88 && n.z >= -0.92 && n.z <= -0.08 && n.y < 1.1) {
            floorY = Math.max(floorY, 0.79);
          }
          if (n.y < floorY) n.y = floorY;
        }
      }

      const posAttr = c.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < c.nodes.length; i++) {
        const n = c.nodes[i];
        posAttr.setXYZ(i, n.x, n.y, n.z);
        cx += n.x; cy += n.y; cz += n.z;
      }
      c.center.set(cx / c.nodes.length, cy / c.nodes.length, cz / c.nodes.length);
      posAttr.needsUpdate = true;
      c.mesh.geometry.computeVertexNormals();
    }
  };

  const getClothCenters = () => clothes.filter((c) => c.id !== 'antenna_flag').map((c) => c.center);

  const dispose = () => {
    for (const c of clothes) {
      c.mesh.geometry.dispose();
      (c.mesh.material as THREE.Material).dispose();
    }
  };

  return { group, spawnCloth, clearDynamic, getClothCenters, tryGrabNode, moveGrabbed, releaseGrabbed, update, dispose };
}
