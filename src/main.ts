import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createAliensSystem } from './aliens';
import { SilenceAudioEngine } from './audio';
import { createCharactersSystem } from './characters';
import { createChronoDomeSystem } from './chrono';
import { createClothSystem } from './cloth';
import { createEnvironment } from './environment';
import { createFxSystem } from './fx';
import { createHoloPanel, type HoloAction } from './holopanel';
import { NpcBrainClient, type CharacterId, type NpcBrainResponse } from './npcBrain';
import { createPhysicsWorld, type PhysicsProp } from './physics';
import { createPlayerAvatar } from './playerAvatar';
import { createStoryDirector } from './story';
import { createProceduralTextures } from './textures';
import type { DifficultyId, GameMode, RadioSubtitle, TimeMode } from './types';
import { createRealisticUfo } from './ufo';
import { createWaterStreamSystem } from './water';
import { createWeatherSystem } from './weather';
import { createWristwatch } from './wristwatch';
import { createXrRig } from './xr';
import './style.css';

interface DebugApi {
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  setTimeMode: (m: TimeMode) => void;
  setDifficulty: (d: DifficultyId) => void;
  setGameMode: (g: GameMode) => void;
  triggerAction: (a: HoloAction) => void;
  askNpc: (text: string, who?: CharacterId) => Promise<NpcBrainResponse | null>;
  dismissOverlay: () => void;
  jump: () => void;
  triggerStoryChoice: (choice: 'pulse' | 'protect') => void;
  triggerBeacon: () => void;
  getState: () => {
    mode: TimeMode;
    gameMode: GameMode;
    storyStage: string;
    charactersLoaded: boolean;
    ufoState: string;
    aliensVisible: boolean;
    weather: string;
    remaining: number;
    propCount: number;
    domeCount: number;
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
  const enterVrBtn = document.getElementById('enter-vr-btn') as HTMLButtonElement;
  const hudVrBtn = document.getElementById('hud-vr-btn') as HTMLButtonElement;
  const startScreenBtn = document.getElementById('start-screen-btn') as HTMLButtonElement;
  const xrStatus = document.getElementById('xr-status') as HTMLParagraphElement;
  const topHud = document.getElementById('top-hud') as HTMLElement;
  const bottomHud = document.getElementById('bottom-hud') as HTMLElement;
  const hudModeBadge = document.getElementById('hud-mode-badge') as HTMLSpanElement;
  const hudGameMode = document.getElementById('hud-game-mode') as HTMLSpanElement;
  const watchTimeEl = document.getElementById('watch-time') as HTMLSpanElement;
  const timeToggleBtn = document.getElementById('time-toggle-btn') as HTMLButtonElement;
  const rewindBtn = document.getElementById('rewind-btn') as HTMLButtonElement;
  const jumpBtn = document.getElementById('jump-btn') as HTMLButtonElement;
  const spotModeBtn = document.getElementById('spot-mode-btn') as HTMLButtonElement;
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
  const choicePulseBtn = document.getElementById('choice-pulse-btn') as HTMLButtonElement;
  const choiceProtectBtn = document.getElementById('choice-protect-btn') as HTMLButtonElement;
  const replayStoryBtn = document.getElementById('replay-story-btn') as HTMLButtonElement;
  const goSandboxBtn = document.getElementById('go-sandbox-btn') as HTMLButtonElement;

  let gameMode: GameMode = 'story';
  let activeSub: RadioSubtitle | null = null;
  let desktopJumpVel = 0;
  let desktopGrounded = true;
  let activeMicChar: CharacterId | null = null;
  let prevTimeMode: TimeMode = 'frozen';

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

  // Cinematic WebGLRenderer tuned for Meta Quest 3 (72-90 FPS)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090d14');
  scene.fog = new THREE.FogExp2('#0e131b', 0.008);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 600);
  camera.position.set(0.35, 1.72, 3.65);

  // Spatial 3D audio listener for character voices & lip-sync!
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

