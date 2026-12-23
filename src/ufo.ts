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

/**
 * High-altitude colossal monolithic UFO looming far above behind drifting dark storm clouds.
 * Built for low Quest 3 overdraw (no redundant haze shell, lean cloud deck, single beam cone).
 */
export function createRealisticUfo(textures: ProceduralTextures): UfoHandle {
  const group = new THREE.Group();
  group.name = 'monolith_ufo';

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.ufoMetal.map,
    normalMap: textures.ufoMetal.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: textures.ufoMetal.roughnessMap,
    color: '#141921',
    roughness: 0.44,
    metalness: 0.72,
  });

  // Massive ~92m wingspan craft looming high behind clouds (megalophobia!)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -5.8),
    new THREE.Vector2(9.5, -5.4),
    new THREE.Vector2(24.0, -3.6),
    new THREE.Vector2(41.5, -1.2),
    new THREE.Vector2(46.0, 0.3),
    new THREE.Vector2(40.5, 2.4),
    new THREE.Vector2(25.0, 5.2),
    new THREE.Vector2(11.0, 7.6),
    new THREE.Vector2(0.0, 8.2),
  ];
  const craftGeo = new THREE.LatheGeometry(profile, 36);
  const craftMesh = new THREE.Mesh(craftGeo, hullMat);
  craftMesh.castShadow = false;
  group.add(craftMesh);

  // Lean 5-puff torn storm cloud deck drifting slowly beneath the monolithic hull
  const cloudRingGeo = new THREE.PlaneGeometry(38, 38);
  const cloudRingMat = new THREE.MeshBasicMaterial({
    map: textures.smokePuff,
    color: '#1b222d',
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cloudCount = 5;
  const cloudMesh = new THREE.InstancedMesh(cloudRingGeo, cloudRingMat, cloudCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudCount; i++) {
    const a = (i / cloudCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 34, -4.5 + (i % 2) * 2.2, Math.sin(a) * 34);
    dummy.rotation.set(Math.PI / 2, 0, a);
    dummy.scale.set(1.3, 1.0, 1.0);
    dummy.updateMatrix();
    cloudMesh.setMatrixAt(i, dummy.matrix);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  group.add(cloudMesh);

  const emitterMat = new THREE.SpriteMaterial({
    map: textures.softGlow,
    color: '#b8cde0',
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const emitterDisc = new THREE.Sprite(emitterMat);
  emitterDisc.position.y = -6.0;
  emitterDisc.scale.set(14, 5, 1);
  group.add(emitterDisc);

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
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
        float vert = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float dust = 0.8 + 0.2 * sin(vUv.y * 28.0 + uTime * 1.8);
        gl_FragColor = vec4(0.68, 0.78, 0.88, edge * vert * dust * uIntensity * 0.22);
      }
    `,
  });
  const beamCone = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 12.5, 68, 20, 1, true), beamMat);
  beamCone.position.y = -39.5;
  beamCone.visible = false;
  group.add(beamCone);

  const scanSpot = new THREE.SpotLight('#c5d9ee', 0, 95, Math.PI * 0.14, 0.65, 1.15);
  scanSpot.position.set(0, -6.0, 0);
  scanSpot.castShadow = false;
  group.add(scanSpot);
  const scanTargetObj = new THREE.Object3D();

  let state: UfoBehaviorState = 'hidden';
  const position = new THREE.Vector3(-95, 110, -170);
  group.position.copy(position);
  group.visible = false;
  const targetPos = new THREE.Vector3(-95, 110, -170);
  const scanTarget = new THREE.Vector3(0, 0, -27);
  let stateTimer = 0;
  let shiftTimer = 0;
  let beamStrength = 0;
  let downwashStrength = 0;

  const setBehavior = (next: UfoBehaviorState) => {
    state = next;
    stateTimer = 0;
    if (next === 'flyover') {
      group.visible = true;
      position.set(-72, 62, -55);
      targetPos.set(62, 60, -45);
    } else if (next === 'scan') {
      group.visible = true;
      targetPos.set(0, 62, -46);
    } else if (next === 'patrol') {
      group.visible = true;
      if (position.y > 95) position.set(-28, 72, -110);
      targetPos.set(14, 66, -78);
    } else if (next === 'hidden') {
      targetPos.set(-95, 115, -180);
    }
  };

  const scanInfo: UfoScanInfo = {
    active: false,
    origin: new THREE.Vector3(),
    target: new THREE.Vector3(),
    radius: 6.5,
    downwashStrength: 0,
  };

  const update = (elapsed: number, simDelta: number, playerPos: THREE.Vector3, ufoPulse: number) => {
    const dt = Math.min(simDelta, 0.05);
    stateTimer += dt;
    shiftTimer += dt;

    if (state === 'patrol') {
      if (shiftTimer > 8.0) {
        shiftTimer = 0;
        targetPos.set((Math.random() - 0.5) * 68, 60 + Math.random() * 14, -56 - Math.random() * 52);
      }
      position.lerp(targetPos, Math.min(1, dt * 0.42));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.14, 0.05);
    } else if (state === 'flyover') {
      position.lerp(targetPos, Math.min(1, dt * 0.35));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.9, 0.06);
      if (position.distanceTo(targetPos) < 6 || stateTimer > 12) setBehavior('scan');
    } else if (state === 'scan') {
      targetPos.set(Math.sin(elapsed * 0.25) * 18, 60 + Math.sin(elapsed * 0.5) * 2.0, -44 + Math.cos(elapsed * 0.2) * 10);
      position.lerp(targetPos, Math.min(1, dt * 0.6));
      scanTarget.set(Math.sin(elapsed * 0.38) * 8.5, 0, -18 + Math.cos(elapsed * 0.28) * 14);
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.85, 0.08);
    } else {
      position.lerp(targetPos, Math.min(1, dt * 0.5));
      downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0, 0.1);
      if (position.distanceTo(targetPos) < 8) group.visible = false;
    }

    cloudMesh.rotation.y += dt * 0.05;
    group.position.set(position.x, position.y + Math.sin(elapsed * 0.55) * 0.6, position.z);
    const dx = playerPos.x - position.x;
    const dz = playerPos.z - position.z;
    group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, state === 'scan' ? THREE.MathUtils.clamp(dz * -0.004, -0.14, 0.14) : 0.05, 0.05);
    group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, THREE.MathUtils.clamp(dx * 0.003, -0.12, 0.12), 0.05);

    const wantBeam = state === 'scan' || state === 'flyover';
    beamStrength = THREE.MathUtils.lerp(beamStrength, wantBeam ? 0.72 + ufoPulse * 0.32 : 0.04, 0.08);
    beamCone.visible = group.visible && beamStrength > 0.1;
    beamUniforms.uTime.value = elapsed;
    beamUniforms.uIntensity.value = beamStrength;

    emitterMat.opacity = wantBeam ? 0.25 + beamStrength * 0.52 : 0.12;
    scanSpot.intensity = wantBeam ? 58 * beamStrength : 0;
    if (!scanSpot.target.parent && group.parent) {
      group.parent.add(scanTargetObj);
      scanSpot.target = scanTargetObj;
    }
    if (state === 'scan') scanTargetObj.position.copy(scanTarget);
    else {
      tmpSpotTarget.set(position.x, 0, position.z);
      scanTargetObj.position.copy(tmpSpotTarget);
    }

    scanInfo.active = wantBeam && group.visible;
    scanInfo.origin.copy(group.position);
    scanInfo.target.copy(scanTargetObj.position);
    scanInfo.downwashStrength = downwashStrength;
  };

  const dispose = () => {
    craftGeo.dispose(); hullMat.dispose();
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
