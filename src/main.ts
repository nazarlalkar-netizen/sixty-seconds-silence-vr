import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createAliensSystem } from './aliens';
import { SilenceAudioEngine } from './audio';
import { createCharactersSystem } from './characters';
import { createClothSystem } from './cloth';
import { createEnvironment } from './environment';
import { createFxSystem } from './fx';
import { createHoloPanel, type HoloAction } from './holopanel';
import { NpcBrainClient, type CharacterId, type NpcBrainResponse } from './npcBrain';
import { createPhysicsWorld, type PhysicsProp } from './physics';
import { createPlayerAvatar } from './playerAvatar';
import { createStoryDirector } from './story';
import { createProceduralTextures } from './textures';
import type { DifficultyId, GameMode, PostureMode, RadioSubtitle, UfoBeamState } from './types';
import { createRealisticUfo } from './ufo';
import { createWaterStreamSystem } from './water';
import { createWeatherSystem } from './weather';
import { createWristwatch } from './wristwatch';
import { createXrRig } from './xr';
import './style.css';

interface DebugApi {
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  setDifficulty: (d: DifficultyId) => void;
  setGameMode: (g: GameMode) => void;
  triggerAction: (a: HoloAction) => void;
  askNpc: (text: string, who?: CharacterId) => Promise<NpcBrainResponse | null>;
  dismissOverlay: () => void;
  jump: () => void;
  toggleCrouch: () => void;
  toggleMenu: () => void;
  triggerKnockdown: (id: CharacterId) => void;
  triggerBreach: () => void;
  triggerBeam: (on: boolean) => void;
  triggerStoryChoice: (choice: 'transmit' | 'escape') => void;
  triggerBeacon: () => void;
  getStats: () => {
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    gameMode: GameMode;
    storyStage: string;
    charactersLoaded: boolean;
    ufoState: string;
    aliensVisible: boolean;
    nearestAlienDist: number;
    weather: string;
    propCount: number;
    crouching: boolean;
  };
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
  const modeStoryBtn = document.getElementById('mode-story-btn') as HTMLButtonElement;
  const modeSandboxBtn = document.getElementById('mode-sandbox-btn') as HTMLButtonElement;
  const postureStandBtn = document.getElementById('posture-standing-btn') as HTMLButtonElement;
  const postureSitBtn = document.getElementById('posture-sitting-btn') as HTMLButtonElement;
  const postureLieBtn = document.getElementById('posture-lying-btn') as HTMLButtonElement;
  const enterVrBtn = document.getElementById('enter-vr-btn') as HTMLButtonElement;
  const hudVrBtn = document.getElementById('hud-vr-btn') as HTMLButtonElement;
  const startScreenBtn = document.getElementById('start-screen-btn') as HTMLButtonElement;
  const xrStatus = document.getElementById('xr-status') as HTMLParagraphElement;
  const topHud = document.getElementById('top-hud') as HTMLElement;
  const bottomHud = document.getElementById('bottom-hud') as HTMLElement;
  const hudGameMode = document.getElementById('hud-game-mode') as HTMLSpanElement;
  const hudStanceBadge = document.getElementById('hud-stance-badge') as HTMLSpanElement;
  const menuToggleBtn = document.getElementById('menu-toggle-btn') as HTMLButtonElement;
  const jumpBtn = document.getElementById('jump-btn') as HTMLButtonElement;
  const crouchBtn = document.getElementById('crouch-btn') as HTMLButtonElement;
  const weatherBtn = document.getElementById('weather-btn') as HTMLButtonElement;
  const audioToggleBtn = document.getElementById('audio-toggle-btn') as HTMLButtonElement;
  const audioIconOn = document.getElementById('audio-icon-on') as unknown as SVGElement;
  const audioIconOff = document.getElementById('audio-icon-off') as unknown as SVGElement;
  const subtitleBar = document.getElementById('subtitle-bar') as HTMLDivElement;
  const subtitleSpeaker = document.getElementById('subtitle-speaker') as HTMLSpanElement;
  const subtitleText = document.getElementById('subtitle-text') as HTMLSpanElement;
  const chatForm = document.getElementById('chat-form') as HTMLFormElement;
  const chatInput = document.getElementById('chat-input') as HTMLInputElement;
  const vadBtn = document.getElementById('vad-btn') as HTMLButtonElement;
  const micBtn = document.getElementById('mic-btn') as HTMLButtonElement;
  const objectivePill = document.getElementById('objective-pill') as HTMLDivElement;
  const choiceOverlay = document.getElementById('choice-overlay') as HTMLDivElement;
  const choiceEyebrow = document.getElementById('choice-eyebrow') as HTMLParagraphElement;
  const choiceTitle = document.getElementById('choice-title') as HTMLHeadingElement;
  const choiceButtons = document.getElementById('choice-buttons') as HTMLDivElement;
  const completeButtons = document.getElementById('complete-buttons') as HTMLDivElement;
  const choiceTransmitBtn = document.getElementById('choice-transmit-btn') as HTMLButtonElement;
  const choiceEscapeBtn = document.getElementById('choice-escape-btn') as HTMLButtonElement;
  const replayStoryBtn = document.getElementById('replay-story-btn') as HTMLButtonElement;
  const goSandboxBtn = document.getElementById('go-sandbox-btn') as HTMLButtonElement;

