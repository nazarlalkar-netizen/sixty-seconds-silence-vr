import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SilenceAudioEngine } from './audio';
import { createEnvironment } from './environment';
import { createHoloDifficultyPanel, type HoloButtonAction } from './holopanel';
import { createPhysicsWorld, type PhysicsProp } from './physics';
import { createProceduralTextures } from './textures';
import type { DifficultyId, TimeMode } from './types';
import { createColossalUfo } from './ufo';
import { createWristwatch } from './wristwatch';
import { createXrRig } from './xr';
import './style.css';

interface DebugApi {
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  setTimeMode: (mode: TimeMode) => void;
  setDifficulty: (id: DifficultyId) => void;
  dismissOverlay: () => void;
  getState: () => {
    mode: TimeMode;
    remaining: number;
    difficulty: DifficultyId;
    propCount: number;
    ufoPulse: number;
  };
  inspectPropPositions: () => { id: string; pos: [number, number, number] }[];
}

declare global {
  interface Window {
    __SILENCE_DEBUG__?: DebugApi;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const loadingOverlay = document.getElementById('loading-overlay') as HTMLDivElement;
  const entryOverlay = document.getElementById('entry-overlay') as HTMLDivElement;
  const enterVrBtn = document.getElementById('enter-vr-btn') as HTMLButtonElement;
  const hudVrBtn = document.getElementById('hud-vr-btn') as HTMLButtonElement;
  const startScreenBtn = document.getElementById('start-screen-btn') as HTMLButtonElement;
  const xrStatus = document.getElementById('xr-status') as HTMLParagraphElement;
  const topHud = document.getElementById('top-hud') as HTMLElement;
  const bottomHud = document.getElementById('bottom-hud') as HTMLElement;
  const hudModeBadge = document.getElementById('hud-mode-badge') as HTMLSpanElement;
  const watchTimeEl = document.getElementById('watch-time') as HTMLSpanElement;
  const timeToggleBtn = document.getElementById('time-toggle-btn') as HTMLButtonElement;
  const rewindBtn = document.getElementById('rewind-btn') as HTMLButtonElement;
  const audioToggleBtn = document.getElementById('audio-toggle-btn') as HTMLButtonElement;
  const audioIconOn = document.getElementById('audio-icon-on') as unknown as SVGElement;
  const audioIconOff = document.getElementById('audio-icon-off') as unknown as SVGElement;
  const announcer = document.getElementById('sr-announcer') as HTMLDivElement;

  const announce = (msg: string) => {
    announcer.textContent = '';
    requestAnimationFrame(() => {
      announcer.textContent = msg;
    });
  };

  // WebGLRenderer tuned for Meta Quest 3 (72–90 FPS stability)
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070c17');
  scene.fog = new THREE.FogExp2('#0b1322', 0.0068);

  // Desktop/mobile camera framed to showcase foreground props, holo panel, skyline & colossal UFO
  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 560);
  camera.position.set(0.35, 1.78, 3.0);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(-0.2, 2.45, -5.6);
  controls.minDistance = 1.1;
  controls.maxDistance = 14.0;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.update();

  // Single shadow-casting directional light + twilight hemisphere + subtle UFO core glow light
  const keyLight = new THREE.DirectionalLight('#b4e0ff', 2.85);
  keyLight.position.set(-10, 26, 12);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 85;
  const sc = 11.5;
  keyLight.shadow.camera.left = -sc;
  keyLight.shadow.camera.right = sc;
  keyLight.shadow.camera.top = sc;
  keyLight.shadow.camera.bottom = -sc;
  keyLight.shadow.bias = -0.0007;
  scene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight('#5c82b5', '#2c2529', 1.18);
  scene.add(hemiLight);

  const beamBounceLight = new THREE.PointLight('#52d4ff', 18, 28, 1.35);
  beamBounceLight.position.set(0, 5.2, -5.5);
  scene.add(beamBounceLight);

  // Procedural PBR textures (zero external URLs!)
  const textures = createProceduralTextures(renderer);

  // Rooftop, sky dome, procedural PMREM environment reflections & megacity skyline
  const environment = createEnvironment(renderer, textures);
  scene.environment = environment.envMap;
  scene.add(environment.group);

  // Colossal alien mothership
  const ufo = createColossalUfo(textures);
  scene.add(ufo.group);

  // Web Audio API "Hans Zimmer" procedural engine
  const audio = new SilenceAudioEngine();

  // Wristwatch (mounted on left Quest 3 controller in VR)
  const watch = createWristwatch();

  // Holographic difficulty selection panel on rooftop pedestal
  const holoPanel = createHoloDifficultyPanel();
  scene.add(holoPanel.group);

  // Sync helper references (filled right after physics init)
  let syncHudFn: () => void = () => undefined;

  const xrRigRef: { pulse: (h: 'left' | 'right' | 'both', i: number, d: number) => void } = {
    pulse: () => undefined,
  };

  // Rapier3D physics world
  const physics = await createPhysicsWorld(environment.staticColliders, textures, {
    onImpact: (evt) => {
      const kind = evt.kindA !== 'static' ? evt.kindA : evt.kindB;
      if (kind !== 'static') {
        audio.playImpact(kind, evt.speed);
      }
      const strength = Math.min(0.85, evt.speed / 8.5);
      xrRigRef.pulse('both', strength, 45);
    },
    onModeChange: (mode) => {
      audio.setTimeMode(mode);
      holoPanel.updateState(physics.getDifficulty(), mode);
      syncHudFn();
      const label = mode === 'running' ? 'Время запущено' : mode === 'rewinding' ? 'Перемотка сцены' : 'Время заморожено';
      announce(label);
    },
    onDifficultyChange: (id) => {
      holoPanel.updateState(id, physics.getTimeMode());
      syncHudFn();
      announce(`Сложность изменена`);
    },
  });
  scene.add(physics.group);

  const handleHoloAction = (action: HoloButtonAction) => {
    audio.unlock();
    if (action === 'toggle_time') {
      physics.toggleRunPause();
      audio.playUiClick(true);
    } else if (action === 'rewind') {
      physics.startRewind();
      audio.playUiClick(true);
    } else {
      physics.setDifficulty(action);
      audio.playUiClick(false);
    }
  };

  // WebXR rig (controllers, Time Aura, haptics, wrist watch mount)
  const xrRig = createXrRig(renderer, physics, holoPanel, watch, {
    onHoloAction: handleHoloAction,
    onThawEnter: () => audio.playThawShimmer(),
    onGrab: () => audio.playUiClick(false),
    onRelease: () => audio.playUiClick(true),
    onSessionChange: (presenting) => {
      if (presenting) {
        entryOverlay.hidden = true;
        topHud.hidden = true;
        bottomHud.hidden = true;
      } else {
        topHud.hidden = false;
        bottomHud.hidden = false;
      }
    },
    onError: (msg) => {
      xrStatus.textContent = msg;
      announce(msg);
    },
  });
  xrRigRef.pulse = xrRig.pulseHand;
  scene.add(xrRig.group);

  // Sync HUD DOM mirror
  syncHudFn = () => {
    const mode = physics.getTimeMode();
    const rem = physics.getRemainingTime();
    watchTimeEl.textContent = rem.toFixed(1);
    watchTimeEl.dataset.mode = mode;
    watchTimeEl.dataset.urgent = String(mode === 'running' && rem < 10);

    hudModeBadge.dataset.mode = mode;
    hudModeBadge.textContent = mode === 'running' ? 'ХОД ВРЕМЕНИ' : mode === 'rewinding' ? 'ОТМОТКА' : 'ПАУЗА';

    timeToggleBtn.dataset.running = String(mode === 'running');
    timeToggleBtn.textContent = mode === 'running' ? 'ЗАМОРОЗИТЬ' : rem <= 0.05 ? 'СНАЧАЛА' : 'ПУСК';
  };
  syncHudFn();

  // Check WebXR capability subtly on launch
  if (navigator.xr) {
    navigator.xr
      .isSessionSupported('immersive-vr')
      .then((ok) => {
        if (!ok) {
          xrStatus.textContent = 'Гарнитура не подключена — доступна проверка с экрана или телефона.';
        }
      })
      .catch(() => {
        xrStatus.textContent = 'Доступна проверка с экрана (мышь или тач).';
      });
  } else {
    xrStatus.textContent = 'Открой на Meta Quest 3 для VR или проверь сцену прямо на экране.';
  }

  const enterScreenMode = () => {
    audio.unlock();
    entryOverlay.hidden = true;
    topHud.hidden = false;
    bottomHud.hidden = false;
    announce('Режим просмотра на экране активирован');
  };

  const triggerEnterVr = async () => {
    audio.unlock();
    const started = await xrRig.startSession();
    if (!started) {
      // Smoothly let desktop/phone users keep playing instead of blocking them
      enterScreenMode();
    }
  };

  enterVrBtn.addEventListener('click', () => void triggerEnterVr());
  hudVrBtn.addEventListener('click', () => void triggerEnterVr());
  startScreenBtn.addEventListener('click', enterScreenMode);

  timeToggleBtn.addEventListener('click', () => {
    audio.unlock();
    physics.toggleRunPause();
    audio.playUiClick(true);
  });

  rewindBtn.addEventListener('click', () => {
    audio.unlock();
    physics.startRewind();
    audio.playUiClick(true);
  });

  audioToggleBtn.addEventListener('click', () => {
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    audioToggleBtn.setAttribute('aria-pressed', String(!nextMuted));
    audioToggleBtn.setAttribute('aria-label', nextMuted ? 'Включить звук' : 'Отключить звук');
    audioIconOn.toggleAttribute('hidden', nextMuted);
    audioIconOff.toggleAttribute('hidden', !nextMuted);
  });

  window.addEventListener('keydown', (evt) => {
    if (evt.code === 'Space' && !entryOverlay.hidden) return;
    if (evt.code === 'Space') {
      evt.preventDefault();
      audio.unlock();
      physics.toggleRunPause();
    } else if (evt.code === 'KeyR') {
      audio.unlock();
      physics.startRewind();
    } else if (evt.code === 'KeyM') {
      audioToggleBtn.click();
    }
  });

  // Desktop / Mobile raycast pointer interaction (click holo panel, drag & throw physics props!)
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane();
  const dragIntersect = new THREE.Vector3();
  const dragOffset = new THREE.Vector3();
  const pointerSamples: { pos: THREE.Vector3; time: number }[] = [];
  let draggedProp: PhysicsProp | null = null;
  let clockElapsed = 0;

  const updatePointerNdc = (evt: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((evt.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((evt.clientY - rect.top) / rect.height) * 2 + 1;
  };

  canvas.addEventListener('pointerdown', (evt) => {
    if (!entryOverlay.hidden || xrRig.isPresenting()) return;
    audio.unlock();
    updatePointerNdc(evt);
    raycaster.setFromCamera(pointer, camera);

    // 1. Check holographic difficulty panel first
    const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
    if (holoHits.length > 0) {
      const action = holoPanel.getActionByMesh(holoHits[0].object);
      if (action) {
        handleHoloAction(action);
        return;
      }
    }

    // 2. Check dynamic physics objects
    const propHits = raycaster.intersectObjects(physics.hitMeshes, false);
    if (propHits.length > 0) {
      const prop = physics.getPropByMesh(propHits[0].object);
      if (prop) {
        draggedProp = prop;
        controls.enabled = false;
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), prop.mesh.position);
        if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
          dragOffset.copy(prop.mesh.position).sub(dragIntersect);
        } else {
          dragOffset.set(0, 0, 0);
        }
        pointerSamples.length = 0;
        pointerSamples.push({ pos: prop.mesh.position.clone(), time: clockElapsed });
        physics.grabProp(prop, 'pointer');
        audio.playThawShimmer();
        canvas.setPointerCapture(evt.pointerId);
      }
    }
  });

  canvas.addEventListener('pointermove', (evt) => {
    if (!entryOverlay.hidden || xrRig.isPresenting()) return;
    updatePointerNdc(evt);
    raycaster.setFromCamera(pointer, camera);

    if (draggedProp) {
      if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
        const nextPos = dragIntersect.add(dragOffset);
        physics.moveGrabbedProp(draggedProp, nextPos);
        pointerSamples.push({ pos: nextPos.clone(), time: clockElapsed });
        while (pointerSamples.length > 0 && clockElapsed - pointerSamples[0].time > 0.16) {
          pointerSamples.shift();
        }
      }
      return;
    }

    // Hover feedback for holo panel buttons
    const holoHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
    const hoveredAction = holoHits.length > 0 ? holoPanel.getActionByMesh(holoHits[0].object) : null;
    holoPanel.setHoveredAction(hoveredAction);
    if (hoveredAction) {
      canvas.style.cursor = 'pointer';
    } else {
      const propHits = raycaster.intersectObjects(physics.hitMeshes, false);
      canvas.style.cursor = propHits.length > 0 ? 'grab' : 'default';
    }
  });

  const endPointerDrag = () => {
    if (!draggedProp) return;
    const vel = new THREE.Vector3();
    if (pointerSamples.length >= 2) {
      const last = pointerSamples[pointerSamples.length - 1];
      const first = pointerSamples[0];
      const dt = last.time - first.time;
      if (dt > 0.015) {
        vel.copy(last.pos).sub(first.pos).divideScalar(dt).multiplyScalar(0.85);
      }
    }
    physics.releaseProp(draggedProp, vel);
    draggedProp = null;
    controls.enabled = true;
    canvas.style.cursor = 'default';
  };

  canvas.addEventListener('pointerup', endPointerDrag);
  canvas.addEventListener('pointercancel', endPointerDrag);

  // Resize handler
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Hide loading screen smoothly
  loadingOverlay.classList.add('is-hidden');

  // Expose debug helper for automated screenshot verification
  window.__SILENCE_DEBUG__ = {
    setCamera: (pos, target) => {
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
    },
    setTimeMode: (mode) => physics.setTimeMode(mode),
    setDifficulty: (id) => physics.setDifficulty(id),
    dismissOverlay: () => enterScreenMode(),
    getState: () => ({
      mode: physics.getTimeMode(),
      remaining: Number(physics.getRemainingTime().toFixed(2)),
      difficulty: physics.getDifficulty(),
      propCount: physics.props.length,
      ufoPulse: Number(audio.getUfoPulseLevel().toFixed(3)),
    }),
    inspectPropPositions: () =>
      physics.props.map((p) => ({
        id: p.id,
        pos: [
          Number(p.mesh.position.x.toFixed(2)),
          Number(p.mesh.position.y.toFixed(2)),
          Number(p.mesh.position.z.toFixed(2)),
        ],
      })),
  };

  // Animation loop (WebXR-compatible via renderer.setAnimationLoop)
  let lastTimeMs = performance.now();
  let lastHudSync = 0;

  renderer.setAnimationLoop((nowMs) => {
    const delta = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;
    clockElapsed += delta;

    if (!xrRig.isPresenting()) {
      controls.update();
    }

    audio.update(delta, physics.getRemainingTime());
    const ufoPulse = audio.getUfoPulseLevel();

    ufo.update(clockElapsed, delta, physics.getTimeMode(), ufoPulse);
    environment.update(clockElapsed, delta, physics.getTimeMode(), ufoPulse);
    holoPanel.update(clockElapsed);

    xrRig.update(clockElapsed, delta, ufoPulse);
    physics.update(delta, clockElapsed);

    watch.updateDisplay(physics.getRemainingTime(), physics.getTimeLimit(), physics.getTimeMode());

    // Modulate cool overhead energy light slightly with UFO heartbeat
    beamBounceLight.intensity = 10 + ufoPulse * 11;

    if (nowMs - lastHudSync > 70) {
      lastHudSync = nowMs;
      syncHudFn();
    }

    renderer.render(scene, camera);
  });

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    xrRig.dispose();
    physics.dispose();
    holoPanel.dispose();
    watch.dispose();
    ufo.dispose();
    environment.dispose();
    audio.dispose();
    renderer.dispose();
  });
}

void bootstrap();
