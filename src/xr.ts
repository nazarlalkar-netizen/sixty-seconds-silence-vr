import * as THREE from 'three';
import type { ClothSystemHandle } from './cloth';
import type { EnvironmentHandle } from './environment';
import type { HoloAction, HoloPanelHandle } from './holopanel';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import type { FingerInputs } from './playerAvatar';
import { DIFFICULTIES, type SpotTimeAction } from './types';
import type { WristwatchHandle } from './wristwatch';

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
  fingers: FingerInputs;
  inputSource: XRInputSource | null;
  grabbedProp: PhysicsProp | null;
  grabbedCloth: boolean;
  grabOffsetLocal: THREE.Vector3;
  grabQuatOffset: THREE.Quaternion;
  samples: VelocitySample[];
  prevBtn4: boolean;
  prevBtn5: boolean;
  prevThumbClick: boolean;
  prevHoloPoke: boolean;
  prevWristToggle: boolean;
  prevWristRewind: boolean;
}

export interface XrRigHandle {
  playerRig: THREE.Group;
  getPlayerPosition: () => THREE.Vector3;
  getLookDirection: () => THREE.Vector3;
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
  getSpotMode: () => SpotTimeAction;
  setSpotMode: (m: SpotTimeAction) => void;
  cycleSpotMode: () => SpotTimeAction;
  triggerJump: () => void;
  isPresenting: () => boolean;
  pulseHand: (hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) => void;
  startSession: () => Promise<boolean>;
  endSession: () => Promise<void>;
  update: (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => void;
  dispose: () => void;
}

export function createXrRig(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  env: EnvironmentHandle,
  physics: PhysicsWorldHandle,
  cloth: ClothSystemHandle,
  holoPanel: HoloPanelHandle,
  watch: WristwatchHandle,
  callbacks: {
    onHoloAction: (action: HoloAction) => void;
    onBeaconPressed: () => void;
    onThaw: () => void;
    onSpotCast: (mode: SpotTimeAction) => void;
    onPttStart: () => void;
    onPttStop: () => void;
    onToggleVad: () => void;
    onSessionChange: (presenting: boolean) => void;
    onError: (msg: string) => void;
  },
): XrRigHandle {
  const playerRig = new THREE.Group();
  playerRig.name = 'player_vr_rig';
  playerRig.add(camera);

  const raycaster = new THREE.Raycaster();
  const tempMat = new THREE.Matrix4();
  const tempQuat = new THREE.Quaternion();
  const tempVec = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const handPosCache = [new THREE.Vector3(0, -100, 0), new THREE.Vector3(0, -100, 0)];

  let activeSession: XRSession | null = null;
  let spotMode: SpotTimeAction = 'freeze';
  let snapCooldown = 0;
  let hapticsTimer = 0;
  let heavyHapticTimer = 0;
  let moveSpeed = 0;
  let verticalVel = 0;
  let grounded = true;
  let landingDip = 0;

  const triggerJump = () => {
    if (grounded) {
      verticalVel = 5.4;
      grounded = false;
      pulseHand('both', 0.25, 35);
    }
  };

  const defaultFingers = (): FingerInputs => ({ trigger: 0, grip: 0, thumb: 0 });

  const rigs: HandRig[] = [0, 1].map((index) => {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -3.0),
    ]);
    const rayLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: '#9dc4de', transparent: true, opacity: 0.42 }),
    );
    rayLine.visible = false;
    controller.add(rayLine);

    playerRig.add(controller);
    playerRig.add(grip);

    const rig: HandRig = {
      index,
      handedness: 'none',
      controller,
      grip,
      rayLine,
      worldPos: new THREE.Vector3(),
      worldQuat: new THREE.Quaternion(),
      fingers: defaultFingers(),
      inputSource: null,
      grabbedProp: null,
      grabbedCloth: false,
      grabOffsetLocal: new THREE.Vector3(),
      grabQuatOffset: new THREE.Quaternion(),
      samples: [],
      prevBtn4: false,
      prevBtn5: false,
      prevThumbClick: false,
      prevHoloPoke: false,
      prevWristToggle: false,
      prevWristRewind: false,
    };

    controller.addEventListener('connected', (evt) => {
      const src = evt.data as XRInputSource;
      rig.inputSource = src;
      rig.handedness = src.handedness;
      rig.rayLine.visible = true;
      if (src.handedness === 'left' || (index === 0 && !watch.group.parent)) {
        grip.add(watch.group);
      }
    });

    controller.addEventListener('disconnected', () => {
      rig.inputSource = null;
      rig.handedness = 'none';
      rig.rayLine.visible = false;
      if (rig.grabbedProp) {
        const other = rigs.find((r) => r.index !== index);
        if (!other || other.grabbedProp !== rig.grabbedProp) {
          physics.releaseProp(rig.grabbedProp, new THREE.Vector3());
        }
        rig.grabbedProp = null;
      }
    });

    const tryRayUi = (): boolean => {
      tempMat.identity().extractRotation(controller.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);

      const beaconHits = raycaster.intersectObjects(env.beaconButtonMeshes, false);
      if (beaconHits.length > 0 && beaconHits[0].distance < 4.5) {
        callbacks.onBeaconPressed();
        pulseRig(rig, 0.7, 90);
        return true;
      }

      const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      if (holoHits.length > 0) {
        const action = holoPanel.getActionByMesh(holoHits[0].object);
        if (action) {
          callbacks.onHoloAction(action);
          pulseRig(rig, 0.45, 40);
          return true;
        }
      }
      return false;
    };

    const tryGrab = () => {
      if (rig.grabbedProp || rig.grabbedCloth) return;
      rig.grip.getWorldPosition(tempVec);

      // Two-handed assist: allow second hand to latch onto a heavy prop held by the first hand!
      const other = rigs.find((r) => r.index !== index);
      if (
        other?.grabbedProp &&
        physics.isHeavyProp(other.grabbedProp) &&
        other.grabbedProp.mesh.position.distanceTo(tempVec) < 0.95
      ) {
        rig.grabbedProp = other.grabbedProp;
        rig.samples.length = 0;
        const invQ = rig.grip.getWorldQuaternion(tempQuat).clone().invert();
        rig.grabOffsetLocal.copy(other.grabbedProp.mesh.position).sub(tempVec).applyQuaternion(invQ);
        rig.grabQuatOffset.copy(invQ).multiply(other.grabbedProp.mesh.quaternion);
        pulseRig(rig, 0.42, 48);
        return;
      }

      if (cloth.tryGrabNode(tempVec, `vr_${index}`, 0.42)) {
        rig.grabbedCloth = true;
        pulseRig(rig, 0.3, 35);
        return;
      }
      const cfg = DIFFICULTIES[physics.getDifficulty()];
      let candidate = physics.findNearestProp(tempVec, cfg.grabAssistRadius);
      if (!candidate) {
        tempMat.identity().extractRotation(controller.matrixWorld);
        raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);
        const hits = raycaster.intersectObjects(physics.hitMeshes, false);
        if (hits.length > 0 && hits[0].distance < 3.6 + cfg.grabAssistRadius) {
          candidate = physics.getPropByMesh(hits[0].object);
        }
      }
      if (!candidate) return;
      rig.grabbedProp = candidate;
      rig.samples.length = 0;
      const invQ = rig.grip.getWorldQuaternion(tempQuat).clone().invert();
      rig.grabOffsetLocal.copy(candidate.mesh.position).sub(tempVec).applyQuaternion(invQ);
      rig.grabQuatOffset.copy(invQ).multiply(candidate.mesh.quaternion);
      physics.grabProp(candidate, `vr_${index}`);
      pulseRig(rig, physics.isHeavyProp(candidate) ? 0.65 : 0.4, physics.isHeavyProp(candidate) ? 70 : 45);
    };

    const tryRelease = () => {
      const throwVel = computeThrowVel(rig.samples);
      if (rig.grabbedCloth) {
        cloth.releaseGrabbed(`vr_${index}`, throwVel);
        rig.grabbedCloth = false;
        rig.samples.length = 0;
        return;
      }
      if (rig.grabbedProp) {
        const other = rigs.find((r) => r.index !== index);
        if (other && other.grabbedProp === rig.grabbedProp) {
          physics.grabProp(rig.grabbedProp, `vr_${other.index}`);
        } else {
          physics.releaseProp(rig.grabbedProp, throwVel);
        }
        rig.grabbedProp = null;
        rig.samples.length = 0;
        pulseRig(rig, 0.28, 30);
      }
    };

    controller.addEventListener('squeezestart', tryGrab);
    controller.addEventListener('squeezeend', tryRelease);
    controller.addEventListener('selectstart', () => {
      if (rig.grabbedProp) {
        if (rig.grabbedProp.kind === 'flashlight' || rig.grabbedProp.kind === 'flare') {
          physics.togglePropGadget(rig.grabbedProp);
          pulseRig(rig, 0.4, 40);
          return;
        }
        if (rig.grabbedProp.kind === 'extinguisher') {
          physics.setPropGadgetActive(rig.grabbedProp, true);
          return;
        }
      }
      if (!tryRayUi()) tryGrab();
    });
    controller.addEventListener('selectend', () => {
      if (rig.grabbedProp && rig.grabbedProp.kind === 'extinguisher') {
        physics.setPropGadgetActive(rig.grabbedProp, false);
        return;
      }
      tryRelease();
    });

    return rig;
  });

  function pulseRig(rig: HandRig, intensity: number, durationMs: number) {
    const gp = rig.inputSource?.gamepad as unknown as GamepadWithHaptics | undefined;
    const act = gp?.hapticActuators?.[0];
    if (!act || intensity <= 0.01) return;
    try {
      void act.pulse(Math.min(1, intensity), Math.max(10, durationMs));
    } catch {
      // silent
    }
  }

  function pulseHand(hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) {
    for (const r of rigs) {
      if (!r.inputSource) continue;
      if (hand === 'both' || r.handedness === hand || r.handedness === 'none') pulseRig(r, intensity, durationMs);
    }
  }

  function computeThrowVel(samples: VelocitySample[]): THREE.Vector3 {
    if (samples.length < 2) return new THREE.Vector3();
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 2; i >= 0; i--) {
      if (last.time - samples[i].time >= 0.065) {
        first = samples[i];
        break;
      }
    }
    const dt = last.time - first.time;
    return dt < 0.012 ? new THREE.Vector3() : last.pos.clone().sub(first.pos).divideScalar(dt);
  }

  const cycleSpotMode = (): SpotTimeAction => {
    spotMode = spotMode === 'freeze' ? 'accelerate' : spotMode === 'accelerate' ? 'rewind' : 'freeze';
    return spotMode;
  };

  const castSpotRayFrom = (rig: HandRig) => {
    tempMat.identity().extractRotation(rig.controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);
    const hits = raycaster.intersectObjects(physics.hitMeshes, false);
    if (hits.length > 0) {
      const p = physics.getPropByMesh(hits[0].object);
      if (p) {
        physics.applySpotTime(p, spotMode);
        callbacks.onSpotCast(spotMode);
        pulseRig(rig, 0.55, 65);
        return;
      }
    }
    cycleSpotMode();
    pulseRig(rig, 0.25, 30);
  };

  const update = (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => {
    const dt = Math.min(delta, 0.05);
    const presenting = renderer.xr.isPresenting;
    if (snapCooldown > 0) snapCooldown -= dt;
    moveSpeed = 0;

    // Gravity & Jump physics (player can ALWAYS walk and jump even when world time is frozen!)
    const floorY = env.sampleGroundHeight(playerRig.position.x, playerRig.position.z);
    if (!grounded || playerRig.position.y > floorY + 0.01) {
      verticalVel -= 13.5 * dt;
      playerRig.position.y += verticalVel * dt;
      if (playerRig.position.y <= floorY) {
        playerRig.position.y = floorY;
        if (verticalVel < -2.2) {
          landingDip = -0.09;
          pulseHand('both', 0.28, 45);
        }
        verticalVel = 0;
        grounded = true;
      }
    } else {
      playerRig.position.y = floorY;
    }
    landingDip = THREE.MathUtils.lerp(landingDip, 0, 0.2);

    let hoveredHolo: HoloAction | null = null;

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (!presenting || !rig.inputSource) {
        handPosCache[i].set(0, -100, 0);
        continue;
      }

      rig.grip.getWorldPosition(rig.worldPos);
      rig.grip.getWorldQuaternion(rig.worldQuat);
      handPosCache[i].copy(rig.worldPos);

      rig.samples.push({ pos: rig.worldPos.clone(), time: elapsed });
      while (rig.samples.length > 0 && elapsed - rig.samples[0].time > 0.16) rig.samples.shift();

      if (rig.grabbedCloth) cloth.moveGrabbed(`vr_${rig.index}`, rig.worldPos);

      const gp = rig.inputSource.gamepad as unknown as GamepadWithHaptics | undefined;
      const triggerVal = gp?.buttons?.[0]?.value ?? 0;
      const gripVal = gp?.buttons?.[1]?.value ?? 0;
      const thumbTouch = (gp?.buttons?.[3]?.touched || gp?.buttons?.[4]?.touched || gp?.buttons?.[5]?.touched) ? 1 : 0;
      rig.fingers = { trigger: triggerVal, grip: gripVal, thumb: thumbTouch };

      if (rig.grabbedProp) {
        const other = rigs.find((r) => r.index !== rig.index);
        const twoHanded = Boolean(other && other.grabbedProp === rig.grabbedProp && other.inputSource);
        const isHeavy = physics.isHeavyProp(rig.grabbedProp);

        if (twoHanded && other) {
          // Move shared heavy prop only once per frame from rig 0 using midpoint of both hands
          if (rig.index === 0) {
            const p0 = rig.grabOffsetLocal.clone().applyQuaternion(rig.worldQuat).add(rig.worldPos);
            const p1 = other.grabOffsetLocal.clone().applyQuaternion(other.worldQuat).add(other.worldPos);
            const midPos = p0.add(p1).multiplyScalar(0.5);
            const tQuat = rig.worldQuat.clone().multiply(rig.grabQuatOffset);
            physics.moveGrabbedProp(rig.grabbedProp, midPos, tQuat, true);
          }
        } else {
          const tPos = rig.grabOffsetLocal.clone().applyQuaternion(rig.worldQuat).add(rig.worldPos);
          const tQuat = rig.worldQuat.clone().multiply(rig.grabQuatOffset);
          physics.moveGrabbedProp(rig.grabbedProp, tPos, tQuat, false);

          if (isHeavy) {
            heavyHapticTimer += dt;
            if (heavyHapticTimer >= 0.11) {
              heavyHapticTimer = 0;
              pulseRig(rig, 0.52, 85);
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

        // CONFLICT-FREE QUEST 3 BUTTONS:
        // Left X -> Pause/Resume Time | Left Y -> Rewind | Left Stick Click -> Toggle Auto-VAD Mic
        // Right A -> JUMP | Right B -> Chrono Spot-Ray / Cycle
        if (rig.handedness === 'left') {
          if (btn4 && !rig.prevBtn4) {
            physics.toggleRunPause();
            watch.pressFeedback('toggle');
            pulseRig(rig, 0.55, 55);
          }
          if (btn5 && !rig.prevBtn5) {
            physics.startRewind();
            watch.pressFeedback('rewind');
            pulseRig(rig, 0.6, 80);
          }
          if (thumbClick && !rig.prevThumbClick) {
            callbacks.onToggleVad();
            pulseRig(rig, 0.35, 40);
          }

          if (gp.axes.length >= 4) {
            const mx = gp.axes[2] ?? 0;
            const mz = gp.axes[3] ?? 0;
            const mag = Math.hypot(mx, mz);
            if (mag > 0.15) {
              camera.getWorldDirection(forward);
              forward.y = 0;
              forward.normalize();
              right.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
              const speed = 3.0;
              moveSpeed = mag * speed;
              const dx = (right.x * mx - forward.x * mz) * speed * dt;
              const dz = (right.z * mx - forward.z * mz) * speed * dt;
              const nx = playerRig.position.x + dx;
              const nz = playerRig.position.z + dz;
              if (!env.isPositionBlocked(nx, playerRig.position.z, 0.34)) playerRig.position.x = nx;
              if (!env.isPositionBlocked(playerRig.position.x, nz, 0.34)) playerRig.position.z = nz;
            }
          }
        } else {
          // Right hand (A = Jump, B = Chrono-ray, Stick = Snap Turn)
          if (btn4 && !rig.prevBtn4) triggerJump();
          if (btn5 && !rig.prevBtn5) castSpotRayFrom(rig);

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

      // Hover holo panel laser
      tempMat.identity().extractRotation(rig.controller.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);
      const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      if (holoHits.length > 0) hoveredHolo = holoPanel.getActionByMesh(holoHits[0].object);

      // Direct hand poke on holo panel & transmitter beacon
      let pokingHolo = false;
      for (const bm of holoPanel.buttonMeshes) {
        bm.getWorldPosition(tempVec);
        if (rig.worldPos.distanceTo(tempVec) < 0.08) {
          pokingHolo = true;
          if (!rig.prevHoloPoke) {
            const act = holoPanel.getActionByMesh(bm);
            if (act) {
              callbacks.onHoloAction(act);
              pulseRig(rig, 0.45, 40);
            }
          }
          break;
        }
      }
      rig.prevHoloPoke = pokingHolo;

      if (rig.worldPos.distanceTo(env.beaconWorldPos) < 0.25) {
        callbacks.onBeaconPressed();
        pulseRig(rig, 0.8, 120);
      }
    }

    if (presenting) {
      const other = rigs.find((r) => r.inputSource && r.handedness === 'right') ?? rigs[1];
      if (other.inputSource) {
        const hitT = other.worldPos.distanceTo(watch.toggleButtonWorldPos) < 0.055;
        const hitR = other.worldPos.distanceTo(watch.rewindButtonWorldPos) < 0.055;
        if (hitT && !other.prevWristToggle) {
          physics.toggleRunPause();
          watch.pressFeedback('toggle');
          pulseHand('both', 0.5, 50);
        }
        if (hitR && !other.prevWristRewind) {
          physics.startRewind();
          watch.pressFeedback('rewind');
          pulseHand('both', 0.6, 80);
        }
        other.prevWristToggle = hitT;
        other.prevWristRewind = hitR;
      }

      hapticsTimer += dt;
      if (hapticsTimer >= 0.12) {
        hapticsTimer = 0;
        const intensity = Math.min(0.85, ufoPulse * 0.24 + scanProximity * 0.58);
        if (intensity > 0.14) pulseHand('both', intensity, 100);
      }
    }

    physics.updateHandProximity(handPosCache, (_p, idx) => {
      const r = rigs[idx];
      if (r) pulseRig(r, 0.28, 30);
      callbacks.onThaw();
    });
    holoPanel.setHoveredAction(hoveredHolo);
  };

  const leftRig = () => rigs.find((r) => r.handedness === 'left') ?? rigs[0];
  const rightRig = () => rigs.find((r) => r.handedness === 'right') ?? rigs[1];

  return {
    playerRig,
    getPlayerPosition: () => {
      const wp = new THREE.Vector3();
      camera.getWorldPosition(wp);
      return wp;
    },
    getLookDirection: () => {
      const d = new THREE.Vector3();
      camera.getWorldDirection(d);
      return d;
    },
    getHandTransforms: () => {
      const l = leftRig();
      const r = rightRig();
      return {
        leftPos: l.inputSource ? l.worldPos : null,
        leftQuat: l.inputSource ? l.worldQuat : null,
        rightPos: r.inputSource ? r.worldPos : null,
        rightQuat: r.inputSource ? r.worldQuat : null,
        leftVel: l.inputSource ? computeThrowVel(l.samples) : null,
        rightVel: r.inputSource ? computeThrowVel(r.samples) : null,
        leftProp: l.grabbedProp,
        rightProp: r.grabbedProp,
        leftFingers: l.fingers,
        rightFingers: r.fingers,
        moveSpeed,
        verticalVel,
        grounded,
      };
    },
    getSpotMode: () => spotMode,
    setSpotMode: (m) => {
      spotMode = m;
    },
    cycleSpotMode,
    triggerJump,
    isPresenting: () => renderer.xr.isPresenting,
    pulseHand,
    startSession: async () => {
      if (!navigator.xr) {
        callbacks.onError('WebXR недоступний — використовуй режим на екрані або смартфоні.');
        return false;
      }
      try {
        const ok = await navigator.xr.isSessionSupported('immersive-vr');
        if (!ok) {
          callbacks.onError('VR-гарнітуру не знайдено — запущено перегляд на екрані.');
          return false;
        }
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
        activeSession = session;
        session.addEventListener('end', () => {
          activeSession = null;
          callbacks.onSessionChange(false);
        });
        await renderer.xr.setSession(session);
        callbacks.onSessionChange(true);
        return true;
      } catch (e) {
        callbacks.onError(`Помилка VR: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    },
    endSession: async () => {
      if (activeSession) await activeSession.end();
    },
    update,
    dispose: () => {
      void activeSession?.end();
    },
  };
}
