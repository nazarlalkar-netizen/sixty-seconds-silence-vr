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

interface HandVisualRig {
  foreArm: THREE.Group;
  handRoot: THREE.Group;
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
  const s1 = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len1, 3, 6), gloveMat);
  s1.position.z = -len1 * 0.5 - radius * 0.3;
  s1.rotation.x = Math.PI / 2;
  base.add(s1);

  const mid = new THREE.Group();
  mid.position.z = -len1 - radius * 0.4;
  const s2 = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.9, len2, 3, 6), gloveMat);
  s2.position.z = -len2 * 0.5;
  s2.rotation.x = Math.PI / 2;
  mid.add(s2);
  base.add(mid);

  const tip = new THREE.Group();
  tip.position.z = -len2;
  const s3 = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.8, len3, 3, 6), skinMat);
  s3.position.z = -len3 * 0.5;
  s3.rotation.x = Math.PI / 2;
  tip.add(s3);
  mid.add(tip);

  return { base, mid, tip };
}

function createCleanHand(
  side: -1 | 1,
  jacketMat: THREE.Material,
  gloveMat: THREE.Material,
  skinMat: THREE.Material,
): HandVisualRig {
  // ZERO torso / collar / shoulder meshes that can EVER block XRCamera when sitting or lying down!
  const handRoot = new THREE.Group();

  const foreArm = new THREE.Group();
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.24, 8), jacketMat);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = 0.17;
  foreArm.add(sleeve);
  handRoot.add(foreArm);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.04, 8), gloveMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.z = 0.05;
  handRoot.add(cuff);

  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.022, 0.074), gloveMat);
  palm.position.set(0, 0, -0.01);
  handRoot.add(palm);

  const thumb = makeFinger(0.028, 0.024, 0.02, 0.009, gloveMat, skinMat);
  thumb.base.position.set(-side * 0.036, -0.004, 0.01);
  thumb.base.rotation.y = side * 0.55;
  handRoot.add(thumb.base);

  const index = makeFinger(0.032, 0.022, 0.019, 0.008, gloveMat, skinMat);
  index.base.position.set(-side * 0.023, 0.002, -0.044);
  handRoot.add(index.base);

  const middle = makeFinger(0.036, 0.024, 0.02, 0.0085, gloveMat, skinMat);
  middle.base.position.set(-side * 0.007, 0.003, -0.047);
  handRoot.add(middle.base);

  const ring = makeFinger(0.033, 0.022, 0.019, 0.008, gloveMat, skinMat);
  ring.base.position.set(side * 0.01, 0.002, -0.045);
  handRoot.add(ring.base);

  const pinky = makeFinger(0.026, 0.019, 0.017, 0.007, gloveMat, skinMat);
  pinky.base.position.set(side * 0.025, 0.0, -0.04);
  handRoot.add(pinky.base);

  return { foreArm, handRoot, thumb, index, middle, ring, pinky };
}

/**
 * Clean zero-occlusion VR hands & lower legs avatar:
 * - NO torso, collar, or head meshes (completely fixes the black horizontal bar when lying/sitting!).
 * - Auto-hides any hand closer than 0.2m to the lens if controller rests against face.
 * - Lower legs sit cleanly >= 0.72m below the player camera floor reference.
 */
