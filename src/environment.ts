import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ProceduralTextures } from './textures';
import type { StaticBoxColliderDef, WalkableZone } from './types';

export interface EnvironmentHandle {
  group: THREE.Group;
  staticColliders: StaticBoxColliderDef[];
  walkableZones: WalkableZone[];
  beaconButtonMeshes: THREE.Mesh[];
  beaconWorldPos: THREE.Vector3;
  electricalBoxPos: THREE.Vector3;
  ventSteamPos: THREE.Vector3;
  setBeaconState: (state: 'idle' | 'ready' | 'active') => void;
  setRooftopLightsOn: (on: boolean) => void;
  envMap: THREE.Texture;
  sampleGroundHeight: (x: number, z: number) => number;
  isPositionBlocked: (x: number, z: number, radius: number) => boolean;
  update: (elapsed: number, simDelta: number, ufoPulse: number) => void;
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
    uPulse: { value: 0.25 },
  };
  const geo = new THREE.SphereGeometry(480, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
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
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float up = clamp(d.y, 0.0, 1.0);
        // Grounded cinematic overcast twilight sky (desaturated slate & sodium city bounce)
        vec3 nadirCol = vec3(0.025, 0.03, 0.042);
        vec3 horizonCol = vec3(0.088, 0.095, 0.118);
        vec3 zenithCol = vec3(0.015, 0.022, 0.036);

        vec3 col = mix(nadirCol, horizonCol, smoothstep(-0.18, 0.05, d.y));
        col = mix(col, zenithCol, pow(up, 0.62));

        // Faint warm sodium-vapor smog near skyline horizon
        float smog = exp(-abs(d.y - 0.02) * 16.0);
        col += vec3(0.09, 0.062, 0.042) * smog;

        // Heavy brooding night cloud layer
        vec2 uv = d.xz / (abs(d.y) + 0.34);
        float c1 = noise(uv * 1.9 + vec2(uTime * 0.008, uTime * 0.003));
        float c2 = noise(uv * 4.2 - vec2(uTime * 0.013, 0.0));
        float cloud = smoothstep(0.35, 0.88, c1 * 0.65 + c2 * 0.35);
        col += vec3(0.042, 0.052, 0.068) * cloud * smoothstep(0.0, 0.25, d.y) * (1.0 + uPulse * 0.25);

        // Faint scattered stars only in thin cloud gaps
        if (d.y > 0.12) {
          vec2 starUv = floor(vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 210.0);
          float star = hash(starUv);
          float mask = smoothstep(0.9975, 0.9998, star) * (1.0 - cloud * 0.92) * smoothstep(0.12, 0.38, d.y);
          col += vec3(0.75, 0.82, 0.92) * mask * 0.7;
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'realistic_sky_dome';
  return { mesh, uniforms };
}

function buildProceduralEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#161e2a');

  const moonSoftbox = new THREE.Mesh(
    new THREE.CircleGeometry(10, 20),
    new THREE.MeshBasicMaterial({ color: '#9ab4cf', side: THREE.DoubleSide }),
  );
  moonSoftbox.position.set(-14, 18, 12);
  moonSoftbox.lookAt(0, 0, 0);
  envScene.add(moonSoftbox);

  const cityBand = new THREE.Mesh(
    new THREE.CylinderGeometry(24, 24, 5.4, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: '#564334', side: THREE.BackSide }),
  );
  cityBand.position.y = -1.2;
  envScene.add(cityBand);

  const sodiumAccent = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 3),
    new THREE.MeshBasicMaterial({ color: '#ffb56c', side: THREE.DoubleSide }),
  );
  sodiumAccent.position.set(12, 2.5, 10);
  sodiumAccent.lookAt(0, 0, 0);
  envScene.add(sodiumAccent);

  const rt = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return rt.texture;
}

