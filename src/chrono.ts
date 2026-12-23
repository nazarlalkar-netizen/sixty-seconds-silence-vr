import * as THREE from 'three';
import type { ChronoDomeState } from './types';

interface DomeVisual {
  state: ChronoDomeState;
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  uniforms: { uTime: { value: number }; uAlpha: { value: number } };
}

export interface ChronoDomeSystemHandle {
  group: THREE.Group;
  getDomes: () => ChronoDomeState[];
  spawnDome: (pos: THREE.Vector3, radius?: number, duration?: number) => void;
  clear: () => void;
  update: (elapsed: number, delta: number) => void;
  dispose: () => void;
}

const MAX_DOMES = 4;

export function createChronoDomeSystem(): ChronoDomeSystemHandle {
  const group = new THREE.Group();
  group.name = 'chrono_domes_root';

  const sphereGeo = new THREE.SphereGeometry(1, 32, 24);
  const ringGeo = new THREE.TorusGeometry(1, 0.015, 8, 48);
  ringGeo.rotateX(Math.PI / 2);

  const domes: DomeVisual[] = [];
  let nextId = 1;

  const spawnDome = (pos: THREE.Vector3, radius = 3.5, duration = 16) => {
    if (domes.length >= MAX_DOMES) {
      const oldest = domes.shift()!;
      group.remove(oldest.mesh);
      group.remove(oldest.ring);
      (oldest.mesh.material as THREE.Material).dispose();
      (oldest.ring.material as THREE.Material).dispose();
    }

    const uniforms = { uTime: { value: 0 }, uAlpha: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vPos;
        void main() {
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uAlpha;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vPos;
        void main() {
          float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
          float rim = pow(1.0 - ndotv, 2.2);
          float bands = 0.5 + 0.5 * sin(vPos.y * 14.0 - uTime * 3.0);
          float grid = smoothstep(0.92, 1.0, sin(vPos.x * 10.0) * sin(vPos.z * 10.0));
          float alpha = (rim * 0.65 + bands * 0.08 + grid * 0.08) * uAlpha;
          vec3 col = mix(vec3(0.45, 0.72, 0.92), vec3(0.82, 0.92, 1.0), rim);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(0.1);
    group.add(mesh);

    const ringMat = new THREE.MeshBasicMaterial({
      color: '#a8d4f0',
      transparent: true,
      opacity: 0.55,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(pos.x, Math.max(0.05, pos.y), pos.z);
    ring.scale.setScalar(0.1);
    group.add(ring);

    const state: ChronoDomeState = {
      id: nextId++,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius,
      remaining: duration,
      maxDuration: duration,
    };
    domes.push({ state, mesh, ring, uniforms });
  };

  const clear = () => {
    while (domes.length > 0) {
      const d = domes.pop()!;
      group.remove(d.mesh);
      group.remove(d.ring);
      (d.mesh.material as THREE.Material).dispose();
      (d.ring.material as THREE.Material).dispose();
    }
  };

  const update = (elapsed: number, delta: number) => {
    for (let i = domes.length - 1; i >= 0; i--) {
      const d = domes[i];
      d.state.remaining -= delta;
      const age = d.state.maxDuration - d.state.remaining;
      const grow = Math.min(1, age * 2.8);
      const fade = d.state.remaining < 2.0 ? Math.max(0, d.state.remaining / 2.0) : 1;
      const s = d.state.radius * grow;

      d.mesh.scale.setScalar(s);
      d.ring.scale.setScalar(s);
      d.uniforms.uTime.value = elapsed;
      d.uniforms.uAlpha.value = fade * 0.72;
      (d.ring.material as THREE.MeshBasicMaterial).opacity = fade * 0.48;

      if (d.state.remaining <= 0) {
        domes.splice(i, 1);
        group.remove(d.mesh);
        group.remove(d.ring);
        (d.mesh.material as THREE.Material).dispose();
        (d.ring.material as THREE.Material).dispose();
      }
    }
  };

  const dispose = () => {
    clear();
    sphereGeo.dispose();
    ringGeo.dispose();
  };

  return {
    group,
    getDomes: () => domes.map((d) => d.state),
    spawnDome,
    clear,
    update,
    dispose,
  };
}
