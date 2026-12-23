import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { EnvironmentHandle } from './environment';
import { computeNavPath } from './navgraph';
import type { CharacterId, NpcAction, NpcEmotion } from './npcBrain';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import { SpeechDirector, type SpeechPriority } from './speechDirector';
import type { ProceduralTextures } from './textures';
import type { UfoBeamState, WeatherMode } from './types';

interface VoiceEntry {
  url: string;
  text: string;
}
type VoiceManifest = Record<CharacterId, Record<string, VoiceEntry>>;

const ANTI_REPEAT_WINDOW = 15;
const AUTO_SPEECH_COOLDOWN_SEC = 25.0;

export type NpcStatusTag = 'none' | 'listening' | 'thinking' | 'speaking';

export type PoseState =
  | 'idle_breath'
  | 'look_sky'
  | 'walk'
  | 'run'
  | 'crouch_cover'
  | 'sneak_crouch'
  | 'peek_corner'
  | 'cover_ears'
  | 'shiver_cold'
  | 'wipe_face'
  | 'check_radio'
  | 'tense_backstep'
  | 'point_ufo'
  | 'point_alien'
  | 'talk_gesture'
  | 'argue_point'
  | 'eye_roll'
  | 'scratch_head'
  | 'crossed_arms'
  | 'hands_on_hips'
  | 'shield_light'
  | 'cough_foam'
  | 'dodge_splash'
  | 'flinch'
  | 'high_five'
  | 'stagger_back'
  | 'pickup_bend'
  | 'inspect_console'
  | 'brush_rag'
  | 'throw_prep'
  | 'help_up'
  | 'stumble'
  | 'knockdown'
  | 'get_up'
  | 'dust_off'
  | 'beam_flail';

export interface BanterTurn {
  speaker: CharacterId;
  clipId: string;
  emotion?: NpcEmotion;
  priority?: SpeechPriority;
}

interface CharacterBones {
  hips: THREE.Bone | null;
  spine: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
  leftShoulder: THREE.Bone | null;
  rightShoulder: THREE.Bone | null;
  leftArm: THREE.Bone | null;
  leftForeArm: THREE.Bone | null;
  leftHand: THREE.Bone | null;
  rightArm: THREE.Bone | null;
  rightForeArm: THREE.Bone | null;
  rightHand: THREE.Bone | null;
  leftUpLeg: THREE.Bone | null;
  leftLeg: THREE.Bone | null;
  rightUpLeg: THREE.Bone | null;
  rightLeg: THREE.Bone | null;
}

interface MorphBinding {
  mesh: THREE.SkinnedMesh;
  dict: Record<string, number>;
  influences: number[];
}

interface CharacterActor {
  id: CharacterId;
  displayName: string;
  heightMeters: number;
  root: THREE.Group;
  contactShadow: THREE.Mesh;
  bones: CharacterBones;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  targetQuats: Map<THREE.Bone, THREE.Quaternion>;
  morphs: MorphBinding[];
  audio: THREE.PositionalAudio;
  analyser: AnalyserNode;
  analyserData: Uint8Array<ArrayBuffer>;
  speakingClipEnd: number;
  finishCallback: (() => void) | null;
  statusSprite: THREE.Sprite;
  statusCanvas: HTMLCanvasElement;
  statusTex: THREE.CanvasTexture;
  statusTag: NpcStatusTag;
  position: THREE.Vector3;
  navPath: THREE.Vector2[];
  finalGoal: THREE.Vector3;
  wanderTimer: number;
  idlePoseVariant: number;
  pose: PoseState;
  reactionPose: PoseState | null;
  reactionTimer: number;
  emotion: NpcEmotion;
  action: NpcAction;
  walkPhase: number;
  breathPhase: number;
  blinkTimer: number;
  blinkValue: number;
  heldProp: PhysicsProp | null;
  pendingPickupKind: string | null;
  touchCooldown: number;
  prankCooldown: number;
  highFiveCooldown: number;
  blindedTimer: number;
  squintValue: number;
  isRagOnHead: boolean;
  // Euphoria-style Active Ragdoll state
  hitPitch: number;
  hitPitchVel: number;
  hitRoll: number;
  hitRollVel: number;
  hitYaw: number;
  hitYawVel: number;
  headHitPitch: number;
  headHitPitchVel: number;
  headHitRoll: number;
  headHitRollVel: number;
  stumbleTimer: number;
  stumbleDirX: number;
  stumbleDirZ: number;
  knockdownTimer: number;
  getUpTimer: number;
  dustOffTimer: number;
  fallBackDir: number; // +1 back, -1 forward
  rootTiltX: number;
  rootTiltZ: number;
  floatY: number;
  floatVelY: number;
  inBeam: boolean;
  rescueTargetId: CharacterId | null;
  beamShoutCooldown: number;
  breachShoutCooldown: number;
}

export interface TouchEventInfo {
  character: CharacterId;
  kind: 'shoulder' | 'face' | 'high_five' | 'push' | 'receive_item' | 'pull_free';
  handIndex: number;
}

export interface CharactersSystemHandle {
  group: THREE.Group;
  isLoaded: () => boolean;
  getActorPosition: (id: CharacterId) => THREE.Vector3;
  getNpcPositions: () => { id: CharacterId; pos: THREE.Vector3 }[];
  getNearestOrGazed: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => CharacterId;
  getWorldContextSnapshot: () => {
    recent_event: string | null;
    npc_states: Record<CharacterId, string>;
    fallen_npcs: CharacterId[];
    floating_npcs: CharacterId[];
  };
  setWeatherMode: (mode: WeatherMode) => void;
  setStatusTag: (id: CharacterId, tag: NpcStatusTag) => void;
  speakClip: (
    id: CharacterId,
    clipId: string,
    overrideText?: string,
    emotion?: NpcEmotion,
    priority?: SpeechPriority,
  ) => void;
  speakAudioBase64: (
    id: CharacterId,
    base64: string,
    text: string,
    emotion?: NpcEmotion,
    priority?: SpeechPriority,
  ) => void;
  queueBanter: (turns: BanterTurn[]) => void;
  commandAction: (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => void;
  navigateTo: (id: CharacterId, x: number, z: number, action?: NpcAction) => void;
  triggerReaction: (id: CharacterId, pose: PoseState, durationSec: number, emotion?: NpcEmotion) => void;
  applyEuphoriaImpulse: (id: CharacterId, dirX: number, dirZ: number, strength: number, reason?: string) => void;
  recordEvent: (description: string) => void;
  clearSpeech: () => void;
  notifyGlassBreak: () => void;
  notifyFlare: () => void;
  notifyWaterSplash: (dropPos: THREE.Vector3) => void;
  notifyExtinguisherSpray: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
  notifyClothNearHead: (clothPos: THREE.Vector3) => void;
  notifyThrownProp: (prop: PhysicsProp, impactSpeed: number) => void;
  notifyUfoState: (state: 'appear' | 'scan') => void;
  checkFlashlightOnFaces: (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3) => void;
  checkHandInteractions: (
    leftPos: THREE.Vector3 | null,
    rightPos: THREE.Vector3 | null,
    leftVel: THREE.Vector3 | null,
    rightVel: THREE.Vector3 | null,
    heldProps: (PhysicsProp | null)[],
    onEvent: (evt: TouchEventInfo) => void,
  ) => void;
  update: (
    elapsed: number,
    delta: number,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoBeam: UfoBeamState,
    nearestAlienPos: THREE.Vector3 | null,
    nearestAlienDist: number,
  ) => void;
  dispose: () => void;
}

const CHAR_CONFIG: { id: CharacterId; name: string; height: number; pos: [number, number, number] }[] = [
  { id: 'zhenya', name: 'Женя', height: 1.67, pos: [-0.9, 0, -0.8] },
  { id: 'viktor', name: 'Віктор', height: 1.78, pos: [2.1, 0, -1.6] },
  { id: 'yaroslav', name: 'Ярослав', height: 1.76, pos: [-2.4, 0, -4.4] },
];

const PATROL_POINTS: Record<CharacterId, [number, number][]> = {
  zhenya: [[-0.9, -0.8], [-3.8, -2.2], [0.8, 1.4], [3.8, 3.8], [0.0, -7.2]],
  viktor: [[2.1, -1.6], [4.5, -2.4], [4.6, 5.2], [1.2, 0.5], [2.6, -3.2]],
  yaroslav: [[-2.4, -4.4], [-4.8, -5.8], [0.0, -12.5], [3.9, 4.0], [-4.6, -1.6]],
};

const SHACK_SLOTS: Record<CharacterId, [number, number]> = {
  zhenya: [3.7, 3.6],
  viktor: [4.7, 5.2],
  yaroslav: [3.8, 5.2],
};

// Module-scoped scratch math objects (zero GC churn inside requestAnimationFrame!)
const _tmpVec = new THREE.Vector3();
const _tmpHeadPos = new THREE.Vector3();
const _tmpHandPos = new THREE.Vector3();
const _tmpToNpc = new THREE.Vector3();
const _tmpThrow = new THREE.Vector3();
const _tmpRelease = new THREE.Vector3(0, 0.25, 0);
const _tmpParentQ = new THREE.Quaternion();
const _tmpCurQ = new THREE.Quaternion();
const _tmpCurDir = new THREE.Vector3();
const _tmpDesDir = new THREE.Vector3();
const _tmpDeltaQ = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpLocalQ = new THREE.Quaternion();
const _boneUp = new THREE.Vector3(0, 1, 0);

function isShelteredInShack(x: number, z: number): boolean {
  return x >= 2.05 && x <= 7.05 && z >= 2.35 && z <= 7.05;
}

function makeStatusSprite(heightMeters: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 76;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, heightMeters + 0.28, 0);
  sprite.scale.set(1.14, 0.225, 1);
  sprite.visible = false;
  return { sprite, canvas, tex };
}

