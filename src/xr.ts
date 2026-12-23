import * as THREE from 'three';
import type { ClothSystemHandle } from './cloth';
import type { EnvironmentHandle } from './environment';
import type { HoloAction, HoloPanelHandle } from './holopanel';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import type { FingerInputs } from './playerAvatar';
import { DIFFICULTIES, type PostureMode } from './types';

interface HapticActuatorLike {
  pulse: (intensity: number, durationMs: number) => Promise<boolean> | void;
}
interface GamepadWithHaptics {
  hapticActuators?: readonly HapticActuatorLike[];
  buttons: readonly GamepadButton[];
  axes: readonly number[];
}
interface VelocitySample {
  pos: THREE.Vector3;
  time: number;
}

interface HandRig {
  index: number;
  handedness: 'left' | 'right' | 'none';
  controller: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  rayLine: THREE.Line;
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  vel: THREE.Vector3;
  fingers: FingerInputs;
  inputSource: XRInputSource | null;
  grabbedProp: PhysicsProp | null;
  gravTarget: PhysicsProp | null;
  gravHold: boolean;
  grabbedCloth: boolean;
  grabOffsetLocal: THREE.Vector3;
  grabQuatOffset: THREE.Quaternion;
  samples: VelocitySample[];
  prevBtn4: boolean;
  prevBtn5: boolean;
  prevThumbClick: boolean;
  prevLeftTrigPtt: boolean;
  prevHoloPoke: boolean;
}

