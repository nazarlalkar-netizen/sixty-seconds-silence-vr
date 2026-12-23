import * as THREE from 'three';
import type { ProceduralTextures } from './textures';
import type { TimeMode } from './types';

export interface StaticBoxColliderDef {
  center: [number, number, number];
  halfExtents: [number, number, number];
}

export interface EnvironmentHandle {
  group: THREE.Group;
  staticColliders: StaticBoxColliderDef[];
  envMap: THREE.Texture;
  update: (elapsed: number, simDelta: number, timeMode: TimeMode, ufoPulse: number) => void;
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function createSkyDome(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number }; uPulse: { value: number } } } {
  const uniforms = {
    uTime: { value: 0 },
    uPulse: { value: 0.4 },
  };

  const geo = new THREE.SphereGeometry(420, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
        float horizon = smoothstep(0.45, 0.56, h);
        float up = clamp(d.y, 0.0, 1.0);

        vec3 nadirCol = vec3(0.03, 0.05, 0.09);
        vec3 horizonCol = vec3(0.11, 0.14, 0.22);
        vec3 zenithCol = vec3(0.015, 0.025, 0.055);

        vec3 col = mix(nadirCol, horizonCol, smoothstep(0.32, 0.52, h));
        col = mix(col, zenithCol, pow(up, 0.65) * horizon);

        // Faint warm dusk band behind city opposite zenith
        float duskBand = exp(-abs(d.y - 0.04) * 14.0);
        float duskAzimuth = smoothstep(-0.6, 0.7, -d.z);
        col += vec3(0.18, 0.095, 0.065) * duskBand * (0.35 + 0.65 * duskAzimuth);

        // Backlit cloud wisps around UFO direction
        vec3 ufoDir = normalize(vec3(0.0, 0.52, -0.85));
        float ufoGlow = pow(max(dot(d, ufoDir), 0.0), 3.6);
        vec2 uv = d.xz / (abs(d.y) + 0.35);
        float cloud = noise(uv * 2.1 + vec2(uTime * 0.008, -uTime * 0.005)) * 0.65
                    + noise(uv * 4.5 - vec2(uTime * 0.012, 0.0)) * 0.35;
        float cloudMask = smoothstep(0.38, 0.85, cloud) * smoothstep(0.02, 0.22, d.y);
        col += vec3(0.08, 0.36, 0.58) * ufoGlow * (0.28 + 0.35 * uPulse);
        col += vec3(0.07, 0.16, 0.26) * cloudMask * (0.4 + ufoGlow * 1.4);

        // Crisp subtle starfield high above horizon
        if (d.y > 0.06) {
          vec2 starUv = floor(vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 190.0);
          float star = hash(starUv);
          float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + star * 62.0);
          float starMask = smoothstep(0.9965, 0.9997, star) * smoothstep(0.08, 0.32, d.y) * (1.0 - cloudMask * 0.8);
          col += vec3(0.75, 0.86, 1.0) * starMask * twinkle * 0.85;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky_dome';
  return { mesh, uniforms };
}

function buildProceduralEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#09101d');

  // Overhead cool UFO cyan softbox
  const ufoPanel = new THREE.Mesh(
    new THREE.CircleGeometry(14, 24),
    new THREE.MeshBasicMaterial({ color: '#47b8eb', side: THREE.DoubleSide }),
  );
  ufoPanel.position.set(0, 12, -16);
  ufoPanel.lookAt(0, 0, 0);
  envScene.add(ufoPanel);

  // Subtle moonlight zenith highlight
  const skyBand = new THREE.Mesh(
    new THREE.SphereGeometry(28, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#1b2c4a', side: THREE.BackSide }),
  );
  envScene.add(skyBand);

  // Warm urban horizon reflection strip
  const horizonGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(24, 24, 4, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: '#4c3525', side: THREE.BackSide }),
  );
  horizonGlow.position.y = -1;
  envScene.add(horizonGlow);

  // Bright warm bulkhead accent reflection
  const warmAccent = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: '#ffae54', side: THREE.DoubleSide }),
  );
  warmAccent.position.set(10, 3, 9);
  warmAccent.lookAt(0, 0, 0);
  envScene.add(warmAccent);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  ufoPanel.geometry.dispose();
  (ufoPanel.material as THREE.Material).dispose();
  skyBand.geometry.dispose();
  (skyBand.material as THREE.Material).dispose();
  horizonGlow.geometry.dispose();
  (horizonGlow.material as THREE.Material).dispose();
  warmAccent.geometry.dispose();
  (warmAccent.material as THREE.Material).dispose();

  return rt.texture;
}