function redrawStatusSprite(canvas: HTMLCanvasElement, tex: THREE.CanvasTexture, name: string, tag: NpcStatusTag) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (tag === 'none') return;
  const accent = tag === 'listening' ? '#7fd4ff' : tag === 'thinking' ? '#e8a24a' : '#7ae3a8';
  const label = tag === 'listening' ? 'Слухає...' : tag === 'thinking' ? 'Думає...' : 'Говорить...';
  ctx.beginPath();
  ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 18);
  ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${name}: ${label}`, canvas.width / 2, canvas.height / 2 + 1);
  tex.needsUpdate = true;
}

export function createCharactersSystem(
  audioListener: THREE.AudioListener,
  env: EnvironmentHandle,
  physics: PhysicsWorldHandle,
  textures: ProceduralTextures,
  onSubtitle: (speaker: string, text: string, ttl?: number) => void,
  onDuckingChange: (ducked: boolean) => void,
): CharactersSystemHandle {
  const group = new THREE.Group();
  group.name = 'living_characters_root';

  const loader = new GLTFLoader();
  const audioLoader = new THREE.AudioLoader();
  let manifest: VoiceManifest | null = null;
  const decodedBuffers = new Map<string, AudioBuffer>();
  let loadedCount = 0;
  let banterTimer = 26;
  let autoSpeechCooldown = 14;
  let aiTickTimer = 0.08;
  let activeSpeakerId: CharacterId | null = null;
  let currentWeather: WeatherMode = 'storm';
  let recentEvent: { text: string; ttl: number } | null = null;
  let pendingBanterTurns: BanterTurn[] = [];
  let banterGapTimer = 0;
  let lastBanterIdx = -1;
  const recentKeys: string[] = [];

  const shadowGeo = new THREE.CircleGeometry(0.4, 14);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });

  const findBone = (root: THREE.Object3D, name: string): THREE.Bone | null => {
    let found: THREE.Bone | null = null;
    root.traverse((o) => {
      if (!found && o instanceof THREE.Bone && o.name === name) found = o;
    });
    return found;
  };

  const director = new SpeechDirector({
    onDuckChange: onDuckingChange,
    onSpeakerChange: (sp) => {
      activeSpeakerId = sp;
    },
    onInterrupt: (sp) => {
      const a = actors.find((x) => x.id === sp);
      if (a) {
        try {
          if (a.audio.isPlaying) a.audio.stop();
        } catch {
          // silent
        }
        a.speakingClipEnd = 0;
        a.finishCallback = null;
        if (a.statusTag === 'speaking') setStatusTag(a.id, 'none');
      }
    },
  });

  const actors: CharacterActor[] = CHAR_CONFIG.map((cfg, idx) => {
    const startY = env.sampleGroundHeight(cfg.pos[0], cfg.pos[2]);
    const root = new THREE.Group();
    root.name = `npc_${cfg.id}`;
    root.position.set(cfg.pos[0], startY, cfg.pos[2]);
    group.add(root);

    // Contact shadow mounted on world group so floating bodies leave shadow on concrete deck!
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat.clone());
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(cfg.pos[0], startY + 0.015, cfg.pos[2]);
    group.add(contactShadow);

    const audio = new THREE.PositionalAudio(audioListener);
    audio.setRefDistance(9.0);
    audio.setRolloffFactor(0.3);
    audio.setMaxDistance(50);
    audio.position.set(0, cfg.height - 0.12, 0.08);
    root.add(audio);

    const ctx = audioListener.context;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 10;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    const voiceBoost = ctx.createGain();
    voiceBoost.gain.value = 2.3; // ~+7.2 dB crisp loudness on Quest 3
    audio.setFilters([compressor, voiceBoost]);

    // Soft radio/earpiece mix cutting clearly through storm rain & thunder
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const radioMix = ctx.createGain();
    radioMix.gain.value = 0.3;
    voiceBoost.connect(hp);
    hp.connect(lp);
    lp.connect(radioMix);
    radioMix.connect(audioListener.getInput());

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    voiceBoost.connect(analyser);

    const st = makeStatusSprite(cfg.height);
    root.add(st.sprite);

    return {
      id: cfg.id,
      displayName: cfg.name,
      heightMeters: cfg.height,
      root,
      contactShadow,
      bones: {
        hips: null, spine: null, spine1: null, spine2: null, neck: null, head: null,
        leftShoulder: null, rightShoulder: null,
        leftArm: null, leftForeArm: null, leftHand: null,
        rightArm: null, rightForeArm: null, rightHand: null,
        leftUpLeg: null, leftLeg: null, rightUpLeg: null, rightLeg: null,
      },
      restQuats: new Map(),
      targetQuats: new Map(),
      morphs: [],
      audio,
      analyser,
      analyserData: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      speakingClipEnd: 0,
      finishCallback: null,
      statusSprite: st.sprite,
      statusCanvas: st.canvas,
      statusTex: st.tex,
      statusTag: 'none',
      position: new THREE.Vector3(cfg.pos[0], startY, cfg.pos[2]),
      navPath: [],
      finalGoal: new THREE.Vector3(cfg.pos[0], startY, cfg.pos[2]),
      wanderTimer: 4 + idx * 3.5,
      idlePoseVariant: idx,
      pose: 'idle_breath',
      reactionPose: null,
      reactionTimer: 0,
      emotion: 'neutral',
      action: 'idle',
      walkPhase: idx * 2.1,
      breathPhase: idx * 1.7,
      blinkTimer: 1.5 + idx * 0.9,
      blinkValue: 0,
      heldProp: null,
      pendingPickupKind: null,
      touchCooldown: 0,
      prankCooldown: 0,
      highFiveCooldown: 0,
      blindedTimer: 0,
      squintValue: 0,
      isRagOnHead: false,
      hitPitch: 0,
      hitPitchVel: 0,
      hitRoll: 0,
      hitRollVel: 0,
      hitYaw: 0,
      hitYawVel: 0,
      headHitPitch: 0,
      headHitPitchVel: 0,
      headHitRoll: 0,
      headHitRollVel: 0,
      stumbleTimer: 0,
      stumbleDirX: 0,
      stumbleDirZ: 0,
      knockdownTimer: 0,
      getUpTimer: 0,
      dustOffTimer: 0,
      fallBackDir: 1,
      rootTiltX: 0,
      rootTiltZ: 0,
      floatY: 0,
      floatVelY: 0,
      inBeam: false,
      rescueTargetId: null,
      beamShoutCooldown: 0,
      breachShoutCooldown: 0,
    };
  });

  // Pre-allocated cache passed to aliens.update() with zero allocation!
  const npcPositionsCache: { id: CharacterId; pos: THREE.Vector3 }[] = actors.map((a) => ({
    id: a.id,
    pos: a.position,
  }));

  const getActor = (id: CharacterId) => actors.find((a) => a.id === id) ?? actors[0];

  const recordEvent = (description: string) => {
    recentEvent = { text: description, ttl: 5.0 };
  };

  const setStatusTag = (id: CharacterId, tag: NpcStatusTag) => {
    const a = getActor(id);
    if (a.statusTag === tag) return;
    a.statusTag = tag;
    a.statusSprite.visible = tag !== 'none';
    redrawStatusSprite(a.statusCanvas, a.statusTex, a.displayName, tag);
  };

  fetch('./audio/voice/manifest.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((m: VoiceManifest | null) => {
      manifest = m;
    })
    .catch(() => undefined);

  for (const actor of actors) {
    loader.load(
      `./models/${actor.id}.glb`,
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const curH = Math.max(0.1, box.max.y - box.min.y);
        model.scale.setScalar(actor.heightMeters / curH);
        const scaledBox = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBox.min.y;

        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = false; // Crisp contact shadows under feet save ~15 shadow draw calls on Quest 3!
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.emissive.set('#000000');
                m.emissiveIntensity = 0;
                m.envMapIntensity = 0.22;
                if (obj.name.includes('Eyeball')) {
                  m.roughness = 0.08;
                  m.metalness = 0.05;
                } else if (obj.name.includes('Head') || obj.name.includes('Body')) {
                  m.roughness = 0.58;
                  m.metalness = 0.02;
                  m.color.multiplyScalar(0.8);
                } else if (obj.name.includes('outfit')) {
                  m.roughness = 0.88;
                  m.metalness = 0.02;
                  m.color.multiplyScalar(0.74);
                }
                m.needsUpdate = true;
              }
            }
          }
          if (obj instanceof THREE.SkinnedMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
            actor.morphs.push({ mesh: obj, dict: obj.morphTargetDictionary, influences: obj.morphTargetInfluences });
          }
        });

        const b = actor.bones;
        b.hips = findBone(model, 'Hips');
        b.spine = findBone(model, 'Spine');
        b.spine1 = findBone(model, 'Spine1');
        b.spine2 = findBone(model, 'Spine2');
        b.neck = findBone(model, 'Neck');
        b.head = findBone(model, 'Head');
        b.leftShoulder = findBone(model, 'LeftShoulder');
        b.rightShoulder = findBone(model, 'RightShoulder');
        b.leftArm = findBone(model, 'LeftArm');
        b.leftForeArm = findBone(model, 'LeftForeArm');
        b.leftHand = findBone(model, 'LeftHand');
        b.rightArm = findBone(model, 'RightArm');
        b.rightForeArm = findBone(model, 'RightForeArm');
        b.rightHand = findBone(model, 'RightHand');
        b.leftUpLeg = findBone(model, 'LeftUpLeg');
        b.leftLeg = findBone(model, 'LeftLeg');
        b.rightUpLeg = findBone(model, 'RightUpLeg');
        b.rightLeg = findBone(model, 'RightLeg');

        Object.values(b).forEach((bone) => {
          if (bone) {
            actor.restQuats.set(bone, bone.quaternion.clone());
            actor.targetQuats.set(bone, bone.quaternion.clone());
          }
        });

        actor.root.add(model);
        actor.root.updateMatrixWorld(true);

        const relaxArm = (arm: THREE.Bone | null, tx: number, ty: number, tz: number) => {
          if (!arm || !arm.parent) return;
          const rest = actor.restQuats.get(arm);
          if (!rest) return;
          const pWorldQ = new THREE.Quaternion();
          arm.parent.getWorldQuaternion(pWorldQ);
          const curWorldQ = pWorldQ.clone().multiply(rest);
          const curDir = new THREE.Vector3(0, 1, 0).applyQuaternion(curWorldQ).normalize();
          const desDir = new THREE.Vector3(tx, ty, tz).applyQuaternion(actor.root.quaternion).normalize();
          const deltaQ = new THREE.Quaternion().setFromUnitVectors(curDir, desDir);
          arm.quaternion.copy(pWorldQ.invert().multiply(deltaQ.multiply(curWorldQ)));
          actor.restQuats.set(arm, arm.quaternion.clone());
          actor.targetQuats.set(arm, arm.quaternion.clone());
        };
        relaxArm(b.leftArm, 0.16, -0.98, 0.08);
        relaxArm(b.rightArm, -0.16, -0.98, 0.08);
        loadedCount++;
      },
      undefined,
      (err) => console.warn(`Failed to load ./models/${actor.id}.glb`, err),
    );
  }

  const startBufferOnActor = (
    actor: CharacterActor,
    buffer: AudioBuffer,
    text: string,
    emotion: NpcEmotion | undefined,
    done: () => void,
  ) => {
    if (emotion) actor.emotion = emotion;
    setStatusTag(actor.id, 'speaking');
    onSubtitle(actor.displayName, text, Math.max(3.8, buffer.duration + 0.9));
    actor.finishCallback = done;
    try {
      if (actor.audio.isPlaying) actor.audio.stop();
      actor.audio.setBuffer(buffer);
      actor.audio.play();
      actor.speakingClipEnd = performance.now() + buffer.duration * 1000 + 80;
    } catch {
      actor.speakingClipEnd = performance.now() + Math.min(3500, Math.max(2000, text.length * 60));
    }
  };

  const pickFreshClip = (id: CharacterId, baseId: string): [string, VoiceEntry] | null => {
    const bucket = manifest?.[id];
    if (!bucket) return null;
    const candidates = Object.keys(bucket).filter((k) => k === baseId || k.startsWith(`${baseId}_v`));
    if (candidates.length === 0) return null;
    const fresh = candidates.filter((k) => !recentKeys.includes(`${id}:${k}`));
    const chosenPool = fresh.length > 0 ? fresh : candidates;
    const chosen = chosenPool[Math.floor(Math.random() * chosenPool.length)];
    return [chosen, bucket[chosen]];
  };

  const speakClip = (
    id: CharacterId,
    clipId: string,
    overrideText?: string,
    emotion?: NpcEmotion,
    priority: SpeechPriority = 'reaction',
  ) => {
    // Enforce anti-repeat window for autonomous/banter/reaction lines (never suppress explicit player replies!)
    if (!overrideText && priority !== 'player_reply' && priority !== 'story') {
      if (recentKeys.includes(`${id}:${clipId}`) && !pickFreshClip(id, clipId)) return;
    }
    const picked = overrideText ? (manifest?.[id]?.[clipId] ? [clipId, manifest[id][clipId]] as [string, VoiceEntry] : null) : pickFreshClip(id, clipId);
    const chosenKey = picked?.[0] ?? clipId;
    const entry = picked?.[1] ?? null;
    const text = overrideText ?? entry?.text ?? '';
    if (!entry && !text) return;

    if (priority !== 'player_reply' && priority !== 'story' && recentKeys.includes(`${id}:${chosenKey}`)) {
      return;
    }
    recentKeys.push(`${id}:${chosenKey}`);
    if (recentKeys.length > ANTI_REPEAT_WINDOW) recentKeys.shift();

    director.enqueue({
      id: chosenKey,
      speaker: id,
      priority,
      execute: (done) => {
        const actor = getActor(id);
        if (!entry) {
          onSubtitle(actor.displayName, text, 3.8);
          setStatusTag(id, 'speaking');
          actor.speakingClipEnd = performance.now() + 2600;
          actor.finishCallback = done;
          return;
        }
        const normalizedUrl = entry.url.replace(/^\//, './');
        const cached = decodedBuffers.get(normalizedUrl);
        if (cached) {
          startBufferOnActor(actor, cached, text, emotion, done);
          return;
        }
        audioLoader.load(
          normalizedUrl,
          (buf) => {
            decodedBuffers.set(normalizedUrl, buf);
            startBufferOnActor(actor, buf, text, emotion, done);
          },
          undefined,
          () => {
            onSubtitle(actor.displayName, text, 3.2);
            done();
          },
        );
      },
    });
  };

  const speakAudioBase64 = (
    id: CharacterId,
    base64: string,
    text: string,
    emotion?: NpcEmotion,
    priority: SpeechPriority = 'player_reply',
  ) => {
    pendingBanterTurns.length = 0; // player reply supersedes queued banter!
    director.enqueue({
      id: `ai_${Date.now()}`,
      speaker: id,
      priority,
      execute: (done) => {
        const actor = getActor(id);
        try {
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          void audioListener.context
            .decodeAudioData(bytes.buffer.slice(0))
            .then((buf) => startBufferOnActor(actor, buf, text, emotion, done))
            .catch(() => {
              onSubtitle(actor.displayName, text, 4.0);
              done();
            });
        } catch {
          onSubtitle(actor.displayName, text, 4.0);
          done();
        }
      },
    });
  };

  const queueBanter = (turns: BanterTurn[]) => {
    pendingBanterTurns = turns.slice();
    banterGapTimer = 0.05;
  };

  const navigateTo = (id: CharacterId, x: number, z: number, action?: NpcAction) => {
    const a = getActor(id);
    if (action) a.action = action;
    a.finalGoal.set(x, env.sampleGroundHeight(x, z), z);
    a.navPath = computeNavPath(a.position.x, a.position.z, x, z);
    a.wanderTimer = 14 + Math.random() * 6;
  };

  const triggerReaction = (id: CharacterId, pose: PoseState, durationSec: number, emotion?: NpcEmotion) => {
    const a = getActor(id);
    a.reactionPose = pose;
    a.reactionTimer = durationSec;
    if (emotion) a.emotion = emotion;
  };

  const applyEuphoriaImpulse = (id: CharacterId, dirX: number, dirZ: number, strength: number, reason?: string) => {
    const a = getActor(id);
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const clamped = Math.min(2.0, Math.max(0.15, strength));

    // Convert world impulse into character's local pitch/roll space
    const c = Math.cos(-a.root.rotation.y);
    const s = Math.sin(-a.root.rotation.y);
    const localX = nx * c - nz * s;
    const localZ = nx * s + nz * c;

    a.hitPitchVel += -localZ * clamped * 5.8;
    a.hitRollVel += localX * clamped * 5.2;
    a.hitYawVel += (localX * 0.5 + (Math.random() - 0.5) * 0.35) * clamped * 3.0;
    a.headHitPitchVel += -localZ * clamped * 8.4;
    a.headHitRollVel += localX * clamped * 7.5;

    if (clamped >= 0.85 && a.knockdownTimer <= 0 && a.getUpTimer <= 0 && !a.inBeam) {
      if (a.heldProp) {
        physics.releaseProp(a.heldProp, _tmpRelease);
        a.heldProp = null;
      }
      a.knockdownTimer = 1.9 + Math.random() * 0.4;
      a.getUpTimer = 1.3;
      a.dustOffTimer = 1.0;
      a.stumbleTimer = 0;
      a.fallBackDir = localZ < 0 ? 1 : -1;
      a.stumbleDirX = nx;
      a.stumbleDirZ = nz;
      a.navPath.length = 0;
      a.emotion = 'surprised';
      stepSafeXZ(a, nx * 0.35, nz * 0.35);
      recordEvent(reason ?? `${a.displayName} щойно впав(ла) від сильного удару!`);
      speakClip(a.id, 'knockdown', undefined, 'angry', 'reaction');
    } else if (clamped >= 0.42 && a.knockdownTimer <= 0 && a.getUpTimer <= 0 && !a.inBeam) {
      a.stumbleTimer = 1.15;
      a.stumbleDirX = nx;
      a.stumbleDirZ = nz;
      a.emotion = 'surprised';
      recordEvent(reason ?? `${a.displayName} похитнувся(лася) від поштовху.`);
      if (a.touchCooldown <= 0) {
        a.touchCooldown = 2.0;
        speakClip(a.id, 'push_stagger', undefined, 'angry', 'reaction');
      }
    }
  };

  const commandAction = (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => {
    const a = getActor(id);
    a.action = action;
    a.rescueTargetId = null;
    if (emotion) a.emotion = emotion;
    a.pendingPickupKind = null;

    if (action === 'hide_in_booth') {
      const slot = SHACK_SLOTS[id];
      navigateTo(id, slot[0], slot[1], action);
    } else if (action === 'sneak_cover') {
      navigateTo(id, id === 'viktor' ? 3.2 : id === 'zhenya' ? -2.9 : -3.2, id === 'viktor' ? 2.6 : 0.4, action);
    } else if (action === 'go_to_bridge') {
      navigateTo(id, 0, -12.8, action);
    } else if (action === 'go_to_helipad') {
      navigateTo(id, id === 'yaroslav' ? -2.6 : 1.0, -24.8, action);
    } else if (action === 'inspect_console') {
      navigateTo(id, 4.6, 4.9, action);
    } else if (action === 'check_radio') {
      triggerReaction(id, 'check_radio', 3.6, 'suspicious');
    } else if (action === 'help_up') {
      const fallen = actors.find((x) => x.id !== id && x.knockdownTimer > 0.15);
      if (fallen) {
        a.rescueTargetId = fallen.id;
        navigateTo(id, fallen.position.x, fallen.position.z, 'help_up');
      }
    } else if (action === 'high_five') {
      if (id === 'viktor') {
        speakClip('viktor', 'high_five_refuse', undefined, 'angry', 'player_reply');
        triggerReaction('viktor', 'crossed_arms', 3.0, 'angry');
      } else {
        triggerReaction(id, 'high_five', 4.0, 'happy');
      }
    } else if (action === 'pick_up_nearest_item' || action === 'bring_item_to_player' || action === 'throw_item_at_alien') {
      a.pendingPickupKind = targetObject ?? (action === 'throw_item_at_alien' ? 'flare' : 'flashlight');
    } else if (action === 'use_flashlight') {
      a.pendingPickupKind = 'flashlight';
    } else if (action === 'argue_with_viktor' && id !== 'viktor') {
      const v = getActor('viktor').position;
      navigateTo(id, v.x - 1.1, v.z + 0.4, action);
      triggerReaction(id, 'argue_point', 3.2, 'angry');
    } else if (action === 'cover_head') {
      triggerReaction(id, 'crouch_cover', 5.0, 'scared');
    }
  };

  const setMorph = (actor: CharacterActor, name: string, value: number) => {
    for (let i = 0; i < actor.morphs.length; i++) {
      const m = actor.morphs[i];
      const idx = m.dict[name];
      if (idx !== undefined) {
        m.influences[idx] = THREE.MathUtils.lerp(m.influences[idx], value, 0.36);
      }
    }
  };

  const setEulerTarget = (a: CharacterActor, bone: THREE.Bone | null, rx: number, ry: number, rz: number) => {
    if (!bone) return;
    const rest = a.restQuats.get(bone);
    const tgt = a.targetQuats.get(bone);
    if (!rest || !tgt) return;
    _tmpEuler.set(rx, ry, rz);
    _tmpLocalQ.setFromEuler(_tmpEuler);
    tgt.copy(rest).multiply(_tmpLocalQ);
  };

  const aimArmTarget = (a: CharacterActor, bone: THREE.Bone | null, dx: number, dy: number, dz: number) => {
    if (!bone || !bone.parent) return;
    const rest = a.restQuats.get(bone);
    const tgt = a.targetQuats.get(bone);
    if (!rest || !tgt) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_tmpParentQ);
    _tmpCurQ.copy(_tmpParentQ).multiply(rest);
    _tmpCurDir.copy(_boneUp).applyQuaternion(_tmpCurQ).normalize();
    _tmpDesDir.set(dx, dy, dz).applyQuaternion(a.root.quaternion).normalize();
    _tmpDeltaQ.setFromUnitVectors(_tmpCurDir, _tmpDesDir);
    tgt.copy(_tmpParentQ.invert().multiply(_tmpDeltaQ.multiply(_tmpCurQ)));
  };

  const stepSafeXZ = (a: CharacterActor, dx: number, dz: number) => {
    const nx = a.position.x + dx;
    const nz = a.position.z + dz;
    if (!env.isPositionBlocked(nx, a.position.z, 0.36)) a.position.x = nx;
    if (!env.isPositionBlocked(a.position.x, nz, 0.36)) a.position.z = nz;
  };

  const applyPoseTargets = (a: CharacterActor, pose: PoseState, elapsed: number, lowAmp: number, isSpeaking: boolean) => {
    const b = a.bones;
    const breath = Math.sin(a.breathPhase) * 0.025;
    const weightShift = pose === 'walk' || pose === 'run' || pose === 'knockdown' ? 0 : Math.sin(elapsed * 0.85 + a.breathPhase * 0.4) * 0.04;
    const swing = pose === 'run' ? Math.sin(a.walkPhase) * 0.72 : pose === 'walk' || pose === 'sneak_crouch' ? Math.sin(a.walkPhase) * 0.44 : 0;

    // Layer Euphoria spring-damper offsets cleanly on spine/hips!
    let spineX = breath + a.hitPitch * 0.5;
    let spineZ = a.hitRoll * 0.45;
    if (pose === 'run') spineX += 0.16;
    else if (pose === 'crouch_cover') spineX += 0.45;
    else if (pose === 'sneak_crouch') spineX += 0.36;
    else if (pose === 'peek_corner') { spineX += 0.14; spineZ += 0.24; }
    else if (pose === 'pickup_bend' || pose === 'help_up') spineX += 0.72;
    else if (pose === 'inspect_console') spineX += 0.24;
    else if (pose === 'stagger_back' || pose === 'stumble') spineX -= 0.28;
    else if (pose === 'tense_backstep') spineX -= 0.12;
    else if (pose === 'cough_foam') spineX -= 0.18;
    else if (pose === 'shiver_cold') spineZ += Math.sin(elapsed * 26 + a.breathPhase) * 0.028;
    else if (pose === 'get_up') spineX += 0.55;
    else if (pose === 'beam_flail') spineX += Math.sin(elapsed * 7.5 + a.breathPhase) * 0.28;
    else if (pose === 'knockdown') spineX += 0.22;

    setEulerTarget(a, b.hips, 0, weightShift * 1.4 + a.hitYaw * 0.35, weightShift);
    setEulerTarget(a, b.spine, spineX, a.hitYaw * 0.4, spineZ);
    setEulerTarget(a, b.spine1, breath + a.hitPitch * 0.42, -weightShift, a.hitRoll * 0.4);
    setEulerTarget(a, b.spine2, pose === 'flinch' || pose === 'cover_ears' ? -0.1 : a.hitPitch * 0.25, 0, a.hitRoll * 0.3);

    const lowStance = pose === 'crouch_cover' || pose === 'sneak_crouch' || pose === 'get_up';
    const kneeBendBase =
      pose === 'crouch_cover' ? 0.72 :
      pose === 'sneak_crouch' ? 0.56 :
      pose === 'get_up' ? 0.92 :
      pose === 'knockdown' ? 0.38 :
      pose === 'pickup_bend' || pose === 'help_up' ? 0.48 :
      pose === 'dodge_splash' ? 0.28 : 0.04;

    if (pose === 'beam_flail') {
      const fl = Math.sin(elapsed * 11 + a.breathPhase);
      setEulerTarget(a, b.leftUpLeg, -0.35 + fl * 0.42, 0, 0.14);
      setEulerTarget(a, b.rightUpLeg, -0.35 - fl * 0.42, 0, -0.14);
      setEulerTarget(a, b.leftLeg, Math.max(0.1, 0.55 - fl * 0.35), 0, 0);
      setEulerTarget(a, b.rightLeg, Math.max(0.1, 0.55 + fl * 0.35), 0, 0);
    } else if (pose === 'knockdown') {
      setEulerTarget(a, b.leftUpLeg, -0.25, 0, 0.18);
      setEulerTarget(a, b.rightUpLeg, -0.45, 0, -0.22);
      setEulerTarget(a, b.leftLeg, 0.42, 0, 0);
      setEulerTarget(a, b.rightLeg, 0.78, 0, 0);
    } else {
      setEulerTarget(a, b.leftUpLeg, lowStance ? -0.58 + swing * 0.45 : swing, 0, weightShift * 0.4);
      setEulerTarget(a, b.rightUpLeg, lowStance ? -0.58 - swing * 0.45 : -swing, 0, -weightShift * 0.4);
      setEulerTarget(a, b.leftLeg, swing < 0 ? Math.abs(swing) * 0.68 : kneeBendBase, 0, 0);
      setEulerTarget(a, b.rightLeg, -swing < 0 ? Math.abs(swing) * 0.68 : kneeBendBase, 0, 0);
    }

    // 36 distinct expressive arm poses!
    if (pose === 'beam_flail') {
      const w = Math.sin(elapsed * 13 + a.breathPhase) * 0.45;
      aimArmTarget(a, b.rightArm, -0.58, 0.62 + w, 0.48);
      aimArmTarget(a, b.rightForeArm, -0.22, 0.85, 0.42 - w * 0.4);
      aimArmTarget(a, b.leftArm, 0.58, 0.62 - w, 0.48);
      aimArmTarget(a, b.leftForeArm, 0.22, 0.85, 0.42 + w * 0.4);
    } else if (pose === 'knockdown') {
      // Protect head instinctively during Euphoria collapse!
      aimArmTarget(a, b.rightArm, -0.38, 0.36, 0.84);
      aimArmTarget(a, b.rightForeArm, 0.52, 0.72, 0.42);
      aimArmTarget(a, b.leftArm, 0.38, 0.36, 0.84);
      aimArmTarget(a, b.leftForeArm, -0.52, 0.72, 0.42);
    } else if (pose === 'get_up') {
      // Hands push down off concrete deck
      aimArmTarget(a, b.rightArm, -0.28, -0.82, 0.48);
      aimArmTarget(a, b.rightForeArm, -0.1, -0.62, 0.78);
      aimArmTarget(a, b.leftArm, 0.28, -0.82, 0.48);
      aimArmTarget(a, b.leftForeArm, 0.1, -0.62, 0.78);
    } else if (pose === 'dust_off') {
      const sw = Math.sin(elapsed * 14) * 0.28;
      aimArmTarget(a, b.rightArm, -0.24, -0.62, 0.72);
      aimArmTarget(a, b.rightForeArm, 0.42 + sw, -0.18, 0.86);
      aimArmTarget(a, b.leftArm, 0.24, -0.62, 0.72);
      aimArmTarget(a, b.leftForeArm, -0.42 - sw, -0.18, 0.86);
    } else if (pose === 'stumble') {
      const fl = Math.sin(elapsed * 15) * 0.35;
      aimArmTarget(a, b.rightArm, -0.78, 0.18 + fl, 0.58);
      aimArmTarget(a, b.rightForeArm, -0.25, 0.38, 0.88);
      aimArmTarget(a, b.leftArm, 0.78, 0.18 - fl, 0.58);
      aimArmTarget(a, b.leftForeArm, 0.25, 0.38, 0.88);
    } else if (pose === 'help_up') {
      aimArmTarget(a, b.rightArm, -0.14, -0.62, 0.78);
      aimArmTarget(a, b.rightForeArm, 0.05, -0.24, 0.96);
      aimArmTarget(a, b.leftArm, 0.14, -0.68, 0.72);
      aimArmTarget(a, b.leftForeArm, -0.05, -0.32, 0.94);
    } else if (pose === 'cover_ears') {
      aimArmTarget(a, b.rightArm, -0.48, 0.28, 0.82);
      aimArmTarget(a, b.rightForeArm, 0.56, 0.78, 0.22);
      aimArmTarget(a, b.leftArm, 0.48, 0.28, 0.82);
      aimArmTarget(a, b.leftForeArm, -0.56, 0.78, 0.22);
    } else if (pose === 'shiver_cold') {
      const sh = Math.sin(elapsed * 24 + a.breathPhase) * 0.05;
      aimArmTarget(a, b.leftArm, 0.32 + sh, -0.78, 0.52);
      aimArmTarget(a, b.leftForeArm, -0.88, 0.06, 0.46);
      aimArmTarget(a, b.rightArm, -0.32 - sh, -0.78, 0.52);
      aimArmTarget(a, b.rightForeArm, 0.88, 0.06, 0.46);
    } else if (pose === 'wipe_face') {
      const sw = Math.sin(elapsed * 7.5) * 0.2;
      aimArmTarget(a, b.rightArm, -0.26, 0.18, 0.94);
      aimArmTarget(a, b.rightForeArm, 0.44 + sw, 0.78, 0.38);
      aimArmTarget(a, b.leftArm, 0.18, -0.94, 0.16);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.82, 0.5);
    } else if (pose === 'check_radio') {
      aimArmTarget(a, b.leftArm, 0.22, -0.58, 0.78);
      aimArmTarget(a, b.leftForeArm, -0.38, 0.36, 0.84);
      aimArmTarget(a, b.rightArm, -0.18, -0.92, 0.2);
      aimArmTarget(a, b.rightForeArm, 0.08, -0.76, 0.58);
    } else if (pose === 'scratch_head') {
      const sc = Math.sin(elapsed * 10) * 0.12;
      aimArmTarget(a, b.rightArm, -0.45, 0.34, 0.8);
      aimArmTarget(a, b.rightForeArm, 0.52 + sc, 0.82, 0.18);
      aimArmTarget(a, b.leftArm, 0.18, -0.95, 0.12);
      aimArmTarget(a, b.leftForeArm, 0.05, -0.82, 0.48);
    } else if (pose === 'argue_point') {
      const jab = Math.sin(elapsed * 6.2) * 0.16;
      aimArmTarget(a, b.rightArm, -0.18, -0.02 + jab, 0.98);
      aimArmTarget(a, b.rightForeArm, 0.06, 0.08 + jab * 0.6, 0.98);
      aimArmTarget(a, b.leftArm, 0.34, -0.78, 0.52);
      aimArmTarget(a, b.leftForeArm, -0.24, -0.2, 0.94);
    } else if (pose === 'eye_roll') {
      aimArmTarget(a, b.leftArm, 0.52, -0.62, 0.58);
      aimArmTarget(a, b.leftForeArm, -0.52, -0.12, 0.84);
      aimArmTarget(a, b.rightArm, -0.52, -0.62, 0.58);
      aimArmTarget(a, b.rightForeArm, 0.52, -0.12, 0.84);
    } else if (pose === 'throw_prep') {
      aimArmTarget(a, b.rightArm, -0.35, 0.55, -0.72);
      aimArmTarget(a, b.rightForeArm, -0.12, 0.86, 0.44);
      aimArmTarget(a, b.leftArm, 0.24, 0.05, 0.96);
      aimArmTarget(a, b.leftForeArm, -0.06, 0.08, 0.98);
    } else if (pose === 'tense_backstep') {
      aimArmTarget(a, b.rightArm, -0.32, -0.42, 0.84);
      aimArmTarget(a, b.rightForeArm, 0.15, 0.22, 0.95);
      aimArmTarget(a, b.leftArm, 0.32, -0.42, 0.84);
      aimArmTarget(a, b.leftForeArm, -0.15, 0.22, 0.95);
    } else if (pose === 'point_ufo') {
      aimArmTarget(a, b.rightArm, -0.14, 0.62, 0.77);
      aimArmTarget(a, b.rightForeArm, -0.08, 0.74, 0.66);
      aimArmTarget(a, b.leftArm, 0.18, -0.96, 0.12);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.88, 0.44);
    } else if (pose === 'point_alien') {
      aimArmTarget(a, b.rightArm, -0.08, 0.14, 0.98);
      aimArmTarget(a, b.rightForeArm, -0.04, 0.18, 0.98);
      aimArmTarget(a, b.leftArm, 0.18, -0.92, 0.18);
      aimArmTarget(a, b.leftForeArm, 0.08, -0.74, 0.64);
    } else if (pose === 'crouch_cover' || pose === 'sneak_crouch') {
      aimArmTarget(a, b.leftArm, 0.42, 0.22, 0.88);
      aimArmTarget(a, b.leftForeArm, -0.52, 0.62, 0.52);
      aimArmTarget(a, b.rightArm, -0.42, 0.22, 0.88);
      aimArmTarget(a, b.rightForeArm, 0.52, 0.62, 0.52);
    } else if (pose === 'shield_light') {
      aimArmTarget(a, b.rightArm, -0.26, 0.25, 0.93);
      aimArmTarget(a, b.rightForeArm, 0.48, 0.76, 0.44);
      aimArmTarget(a, b.leftArm, 0.22, -0.88, 0.34);
      aimArmTarget(a, b.leftForeArm, -0.1, -0.4, 0.88);
    } else if (pose === 'cough_foam') {
      const wave = Math.sin(elapsed * 12) * 0.45;
      aimArmTarget(a, b.rightArm, -0.35 + wave * 0.4, 0.08, 0.88);
      aimArmTarget(a, b.rightForeArm, 0.45 + wave, 0.35, 0.75);
      aimArmTarget(a, b.leftArm, 0.35 - wave * 0.4, 0.08, 0.88);
      aimArmTarget(a, b.leftForeArm, -0.45 - wave, 0.35, 0.75);
    } else if (pose === 'dodge_splash') {
      const shake = Math.sin(elapsed * 14) * 0.3;
      aimArmTarget(a, b.rightArm, -0.38, -0.48 + shake, 0.78);
      aimArmTarget(a, b.rightForeArm, 0.2, 0.1 + shake, 0.96);
      aimArmTarget(a, b.leftArm, 0.38, -0.48 - shake, 0.78);
      aimArmTarget(a, b.leftForeArm, -0.2, 0.1 - shake, 0.96);
    } else if (pose === 'flinch') {
      aimArmTarget(a, b.rightArm, -0.45, -0.42, 0.78);
      aimArmTarget(a, b.rightForeArm, 0.28, 0.42, 0.84);
      aimArmTarget(a, b.leftArm, 0.45, -0.42, 0.78);
      aimArmTarget(a, b.leftForeArm, -0.28, 0.42, 0.84);
    } else if (pose === 'high_five') {
      aimArmTarget(a, b.rightArm, -0.32, 0.56, 0.76);
      aimArmTarget(a, b.rightForeArm, -0.08, 0.92, 0.36);
      aimArmTarget(a, b.leftArm, 0.18, -0.94, 0.16);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.78, 0.55);
    } else if (pose === 'stagger_back') {
      aimArmTarget(a, b.rightArm, -0.62, -0.2, 0.72);
      aimArmTarget(a, b.rightForeArm, -0.1, 0.25, 0.95);
      aimArmTarget(a, b.leftArm, 0.62, -0.2, 0.72);
      aimArmTarget(a, b.leftForeArm, 0.1, 0.25, 0.95);
    } else if (pose === 'pickup_bend') {
      aimArmTarget(a, b.rightArm, -0.12, -0.72, 0.68);
      aimArmTarget(a, b.rightForeArm, 0.04, -0.45, 0.88);
      aimArmTarget(a, b.leftArm, 0.18, -0.82, 0.5);
      aimArmTarget(a, b.leftForeArm, 0.04, -0.5, 0.85);
    } else if (pose === 'inspect_console') {
      aimArmTarget(a, b.rightArm, -0.16, -0.62, 0.76);
      aimArmTarget(a, b.rightForeArm, 0.18, -0.12, 0.96);
      aimArmTarget(a, b.leftArm, 0.16, -0.66, 0.72);
      aimArmTarget(a, b.leftForeArm, -0.12, -0.15, 0.96);
    } else if (pose === 'brush_rag') {
      const sw = Math.sin(elapsed * 13) * 0.48;
      aimArmTarget(a, b.rightArm, -0.28 + sw * 0.3, 0.32, 0.88);
      aimArmTarget(a, b.rightForeArm, 0.52 + sw, 0.58, 0.62);
      aimArmTarget(a, b.leftArm, 0.22, -0.78, 0.52);
      aimArmTarget(a, b.leftForeArm, -0.1, -0.2, 0.94);
    } else if (pose === 'crossed_arms') {
      aimArmTarget(a, b.leftArm, 0.28, -0.82, 0.48);
      aimArmTarget(a, b.leftForeArm, -0.84, -0.05, 0.52);
      aimArmTarget(a, b.rightArm, -0.28, -0.82, 0.48);
      aimArmTarget(a, b.rightForeArm, 0.84, 0.04, 0.52);
    } else if (pose === 'hands_on_hips') {
      aimArmTarget(a, b.leftArm, 0.56, -0.72, 0.36);
      aimArmTarget(a, b.leftForeArm, -0.62, -0.45, 0.64);
      aimArmTarget(a, b.rightArm, -0.56, -0.72, 0.36);
      aimArmTarget(a, b.rightForeArm, 0.62, -0.45, 0.64);
    } else if (a.heldProp) {
      aimArmTarget(a, b.rightArm, -0.16, -0.56, 0.81);
      aimArmTarget(a, b.rightForeArm, 0.08, 0.08, 0.99);
      aimArmTarget(a, b.leftArm, 0.18, -0.96, 0.1);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.86, 0.46);
    } else if (pose === 'talk_gesture' || isSpeaking) {
      const g = Math.sin(elapsed * 3.8 + a.breathPhase) * 0.14 + lowAmp * 0.16;
      aimArmTarget(a, b.rightArm, -0.18, -0.88, 0.36 + g * 0.18);
      aimArmTarget(a, b.rightForeArm, 0.14, -0.62 + g * 0.4, 0.74);
      aimArmTarget(a, b.leftArm, 0.16, -0.94, 0.18 - g * 0.1);
      aimArmTarget(a, b.leftForeArm, -0.1, -0.78 - g * 0.2, 0.56);
    } else {
      const lSw = pose === 'walk' || pose === 'run' ? -swing * 0.52 : breath * 0.25;
      const rSw = pose === 'walk' || pose === 'run' ? swing * 0.52 : -breath * 0.25;
      aimArmTarget(a, b.leftArm, 0.13, -0.98, 0.04 + lSw);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.96, 0.14 + Math.max(0, lSw) * 0.32);
      aimArmTarget(a, b.rightArm, -0.13, -0.98, 0.04 + rSw);
      aimArmTarget(a, b.rightForeArm, -0.06, -0.96, 0.14 + Math.max(0, rSw) * 0.32);
    }
  };

  // Throttled 10 Hz Utility AI / Behavior Tree so NPCs never freeze or act clueless in danger
  const tickUtilityAi = (ufoBeam: UfoBeamState, nearestAlienPos: THREE.Vector3 | null, nearestAlienDist: number) => {
    const alienOnMainRoof = nearestAlienPos !== null && nearestAlienPos.z > -11.5;

    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.knockdownTimer > 0 || a.getUpTimer > 0 || a.inBeam) continue;

      // Priority 1: Rescue fallen ally (Zhenya / Yaroslav run over to help up!)
      if (a.id !== 'viktor' && a.action !== 'help_up') {
        const fallen = actors.find((x) => x.id !== a.id && x.knockdownTimer > 0.35);
        if (fallen) {
          a.action = 'help_up';
          a.rescueTargetId = fallen.id;
          navigateTo(a.id, fallen.position.x, fallen.position.z, 'help_up');
          continue;
        }
      }

      // Priority 2: Escape active UFO beam directly overhead
      if (ufoBeam.active && !isShelteredInShack(a.position.x, a.position.z)) {
        const bd = Math.hypot(a.position.x - ufoBeam.x, a.position.z - ufoBeam.z);
        if (bd < ufoBeam.radius + 1.8 && a.action !== 'hide_in_booth') {
          const slot = SHACK_SLOTS[a.id];
          navigateTo(a.id, slot[0], slot[1], 'hide_in_booth');
          if (autoSpeechCooldown <= 0 && a.beamShoutCooldown <= 0) {
            autoSpeechCooldown = AUTO_SPEECH_COOLDOWN_SEC;
            a.beamShoutCooldown = 32;
            speakClip(a.id, 'beam_panic', undefined, 'scared', 'reaction');
          }
          continue;
        }
      }

      // Priority 3: Alien breach on main roof! Coordinate silently if speech cooldown active.
      if ((alienOnMainRoof || nearestAlienDist < 10.5) && nearestAlienPos) {
        const da = Math.hypot(a.position.x - nearestAlienPos.x, a.position.z - nearestAlienPos.z);
        if (da < 9.5) {
          if (autoSpeechCooldown <= 0 && a.breachShoutCooldown <= 0) {
            autoSpeechCooldown = AUTO_SPEECH_COOLDOWN_SEC;
            a.breachShoutCooldown = 35;
            recordEvent(`${a.displayName} помітив(ла) прибульця за ${da.toFixed(1)} м!`);
            speakClip(a.id, 'roof_breach', undefined, 'scared', 'reaction');
          }
          if (!isShelteredInShack(a.position.x, a.position.z) && a.action !== 'hide_in_booth' && a.action !== 'throw_item_at_alien') {
            const slot = SHACK_SLOTS[a.id];
            navigateTo(a.id, slot[0], slot[1], 'hide_in_booth');
          } else if (a.action === 'idle') {
            triggerReaction(a.id, 'tense_backstep', 1.6, 'scared');
          }
        }
      }
    }
  };

  const update = (
    elapsed: number,
    delta: number,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoBeam: UfoBeamState,
    nearestAlienPos: THREE.Vector3 | null,
    nearestAlienDist: number,
  ) => {
    const nowMs = performance.now();
    director.update(nowMs);
    const dt = Math.min(delta, 0.05);
    if (autoSpeechCooldown > 0) autoSpeechCooldown -= dt;

    if (recentEvent) {
      recentEvent.ttl -= dt;
      if (recentEvent.ttl <= 0) recentEvent = null;
    }

    if (pendingBanterTurns.length > 0 && !director.isSpeaking()) {
      banterGapTimer -= dt;
      if (banterGapTimer <= 0) {
        const turn = pendingBanterTurns.shift()!;
        banterGapTimer = 0.55;
        speakClip(turn.speaker, turn.clipId, undefined, turn.emotion, turn.priority ?? 'story');
      }
    }

    // Varied movie-style banter gated behind strict 25s+ cooldown (zero repetition!)
    const dangerClose = nearestAlienDist < 10.5 || ufoBeam.active;
    if (!dangerClose && autoSpeechCooldown <= 0 && loadedCount >= 3 && !director.isSpeaking() && pendingBanterTurns.length === 0) {
      banterTimer -= dt;
      if (banterTimer <= 0) {
        banterTimer = 30 + Math.random() * 14;
        autoSpeechCooldown = AUTO_SPEECH_COOLDOWN_SEC;
        lastBanterIdx = (lastBanterIdx + 1) % 4;
        if (lastBanterIdx === 0) {
          queueBanter([
            { speaker: 'yaroslav', clipId: 'car_worry', emotion: 'scared', priority: 'banter' },
            { speaker: 'viktor', clipId: 'equipment', emotion: 'angry', priority: 'reaction' },
          ]);
        } else if (lastBanterIdx === 1) {
          queueBanter([
            { speaker: 'zhenya', clipId: 'cold_shiver', emotion: 'neutral', priority: 'banter' },
            { speaker: 'yaroslav', clipId: 'rain_chat', emotion: 'neutral', priority: 'reaction' },
          ]);
        } else if (lastBanterIdx === 2) {
          queueBanter([
            { speaker: 'viktor', clipId: 'banter_viktor', emotion: 'angry', priority: 'banter' },
            { speaker: 'zhenya', clipId: 'banter_zhenya', emotion: 'warm', priority: 'reaction' },
          ]);
        } else {
          queueBanter([
            { speaker: 'zhenya', clipId: 'idle_chat', emotion: 'warm', priority: 'banter' },
            { speaker: 'yaroslav', clipId: 'idle_chat', emotion: 'neutral', priority: 'reaction' },
          ]);
        }
      }
    }

    // 10 Hz Utility AI tick
    aiTickTimer -= dt;
    if (aiTickTimer <= 0) {
      aiTickTimer = 0.1;
      tickUtilityAi(ufoBeam, nearestAlienPos, nearestAlienDist);
    }

    const slerpAlpha = 1 - Math.exp(-9.5 * dt);

    for (let ai = 0; ai < actors.length; ai++) {
      const a = actors[ai];
      if (a.touchCooldown > 0) a.touchCooldown -= dt;
      if (a.prankCooldown > 0) a.prankCooldown -= dt;
      if (a.highFiveCooldown > 0) a.highFiveCooldown -= dt;
      if (a.blindedTimer > 0) a.blindedTimer -= dt;
      if (a.beamShoutCooldown > 0) a.beamShoutCooldown -= dt;
      if (a.breachShoutCooldown > 0) a.breachShoutCooldown -= dt;
      if (a.dustOffTimer > 0) a.dustOffTimer -= dt;

      if (a.reactionTimer > 0) {
        a.reactionTimer -= dt;
        if (a.reactionTimer <= 0) {
          a.reactionPose = null;
          a.isRagOnHead = false;
        }
      }

      // Euphoria spring-damper integration (spine + head)
      const kSpine = 68;
      const dSpine = 9.5;
      a.hitPitchVel += (-kSpine * a.hitPitch - dSpine * a.hitPitchVel) * dt;
      a.hitPitch += a.hitPitchVel * dt;
      a.hitRollVel += (-kSpine * a.hitRoll - dSpine * a.hitRollVel) * dt;
      a.hitRoll += a.hitRollVel * dt;
      a.hitYawVel += (-55 * a.hitYaw - 8.5 * a.hitYawVel) * dt;
      a.hitYaw += a.hitYawVel * dt;

      const kHead = 85;
      const dHead = 10.5;
      a.headHitPitchVel += (-kHead * a.headHitPitch - dHead * a.headHitPitchVel) * dt;
      a.headHitPitch += a.headHitPitchVel * dt;
      a.headHitRollVel += (-kHead * a.headHitRoll - dHead * a.headHitRollVel) * dt;
      a.headHitRoll += a.headHitRollVel * dt;

      // Check UFO beam antigravity capture!
      const sheltered = isShelteredInShack(a.position.x, a.position.z);
      const inBeamNow =
        ufoBeam.active &&
        !sheltered &&
        Math.hypot(a.position.x - ufoBeam.x, a.position.z - ufoBeam.z) < ufoBeam.radius * 0.88;

      if (inBeamNow) {
        if (!a.inBeam) {
          a.inBeam = true;
          a.knockdownTimer = 0;
          a.getUpTimer = 0;
          recordEvent(`${a.displayName} відірвався(лася) від землі в промені НЛО!`);
          if (a.beamShoutCooldown <= 0) {
            a.beamShoutCooldown = 9;
            speakClip(a.id, 'beam_panic', undefined, 'scared', 'reaction');
          }
        }
        const targetLift = 1.25 + Math.sin(elapsed * 2.2 + ai * 1.4) * 0.25;
        a.floatVelY = (targetLift - a.floatY) * 2.4;
        a.floatY = Math.max(0, a.floatY + a.floatVelY * dt);
      } else {
        if (a.inBeam) {
          a.inBeam = false;
          // Beam let go — fall down onto concrete deck!
          if (a.floatY > 0.45) {
            a.floatVelY = -0.5;
          }
        }
        if (a.floatY > 0) {
          a.floatVelY -= 9.81 * dt;
          a.floatY += a.floatVelY * dt;
          if (a.floatY <= 0) {
            a.floatY = 0;
            const impactSpeed = Math.abs(a.floatVelY);
            a.floatVelY = 0;
            if (impactSpeed > 2.2) {
              applyEuphoriaImpulse(a.id, Math.random() - 0.5, -0.5, 1.1, `${a.displayName} впав(ла) після променя НЛО!`);
            }
          }
        }
      }

      // Speech completion callback
      const audioPlaying = a.audio.isPlaying;
      if (a.statusTag === 'speaking' && !audioPlaying && nowMs > a.speakingClipEnd) {
        setStatusTag(a.id, 'none');
        const done = a.finishCallback;
        a.finishCallback = null;
        done?.();
      }

      a.breathPhase += dt * 2.05;
      a.blinkTimer -= dt;
      if (a.blinkTimer <= 0) {
        a.blinkTimer = 2.0 + Math.random() * 3.0;
        a.blinkValue = 1.0;
      } else {
        a.blinkValue = Math.max(0, a.blinkValue - dt * 6.5);
      }

      // Knockdown / get-up / stumble locomotion override
      let moving = false;
      const running = a.action === 'hide_in_booth' || a.action === 'go_to_helipad' || a.action === 'help_up';
      let targetTiltX = 0;
      let targetTiltZ = 0;
      let knockLift = 0;

      if (a.inBeam) {
        targetTiltX = -0.18 + Math.sin(elapsed * 3.6 + ai) * 0.16;
        targetTiltZ = Math.cos(elapsed * 2.9 + ai) * 0.18;
      } else if (a.knockdownTimer > 0) {
        a.knockdownTimer -= dt;
        targetTiltX = a.fallBackDir * (-Math.PI * 0.44);
        knockLift = 0.22;
      } else if (a.getUpTimer > 0) {
        a.getUpTimer -= dt;
        const t = a.getUpTimer / 1.3;
        targetTiltX = a.fallBackDir * (-Math.PI * 0.44) * t;
        knockLift = 0.22 * t;
        if (a.getUpTimer <= 0) {
          a.dustOffTimer = 1.1;
          speakClip(a.id, 'get_up', undefined, 'angry', 'reaction');
        }
      } else if (a.stumbleTimer > 0) {
        a.stumbleTimer -= dt;
        const sp = 1.45 * (a.stumbleTimer / 1.15);
        stepSafeXZ(a, a.stumbleDirX * sp * dt, a.stumbleDirZ * sp * dt);
        a.walkPhase += dt * 9.0;
      } else {
        // Active rescue arrival check
        if (a.action === 'help_up' && a.rescueTargetId) {
          const target = getActor(a.rescueTargetId);
          if (target.knockdownTimer <= 0.1 && target.getUpTimer <= 0.1) {
            a.rescueTargetId = null;
            a.action = 'idle';
          } else if (Math.hypot(target.position.x - a.position.x, target.position.z - a.position.z) < 1.35) {
            a.navPath.length = 0;
            triggerReaction(a.id, 'help_up', 1.4, 'warm');
            speakClip(a.id, 'help_up', undefined, 'warm', 'reaction');
            target.knockdownTimer = Math.min(target.knockdownTimer, 0.25);
            a.rescueTargetId = null;
            a.action = 'idle';
          }
        }

        // Dynamic follow/idle patrol targets
        if (a.action === 'follow_player' || a.action === 'come_to_player') {
          const distP = Math.hypot(playerPos.x - a.position.x, playerPos.z - a.position.z);
          if (distP > 2.6 && a.navPath.length === 0) {
            const offsetAngle = (ai - 1) * 1.1;
            navigateTo(a.id, playerPos.x + Math.sin(offsetAngle) * 1.6, playerPos.z + Math.cos(offsetAngle) * 1.6);
          }
        } else if (a.action === 'idle' && a.navPath.length === 0 && !a.reactionPose && activeSpeakerId !== a.id) {
          a.wanderTimer -= dt;
          if (a.wanderTimer <= 0) {
            const pts = PATROL_POINTS[a.id];
            const [tx, tz] = pts[Math.floor(Math.random() * pts.length)];
            navigateTo(a.id, tx, tz);
            a.idlePoseVariant = (a.idlePoseVariant + 1) % 6;
          }
        }

        // Pending pickup
        if (a.pendingPickupKind && !a.heldProp) {
          const targetProp = physics.props.find((p) => !p.broken && p.kind === a.pendingPickupKind);
          if (targetProp) {
            const d = Math.hypot(targetProp.mesh.position.x - a.position.x, targetProp.mesh.position.z - a.position.z);
            if (d > 1.15) {
              if (a.navPath.length === 0) navigateTo(a.id, targetProp.mesh.position.x, targetProp.mesh.position.z);
            } else {
              physics.grabProp(targetProp, `npc_${a.id}`);
              a.heldProp = targetProp;
              triggerReaction(a.id, 'pickup_bend', 0.65);
              if (targetProp.kind === 'flashlight') physics.setPropGadgetActive(targetProp, true);
              if (a.action === 'throw_item_at_alien') {
                if (nearestAlienPos) {
                  _tmpThrow.copy(nearestAlienPos).sub(a.position).normalize().multiplyScalar(10.5);
                  _tmpThrow.y = 3.6;
                } else {
                  _tmpThrow.set(0, 3.6, -11.5);
                }
                physics.releaseProp(targetProp, _tmpThrow);
                if (targetProp.kind === 'flare') physics.setPropGadgetActive(targetProp, true);
                triggerReaction(a.id, 'throw_prep', 0.6, 'angry');
                a.heldProp = null;
                a.pendingPickupKind = null;
                a.action = 'idle';
              } else {
                a.pendingPickupKind = null;
                if (a.action === 'bring_item_to_player') navigateTo(a.id, playerPos.x, playerPos.z - 1.25);
              }
            }
          }
        }

        // Follow A* NavGraph waypoints with sliding wall collision
        if (a.navPath.length > 0 && a.reactionPose !== 'crouch_cover' && a.reactionPose !== 'stagger_back') {
          const wp = a.navPath[0];
          const dx = wp.x - a.position.x;
          const dz = wp.y - a.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.42) {
            a.navPath.shift();
          } else {
            moving = true;
            const speed = a.action === 'sneak_cover' ? 1.15 : running ? 2.65 : 1.44;
            stepSafeXZ(a, (dx / dist) * speed * dt, (dz / dist) * speed * dt);
            a.walkPhase += dt * speed * 4.5;
            const targetYaw = Math.atan2(dx, dz);
            let diff = targetYaw - a.root.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            a.root.rotation.y += diff * Math.min(1, dt * 8.0);
          }
        } else {
          let lookX = playerPos.x;
          let lookZ = playerPos.z;
          if (activeSpeakerId && activeSpeakerId !== a.id) {
            const sp = getActor(activeSpeakerId);
            lookX = sp.position.x;
            lookZ = sp.position.z;
          } else if (a.action === 'point_at_ufo') {
            lookX = ufoPos.x;
            lookZ = ufoPos.z;
          } else if (a.action === 'inspect_console') {
            lookX = 6.2;
            lookZ = 5.1;
          } else if (nearestAlienPos && nearestAlienDist < 16) {
            lookX = nearestAlienPos.x;
            lookZ = nearestAlienPos.z;
          }
          const targetYaw = Math.atan2(lookX - a.position.x, lookZ - a.position.z);
          let diff = targetYaw - a.root.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.root.rotation.y += diff * Math.min(1, dt * 4.2);

          if (a.heldProp && a.action === 'bring_item_to_player' && a.position.distanceTo(playerPos) < 1.85) {
            physics.releaseProp(a.heldProp, _tmpRelease);
            a.heldProp = null;
            a.action = 'idle';
          }
        }
      }

      // Personal space separation
      for (let bi = 0; bi < actors.length; bi++) {
        if (ai === bi) continue;
        const other = actors[bi];
        if (a.knockdownTimer > 0 || other.knockdownTimer > 0) continue;
        const sx = a.position.x - other.position.x;
        const sz = a.position.z - other.position.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.001 && sd < 0.85) {
          const push = (0.85 - sd) * 0.5 * Math.min(1, dt * 8);
          stepSafeXZ(a, (sx / sd) * push, (sz / sd) * push);
        }
      }
      if (a.knockdownTimer <= 0 && !a.inBeam) {
        const px = a.position.x - playerPos.x;
        const pz = a.position.z - playerPos.z;
        const pd = Math.hypot(px, pz);
        if (pd > 0.001 && pd < 0.82) {
          const push = (0.82 - pd) * Math.min(1, dt * 8);
          stepSafeXZ(a, (px / pd) * push, (pz / pd) * push);
        }
      }

      // Smooth Euphoria body tilt & floor snapping + grounded contact shadow
      a.rootTiltX = THREE.MathUtils.lerp(a.rootTiltX, targetTiltX, Math.min(1, dt * 8.5));
      a.rootTiltZ = THREE.MathUtils.lerp(a.rootTiltZ, targetTiltZ, Math.min(1, dt * 8.5));
      const floorY = env.sampleGroundHeight(a.position.x, a.position.z);
      a.position.y = floorY;
      a.root.position.set(a.position.x, floorY + a.floatY + knockLift, a.position.z);
      a.root.rotation.x = a.rootTiltX;
      a.root.rotation.z = a.rootTiltZ;

      a.contactShadow.position.set(a.position.x, floorY + 0.015, a.position.z);
      const liftFade = Math.max(0.18, 1 - a.floatY * 0.35);
      const cScale = a.knockdownTimer > 0 ? 1.85 : 1 + a.floatY * 0.35;
      a.contactShadow.scale.setScalar(cScale);
      (a.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.74 * liftFade;

      if (a.heldProp && a.bones.rightHand) {
        a.bones.rightHand.getWorldPosition(_tmpVec);
        physics.moveGrabbedProp(a.heldProp, _tmpVec);
      }

      // Natural subtle ARKit Lip-Sync (strictly clamped 0.0–0.30 jawOpen, zero gaping mouths!)
      let lowAmp = 0;
      let midAmp = 0;
      let highAmp = 0;
      const isSpeaking = audioPlaying;
      if (isSpeaking) {
        a.analyser.getByteFrequencyData(a.analyserData);
        let lSum = 0, mSum = 0, hSum = 0;
        for (let i = 1; i < 6; i++) lSum += a.analyserData[i];
        for (let i = 6; i < 18; i++) mSum += a.analyserData[i];
        for (let i = 18; i < 40; i++) hSum += a.analyserData[i];
        lowAmp = Math.min(1, Math.max(0, (lSum / (5 * 255)) * 1.45 - 0.05));
        midAmp = Math.min(1, Math.max(0, (mSum / (12 * 255)) * 1.35 - 0.04));
        highAmp = Math.min(1, Math.max(0, (hSum / (22 * 255)) * 1.25 - 0.04));
      }

      // Priority pose selection across 36 states
      let pose: PoseState = 'idle_breath';
      if (a.inBeam) pose = 'beam_flail';
      else if (a.knockdownTimer > 0) pose = 'knockdown';
      else if (a.getUpTimer > 0) pose = 'get_up';
      else if (a.stumbleTimer > 0) pose = 'stumble';
      else if (a.dustOffTimer > 0) pose = 'dust_off';
      else if (a.reactionPose) pose = a.reactionPose;
      else if (a.blindedTimer > 0) pose = 'shield_light';
      else if (a.action === 'point_at_ufo') pose = 'point_ufo';
      else if (a.action === 'cover_head') pose = 'crouch_cover';
      else if (a.action === 'sneak_cover' && moving) pose = 'sneak_crouch';
      else if (moving) pose = running ? 'run' : 'walk';
      else if (a.action === 'inspect_console') pose = 'inspect_console';
      else if (isSpeaking) pose = a.id === 'viktor' && a.emotion === 'angry' ? 'argue_point' : 'talk_gesture';
      else if (ufoBeam.active && !sheltered) pose = 'cover_ears';
      else if (nearestAlienPos && nearestAlienDist < 12) pose = 'point_alien';
      else if (activeSpeakerId === 'viktor' && a.id === 'zhenya') pose = 'eye_roll';
      else if (a.id === 'viktor') pose = a.idlePoseVariant % 3 === 0 ? 'crossed_arms' : a.idlePoseVariant % 3 === 1 ? 'hands_on_hips' : 'check_radio';
      else if (a.id === 'yaroslav' && a.idlePoseVariant % 4 === 0) pose = 'scratch_head';
      else if (currentWeather === 'storm' && a.idlePoseVariant % 5 === 1 && !sheltered) pose = 'shiver_cold';
      else if (currentWeather === 'storm' && a.idlePoseVariant % 5 === 2 && !sheltered) pose = 'wipe_face';
      else if (a.idlePoseVariant % 5 === 3) pose = 'peek_corner';
      else if (a.idlePoseVariant % 5 === 4) pose = 'look_sky';
      a.pose = pose;

      applyPoseTargets(a, pose, elapsed, lowAmp, isSpeaking);

      // Head pitch/yaw/roll with Euphoria spring velocity added!
      const isListeningToOther = activeSpeakerId !== null && activeSpeakerId !== a.id;
      const headPitch =
        (pose === 'point_ufo' || pose === 'look_sky' ? -0.4 :
         pose === 'flinch' ? -0.22 :
         pose === 'inspect_console' ? 0.22 :
         isSpeaking ? -lowAmp * 0.08 :
         isListeningToOther ? Math.sin(elapsed * 2.4 + a.id.length) * 0.06 :
         Math.sin(elapsed * 0.65 + a.breathPhase) * 0.05) + a.headHitPitch;
      const headRoll = (isListeningToOther && a.id === 'viktor' && activeSpeakerId === 'zhenya' ? 0.14 : 0) + a.headHitRoll;
      const headYaw = moving ? 0 : Math.sin(elapsed * 0.4 + a.id.length) * 0.1;
      setEulerTarget(a, a.bones.head, headPitch, headYaw, headRoll);

      a.targetQuats.forEach((tgtQ, bone) => {
        bone.quaternion.slerp(tgtQ, slerpAlpha);
      });

      // Strict ARKit facial blendshapes: jawOpen <= 0.30, forced 0.0 when silent!
      const wantSquint = a.blindedTimer > 0 || a.reactionPose === 'flinch' || a.reactionPose === 'cough_foam' || a.knockdownTimer > 0 ? 0.72 : 0;
      a.squintValue = THREE.MathUtils.lerp(a.squintValue, wantSquint, 0.25);
      setMorph(a, 'eyeBlinkLeft', a.blinkValue);
      setMorph(a, 'eyeBlinkRight', a.blinkValue);
      setMorph(a, 'eyeSquintLeft', a.squintValue);
      setMorph(a, 'eyeSquintRight', a.squintValue);

      if (isSpeaking) {
        setMorph(a, 'jawOpen', Math.min(0.3, lowAmp * 0.3));
        setMorph(a, 'mouthLowerDownLeft', lowAmp * 0.12);
        setMorph(a, 'mouthLowerDownRight', lowAmp * 0.12);
        setMorph(a, 'mouthFunnel', midAmp * 0.26);
        setMorph(a, 'mouthPucker', midAmp * 0.14);
        setMorph(a, 'mouthStretchLeft', highAmp * 0.18);
        setMorph(a, 'mouthStretchRight', highAmp * 0.18);
        setMorph(a, 'mouthUpperUpLeft', highAmp * 0.08);
        setMorph(a, 'mouthUpperUpRight', highAmp * 0.08);
      } else {
        setMorph(a, 'jawOpen', 0);
        setMorph(a, 'mouthLowerDownLeft', 0);
        setMorph(a, 'mouthLowerDownRight', 0);
        setMorph(a, 'mouthFunnel', 0);
        setMorph(a, 'mouthPucker', 0);
        setMorph(a, 'mouthStretchLeft', 0);
        setMorph(a, 'mouthStretchRight', 0);
        setMorph(a, 'mouthUpperUpLeft', 0);
        setMorph(a, 'mouthUpperUpRight', 0);
      }

      const isWarm = isSpeaking && (a.emotion === 'warm' || a.emotion === 'happy');
      const isScared = a.emotion === 'scared' || a.emotion === 'surprised' || a.inBeam;
      const isAngry = a.emotion === 'angry' || a.emotion === 'suspicious' || a.blindedTimer > 0;
      setMorph(a, 'mouthSmileLeft', isWarm ? 0.24 : 0);
      setMorph(a, 'mouthSmileRight', isWarm ? 0.24 : 0);
      setMorph(a, 'browInnerUp', isScared ? 0.42 : isSpeaking ? lowAmp * 0.22 : 0);
      setMorph(a, 'browOuterUpLeft', isSpeaking ? midAmp * 0.16 : 0);
      setMorph(a, 'browOuterUpRight', isSpeaking ? midAmp * 0.16 : 0);
      setMorph(a, 'eyeWideLeft', isScared ? 0.35 : 0);
      setMorph(a, 'eyeWideRight', isScared ? 0.35 : 0);
      setMorph(a, 'browDownLeft', isAngry ? 0.78 : 0);
      setMorph(a, 'browDownRight', isAngry ? 0.78 : 0);
      setMorph(a, 'mouthFrownLeft', isAngry ? 0.45 : 0);
      setMorph(a, 'mouthFrownRight', isAngry ? 0.45 : 0);
    }
  };

  const checkHandInteractions = (
    leftPos: THREE.Vector3 | null,
    rightPos: THREE.Vector3 | null,
    leftVel: THREE.Vector3 | null,
    rightVel: THREE.Vector3 | null,
    heldProps: (PhysicsProp | null)[],
    onEvent: (evt: TouchEventInfo) => void,
  ) => {
    const hands = [
      { pos: leftPos, vel: leftVel, idx: 0, prop: heldProps[0] ?? null },
      { pos: rightPos, vel: rightVel, idx: 1, prop: heldProps[1] ?? null },
    ];

    for (let ai = 0; ai < actors.length; ai++) {
      const a = actors[ai];
      if (!a.bones.head) continue;
      a.bones.head.getWorldPosition(_tmpHeadPos);

      for (let hi = 0; hi < hands.length; hi++) {
        const h = hands[hi];
        if (!h.pos) continue;

        // Pull teammate free from UFO beam!
        if (a.inBeam && h.pos.distanceTo(a.root.position) < 1.2) {
          a.inBeam = false;
          a.floatY = Math.max(0, a.floatY - 0.5);
          a.floatVelY = -2.2;
          recordEvent(`Гравець витягнув ${a.displayName} із променя НЛО!`);
          onEvent({ character: a.id, kind: 'pull_free', handIndex: h.idx });
          continue;
        }

        if (a.knockdownTimer > 0) continue;

        const distHead = h.pos.distanceTo(_tmpHeadPos);

        // High-five invitation
        if (
          a.id !== 'viktor' &&
          a.highFiveCooldown <= 0 &&
          !h.prop &&
          h.pos.y >= 1.15 &&
          h.pos.distanceTo(a.position) < 1.65 &&
          a.reactionPose !== 'high_five'
        ) {
          triggerReaction(a.id, 'high_five', 2.8, 'happy');
        }

        if (a.bones.rightHand && a.highFiveCooldown <= 0 && !h.prop) {
          a.bones.rightHand.getWorldPosition(_tmpHandPos);
          if (h.pos.distanceTo(_tmpHandPos) < 0.25 && (a.reactionPose === 'high_five' || h.pos.y > 1.25)) {
            a.highFiveCooldown = 4.0;
            a.touchCooldown = 2.5;
            if (a.id === 'viktor') {
              triggerReaction('viktor', 'crossed_arms', 2.6, 'angry');
              speakClip('viktor', 'high_five_refuse', undefined, 'angry', 'reaction');
            } else {
              triggerReaction(a.id, 'high_five', 1.2, 'happy');
              speakClip(a.id, 'high_five', undefined, 'happy', 'reaction');
            }
            onEvent({ character: a.id, kind: 'high_five', handIndex: h.idx });
            continue;
          }
        }

        if (h.prop && !a.heldProp && a.bones.rightHand && a.touchCooldown <= 0) {
          const k = h.prop.kind;
          if (k === 'flashlight' || k === 'water_bottle' || k === 'battery' || k === 'flare') {
            a.bones.rightHand.getWorldPosition(_tmpHandPos);
            if (h.pos.distanceTo(_tmpHandPos) < 0.44) {
              a.touchCooldown = 3.0;
              physics.grabProp(h.prop, `npc_${a.id}`);
              a.heldProp = h.prop;
              if (k === 'flashlight') physics.setPropGadgetActive(h.prop, true);
              speakClip(a.id, 'receive_item', undefined, 'warm', 'reaction');
              onEvent({ character: a.id, kind: 'receive_item', handIndex: h.idx });
              continue;
            }
          }
        }

        if (a.touchCooldown > 0) continue;

        if (distHead < 0.28) {
          a.touchCooldown = 2.5;
          applyEuphoriaImpulse(a.id, a.position.x - h.pos.x, a.position.z - h.pos.z, 0.35);
          triggerReaction(a.id, 'flinch', 1.8, a.id === 'viktor' ? 'angry' : 'surprised');
          speakClip(a.id, 'touch_face', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
          onEvent({ character: a.id, kind: 'face', handIndex: h.idx });
          continue;
        }

        for (const sBone of [a.bones.leftShoulder, a.bones.rightShoulder]) {
          if (!sBone) continue;
          sBone.getWorldPosition(_tmpVec);
          if (h.pos.distanceTo(_tmpVec) < 0.26) {
            a.touchCooldown = 2.5;
            applyEuphoriaImpulse(a.id, a.position.x - h.pos.x, a.position.z - h.pos.z, 0.28);
            triggerReaction(a.id, 'flinch', 1.4, a.id === 'viktor' ? 'angry' : 'surprised');
            speakClip(a.id, 'touch_shoulder', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
            onEvent({ character: a.id, kind: 'shoulder', handIndex: h.idx });
            break;
          }
        }
        if (a.touchCooldown > 0) continue;

        // Euphoria push on torso (medium = stumble, super-fast = knockdown!)
        if (a.bones.spine2) {
          const speed = h.vel?.length() ?? 0;
          if (speed > 1.1) {
            a.bones.spine2.getWorldPosition(_tmpVec);
            if (h.pos.distanceTo(_tmpVec) < 0.38) {
              a.touchCooldown = 2.6;
              const str = speed > 3.1 ? 1.05 : 0.62;
              applyEuphoriaImpulse(a.id, a.position.x - h.pos.x, a.position.z - h.pos.z, str, `Гравець штовхнув ${a.displayName}!`);
              onEvent({ character: a.id, kind: 'push', handIndex: h.idx });
            }
          }
        }
      }
    }
  };

  const checkFlashlightOnFaces = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3) => {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (!a.bones.head || a.knockdownTimer > 0) continue;
      a.bones.head.getWorldPosition(_tmpHeadPos);
      _tmpVec.copy(_tmpHeadPos).sub(lightOrigin);
      const dist = _tmpVec.length();
      if (dist < 9.5 && dist > 0.3 && _tmpVec.normalize().dot(lightDir) > 0.9) {
        a.blindedTimer = 1.6;
        if (a.prankCooldown <= 0) {
          a.prankCooldown = 5.5;
          recordEvent(`Гравець посвітив ліхтариком прямо в очі ${a.displayName}.`);
          speakClip(a.id, 'blinded_light', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
        }
      }
    }
  };

  const notifyExtinguisherSpray = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.knockdownTimer > 0) continue;
      _tmpVec.set(a.position.x, a.position.y + 1.3, a.position.z).sub(origin);
      const dist = _tmpVec.length();
      if (dist < 5.5 && _tmpVec.normalize().dot(dir) > 0.8) {
        applyEuphoriaImpulse(a.id, dir.x, dir.z, 0.32);
        if (a.prankCooldown <= 0) {
          a.prankCooldown = 5.0;
          triggerReaction(a.id, 'cough_foam', 2.6, 'angry');
          stepSafeXZ(a, dir.z * 0.65, -dir.x * 0.65);
          recordEvent(`Гравець обдав ${a.displayName} піною з вогнегасника!`);
          speakClip(a.id, 'foam_cough', undefined, 'angry', 'reaction');
        }
      }
    }
  };

  const notifyClothNearHead = (clothPos: THREE.Vector3) => {
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (!a.bones.head || a.prankCooldown > 0 || a.knockdownTimer > 0) continue;
      a.bones.head.getWorldPosition(_tmpHeadPos);
      if (clothPos.distanceTo(_tmpHeadPos) < 0.72) {
        a.prankCooldown = 5.5;
        a.isRagOnHead = true;
        applyEuphoriaImpulse(a.id, a.position.x - clothPos.x, a.position.z - clothPos.z, 0.3);
        triggerReaction(a.id, 'brush_rag', 2.2, a.id === 'viktor' ? 'angry' : 'surprised');
        recordEvent(`Гравець кинув ганчірку на голову ${a.displayName}!`);
        speakClip(a.id, 'rag_hit', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
      }
    }
  };

  return {
    group,
    isLoaded: () => loadedCount >= 3,
    getActorPosition: (id) => getActor(id).position.clone(),
    getNpcPositions: () => npcPositionsCache,
    getNearestOrGazed: (playerPos, lookDir) => {
      let best: CharacterId = 'zhenya';
      let bestScore = -999;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        _tmpToNpc.copy(a.position).sub(playerPos);
        const dist = Math.max(0.5, _tmpToNpc.length());
        _tmpToNpc.normalize();
        const score = _tmpToNpc.dot(lookDir) * 2.2 - dist * 0.16;
        if (score > bestScore) {
          bestScore = score;
          best = a.id;
        }
      }
      return best;
    },
    getWorldContextSnapshot: () => {
      const npcStates = {
        zhenya: getActor('zhenya').pose,
        viktor: getActor('viktor').pose,
        yaroslav: getActor('yaroslav').pose,
      };
      const fallen: CharacterId[] = [];
      const floating: CharacterId[] = [];
      for (let i = 0; i < actors.length; i++) {
        if (actors[i].knockdownTimer > 0) fallen.push(actors[i].id);
        if (actors[i].inBeam) floating.push(actors[i].id);
      }
      return {
        recent_event: recentEvent?.text ?? null,
        npc_states: npcStates,
        fallen_npcs: fallen,
        floating_npcs: floating,
      };
    },
    setWeatherMode: (mode) => {
      currentWeather = mode;
    },
    setStatusTag,
    speakClip,
    speakAudioBase64,
    queueBanter,
    commandAction,
    navigateTo,
    triggerReaction,
    applyEuphoriaImpulse,
    recordEvent,
    clearSpeech: () => {
      pendingBanterTurns.length = 0;
      director.clear();
    },
    notifyGlassBreak: () => {
      const pick: CharacterId = Math.random() < 0.45 ? 'viktor' : Math.random() < 0.7 ? 'yaroslav' : 'zhenya';
      recordEvent('Щойно розбилося скло на даху!');
      speakClip(pick, 'glass_break', undefined, pick === 'viktor' ? 'angry' : 'surprised', 'reaction');
    },
    notifyFlare: () => {
      recordEvent('Запалено червону сигнальну шашку.');
      speakClip('zhenya', 'flare', undefined, 'happy', 'reaction');
    },
    notifyWaterSplash: (dropPos) => {
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (a.prankCooldown <= 0 && a.knockdownTimer <= 0 && a.position.distanceTo(dropPos) < 1.25) {
          a.prankCooldown = 5.5;
          triggerReaction(a.id, 'dodge_splash', 2.0, a.id === 'viktor' ? 'angry' : 'surprised');
          recordEvent(`Гравець облив водою ${a.displayName}!`);
          speakClip(a.id, 'water_splash', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
          break;
        }
      }
    },
    notifyExtinguisherSpray,
    notifyClothNearHead,
    notifyThrownProp: (prop, impactSpeed) => {
      const heavy = physics.isHeavyProp(prop);
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (a.position.distanceTo(prop.mesh.position) < 1.45) {
          const str = heavy ? Math.min(1.5, 0.78 + impactSpeed * 0.14) : Math.min(0.75, 0.25 + impactSpeed * 0.08);
          applyEuphoriaImpulse(
            a.id,
            a.position.x - prop.mesh.position.x,
            a.position.z - prop.mesh.position.z,
            str,
            heavy ? `У ${a.displayName} прилетів важкий предмет (${prop.kind})!` : `У ${a.displayName} ледь не влучив предмет (${prop.kind}).`,
          );
          if (a.knockdownTimer <= 0 && a.touchCooldown <= 0) {
            a.touchCooldown = 2.8;
            triggerReaction(a.id, 'stagger_back', 1.4, 'surprised');
            speakClip(a.id, 'dodge', undefined, 'surprised', 'reaction');
          }
          break;
        }
      }
    },
    notifyUfoState: (state) => {
      if (state === 'appear') {
        recordEvent('Колосальне НЛО щойно вийшло з хмар!');
        speakClip('zhenya', 'ufo_appear', undefined, 'scared', 'story');
        commandAction('zhenya', 'point_at_ufo', null, 'scared');
        commandAction('yaroslav', 'point_at_ufo', null, 'scared');
      } else {
        recordEvent('НЛО увімкнуло пошуковий промінь над дахом!');
        speakClip('viktor', 'ufo_scan', undefined, 'scared', 'story');
        commandAction('zhenya', 'hide_in_booth', null, 'scared');
        commandAction('viktor', 'hide_in_booth', null, 'scared');
        commandAction('yaroslav', 'hide_in_booth', null, 'scared');
      }
    },
    checkFlashlightOnFaces,
    checkHandInteractions,
    update,
    dispose: () => {
      pendingBanterTurns.length = 0;
      director.clear();
      shadowGeo.dispose();
      shadowMat.dispose();
      for (const a of actors) {
        (a.contactShadow.material as THREE.Material).dispose();
        a.statusTex.dispose();
      }
    },
  };
}