export interface XrRigHandle {
  playerRig: THREE.Group;
  getPlayerPosition: () => THREE.Vector3;
  getLookDirection: () => THREE.Vector3;
  isCrouching: () => boolean;
  isSprinting: () => boolean;
  getPosture: () => PostureMode;
  setPosture: (mode: PostureMode) => void;
  recenterView: () => void;
  toggleCrouch: () => void;
  setSprinting: (s: boolean) => void;
  getHandTransforms: () => {
    leftPos: THREE.Vector3 | null;
    leftQuat: THREE.Quaternion | null;
    rightPos: THREE.Vector3 | null;
    rightQuat: THREE.Quaternion | null;
    leftVel: THREE.Vector3 | null;
    rightVel: THREE.Vector3 | null;
    leftProp: PhysicsProp | null;
    rightProp: PhysicsProp | null;
    leftFingers: FingerInputs;
    rightFingers: FingerInputs;
    moveSpeed: number;
    verticalVel: number;
    grounded: boolean;
  };
  triggerJump: () => void;
  isPresenting: () => boolean;
  pulseHand: (hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) => void;
  startSession: () => Promise<boolean>;
  endSession: () => Promise<void>;
  update: (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => void;
  dispose: () => void;
}

const _tempMat = new THREE.Matrix4();
const _tempQuat = new THREE.Quaternion();
const _tempQuat2 = new THREE.Quaternion();
const _tempVec = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _midPos = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _toHead = new THREE.Vector3();
const _playerPos = new THREE.Vector3();
const _lookDir = new THREE.Vector3();
const _zeroVec = new THREE.Vector3();

/**
 * Meta Quest 3 rig featuring:
 * - Half-Life: Alyx / Boneworks palm snap grab (0.42m) + wrist-flick Gravity Gloves (NO laser dragging!)
 * - Standing / Sitting / Lying posture offsets + Recenter View so eyes stay at natural ~1.65m height
 * - Reliable manual Push-to-Talk: HOLD Left Y or Left Trigger (when hand is empty) to talk!
 */
export function createXrRig(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  env: EnvironmentHandle,
  physics: PhysicsWorldHandle,
  cloth: ClothSystemHandle,
  holoPanel: HoloPanelHandle,
  wristGroup: THREE.Group,
  callbacks: {
    onHoloAction: (action: HoloAction) => void;
    onBeaconPressed: () => void;
    onToggleMenu: () => void;
    onPttStart: () => void;
    onPttStop: () => void;
    onPostureChange?: (mode: PostureMode) => void;
    onSessionChange: (presenting: boolean) => void;
    onError: (msg: string) => void;
  },
): XrRigHandle {
  const playerRig = new THREE.Group();
  playerRig.name = 'player_vr_rig';
  playerRig.add(camera);

  const raycaster = new THREE.Raycaster();
  let activeSession: XRSession | null = null;
  let snapCooldown = 0;
  let hapticsTimer = 0;
  let heavyHapticTimer = 0;
  let moveSpeed = 0;
  let verticalVel = 0;
  let grounded = true;
  let crouching = false;
  let sprinting = false;
  let crouchOffset = 0;
  let posture: PostureMode = 'standing';
  let postureOffsetY = 0;
  let pttActiveHand: 'y' | 'trigger' | null = null;

  // Subtle gravity-glove target ring (replaces ugly long laser dragging line!)
  const gravRing = new THREE.Mesh(
    new THREE.RingGeometry(0.06, 0.085, 16),
    new THREE.MeshBasicMaterial({ color: '#9dc4de', transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthTest: false }),
  );
  gravRing.visible = false;
  playerRig.parent?.add(gravRing);

  const recenterView = () => {
    const localCamY = camera.position.y;
    const base = posture === 'lying' ? 1.65 : posture === 'sitting' ? 1.62 : 1.65;
    if (localCamY > 0.05 && localCamY < 2.2) {
      postureOffsetY = THREE.MathUtils.clamp(base - localCamY, -0.3, 1.35);
    } else {
      postureOffsetY = posture === 'lying' ? 0.95 : posture === 'sitting' ? 0.52 : 0;
    }
    pulseHand('both', 0.3, 40);
  };

  const setPosture = (mode: PostureMode) => {
    posture = mode;
    if (mode === 'lying') {
      postureOffsetY = renderer.xr.isPresenting ? Math.max(0.75, 1.65 - camera.position.y) : 0;
    } else if (mode === 'sitting') {
      postureOffsetY = renderer.xr.isPresenting ? Math.max(0.35, 1.62 - camera.position.y) : 0;
    } else {
      postureOffsetY = 0;
    }
    callbacks.onPostureChange?.(mode);
    pulseHand('both', 0.25, 35);
  };

  const triggerJump = () => {
    if (grounded) {
      crouching = false;
      verticalVel = 5.4;
      grounded = false;
      pulseHand('both', 0.25, 35);
    }
  };

  const toggleCrouch = () => {
    crouching = !crouching;
    if (crouching) sprinting = false;
    pulseHand('right', 0.22, 28);
  };

  const defaultFingers = (): FingerInputs => ({ trigger: 0, grip: 0, thumb: 0 });

  const rigs: HandRig[] = [0, 1].map((index) => {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    // Faint short UI pointer ray shown ONLY when quick menu is visible!
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1.8)]);
    const rayLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#9dc4de', transparent: true, opacity: 0.3 }));
    rayLine.visible = false;
    controller.add(rayLine);
    playerRig.add(controller, grip);

    const rig: HandRig = {
      index, handedness: 'none', controller, grip, rayLine,
      worldPos: new THREE.Vector3(), worldQuat: new THREE.Quaternion(), vel: new THREE.Vector3(),
      fingers: defaultFingers(), inputSource: null, grabbedProp: null, gravTarget: null, gravHold: false,
      grabbedCloth: false, grabOffsetLocal: new THREE.Vector3(), grabQuatOffset: new THREE.Quaternion(),
      samples: [], prevBtn4: false, prevBtn5: false, prevThumbClick: false, prevLeftTrigPtt: false, prevHoloPoke: false,
    };

    controller.addEventListener('connected', (evt) => {
      const src = evt.data as XRInputSource;
      rig.inputSource = src;
      rig.handedness = src.handedness;
      if (src.handedness === 'left' || (index === 0 && !wristGroup.parent)) grip.add(wristGroup);
    });

    controller.addEventListener('disconnected', () => {
      rig.inputSource = null;
      rig.handedness = 'none';
      rig.rayLine.visible = false;
      rig.gravTarget = null;
      rig.gravHold = false;
      if (rig.grabbedProp) {
        const other = rigs.find((r) => r.index !== index);
        if (!other || other.grabbedProp !== rig.grabbedProp) physics.releaseProp(rig.grabbedProp, _zeroVec);
        rig.grabbedProp = null;
      }
    });