export function createEnvironment(
  renderer: THREE.WebGLRenderer,
  textures: ProceduralTextures,
): EnvironmentHandle {
  const group = new THREE.Group();
  group.name = 'environment_root';
  const staticColliders: StaticBoxColliderDef[] = [];

  const envMap = buildProceduralEnvMap(renderer);

  // Sky dome
  const sky = createSkyDome();
  group.add(sky.mesh);

  // Shared materials
  const deckMat = new THREE.MeshStandardMaterial({
    map: textures.deck.map,
    roughnessMap: textures.deck.roughnessMap,
    bumpMap: textures.deck.bumpMap,
    bumpScale: 0.04,
    roughness: 0.92,
    metalness: 0.14,
  });

  const parapetMat = new THREE.MeshStandardMaterial({
    map: textures.parapet.map,
    roughnessMap: textures.parapet.roughnessMap,
    bumpMap: textures.parapet.bumpMap,
    bumpScale: 0.035,
    roughness: 0.95,
    metalness: 0.05,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#202731',
    roughness: 0.52,
    metalness: 0.78,
  });

  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: '#4e5968',
    roughness: 0.36,
    metalness: 0.85,
  });

  // Main rooftop slab (top surface strictly at y = 0)
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 16), deckMat);
  deckMesh.position.set(0, -0.6, 0);
  deckMesh.receiveShadow = true;
  deckMesh.name = 'rooftop_deck';
  group.add(deckMesh);
  staticColliders.push({ center: [0, -0.6, 0], halfExtents: [8, 0.6, 8] });

  // Lower building core shaft extending downward into fog
  const shaftMat = new THREE.MeshStandardMaterial({
    map: textures.cityFacade.map,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: textures.cityFacade.emissiveMap,
    emissiveIntensity: 0.38,
    roughness: 0.7,
    metalness: 0.25,
  });
  const towerBody = new THREE.Mesh(new THREE.BoxGeometry(16.6, 95, 16.6), shaftMat);
  towerBody.position.set(0, -48.7, 0);
  group.add(towerBody);

  // Rooftop perimeter parapets (front -Z lowered & opened slightly for dramatic vista)
  const addParapet = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), parapetMat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Metal coping cap
    const cap = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.08, 0.06, sz + 0.08), darkSteelMat);
    cap.position.set(x, y + sy / 2 + 0.03, z);
    cap.receiveShadow = true;
    group.add(cap);

    staticColliders.push({
      center: [x, y, z],
      halfExtents: [sx / 2, sy / 2, sz / 2],
    });
  };

  // Back, left, right full parapets
  addParapet(0, 0.52, 7.8, 16, 1.04, 0.42);
  addParapet(-7.8, 0.52, 0, 0.42, 1.04, 15.2);
  addParapet(7.8, 0.52, 0, 0.42, 1.04, 15.2);
  // Front split parapets with central low deck lip + safety rail so city + UFO dominate
  addParapet(-5.2, 0.45, -7.8, 5.6, 0.9, 0.42);
  addParapet(5.2, 0.45, -7.8, 5.6, 0.9, 0.42);
  addParapet(0, 0.16, -7.8, 4.9, 0.32, 0.42);

  // Steel safety rail over center front opening
  const railBarTop = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 5.1, 8), brushedSteelMat);
  railBarTop.rotation.z = Math.PI / 2;
  railBarTop.position.set(0, 1.02, -7.8);
  group.add(railBarTop);
  const railBarMid = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 5.1, 8), brushedSteelMat);
  railBarMid.rotation.z = Math.PI / 2;
  railBarMid.position.set(0, 0.68, -7.8);
  group.add(railBarMid);
  for (const px of [-2.3, -0.75, 0.75, 2.3]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.74, 8), darkSteelMat);
    post.position.set(px, 0.67, -7.8);
    group.add(post);
  }

  // Amber deck corner beacons (warm contrast anchors)
  const amberMat = new THREE.MeshBasicMaterial({ color: '#f5aa42' });
  const beaconPositions: [number, number, number][] = [
    [-7.3, 0.08, -7.3],
    [7.3, 0.08, -7.3],
    [-7.3, 0.08, 7.3],
    [7.3, 0.08, 7.3],
  ];
  for (const [bx, by, bz] of beaconPositions) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.34, 8), darkSteelMat);
    bollard.position.set(bx, by + 0.09, bz);
    group.add(bollard);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.06, 8), amberMat);
    ring.position.set(bx, by + 0.21, bz);
    group.add(ring);
  }

  // HVAC Unit (front-right deck corner)
  const hvacGroup = new THREE.Group();
  hvacGroup.position.set(4.9, 0, -4.6);
  const hvacBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 1.9), brushedSteelMat);
  hvacBody.position.y = 0.675;
  hvacBody.castShadow = true;
  hvacBody.receiveShadow = true;
  hvacGroup.add(hvacBody);
  staticColliders.push({ center: [4.9, 0.675, -4.6], halfExtents: [1.3, 0.675, 0.95] });

  const hvacRim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.14, 16), darkSteelMat);
  hvacRim.position.set(-0.55, 1.42, 0);
  hvacGroup.add(hvacRim);

  const fanGroup = new THREE.Group();
  fanGroup.position.set(-0.55, 1.41, 0);
  const bladeGeo = new THREE.BoxGeometry(1.06, 0.025, 0.14);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(bladeGeo, darkSteelMat);
    blade.rotation.y = (i * Math.PI) / 3;
    fanGroup.add(blade);
  }
  const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), darkSteelMat);
  fanGroup.add(fanHub);
  hvacGroup.add(fanGroup);

  // Side exhaust duct
  const duct = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.55, 0.55), brushedSteelMat);
  duct.position.set(1.6, 0.45, 0.2);
  duct.castShadow = true;
  hvacGroup.add(duct);
  group.add(hvacGroup);

  // Access stairwell bulkhead (back-right)
  const bulkheadGroup = new THREE.Group();
  bulkheadGroup.position.set(4.9, 0, 4.7);
  const bhMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.55, 3.0), parapetMat);
  bhMesh.position.y = 1.275;
  bhMesh.castShadow = true;
  bhMesh.receiveShadow = true;
  bulkheadGroup.add(bhMesh);
  staticColliders.push({ center: [4.9, 1.275, 4.7], halfExtents: [1.7, 1.275, 1.5] });

  const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.05, 0.12), darkSteelMat);
  door.position.set(-0.4, 1.03, -1.52);
  bulkheadGroup.add(door);

  const warmLampMat = new THREE.MeshBasicMaterial({ color: '#ffcf86' });
  const lampFixture = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.12), warmLampMat);
  lampFixture.position.set(-0.4, 2.26, -1.55);
  bulkheadGroup.add(lampFixture);
  const warmLight = new THREE.PointLight('#ffac52', 8.5, 9.5, 1.8);
  warmLight.position.set(-0.4, 2.15, -1.95);
  bulkheadGroup.add(warmLight);
  group.add(bulkheadGroup);

  // Antenna / comm mast (far left edge so it never bisects the colossal UFO!)
  const mastGroup = new THREE.Group();
  mastGroup.position.set(-6.9, 0, -2.2);
  const mastBase = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 1.05), darkSteelMat);
  mastBase.position.y = 0.21;
  mastBase.castShadow = true;
  mastBase.receiveShadow = true;
  mastGroup.add(mastBase);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.12, 8.8, 8), darkSteelMat);
  pole.position.y = 4.6;
  pole.castShadow = true;
  mastGroup.add(pole);
  const crossArm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 0.07), brushedSteelMat);
  crossArm.position.y = 6.5;
  mastGroup.add(crossArm);
  const redBeaconMat = new THREE.MeshBasicMaterial({ color: '#ff3b30' });
  const redBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), redBeaconMat);
  redBeacon.position.y = 9.1;
  mastGroup.add(redBeacon);
  group.add(mastGroup);

  // Subtle floor cables leading toward the front vista
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.2, 0.03, 2.5),
    new THREE.Vector3(-3.0, 0.03, 0.5),
    new THREE.Vector3(-1.9, 0.03, -1.6),
    new THREE.Vector3(-1.75, 0.03, -2.1),
  ]);
  const cableMesh = new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 18, 0.025, 6, false), darkSteelMat);
  group.add(cableMesh);

  // Surrounding Megacity Skyline (single InstancedMesh = 1 draw call!)
  const rng = seededRandom(9001);
  const buildingCount = 110;
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  const bMat = new THREE.MeshStandardMaterial({
    map: textures.cityFacade.map,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: textures.cityFacade.emissiveMap,
    emissiveIntensity: 0.55,
    roughness: 0.78,
    metalness: 0.22,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#0e141f',
    roughness: 0.92,
    metalness: 0.1,
  });
  const skyline = new THREE.InstancedMesh(
    bGeo,
    [bMat, bMat, roofMat, roofMat, bMat, bMat],
    buildingCount,
  );
  skyline.name = 'city_skyline';

  const dummy = new THREE.Object3D();
  const spireBeacons: { mesh: THREE.Mesh; phase: number }[] = [];
  const spireMat = new THREE.MeshBasicMaterial({ color: '#ff3b30' });
  const spireGeo = new THREE.SphereGeometry(0.75, 6, 6);

  for (let i = 0; i < buildingCount; i++) {
    const angle = (i / buildingCount) * Math.PI * 2 + (rng() - 0.5) * 0.14;
    const dist = 56 + Math.pow(rng(), 0.75) * 210;
    // Keep wide visual corridor right under UFO beam slightly lower so beam pierces cleanly
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const isBeamCorridor = Math.abs(x) < 42 && z < -45 && z > -165;

    const w = 10 + rng() * 20;
    const d = 10 + rng() * 20;
    const maxH = isBeamCorridor ? 75 : 130;
    const h = 42 + rng() * maxH;
    const topY = -5 + (rng() - 0.42) * (isBeamCorridor ? 24 : 52);

    dummy.position.set(x, topY - h / 2, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.y = (rng() - 0.5) * 0.25;
    dummy.updateMatrix();
    skyline.setMatrixAt(i, dummy.matrix);

    // Select a dozen tall buildings to have subtle red aviation warning lights
    if (i % 7 === 0 && topY > -8) {
      const beacon = new THREE.Mesh(spireGeo, spireMat);
      beacon.position.set(x, topY + 1.2, z);
      group.add(beacon);
      spireBeacons.push({ mesh: beacon, phase: rng() * Math.PI * 2 });
    }
  }
  skyline.instanceMatrix.needsUpdate = true;
  group.add(skyline);

  // Subtle ambient ground haze plane far below rooftops
  const mistMat = new THREE.MeshBasicMaterial({
    color: '#0e1c30',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mistPlane = new THREE.Mesh(new THREE.CircleGeometry(360, 24), mistMat);
  mistPlane.rotation.x = -Math.PI / 2;
  mistPlane.position.y = -48;
  group.add(mistPlane);

  const update = (elapsed: number, simDelta: number, timeMode: TimeMode, ufoPulse: number) => {
    sky.uniforms.uTime.value = elapsed;
    sky.uniforms.uPulse.value = ufoPulse;

    // HVAC fan only spins when time is moving (freezes eerily when paused!)
    if (timeMode === 'running') {
      fanGroup.rotation.y += simDelta * 7.2;
    } else if (timeMode === 'rewinding') {
      fanGroup.rotation.y -= simDelta * 11.0;
    }

    // Blink red beacons cleanly (also slowed/stilled when frozen? Slight pulse keeps scene alive!)
    const beaconRate = timeMode === 'running' ? 3.2 : 0.7;
    const blink = Math.sin(elapsed * beaconRate) > 0.25;
    redBeacon.visible = blink;
    for (const sb of spireBeacons) {
      sb.mesh.visible = Math.sin(elapsed * 1.9 + sb.phase) > 0.15;
    }

    // Slight warm lamp flicker when running
    warmLight.intensity = 8.2 + Math.sin(elapsed * 17.0) * 0.18 + ufoPulse * 0.6;
  };

  const dispose = () => {
    envMap.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return { group, staticColliders, envMap, update, dispose };
}
