import * as THREE from 'three';

export interface FingerInputs {
  trigger: number; // 0..1 index finger curl
  grip: number; // 0..1 middle/ring/pinky curl
  thumb: number; // 0..1 thumb curl
}

interface FingerRig {
  base: THREE.Group;
  mid: THREE.Group;
  tip: THREE.Group;
}

interface ArmVisualRig {
  shoulderLocal: THREE.Vector3;
  upperArm: THREE.Group;
  foreArm: THREE.Group;
  handRoot: THREE.Group;
  elbowPos: THREE.Vector3;
  thumb: FingerRig;
  index: FingerRig;
  middle: FingerRig;
  ring: FingerRig;
  pinky: FingerRig;
}

export interface PlayerAvatarHandle {
  group: THREE.Group;
  update: (
    delta: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerRig: THREE.Group,
    moveSpeed: number,
    verticalVel: number,
    grounded: boolean,
    isVrPresenting: boolean,
    leftHandWorldPos: THREE.Vector3 | null,
    leftHandWorldQuat: THREE.Quaternion | null,
    rightHandWorldPos: THREE.Vector3 | null,
    rightHandWorldQuat: THREE.Quaternion | null,
    leftFingers: FingerInputs,
    rightFingers: FingerInputs,
  ) => void;
  dispose: () => void;
}

function makeFinger(
  len1: number,
  len2: number,
  len3: number,
  radius: number,
  gloveMat: THREE.Material,
  skinMat: THREE.Material,
): FingerRig {
  const base = new THREE.Group();
  const s1 = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len1, 4, 8), gloveMat);
  s1.position.z = -len1 * 0.5 - radius * 0.3;
  s1.rotation.x = Math.PI / 2;
  base.add(s1);

  const mid = new THREE.Group();
  mid.position.z = -len1 - radius * 0.4;
  const s2 = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.9, len2, 4, 8), gloveMat);
  s2.position.z = -len2 * 0.5;
  s2.rotation.x = Math.PI / 2;
  mid.add(s2);
  base.add(mid);

  const tip = new THREE.Group();
  tip.position.z = -len2;
  // Tactical fingerless glove tip shows subtle realistic skin tone!
  const s3 = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.8, len3, 4, 8), skinMat);
  s3.position.z = -len3 * 0.5;
  s3.rotation.x = Math.PI / 2;
  tip.add(s3);
  mid.add(tip);

  return { base, mid, tip };
}

function createAnatomicalArm(
  side: -1 | 1,
  jacketMat: THREE.Material,
  gloveMat: THREE.Material,
  skinMat: THREE.Material,
): ArmVisualRig {
  const upperArm = new THREE.Group();
  const upperMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.22, 5, 10), jacketMat);
  upperMesh.position.y = -0.14;
  upperMesh.castShadow = true;
  upperArm.add(upperMesh);

  const foreArm = new THREE.Group();
  const foreMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.2, 5, 10), jacketMat);
  foreMesh.position.y = -0.125;
  foreMesh.castShadow = true;
  foreArm.add(foreMesh);

  // Hand root in world/controller orientation
  const handRoot = new THREE.Group();
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.039, 0.045, 12), gloveMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.z = 0.055;
  handRoot.add(cuff);

  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.034, 0.032, 10), skinMat);
  wrist.rotation.x = Math.PI / 2;
  wrist.position.z = 0.03;
  handRoot.add(wrist);

  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.024, 0.078), gloveMat);
  palm.position.set(0, 0, -0.01);
  palm.castShadow = true;
  handRoot.add(palm);

  const thumb = makeFinger(0.03, 0.026, 0.022, 0.0095, gloveMat, skinMat);
  thumb.base.position.set(-side * 0.038, -0.004, 0.012);
  thumb.base.rotation.y = side * 0.55;
  handRoot.add(thumb.base);

  const index = makeFinger(0.034, 0.024, 0.02, 0.0085, gloveMat, skinMat);
  index.base.position.set(-side * 0.024, 0.002, -0.046);
  handRoot.add(index.base);

  const middle = makeFinger(0.038, 0.026, 0.021, 0.0088, gloveMat, skinMat);
  middle.base.position.set(-side * 0.008, 0.003, -0.049);
  handRoot.add(middle.base);

  const ring = makeFinger(0.035, 0.024, 0.02, 0.0083, gloveMat, skinMat);
  ring.base.position.set(side * 0.01, 0.002, -0.047);
  handRoot.add(ring.base);

  const pinky = makeFinger(0.028, 0.02, 0.018, 0.0072, gloveMat, skinMat);
  pinky.base.position.set(side * 0.026, 0.0, -0.042);
  handRoot.add(pinky.base);

  return {
    shoulderLocal: new THREE.Vector3(side * 0.195, -0.24, 0.05),
    upperArm,
    foreArm,
    handRoot,
    elbowPos: new THREE.Vector3(),
    thumb,
    index,
    middle,
    ring,
    pinky,
  };
}