    const snapIntoPalm = (candidate: PhysicsProp, isSecondHand = false) => {
      rig.grabbedProp = candidate;
      rig.gravTarget = null;
      rig.gravHold = false;
      rig.samples.length = 0;
      if (isSecondHand) {
        rig.grip.getWorldQuaternion(_tempQuat).invert();
        rig.grabOffsetLocal.copy(candidate.mesh.position).sub(rig.worldPos).applyQuaternion(_tempQuat);
        rig.grabQuatOffset.copy(_tempQuat).multiply(candidate.mesh.quaternion);
      } else {
        // Alyx-style clean snap directly into palm! (Zero 3m beam floating!)
        rig.grabOffsetLocal.set(0, -0.01, -0.05);
        rig.grabQuatOffset.identity();
        if (candidate.kind === 'flashlight' || candidate.kind === 'flare') {
          rig.grabQuatOffset.setFromEuler(new THREE.Euler(-Math.PI * 0.42, 0, 0));
        } else if (candidate.kind === 'extinguisher') {
          rig.grabOffsetLocal.set(0, -0.14, -0.06);
          rig.grabQuatOffset.identity();
        } else if (candidate.kind === 'battery') {
          rig.grabOffsetLocal.set(0, -0.22, -0.04);
          rig.grabQuatOffset.identity();
        }
      }
      physics.grabProp(candidate, `vr_${index}`);
      pulseRig(rig, physics.isHeavyProp(candidate) ? 0.65 : 0.42, physics.isHeavyProp(candidate) ? 65 : 40);
    };

    const tryRayUi = (): boolean => {
      _tempMat.identity().extractRotation(controller.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_tempMat);

      const beaconHits = raycaster.intersectObjects(env.beaconButtonMeshes, false);
      if (beaconHits.length > 0 && beaconHits[0].distance < 4.5) {
        callbacks.onBeaconPressed();
        pulseRig(rig, 0.72, 95);
        return true;
      }
      if (holoPanel.isVisible()) {
        const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
        if (holoHits.length > 0) {
          const action = holoPanel.getActionByMesh(holoHits[0].object);
          if (action) {
            callbacks.onHoloAction(action);
            pulseRig(rig, 0.42, 38);
            return true;
          }
        }
      }
      return false;
    };

    const tryGrab = () => {
      if (rig.grabbedProp || rig.grabbedCloth) return;
      rig.grip.getWorldPosition(_tempVec);
      rig.worldPos.copy(_tempVec);
      const other = rigs.find((r) => r.index !== index);
      if (other?.grabbedProp && physics.isHeavyProp(other.grabbedProp) && other.grabbedProp.mesh.position.distanceTo(_tempVec) < 0.85) {
        snapIntoPalm(other.grabbedProp, true);
        return;
      }
      if (cloth.tryGrabNode(_tempVec, `vr_${index}`, 0.42)) {
        rig.grabbedCloth = true;
        pulseRig(rig, 0.3, 32);
        return;
      }
      // 1) Close Alyx palm snap (0.42m around palm)
      const near = physics.findNearestProp(_tempVec, 0.42 + DIFFICULTIES[physics.getDifficulty()].grabAssistRadius * 0.25);
      if (near) {
        snapIntoPalm(near, false);
        return;
      }
      // 2) Gravity gloves lock-on (NO towing at end of beam — wrist-flick pulls prop through the air into palm!)
      if (rig.gravTarget && !rig.gravTarget.broken) {
        rig.gravHold = true;
        pulseRig(rig, 0.25, 25);
      }
    };

