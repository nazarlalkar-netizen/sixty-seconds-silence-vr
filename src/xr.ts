import * as THREE from 'three';
import type { HoloButtonAction, HoloPanelHandle } from './holopanel';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import { DIFFICULTIES } from './types';
import type { WristwatchHandle } from './wristwatch';

interface HapticActuatorLike {
  pulse: (intensity: number, durationMs: number) => Promise<boolean> | void;
}

interface GamepadWithHaptics {
  hapticActuators?: readonly HapticActuatorLike[];
  buttons: readonly GamepadButton[];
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
  grabOffsetLocal: THREE.Vector3;
  grabQuatOffset: THREE.Quaternion;
  samples: VelocitySample[];
  prevBtnAX: boolean;
  prevBtnBY: boolean;
  prevWristToggle: boolean;
  prevWristRewind: boolean;
  prevHoloPoke: boolean;
}

export interface XrRigHandle {
  group: THREE.Group;
  isPresenting: () => boolean;
  pulseHand: (hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) => void;
  startSession: () => Promise<boolean>;
  endSession: () => Promise<void>;
  update: (elapsed: number, delta: number, ufoPulse: number) => void;
  dispose: () => void;
}

function createTimeAuraMaterial(): {
  mat: THREE.ShaderMaterial;
  uniforms: { uTime: { value: number }; uThaw: { value: number }; uPulse: { value: number } };
} {
  const uniforms = {
    uTime: { value: 0 },
    uThaw: { value: 0 },
    uPulse: { value: 0.3 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uThaw;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 2.5);
        float ripple = 0.65 + 0.35 * sin(vLocalPos.y * 28.0 - uTime * 4.5 + vLocalPos.x * 16.0);
        float alpha = rim * ripple * (0.28 + uThaw * 0.56 + uPulse * 0.14);
        vec3 col = mix(vec3(0.32, 0.78, 1.0), vec3(0.75, 0.96, 1.0), uThaw);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  return { mat, uniforms };
}

function createStylizedHandVisual(): THREE.Group {
  const g = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({
    color: '#1b2636',
    roughness: 0.35,
    metalness: 0.8,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#7fd4ff' });

  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.028, 0.092), shellMat);
  palm.position.set(0, -0.005, 0.01);
  g.add(palm);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0028, 6, 18), glowMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 0.01, -0.01);
  g.add(ring);

  // Subtle fingertip nub to make poking watches/holopanels feel crisp
  const fingerTip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.055, 8), shellMat);
  fingerTip.rotation.x = Math.PI / 2;
  fingerTip.position.set(0, 0.002, -0.055);
  g.add(fingerTip);

  const tipDot = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), glowMat);
  tipDot.position.set(0, 0.002, -0.084);
  g.add(tipDot);

  return g;
}

