import * as THREE from 'three';
import type { ProceduralTextures } from './textures';

export type UfoBehaviorState = 'patrol' | 'flyover' | 'scan' | 'hidden';

export interface UfoScanInfo {
  active: boolean;
  origin: THREE.Vector3;
  target: THREE.Vector3;
  radius: number;
  downwashStrength: number;
}

export interface UfoHandle {
  group: THREE.Group;
  position: THREE.Vector3;
  getState: () => UfoBehaviorState;
  setBehavior: (state: UfoBehaviorState) => void;
  getScanInfo: () => UfoScanInfo;
  getDistanceTo: (pos: THREE.Vector3) => number;
  update: (elapsed: number, simDelta: number, playerPos: THREE.Vector3, ufoPulse: number) => void;
  dispose: () => void;
}

const tmpSpotTarget = new THREE.Vector3();

export function createRealisticUfo(textures: ProceduralTextures): UfoHandle {
  const group = new THREE.Group();
  group.name = 'monolith_ufo';

  const hullMat = new THREE.MeshPhysicalMaterial({
    map: textures.ufoMetal.map,
    normalMap: textures.ufoMetal.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: textures.ufoMetal.roughnessMap,
    color: '#2e3642',
    roughness: 0.3,
    metalness: 0.88,
    clearcoat: 0.82,
    clearcoatRoughness: 0.14,
  });

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -3.2),
    new THREE.Vector2(4.2, -3.0),
    new THREE.Vector2(11.5, -2.0),
    new THREE.Vector2(19.5, -0.7),
    new THREE.Vector2(21.8, 0.2),
    new THREE.Vector2(19.2, 1.4),
    new THREE.Vector2(12.2, 2.9),
    new THREE.Vector2(5.4, 4.1),
    new THREE.Vector2(0.0, 4.45),
  ];
  const craftGeo = new THREE.LatheGeometry(profile, 40);
  const craftMesh = new THREE.Mesh(craftGeo, hullMat);
  craftMesh.castShadow = false;
  group.add(craftMesh);

  // Billowing low storm cloud collar drifting around the monolithic saucer hull!
  const cloudRingGeo = new THREE.PlaneGeometry(14, 14);
  const cloudRingMat = new THREE.MeshBasicMaterial({
    map: textures.smokePuff,
    color: '#313d4d',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cloudCount = 12;
  const cloudMesh = new THREE.InstancedMesh(cloudRingGeo, cloudRingMat, cloudCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudCount; i++) {
    const a = (i / cloudCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 20.5, 1.1 + (i % 3) * 0.8, Math.sin(a) * 20.5);
    dummy.rotation.set(Math.PI / 2, 0, a);
    dummy.scale.set(1.2 + (i % 2) * 0.4, 1.0, 1.0);
    dummy.updateMatrix();
    cloudMesh.setMatrixAt(i, dummy.matrix);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  group.add(cloudMesh);

  const emitterMat = new THREE.SpriteMaterial({
    map: textures.softGlow,
    color: '#d4e6f5',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const emitterDisc = new THREE.Sprite(emitterMat);
  emitterDisc.position.y = -3.35;
  emitterDisc.scale.set(11.5, 4.2, 1);
  group.add(emitterDisc);

  const hazeUniforms = { uTime: { value: 0 }, uPulse: { value: 0.3 } };
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: hazeUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal; varying vec3 vViewDir; varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uPulse;
      varying vec3 vNormal; varying vec3 vViewDir; varying vec3 vPos;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 3.5);
        float shimmer = 0.55 + 0.45 * sin(vPos.x * 0.45 + vPos.z * 0.35 + uTime * 5.2);
        gl_FragColor = vec4(0.68, 0.78, 0.88, rim * shimmer * (0.07 + uPulse * 0.14));
      }
    `,
  });
  const hazeShell = new THREE.Mesh(craftGeo, hazeMat);
  hazeShell.scale.set(1.05, 1.12, 1.05);
  group.add(hazeShell);

  const beamUniforms = { uTime: { value: 0 }, uIntensity: { value: 0.0 } };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uIntensity;
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.7);
        float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float dust = 0.78 + 0.22 * sin(vUv.y * 32.0 + uTime * 2.1);
        gl_FragColor = vec4(0.76, 0.86, 0.96, edge * vert * dust * uIntensity * 0.26);
      }
    `,
  });
  const beamCone = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 13.5, 36, 24, 1, true), beamMat);
  beamCone.position.y = -21;
  beamCone.visible = false;
  group.add(beamCone);

  // SpotLight illuminating rooftops WITHOUT stealing shadow map budget from Quest 3's 1–2 shadow cap!
  const scanSpot = new THREE.SpotLight('#d4e6f8', 0, 58, Math.PI * 0.16, 0.65, 1.25);
  scanSpot.position.set(0, -3.5, 0);
  scanSpot.castShadow = false;
  group.add(scanSpot);
  const scanTargetObj = new THREE.Object3D();

  let state: UfoBehaviorState = 'patrol';
  const position = new THREE.Vector3(-8, 19, -56);
  group.position.copy(position);
  const targetPos = new THREE.Vector3(10, 18, -50);
  const scanTarget = new THREE.Vector3(0, 0, -4);
  let stateTimer = 0;
  let shiftTimer = 0;
  let beamStrength = 0;
  let downwashStrength = 0;

  const setBehavior = (next: UfoBehaviorState) => {
    state = next;
    stateTimer = 0;
    if (next === 'flyover') {
      position.set(-48, 22, -16);
      targetPos.set(48, 19, -8);
    } else if (next === 'scan') {
      targetPos.set(0, 23, -18);
    } else if (next === 'patrol') {
      targetPos.set(16, 28, -42);
    } else if (next === 'hidden') {
      targetPos.set(-80, 78, -140);
    }
  };

  const scanInfo: UfoScanInfo = {
    active: false,
    origin: new THREE.Vector3(),
    target: new THREE.Vector3(),
    radius: 7.0,
    downwashStrength: 0,
  };

  const update = (elapsed: number, simDelta: number, playerPos: THREE.Vector3, ufoPulse: number) => {
    const dt = Math.min(simDelta, 0.05);
    stateTimer += dt;
    shiftTimer += dt;

    if (state === 'patrol') {
      if (shiftTimer > 5.5) {
        shiftTimer = 0;
        targetPos.set((Math.random() - 0.5) * 72, 24 + Math.random() * 16, -26 - Math.random() * 48);
      }
      position.lerp(targetPos, Math.min(1, dt * 0.85));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.12, 0.08);
    } else if (state === 'flyover') {
      position.lerp(targetPos, Math.min(1, dt * 0.62));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 1.0, 0.1);
      if (position.distanceTo(targetPos) < 4 || stateTimer > 8.5) setBehavior('scan');
    } else if (state === 'scan') {
      targetPos.set(Math.sin(elapsed * 0.42) * 14, 22 + Math.sin(elapsed * 0.7) * 1.4, -18 + Math.cos(elapsed * 0.35) * 7);
      position.lerp(targetPos, Math.min(1, dt * 1.3));
      scanTarget.set(Math.sin(elapsed * 0.62) * 8.5 + playerPos.x * 0.25, 0, -11 + Math.cos(elapsed * 0.52) * 15);
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.85, 0.1);
    } else {
      position.lerp(targetPos, Math.min(1, dt * 0.9));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0, 0.1);
    }

    cloudMesh.rotation.y += dt * 0.08;
    group.position.set(position.x, position.y + Math.sin(elapsed * 0.8) * 0.35, position.z);
    const dx = playerPos.x - position.x;
    const dz = playerPos.z - position.z;
    group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, state === 'scan' ? THREE.MathUtils.clamp(dz * -0.008, -0.22, 0.22) : 0.08, 0.08);
    group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, THREE.MathUtils.clamp(dx * 0.006, -0.18, 0.18), 0.08);

    const wantBeam = state === 'scan' || state === 'flyover';
    beamStrength = THREE.MathUtils.lerp(beamStrength, wantBeam ? 0.78 + ufoPulse * 0.32 : 0.08, 0.1);
    beamCone.visible = beamStrength > 0.09;
    beamUniforms.uTime.value = elapsed;
    beamUniforms.uIntensity.value = beamStrength;
    hazeUniforms.uTime.value = elapsed;
    hazeUniforms.uPulse.value = ufoPulse;

    emitterMat.opacity = 0.28 + beamStrength * 0.68;
    scanSpot.intensity = wantBeam ? 44 * beamStrength : 0;
    if (!scanSpot.target.parent && group.parent) {
      group.parent.add(scanTargetObj);
      scanSpot.target = scanTargetObj;
    }
    if (state === 'scan') scanTargetObj.position.copy(scanTarget);
    else {
      tmpSpotTarget.set(position.x, 0, position.z);
      scanTargetObj.position.copy(tmpSpotTarget);
    }

    scanInfo.active = wantBeam;
    scanInfo.origin.copy(group.position);
    scanInfo.target.copy(scanTargetObj.position);
    scanInfo.downwashStrength = downwashStrength;
  };

  const dispose = () => {
    craftGeo.dispose(); hullMat.dispose(); hazeMat.dispose();
    cloudRingGeo.dispose(); cloudRingMat.dispose();
    beamCone.geometry.dispose(); beamMat.dispose(); emitterMat.dispose();
  };

  return {
    group, position,
    getState: () => state,
    setBehavior,
    getScanInfo: () => scanInfo,
    getDistanceTo: (pos) => group.position.distanceTo(pos),
    update, dispose,
  };
}