    const tryRelease = () => {
      rig.gravHold = false;
      computeThrowVel(rig.samples, rig.vel);
      if (rig.grabbedCloth) {
        cloth.releaseGrabbed(`vr_${index}`, rig.vel);
        rig.grabbedCloth = false;
        rig.samples.length = 0;
        return;
      }
      if (rig.grabbedProp) {
        const other = rigs.find((r) => r.index !== index);
        if (other && other.grabbedProp === rig.grabbedProp) {
          physics.grabProp(rig.grabbedProp, `vr_${other.index}`);
        } else {
          physics.releaseProp(rig.grabbedProp, rig.vel);
        }
        rig.grabbedProp = null;
        rig.samples.length = 0;
        pulseRig(rig, 0.25, 28);
      }
    };

    controller.addEventListener('squeezestart', tryGrab);
    controller.addEventListener('squeezeend', tryRelease);
    controller.addEventListener('selectstart', () => {
      if (rig.grabbedProp) {
        if (rig.grabbedProp.kind === 'flashlight' || rig.grabbedProp.kind === 'flare') {
          physics.togglePropGadget(rig.grabbedProp);
          pulseRig(rig, 0.38, 36);
          return;
        }
        if (rig.grabbedProp.kind === 'extinguisher') {
          physics.setPropGadgetActive(rig.grabbedProp, true);
          return;
        }
      }
      if (tryRayUi()) return;
      // Right trigger grabs close objects too; Left empty trigger doubles as Push-to-Talk!
      if (rig.handedness !== 'left') tryGrab();
    });
    controller.addEventListener('selectend', () => {
      if (rig.grabbedProp && rig.grabbedProp.kind === 'extinguisher') {
        physics.setPropGadgetActive(rig.grabbedProp, false);
        return;
      }
      if (rig.handedness !== 'left') tryRelease();
    });