export function createXrRig(
  renderer: THREE.WebGLRenderer,
  physics: PhysicsWorldHandle,
  holoPanel: HoloPanelHandle,
  watch: WristwatchHandle,
  callbacks: {
    onHoloAction: (action: HoloButtonAction) => void;
    onThawEnter: () => void;
    onGrab: () => void;
    onRelease: () => void;
    onSessionChange: (presenting: boolean) => void;
    onError: (message: string) => void;
  },
): XrRigHandle {
  const group = new THREE.Group();
  group.name = 'webxr_rig';

  const raycaster = new THREE.Raycaster();
  const tempMatrix = new THREE.Matrix4();
  const tempQuat = new THREE.Quaternion();
  const tempVec = new THREE.Vector3();
  const handWorldPositions = [new THREE.Vector3(0, -100, 0), new THREE.Vector3(0, -100, 0)];

  let activeSession: XRSession | null = null;
  let ufoHapticTimer = 0;

  const rigs: HandRig[] = [0, 1].map((index) => {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);

    const visual = createStylizedHandVisual();
    grip.add(visual);

    // Translucent Fresnel Time Aura sphere encircling each hand
    const aura = createTimeAuraMaterial();
    const auraMesh = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 16), aura.mat);
    auraMesh.position.set(0, 0, -0.02);
    grip.add(auraMesh);

    // Subtle pointer ray for distant holographic panel buttons
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -2.5),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: '#7fd4ff',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const rayLine = new THREE.Line(lineGeo, lineMat);
    rayLine.visible = false;
    controller.add(rayLine);

    group.add(controller);
    group.add(grip);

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
      grabOffsetLocal: new THREE.Vector3(),
      grabQuatOffset: new THREE.Quaternion(),
      samples: [],
      prevBtnAX: false,
      prevBtnBY: false,
      prevWristToggle: false,
      prevWristRewind: false,
      prevHoloPoke: false,
    };

    controller.addEventListener('connected', (evt) => {
      const src = evt.data as XRInputSource;
      rig.inputSource = src;
      rig.handedness = src.handedness;
      rig.rayLine.visible = true;

      // Mount wristwatch onto left wrist grip
      if (src.handedness === 'left') {
        grip.add(watch.group);
      } else if (src.handedness === 'none' && index === 0 && !watch.group.parent) {
        grip.add(watch.group);
      }
    });

    controller.addEventListener('disconnected', () => {
      rig.inputSource = null;
      rig.handedness = 'none';
      rig.rayLine.visible = false;
      if (rig.grabbedProp) {
        physics.releaseProp(rig.grabbedProp, new THREE.Vector3(0, 0, 0));
        rig.grabbedProp = null;
      }
    });

    const tryHoloRayClick = (): boolean => {
      tempMatrix.identity().extractRotation(controller.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
      const hits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      if (hits.length > 0) {
        const action = holoPanel.getActionByMesh(hits[0].object);
        if (action) {
          callbacks.onHoloAction(action);
          pulseRig(rig, 0.5, 45);
          return true;
        }
      }
      return false;
    };

    const tryGrab = () => {
      if (rig.grabbedProp) return;
      rig.grip.getWorldPosition(tempVec);
      const cfg = DIFFICULTIES[physics.getDifficulty()];
      let candidate = physics.findNearestProp(tempVec, cfg.grabAssistRadius);

      // Ray fallback when pointing from a short distance (especially helpful in "Сюжет" mode!)
      if (!candidate) {
        tempMatrix.identity().extractRotation(controller.matrixWorld);
        raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
        const hits = raycaster.intersectObjects(physics.hitMeshes, false);
        if (hits.length > 0 && hits[0].distance < 3.6 + cfg.grabAssistRadius) {
          candidate = physics.getPropByMesh(hits[0].object);
        }
      }

      if (!candidate) return;

      rig.grabbedProp = candidate;
      rig.samples.length = 0;

      // Save offset in controller grip space so moving feels solid and natural
      const invGripQuat = rig.grip.getWorldQuaternion(tempQuat).clone().invert();
      rig.grabOffsetLocal.copy(candidate.mesh.position).sub(tempVec).applyQuaternion(invGripQuat);
      rig.grabQuatOffset.copy(invGripQuat).multiply(candidate.mesh.quaternion);

      physics.grabProp(candidate, `vr_${index}`);
      pulseRig(rig, 0.45, 55);
      callbacks.onGrab();
    };

    const tryRelease = () => {
      if (!rig.grabbedProp) return;
      const throwVel = computeThrowVelocity(rig.samples);
      physics.releaseProp(rig.grabbedProp, throwVel);
      pulseRig(rig, 0.3, 35);
      callbacks.onRelease();
      rig.grabbedProp = null;
      rig.samples.length = 0;
    };

    controller.addEventListener('selectstart', () => {
      if (!tryHoloRayClick()) {
        tryGrab();
      }
    });
    controller.addEventListener('selectend', () => {
      tryRelease();
    });
    controller.addEventListener('squeezestart', () => {
      tryGrab();
    });
    controller.addEventListener('squeezeend', () => {
      tryRelease();
    });

    return rig;
  });

  function pulseRig(rig: HandRig, intensity: number, durationMs: number) {
    const gp = rig.inputSource?.gamepad as unknown as GamepadWithHaptics | undefined;
    const actuator = gp?.hapticActuators?.[0];
    if (!actuator || intensity <= 0.01) return;
    try {
      void actuator.pulse(Math.min(1, intensity), Math.max(10, durationMs));
    } catch {
      // Ignore unsupported haptic actuator errors silently
    }
  }

  function pulseHand(hand: 'left' | 'right' | 'both', intensity: number, durationMs: number) {
    for (const rig of rigs) {
      if (!rig.inputSource) continue;
      if (hand === 'both' || rig.handedness === hand || rig.handedness === 'none') {
        pulseRig(rig, intensity, durationMs);
      }
    }
  }

  function computeThrowVelocity(samples: VelocitySample[]): THREE.Vector3 {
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
    if (dt < 0.012) return new THREE.Vector3();
    return last.pos.clone().sub(first.pos).divideScalar(dt);
  }

  const startSession = async (): Promise<boolean> => {
    if (!navigator.xr) {
      callbacks.onError('WebXR недоступен в этом браузере. Используйте Meta Quest Browser или управление на экране.');
      return false;
    }
    try {
      const supported = await navigator.xr.isSessionSupported('immersive-vr');
      if (!supported) {
        callbacks.onError('VR-гарнитура не обнаружена. Запустил интерактивный просмотр на экране.');
        return false;
      }

      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
      });
      activeSession = session;
      session.addEventListener('end', () => {
        activeSession = null;
        for (const r of rigs) {
          if (r.grabbedProp) {
            physics.releaseProp(r.grabbedProp, new THREE.Vector3());
            r.grabbedProp = null;
          }
        }
        callbacks.onSessionChange(false);
      });
      await renderer.xr.setSession(session);
      callbacks.onSessionChange(true);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      callbacks.onError(`Не удалось открыть VR-сессию: ${msg}`);
      return false;
    }
  };

  const endSession = async () => {
    if (activeSession) {
      await activeSession.end();
    }
  };

  const update = (elapsed: number, delta: number, ufoPulse: number) => {
    const presenting = renderer.xr.isPresenting;
    let hoveredHolo: HoloButtonAction | null = null;

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      if (!presenting || !rig.inputSource) {
        handWorldPositions[i].set(0, -100, 0);
        rig.auraMesh.visible = false;
        continue;
      }

      rig.auraMesh.visible = true;
      rig.grip.getWorldPosition(rig.worldPos);
      handWorldPositions[i].copy(rig.worldPos);

      // Record smoothed grip position samples for accurate throwing
      rig.samples.push({ pos: rig.worldPos.clone(), time: elapsed });
      while (rig.samples.length > 0 && elapsed - rig.samples[0].time > 0.16) {
        rig.samples.shift();
      }

      // Move grabbed object with hand
      if (rig.grabbedProp) {
        rig.grip.getWorldQuaternion(tempQuat);
        const targetPos = rig.grabOffsetLocal.clone().applyQuaternion(tempQuat).add(rig.worldPos);
        const targetQuat = tempQuat.clone().multiply(rig.grabQuatOffset);
        physics.moveGrabbedProp(rig.grabbedProp, targetPos, targetQuat);
      }

      // Poll Quest 3 A/X (button 4) and B/Y (button 5)
      const gp = rig.inputSource.gamepad as unknown as GamepadWithHaptics | undefined;
      if (gp && gp.buttons) {
        const axPressed = Boolean(gp.buttons[4]?.pressed);
        const byPressed = Boolean(gp.buttons[5]?.pressed);
        if (axPressed && !rig.prevBtnAX) {
          physics.toggleRunPause();
          watch.pressFeedback('toggle');
          pulseRig(rig, 0.55, 60);
        }
        if (byPressed && !rig.prevBtnBY) {
          physics.startRewind();
          watch.pressFeedback('rewind');
          pulseRig(rig, 0.65, 85);
        }
        rig.prevBtnAX = axPressed;
        rig.prevBtnBY = byPressed;
      }

      // Hover laser ray onto holographic panel
      tempMatrix.identity().extractRotation(rig.controller.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(rig.controller.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
      const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      if (holoHits.length > 0) {
        hoveredHolo = holoPanel.getActionByMesh(holoHits[0].object);
      }

      // Direct hand poke against holographic panel buttons
      let pokingHolo = false;
      for (const bm of holoPanel.buttonMeshes) {
        bm.getWorldPosition(tempVec);
        if (rig.worldPos.distanceTo(tempVec) < 0.085) {
          pokingHolo = true;
          if (!rig.prevHoloPoke) {
            const action = holoPanel.getActionByMesh(bm);
            if (action) {
              callbacks.onHoloAction(action);
              pulseRig(rig, 0.55, 50);
            }
          }
          break;
        }
      }
      rig.prevHoloPoke = pokingHolo;
    }

    // Check right-hand physical poke on left wristwatch buttons
    if (presenting) {
      const otherHand = rigs.find((r) => r.inputSource && r.handedness === 'right') ?? rigs[1];
      if (otherHand.inputSource) {
        const hitToggle = otherHand.worldPos.distanceTo(watch.toggleButtonWorldPos) < 0.055;
        const hitRewind = otherHand.worldPos.distanceTo(watch.rewindButtonWorldPos) < 0.055;
        if (hitToggle && !otherHand.prevWristToggle) {
          physics.toggleRunPause();
          watch.pressFeedback('toggle');
          pulseHand('both', 0.6, 65);
        }
        if (hitRewind && !otherHand.prevWristRewind) {
          physics.startRewind();
          watch.pressFeedback('rewind');
          pulseHand('both', 0.65, 85);
        }
        otherHand.prevWristToggle = hitToggle;
        otherHand.prevWristRewind = hitRewind;
      }
    }

    // Update hand aura thaw proximity & gentle haptic ping on entering thaw field
    const peakThaws = physics.updateHandProximity(handWorldPositions, (_prop, handIdx) => {
      const rig = rigs[handIdx];
      if (rig) pulseRig(rig, 0.28, 35);
      callbacks.onThawEnter();
    });

    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i];
      rig.auraUniforms.uTime.value = elapsed;
      rig.auraUniforms.uThaw.value = THREE.MathUtils.lerp(rig.auraUniforms.uThaw.value, peakThaws[i] ?? 0, 0.2);
      rig.auraUniforms.uPulse.value = ufoPulse;
      const scale = 1 + (peakThaws[i] ?? 0) * 0.26 + ufoPulse * 0.06;
      rig.auraMesh.scale.setScalar(scale);
    }

    holoPanel.setHoveredAction(hoveredHolo);

    // Subtle deep continuous haptics synced to the UFO sub-bass pulsation!
    if (presenting) {
      ufoHapticTimer += delta;
      if (ufoHapticTimer >= 0.14) {
        ufoHapticTimer = 0;
        if (ufoPulse > 0.42) {
          const strength = (ufoPulse - 0.35) * (physics.getTimeMode() === 'running' ? 0.3 : 0.19);
          pulseHand('both', strength, 115);
        }
      }
    }
  };

  const dispose = () => {
    void endSession();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  };

  return {
    group,
    isPresenting: () => renderer.xr.isPresenting,
    pulseHand,
    startSession,
    endSession,
    update,
    dispose,
  };
}
