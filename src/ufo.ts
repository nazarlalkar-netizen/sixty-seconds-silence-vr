import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { TimeMode } from './types';

export interface UfoHandle {
  group: THREE.Group;
  coreWorldPosition: THREE.Vector3;
  update: (elapsed: number, simDelta: number, timeMode: TimeMode, ufoPulse: number) => void;
  dispose: () => void;
}

export function createColossalUfo(textures: ProceduralTextures): UfoHandle {
  const group = new THREE.Group();
  group.name = 'colossal_ufo';

  // Positioned high ahead over the city skyline for dramatic megalophobia scale
  group.position.set(0, 56, -124);
  group.rotation.x = 0.24; // tilted subtly toward player so rings & core loom overhead

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.alienHull.map,
    roughnessMap: textures.alienHull.roughnessMap,
    bumpMap: textures.alienHull.bumpMap,
    bumpScale: 0.25,
    emissive: new THREE.Color('#47cfff'),
    emissiveMap: textures.alienHull.emissiveMap,
    emissiveIntensity: 1.35,
    roughness: 0.38,
    metalness: 0.85,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: '#0e141f',
    roughness: 0.36,
    metalness: 0.92,
  });

  const accentNavCyan = new THREE.MeshBasicMaterial({ color: '#6ee2ff' });
  const accentNavAmber = new THREE.MeshBasicMaterial({ color: '#f5a840' });
  const accentNavCrimson = new THREE.MeshBasicMaterial({ color: '#ff4e42' });

  // 1. Multi-layered armored mothership saucer core hull
  const upperCarapace = new THREE.Mesh(
    new THREE.CylinderGeometry(18, 52, 16, 36, 1),
    hullMat,
  );
  upperCarapace.position.y = 14;
  group.add(upperCarapace);

  const upperCrown = new THREE.Mesh(
    new THREE.SphereGeometry(20, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
    darkTrimMat,
  );
  upperCrown.scale.set(1.1, 0.52, 1.1);
  upperCrown.position.y = 21;
  group.add(upperCrown);

  const mainDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(58, 48, 8.5, 42, 1),
    hullMat,
  );
  mainDisc.position.y = 4.2;
  group.add(mainDisc);

  const underChassis = new THREE.Mesh(
    new THREE.CylinderGeometry(42, 22, 11.5, 36, 1),
    hullMat,
  );
  underChassis.position.y = -4.8;
  group.add(underChassis);

  // Heavy brutalist radial armor ribs spanning across the underside
  const ribGeo = new THREE.BoxGeometry(3.8, 3.8, 34);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rib = new THREE.Mesh(ribGeo, darkTrimMat);
    rib.position.set(Math.sin(a) * 32, -2.5, Math.cos(a) * 32);
    rib.rotation.y = a;
    rib.rotation.x = 0.24;
    group.add(rib);
  }

  // 2. Three counter-rotating articulated megastructure rings
  const ringInner = new THREE.Group();
  ringInner.position.y = -6.8;
  const innerTorus = new THREE.Mesh(new THREE.TorusGeometry(23, 1.75, 10, 48), darkTrimMat);
  innerTorus.rotation.x = Math.PI / 2;
  ringInner.add(innerTorus);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const node = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 5.2), hullMat);
    node.position.set(Math.sin(a) * 23.2, 0, Math.cos(a) * 23.2);
    node.rotation.y = a;
    ringInner.add(node);
    const pip = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 0.45), accentNavCyan);
    pip.position.set(Math.sin(a) * 25.9, -0.3, Math.cos(a) * 25.9);
    pip.rotation.y = a;
    ringInner.add(pip);
  }
  group.add(ringInner);

  const ringMid = new THREE.Group();
  ringMid.position.y = 0.5;
  const midTorus = new THREE.Mesh(new THREE.TorusGeometry(59.5, 2.1, 10, 64), hullMat);
  midTorus.rotation.x = Math.PI / 2;
  ringMid.add(midTorus);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.8, 8.2), darkTrimMat);
    fin.position.set(Math.sin(a) * 61.5, -0.6, Math.cos(a) * 61.5);
    fin.rotation.y = a;
    ringMid.add(fin);
    if (i % 2 === 0) {
      const navLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.65, 8, 6),
        i % 4 === 0 ? accentNavAmber : accentNavCrimson,
      );
      navLight.position.set(Math.sin(a) * 65.8, -1.6, Math.cos(a) * 65.8);
      ringMid.add(navLight);
    }
  }
  group.add(ringMid);

  const ringOuter = new THREE.Group();
  ringOuter.position.y = 5.2;
  // Continuous colossal outer structural halo ring (solid manifold silhouette, zero open tube caps!)
  const outerSpine = new THREE.Mesh(
    new THREE.TorusGeometry(78, 2.35, 10, 72),
    darkTrimMat,
  );
  outerSpine.rotation.x = Math.PI / 2;
  ringOuter.add(outerSpine);

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = Math.cos(a) * 78;
    const z = Math.sin(a) * 78;

    // Armored segment collar wrapping the halo spine
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.4, 15.0), hullMat);
    pylon.position.set(x, -0.6, z);
    pylon.rotation.y = -a;
    ringOuter.add(pylon);

    // Underside glowing cyan navigation slit
    const navStrip = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.52, 1.1), accentNavCyan);
    navStrip.position.set(x, -3.05, z);
    navStrip.rotation.y = -a + Math.PI / 2;
    ringOuter.add(navStrip);

    // Subtle radial tie-beams anchoring every other outer node into the mothership core
    if (i % 2 === 0) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(20, 1.6, 2.4), darkTrimMat);
      spoke.position.set(Math.cos(a) * 67, -1.2, Math.sin(a) * 67);
      spoke.rotation.y = -a;
      ringOuter.add(spoke);
    }
  }
  group.add(ringOuter);

  // 3. Pulsating central energy core (custom Fresnel + turbulent plasma shader)
  const coreUniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0.5 },
    uModeColor: { value: new THREE.Color('#47d5ff') },
  };
  const coreMat = new THREE.ShaderMaterial({
    uniforms: coreUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      uniform vec3 uModeColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;

      void main() {
        float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.2);
        float bands = 0.5 + 0.5 * sin(vPos.y * 0.9 - uTime * 3.4 + sin(vPos.x * 0.6 + uTime));
        vec3 innerWhite = vec3(0.92, 0.98, 1.0);
        vec3 col = mix(uModeColor * (0.75 + 0.85 * uPulse), innerWhite, smoothstep(0.15, 0.9, ndotv) * (0.55 + 0.35 * bands));
        col += uModeColor * fresnel * (1.2 + uPulse * 1.1);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(12.2, 28, 20), coreMat);
  coreMesh.position.y = -8.8;
  coreMesh.scale.set(1, 0.62, 1);
  group.add(coreMesh);

  // Soft outer corona sprite around energy core (single cheap quad!)
  const coronaMat = new THREE.SpriteMaterial({
    map: textures.glowSprite,
    color: '#63dcff',
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const corona = new THREE.Sprite(coronaMat);
  corona.position.y = -11.5;
  corona.scale.set(66, 66, 1);
  group.add(corona);

  // 4. Nested volumetric translucent tractor beam descending straight down into city fog
  const beamUniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0.5 },
    uColor: { value: new THREE.Color('#47d0ff') },
  };
  const makeBeamMat = (opacityBoost: number) =>
    new THREE.ShaderMaterial({
      uniforms: {
        ...beamUniforms,
        uOpacity: { value: opacityBoost },
      },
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
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uPulse;
        uniform float uOpacity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;

        void main() {
          // Soft Fresnel edge falloff so cone edges never look sharp
          float edge = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.65);
          // Fade smoothly from top core mouth down to mist
          float vert = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
          float topBoost = 0.65 + 0.55 * vUv.y;
          // Traveling energy rings sweeping downward
          float wave = 0.72 + 0.28 * sin(vUv.y * 28.0 + uTime * 2.2);
          float ribs = 0.82 + 0.18 * sin(vUv.x * 37.699 + uTime * 0.4);
          float alpha = edge * vert * topBoost * wave * ribs * uOpacity * (0.65 + 0.65 * uPulse);
          vec3 col = mix(uColor, vec3(0.85, 0.97, 1.0), smoothstep(0.75, 1.0, vUv.y) * 0.5);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

  const beamOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(11.5, 34, 118, 28, 1, true),
    makeBeamMat(0.22),
  );
  beamOuter.position.y = -68;
  group.add(beamOuter);

  const beamInner = new THREE.Mesh(
    new THREE.CylinderGeometry(4.8, 12.5, 118, 22, 1, true),
    makeBeamMat(0.36),
  );
  beamInner.position.y = -68;
  group.add(beamInner);

  // Rising ionized dust motes inside the beam shaft
  const moteCount = 140;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSpeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const t = Math.random();
    const r = (4 + t * 22) * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    motePositions[i * 3] = Math.cos(theta) * r;
    motePositions[i * 3 + 1] = -120 + (1 - t) * 108;
    motePositions[i * 3 + 2] = Math.sin(theta) * r;
    moteSpeeds[i] = 2.5 + Math.random() * 6.5;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    map: textures.glowSprite,
    color: '#9ee8ff',
    size: 2.3,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  group.add(motes);

  // World position cache for dynamic rooftop lighting sync
  const coreWorldPosition = new THREE.Vector3();
  coreMesh.getWorldPosition(coreWorldPosition);

  const baseColor = new THREE.Color('#47d5ff');
  const runningColor = new THREE.Color('#80ecff');
  const rewindColor = new THREE.Color('#f7b552');

  const update = (elapsed: number, simDelta: number, timeMode: TimeMode, ufoPulse: number) => {
    // Subtle ominous levitation heave
    group.position.y = 56 + Math.sin(elapsed * 0.28) * 1.45;
    group.rotation.z = Math.sin(elapsed * 0.19) * 0.014;

    // Counter-rotating rings (accelerate slightly during running/rewinding, creep eerily when frozen!)
    const speedFactor = timeMode === 'running' ? 1.55 : timeMode === 'rewinding' ? -2.4 : 0.32;
    const step = Math.max(0.0005, Math.abs(simDelta)) * Math.sign(speedFactor) * Math.abs(speedFactor);

    ringInner.rotation.y += step * 0.42;
    ringMid.rotation.y -= step * 0.16;
    ringOuter.rotation.y += step * 0.065;

    // Update shaders
    const targetColor =
      timeMode === 'rewinding' ? rewindColor : timeMode === 'running' ? runningColor : baseColor;
    coreUniforms.uModeColor.value.lerp(targetColor, 0.08);
    beamUniforms.uColor.value.lerp(targetColor, 0.08);
    coreUniforms.uTime.value = elapsed;
    coreUniforms.uPulse.value = ufoPulse;
    beamUniforms.uTime.value = elapsed * (timeMode === 'rewinding' ? -1.5 : timeMode === 'running' ? 1.25 : 0.45);
    beamUniforms.uPulse.value = ufoPulse;

    hullMat.emissiveIntensity = 0.65 + ufoPulse * 0.95;
    coronaMat.opacity = 0.42 + ufoPulse * 0.45;
    const cs = 58 + ufoPulse * 20;
    corona.scale.set(cs, cs, 1);

    // Move dust motes vertically through beam
    const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const moteScale = timeMode === 'running' ? 1.4 : timeMode === 'rewinding' ? -1.8 : 0.16;
    for (let i = 0; i < moteCount; i++) {
      let y = arr[i * 3 + 1] + moteSpeeds[i] * simDelta * moteScale;
      if (y > -12) y = -120;
      if (y < -120) y = -12;
      arr[i * 3 + 1] = y;
    }
    posAttr.needsUpdate = true;

    coreMesh.getWorldPosition(coreWorldPosition);
  };

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Sprite) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return { group, coreWorldPosition, update, dispose };
}