export function createEnvironment(
  renderer: THREE.WebGLRenderer,
  textures: ProceduralTextures,
): EnvironmentHandle {
  const group = new THREE.Group();
  group.name = 'expanded_rooftop_complex';

  const staticColliders: StaticBoxColliderDef[] = [];
  const blockingBoxes2D: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];

  const envMap = buildProceduralEnvMap(renderer);
  const sky = createSkyDome();
  group.add(sky.mesh);

  // Walkable floor definitions (used for VR thumbstick/teleport & rain shelter!)
  const walkableZones: WalkableZone[] = [
    { id: 'main_roof', minX: -8.1, maxX: 8.1, minZ: -8.1, maxZ: 8.1, floorY: 0 },
    { id: 'shack_interior', minX: 2.35, maxX: 7.35, minZ: 2.0, maxZ: 7.1, floorY: 0, roofY: 2.75 },
    { id: 'bridge', minX: -1.45, maxX: 1.45, minZ: -18.7, maxZ: -7.9, floorY: 0 },
    { id: 'helipad_roof', minX: -10.1, maxX: 10.1, minZ: -36.1, maxZ: -18.7, floorY: 0 },
    { id: 'lower_terrace', minX: -15.4, maxX: -8.6, minZ: -4.9, maxZ: 5.9, floorY: -1.5 },
  ];

  // Shared realistic PBR materials with clearcoat rain sheen & normal maps!
  const wetDeckMat = new THREE.MeshPhysicalMaterial({
    map: textures.asphaltWet.map,
    normalMap: textures.asphaltWet.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.asphaltWet.roughnessMap,
    roughness: 0.9,
    metalness: 0.08,
    clearcoat: 0.65,
    clearcoatRoughness: 0.22,
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteWall.map,
    normalMap: textures.concreteWall.normalMap,
    roughnessMap: textures.concreteWall.roughnessMap,
    roughness: 0.92,
    metalness: 0.05,
  });

  const brickMat = new THREE.MeshStandardMaterial({
    map: textures.brick.map,
    normalMap: textures.brick.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: textures.brick.roughnessMap,
    roughness: 0.95,
    metalness: 0.02,
  });

  const rustedSteelMat = new THREE.MeshStandardMaterial({
    map: textures.rustedMetal.map,
    normalMap: textures.rustedMetal.normalMap,
    roughnessMap: textures.rustedMetal.roughnessMap,
    roughness: 0.62,
    metalness: 0.82,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1b2026',
    roughness: 0.45,
    metalness: 0.86,
  });

  const shaftMat = new THREE.MeshStandardMaterial({
    map: textures.cityFacade.map,
    emissive: new THREE.Color('#d8e2ec'),
    emissiveMap: textures.cityFacade.emissiveMap,
    emissiveIntensity: 0.14,
    roughness: 0.88,
    metalness: 0.12,
  });

  const mergedBuckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; castShadow: boolean; receiveShadow: boolean }>();
  const pushStaticGeo = (
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = true,
  ) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.translate(x, y, z);
    let bucket = mergedBuckets.get(mat);
    if (!bucket) {
      bucket = { geos: [], castShadow: false, receiveShadow: false };
      mergedBuckets.set(mat, bucket);
    }
    bucket.geos.push(g);
    if (castShadow) bucket.castShadow = true;
    if (receiveShadow) bucket.receiveShadow = true;
    geo.dispose();
  };

  const addSolidBox = (
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    mat: THREE.Material,
    blockWalk = true,
    castShadow = true,
  ) => {
    pushStaticGeo(new THREE.BoxGeometry(sx, sy, sz), x, y, z, mat, castShadow, true);
    staticColliders.push({ center: [x, y, z], halfExtents: [sx / 2, sy / 2, sz / 2] });
    if (blockWalk) {
      blockingBoxes2D.push({ minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2 });
    }
  };

  // Baked subtle AO darkening strips along shack floor-wall seams
  const aoMat = new THREE.MeshBasicMaterial({ color: '#040609', transparent: true, opacity: 0.5, depthWrite: false });
  pushStaticGeo(new THREE.PlaneGeometry(5.6, 0.55).rotateX(-Math.PI / 2), 4.9, 0.055, 7.12, aoMat, false, false);
  pushStaticGeo(new THREE.PlaneGeometry(5.6, 0.55).rotateX(-Math.PI / 2), 4.9, 0.055, 2.08, aoMat, false, false);
  pushStaticGeo(new THREE.PlaneGeometry(0.55, 5.4).rotateX(-Math.PI / 2), 7.3, 0.055, 4.6, aoMat, false, false);

  // --- 1. MAIN ROOFTOP (17m x 17m, y = 0) ---
  addSolidBox(0, -0.6, 0, 17, 1.2, 17, wetDeckMat, false, false);
  pushStaticGeo(new THREE.BoxGeometry(17.4, 92, 17.4), 0, -47.2, 0, shaftMat, false, false);

  addSolidBox(0, 0.52, 8.3, 17, 1.04, 0.42, concreteMat, true, false);
  addSolidBox(8.3, 0.52, 0, 0.42, 1.04, 16.2, concreteMat, true, false);
  addSolidBox(-5.1, 0.52, -8.3, 6.8, 1.04, 0.42, concreteMat, true, false);
  addSolidBox(5.1, 0.52, -8.3, 6.8, 1.04, 0.42, concreteMat, true, false);
  addSolidBox(-8.3, 0.52, -4.7, 0.42, 1.04, 7.2, concreteMat, true, false);
  addSolidBox(-8.3, 0.52, 5.1, 0.42, 1.04, 6.4, concreteMat, true, false);

  // --- 2. ENTERABLE INDUSTRIAL SHACK (dark weathered metal cladding — ZERO red brick!) ---
  pushStaticGeo(new THREE.BoxGeometry(5.5, 0.06, 5.6), 4.9, 0.02, 4.6, concreteMat, false, true);

  addSolidBox(4.9, 1.38, 7.4, 5.6, 2.76, 0.34, brickMat, true, true);
  addSolidBox(7.6, 1.38, 4.6, 0.34, 2.76, 5.8, brickMat, true, true);
  addSolidBox(4.9, 1.38, 1.8, 5.6, 2.76, 0.34, brickMat, true, true);
  addSolidBox(2.2, 1.38, 2.45, 0.34, 2.76, 1.3, brickMat, true, true);
  addSolidBox(2.2, 1.38, 6.15, 0.34, 2.76, 2.5, brickMat, true, true);
  addSolidBox(2.2, 2.48, 4.0, 0.34, 0.56, 1.9, concreteMat, false, false);
  addSolidBox(4.9, 2.86, 4.6, 6.0, 0.24, 6.2, darkSteelMat, false, false);
  // Roof parapet trim + interior desk
  addSolidBox(6.1, 0.42, 5.1, 1.1, 0.84, 2.2, darkSteelMat, true, false);

  // Procedural animated static/radar canvas screen mounted on desk wall
  const staticCanvas = document.createElement('canvas');
  staticCanvas.width = 160;
  staticCanvas.height = 100;
  const staticCtx = staticCanvas.getContext('2d')!;
  const staticTex = new THREE.CanvasTexture(staticCanvas);
  staticTex.colorSpace = THREE.SRGBColorSpace;
  const wallScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.68),
    new THREE.MeshBasicMaterial({ map: staticTex }),
  );
  wallScreen.position.set(7.38, 1.56, 4.55);
  wallScreen.rotation.y = -Math.PI / 2;
  group.add(wallScreen);

  // Shack & doorway emergency lights (shut off in Act 2 when UFO emerges!)
  const shackBulbMat = new THREE.MeshBasicMaterial({ color: '#ffcb80' });
  const shackBulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.14), shackBulbMat);
  shackBulb.position.set(4.9, 2.68, 4.6);
  group.add(shackBulb);
  const shackLight = new THREE.PointLight('#ffaa55', 10.5, 11.5, 1.6);
  shackLight.position.set(4.9, 2.45, 4.6);
  group.add(shackLight);

  const doorLampMat = new THREE.MeshBasicMaterial({ color: '#ffb86b' });
  const doorLamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.38), doorLampMat);
  doorLamp.position.set(1.98, 2.32, 4.0);
  group.add(doorLamp);
  const doorGlow = new THREE.PointLight('#ffaa55', 6.5, 8.5, 1.8);
  doorGlow.position.set(1.55, 2.15, 4.0);
  group.add(doorGlow);

  // Electrical junction box & conduit (batched into darkSteelMat/rustedSteelMat!)
  pushStaticGeo(new THREE.BoxGeometry(0.18, 0.48, 0.36), 1.94, 1.32, 2.3, darkSteelMat, false, false);
  pushStaticGeo(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 6), 1.96, 2.08, 2.3, rustedSteelMat, false, false);
  const elecFaultMat = new THREE.MeshBasicMaterial({ color: '#e63a2e' });
  const elecFaultLed = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), elecFaultMat);
  elecFaultLed.position.set(1.84, 1.44, 2.3);
  group.add(elecFaultLed);
  const electricalBoxPos = new THREE.Vector3(1.82, 1.32, 2.3);

  // --- 3. HVAC UNIT & ANTENNA MAST ---
  addSolidBox(4.8, 0.68, -4.6, 2.6, 1.36, 1.9, rustedSteelMat, true, false);
  const fanGroup = new THREE.Group();
  fanGroup.position.set(4.2, 1.42, -4.6);
  const bladeGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const bg = new THREE.BoxGeometry(1.12, 0.025, 0.14);
    bg.rotateY((i * Math.PI) / 3);
    bladeGeos.push(bg.index ? bg.toNonIndexed() : bg);
  }
  const mergedFan = mergeGeometries(bladeGeos, false);
  for (const bg of bladeGeos) bg.dispose();
  if (mergedFan) fanGroup.add(new THREE.Mesh(mergedFan, darkSteelMat));
  group.add(fanGroup);
  const ventSteamPos = new THREE.Vector3(4.2, 1.52, -4.6);

  // Overhead cables & antenna mast (batched!)
  addSolidBox(-6.8, 0.22, -5.8, 1.0, 0.44, 1.0, darkSteelMat, true, false);
  pushStaticGeo(new THREE.CylinderGeometry(0.055, 0.11, 8.2, 6), -6.8, 4.5, -5.8, darkSteelMat, false, false);
  const mastBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: '#e63a2e' }));
  mastBeacon.position.set(-6.8, 8.72, -5.8);
  group.add(mastBeacon);

  // --- 4. METAL CATWALK BRIDGE ---
  addSolidBox(0, -0.15, -13.5, 3.4, 0.3, 10.6, rustedSteelMat, false, false);
  for (const sx of [-1.62, 1.62]) {
    addSolidBox(sx, 0.56, -13.5, 0.08, 1.02, 10.4, darkSteelMat, true, false);
    pushStaticGeo(new THREE.BoxGeometry(0.09, 0.06, 10.6), sx, 1.08, -13.5, rustedSteelMat, false, false);
  }

  // --- 5. NEIGHBORING ROOFTOP & HELIPAD ---
  const helipadDeckMat = new THREE.MeshPhysicalMaterial({
    map: textures.helipad.map,
    normalMap: textures.helipad.normalMap,
    roughnessMap: textures.helipad.roughnessMap,
    roughness: 0.9,
    metalness: 0.06,
    clearcoat: 0.58,
    clearcoatRoughness: 0.24,
  });
  addSolidBox(0, -0.6, -27.5, 21, 1.2, 18, helipadDeckMat, false, false);
  pushStaticGeo(new THREE.BoxGeometry(21.4, 92, 18.4), 0, -47.2, -27.5, shaftMat, false, false);

  addSolidBox(0, 0.45, -36.3, 21, 0.9, 0.42, concreteMat, true, false);
  addSolidBox(-10.3, 0.45, -27.5, 0.42, 0.9, 17.6, concreteMat, true, false);
  addSolidBox(10.3, 0.45, -27.5, 0.42, 0.9, 17.6, concreteMat, true, false);
  addSolidBox(-6.1, 0.45, -18.7, 8.8, 0.9, 0.42, concreteMat, true, false);
  addSolidBox(6.1, 0.45, -18.7, 8.8, 0.9, 0.42, concreteMat, true, false);

  const amberDotMat = new THREE.MeshBasicMaterial({ color: '#c4863c' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pushStaticGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.09, 6), Math.cos(a) * 7.8, 0.05, -27.5 + Math.sin(a) * 7.8, amberDotMat, false, false);
  }

  // Signal Transmitter Console (base & dish batched into static geometry!)
  const beaconGroup = new THREE.Group();
  beaconGroup.position.set(-5.2, 0, -29.8);
  beaconGroup.rotation.y = 0.52;
  const bBaseGeo = new THREE.BoxGeometry(1.1, 1.05, 0.72);
  bBaseGeo.translate(0, 0.525, 0);
  bBaseGeo.rotateY(0.52);
  pushStaticGeo(bBaseGeo, -5.2, 0, -29.8, darkSteelMat, false, true);
  const bDishGeo = new THREE.CylinderGeometry(0.55, 0.14, 0.35, 12);
  bDishGeo.rotateX(-0.7);
  bDishGeo.translate(0, 1.65, -0.15);
  bDishGeo.rotateY(0.52);
  pushStaticGeo(bDishGeo, -5.2, 0, -29.8, rustedSteelMat, false, true);
  const beaconLedMat = new THREE.MeshBasicMaterial({ color: '#d89b44' });
  const beaconBtn = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.14), beaconLedMat);
  beaconBtn.position.set(0, 1.02, 0.36);
  beaconBtn.name = 'story_transmitter_button';
  beaconGroup.add(beaconBtn);
  const beaconGlow = new THREE.PointLight('#d89b44', 3.5, 6.5, 1.6);
  beaconGlow.position.set(0, 1.4, 0.7);
  beaconGroup.add(beaconGlow);
  group.add(beaconGroup);
  staticColliders.push({ center: [-5.2, 0.55, -29.8], halfExtents: [0.6, 0.55, 0.45] });
  const beaconWorldPos = new THREE.Vector3(-5.2, 1.02, -29.4);

  // --- 6. LOWER TERRACE & STAIRS (batched!) ---
  addSolidBox(-12.2, -2.1, 0.5, 7.2, 1.2, 11.4, wetDeckMat, false, false);
  pushStaticGeo(new THREE.BoxGeometry(7.6, 90, 11.8), -12.2, -47.7, 0.5, shaftMat, false, false);

  for (let s = 0; s < 6; s++) {
    pushStaticGeo(new THREE.BoxGeometry(0.34, 0.26, 2.8), -8.65 - s * 0.3, -0.12 - s * 0.25, 0.3, concreteMat, false, true);
  }
  addSolidBox(-15.6, -1.0, 0.5, 0.38, 1.0, 11.4, concreteMat, true, false);

  // --- 7. MISTY DISTANT NIGHT SKYLINE (single material InstancedMesh = 1 draw call!) ---
  const rng = seededRandom(9012);
  const bCount = 110;
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  const bMat = new THREE.MeshStandardMaterial({
    map: textures.cityFacade.map,
    emissive: new THREE.Color('#c8d4e0'),
    emissiveMap: textures.cityFacade.emissiveMap,
    emissiveIntensity: 0.22,
    roughness: 0.9,
    metalness: 0.1,
  });
  const skyline = new THREE.InstancedMesh(bGeo, bMat, bCount);
  const dummy = new THREE.Object3D();
  const spireBeacons: { x: number; y: number; z: number; phase: number }[] = [];

  for (let i = 0; i < bCount; i++) {
    const angle = (i / bCount) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const dist = 66 + Math.pow(rng(), 0.72) * 215;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist - 14;
    const w = 11 + rng() * 22;
    const d = 11 + rng() * 22;
    const h = 48 + rng() * 145;
    const topY = -4 + (rng() - 0.46) * 58;
    dummy.position.set(x, topY - h / 2, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.y = (rng() - 0.5) * 0.25;
    dummy.updateMatrix();
    skyline.setMatrixAt(i, dummy.matrix);

    if (i % 8 === 0 && topY > -6) {
      spireBeacons.push({ x, y: topY + 1.1, z, phase: rng() * Math.PI * 2 });
    }
  }
  skyline.instanceMatrix.needsUpdate = true;
  group.add(skyline);

  const spireGeo = new THREE.SphereGeometry(0.65, 5, 5);
  const spireMat = new THREE.MeshBasicMaterial({ color: '#b8322a' });
  const spireMesh = new THREE.InstancedMesh(spireGeo, spireMat, Math.max(1, spireBeacons.length));
  if (spireBeacons.length === 0) spireMesh.visible = false;
  group.add(spireMesh);

  // Moving distant aerial traffic / helicopter lights gliding through the night skyline!
  const flyCount = 24;
  const flyGeo = new THREE.SphereGeometry(0.42, 6, 6);
  const flyMat = new THREE.MeshBasicMaterial({ color: '#f5d2a4' });
  const flyMesh = new THREE.InstancedMesh(flyGeo, flyMat, flyCount);
  const flyData = Array.from({ length: flyCount }, () => ({
    radius: 75 + rng() * 130,
    height: -8 + rng() * 44,
    angle: rng() * Math.PI * 2,
    speed: (0.04 + rng() * 0.08) * (rng() > 0.5 ? 1 : -1),
  }));
  group.add(flyMesh);

  let staticDrawTimer = 0;
  let beaconState: 'idle' | 'ready' | 'active' = 'idle';

  const setBeaconState = (state: 'idle' | 'ready' | 'active') => {
    beaconState = state;
    if (state === 'active') {
      beaconLedMat.color.set('#5fe39a');
      beaconGlow.color.set('#5fe39a');
      beaconGlow.intensity = 9.0;
    } else if (state === 'ready') {
      beaconLedMat.color.set('#e8a24a');
      beaconGlow.color.set('#e8a24a');
      beaconGlow.intensity = 7.5;
    } else {
      beaconLedMat.color.set('#5f6d7d');
      beaconGlow.color.set('#5f6d7d');
      beaconGlow.intensity = 2.0;
    }
  };

  const sampleGroundHeight = (x: number, z: number): number => {
    // Stair slope between main roof (-8.5) and lower terrace (-10.3)
    if (x < -8.3 && x > -10.3 && z >= -1.2 && z <= 1.8) {
      const t = Math.max(0, Math.min(1, (-8.3 - x) / 2.0));
      return -1.5 * t;
    }
    if (x <= -10.0 && z >= -5.2 && z <= 6.2) {
      return -1.5;
    }
    return 0;
  };

  const isPositionBlocked = (x: number, z: number, radius: number): boolean => {
    for (const b of blockingBoxes2D) {
      if (x + radius > b.minX && x - radius < b.maxX && z + radius > b.minZ && z - radius < b.maxZ) {
        return true;
      }
    }
    // Check inside any valid floor zone (with small stair bridge band)
    const onStairs = x >= -10.4 && x <= -8.0 && z >= -1.2 && z <= 1.8;
    if (onStairs) return false;
    for (const zone of walkableZones) {
      if (x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ) {
        return false;
      }
    }
    return true;
  };

  // Flush all batched static rooftop geometry into ~7 draw calls for rock-solid Meta Quest 3 FPS!
  mergedBuckets.forEach((bucket, mat) => {
    if (bucket.geos.length === 0) return;
    const merged = mergeGeometries(bucket.geos, false);
    if (merged) {
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = bucket.castShadow;
      m.receiveShadow = bucket.receiveShadow;
      group.add(m);
    }
    for (const g of bucket.geos) g.dispose();
  });

  const update = (elapsed: number, simDelta: number, ufoPulse: number) => {
    sky.uniforms.uTime.value = elapsed;
    sky.uniforms.uPulse.value = ufoPulse;

    fanGroup.rotation.y += simDelta * 6.5;

    mastBeacon.visible = Math.sin(elapsed * 2.5) > 0.25;
    elecFaultLed.visible = Math.sin(elapsed * 19.0) > -0.2;
    for (let i = 0; i < spireBeacons.length; i++) {
      const sp = spireBeacons[i];
      const on = Math.sin(elapsed * 1.8 + sp.phase) > 0.2;
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.scale.setScalar(on ? 1 : 0);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      spireMesh.setMatrixAt(i, dummy.matrix);
    }
    if (spireBeacons.length > 0) spireMesh.instanceMatrix.needsUpdate = true;

    if (beaconState === 'ready') {
      beaconGlow.intensity = 5.5 + Math.sin(elapsed * 6.0) * 3.0;
    }

    // Update distant flying traffic lights
    for (let i = 0; i < flyCount; i++) {
      const f = flyData[i];
      f.angle += f.speed * simDelta;
      dummy.position.set(Math.cos(f.angle) * f.radius, f.height, Math.sin(f.angle) * f.radius - 14);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      flyMesh.setMatrixAt(i, dummy.matrix);
    }
    flyMesh.instanceMatrix.needsUpdate = true;

    // Lightweight 10fps glitchy CCTV radar screen inside shack
    staticDrawTimer += Math.abs(simDelta);
    if (staticDrawTimer > 0.1) {
      staticDrawTimer = 0;
      staticCtx.fillStyle = '#091014';
      staticCtx.fillRect(0, 0, 160, 100);
      staticCtx.strokeStyle = 'rgba(130, 175, 195, 0.28)';
      staticCtx.beginPath();
      staticCtx.arc(80, 50, 32, 0, Math.PI * 2);
      staticCtx.stroke();
      const sweep = (elapsed * 2.4) % (Math.PI * 2);
      staticCtx.strokeStyle = 'rgba(165, 220, 235, 0.8)';
      staticCtx.beginPath();
      staticCtx.moveTo(80, 50);
      staticCtx.lineTo(80 + Math.cos(sweep) * 32, 50 + Math.sin(sweep) * 32);
      staticCtx.stroke();
      for (let i = 0; i < 20; i++) {
        const y = Math.random() * 100;
        staticCtx.fillStyle = `rgba(210, 225, 235, ${0.06 + Math.random() * 0.16})`;
        staticCtx.fillRect(0, y, 160, 1.5);
      }
      staticCtx.fillStyle = ufoPulse > 0.45 ? '#df6960' : '#e8a24a';
      staticCtx.font = 'bold 10px monospace';
      staticCtx.fillText(ufoPulse > 0.45 ? 'АНОМАЛІЯ!' : 'СИГНАЛ', 8, 14);
      staticTex.needsUpdate = true;
    }
  };

  const dispose = () => {
    envMap.dispose();
    staticTex.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  const setRooftopLightsOn = (on: boolean) => {
    shackLight.intensity = on ? 10.5 : 0.4;
    doorGlow.intensity = on ? 6.5 : 0.0;
    shackBulbMat.color.set(on ? '#ffcb80' : '#2a2218');
    doorLampMat.color.set(on ? '#ffb86b' : '#1a1612');
  };

  return {
    group,
    staticColliders,
    walkableZones,
    beaconButtonMeshes: [beaconBtn],
    beaconWorldPos,
    electricalBoxPos,
    ventSteamPos,
    setBeaconState,
    setRooftopLightsOn,
    envMap,
    sampleGroundHeight,
    isPositionBlocked,
    update,
    dispose,
  };
}