  // Realistic moonlight key + warm urban hemisphere bounce
  const keyLight = new THREE.DirectionalLight('#bfd2e5', 2.25);
  keyLight.position.set(-14, 28, 14);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 90;
  const sc = 16;
  keyLight.shadow.camera.left = -sc;
  keyLight.shadow.camera.right = sc;
  keyLight.shadow.camera.top = sc;
  keyLight.shadow.camera.bottom = -sc;
  keyLight.shadow.bias = -0.0007;
  scene.add(keyLight);

  const hemiLight = new THREE.HemisphereLight('#5e758d', '#2b221c', 1.18);
  scene.add(hemiLight);

  // Distant storm lightning flash (no shadow — cheaply backlights UFO silhouette & wet rooftop!)
  const lightningLight = new THREE.DirectionalLight('#d8e6f8', 0);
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

  const chrono = createChronoDomeSystem();
  scene.add(chrono.group);

  const playerAvatar = createPlayerAvatar();
  scene.add(playerAvatar.group);

  const audio = new SilenceAudioEngine();
  const watch = createWristwatch();
  const holoPanel = createHoloPanel();
  scene.add(holoPanel.group);
  const npcBrain = new NpcBrainClient();

  let syncHud: () => void = () => undefined;
  const xrPulseRef: { fn: (h: 'left' | 'right' | 'both', i: number, d: number) => void } = { fn: () => undefined };
  let charsRef: ReturnType<typeof createCharactersSystem> | null = null;
  let storyRef: ReturnType<typeof createStoryDirector> | null = null;
  let lightningFlash = 0;
  let thunderTimer = -1;
  const triggerLightningNow = () => {
    lightningFlash = 0.3;
    thunderTimer = 1.65 + Math.random() * 0.7;
  };

  const physics = await createPhysicsWorld(
    env.staticColliders,
    textures,
    fx,
    (pos) => {
      chrono.spawnDome(pos, 3.5, 16);
      audio.playChronoOpen();
      storyRef?.notifyDistraction();
      xrPulseRef.fn('both', 0.65, 110);
    },
    {
      onImpact: (evt) => {
        const k = evt.kindA !== 'static' ? evt.kindA : evt.kindB;
        if (k !== 'static') audio.playImpact(k, evt.speed);
        if (evt.speed > 2.2) {
          aliens.distractAt(new THREE.Vector3(evt.x, evt.y, evt.z), 5.5);
          storyRef?.notifyDistraction();
        }
        xrPulseRef.fn('both', Math.min(0.85, evt.speed / 9), 42);
      },
      onShatter: () => {
        audio.playGlassShatter();
        charsRef?.notifyGlassBreak();
        storyRef?.notifyDistraction();
        xrPulseRef.fn('both', 0.88, 110);
      },
      onFlareAlert: (pos) => {
        aliens.distractAt(pos, 8.5);
        charsRef?.notifyFlare();
        storyRef?.notifyDistraction();
      },
      onModeChange: (mode) => {
        audio.setTimeMode(mode);
        if (mode === 'frozen') {
          charsRef?.notifyTimeEvent('freeze');
          storyRef?.notifyTimeFreezeTest();
        } else if (mode === 'running' && prevTimeMode === 'frozen') {
          charsRef?.notifyTimeEvent('resume_after_freeze');
        } else if (mode === 'rewinding') {
          charsRef?.notifyTimeEvent('rewind');
        }
        prevTimeMode = mode;
        holoPanel.updateState(gameMode, physics.getDifficulty(), mode, weather.getMode());
        syncHud();
      },
      onDifficultyChange: (d) => {
        holoPanel.updateState(gameMode, d, physics.getTimeMode(), weather.getMode());
        syncHud();
      },
    },
  );
  scene.add(physics.group);

