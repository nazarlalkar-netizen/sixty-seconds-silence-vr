import * as THREE from 'three';
import type { ClothSystemHandle } from './cloth';
import type { EnvironmentHandle } from './environment';
import type { HoloAction, HoloPanelHandle } from './holopanel';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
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
  auraUniforms: { uTime: { value: number }; uThaw: { value: number }; uPulse: { value: number } };
  auraMesh: THREE.Mesh;
  worldPos: THREE.Vector3;
  inputSource: XRInputSource | null;
  grabbedProp: PhysicsProp | null;
  grabbedCloth: boolean;
  grabOffsetLocal: THREE.Vector3;
  grabQuatOffset: THREE.Quaternion;
  samples: VelocitySample[];
  prevAX: boolean;
  prevBY: boolean;
  prevThumbClick: boolean;
  prevTriggerDown: boolean;
  prevHoloPoke: boolean;
  prevWristToggle: boolean;
  prevWristRewind: boolean;
}

export interface XrRigHandle {
  playerRig: THREE.Group;
  getPlayerPosition: () => THREE.Vector3;
  getSpotMode: () => SpotTimeAction;
  setSpotMode: (m: SpotTimeAction) => void;
  cycleSpotMode: () => SpotTimeAction;
  isPresenting: () => boolean;
  pulseHand: (hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) => void;
  startSession: () => Promise<boolean>;
  endSession: () => Promise<void>;
  update: (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => void;
  dispose: () => void;
}

function createAuraMat() {
  const uniforms = { uTime: { value: 0 }, uThaw: { value: 0 }, uPulse: { value: 0.2 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uThaw;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float rim = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0), 2.6);
        float alpha = rim * (0.2 + uThaw * 0.55 + uPulse * 0.14);
        gl_FragColor = vec4(0.62, 0.82, 0.94, alpha);
      }
    `,
  });
  return { mat, uniforms };
}

function createHandMesh(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.38, metalness: 0.82 });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.025, 0.088), mat);
  palm.position.set(0, -0.005, 0.01);
  g.add(palm);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.01, 0.052, 8), mat);
  tip.rotation.x = Math.PI / 2;
  tip.position.set(0, 0.002, -0.05);
  g.add(tip);
  return g;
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
  let teleportActive = false;
  const teleportTarget = new THREE.Vector3();
  let hapticsTimer = 0;

  // Parabolic teleport arc indicator
  const arcPts = 20;
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arcPts * 3), 3));
  const teleportArc = new THREE.Line(
    arcGeo,
    new THREE.LineBasicMaterial({ color: '#9fc8e3', transparent: true, opacity: 0.72 }),
  );
  teleportArc.visible = false;
  teleportArc.frustumCulled = false;

  const teleportRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.34, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#b4dcf2', transparent: true, opacity: 0.78 }),
  );
  teleportRing.visible = false;

  const worldVisualGroup = new THREE.Group();
  worldVisualGroup.add(teleportArc, teleportRing);

  const rigs: HandRig[] = [0, 1].map((index) => {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    grip.add(createHandMesh());

    const aura = createAuraMat();
    const auraMesh = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), aura.mat);
    auraMesh.position.set(0, 0, -0.02);
    auraMesh.visible = false;
    grip.add(auraMesh);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -3.0),
    ]);
    const rayLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: '#9dc4de', transparent: true, opacity: 0.44 }),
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
      auraUniforms: aura.uniforms,
      auraMesh,
      worldPos: new THREE.Vector3(),
      inputSource: null,
      grabbedProp: null,
      grabbedCloth: false,
      grabOffsetLocal: new THREE.Vector3(),
      grabQuatOffset: new THREE.Quaternion(),
      samples: [],
      prevAX: false,
      prevBY: false,
      prevThumbClick: false,
      prevTriggerDown: false,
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
        physics.releaseProp(rig.grabbedProp, new THREE.Vector3());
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

      // Try grabbing Verlet cloth first if close
      if (cloth.tryGrabNode(tempVec, `vr_${index}`, 0.42)) {
        rig.grabbedCloth = true;
        pulseRig(rig, 0.32, 35);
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
      pulseRig(rig, 0.45, 50);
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
        physics.releaseProp(rig.grabbedProp, throwVel);
        rig.grabbedProp = null;
        rig.samples.length = 0;
        pulseRig(rig, 0.28, 30);
      }
    };

    controller.addEventListener('squeezestart', tryGrab);
    controller.addEventListener('squeezeend', tryRelease);
    controller.addEventListener('selectstart', () => {
      // If holding a gadget (flashlight/extinguisher/flare), Trigger activates it!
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
      if (hand === 'both' || r.handedness === hand || r.handedness === 'none') {
        pulseRig(r, intensity, durationMs);
      }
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

  const update = (elapsed: number, delta: number, ufoPulse: number, scanProximity: number) => {
    const presenting = renderer.xr.isPresenting;
    if (worldVisualGroup.parent !== playerRig.parent && playerRig.parent) {
      playerRig.parent.add(worldVisualGroup);
    }

    if (snapCooldown > 0) snapCooldown -= delta;

    let hoveredHolo: HoloAction | null = null;

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (!presenting || !rig.inputSource) {
        handPosCache[i].set(0, -100, 0);
        rig.auraMesh.visible = false;
        continue;
      }

      rig.auraMesh.visible = true;
      rig.grip.getWorldPosition(rig.worldPos);
      handPosCache[i].copy(rig.worldPos);

      rig.samples.push({ pos: rig.worldPos.clone(), time: elapsed });
      while (rig.samples.length > 0 && elapsed - rig.samples[0].time > 0.16) rig.samples.shift();

      if (rig.grabbedCloth) {
        cloth.moveGrabbed(`vr_${indexOfHand(rig)}`, rig.worldPos);
      }

      const gp = rig.inputSource.gamepad as unknown as GamepadWithHaptics | undefined;
      const triggerVal = gp?.buttons?.[0]?.value ?? 0;

      if (rig.grabbedProp) {
        rig.grip.getWorldQuaternion(tempQuat);
        const tPos = rig.grabOffsetLocal.clone().applyQuaternion(tempQuat).add(rig.worldPos);
        const tQuat = tempQuat.clone().multiply(rig.grabQuatOffset);
        physics.moveGrabbedProp(rig.grabbedProp, tPos, tQuat);

        // Soft-body squeezing proportional to Trigger pull!
        if (
          rig.grabbedProp.kind === 'gel_ball' ||
          rig.grabbedProp.kind === 'foam_block' ||
          rig.grabbedProp.kind === 'crush_can'
        ) {
          physics.setPropSqueeze(rig.grabbedProp, triggerVal);
          if (triggerVal > 0.15) {
            pulseRig(rig, triggerVal * 0.35, 30);
          }
        }
        // Continuous extinguisher jet spray while trigger pulled!
        if (rig.grabbedProp.kind === 'extinguisher' && triggerVal > 0.35) {
          physics.setPropGadgetActive(rig.grabbedProp, true);
          pulseRig(rig, 0.45, 40);
        }
      }

      if (gp?.buttons) {
        const ax = Boolean(gp.buttons[4]?.pressed);
        const by = Boolean(gp.buttons[5]?.pressed);
        const thumbClick = Boolean(gp.buttons[3]?.pressed);

        if (ax && !rig.prevAX) {
          physics.toggleRunPause();
          watch.pressFeedback('toggle');
          pulseRig(rig, 0.55, 55);
        }
        if (by && !rig.prevBY) {
          physics.startRewind();
          watch.pressFeedback('rewind');
          pulseRig(rig, 0.6, 80);
        }
        // Thumbstick click casts the SPOT TIME RAY on aimed object!
        if (thumbClick && !rig.prevThumbClick) {
          tempMat.identity().extractRotation(rig.controller.matrixWorld);
          raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
          raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);
          const hits = raycaster.intersectObjects(physics.hitMeshes, false);
          if (hits.length > 0) {
            const p = physics.getPropByMesh(hits[0].object);
            if (p) {
              physics.applySpotTime(p, spotMode);
              callbacks.onSpotCast(spotMode);
              pulseRig(rig, 0.5, 60);
            }
          } else {
            cycleSpotMode();
            pulseRig(rig, 0.25, 30);
          }
        }
        rig.prevAX = ax;
        rig.prevBY = by;
        rig.prevThumbClick = thumbClick;
        rig.prevTriggerDown = triggerVal > 0.5;

        // Locomotion on Left Thumbstick (smooth walk w/ collisions & stairs!)
        if (rig.handedness === 'left' && gp.axes.length >= 4) {
          const mx = gp.axes[2] ?? 0;
          const mz = gp.axes[3] ?? 0;
          if (Math.hypot(mx, mz) > 0.16) {
            camera.getWorldDirection(forward);
            forward.y = 0;
            forward.normalize();
            right.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
            const speed = 2.8;
            const dx = (right.x * mx - forward.x * mz) * speed * delta;
            const dz = (right.z * mx - forward.z * mz) * speed * delta;
            const nx = playerRig.position.x + dx;
            const nz = playerRig.position.z + dz;
            if (!env.isPositionBlocked(nx, playerRig.position.z, 0.34)) playerRig.position.x = nx;
            if (!env.isPositionBlocked(playerRig.position.x, nz, 0.34)) playerRig.position.z = nz;
            playerRig.position.y = env.sampleGroundHeight(playerRig.position.x, playerRig.position.z);
          }
        }

        // Right Thumbstick: snap-turn (horizontal) + optional arc teleport (push forward!)
        if (rig.handedness === 'right' && gp.axes.length >= 4) {
          const tx = gp.axes[2] ?? 0;
          const ty = gp.axes[3] ?? 0;
          if (Math.abs(tx) > 0.65 && snapCooldown <= 0) {
            playerRig.rotation.y += tx > 0 ? -Math.PI / 6 : Math.PI / 6;
            snapCooldown = 0.28;
          }

          if (ty < -0.68) {
            teleportActive = true;
            rig.controller.getWorldPosition(tempVec);
            tempMat.identity().extractRotation(rig.controller.matrixWorld);
            const dir = new THREE.Vector3(0, 0, -1).applyMatrix4(tempMat).normalize();
            const attr = teleportArc.geometry.getAttribute('position') as THREE.BufferAttribute;
            const pCur = tempVec.clone();
            const vCur = dir.multiplyScalar(7.5);
            let landed = false;
            for (let k = 0; k < arcPts; k++) {
              attr.setXYZ(k, pCur.x, pCur.y, pCur.z);
              const fy = env.sampleGroundHeight(pCur.x, pCur.z);
              if (!landed && pCur.y <= fy + 0.05 && !env.isPositionBlocked(pCur.x, pCur.z, 0.35)) {
                teleportTarget.set(pCur.x, fy, pCur.z);
                landed = true;
              }
              vCur.y -= 9.81 * 0.09;
              pCur.addScaledVector(vCur, 0.09);
            }
            attr.needsUpdate = true;
            teleportArc.visible = true;
            teleportRing.visible = landed;
            if (landed) teleportRing.position.set(teleportTarget.x, teleportTarget.y + 0.04, teleportTarget.z);
          } else if (teleportActive) {
            teleportActive = false;
            teleportArc.visible = false;
            if (teleportRing.visible) {
              playerRig.position.copy(teleportTarget);
              pulseRig(rig, 0.3, 30);
            }
            teleportRing.visible = false;
          }
        }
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

    // Physical wristwatch poke buttons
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

      // Strong haptic vibration tied to UFO hum + searchlight scan proximity!
      hapticsTimer += delta;
      if (hapticsTimer >= 0.12) {
        hapticsTimer = 0;
        const intensity = Math.min(0.85, ufoPulse * 0.24 + scanProximity * 0.55);
        if (intensity > 0.14) pulseHand('both', intensity, 100);
      }
    }

    const peaks = physics.updateHandProximity(handPosCache, (_p, idx) => {
      const r = rigs[idx];
      if (r) pulseRig(r, 0.28, 30);
      callbacks.onThaw();
    });
    for (let i = 0; i < rigs.length; i++) {
      rigs[i].auraUniforms.uTime.value = elapsed;
      rigs[i].auraUniforms.uThaw.value = peaks[i] ?? 0;
      rigs[i].auraUniforms.uPulse.value = ufoPulse;
    }

    holoPanel.setHoveredAction(hoveredHolo);
  };

  function indexOfHand(rig: HandRig): number {
    return rig.index;
  }

  return {
    playerRig,
    getPlayerPosition: () => {
      const wp = new THREE.Vector3();
      camera.getWorldPosition(wp);
      return wp;
    },
    getSpotMode: () => spotMode,
    setSpotMode: (m) => {
      spotMode = m;
    },
    cycleSpotMode,
    isPresenting: () => renderer.xr.isPresenting,
    pulseHand,
    startSession: async () => {
      if (!navigator.xr) {
        callbacks.onError('WebXR недоступен — используй экранный/мобильный режим.');
        return false;
      }
      try {
        const ok = await navigator.xr.isSessionSupported('immersive-vr');
        if (!ok) {
          callbacks.onError('Гарнитура VR не найдена — запущен режим просмотра на экране.');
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
        callbacks.onError(`Ошибка VR: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    },
    endSession: async () => {
      if (activeSession) await activeSession.end();
    },
    update,
    dispose: () => {
      void activeSession?.end();
      arcGeo.dispose();
      teleportRing.geometry.dispose();
    },
  };
}
