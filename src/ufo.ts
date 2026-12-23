import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { TimeMode } from './types';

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
  update: (
    elapsed: number,
    simDelta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPulse: number,
  ) => void;
  dispose: () => void;
}

export function createRealisticUfo(textures: ProceduralTextures): UfoHandle {
  const group = new THREE.Group();
  group.name = 'monolith_ufo';

  // Seamless dark-titanium craft reflecting night sky & city (zero cartoon neon rings!)
  const hullMat = new THREE.MeshPhysicalMaterial({
    map: textures.ufoMetal.map,
    normalMap: textures.ufoMetal.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: textures.ufoMetal.roughnessMap,
    color: '#343c48',
    roughness: 0.32,
    metalness: 0.86,
    clearcoat: 0.78,
    clearcoatRoughness: 0.16,
  });

  // Sculpted seamless lathe silhouette (modern UAP / monolithic saucer profile)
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
  const craftGeo = new THREE.LatheGeometry(profile, 48);
  const craftMesh = new THREE.Mesh(craftGeo, hullMat);
  craftMesh.castShadow = true;
  group.add(craftMesh);

  // Smooth recessed underside optical aperture glow (soft radial falloff, zero donut clipping!)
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

  // Subtle heat-haze / gravitational distortion shell wrapping hull
  const hazeUniforms = { uTime: { value: 0 }, uPulse: { value: 0.3 } };
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: hazeUniforms,
    transparent: true,
    depthWrite: false,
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
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 3.4);
        float shimmer = 0.55 + 0.45 * sin(vPos.x * 0.45 + vPos.z * 0.35 + uTime * 5.2);
        float alpha = rim * shimmer * (0.08 + uPulse * 0.14);
        gl_FragColor = vec4(0.68, 0.78, 0.88, alpha);
      }
    `,
  });
  const hazeShell = new THREE.Mesh(craftGeo, hazeMat);
  hazeShell.scale.set(1.06, 1.14, 1.06);
  group.add(hazeShell);

  // Volumetric searchlight cone descending downward (real light + soft fog scatter)
  const beamUniforms = { uTime: { value: 0 }, uIntensity: { value: 0.0 } };
  const beamMat = new THREE.ShaderMaterial({
    uniforms: beamUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.7);
        float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float dust = 0.78 + 0.22 * sin(vUv.y * 32.0 + uTime * 2.1);
        float alpha = edge * vert * dust * uIntensity * 0.26;
        gl_FragColor = vec4(0.76, 0.86, 0.96, alpha);
      }
    `,
  });
  const beamCone = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 13.5, 36, 28, 1, true), beamMat);
  beamCone.position.y = -21;
  beamCone.visible = false;
  group.add(beamCone);

  // Real shadow-casting SpotLight scanning rooftops!
  const scanSpot = new THREE.SpotLight('#d4e6f8', 0, 56, Math.PI * 0.16, 0.65, 1.25);
  scanSpot.position.set(0, -3.5, 0);
  scanSpot.castShadow = false; // enabled dynamically only when actively scanning to guard Quest 3 FPS!
  scanSpot.shadow.mapSize.set(512, 512);
  scanSpot.shadow.bias = -0.001;
  group.add(scanSpot);
  const scanTargetObj = new THREE.Object3D();
  group.parent?.add(scanTargetObj);

  // Behavioral state machine (smooth patrol + uncanny sharp "Tic-Tac" shifts!)
  let state: UfoBehaviorState = 'patrol';
  const position = new THREE.Vector3(-8, 18, -62);
  group.position.copy(position);
  const targetPos = new THREE.Vector3(10, 17, -58);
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
      targetPos.set(18, 31, -46);
    } else if (next === 'hidden') {
      targetPos.set(-80, 78, -140);
    }
  };

  const scanInfo: UfoScanInfo = {
    active: false,
    origin: new THREE.Vector3(),
    target: new THREE.Vector3(),
    radius: 7.5,
    downwashStrength: 0,
  };

  const update = (
    elapsed: number,
    simDelta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPulse: number,
  ) => {
    const dt = timeMode === 'frozen' ? 0 : timeMode === 'rewinding' ? -Math.min(simDelta, 0.05) * 0.6 : Math.min(simDelta, 0.05);
    const absDt = Math.abs(dt);

    if (timeMode === 'running') {
      stateTimer += absDt;
      shiftTimer += absDt;

      if (state === 'patrol') {
        if (shiftTimer > 5.5) {
          shiftTimer = 0;
          // Uncanny sharp silent direction jump across the night skyline
          targetPos.set(
            (Math.random() - 0.5) * 76,
            26 + Math.random() * 18,
            -28 - Math.random() * 52,
          );
        }
        position.lerp(targetPos, Math.min(1, absDt * 0.85));
        downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.12, 0.08);
      } else if (state === 'flyover') {
        position.lerp(targetPos, Math.min(1, absDt * 0.62));
        downwashStrength = THREE.MathUtils.lerp(downwashStrength, 1.0, 0.1);
        if (position.distanceTo(targetPos) < 4 || stateTimer > 8.5) {
          setBehavior('scan');
        }
      } else if (state === 'scan') {
        // Hover ominously over main plaza / bridge chasm sweeping searchlight across roofs
        const hoverX = Math.sin(elapsed * 0.42) * 14;
        const hoverZ = -18 + Math.cos(elapsed * 0.35) * 7;
        targetPos.set(hoverX, 22 + Math.sin(elapsed * 0.7) * 1.4, hoverZ);
        position.lerp(targetPos, Math.min(1, absDt * 1.3));
        scanTarget.set(
          Math.sin(elapsed * 0.65) * 8.5 + playerPos.x * 0.25,
          0,
          -14 + Math.cos(elapsed * 0.55) * 14,
        );
        downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0.85, 0.1);
      } else if (state === 'hidden') {
        position.lerp(targetPos, Math.min(1, absDt * 0.9));
        downwashStrength = THREE.MathUtils.lerp(downwashStrength, 0, 0.1);
      }
    }

    // Subtle organic hover heave
    group.position.set(position.x, position.y + Math.sin(elapsed * 0.8) * 0.35, position.z);

    // Tilt monolith slightly toward movement / player for ominous presence
    const dx = playerPos.x - position.x;
    const dz = playerPos.z - position.z;
    const targetPitch = state === 'scan' ? THREE.MathUtils.clamp(dz * -0.008, -0.22, 0.22) : 0.08;
    const targetRoll = THREE.MathUtils.clamp(dx * 0.006, -0.18, 0.18);
    group.rotation.x = THREE.MathUtils.lerp(group.rotation.x, targetPitch, 0.08);
    group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, targetRoll, 0.08);

    // Searchlight activation & shadows
    const wantBeam = state === 'scan' || state === 'flyover';
    beamStrength = THREE.MathUtils.lerp(beamStrength, wantBeam ? 0.75 + ufoPulse * 0.35 : 0.08, 0.1);
    beamCone.visible = beamStrength > 0.09;
    beamUniforms.uTime.value = elapsed * (timeMode === 'frozen' ? 0 : 1);
    beamUniforms.uIntensity.value = beamStrength;
    hazeUniforms.uTime.value = elapsed * (timeMode === 'frozen' ? 0 : 1);
    hazeUniforms.uPulse.value = ufoPulse;

    emitterMat.opacity = 0.28 + beamStrength * 0.68;
    scanSpot.intensity = wantBeam ? 38 * beamStrength : 0;
    scanSpot.castShadow = state === 'scan';
    if (!scanSpot.target.parent && group.parent) {
      group.parent.add(scanTargetObj);
      scanSpot.target = scanTargetObj;
    }
    scanTargetObj.position.copy(state === 'scan' ? scanTarget : new THREE.Vector3(position.x, 0, position.z));

    scanInfo.active = wantBeam;
    scanInfo.origin.copy(group.position);
    scanInfo.target.copy(scanTargetObj.position);
    scanInfo.downwashStrength = downwashStrength;
  };

  const dispose = () => {
    craftGeo.dispose();
    hullMat.dispose();
    hazeMat.dispose();
    beamCone.geometry.dispose();
    beamMat.dispose();
    emitterMat.dispose();
  };

  return {
    group,
    position,
    getState: () => state,
    setBehavior,
    getScanInfo: () => scanInfo,
    getDistanceTo: (pos: THREE.Vector3) => group.position.distanceTo(pos),
    update,
    dispose,
  };
}