  // 3 Living GLB Characters with SpeechDirector, Audio Ducking, A* NavGraph, 19 smooth poses & touch/pranks!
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
    if (gameMode !== 'story' || !objectiveText) {
      objectivePill.hidden = true;
    } else {
      objectivePill.textContent = objectiveText;
      objectivePill.hidden = false;
    }

    if (gameMode === 'story' && stage === 'stage_5_silence') {
      choiceOverlay.hidden = false;
      choiceEyebrow.textContent = 'ФІНАЛЬНИЙ ВИБІР · 60 СЕКУНД ТИШІ';
      choiceTitle.textContent = 'Що робитимеш?';
      choiceButtons.hidden = false;
      completeButtons.hidden = true;
    } else if (gameMode === 'story' && stage === 'complete') {
      choiceOverlay.hidden = false;
      choiceEyebrow.textContent = 'ІСТОРІЯ ЗАВЕРШЕНА';
      choiceTitle.textContent = '60 секунд тиші — пережито!';
      choiceButtons.hidden = true;
      completeButtons.hidden = false;
    } else {
      choiceOverlay.hidden = true;
    }
  };

  choicePulseBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    story.onChoice('pulse');
  });
  choiceProtectBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    story.onChoice('protect');
  });
  replayStoryBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    applyGameMode('story');
    physics.setTimeMode('running');
  });
  goSandboxBtn.addEventListener('click', () => {
    audio.unlock();
    choiceOverlay.hidden = true;
    applyGameMode('sandbox');
  });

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
      ufo.setBehavior('patrol');
      aliens.spawnSquad(-27.5);
      env.setBeaconState('ready');
    }
    holoPanel.updateState(gameMode, physics.getDifficulty(), physics.getTimeMode(), weather.getMode());
    syncHud();
  };

  const applyNpcResponse = (res: NpcBrainResponse | null) => {
    if (!res || !res.ok) {
      showSubtitle({ speaker: 'СИСТЕМА', text: 'Не вдалося зв’язатися з ШІ — спробуй ще раз.', ttl: 3.5 });
      return;
    }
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
    const look = new THREE.Vector3();
    camera.getWorldDirection(look);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    const preferred = forcedChar ?? characters.getNearestOrGazed(pPos, look);
    characters.setStatusTag(preferred, 'thinking');
    const res = await npcBrain.ask({
      preferredCharacter: preferred,
      text: clean,
      worldContext: {
        ufo_state: ufo.getState(),
        aliens_visible: aliens.isAnyVisible(),
        time_mode: physics.getTimeMode(),
        weather: weather.getMode(),
        player_pos: [Number(pPos.x.toFixed(1)), Number(pPos.y.toFixed(1)), Number(pPos.z.toFixed(1))],
      },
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
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Авто-слухання увімкнено — просто говори, персонажі тебе чують.', ttl: 4.0 });
    } else if (next && !ok) {
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Немає доступу до мікрофона — скористайся текстовим чатом нижче.', ttl: 4.0 });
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
      showSubtitle({ speaker: 'МІКРОФОН', text: 'Надай доступ до мікрофона або скористайся текстовим чатом нижче.', ttl: 4.0 });
      return;
    }
    const look = new THREE.Vector3();
    camera.getWorldDirection(look);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    activeMicChar = characters.getNearestOrGazed(pPos, look);
    characters.setStatusTag(activeMicChar, 'listening');
  };

  const handlePttStop = async () => {
    micBtn.setAttribute('aria-pressed', 'false');
    if (!npcBrain.isRecording()) return;
    const look = new THREE.Vector3();
    camera.getWorldDirection(look);
    const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    const target = activeMicChar ?? characters.getNearestOrGazed(pPos, look);
    activeMicChar = null;
    characters.setStatusTag(target, 'thinking');
    const res = await npcBrain.stopPushToTalkAndAsk(target, {
      ufo_state: ufo.getState(),
      aliens_visible: aliens.isAnyVisible(),
      time_mode: physics.getTimeMode(),
      weather: weather.getMode(),
    });
    characters.setStatusTag(target, 'none');
    applyNpcResponse(res);
  };

  const handleHoloAction = (action: HoloAction) => {
    audio.unlock();
    audio.playUiClick(true);
    const spawnBase = new THREE.Vector3(-0.4 + (Math.random() - 0.5) * 1.4, 1.5, -2.0);
    switch (action) {
      case 'mode_story': applyGameMode('story'); break;
      case 'mode_sandbox': applyGameMode('sandbox'); break;
      case 'story':
      case 'realism':
      case 'hardcore':
        physics.setDifficulty(action);
        break;
      case 'toggle_time': physics.toggleRunPause(); break;
      case 'rewind': physics.startRewind(); break;
      case 'spawn_water': physics.spawnDynamicProp('water_bottle', spawnBase); break;
      case 'spawn_cloth': cloth.spawnCloth(`spawned_rag_${Date.now()}`, 'rag', spawnBase); break;
      case 'spawn_soft': physics.spawnDynamicProp('gel_ball', spawnBase); break;
      case 'spawn_glass': physics.spawnDynamicProp('glass_bottle', spawnBase); break;
      case 'spawn_extinguisher': physics.spawnDynamicProp('extinguisher', spawnBase); break;
      case 'spawn_flashlight': physics.spawnDynamicProp('flashlight', spawnBase); break;
      case 'spawn_flare': physics.spawnDynamicProp('flare', spawnBase); break;
      case 'spawn_chrono': physics.spawnDynamicProp('chrono_grenade', spawnBase); break;
      case 'clear_spawned':
        physics.clearSpawnedProps();
        cloth.clearDynamic();
        water.clear();
        fx.clear();
        chrono.clear();
        break;
      case 'event_flyover': ufo.setBehavior('flyover'); break;
      case 'event_aliens': aliens.spawnSquad(-27.5); break;
      case 'event_scan':
        ufo.setBehavior('scan');
        characters.notifyUfoState('scan');
        break;
      case 'toggle_weather': {
        const w = weather.toggleMode();
        audio.setWeather(w);
        weatherBtn.textContent = w === 'storm' ? 'ЗЛИВА' : 'ШТИЛЬ';
        holoPanel.updateState(gameMode, physics.getDifficulty(), physics.getTimeMode(), w);
        break;
      }
    }
  };

  const xrRig = createXrRig(renderer, camera, env, physics, cloth, holoPanel, watch, {
    onHoloAction: handleHoloAction,
    onBeaconPressed: () => story.onBeaconPressed(),
    onThaw: () => audio.playThawShimmer(),
    onSpotCast: () => audio.playUiClick(true),
    onPttStart: () => void handlePttStart(),
    onPttStop: () => void handlePttStop(),
    onToggleVad: () => void toggleVad(),
    onSessionChange: (presenting) => {
      entryOverlay.hidden = presenting;
      topHud.hidden = presenting;
      bottomHud.hidden = presenting;
    },
    onError: (msg) => { xrStatus.textContent = msg; },
  });
  xrPulseRef.fn = xrRig.pulseHand;
  scene.add(xrRig.playerRig);

  const spotLabelMap = { freeze: 'ПРОМІНЬ: ЗАМ.', accelerate: 'ПРОМІНЬ: ПРИСК.', rewind: 'ПРОМІНЬ: ВІДМ.' };
  syncHud = () => {
    const m = physics.getTimeMode();
    watchTimeEl.textContent = physics.getRemainingTime().toFixed(1);
    watchTimeEl.dataset.mode = m;
    hudModeBadge.dataset.mode = m;
    hudModeBadge.textContent = m === 'running' ? 'ХІД' : m === 'rewinding' ? 'ВІДМОТ.' : 'ПАУЗА';
    hudGameMode.textContent = gameMode === 'story' ? 'СЮЖЕТ' : 'ПІСОЧНИЦЯ';
    timeToggleBtn.dataset.running = String(m === 'running');
    timeToggleBtn.textContent = m === 'running' ? 'ПАУЗА' : 'ПУСК';
    spotModeBtn.textContent = spotLabelMap[xrRig.getSpotMode()];
  };

  applyGameMode('story');
  ufo.setBehavior('patrol');

  modeStoryBtn.addEventListener('click', () => applyGameMode('story'));
  modeSandboxBtn.addEventListener('click', () => applyGameMode('sandbox'));

  const enterScreenMode = () => {
    audio.unlock();
    entryOverlay.hidden = true;
    topHud.hidden = false;
    bottomHud.hidden = false;
  };
  const triggerVr = async () => {
    audio.unlock();
    // Request mic permission & enable auto-VAD BEFORE entering immersive-vr (Quest 3 Browser requirement!)
    const micOk = await npcBrain.setVadEnabled(true);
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
      desktopJumpVel = 5.4;
      desktopGrounded = false;
    }
  };

  enterVrBtn.addEventListener('click', () => void triggerVr());
  hudVrBtn.addEventListener('click', () => void triggerVr());
  startScreenBtn.addEventListener('click', enterScreenMode);
  timeToggleBtn.addEventListener('click', () => { audio.unlock(); physics.toggleRunPause(); });
  rewindBtn.addEventListener('click', () => { audio.unlock(); physics.startRewind(); });
  jumpBtn.addEventListener('click', triggerDesktopJump);
  spotModeBtn.addEventListener('click', () => { audio.unlock(); xrRig.cycleSpotMode(); syncHud(); });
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

  // Keyboard shortcuts (Space = JUMP, T = Pause/Play Time, R = Rewind, F = Flashlight)
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (document.activeElement === chatInput) return;
    keys.add(e.code);
    if (!entryOverlay.hidden) return;
    if (e.code === 'Space') {
      e.preventDefault();
      triggerDesktopJump();
    } else if (e.code === 'KeyT') {
      audio.unlock();
      physics.toggleRunPause();
    } else if (e.code === 'KeyR') {
      physics.startRewind();
    } else if (e.code === 'KeyF') {
      const fl = physics.props.find((p) => p.kind === 'flashlight');
      if (fl) physics.togglePropGadget(fl);
    } else if (e.code === 'KeyQ') { xrRig.setSpotMode('freeze'); syncHud(); }
    else if (e.code === 'KeyE') { xrRig.setSpotMode('accelerate'); syncHud(); }
    else if (e.code === 'KeyZ') { xrRig.setSpotMode('rewind'); syncHud(); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  // Pointer drag/throw + holo panel + transmitter clicks
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane();
  const dragIntersect = new THREE.Vector3();
  const dragOffset = new THREE.Vector3();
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
    const hHits = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
    if (hHits.length > 0) {
      const act = holoPanel.getActionByMesh(hHits[0].object);
      if (act) { handleHoloAction(act); return; }
    }
    const pHits = raycaster.intersectObjects(physics.hitMeshes, false);
    if (pHits.length > 0) {
      const p = physics.getPropByMesh(pHits[0].object);
      if (p) {
        if (e.button === 2) {
          physics.applySpotTime(p, xrRig.getSpotMode());
          audio.playUiClick(true);
          return;
        }
        dragged = p;
        controls.enabled = false;
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        dragPlane.setFromNormalAndCoplanarPoint(dir.negate(), p.mesh.position);
        if (raycaster.ray.intersectPlane(dragPlane, dragIntersect)) dragOffset.copy(p.mesh.position).sub(dragIntersect);
        ptrSamples.length = 0;
        ptrSamples.push({ pos: p.mesh.position.clone(), time: elapsed });
        physics.grabProp(p, 'pointer');
        canvas.setPointerCapture(e.pointerId);
      }
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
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
    const hh = raycaster.intersectObjects(holoPanel.buttonMeshes, false);
    holoPanel.setHoveredAction(hh.length > 0 ? holoPanel.getActionByMesh(hh[0].object) : null);
  });
  const endDrag = () => {
    if (!dragged) return;
    const vel = new THREE.Vector3();
    if (ptrSamples.length >= 2) {
      const a = ptrSamples[0];
      const b = ptrSamples[ptrSamples.length - 1];
      const dt = b.time - a.time;
      if (dt > 0.015) vel.copy(b.pos).sub(a.pos).divideScalar(dt).multiplyScalar(0.85);
    }
    physics.releaseProp(dragged, vel);
    if (vel.length() > 2.2) characters.notifyThrownProp(dragged);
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
    setTimeMode: (m) => physics.setTimeMode(m),
    setDifficulty: (d) => physics.setDifficulty(d),
    setGameMode: applyGameMode,
    triggerAction: handleHoloAction,
    askNpc: askAiByText,
    dismissOverlay: enterScreenMode,
    jump: triggerDesktopJump,
    triggerStoryChoice: (c) => story.onChoice(c),
    triggerBeacon: () => story.onBeaconPressed(),
    getState: () => ({
      mode: physics.getTimeMode(),
      gameMode,
      storyStage: story.getStage(),
      charactersLoaded: characters.isLoaded(),
      ufoState: ufo.getState(),
      aliensVisible: aliens.isAnyVisible(),
      weather: weather.getMode(),
      remaining: Number(physics.getRemainingTime().toFixed(2)),
      propCount: physics.props.length,
      domeCount: chrono.getDomes().length,
    }),
  };

  let lastMs = performance.now();
  let lastHudMs = 0;
  let nextLightningTimer = 10 + Math.random() * 8;
  let sparkTimer = 1.6;
  let steamTimer = 0;
  const fwd = new THREE.Vector3();
  const rgt = new THREE.Vector3();
  const flOrigin = new THREE.Vector3();
  const flDir = new THREE.Vector3();

  renderer.setAnimationLoop((nowMs) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    elapsed += dt;

    // Real-time auto-listening VAD (no button guessing in Quest 3!)
    npcBrain.tickVad(
      dt,
      () => {
        micBtn.setAttribute('aria-pressed', 'true');
        const look = new THREE.Vector3();
        camera.getWorldDirection(look);
        const pPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
        activeMicChar = characters.getNearestOrGazed(pPos, look);
        characters.setStatusTag(activeMicChar, 'listening');
      },
      () => {
        void handlePttStop();
      },
    );

    // Desktop WASD + Jump
    if (!xrRig.isPresenting() && entryOverlay.hidden) {
      let fw = 0;
      let st = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) fw += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) fw -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) st += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) st -= 1;
      if (fw !== 0 || st !== 0) {
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        rgt.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
        const move = new THREE.Vector3().addScaledVector(fwd, fw).addScaledVector(rgt, st).normalize().multiplyScalar(3.6 * dt);
        const nx = camera.position.x + move.x;
        const nz = camera.position.z + move.z;
        if (!env.isPositionBlocked(nx, nz, 0.35)) {
          camera.position.x = nx;
          camera.position.z = nz;
          controls.target.x += move.x;
          controls.target.z += move.z;
        }
      }

      const eyeFloor = env.sampleGroundHeight(camera.position.x, camera.position.z) + 1.68;
      if (!desktopGrounded || camera.position.y > eyeFloor + 0.01) {
        desktopJumpVel -= 13.5 * dt;
        camera.position.y += desktopJumpVel * dt;
        if (camera.position.y <= eyeFloor) {
          camera.position.y = eyeFloor;
          desktopJumpVel = 0;
          desktopGrounded = true;
        }
      }
      controls.update();
    }

    const playerPos = xrRig.isPresenting() ? xrRig.getPlayerPosition() : camera.position;
    const ufoProx = THREE.MathUtils.clamp(1 - ufo.getDistanceTo(playerPos) / 85, 0.1, 1);

    audio.update(dt, physics.getRemainingTime(), ufoProx);
    const pulse = audio.getUfoPulseLevel();
    const tMode = physics.getTimeMode();

    // Distant storm lightning flashes backlighting UFO + delayed thunder!
    if (weather.getMode() === 'storm' && tMode === 'running') {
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
      lightningLight.intensity = 6.8 * (lightningFlash / 0.3) * pulseCurve;
    } else {
      lightningLight.intensity = 0;
    }

    // Damaged electrical box sparks & HVAC vent steam
    if (tMode === 'running') {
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
    }

    ufo.update(elapsed, dt, tMode, playerPos, pulse);
    const scanInfo = ufo.getScanInfo();
    const scanProx = scanInfo.active ? THREE.MathUtils.clamp(1 - scanInfo.target.distanceTo(playerPos) / 14, 0, 1) : 0;
    const ufoBeam = { active: scanInfo.active, x: scanInfo.target.x, z: scanInfo.target.z, radius: 6.5 };

    // Active gadget pranks: flashlight blind (aliens + NPCs!) & extinguisher foam cough
    if (tMode === 'running') {
      for (const p of physics.props) {
        if (p.broken || !p.gadgetActive) continue;
        if (p.kind === 'flashlight') {
          p.mesh.getWorldPosition(flOrigin);
          flDir.set(0, 1, 0).applyQuaternion(p.mesh.quaternion).normalize();
          aliens.checkFlashlightGlare(flOrigin, flDir, () => audio.playAlienHiss());
          characters.checkFlashlightOnFaces(flOrigin, flDir);
        } else if (p.kind === 'extinguisher') {
          p.mesh.getWorldPosition(flOrigin);
          flDir.set(1, 0, 0).applyQuaternion(p.mesh.quaternion).normalize();
          characters.notifyExtinguisherSpray(flOrigin, flDir);
          storyRef?.notifyDistraction();
        }
      }
    }

    chrono.update(elapsed, dt);
    const domes = chrono.getDomes();

    story.update(dt, tMode, showSubtitle, updateStoryUi);
    if (activeSub) {
      activeSub.ttl -= dt;
      if (activeSub.ttl <= 0) showSubtitle(null);
    }

    env.update(elapsed, dt, tMode, pulse);
    weather.update(dt, playerPos, tMode, domes, env.walkableZones, ufoBeam);
    aliens.update(elapsed, dt, tMode, playerPos, domes, env.sampleGroundHeight);
    cloth.update(elapsed, dt, tMode, scanInfo.downwashStrength, domes, env.sampleGroundHeight, ufoBeam);
    if (tMode === 'running') {
      for (const cc of cloth.getClothCenters()) {
        characters.notifyClothNearHead(cc);
      }
    }
    fx.update(dt, tMode, domes);
    physics.update(dt, elapsed, domes, ufoBeam);

    const waterEmitters = physics.getWaterEmitters();
    if (waterEmitters.length > 0 && tMode === 'running') {
      characters.notifyWaterSplash(waterEmitters[0].mouthWorldPos);
    }
    water.update(dt, waterEmitters, tMode, domes, env.sampleGroundHeight);

    const nearestAlien = aliens.getNearestAlienPos(playerPos);
    characters.update(elapsed, dt, tMode, playerPos, ufo.position, scanInfo.active, nearestAlien);

    holoPanel.update(elapsed);
    xrRig.update(elapsed, dt, pulse, scanProx);

    const ht = xrRig.getHandTransforms();
    if (xrRig.isPresenting()) {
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
      xrRig.isPresenting(), ht.leftPos, ht.leftQuat, ht.rightPos, ht.rightQuat, ht.leftFingers, ht.rightFingers,
    );

    watch.updateDisplay(
      physics.getRemainingTime(),
      physics.getTimeLimit(),
      tMode,
      xrRig.getSpotMode(),
      npcBrain.getMicLevel(),
      npcBrain.getStatus(),
    );

    if (nowMs - lastHudMs > 80) {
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
    chrono.dispose();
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