  let gameMode: GameMode = 'story';
  let activeSub: RadioSubtitle | null = null;
  let desktopJumpVel = 0;
  let desktopGrounded = true;
  let desktopCrouch = false;
  let desktopCrouchOffset = 0;
  let activeMicChar: CharacterId | null = null;
  let forcedBeamDebug = false;
  let loudPulseTimer = 0;

  const showSubtitle = (sub: RadioSubtitle | null) => {
    activeSub = sub;
    if (sub) {
      subtitleSpeaker.textContent = sub.speaker;
      subtitleText.textContent = sub.text;
      subtitleBar.hidden = false;
    } else {
      subtitleBar.hidden = true;
    }
  };

  // Strict Meta Quest 3 WebGLRenderer budget (72-90 FPS, zero excess supersampling!)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.xr.enabled = true;
  if (typeof renderer.xr.setFramebufferScaleFactor === 'function') {
    renderer.xr.setFramebufferScaleFactor(1.0);
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070b12');
  scene.fog = new THREE.FogExp2('#090e17', 0.0155);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 600);
  camera.position.set(0.35, 1.72, 3.65);

  const audioListener = new THREE.AudioListener();
  camera.add(audioListener);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0.0, 1.55, -2.5);
  controls.minDistance = 0.8;
  controls.maxDistance = 16;
  controls.maxPolarAngle = Math.PI * 0.58;
  controls.update();

  // Single compact primary shadow caster (1024x1024); flashlight adds dynamic 2nd caster only when ON
  const keyLight = new THREE.DirectionalLight('#bfd2e8', 2.28);
  keyLight.position.set(-14, 28, 14);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 85;
  const sc = 15;
  keyLight.shadow.camera.left = -sc;
  keyLight.shadow.camera.right = sc;
  keyLight.shadow.camera.top = sc;
  keyLight.shadow.camera.bottom = -sc;
  keyLight.shadow.bias = -0.0007;
  scene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight('#5c7591', '#2c221b', 1.15);
  scene.add(hemiLight);

  // Zero-shadow lightning rim backlighting the monolithic UFO & wet puddles
  const lightningLight = new THREE.DirectionalLight('#d8e8fa', 0);
  lightningLight.position.set(18, 42, -55);
  scene.add(lightningLight);

  const textures = createProceduralTextures(renderer);
  const env = createEnvironment(renderer, textures);
  scene.environment = env.envMap;
  scene.add(env.group);

  const ufo = createRealisticUfo(textures);
  scene.add(ufo.group);

  const aliens = createAliensSystem(textures);
  scene.add(aliens.group);

  const weather = createWeatherSystem();
  scene.add(weather.group);

  const water = createWaterStreamSystem();
  scene.add(water.group);

  const cloth = createClothSystem(textures);
  scene.add(cloth.group);

  const fx = createFxSystem(textures);
  scene.add(fx.group);

  const playerAvatar = createPlayerAvatar();
  scene.add(playerAvatar.group);

  const audio = new SilenceAudioEngine();
  const watch = createWristwatch();
  const holoPanel = createHoloPanel();
  holoPanel.setVisible(false);
  scene.add(holoPanel.group);
  const npcBrain = new NpcBrainClient();

  let syncHud: () => void = () => undefined;
  const xrPulseRef: { fn: (h: 'left' | 'right' | 'both', i: number, d: number) => void } = { fn: () => undefined };
  let charsRef: ReturnType<typeof createCharactersSystem> | null = null;
  let storyRef: ReturnType<typeof createStoryDirector> | null = null;
  let lightningFlash = 0;
  let thunderTimer = -1;
  const _alertPos = new THREE.Vector3();

  const triggerLightningNow = () => {
    lightningFlash = 0.3;
    thunderTimer = 1.65 + Math.random() * 0.7;
  };

  const physics = await createPhysicsWorld(env.staticColliders, textures, fx, {
    onImpact: (evt) => {
      const k = evt.kindA !== 'static' ? evt.kindA : evt.kindB;
      if (k !== 'static') audio.playImpact(k, evt.speed);
      if (evt.speed > 2.2) {
        _alertPos.set(evt.x, evt.y, evt.z);
        aliens.distractAt(_alertPos, 6.0);
        loudPulseTimer = Math.max(loudPulseTimer, 1.5);
        storyRef?.notifyDistraction();
      }
      xrPulseRef.fn('both', Math.min(0.85, evt.speed / 9), 42);
    },
    onShatter: () => {
      audio.playGlassShatter();
      loudPulseTimer = Math.max(loudPulseTimer, 2.5);
      charsRef?.notifyGlassBreak();
      storyRef?.notifyDistraction();
      xrPulseRef.fn('both', 0.88, 110);
    },
    onFlareAlert: (pos) => {
      aliens.distractAt(pos, 9.0);
      loudPulseTimer = Math.max(loudPulseTimer, 2.5);
      charsRef?.notifyFlare();
      storyRef?.notifyDistraction();
    },
    onDifficultyChange: (d) => {
      holoPanel.updateState(gameMode, d, weather.getMode());
      syncHud();
    },
  });
  scene.add(physics.group);

  // 3 Living GLB Characters: Euphoria Active Ragdoll, 36 poses, 10 Hz Utility AI, SpeechDirector!
  const characters = createCharactersSystem(
    audioListener,
    env,
    physics,
    textures,
    (speaker, text, ttl = 5.5) => {
      showSubtitle({ speaker, text, ttl });
    },
    (ducked) => audio.setSpeechDucking(ducked),
  );
  charsRef = characters;
  scene.add(characters.group);

  const story = createStoryDirector(ufo, aliens, env, audio, characters, physics, triggerLightningNow);
  storyRef = story;

  const updateStoryUi = (stage: string, objectiveText: string | null) => {
    objectivePill.textContent = objectiveText ?? '';
    objectivePill.hidden = gameMode !== 'story' || !objectiveText || !entryOverlay.hidden;

    if (gameMode === 'story' && stage === 'act_5_finale') {
      choiceOverlay.hidden = false;
      choiceEyebrow.textContent = 'ФІНАЛ · ПЕРШИЙ КОНТАКТ';
      choiceTitle.textContent = 'Що робитимеш?';
      choiceButtons.hidden = false;
      completeButtons.hidden = true;
    } else if (gameMode === 'story' && stage === 'complete') {
      choiceOverlay.hidden = false;
      choiceEyebrow.textContent = 'ІСТОРІЯ ЗАВЕРШЕНА';
      choiceTitle.textContent = 'Ви пережили цю ніч!';
      choiceButtons.hidden = true;
      completeButtons.hidden = false;
    } else {
      choiceOverlay.hidden = true;
    }
  };

  choiceTransmitBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    story.onChoice('transmit');
  });
  choiceEscapeBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    story.onChoice('escape');
  });
  replayStoryBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    physics.resetAllProps();
    applyGameMode('story');
  });
  goSandboxBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    applyGameMode('sandbox');
  });

  let currentPosture: PostureMode = 'standing';

  const applyGameMode = (next: GameMode) => {
    gameMode = next;
    modeStoryBtn.classList.toggle('is-active', next === 'story');
    modeSandboxBtn.classList.toggle('is-active', next === 'sandbox');
    choiceOverlay.hidden = true;
    if (next === 'story') {
      story.start();
    } else {
      story.stop();
      objectivePill.hidden = true;
      env.setRooftopLightsOn(true);
      ufo.setBehavior('hidden');
      aliens.hideAll();
      env.setBeaconState('ready');
    }
    holoPanel.updateState(gameMode, physics.getDifficulty(), weather.getMode(), currentPosture);
    syncHud();
  };

  const _lookVec = new THREE.Vector3();

  const buildWorldContext = (pPos: THREE.Vector3, crouching: boolean, sprinting: boolean) => {
    const snap = characters.getWorldContextSnapshot();
    const nearestAlienDist = aliens.getNearestAlienDist(pPos);
    const nearestAlienPos = aliens.getNearestAlienPos(pPos);
    const scanInfo = ufo.getScanInfo();
    return {
      ufo_state: ufo.getState(),
      ufo_beam_active: scanInfo.active || forcedBeamDebug,
      aliens_visible: aliens.isAnyVisible(),
      nearest_alien_dist_m: Number.isFinite(nearestAlienDist) ? Number(nearestAlienDist.toFixed(1)) : null,
      alien_on_main_roof: nearestAlienPos !== null && nearestAlienPos.z > -11.5,
      weather: weather.getMode(),
      story_stage: gameMode === 'story' ? story.getStage() : 'sandbox',
      player_pos: [Number(pPos.x.toFixed(1)), Number(pPos.y.toFixed(1)), Number(pPos.z.toFixed(1))],
      player_crouching: crouching,
      player_sprinting: sprinting,
      recent_event: snap.recent_event,
      npc_states: snap.npc_states,
      fallen_npcs: snap.fallen_npcs,
      floating_npcs: snap.floating_npcs,
    };
  };

  const applyNpcResponse = (res: NpcBrainResponse | null) => {
    if (!res || !res.ok) {
      showSubtitle({ speaker: 'СИСТЕМА', text: 'Не вдалося зв’язатися з ШІ — спробуй ще раз.', ttl: 3.5 });
      return;
    }
    story.notifyPlayerTalked();
    characters.commandAction(res.target_character, res.action, res.target_object, res.emotion);
    if (res.audio_base64) {
      characters.speakAudioBase64(res.target_character, res.audio_base64, res.reply, res.emotion);
    } else {
      characters.speakClip(res.target_character, res.fallback_clip || 'greet', res.reply, res.emotion);
    }
  };

  const askAiByText = async (text: string, forcedChar?: CharacterId): Promise<NpcBrainResponse | null> => {
    const clean = text.trim();
    if (!clean) return null;
    audio.unlock();
    camera.getWorldDirection(_lookVec);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    const preferred = forcedChar ?? characters.getNearestOrGazed(pPos, _lookVec);
    const crouching = xrRig.isPresenting() ? xrRig.isCrouching() : desktopCrouch;
    const sprinting = xrRig.isPresenting() ? xrRig.isSprinting() : keys.has('ShiftLeft') || keys.has('ShiftRight');
    characters.setStatusTag(preferred, 'thinking');
    const res = await npcBrain.ask({
      preferredCharacter: preferred,
      text: clean,
      worldContext: buildWorldContext(pPos, crouching, sprinting),
    });
    characters.setStatusTag(preferred, 'none');
    applyNpcResponse(res);
    return res;
  };

  const syncVadUi = () => {
    const enabled = npcBrain.isVadEnabled();
    vadBtn.setAttribute('aria-pressed', String(enabled));
    vadBtn.textContent = enabled ? 'АВТО-МІК: ВКЛ' : 'АВТО-МІК';
  };

  const toggleVad = async () => {
    audio.unlock();
    const next = !npcBrain.isVadEnabled();
    const ok = await npcBrain.setVadEnabled(next);
    syncVadUi();
    if (next && ok) {
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Авто-слухання увімкнено — говори, напарники тебе чують.', ttl: 4.0 });
    } else if (next && !ok) {
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Немає доступу до мікрофона — пиши у чат нижче.', ttl: 4.0 });
    } else {
      if (activeMicChar) {
        characters.setStatusTag(activeMicChar, 'none');
        activeMicChar = null;
      }
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Авто-слухання вимкнено.', ttl: 2.5 });
    }
  };

  const handlePttStart = async () => {
    audio.unlock();
    micBtn.setAttribute('aria-pressed', 'true');
    const ok = await npcBrain.startPushToTalk();
    if (!ok) {
      micBtn.setAttribute('aria-pressed', 'false');
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Надай доступ до мікрофона або пиши у чат.', ttl: 4.0 });
      return;
    }
    camera.getWorldDirection(_lookVec);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    activeMicChar = characters.getNearestOrGazed(pPos, _lookVec);
    characters.setStatusTag(activeMicChar, 'listening');
  };

  const handlePttStop = async () => {
    micBtn.setAttribute('aria-pressed', 'false');
    if (!npcBrain.isRecording()) return;
    camera.getWorldDirection(_lookVec);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    const target = activeMicChar ?? characters.getNearestOrGazed(pPos, _lookVec);
    activeMicChar = null;
    const crouching = xrRig.isPresenting() ? xrRig.isCrouching() : desktopCrouch;
    const sprinting = xrRig.isPresenting() ? xrRig.isSprinting() : keys.has('ShiftLeft') || keys.has('ShiftRight');
    characters.setStatusTag(target, 'thinking');
    const res = await npcBrain.stopPushToTalkAndAsk(target, buildWorldContext(pPos, crouching, sprinting));
    characters.setStatusTag(target, 'none');
    applyNpcResponse(res);
  };

  const _spawnPos = new THREE.Vector3();
  const handleHoloAction = (action: HoloAction) => {
    audio.unlock();
    audio.playUiClick(true);
    _spawnPos.set(-0.4 + (Math.random() - 0.5) * 1.4, 1.5, -2.0);
    switch (action) {
      case 'mode_story': applyGameMode('story'); break;
      case 'mode_sandbox': applyGameMode('sandbox'); break;
      case 'story':
      case 'realism':
      case 'hardcore':
        physics.setDifficulty(action);
        break;
      case 'posture_standing': applyPosture('standing'); break;
      case 'posture_sitting': applyPosture('sitting'); break;
      case 'posture_lying': applyPosture('lying'); break;
      case 'recenter_view': xrRig.recenterView(); break;
      case 'spawn_water': physics.spawnDynamicProp('water_bottle', _spawnPos); break;
      case 'spawn_cloth': cloth.spawnCloth(`spawned_rag_${Date.now()}`, 'rag', _spawnPos.clone()); break;
      case 'spawn_soft': physics.spawnDynamicProp('gel_ball', _spawnPos); break;
      case 'spawn_glass': physics.spawnDynamicProp('glass_bottle', _spawnPos); break;
      case 'spawn_extinguisher': physics.spawnDynamicProp('extinguisher', _spawnPos); break;
      case 'spawn_flashlight': physics.spawnDynamicProp('flashlight', _spawnPos); break;
      case 'spawn_flare': physics.spawnDynamicProp('flare', _spawnPos); break;
      case 'clear_spawned':
        physics.clearSpawnedProps();
        cloth.clearDynamic();
        water.clear();
        fx.clear();
        break;
      case 'event_flyover': ufo.setBehavior('flyover'); break;
      case 'event_aliens':
        aliens.spawnSquad(true);
        aliens.sendToMainRoof();
        break;
      case 'event_scan':
        ufo.setBehavior('scan');
        characters.notifyUfoState('scan');
        break;
      case 'toggle_weather': {
        const w = weather.toggleMode();
        audio.setWeather(w);
        characters.setWeatherMode(w);
        weatherBtn.textContent = w === 'storm' ? 'ЗЛИВА' : 'ШТИЛЬ';
        holoPanel.updateState(gameMode, physics.getDifficulty(), w, currentPosture);
        break;
      }
    }
  };

  const toggleMenuPanel = () => {
    audio.unlock();
    audio.playUiClick(false);
    camera.getWorldDirection(_lookVec);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    holoPanel.toggleNearPlayer(pPos, _lookVec);
  };

  const xrRig = createXrRig(renderer, camera, env, physics, cloth, holoPanel, watch.group, {
    onHoloAction: handleHoloAction,
    onBeaconPressed: () => story.onBeaconPressed(),
    onToggleMenu: toggleMenuPanel,
    onPttStart: () => void handlePttStart(),
    onPttStop: () => void handlePttStop(),
    onPostureChange: (mode) => {
      currentPosture = mode;
      postureStandBtn.classList.toggle('is-active', mode === 'standing');
      postureSitBtn.classList.toggle('is-active', mode === 'sitting');
      postureLieBtn.classList.toggle('is-active', mode === 'lying');
      holoPanel.updateState(gameMode, physics.getDifficulty(), weather.getMode(), mode);
    },
    onSessionChange: (presenting) => {
      entryOverlay.hidden = presenting;
      topHud.hidden = presenting;
      bottomHud.hidden = presenting;
    },
    onError: (msg) => {
      xrStatus.textContent = msg;
    },
  });
  xrPulseRef.fn = xrRig.pulseHand;
  scene.add(xrRig.playerRig);

  const applyPosture = (mode: PostureMode) => {
    currentPosture = mode;
    postureStandBtn.classList.toggle('is-active', mode === 'standing');
    postureSitBtn.classList.toggle('is-active', mode === 'sitting');
    postureLieBtn.classList.toggle('is-active', mode === 'lying');
    xrRig.setPosture(mode);
    holoPanel.updateState(gameMode, physics.getDifficulty(), weather.getMode(), mode);
  };

  const keys = new Set<string>();

  syncHud = () => {
    const crouching = xrRig.isPresenting() ? xrRig.isCrouching() : desktopCrouch;
    const sprinting = xrRig.isPresenting() ? xrRig.isSprinting() : keys.has('ShiftLeft') || keys.has('ShiftRight');
    hudGameMode.textContent = gameMode === 'story' ? 'СЮЖЕТ' : 'ПІСОЧНИЦЯ';
    hudStanceBadge.dataset.stance = crouching ? 'crouch' : sprinting ? 'sprint' : 'stand';
    hudStanceBadge.textContent = crouching ? 'ПРИСІВ (ТИХО)' : sprinting ? 'БІГ' : 'СТОЯЧИ';
    crouchBtn.textContent = crouching ? 'ВСТАТИ' : 'ПРИСІСТИ';
  };

  applyGameMode('story');
  applyPosture('standing');

  modeStoryBtn.addEventListener('click', () => applyGameMode('story'));
  modeSandboxBtn.addEventListener('click', () => applyGameMode('sandbox'));
  postureStandBtn.addEventListener('click', () => applyPosture('standing'));
  postureSitBtn.addEventListener('click', () => applyPosture('sitting'));
  postureLieBtn.addEventListener('click', () => applyPosture('lying'));

  const enterScreenMode = () => {
    audio.unlock();
    entryOverlay.hidden = true;
    topHud.hidden = false;
    bottomHud.hidden = false;
    if (gameMode === 'story' && objectivePill.textContent) {
      objectivePill.hidden = false;
    }
  };
  const triggerVr = async () => {
    audio.unlock();
    const micOk = await npcBrain.requestMicrophonePermission();
    syncVadUi();
    if (!micOk) {
      xrStatus.textContent = 'Мікрофон вимкнено — гра запуститься без голосового керування.';
    }
    const ok = await xrRig.startSession();
    if (!ok) enterScreenMode();
  };

  const triggerDesktopJump = () => {
    if (xrRig.isPresenting()) {
      xrRig.triggerJump();
    } else if (desktopGrounded) {
      desktopCrouch = false;
      desktopJumpVel = 5.4;
      desktopGrounded = false;
      syncHud();
    }
  };

  const toggleDesktopCrouch = () => {
    if (xrRig.isPresenting()) {
      xrRig.toggleCrouch();
    } else {
      desktopCrouch = !desktopCrouch;
    }
    syncHud();
  };

  enterVrBtn.addEventListener('click', () => void triggerVr());
  hudVrBtn.addEventListener('click', () => void triggerVr());
  startScreenBtn.addEventListener('click', enterScreenMode);
  menuToggleBtn.addEventListener('click', toggleMenuPanel);
  jumpBtn.addEventListener('click', triggerDesktopJump);
  crouchBtn.addEventListener('click', toggleDesktopCrouch);
  weatherBtn.addEventListener('click', () => handleHoloAction('toggle_weather'));
  audioToggleBtn.addEventListener('click', () => {
    audio.unlock();
    const m = !audio.isMuted();
    audio.setMuted(m);
    audioToggleBtn.setAttribute('aria-pressed', String(!m));
    audioIconOn.toggleAttribute('hidden', m);
    audioIconOff.toggleAttribute('hidden', !m);
  });

  vadBtn.addEventListener('click', () => void toggleVad());
  micBtn.addEventListener('pointerdown', () => void handlePttStart());
  micBtn.addEventListener('pointerup', () => void handlePttStop());
  micBtn.addEventListener('pointerleave', () => { if (npcBrain.isRecording()) void handlePttStop(); });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    void askAiByText(text);
  });

  // Clean keyboard controls: WASD walk, Shift sprint, Space jump, C crouch, F flashlight, M menu
  window.addEventListener('keydown', (e) => {
    if (document.activeElement === chatInput) return;
    keys.add(e.code);
    if (!entryOverlay.hidden) return;
    if (e.code === 'Space') {
      e.preventDefault();
      triggerDesktopJump();
    } else if (e.code === 'KeyC') {
      toggleDesktopCrouch();
    } else if (e.code === 'KeyM') {
      toggleMenuPanel();
    } else if (e.code === 'KeyF') {
      const fl = physics.props.find((p) => p.kind === 'flashlight');
      if (fl) physics.togglePropGadget(fl);
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  // Pointer drag/throw + quick menu + beacon clicks
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane();
  const dragIntersect = new THREE.Vector3();
  const dragOffset = new THREE.Vector3();
  const _dragDir = new THREE.Vector3();
  const _throwVel = new THREE.Vector3();
  const ptrSamples: { pos: THREE.Vector3; time: number }[] = [];
  let dragged: PhysicsProp | null = null;
  let elapsed = 0;

  const updatePointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (!entryOverlay.hidden || xrRig.isPresenting()) return;
    audio.unlock();
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);

    if (raycaster.intersectObjects(env.beaconButtonMeshes, false).length > 0) {
      story.onBeaconPressed();
      return;
    }
    if (holoPanel.isVisible()) {
      const hHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      if (hHits.length > 0) {
        const act = holoPanel.getActionByMesh(hHits[0].object);
        if (act) {
          handleHoloAction(act);
          return;
        }
      }
    }
    const pHits = raycaster.intersectObjects(physics.hitMeshes, false);
    if (pHits.length > 0) {
      const p = physics.getPropByMesh(pHits[0].object);
      if (p) {
        dragged = p;
        controls.enabled = false;
        camera.getWorldDirection(_dragDir);
        dragPlane.setFromNormalAndCoplanarPoint(_dragDir.negate(), p.mesh.position);
        if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) dragOffset.copy(p.mesh.position).sub(dragIntersect);
        ptrSamples.length = 0;
        ptrSamples.push({ pos: p.mesh.position.clone(), time: elapsed });
        physics.grabProp(p, 'pointer');
        canvas.setPointerCapture(e.pointerId);
      }
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!entryOverlay.hidden || xrRig.isPresenting()) return;
    updatePointer(e);
    raycaster.setFromCamera(pointer, camera);
    if (dragged) {
      if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) {
        const np = dragIntersect.add(dragOffset);
        physics.moveGrabbedProp(dragged, np);
        ptrSamples.push({ pos: np.clone(), time: elapsed });
        while (ptrSamples.length > 0 && elapsed - ptrSamples[0].time > 0.16) ptrSamples.shift();
      }
      return;
    }
    if (holoPanel.isVisible()) {
      const hh = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
      holoPanel.setHoveredAction(hh.length > 0 ? holoPanel.getActionByMesh(hh[0].object) : null);
    }
  });
  const endDrag = () => {
    if (!dragged) return;
    _throwVel.set(0, 0, 0);
    if (ptrSamples.length >= 2) {
      const a = ptrSamples[0];
      const b = ptrSamples[ptrSamples.length - 1];
      const dt = b.time - a.time;
      if (dt > 0.015) _throwVel.copy(b.pos).sub(a.pos).divideScalar(dt).multiplyScalar(0.85);
    }
    physics.releaseProp(dragged, _throwVel);
    const spd = _throwVel.length();
    if (spd > 2.2) {
      characters.notifyThrownProp(dragged, spd);
      loudPulseTimer = Math.max(loudPulseTimer, 1.2);
    }
    dragged = null;
    controls.enabled = true;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  loadingOverlay.classList.add('is-hidden');

  window.__SILENCE_DEBUG__ = {
    setCamera: (pos, target) => {
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
    },
    setDifficulty: (d) => physics.setDifficulty(d),
    setGameMode: applyGameMode,
    triggerAction: handleHoloAction,
    askNpc: askAiByText,
    dismissOverlay: enterScreenMode,
    jump: triggerDesktopJump,
    toggleCrouch: toggleDesktopCrouch,
    toggleMenu: toggleMenuPanel,
    triggerKnockdown: (id) => characters.applyEuphoriaImpulse(id, -0.6, 0.8, 1.25),
    triggerBreach: () => {
      aliens.spawnSquad(true);
      aliens.sendToMainRoof();
    },
    triggerBeam: (on) => {
      forcedBeamDebug = on;
      ufo.setBehavior(on ? 'scan' : 'patrol');
    },
    triggerStoryChoice: (c) => story.onChoice(c),
    triggerBeacon: () => story.onBeaconPressed(),
    getStats: () => {
      const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
      return {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        gameMode,
        storyStage: story.getStage(),
        charactersLoaded: characters.isLoaded(),
        ufoState: ufo.getState(),
        aliensVisible: aliens.isAnyVisible(),
        nearestAlienDist: Number(aliens.getNearestAlienDist(pPos).toFixed(2)),
        weather: weather.getMode(),
        propCount: physics.props.length,
        crouching: xrRig.isPresenting() ? xrRig.isCrouching() : desktopCrouch,
      };
    },
  };

  let lastMs = performance.now();
  let lastHudMs = 0;
  let nextLightningTimer = 10 + Math.random() * 8;
  let sparkTimer = 1.6;
  let steamTimer = 0;
  let beamDustTimer = 0;

  // Module-scoped loop scratch objects (zero GC churn inside requestAnimationFrame!)
  const _fwd = new THREE.Vector3();
  const _rgt = new THREE.Vector3();
  const _move = new THREE.Vector3();
  const _flOrigin = new THREE.Vector3();
  const _flDir = new THREE.Vector3();
  const _shoveImpulse = new THREE.Vector3();
  const _ufoBeam: UfoBeamState = { active: false, x: 0, z: 0, radius: 6.2 };

  renderer.setAnimationLoop((nowMs) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    elapsed += dt;
    if (loudPulseTimer > 0) loudPulseTimer -= dt;

    // Auto-listening VAD
    npcBrain.tickVad(
      dt,
      () => {
        micBtn.setAttribute('aria-pressed', 'true');
        camera.getWorldDirection(_lookVec);
        const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
        activeMicChar = characters.getNearestOrGazed(pPos, _lookVec);
        characters.setStatusTag(activeMicChar, 'listening');
      },
      () => {
        void handlePttStop();
      },
    );

    // Desktop WASD + Sprint + Jump + Crouch
    if (!xrRig.isPresenting() && entryOverlay.hidden) {
      let fw = 0;
      let st = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) fw += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fw -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) st += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) st -= 1;
      const isSprint = !desktopCrouch && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
      const moveSpeed = desktopCrouch ? 1.8 : isSprint ? 5.2 : 3.4;

      if (fw !== 0 || st !== 0) {
        camera.getWorldDirection(_fwd);
        _fwd.y = 0;
        _fwd.normalize();
        _rgt.crossVectors(_fwd, THREE.Object3D.DEFAULT_UP).normalize();
        _move.set(0, 0, 0).addScaledVector(_fwd, fw).addScaledVector(_rgt, st).normalize().multiplyScalar(moveSpeed * dt);
        const nx = camera.position.x + _move.x;
        const nz = camera.position.z + _move.z;
        if (!env.isPositionBlocked(nx, nz, 0.35)) {
          camera.position.x = nx;
          camera.position.z = nz;
          controls.target.x += _move.x;
          controls.target.z += _move.z;
        }
      }

      const targetCrouch = desktopCrouch ? -0.58 : 0;
      desktopCrouchOffset += (targetCrouch - desktopCrouchOffset) * Math.min(1, dt * 10);
      const eyeFloor = env.sampleGroundHeight(camera.position.x, camera.position.z) + 1.68 + desktopCrouchOffset;
      if (!desktopGrounded || camera.position.y > eyeFloor + 0.01) {
        desktopJumpVel -= 13.5 * dt;
        camera.position.y += desktopJumpVel * dt;
        if (camera.position.y <= eyeFloor) {
          camera.position.y = eyeFloor;
          desktopJumpVel = 0;
          desktopGrounded = true;
        }
      } else {
        camera.position.y += (eyeFloor - camera.position.y) * Math.min(1, dt * 12);
      }
      controls.update();
    }

    const presenting = xrRig.isPresenting();
    const playerPos = presenting ? xrRig.getPlayerPosition() : camera.position;
    const playerCrouching = presenting ? xrRig.isCrouching() : desktopCrouch;
    const playerSprinting = presenting ? xrRig.isSprinting() : keys.has('ShiftLeft') || keys.has('ShiftRight');
    const ufoProx = THREE.MathUtils.clamp(1 - ufo.getDistanceTo(playerPos) / 85, 0.1, 1);

    audio.update(dt, ufoProx);
    const pulse = audio.getUfoPulseLevel();

    // Distant storm lightning flashes backlighting UFO + delayed thunder
    if (weather.getMode() === 'storm') {
      nextLightningTimer -= dt;
      if (nextLightningTimer <= 0) {
        triggerLightningNow();
        nextLightningTimer = 13 + Math.random() * 8;
      }
      if (thunderTimer >= 0) {
        thunderTimer -= dt;
        if (thunderTimer < 0) audio.playThunder();
      }
    }
    if (lightningFlash > 0) {
      lightningFlash = Math.max(0, lightningFlash - dt);
      const pulseCurve = lightningFlash > 0.16 && lightningFlash < 0.21 ? 0.35 : 1.0;
      lightningLight.intensity = 7.2 * (lightningFlash / 0.3) * pulseCurve;
    } else {
      lightningLight.intensity = 0;
    }

    // Electrical sparks & HVAC steam
    sparkTimer -= dt;
    if (sparkTimer <= 0) {
      fx.emitSparks(env.electricalBoxPos, 8);
      audio.playSparkCrackle();
      sparkTimer = 2.4 + Math.random() * 2.8;
    }
    steamTimer -= dt;
    if (steamTimer <= 0) {
      fx.emitSteam(env.ventSteamPos);
      steamTimer = 0.26;
    }

    ufo.update(elapsed, dt, playerPos, pulse);
    const scanInfo = ufo.getScanInfo();
    const scanProx = scanInfo.active ? THREE.MathUtils.clamp(1 - scanInfo.target.distanceTo(playerPos) / 14, 0, 1) : 0;
    _ufoBeam.active = scanInfo.active || forcedBeamDebug;
    _ufoBeam.x = scanInfo.active ? scanInfo.target.x : 0.2;
    _ufoBeam.z = scanInfo.active ? scanInfo.target.z : -1.8;
    _ufoBeam.radius = 6.2;

    if (_ufoBeam.active) {
      beamDustTimer -= dt;
      if (beamDustTimer <= 0) {
        beamDustTimer = 0.09;
        fx.emitBeamDust(_ufoBeam.x, _ufoBeam.z, _ufoBeam.radius);
      }
    }

    // Active gadget interactions: flashlight glare (aliens + NPCs) & extinguisher spray
    let anyExtinguisherOn = false;
    for (let i = 0; i < physics.props.length; i++) {
      const p = physics.props[i];
      if (p.broken || !p.gadgetActive) continue;
      if (p.kind === 'flashlight') {
        p.mesh.getWorldPosition(_flOrigin);
        _flDir.set(0, 1, 0).applyQuaternion(p.mesh.quaternion).normalize();
        aliens.checkFlashlightGlare(_flOrigin, _flDir, () => audio.playAlienHiss());
        characters.checkFlashlightOnFaces(_flOrigin, _flDir);
      } else if (p.kind === 'extinguisher') {
        anyExtinguisherOn = true;
        p.mesh.getWorldPosition(_flOrigin);
        _flDir.set(1, 0, 0).applyQuaternion(p.mesh.quaternion).normalize();
        characters.notifyExtinguisherSpray(_flOrigin, _flDir);
        storyRef?.notifyDistraction();
      }
    }

    const playerLoud =
      npcBrain.isRecording() ||
      npcBrain.getMicLevel() > 0.24 ||
      playerSprinting ||
      anyExtinguisherOn ||
      loudPulseTimer > 0;

    story.update(dt, playerPos.z, showSubtitle, updateStoryUi);
    if (activeSub) {
      activeSub.ttl -= dt;
      if (activeSub.ttl <= 0) showSubtitle(null);
    }

    env.update(elapsed, dt, pulse);
    weather.update(dt, playerPos, env.walkableZones, _ufoBeam);

    // Full-map hunting aliens interacting physically with NPCs (Euphoria knockdowns!) & props
    aliens.update(
      elapsed,
      dt,
      playerPos,
      playerCrouching,
      playerLoud,
      characters.getNpcPositions(),
      env.sampleGroundHeight,
      (npcId, dx, dz) => {
        audio.playTouchThud();
        characters.applyEuphoriaImpulse(npcId, dx, dz, 1.25, 'Прибулець щойно збив із ніг напарника!');
        xrPulseRef.fn('both', 0.72, 95);
      },
      (pos, dx, dz) => {
        for (let i = 0; i < physics.props.length; i++) {
          const p = physics.props[i];
          if (p.broken || p.grabbedBy) continue;
          if (p.mesh.position.distanceToSquared(pos) < 1.35) {
            _shoveImpulse.set(dx * 5.2, 1.6, dz * 5.2);
            physics.shovePropAt(p, _shoveImpulse);
          }
        }
      },
    );

    cloth.update(elapsed, dt, scanInfo.downwashStrength, env.sampleGroundHeight, _ufoBeam);
    const clothCenters = cloth.getClothCenters();
    for (let i = 0; i < clothCenters.length; i++) {
      characters.notifyClothNearHead(clothCenters[i]);
    }
    fx.update(dt);
    physics.update(dt, elapsed, env.sampleGroundHeight, _ufoBeam);

    // Check fast flying props (VR throws, alien shoves, explosions) hitting NPCs -> Euphoria!
    for (let i = 0; i < physics.props.length; i++) {
      const p = physics.props[i];
      if (p.broken || p.grabbedBy) continue;
      const spdSq = p.lastVel.lengthSq();
      if (spdSq > 7.5) {
        characters.notifyThrownProp(p, Math.sqrt(spdSq));
      }
    }

    const waterEmitters = physics.getWaterEmitters();
    if (waterEmitters.length > 0) {
      characters.notifyWaterSplash(waterEmitters[0].mouthWorldPos);
    }
    water.update(dt, waterEmitters, env.sampleGroundHeight);

    const nearestAlienPos = aliens.getNearestAlienPos(playerPos);
    const nearestAlienDist = aliens.getNearestAlienDist(playerPos);
    characters.update(elapsed, dt, playerPos, ufo.position, _ufoBeam, nearestAlienPos, nearestAlienDist);

    if (holoPanel.isVisible()) holoPanel.update(elapsed);
    xrRig.update(elapsed, dt, pulse, scanProx);

    const ht = xrRig.getHandTransforms();
    if (presenting) {
      characters.checkHandInteractions(
        ht.leftPos,
        ht.rightPos,
        ht.leftVel,
        ht.rightVel,
        [ht.leftProp, ht.rightProp],
        (evt) => {
          const hand = evt.handIndex === 0 ? 'left' : 'right';
          if (evt.kind === 'high_five') {
            audio.playHighFiveSlap();
            xrRig.pulseHand(hand, 0.82, 85);
          } else if (evt.kind === 'pull_free') {
            audio.playUiClick(true);
            xrRig.pulseHand(hand, 0.72, 85);
          } else if (evt.kind === 'push') {
            audio.playTouchThud();
            xrRig.pulseHand(hand, 0.65, 70);
          } else {
            audio.playTouchThud();
            xrRig.pulseHand(hand, 0.42, 50);
          }
        },
      );
    }

    playerAvatar.update(
      dt, elapsed, camera, xrRig.playerRig, ht.moveSpeed, ht.verticalVel, ht.grounded,
      presenting, ht.leftPos, ht.leftQuat, ht.rightPos, ht.rightQuat, ht.leftFingers, ht.rightFingers,
    );

    watch.updateDisplay(
      npcBrain.getMicLevel(),
      npcBrain.getStatus(),
      npcBrain.getDiagDetail(),
      gameMode === 'story' ? story.getShortObjective() : 'Вільна гра',
    );

    if (nowMs - lastHudMs > 120) {
      lastHudMs = nowMs;
      syncHud();
    }

    renderer.render(scene, camera);
  });

  window.addEventListener('beforeunload', () => {
    xrRig.dispose();
    playerAvatar.dispose();
    characters.dispose();
    physics.dispose();
    fx.dispose();
    cloth.dispose();
    water.dispose();
    weather.dispose();
    aliens.dispose();
    ufo.dispose();
    holoPanel.dispose();
    watch.dispose();
    env.dispose();
    audio.dispose();
    renderer.dispose();
  });
}

void bootstrap();