    return rig;
  });

  function pulseRig(rig: HandRig, intensity: number, durationMs: number) {
    const gp = rig.inputSource?.gamepad as unknown as GamepadWithHaptics | undefined;
    const act = gp?.hapticActuators?.[0];
    if (!act || intensity <= 0.01) return;
    try { void act.pulse(Math.min(1, intensity), Math.max(10, durationMs)); } catch { /* silent */ }
  }

  function pulseHand(hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) {
    for (let i = 0; i < rigs.length; i++) {
      const r = rigs[i];
      if (!r.inputSource) continue;
      if (hand === 'both' || r.handedness === hand || r.handedness === 'none') pulseRig(r, intensity, durationMs);
    }
  }

  function computeThrowVel(samples: VelocitySample[], out: THREE.Vector3): THREE.Vector3 {
    if (samples.length < 2) return out.set(0, 0, 0);
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 2; i >= 0; i--) {
      if (last.time - samples[i].time >= 0.065) { first = samples[i]; break; }
    }
    const dt = last.time - first.time;
    if (dt < 0.012) return out.set(0, 0, 0);
    return out.subVectors(last.pos, first.pos).divideScalar(dt);
  }

  const update = (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => {
    const dt = Math.min(delta, 0.05);
    const presenting = renderer.xr.isPresenting;
    if (snapCooldown > 0) snapCooldown -= dt;
    moveSpeed = 0;

    if (!gravRing.parent && playerRig.parent) playerRig.parent.add(gravRing);
    gravRing.visible = false;

    const targetCrouch = crouching ? -0.56 : 0;
    crouchOffset = THREE.MathUtils.lerp(crouchOffset, targetCrouch, Math.min(1, dt * 10));

    const floorY = env.sampleGroundHeight(playerRig.position.x, playerRig.position.z) + crouchOffset + postureOffsetY;
    if (!grounded || playerRig.position.y > floorY + 0.02) {
      verticalVel -= 13.5 * dt;
      playerRig.position.y += verticalVel * dt;
      if (playerRig.position.y <= floorY) {
        playerRig.position.y = floorY;
        if (verticalVel < -2.2) pulseHand('both', 0.3, 45);
        verticalVel = 0;
        grounded = true;
      }
    } else {
      playerRig.position.y = THREE.MathUtils.lerp(playerRig.position.y, floorY, Math.min(1, dt * 12));
    }

    let hoveredHolo: HoloAction | null = null;
    camera.getWorldPosition(_playerPos);

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (!presenting || !rig.inputSource) continue;

      rig.rayLine.visible = holoPanel.isVisible();
      rig.grip.getWorldPosition(rig.worldPos);
      rig.grip.getWorldQuaternion(rig.worldQuat);

      if (rig.samples.length >= 10) rig.samples.shift();
      rig.samples.push({ pos: rig.worldPos.clone(), time: elapsed });
      while (rig.samples.length > 0 && elapsed - rig.samples[0].time > 0.16) rig.samples.shift();
      computeThrowVel(rig.samples, rig.vel);

      if (rig.grabbedCloth) cloth.moveGrabbed(`vr_${rig.index}`, rig.worldPos);

      const gp = rig.inputSource.gamepad as unknown as GamepadWithHaptics | undefined;
      const triggerVal = gp?.buttons?.[0]?.value ?? 0;
      const gripVal = gp?.buttons?.[1]?.value ?? 0;
      const thumbTouch = (gp?.buttons?.[3]?.touched || gp?.buttons?.[4]?.touched || gp?.buttons?.[5]?.touched) ? 1 : 0;
      rig.fingers.trigger = triggerVal;
      rig.fingers.grip = rig.grabbedProp ? 0.92 : gripVal;
      rig.fingers.thumb = rig.grabbedProp ? 0.85 : thumbTouch;

      // Gravity-glove aiming reticle + wrist-flick ballistic pull straight into palm!
      if (!rig.grabbedProp && !rig.grabbedCloth && !holoPanel.isVisible()) {
        _tempMat.identity().extractRotation(rig.controller.matrixWorld);
        raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_tempMat);
        const hits = raycaster.intersectObjects(physics.hitMeshes, false);
        if (hits.length > 0 && hits[0].distance < 5.5) {
          const cand = physics.getPropByMesh(hits[0].object);
          if (cand && !cand.broken) {
            rig.gravTarget = cand;
            gravRing.position.copy(cand.mesh.position).addScaledVector(raycaster.ray.direction, -0.22);
            gravRing.lookAt(_playerPos);
            gravRing.visible = true;
          }
        } else if (!rig.gravHold) {
          rig.gravTarget = null;
        }

        // Wrist flick back toward chest launches targeted object along ballistic arc into palm!
        if (rig.gravHold && rig.gravTarget && !rig.gravTarget.broken) {
          _toHead.subVectors(_playerPos, rig.worldPos).normalize();
          const pullSpeed = rig.vel.dot(_toHead);
          if (pullSpeed > 0.72) {
            physics.launchPropToward(rig.gravTarget, rig.worldPos);
            pulseRig(rig, 0.45, 45);
            rig.gravHold = false;
            rig.gravTarget = null;
          }
        }
        // Auto-catch flying prop arriving near closed gripping hand!
        if (gripVal > 0.55) {
          const fly = physics.findNearestProp(rig.worldPos, 0.48);
          if (fly && !fly.grabbedBy) {
            rig.grabbedProp = fly;
            rig.grabOffsetLocal.set(0, -0.01, -0.05);
            rig.grabQuatOffset.identity();
            physics.grabProp(fly, `vr_${rig.index}`);
            pulseRig(rig, 0.48, 52);
          }
        }
      }

      if (rig.grabbedProp) {
        const other = rigs[1 - i];
        const twoHanded = Boolean(other && other.grabbedProp === rig.grabbedProp && other.inputSource);
        const isHeavy = physics.isHeavyProp(rig.grabbedProp);
        if (twoHanded && other) {
          if (rig.index === 0) {
            _p0.copy(rig.grabOffsetLocal).applyQuaternion(rig.worldQuat).add(rig.worldPos);
            _p1.copy(other.grabOffsetLocal).applyQuaternion(other.worldQuat).add(other.worldPos);
            _midPos.addVectors(_p0, _p1).multiplyScalar(0.5);
            _tempQuat2.copy(rig.worldQuat).multiply(rig.grabQuatOffset);
            physics.moveGrabbedProp(rig.grabbedProp, _midPos, _tempQuat2, true);
          }
        } else {
          _p0.copy(rig.grabOffsetLocal).applyQuaternion(rig.worldQuat).add(rig.worldPos);
          _tempQuat2.copy(rig.worldQuat).multiply(rig.grabQuatOffset);
          physics.moveGrabbedProp(rig.grabbedProp, _p0, _tempQuat2, false);
          if (isHeavy) {
            heavyHapticTimer += dt;
            if (heavyHapticTimer >= 0.12) {
              heavyHapticTimer = 0;
              pulseRig(rig, 0.46, 70);
            }
          }
        }
        if (rig.grabbedProp.kind === 'gel_ball' || rig.grabbedProp.kind === 'foam_block' || rig.grabbedProp.kind === 'crush_can') {
          physics.setPropSqueeze(rig.grabbedProp, triggerVal);
          if (triggerVal > 0.15) pulseRig(rig, triggerVal * 0.35, 30);
        }
        if (rig.grabbedProp.kind === 'extinguisher' && triggerVal > 0.35) {
          physics.setPropGadgetActive(rig.grabbedProp, true);
          pulseRig(rig, 0.45, 40);
        }
      }

      if (gp?.buttons) {
        const btn4 = Boolean(gp.buttons[4]?.pressed); // Left X / Right A
        const btn5 = Boolean(gp.buttons[5]?.pressed); // Left Y / Right B
        const thumbClick = Boolean(gp.buttons[3]?.pressed);

        if (rig.handedness === 'left') {
          if (btn4 && !rig.prevBtn4) { callbacks.onToggleMenu(); pulseRig(rig, 0.36, 36); }
          if (thumbClick && !rig.prevThumbClick) {
            sprinting = !sprinting;
            if (sprinting) crouching = false;
            pulseRig(rig, 0.25, 28);
          }

          // Reliable manual Push-to-Talk: HOLD Left Y OR Left Trigger (when left hand is empty & menu closed!)
          const leftTrigDown = !rig.grabbedProp && !holoPanel.isVisible() && triggerVal > 0.55;
          if (btn5 && !rig.prevBtn5 && !pttActiveHand) {
            pttActiveHand = 'y';
            callbacks.onPttStart();
            pulseRig(rig, 0.32, 32);
          } else if (!btn5 && rig.prevBtn5 && pttActiveHand === 'y') {
            pttActiveHand = null;
            callbacks.onPttStop();
            pulseRig(rig, 0.25, 28);
          }
          if (leftTrigDown && !rig.prevLeftTrigPtt && !pttActiveHand) {
            pttActiveHand = 'trigger';
            callbacks.onPttStart();
            pulseRig(rig, 0.32, 32);
          } else if (!leftTrigDown && rig.prevLeftTrigPtt && pttActiveHand === 'trigger') {
            pttActiveHand = null;
            callbacks.onPttStop();
            pulseRig(rig, 0.25, 28);
          }
          rig.prevLeftTrigPtt = leftTrigDown;

          if (gp.axes.length >= 4) {
            const mx = gp.axes[2] ?? 0;
            const mz = gp.axes[3] ?? 0;
            const mag = Math.hypot(mx, mz);
            if (mag > 0.15) {
              camera.getWorldDirection(_forward);
              _forward.y = 0; _forward.normalize();
              _right.crossVectors(_forward, THREE.Object3D.DEFAULT_UP).normalize();
              const speed = crouching ? 1.8 : sprinting ? 4.8 : 3.0;
              moveSpeed = mag * speed;
              const dx = (_right.x * mx - _forward.x * mz) * speed * dt;
              const dz = (_right.z * mx - _forward.z * mz) * speed * dt;
              if (!env.isPositionBlocked(playerRig.position.x + dx, playerRig.position.z, 0.34)) playerRig.position.x += dx;
              if (!env.isPositionBlocked(playerRig.position.x, playerRig.position.z + dz, 0.34)) playerRig.position.z += dz;
            }
          }
        } else {
          if (btn4 && !rig.prevBtn4) triggerJump();
          if (btn5 && !rig.prevBtn5) toggleCrouch();
          if (gp.axes.length >= 4) {
            const tx = gp.axes[2] ?? 0;
            if (Math.abs(tx) > 0.65 && snapCooldown <= 0) {
              playerRig.rotation.y += tx > 0 ? -Math.PI / 6 : Math.PI / 6;
              snapCooldown = 0.28;
            }
          }
        }
        rig.prevBtn4 = btn4;
        rig.prevBtn5 = btn5;
        rig.prevThumbClick = thumbClick;
      }

      if (holoPanel.isVisible()) {
        _tempMat.identity().extractRotation(rig.controller.matrixWorld);
        raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).applyMatrix4(_tempMat);
        const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
        if (holoHits.length > 0) hoveredHolo = holoPanel.getActionByMesh(holoHits[0].object);

        let pokingHolo = false;
        for (let b = 0; b < holoPanel.buttonMeshes.length; b++) {
          const bm = holoPanel.buttonMeshes[b];
          bm.getWorldPosition(_tempVec);
          if (rig.worldPos.distanceTo(_tempVec) < 0.085) {
            pokingHolo = true;
            if (!rig.prevHoloPoke) {
              const act = holoPanel.getActionByMesh(bm);
              if (act) { callbacks.onHoloAction(act); pulseRig(rig, 0.42, 38); }
            }
            break;
          }
        }
        rig.prevHoloPoke = pokingHolo;
      }

      if (rig.worldPos.distanceTo(env.beaconWorldPos) < 0.38) {
        callbacks.onBeaconPressed();
        pulseRig(rig, 0.8, 120);
      }
    }

    if (presenting) {
      hapticsTimer += dt;
      if (hapticsTimer >= 0.14) {
        hapticsTimer = 0;
        const intensity = Math.min(0.85, ufoPulse * 0.22 + scanProximity * 0.58);
        if (intensity > 0.15) pulseHand('both', intensity, 90);
      }
    }
    holoPanel.setHoveredAction(hoveredHolo);
  };

  const leftRig = () => rigs.find((r) => r.handedness === 'left') ?? rigs[0];
  const rightRig = () => rigs.find((r) => r.handedness === 'right') ?? rigs[1];

  return {
    playerRig,
    getPlayerPosition: () => camera.getWorldPosition(_playerPos),
    getLookDirection: () => camera.getWorldDirection(_lookDir),
    isCrouching: () => crouching,
    isSprinting: () => sprinting,
    getPosture: () => posture,
    setPosture,
    recenterView,
    toggleCrouch,
    setSprinting: (s) => { sprinting = s; if (s) crouching = false; },
    getHandTransforms: () => {
      const l = leftRig();
      const r = rightRig();
      return {
        leftPos: l.inputSource ? l.worldPos : null,
        leftQuat: l.inputSource ? l.worldQuat : null,
        rightPos: r.inputSource ? r.worldPos : null,
        rightQuat: r.inputSource ? r.worldQuat : null,
        leftVel: l.inputSource ? l.vel : null,
        rightVel: r.inputSource ? r.vel : null,
        leftProp: l.grabbedProp,
        rightProp: r.grabbedProp,
        leftFingers: l.fingers,
        rightFingers: r.fingers,
        moveSpeed, verticalVel, grounded,
      };
    },
    triggerJump,
    isPresenting: () => renderer.xr.isPresenting,
    pulseHand,
    startSession: async () => {
      if (!navigator.xr) { callbacks.onError('WebXR недоступний — відкрито екранний режим.'); return false; }
      try {
        const ok = await navigator.xr.isSessionSupported('immersive-vr');
        if (!ok) { callbacks.onError('VR-гарнітуру не знайдено — відкрито екранний режим.'); return false; }
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
        activeSession = session;
        session.addEventListener('end', () => { activeSession = null; callbacks.onSessionChange(false); });
        await renderer.xr.setSession(session);
        callbacks.onSessionChange(true);
        // Auto-apply selected posture height offset on XR session start!
        setTimeout(() => setPosture(posture), 450);
        return true;
      } catch (e) {
        callbacks.onError(`Помилка VR: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    },
    endSession: async () => { if (activeSession) await activeSession.end(); },
    update,
    dispose: () => { void activeSession?.end(); gravRing.geometry.dispose(); },
  };
}
