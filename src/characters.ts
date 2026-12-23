import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { EnvironmentHandle } from './environment';
import { computeNavPath } from './navgraph';
import type { CharacterId, NpcAction, NpcEmotion } from './npcBrain';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import { SpeechDirector, type SpeechPriority } from './speechDirector';
import type { ProceduralTextures } from './textures';
import type { TimeMode } from './types';

interface VoiceEntry {
  url: string;
  text: string;
}
type VoiceManifest = Record<CharacterId, Record<string, VoiceEntry>>;

export type NpcStatusTag = 'none' | 'listening' | 'thinking' | 'speaking';

type PoseState =
  | 'idle_breath'
  | 'look_sky'
  | 'walk'
  | 'run'
  | 'crouch_cover'
  | 'point_ufo'
  | 'point_alien'
  | 'talk_gesture'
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
  | 'brush_rag';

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
  frozenDuration: number;
}

export interface TouchEventInfo {
  character: CharacterId;
  kind: 'shoulder' | 'face' | 'high_five' | 'push' | 'receive_item';
  handIndex: number;
}

export interface CharactersSystemHandle {
  group: THREE.Group;
  isLoaded: () => boolean;
  getActorPosition: (id: CharacterId) => THREE.Vector3;
  getNearestOrGazed: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => CharacterId;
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
  commandAction: (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => void;
  navigateTo: (id: CharacterId, x: number, z: number, action?: NpcAction) => void;
  triggerReaction: (id: CharacterId, pose: PoseState, durationSec: number, emotion?: NpcEmotion) => void;
  clearSpeech: () => void;
  notifyGlassBreak: () => void;
  notifyFlare: () => void;
  notifyWaterSplash: (dropPos: THREE.Vector3) => void;
  notifyExtinguisherSpray: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
  notifyClothNearHead: (clothPos: THREE.Vector3) => void;
  notifyThrownProp: (prop: PhysicsProp) => void;
  notifyTimeEvent: (kind: 'freeze' | 'resume_after_freeze' | 'rewind') => void;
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
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoScanning: boolean,
    alienPos: THREE.Vector3 | null,
  ) => void;
  dispose: () => void;
}

const CHAR_CONFIG: { id: CharacterId; name: string; height: number; pos: [number, number, number] }[] = [
  { id: 'zhenya', name: 'Женя', height: 1.67, pos: [-0.9, 0, -0.8] },
  { id: 'viktor', name: 'Віктор', height: 1.78, pos: [2.1, 0, -1.6] },
  { id: 'yaroslav', name: 'Ярослав', height: 1.76, pos: [-2.4, 0, -4.4] },
];