const _ikDir = new THREE.Vector3();
const _ikBend = new THREE.Vector3();
const _ikProj = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _segQ = new THREE.Quaternion();
const _negY = new THREE.Vector3(0, -1, 0);
const _headTmp = new THREE.Vector3();

/** Zero-GC analytical 2-bone IK solver computing elbow joint position in world space. */
function solveTwoBoneIK(
  shoulder: THREE.Vector3,
  wrist: THREE.Vector3,
  len1: number,
  len2: number,
  poleHint: THREE.Vector3,
  outElbow: THREE.Vector3,
): void {
  _ikDir.subVectors(wrist, shoulder);
  const maxReach = Math.max(0.05, len1 + len2 - 0.01);
  const minReach = Math.abs(len1 - len2) + 0.02;
  const dist = THREE.MathUtils.clamp(_ikDir.length(), minReach, maxReach);
  if (dist > 0.0001) _ikDir.divideScalar(dist);
  else _ikDir.set(0, -1, 0);

  const cosAngle = THREE.MathUtils.clamp(
    (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
    -1,
    1,
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  _ikProj.copy(_ikDir).multiplyScalar(poleHint.dot(_ikDir));
  _ikBend.subVectors(poleHint, _ikProj);
  if (_ikBend.lengthSq() < 0.0001) _ikBend.set(0, -1, 0.3);
  _ikBend.normalize();

  outElbow
    .copy(shoulder)
    .addScaledVector(_ikDir, len1 * cosAngle)
    .addScaledVector(_ikBend, len1 * sinAngle);
}

function orientLimbSegment(seg: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, segLength: number): void {
  seg.position.copy(start);
  _segDir.subVectors(end, start);
  const len = Math.max(0.05, _segDir.length());
  _segDir.divideScalar(len);
  _segQ.setFromUnitVectors(_negY, _segDir);
  seg.quaternion.copy(_segQ);
  seg.scale.set(1, len / segLength, 1);
}

export function createPlayerAvatar(): PlayerAvatarHandle {
  const group = new THREE.Group();
  group.name = 'player_full_body_avatar';

  const jacketMat = new THREE.MeshStandardMaterial({
    color: '#20262e',
    roughness: 0.78,
    metalness: 0.08,
  });
  const jeansMat = new THREE.MeshStandardMaterial({
    color: '#1f2836',
    roughness: 0.9,
    metalness: 0.02,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: '#2d3238',
    roughness: 0.65,
    metalness: 0.1,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: '#1a1e24',
    roughness: 0.62,
    metalness: 0.15,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: '#c99c80',
    roughness: 0.58,
    metalness: 0.04,
  });

  // Body pivot positioned directly beneath XRCamera yaw
  const bodyRoot = new THREE.Group();
  group.add(bodyRoot);

  // Torso jacket (visible when looking down!)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.48, 0.22), jacketMat);
  torso.position.set(0, 1.15, 0.02);
  torso.castShadow = true;
  bodyRoot.add(torso);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, 0.09, 12), jacketMat);
  collar.position.set(0, 1.42, 0.02);
  bodyRoot.add(collar);

  // Invisible shadow-casting head proxy so shadows have a real head without blocking VR view!
  const shadowHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 10, 8),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  );
  shadowHead.position.set(0, 1.56, 0);
  shadowHead.castShadow = true;
  bodyRoot.add(shadowHead);

  // Articulated legs + sneakers
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, 0.9, 0.02);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.34, 5, 10), jeansMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.43;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.35, 5, 10), jeansMat);
    shin.position.y = -0.2;
    shin.castShadow = true;
    knee.add(shin);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.23), shoeMat);
    foot.position.set(0, -0.41, -0.06);
    foot.castShadow = true;
    knee.add(foot);

    hip.add(knee);
    bodyRoot.add(hip);
    return { hip, knee };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const leftArm = createAnatomicalArm(-1, jacketMat, gloveMat, skinMat);
  const rightArm = createAnatomicalArm(1, jacketMat, gloveMat, skinMat);
  group.add(
    leftArm.upperArm,
    leftArm.foreArm,
    leftArm.handRoot,
    rightArm.upperArm,
    rightArm.foreArm,
    rightArm.handRoot,
  );

  let stridePhase = 0;
  const headWorld = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const shoulderWorld = new THREE.Vector3();
  const poleHint = new THREE.Vector3();

  const applyFingerCurl = (f: FingerRig, curl: number) => {
    const a = -curl * 1.15;
    f.base.rotation.x = THREE.MathUtils.lerp(f.base.rotation.x, a, 0.35);
    f.mid.rotation.x = THREE.MathUtils.lerp(f.mid.rotation.x, a * 1.1, 0.35);
    f.tip.rotation.x = THREE.MathUtils.lerp(f.tip.rotation.x, a * 0.8, 0.35);
  };

  const update = (
    delta: number,
    _elapsed: number,
    camera: THREE.PerspectiveCamera,
    playerRig: THREE.Group,
    moveSpeed: number,
    verticalVel: number,
    grounded: boolean,
    isVrPresenting: boolean,
    leftHandPos: THREE.Vector3 | null,
    leftHandQuat: THREE.Quaternion | null,
    rightHandPos: THREE.Vector3 | null,
    rightHandQuat: THREE.Quaternion | null,
    leftFingers: FingerInputs,
    rightFingers: FingerInputs,
  ) => {
    camera.getWorldPosition(headWorld);
    camera.getWorldDirection(camDir);
    const bodyYaw = Math.atan2(-camDir.x, -camDir.z);

    // Hide torso/arms right in front of desktop orbit camera, show full body in VR or looking down!
    bodyRoot.visible = isVrPresenting;
    const showArms = isVrPresenting && Boolean(leftHandPos || rightHandPos);
    leftArm.upperArm.visible = showArms && Boolean(leftHandPos);
    leftArm.foreArm.visible = showArms && Boolean(leftHandPos);
    leftArm.handRoot.visible = showArms && Boolean(leftHandPos);
    rightArm.upperArm.visible = showArms && Boolean(rightHandPos);
    rightArm.foreArm.visible = showArms && Boolean(rightHandPos);
    rightArm.handRoot.visible = showArms && Boolean(rightHandPos);

    bodyRoot.position.set(headWorld.x, playerRig.position.y, headWorld.z);
    bodyRoot.rotation.y = bodyYaw;

    // Realistic leg walk cycle & jump bend!
    if (!grounded) {
      const airBend = THREE.MathUtils.clamp(-verticalVel * 0.14 + 0.35, 0.15, 0.85);
      leftLeg.hip.rotation.x = airBend * 0.65;
      leftLeg.knee.rotation.x = -airBend * 0.9;
      rightLeg.hip.rotation.x = airBend * 0.45;
      rightLeg.knee.rotation.x = -airBend * 0.7;
    } else if (moveSpeed > 0.12) {
      stridePhase += delta * (4.8 + moveSpeed * 1.6);
      const swing = Math.sin(stridePhase) * Math.min(0.55, moveSpeed * 0.22);
      leftLeg.hip.rotation.x = swing;
      rightLeg.hip.rotation.x = -swing;
      leftLeg.knee.rotation.x = swing < 0 ? swing * 0.85 : -0.05;
      rightLeg.knee.rotation.x = -swing < 0 ? -swing * 0.85 : -0.05;
    } else {
      leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, 0, 0.18);
      rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, 0, 0.18);
      leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, 0, 0.18);
      rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, 0, 0.18);
    }

    const updateOneArm = (
      arm: ArmVisualRig,
      side: -1 | 1,
      handPos: THREE.Vector3 | null,
      handQuat: THREE.Quaternion | null,
      fingers: FingerInputs,
    ) => {
      if (!handPos || !handQuat) return;
      _headTmp.copy(headWorld);
      shoulderWorld.copy(arm.shoulderLocal).applyAxisAngle(THREE.Object3D.DEFAULT_UP, bodyYaw).add(_headTmp);
      poleHint.set(side * 0.65, -0.85, 0.45).applyAxisAngle(THREE.Object3D.DEFAULT_UP, bodyYaw);

      solveTwoBoneIK(shoulderWorld, handPos, 0.29, 0.27, poleHint, arm.elbowPos);
      orientLimbSegment(arm.upperArm, shoulderWorld, arm.elbowPos, 0.29);
      orientLimbSegment(arm.foreArm, arm.elbowPos, handPos, 0.27);

      arm.handRoot.position.copy(handPos);
      arm.handRoot.quaternion.copy(handQuat);

      applyFingerCurl(arm.index, fingers.trigger);
      applyFingerCurl(arm.middle, fingers.grip);
      applyFingerCurl(arm.ring, fingers.grip * 1.05);
      applyFingerCurl(arm.pinky, fingers.grip * 1.1);
      applyFingerCurl(arm.thumb, fingers.thumb);
    };

    if (showArms) {
      updateOneArm(leftArm, -1, leftHandPos, leftHandQuat, leftFingers);
      updateOneArm(rightArm, 1, rightHandPos, rightHandQuat, rightFingers);
    }
  };

  const dispose = () => {
    jacketMat.dispose();
    jeansMat.dispose();
    shoeMat.dispose();
    gloveMat.dispose();
    skinMat.dispose();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  };

  return { group, update, dispose };
}