export function createPlayerAvatar(): PlayerAvatarHandle {
  const group = new THREE.Group();
  group.name = 'player_clean_hands_legs';

  const jacketMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.82, metalness: 0.06 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: '#19212e', roughness: 0.9, metalness: 0.02 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#272c32', roughness: 0.7, metalness: 0.08 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: '#171b21', roughness: 0.65, metalness: 0.14 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#be9175', roughness: 0.58, metalness: 0.04 });

  const leftHand = createCleanHand(-1, jacketMat, gloveMat, skinMat);
  const rightHand = createCleanHand(1, jacketMat, gloveMat, skinMat);
  group.add(leftHand.handRoot, rightHand.handRoot);

  // Subtle lower legs far below camera so looking straight down shows feet without EVER blocking forward view
  const legsRoot = new THREE.Group();
  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, 0.84, 0.06);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.3, 4, 7), jeansMat);
    thigh.position.y = -0.19;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.39;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.33, 4, 7), jeansMat);
    shin.position.y = -0.19;
    knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.065, 0.22), shoeMat);
    foot.position.set(0, -0.39, -0.06);
    knee.add(foot);
    hip.add(knee);
    legsRoot.add(hip);
    return { hip, knee };
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  group.add(legsRoot);

  let stridePhase = 0;
  const headWorld = new THREE.Vector3();
  const camDir = new THREE.Vector3();

  const applyFingerCurl = (f: FingerRig, curl: number) => {
    const a = -curl * 1.15;
    f.base.rotation.x = THREE.MathUtils.lerp(f.base.rotation.x, a, 0.38);
    f.mid.rotation.x = THREE.MathUtils.lerp(f.mid.rotation.x, a * 1.1, 0.38);
    f.tip.rotation.x = THREE.MathUtils.lerp(f.tip.rotation.x, a * 0.8, 0.38);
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
    if (!isVrPresenting) {
      leftHand.handRoot.visible = false;
      rightHand.handRoot.visible = false;
      legsRoot.visible = false;
      return;
    }

    camera.getWorldPosition(headWorld);
    camera.getWorldDirection(camDir);
    const bodyYaw = Math.atan2(-camDir.x, -camDir.z);

    // Keep legs strictly >= 0.72m below camera head so lying/sitting NEVER puts geometry across view!
    const legFloorY = Math.min(playerRig.position.y, headWorld.y - 1.56);
    legsRoot.visible = headWorld.y - legFloorY > 0.75;
    legsRoot.position.set(headWorld.x, legFloorY, headWorld.z);
    legsRoot.rotation.y = bodyYaw;

    if (!grounded) {
      const airBend = THREE.MathUtils.clamp(-verticalVel * 0.14 + 0.35, 0.15, 0.85);
      leftLeg.hip.rotation.x = airBend * 0.65; leftLeg.knee.rotation.x = -airBend * 0.9;
      rightLeg.hip.rotation.x = airBend * 0.45; rightLeg.knee.rotation.x = -airBend * 0.7;
    } else if (moveSpeed > 0.12) {
      stridePhase += delta * (4.8 + moveSpeed * 1.6);
      const swing = Math.sin(stridePhase) * Math.min(0.5, moveSpeed * 0.2);
      leftLeg.hip.rotation.x = swing; rightLeg.hip.rotation.x = -swing;
      leftLeg.knee.rotation.x = swing < 0 ? swing * 0.8 : -0.04;
      rightLeg.knee.rotation.x = -swing < 0 ? -swing * 0.8 : -0.04;
    } else {
      leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, 0, 0.18);
      rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, 0, 0.18);
      leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, 0, 0.18);
      rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, 0, 0.18);
    }

    const updateHand = (hand: HandVisualRig, pos: THREE.Vector3 | null, quat: THREE.Quaternion | null, f: FingerInputs) => {
      const show = Boolean(pos && quat && pos.distanceTo(headWorld) > 0.18);
      hand.handRoot.visible = show;
      if (!show || !pos || !quat) return;
      hand.handRoot.position.copy(pos);
      hand.handRoot.quaternion.copy(quat);
      applyFingerCurl(hand.index, f.trigger);
      applyFingerCurl(hand.middle, f.grip);
      applyFingerCurl(hand.ring, f.grip * 1.05);
      applyFingerCurl(hand.pinky, f.grip * 1.1);
      applyFingerCurl(hand.thumb, f.thumb);
    };

    updateHand(leftHand, leftHandPos, leftHandQuat, leftFingers);
    updateHand(rightHand, rightHandPos, rightHandQuat, rightFingers);
  };

  const dispose = () => {
    jacketMat.dispose(); jeansMat.dispose(); shoeMat.dispose(); gloveMat.dispose(); skinMat.dispose();
    group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.geometry.dispose(); });
  };

  return { group, update, dispose };
}