// Collision-free rooftop patrol targets (resolved through A* NavGraph!)
const PATROL_POINTS: Record<CharacterId, [number, number][]> = {
  zhenya: [[-0.9, -0.8], [-3.8, -2.2], [0.8, 1.4], [3.8, 3.8], [0.0, -7.2]],
  viktor: [[2.1, -1.6], [4.5, -2.4], [4.6, 5.2], [1.2, 0.5], [2.6, -3.2]],
  yaroslav: [[-2.4, -4.4], [-4.8, -5.8], [0.0, -12.5], [3.9, 4.0], [-4.6, -1.6]],
};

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
  let banterTimer = 18;
  let timeFreezeWarned = false;
  let rewindWarned = false;
  let activeSpeakerId: CharacterId | null = null;
  let wasFrozenTime = 0;

  const shadowGeo = new THREE.CircleGeometry(0.38, 16);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const findBone = (root: THREE.Object3D, name: string): THREE.Bone | null => {
    let found: THREE.Bone | null = null;
    root.traverse((o) => {
      if (!found && o instanceof THREE.Bone && o.name === name) found = o;
    });
    return found;
  };

  // Global single-speaker speech director (zero talking over each other!)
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
    const root = new THREE.Group();
    root.name = `npc_${cfg.id}`;
    root.position.set(cfg.pos[0], env.sampleGroundHeight(cfg.pos[0], cfg.pos[2]), cfg.pos[2]);
    group.add(root);

    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.015;
    root.add(contactShadow);

    // Clear, loud Meta Quest 3 voice bus:
    // Spatial panner (refDistance=9m, gentle rolloff=0.3) + Compressor + +7dB gain + subtle radio earpiece mix!
    const audio = new THREE.PositionalAudio(audioListener);
    audio.setRefDistance(9.0);
    audio.setRolloffFactor(0.3);
    audio.setMaxDistance(48);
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
    voiceBoost.gain.value = 2.25; // ~+7 dB clean speech loudness!
    audio.setFilters([compressor, voiceBoost]);

    // Subtle crisp radio/earpiece direct blend so speech cuts cleanly through storm rain
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const radioMix = ctx.createGain();
    radioMix.gain.value = 0.28;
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
      position: new THREE.Vector3(cfg.pos[0], env.sampleGroundHeight(cfg.pos[0], cfg.pos[2]), cfg.pos[2]),
      navPath: [],
      finalGoal: new THREE.Vector3(cfg.pos[0], 0, cfg.pos[2]),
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
      frozenDuration: 0,
    };
  });

  const getActor = (id: CharacterId) => actors.find((a) => a.id === id) ?? actors[0];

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
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.emissive.set('#000000');
                m.emissiveIntensity = 0;
                m.envMapIntensity = 0.25;
                if (obj.name.includes('Eyeball')) {
                  m.roughness = 0.08;
                  m.metalness = 0.05;
                } else if (obj.name.includes('Head') || obj.name.includes('Body')) {
                  m.roughness = 0.56;
                  m.metalness = 0.02;
                  m.color.multiplyScalar(0.84);
                } else if (obj.name.includes('outfit')) {
                  m.roughness = 0.86;
                  m.metalness = 0.02;
                  m.color.multiplyScalar(0.76);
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

        // Bake relaxed arms down immediately on load so frozen spawn never T-poses!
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

  const speakClip = (
    id: CharacterId,
    clipId: string,
    overrideText?: string,
    emotion?: NpcEmotion,
    priority: SpeechPriority = 'reaction',
  ) => {
    const entry = manifest?.[id]?.[clipId];
    const text = overrideText ?? entry?.text ?? '';
    if (!entry && !text) return;

    director.enqueue({
      id: clipId,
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

  const commandAction = (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => {
    const a = getActor(id);
    a.action = action;
    if (emotion) a.emotion = emotion;
    a.pendingPickupKind = null;

    if (action === 'hide_in_booth') {
      const slot: [number, number] = id === 'zhenya' ? [3.7, 3.6] : id === 'viktor' ? [4.7, 5.2] : [3.8, 5.2];
      navigateTo(id, slot[0], slot[1], action);
    } else if (action === 'go_to_bridge') {
      navigateTo(id, 0, -12.8, action);
    } else if (action === 'go_to_helipad') {
      navigateTo(id, id === 'yaroslav' ? -2.6 : 1.0, -24.8, action);
    } else if (action === 'inspect_console') {
      navigateTo(id, 4.6, 4.9, action);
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
    } else if (action === 'cover_head') {
      triggerReaction(id, 'crouch_cover', 5.0, 'scared');
    }
  };

  const setMorph = (actor: CharacterActor, name: string, value: number) => {
    for (const m of actor.morphs) {
      const idx = m.dict[name];
      if (idx !== undefined) {
        m.influences[idx] = THREE.MathUtils.lerp(m.influences[idx], value, 0.36);
      }
    }
  };

  // Reusable math objects (zero GC churn per frame on Quest 3!)
  const tmpVec = new THREE.Vector3();
  const tmpHeadPos = new THREE.Vector3();
  const tmpHandPos = new THREE.Vector3();
  const tmpParentQ = new THREE.Quaternion();
  const tmpCurQ = new THREE.Quaternion();
  const tmpCurDir = new THREE.Vector3();
  const tmpDesDir = new THREE.Vector3();
  const tmpDeltaQ = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const tmpLocalQ = new THREE.Quaternion();
  const boneUp = new THREE.Vector3(0, 1, 0);

  const setEulerTarget = (a: CharacterActor, bone: THREE.Bone | null, rx: number, ry: number, rz: number) => {
    if (!bone) return;
    const rest = a.restQuats.get(bone);
    const tgt = a.targetQuats.get(bone);
    if (!rest || !tgt) return;
    tmpEuler.set(rx, ry, rz);
    tmpLocalQ.setFromEuler(tmpEuler);
    tgt.copy(rest).multiply(tmpLocalQ);
  };

  const aimArmTarget = (a: CharacterActor, bone: THREE.Bone | null, dx: number, dy: number, dz: number) => {
    if (!bone || !bone.parent) return;
    const rest = a.restQuats.get(bone);
    const tgt = a.targetQuats.get(bone);
    if (!rest || !tgt) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(tmpParentQ);
    tmpCurQ.copy(tmpParentQ).multiply(rest);
    tmpCurDir.copy(boneUp).applyQuaternion(tmpCurQ).normalize();
    tmpDesDir.set(dx, dy, dz).applyQuaternion(a.root.quaternion).normalize();
    tmpDeltaQ.setFromUnitVectors(tmpCurDir, tmpDesDir);
    tgt.copy(tmpParentQ.invert().multiply(tmpDeltaQ.multiply(tmpCurQ)));
  };

  const stepSafeXZ = (a: CharacterActor, dx: number, dz: number) => {
    const nx = a.position.x + dx;
    const nz = a.position.z + dz;
    // Sliding AABB collision so NPCs slide smoothly around doorways/walls/crates!
    if (!env.isPositionBlocked(nx, a.position.z, 0.36)) a.position.x = nx;
    if (!env.isPositionBlocked(a.position.x, nz, 0.36)) a.position.z = nz;
  };

  const applyPoseTargets = (a: CharacterActor, pose: PoseState, elapsed: number, lowAmp: number, isSpeaking: boolean) => {
    const b = a.bones;
    const breath = Math.sin(a.breathPhase) * 0.025;
    const weightShift = pose === 'walk' || pose === 'run' ? 0 : Math.sin(elapsed * 0.85 + a.breathPhase * 0.4) * 0.04;
    const swing = pose === 'run' ? Math.sin(a.walkPhase) * 0.68 : pose === 'walk' ? Math.sin(a.walkPhase) * 0.44 : 0;

    // Spine & Legs base
    setEulerTarget(a, b.hips, 0, weightShift * 1.4, weightShift);
    setEulerTarget(a, b.spine, pose === 'run' ? 0.16 : pose === 'crouch_cover' ? 0.42 : pose === 'pickup_bend' ? 0.68 : pose === 'inspect_console' ? 0.24 : pose === 'stagger_back' ? -0.26 : pose === 'cough_foam' ? -0.18 : breath, 0, 0);
    setEulerTarget(a, b.spine1, breath, -weightShift, 0);
    setEulerTarget(a, b.spine2, pose === 'flinch' ? -0.14 : 0, 0, 0);

    const kneeBendBase = pose === 'crouch_cover' ? 0.65 : pose === 'pickup_bend' ? 0.45 : pose === 'dodge_splash' ? 0.28 : 0.04;
    setEulerTarget(a, b.leftUpLeg, pose === 'crouch_cover' ? -0.58 : swing, 0, weightShift * 0.4);
    setEulerTarget(a, b.rightUpLeg, pose === 'crouch_cover' ? -0.58 : -swing, 0, -weightShift * 0.4);
    setEulerTarget(a, b.leftLeg, swing < 0 ? Math.abs(swing) * 0.68 : kneeBendBase, 0, 0);
    setEulerTarget(a, b.rightLeg, -swing < 0 ? Math.abs(swing) * 0.68 : kneeBendBase, 0, 0);

    // Arms across all 19 distinct blended poses!
    if (pose === 'point_ufo') {
      aimArmTarget(a, b.rightArm, -0.14, 0.62, 0.77);
      aimArmTarget(a, b.rightForeArm, -0.08, 0.74, 0.66);
      aimArmTarget(a, b.leftArm, 0.18, -0.96, 0.12);
      aimArmTarget(a, b.leftForeArm, 0.06, -0.88, 0.44);
    } else if (pose === 'point_alien') {
      aimArmTarget(a, b.rightArm, -0.08, 0.14, 0.98);
      aimArmTarget(a, b.rightForeArm, -0.04, 0.18, 0.98);
      aimArmTarget(a, b.leftArm, 0.18, -0.92, 0.18);
      aimArmTarget(a, b.leftForeArm, 0.08, -0.74, 0.64);
    } else if (pose === 'crouch_cover') {
      aimArmTarget(a, b.leftArm, 0.46, 0.34, 0.82);
      aimArmTarget(a, b.leftForeArm, -0.58, 0.68, 0.42);
      aimArmTarget(a, b.rightArm, -0.46, 0.34, 0.82);
      aimArmTarget(a, b.rightForeArm, 0.58, 0.68, 0.42);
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
      const g = Math.sin(elapsed * 4.4 + a.breathPhase) * 0.22 + lowAmp * 0.28;
      aimArmTarget(a, b.rightArm, -0.24, -0.82, 0.52 + g * 0.2);
      aimArmTarget(a, b.rightForeArm, 0.16, -0.18 + g * 0.55, 0.94);
      aimArmTarget(a, b.leftArm, 0.22, -0.88, 0.38 - g * 0.12);
      aimArmTarget(a, b.leftForeArm, -0.14, -0.32 - g * 0.35, 0.9);
    } else {
      const lSw = pose === 'walk' || pose === 'run' ? -swing * 0.62 : breath * 0.5;
      const rSw = pose === 'walk' || pose === 'run' ? swing * 0.62 : -breath * 0.5;
      aimArmTarget(a, b.leftArm, 0.16, -0.96, 0.1 + lSw);
      aimArmTarget(a, b.leftForeArm, 0.05, -0.84, 0.44 + Math.max(0, lSw) * 0.55);
      aimArmTarget(a, b.rightArm, -0.16, -0.96, 0.1 + rSw);
      aimArmTarget(a, b.rightForeArm, -0.05, -0.84, 0.44 + Math.max(0, rSw) * 0.55);
    }
  };

  const update = (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoScanning: boolean,
    alienPos: THREE.Vector3 | null,
  ) => {
    director.update(performance.now());

    if (timeMode === 'frozen') {
      wasFrozenTime += Math.min(delta, 0.05);
      return;
    }

    const dt = Math.min(delta, 0.05);
    if (ufoScanning) {
      for (const a of actors) {
        if (a.action === 'idle' || a.action === 'follow_player') {
          commandAction(a.id, 'hide_in_booth', null, 'scared');
        }
      }
    }

    banterTimer -= dt;
    if (banterTimer <= 0 && loadedCount >= 3 && !director.isSpeaking()) {
      banterTimer = 26 + Math.random() * 14;
      const r = Math.random();
      if (r < 0.34) speakClip('yaroslav', 'car_worry', undefined, 'scared', 'banter');
      else if (r < 0.68) speakClip('zhenya', 'argue_viktor', undefined, 'warm', 'banter');
      else speakClip('viktor', 'equipment', undefined, 'angry', 'banter');
    }

    const slerpAlpha = 1 - Math.exp(-9.5 * dt);

    for (let ai = 0; ai < actors.length; ai++) {
      const a = actors[ai];
      if (a.touchCooldown > 0) a.touchCooldown -= dt;
      if (a.prankCooldown > 0) a.prankCooldown -= dt;
      if (a.highFiveCooldown > 0) a.highFiveCooldown -= dt;
      if (a.blindedTimer > 0) a.blindedTimer -= dt;
      if (a.reactionTimer > 0) {
        a.reactionTimer -= dt;
        if (a.reactionTimer <= 0) {
          a.reactionPose = null;
          a.isRagOnHead = false;
        }
      }

      // Check speech completion cleanly and advance SpeechDirector queue
      const audioPlaying = a.audio.isPlaying;
      if (a.statusTag === 'speaking' && !audioPlaying && performance.now() > a.speakingClipEnd) {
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

      // Dynamic target updates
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
          a.idlePoseVariant = (a.idlePoseVariant + 1) % 3;
        }
      }

      // Pending pickup behavior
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
              const throwVec = alienPos
                ? alienPos.clone().sub(a.position).normalize().multiplyScalar(10.5).setY(3.6)
                : new THREE.Vector3(0, 3.6, -11.5);
              physics.releaseProp(targetProp, throwVec);
              if (targetProp.kind === 'flare') physics.setPropGadgetActive(targetProp, true);
              a.heldProp = null;
              a.pendingPickupKind = null;
              a.action = 'idle';
            } else {
              a.pendingPickupKind = null;
              if (a.action === 'bring_item_to_player') {
                navigateTo(a.id, playerPos.x, playerPos.z - 1.25);
              }
            }
          }
        }
      }

      // Follow A* NavGraph waypoints with sliding wall collision!
      let moving = false;
      const running = a.action === 'hide_in_booth' || a.action === 'go_to_helipad';
      if (a.navPath.length > 0 && a.reactionPose !== 'crouch_cover' && a.reactionPose !== 'stagger_back') {
        const wp = a.navPath[0];
        const dx = wp.x - a.position.x;
        const dz = wp.y - a.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.42) {
          a.navPath.shift();
        } else {
          moving = true;
          const speed = running ? 2.55 : 1.42;
          stepSafeXZ(a, (dx / dist) * speed * dt, (dz / dist) * speed * dt);
          a.walkPhase += dt * speed * 4.5;
          const targetYaw = Math.atan2(dx, dz);
          a.root.rotation.y = THREE.MathUtils.lerp(a.root.rotation.y, targetYaw, 0.14);
        }
      } else {
        // Turn head/body naturally toward the ACTIVE SPEAKER (or UFO/alien/player)!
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
        } else if (alienPos && a.position.distanceTo(alienPos) < 16) {
          lookX = alienPos.x;
          lookZ = alienPos.z;
        }
        const targetYaw = Math.atan2(lookX - a.position.x, lookZ - a.position.z);
        // Smooth shortest-angle yaw interpolation
        let diff = targetYaw - a.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.root.rotation.y += diff * Math.min(1, dt * 4.2);

        if (a.heldProp && a.action === 'bring_item_to_player' && a.position.distanceTo(playerPos) < 1.85) {
          physics.releaseProp(a.heldProp, new THREE.Vector3(0, 0.25, 0));
          a.heldProp = null;
          a.action = 'idle';
        }
      }

      // Personal space separation (0.85m) between all NPCs and player!
      for (let bi = 0; bi < actors.length; bi++) {
        if (ai === bi) continue;
        const other = actors[bi];
        const sx = a.position.x - other.position.x;
        const sz = a.position.z - other.position.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.001 && sd < 0.85) {
          const push = (0.85 - sd) * 0.5 * Math.min(1, dt * 8);
          stepSafeXZ(a, (sx / sd) * push, (sz / sd) * push);
        }
      }
      const px = a.position.x - playerPos.x;
      const pz = a.position.z - playerPos.z;
      const pd = Math.hypot(px, pz);
      if (pd > 0.001 && pd < 0.82) {
        const push = (0.82 - pd) * Math.min(1, dt * 8);
        stepSafeXZ(a, (px / pd) * push, (pz / pd) * push);
      }

      // Exact ground/stairs height snapping + contact shadow!
      const floorY = env.sampleGroundHeight(a.position.x, a.position.z);
      a.position.y = floorY;
      a.root.position.copy(a.position);
      a.contactShadow.position.y = 0.015;

      if (a.heldProp && a.bones.rightHand) {
        a.bones.rightHand.getWorldPosition(tmpVec);
        physics.moveGrabbedProp(a.heldProp, tmpVec);
      }

      // Real-time multi-band ARKit Lip-Sync
      let lowAmp = 0;
      let midAmp = 0;
      let highAmp = 0;
      const isSpeaking = audioPlaying || performance.now() < a.speakingClipEnd;
      if (isSpeaking) {
        a.analyser.getByteFrequencyData(a.analyserData);
        let lSum = 0, mSum = 0, hSum = 0;
        for (let i = 1; i < 6; i++) lSum += a.analyserData[i];
        for (let i = 6; i < 18; i++) mSum += a.analyserData[i];
        for (let i = 18; i < 40; i++) hSum += a.analyserData[i];
        lowAmp = Math.min(1, (lSum / (5 * 255)) * 2.8 + 0.08);
        midAmp = Math.min(1, (mSum / (12 * 255)) * 3.1);
        highAmp = Math.min(1, (hSum / (22 * 255)) * 4.2);
      }

      // Select current target pose from priority stack
      let pose: PoseState = 'idle_breath';
      if (a.reactionPose) pose = a.reactionPose;
      else if (a.blindedTimer > 0) pose = 'shield_light';
      else if (a.action === 'point_at_ufo') pose = 'point_ufo';
      else if (a.action === 'cover_head') pose = 'crouch_cover';
      else if (moving) pose = running ? 'run' : 'walk';
      else if (a.action === 'inspect_console') pose = 'inspect_console';
      else if (isSpeaking) pose = 'talk_gesture';
      else if (alienPos && a.position.distanceTo(alienPos) < 12) pose = 'point_alien';
      else if (a.id === 'viktor' && a.idlePoseVariant !== 2) pose = a.idlePoseVariant === 0 ? 'crossed_arms' : 'hands_on_hips';
      else if (a.idlePoseVariant === 1) pose = 'crossed_arms';
      else if (a.idlePoseVariant === 2) pose = 'look_sky';
      a.pose = pose;

      applyPoseTargets(a, pose, elapsed, lowAmp, isSpeaking);

      // Head pitch/nod/eye-roll reacting to active speaker!
      const isListeningToOther = activeSpeakerId !== null && activeSpeakerId !== a.id;
      const headPitch =
        pose === 'point_ufo' || pose === 'look_sky' ? -0.44 :
        pose === 'flinch' ? -0.26 :
        pose === 'inspect_console' ? 0.24 :
        isSpeaking ? -lowAmp * 0.12 :
        isListeningToOther ? Math.sin(elapsed * 2.6 + a.id.length) * 0.08 :
        Math.sin(elapsed * 0.7 + a.breathPhase) * 0.07;
      const headRoll = isListeningToOther && a.id === 'viktor' && activeSpeakerId === 'zhenya' ? 0.18 : 0;
      const headYaw = moving ? 0 : Math.sin(elapsed * 0.45 + a.id.length) * 0.12;
      setEulerTarget(a, a.bones.head, headPitch, headYaw, headRoll);

      // Smooth quaternion slerp across all bones so pose transitions are silky-smooth!
      a.targetQuats.forEach((tgtQ, bone) => {
        bone.quaternion.slerp(tgtQ, slerpAlpha);
      });

      // ARKit morph targets (blink, squint, lip-sync, emotions)
      const wantSquint = a.blindedTimer > 0 || a.reactionPose === 'flinch' || a.reactionPose === 'cough_foam' ? 0.85 : 0;
      a.squintValue = THREE.MathUtils.lerp(a.squintValue, wantSquint, 0.3);
      setMorph(a, 'eyeBlinkLeft', a.blinkValue);
      setMorph(a, 'eyeBlinkRight', a.blinkValue);
      setMorph(a, 'eyeSquintLeft', a.squintValue);
      setMorph(a, 'eyeSquintRight', a.squintValue);
      setMorph(a, 'jawOpen', lowAmp * 0.92);
      setMorph(a, 'mouthLowerDownLeft', lowAmp * 0.35);
      setMorph(a, 'mouthLowerDownRight', lowAmp * 0.35);
      setMorph(a, 'mouthFunnel', midAmp * 0.62);
      setMorph(a, 'mouthPucker', midAmp * 0.38);
      setMorph(a, 'mouthStretchLeft', highAmp * 0.55);
      setMorph(a, 'mouthStretchRight', highAmp * 0.55);
      setMorph(a, 'mouthUpperUpLeft', highAmp * 0.25);
      setMorph(a, 'mouthUpperUpRight', highAmp * 0.25);

      const isWarm = a.emotion === 'warm' || a.emotion === 'happy';
      const isScared = a.emotion === 'scared' || a.emotion === 'surprised';
      const isAngry = a.emotion === 'angry' || a.emotion === 'suspicious' || a.blindedTimer > 0;
      setMorph(a, 'mouthSmileLeft', isWarm ? 0.56 : 0);
      setMorph(a, 'mouthSmileRight', isWarm ? 0.56 : 0);
      setMorph(a, 'browInnerUp', isScared ? 0.78 : isSpeaking ? lowAmp * 0.35 : 0);
      setMorph(a, 'browOuterUpLeft', isSpeaking ? midAmp * 0.25 : 0);
      setMorph(a, 'browOuterUpRight', isSpeaking ? midAmp * 0.25 : 0);
      setMorph(a, 'eyeWideLeft', isScared ? 0.58 : 0);
      setMorph(a, 'eyeWideRight', isScared ? 0.58 : 0);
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
    const hands: { pos: THREE.Vector3 | null; vel: THREE.Vector3 | null; idx: number; prop: PhysicsProp | null }[] = [
      { pos: leftPos, vel: leftVel, idx: 0, prop: heldProps[0] ?? null },
      { pos: rightPos, vel: rightVel, idx: 1, prop: heldProps[1] ?? null },
    ];

    for (const a of actors) {
      if (!a.bones.head) continue;
      a.bones.head.getWorldPosition(tmpHeadPos);

      for (const h of hands) {
        if (!h.pos) continue;
        const distHead = h.pos.distanceTo(tmpHeadPos);

        // High-five invitation when player raises open hand near Zhenya or Yaroslav!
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

        // High-five contact check with character's RightHand!
        if (a.bones.rightHand && a.highFiveCooldown <= 0 && !h.prop) {
          a.bones.rightHand.getWorldPosition(tmpHandPos);
          if (h.pos.distanceTo(tmpHandPos) < 0.25 && (a.reactionPose === 'high_five' || h.pos.y > 1.25)) {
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

        // Give held prop straight into character's hands!
        if (h.prop && !a.heldProp && a.bones.rightHand && a.touchCooldown <= 0) {
          const k = h.prop.kind;
          if (k === 'flashlight' || k === 'water_bottle' || k === 'battery' || k === 'flare') {
            a.bones.rightHand.getWorldPosition(tmpHandPos);
            if (h.pos.distanceTo(tmpHandPos) < 0.44) {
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

        // Poke / wave right in front of face
        if (distHead < 0.28) {
          a.touchCooldown = 2.5;
          triggerReaction(a.id, 'flinch', 1.8, a.id === 'viktor' ? 'angry' : 'surprised');
          speakClip(a.id, 'touch_face', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
          onEvent({ character: a.id, kind: 'face', handIndex: h.idx });
          continue;
        }

        // Shoulder tap!
        for (const sBone of [a.bones.leftShoulder, a.bones.rightShoulder]) {
          if (!sBone) continue;
          sBone.getWorldPosition(tmpVec);
          if (h.pos.distanceTo(tmpVec) < 0.26) {
            a.touchCooldown = 2.5;
            triggerReaction(a.id, 'flinch', 1.4, a.id === 'viktor' ? 'angry' : 'surprised');
            speakClip(a.id, 'touch_shoulder', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
            onEvent({ character: a.id, kind: 'shoulder', handIndex: h.idx });
            break;
          }
        }
        if (a.touchCooldown > 0) continue;

        // Push on torso (Spine2) with momentum
        if (a.bones.spine2 && (h.vel?.length() ?? 0) > 1.2) {
          a.bones.spine2.getWorldPosition(tmpVec);
          if (h.pos.distanceTo(tmpVec) < 0.36) {
            a.touchCooldown = 2.8;
            const awayX = a.position.x - h.pos.x;
            const awayZ = a.position.z - h.pos.z;
            const len = Math.hypot(awayX, awayZ) || 1;
            stepSafeXZ(a, (awayX / len) * 0.55, (awayZ / len) * 0.55);
            triggerReaction(a.id, 'stagger_back', 1.5, 'angry');
            speakClip(a.id, 'push_stagger', undefined, 'angry', 'reaction');
            onEvent({ character: a.id, kind: 'push', handIndex: h.idx });
          }
        }
      }
    }
  };

  const checkFlashlightOnFaces = (lightOrigin: THREE.Vector3, lightDir: THREE.Vector3) => {
    for (const a of actors) {
      if (!a.bones.head) continue;
      a.bones.head.getWorldPosition(tmpHeadPos);
      tmpVec.copy(tmpHeadPos).sub(lightOrigin);
      const dist = tmpVec.length();
      if (dist < 9.5 && dist > 0.3 && tmpVec.normalize().dot(lightDir) > 0.9) {
        a.blindedTimer = 1.6;
        if (a.prankCooldown <= 0) {
          a.prankCooldown = 5.5;
          speakClip(a.id, 'blinded_light', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
        }
      }
    }
  };

  const notifyExtinguisherSpray = (origin: THREE.Vector3, dir: THREE.Vector3) => {
    for (const a of actors) {
      tmpVec.copy(a.position).add(new THREE.Vector3(0, 1.3, 0)).sub(origin);
      const dist = tmpVec.length();
      if (dist < 5.5 && tmpVec.normalize().dot(dir) > 0.8) {
        if (a.prankCooldown <= 0) {
          a.prankCooldown = 5.0;
          triggerReaction(a.id, 'cough_foam', 2.6, 'angry');
          stepSafeXZ(a, dir.z * 0.65, -dir.x * 0.65);
          speakClip(a.id, 'foam_cough', undefined, 'angry', 'reaction');
        }
      }
    }
  };

  const notifyClothNearHead = (clothPos: THREE.Vector3) => {
    for (const a of actors) {
      if (!a.bones.head || a.prankCooldown > 0) continue;
      a.bones.head.getWorldPosition(tmpHeadPos);
      if (clothPos.distanceTo(tmpHeadPos) < 0.72) {
        a.prankCooldown = 5.5;
        a.isRagOnHead = true;
        triggerReaction(a.id, 'brush_rag', 2.2, a.id === 'viktor' ? 'angry' : 'surprised');
        speakClip(a.id, 'rag_hit', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
      }
    }
  };

  return {
    group,
    isLoaded: () => loadedCount >= 3,
    getActorPosition: (id) => getActor(id).position.clone(),
    getNearestOrGazed: (playerPos, lookDir) => {
      let best: CharacterId = 'zhenya';
      let bestScore = -999;
      const toNpc = new THREE.Vector3();
      for (const a of actors) {
        toNpc.copy(a.position).sub(playerPos);
        const dist = Math.max(0.5, toNpc.length());
        toNpc.normalize();
        const dot = toNpc.dot(lookDir);
        const score = dot * 2.2 - dist * 0.16;
        if (score > bestScore) {
          bestScore = score;
          best = a.id;
        }
      }
      return best;
    },
    setStatusTag,
    speakClip,
    speakAudioBase64,
    commandAction,
    navigateTo,
    triggerReaction,
    clearSpeech: () => director.clear(),
    notifyGlassBreak: () => {
      const pick: CharacterId = Math.random() < 0.45 ? 'viktor' : Math.random() < 0.7 ? 'yaroslav' : 'zhenya';
      speakClip(pick, 'glass_break', undefined, pick === 'viktor' ? 'angry' : 'surprised', 'reaction');
    },
    notifyFlare: () => speakClip('zhenya', 'flare', undefined, 'happy', 'reaction'),
    notifyWaterSplash: (dropPos) => {
      for (const a of actors) {
        if (a.prankCooldown <= 0 && a.position.distanceTo(dropPos) < 1.25) {
          a.prankCooldown = 5.5;
          triggerReaction(a.id, 'dodge_splash', 2.0, a.id === 'viktor' ? 'angry' : 'surprised');
          speakClip(a.id, 'water_splash', undefined, a.id === 'viktor' ? 'angry' : 'surprised', 'reaction');
          break;
        }
      }
    },
    notifyExtinguisherSpray,
    notifyClothNearHead,
    notifyThrownProp: (prop) => {
      for (const a of actors) {
        if (a.touchCooldown <= 0 && a.position.distanceTo(prop.mesh.position) < 1.5) {
          a.touchCooldown = 3.0;
          const awayX = a.position.x - prop.mesh.position.x;
          const awayZ = a.position.z - prop.mesh.position.z;
          const len = Math.hypot(awayX, awayZ) || 1;
          stepSafeXZ(a, (awayX / len) * 0.65, (awayZ / len) * 0.65);
          triggerReaction(a.id, 'stagger_back', 1.4, 'surprised');
          speakClip(a.id, 'dodge', undefined, 'surprised', 'reaction');
          break;
        }
      }
    },
    notifyTimeEvent: (kind) => {
      if (kind === 'freeze' && !timeFreezeWarned) {
        timeFreezeWarned = true;
        speakClip('zhenya', 'freeze_laugh', undefined, 'happy', 'reaction');
      } else if (kind === 'resume_after_freeze' && wasFrozenTime > 1.8) {
        const pick: CharacterId = Math.random() < 0.5 ? 'yaroslav' : Math.random() < 0.78 ? 'zhenya' : 'viktor';
        triggerReaction(pick, 'flinch', 1.4, 'surprised');
        speakClip(pick, 'time_blip', undefined, 'surprised', 'reaction');
        wasFrozenTime = 0;
      } else if (kind === 'rewind' && !rewindWarned) {
        rewindWarned = true;
        speakClip('zhenya', 'rewind_wow', undefined, 'surprised', 'reaction');
      }
    },
    notifyUfoState: (state) => {
      if (state === 'appear') {
        speakClip('zhenya', 'ufo_appear', undefined, 'scared', 'story');
        commandAction('zhenya', 'point_at_ufo', null, 'scared');
        commandAction('yaroslav', 'point_at_ufo', null, 'scared');
      } else {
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
      director.clear();
      shadowGeo.dispose();
      shadowMat.dispose();
      for (const a of actors) a.statusTex.dispose();
    },
  };
}
