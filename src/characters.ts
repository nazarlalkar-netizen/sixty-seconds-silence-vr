import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterId, NpcAction, NpcEmotion } from './npcBrain';
import type { PhysicsProp, PhysicsWorldHandle } from './physics';
import type { TimeMode } from './types';

interface VoiceEntry {
  url: string;
  text: string;
}
type VoiceManifest = Record<CharacterId, Record<string, VoiceEntry>>;

export type NpcStatusTag = 'none' | 'listening' | 'thinking' | 'speaking';

interface CharacterBones {
  hips: THREE.Bone | null;
  spine: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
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
  bones: CharacterBones;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  morphs: MorphBinding[];
  audio: THREE.PositionalAudio;
  analyser: AnalyserNode;
  analyserData: Uint8Array<ArrayBuffer>;
  speakingClipEnd: number;
  statusSprite: THREE.Sprite;
  statusCanvas: HTMLCanvasElement;
  statusTex: THREE.CanvasTexture;
  statusTag: NpcStatusTag;
  position: THREE.Vector3;
  targetPos: THREE.Vector3;
  wanderTimer: number;
  idlePoseVariant: number;
  emotion: NpcEmotion;
  action: NpcAction;
  walkPhase: number;
  breathPhase: number;
  blinkTimer: number;
  blinkValue: number;
  heldProp: PhysicsProp | null;
  pendingPickupKind: string | null;
  dodgeCooldown: number;
  splashCooldown: number;
}

export interface CharactersSystemHandle {
  group: THREE.Group;
  isLoaded: () => boolean;
  getNearestOrGazed: (playerPos: THREE.Vector3, lookDir: THREE.Vector3) => CharacterId;
  setStatusTag: (id: CharacterId, tag: NpcStatusTag) => void;
  speakClip: (id: CharacterId, clipId: string, overrideText?: string, emotion?: NpcEmotion) => void;
  speakAudioBase64: (id: CharacterId, base64: string, text: string, emotion?: NpcEmotion) => void;
  commandAction: (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => void;
  notifyGlassBreak: () => void;
  notifyFlare: () => void;
  notifyWaterSplash: (dropPos: THREE.Vector3) => void;
  notifyThrownProp: (prop: PhysicsProp) => void;
  notifyTimeEvent: (kind: 'freeze' | 'rewind') => void;
  notifyUfoState: (state: 'appear' | 'scan') => void;
  update: (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoScanning: boolean,
  ) => void;
  dispose: () => void;
}

const CHAR_CONFIG: { id: CharacterId; name: string; height: number; pos: [number, number, number] }[] = [
  { id: 'zhenya', name: 'Женя', height: 1.67, pos: [-0.88, 0, -0.55] },
  { id: 'viktor', name: 'Віктор', height: 1.78, pos: [2.1, 0, -1.05] },
  { id: 'yaroslav', name: 'Ярослав', height: 1.76, pos: [0.48, 0, -4.2] },
];

// Meaningful rooftop inspection waypoints so characters ALWAYS live, patrol, check gear & chat!
const PATROL_WAYPOINTS: Record<CharacterId, [number, number][]> = {
  zhenya: [[-0.9, -0.55], [-2.5, -2.5], [1.6, -2.1], [3.6, 3.8], [-1.1, -5.8]],
  viktor: [[2.1, -1.05], [4.1, -3.5], [5.1, 4.9], [2.4, -5.2], [1.5, -0.4]],
  yaroslav: [[0.48, -4.2], [-1.1, -6.2], [-4.8, -5.8], [3.5, 3.9], [0.2, -10.5]],
};

function makeStatusSprite(heightMeters: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 76;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(0, heightMeters + 0.26, 0);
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
  physics: PhysicsWorldHandle,
  onSubtitle: (speaker: string, text: string, ttl?: number) => void,
): CharactersSystemHandle {
  const group = new THREE.Group();
  group.name = 'living_characters_root';

  const loader = new GLTFLoader();
  const audioLoader = new THREE.AudioLoader();
  let manifest: VoiceManifest | null = null;
  const decodedBuffers = new Map<string, AudioBuffer>();
  let loadedCount = 0;
  let banterTimer = 14;
  let timeFreezeWarned = false;
  let rewindWarned = false;

  const findBone = (root: THREE.Object3D, name: string): THREE.Bone | null => {
    let found: THREE.Bone | null = null;
    root.traverse((o) => {
      if (!found && o instanceof THREE.Bone && o.name === name) found = o;
    });
    return found;
  };

  const actors: CharacterActor[] = CHAR_CONFIG.map((cfg, idx) => {
    const root = new THREE.Group();
    root.name = `npc_${cfg.id}`;
    root.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    group.add(root);

    // NO artificial close-up PointLight! Characters honestly receive moonlight, rain reflections, flashlight, flare, lightning & UFO scan beam!
    const audio = new THREE.PositionalAudio(audioListener);
    audio.setRefDistance(2.4);
    audio.setMaxDistance(32);
    audio.setRolloffFactor(1.0);
    audio.position.set(0, cfg.height - 0.12, 0.08);
    root.add(audio);

    const ctx = audioListener.context;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    audio.getOutput().connect(analyser);

    const st = makeStatusSprite(cfg.height);
    root.add(st.sprite);

    return {
      id: cfg.id,
      displayName: cfg.name,
      heightMeters: cfg.height,
      root,
      bones: {
        hips: null, spine: null, spine1: null, spine2: null, neck: null, head: null,
        leftArm: null, leftForeArm: null, leftHand: null,
        rightArm: null, rightForeArm: null, rightHand: null,
        leftUpLeg: null, leftLeg: null, rightUpLeg: null, rightLeg: null,
      },
      restQuats: new Map(),
      morphs: [],
      audio,
      analyser,
      analyserData: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      speakingClipEnd: 0,
      statusSprite: st.sprite,
      statusCanvas: st.canvas,
      statusTex: st.tex,
      statusTag: 'none',
      position: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      targetPos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      wanderTimer: 2.5 + idx * 1.8,
      idlePoseVariant: idx,
      emotion: 'neutral',
      action: 'idle',
      walkPhase: idx * 2.1,
      breathPhase: idx * 1.7,
      blinkTimer: 1.5 + idx * 0.9,
      blinkValue: 0,
      heldProp: null,
      pendingPickupKind: null,
      dodgeCooldown: 0,
      splashCooldown: 0,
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
    .then((m: VoiceManifest | null) => { manifest = m; })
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

        // Grounded dark night PBR material tuning: ZERO emissive mannequins!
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
                  // Slightly dampen overly bright white tees for realistic wet night lighting!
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
          if (bone) actor.restQuats.set(bone, bone.quaternion.clone());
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
        };
        relaxArm(b.leftArm, 0.16, -0.98, 0.08);
        relaxArm(b.rightArm, -0.16, -0.98, 0.08);
        loadedCount++;
      },
      undefined,
      (err) => console.warn(`Failed to load ./models/${actor.id}.glb`, err),
    );
  }

  const playBuffer = (actor: CharacterActor, buffer: AudioBuffer, text: string, emotion?: NpcEmotion) => {
    if (emotion) actor.emotion = emotion;
    setStatusTag(actor.id, 'speaking');
    onSubtitle(actor.displayName, text, Math.max(4.5, buffer.duration + 1.2));
    try {
      if (actor.audio.isPlaying) actor.audio.stop();
      actor.audio.setBuffer(buffer);
      actor.audio.play();
      actor.speakingClipEnd = performance.now() + buffer.duration * 1000;
    } catch {
      actor.speakingClipEnd = performance.now() + 2600;
    }
  };

  const speakClip = (id: CharacterId, clipId: string, overrideText?: string, emotion?: NpcEmotion) => {
    const actor = getActor(id);
    const entry = manifest?.[id]?.[clipId];
    const text = overrideText ?? entry?.text ?? '';
    if (!entry) {
      if (text) onSubtitle(actor.displayName, text, 4.5);
      return;
    }
    const normalizedUrl = entry.url.replace(/^\//, './');
    const cached = decodedBuffers.get(normalizedUrl);
    if (cached) {
      playBuffer(actor, cached, text, emotion);
      return;
    }
    audioLoader.load(normalizedUrl, (buf) => {
      decodedBuffers.set(normalizedUrl, buf);
      playBuffer(actor, buf, text, emotion);
    });
  };

  const speakAudioBase64 = (id: CharacterId, base64: string, text: string, emotion?: NpcEmotion) => {
    const actor = getActor(id);
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      void audioListener.context.decodeAudioData(bytes.buffer.slice(0), (buf) => {
        playBuffer(actor, buf, text, emotion);
      });
    } catch {
      onSubtitle(actor.displayName, text, 4.5);
    }
  };

  const commandAction = (id: CharacterId, action: NpcAction, targetObject?: string | null, emotion?: NpcEmotion) => {
    const a = getActor(id);
    a.action = action;
    if (emotion) a.emotion = emotion;
    a.pendingPickupKind = null;
    a.wanderTimer = 14;

    if (action === 'hide_in_booth') {
      a.targetPos.set(id === 'zhenya' ? 4.2 : id === 'viktor' ? 5.2 : 3.6, 0, id === 'viktor' ? 5.4 : 4.1);
    } else if (action === 'go_to_bridge') {
      a.targetPos.set(0, 0, -12.5);
    } else if (action === 'go_to_helipad') {
      a.targetPos.set(id === 'yaroslav' ? -2.2 : 0.8, 0, -24.5);
    } else if (action === 'pick_up_nearest_item' || action === 'bring_item_to_player' || action === 'throw_item_at_alien') {
      a.pendingPickupKind = targetObject ?? (action === 'throw_item_at_alien' ? 'flare' : 'flashlight');
    } else if (action === 'use_flashlight') {
      a.pendingPickupKind = 'flashlight';
    } else if (action === 'argue_with_viktor' && id !== 'viktor') {
      a.targetPos.copy(getActor('viktor').position).add(new THREE.Vector3(-0.9, 0, 0.3));
    }
  };

  const setMorph = (actor: CharacterActor, name: string, value: number) => {
    for (const m of actor.morphs) {
      const idx = m.dict[name];
      if (idx !== undefined) {
        m.influences[idx] = THREE.MathUtils.lerp(m.influences[idx], value, 0.38);
      }
    }
  };

  const applyRotOffset = (actor: CharacterActor, bone: THREE.Bone | null, rx: number, ry: number, rz: number) => {
    if (!bone) return;
    const rest = actor.restQuats.get(bone);
    if (!rest) return;
    bone.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)));
  };

  const tmpVec = new THREE.Vector3();
  const tmpParentQ = new THREE.Quaternion();
  const tmpCurQ = new THREE.Quaternion();
  const tmpCurDir = new THREE.Vector3();
  const tmpDesDir = new THREE.Vector3();
  const tmpDeltaQ = new THREE.Quaternion();
  const boneUp = new THREE.Vector3(0, 1, 0);

  const aimBoneLocal = (actor: CharacterActor, bone: THREE.Bone | null, dx: number, dy: number, dz: number) => {
    if (!bone || !bone.parent) return;
    const rest = actor.restQuats.get(bone);
    if (!rest) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(tmpParentQ);
    tmpCurQ.copy(tmpParentQ).multiply(rest);
    tmpCurDir.copy(boneUp).applyQuaternion(tmpCurQ).normalize();
    tmpDesDir.set(dx, dy, dz).applyQuaternion(actor.root.quaternion).normalize();
    tmpDeltaQ.setFromUnitVectors(tmpCurDir, tmpDesDir);
    bone.quaternion.copy(tmpParentQ.invert().multiply(tmpDeltaQ.multiply(tmpCurQ)));
    bone.updateMatrixWorld(true);
  };

  const update = (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoScanning: boolean,
  ) => {
    const dt = timeMode === 'frozen' ? 0 : Math.min(delta, 0.05);

    if (ufoScanning && timeMode === 'running') {
      for (const a of actors) {
        if (a.action === 'idle' || a.action === 'follow_player') {
          commandAction(a.id, 'hide_in_booth', null, 'scared');
        }
      }
    }

    if (timeMode === 'running') {
      banterTimer -= dt;
      if (banterTimer <= 0 && loadedCount >= 3) {
        banterTimer = 22 + Math.random() * 14;
        const r = Math.random();
        if (r < 0.34) speakClip('yaroslav', 'car_worry', undefined, 'scared');
        else if (r < 0.68) speakClip('zhenya', 'argue_viktor', undefined, 'warm');
        else speakClip('viktor', 'equipment', undefined, 'angry');
      }
    }

    for (const a of actors) {
      if (a.dodgeCooldown > 0) a.dodgeCooldown -= delta;
      if (a.splashCooldown > 0) a.splashCooldown -= delta;

      // Clear speaking badge once audio completes
      if (a.statusTag === 'speaking' && !a.audio.isPlaying && performance.now() > a.speakingClipEnd) {
        setStatusTag(a.id, 'none');
      }

      if (dt > 0) {
        a.breathPhase += dt * 2.05;
        a.blinkTimer -= dt;
        if (a.blinkTimer <= 0) {
          a.blinkTimer = 2.1 + Math.random() * 3.0;
          a.blinkValue = 1.0;
        }
        a.blinkValue = Math.max(0, a.blinkValue - dt * 7.8);

        // Autonomous life! Characters NEVER stand frozen in idle — they patrol, inspect gear, peek over parapet, visit shack!
        a.wanderTimer -= dt;
        if (a.action === 'idle' && a.wanderTimer <= 0 && !a.heldProp) {
          const pts = PATROL_WAYPOINTS[a.id];
          const pick = pts[Math.floor(Math.random() * pts.length)];
          a.targetPos.set(pick[0], 0, pick[1]);
          a.wanderTimer = 6.5 + Math.random() * 5.5;
          a.idlePoseVariant = (a.idlePoseVariant + 1) % 3;
        }

        if (a.action === 'follow_player' || a.action === 'come_to_player') {
          a.targetPos.set(playerPos.x + (a.id === 'zhenya' ? -1.1 : a.id === 'viktor' ? 1.3 : 0.4), 0, playerPos.z - 1.3);
        }

        if (a.pendingPickupKind && !a.heldProp) {
          const targetProp =
            physics.props.find((p) => !p.broken && p.kind === a.pendingPickupKind) ??
            physics.findNearestProp(a.position, 9);
          if (targetProp) {
            const distToItem = a.position.distanceTo(targetProp.mesh.position);
            if (distToItem > 0.95) {
              a.targetPos.set(targetProp.mesh.position.x, 0, targetProp.mesh.position.z);
            } else {
              a.heldProp = targetProp;
              physics.grabProp(targetProp, `npc_${a.id}`);
              if (targetProp.kind === 'flashlight') physics.setPropGadgetActive(targetProp, true);
              if (a.action === 'throw_item_at_alien') {
                physics.releaseProp(targetProp, new THREE.Vector3(0, 3.4, -10.5));
                if (targetProp.kind === 'flare') physics.setPropGadgetActive(targetProp, true);
                a.heldProp = null;
                a.pendingPickupKind = null;
                a.action = 'idle';
              } else {
                a.pendingPickupKind = null;
                if (a.action === 'bring_item_to_player') {
                  a.targetPos.copy(playerPos).add(new THREE.Vector3(0, 0, -1.0));
                }
              }
            }
          }
        }

        const dx = a.targetPos.x - a.position.x;
        const dz = a.targetPos.z - a.position.z;
        const dist = Math.hypot(dx, dz);
        const moving = dist > 0.35 && a.action !== 'cover_head';
        if (moving) {
          const speed = a.action === 'hide_in_booth' ? 2.55 : 1.38;
          a.position.x += (dx / dist) * speed * dt;
          a.position.z += (dz / dist) * speed * dt;
          a.walkPhase += dt * (speed * 4.5);
          const targetYaw = Math.atan2(dx, dz);
          a.root.rotation.y = THREE.MathUtils.lerp(a.root.rotation.y, targetYaw, 0.14);
        } else {
          const look = a.action === 'point_at_ufo' ? ufoPos : playerPos;
          const targetYaw = Math.atan2(look.x - a.position.x, look.z - a.position.z);
          a.root.rotation.y = THREE.MathUtils.lerp(a.root.rotation.y, targetYaw, 0.08);
          if (a.heldProp && a.action === 'bring_item_to_player' && a.position.distanceTo(playerPos) < 1.8) {
            physics.releaseProp(a.heldProp, new THREE.Vector3(0, 0.2, 0));
            a.heldProp = null;
            a.action = 'idle';
          }
        }
        a.root.position.copy(a.position);

        if (a.heldProp && a.bones.rightHand) {
          a.bones.rightHand.getWorldPosition(tmpVec);
          physics.moveGrabbedProp(a.heldProp, tmpVec);
        }

        // Real-time multi-band ARKit Lip-Sync (low=jaw, mid=funnel/pucker, high=stretch/upper lip)!
        let lowAmp = 0;
        let midAmp = 0;
        let highAmp = 0;
        const isSpeaking = a.audio.isPlaying || performance.now() < a.speakingClipEnd;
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

        // Full-body breathing, hip weight shift, walk cycle & talking hand gestures!
        const weightShift = moving ? 0 : Math.sin(elapsed * 0.8 + a.breathPhase * 0.4) * 0.04;
        const breath = Math.sin(a.breathPhase) * 0.025;
        applyRotOffset(a, a.bones.hips, 0, weightShift * 1.4, weightShift);
        applyRotOffset(a, a.bones.spine1, breath, -weightShift, 0);

        const swing = moving ? Math.sin(a.walkPhase) * 0.46 : 0;
        applyRotOffset(a, a.bones.leftUpLeg, swing, 0, weightShift * 0.5);
        applyRotOffset(a, a.bones.rightUpLeg, -swing, 0, -weightShift * 0.5);
        applyRotOffset(a, a.bones.leftLeg, swing < 0 ? Math.abs(swing) * 0.62 : 0.04, 0, 0);
        applyRotOffset(a, a.bones.rightLeg, -swing < 0 ? Math.abs(swing) * 0.62 : 0.04, 0, 0);

        if (a.action === 'point_at_ufo') {
          aimBoneLocal(a, a.bones.rightArm, -0.14, 0.62, 0.77);
          aimBoneLocal(a, a.bones.rightForeArm, -0.08, 0.74, 0.66);
          aimBoneLocal(a, a.bones.leftArm, 0.18, -0.96, 0.12);
          aimBoneLocal(a, a.bones.leftForeArm, 0.06, -0.88, 0.44);
        } else if (a.action === 'cover_head') {
          applyRotOffset(a, a.bones.spine, 0.35, 0, 0);
          aimBoneLocal(a, a.bones.leftArm, 0.46, 0.34, 0.82);
          aimBoneLocal(a, a.bones.leftForeArm, -0.58, 0.68, 0.42);
          aimBoneLocal(a, a.bones.rightArm, -0.46, 0.34, 0.82);
          aimBoneLocal(a, a.bones.rightForeArm, 0.58, 0.68, 0.42);
        } else if (a.heldProp) {
          aimBoneLocal(a, a.bones.rightArm, -0.16, -0.56, 0.81);
          aimBoneLocal(a, a.bones.rightForeArm, 0.08, 0.08, 0.99);
          aimBoneLocal(a, a.bones.leftArm, 0.18, -0.96, 0.1);
          aimBoneLocal(a, a.bones.leftForeArm, 0.06, -0.86, 0.46);
        } else if (isSpeaking) {
          // Natural bent-elbow conversational gestures synced to live voice syllables!
          const g = Math.sin(elapsed * 4.4 + a.breathPhase) * 0.22 + lowAmp * 0.28;
          aimBoneLocal(a, a.bones.rightArm, -0.24, -0.82, 0.52 + g * 0.2);
          aimBoneLocal(a, a.bones.rightForeArm, 0.16, -0.18 + g * 0.55, 0.94);
          aimBoneLocal(a, a.bones.leftArm, 0.22, -0.88, 0.38 - g * 0.12);
          aimBoneLocal(a, a.bones.leftForeArm, -0.14, -0.32 - g * 0.35, 0.9);
        } else if (!moving && a.idlePoseVariant === 1) {
          // Relaxed crossed-arms / watchful stance variation
          aimBoneLocal(a, a.bones.leftArm, 0.28, -0.82, 0.48);
          aimBoneLocal(a, a.bones.leftForeArm, -0.84, -0.05, 0.52);
          aimBoneLocal(a, a.bones.rightArm, -0.28, -0.82, 0.48);
          aimBoneLocal(a, a.bones.rightForeArm, 0.84, 0.04, 0.52);
        } else {
          const lSw = moving ? -swing * 0.52 : breath * 0.5;
          const rSw = moving ? swing * 0.52 : -breath * 0.5;
          aimBoneLocal(a, a.bones.leftArm, 0.16, -0.96, 0.1 + lSw);
          aimBoneLocal(a, a.bones.leftForeArm, 0.05, -0.84, 0.44 + Math.max(0, lSw) * 0.55);
          aimBoneLocal(a, a.bones.rightArm, -0.16, -0.96, 0.1 + rSw);
          aimBoneLocal(a, a.bones.rightForeArm, -0.05, -0.84, 0.44 + Math.max(0, rSw) * 0.55);
        }

        const headPitch = a.action === 'point_at_ufo' ? -0.42 : isSpeaking ? -lowAmp * 0.1 : Math.sin(elapsed * 0.7 + a.breathPhase) * 0.08;
        const headYaw = moving ? 0 : Math.sin(elapsed * 0.45 + a.id.length) * 0.14;
        applyRotOffset(a, a.bones.head, headPitch, headYaw, 0);

        // Bind exact ARKit morph targets present in AvatarHead/Eyelashes/TeethLower
        setMorph(a, 'eyeBlinkLeft', a.blinkValue);
        setMorph(a, 'eyeBlinkRight', a.blinkValue);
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
        const isAngry = a.emotion === 'angry' || a.emotion === 'suspicious';
        setMorph(a, 'mouthSmileLeft', isWarm ? 0.52 : 0);
        setMorph(a, 'mouthSmileRight', isWarm ? 0.52 : 0);
        setMorph(a, 'browInnerUp', isScared ? 0.76 : isSpeaking ? lowAmp * 0.35 : 0);
        setMorph(a, 'browOuterUpLeft', isSpeaking ? midAmp * 0.25 : 0);
        setMorph(a, 'browOuterUpRight', isSpeaking ? midAmp * 0.25 : 0);
        setMorph(a, 'eyeWideLeft', isScared ? 0.55 : 0);
        setMorph(a, 'eyeWideRight', isScared ? 0.55 : 0);
        setMorph(a, 'browDownLeft', isAngry ? 0.72 : 0);
        setMorph(a, 'browDownRight', isAngry ? 0.72 : 0);
        setMorph(a, 'mouthFrownLeft', isAngry ? 0.45 : 0);
        setMorph(a, 'mouthFrownRight', isAngry ? 0.45 : 0);
      }
    }
  };

  return {
    group,
    isLoaded: () => loadedCount >= 3,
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
        if (score > bestScore) { bestScore = score; best = a.id; }
      }
      return best;
    },
    setStatusTag,
    speakClip,
    speakAudioBase64,
    commandAction,
    notifyGlassBreak: () => {
      const pick: CharacterId = Math.random() < 0.45 ? 'viktor' : Math.random() < 0.7 ? 'yaroslav' : 'zhenya';
      speakClip(pick, 'glass_break', undefined, pick === 'viktor' ? 'angry' : 'surprised');
    },
    notifyFlare: () => speakClip('zhenya', 'flare', undefined, 'happy'),
    notifyWaterSplash: (dropPos) => {
      for (const a of actors) {
        if (a.splashCooldown <= 0 && a.position.distanceTo(dropPos) < 1.1) {
          a.splashCooldown = 9;
          speakClip(a.id, 'water_splash', undefined, a.id === 'viktor' ? 'angry' : 'surprised');
          break;
        }
      }
    },
    notifyThrownProp: (prop) => {
      for (const a of actors) {
        if (a.dodgeCooldown <= 0 && a.position.distanceTo(prop.mesh.position) < 1.55) {
          a.dodgeCooldown = 7;
          a.position.x += a.position.x >= prop.mesh.position.x ? 0.55 : -0.55;
          speakClip(a.id, 'dodge', undefined, 'surprised');
          break;
        }
      }
    },
    notifyTimeEvent: (kind) => {
      if (kind === 'freeze' && !timeFreezeWarned) { timeFreezeWarned = true; speakClip('zhenya', 'freeze_laugh', undefined, 'happy'); }
      else if (kind === 'rewind' && !rewindWarned) { rewindWarned = true; speakClip('zhenya', 'rewind_wow', undefined, 'surprised'); }
    },
    notifyUfoState: (state) => {
      if (state === 'appear') {
        speakClip('zhenya', 'ufo_appear', undefined, 'scared');
        commandAction('zhenya', 'point_at_ufo', null, 'scared');
        commandAction('yaroslav', 'point_at_ufo', null, 'scared');
      } else {
        speakClip('viktor', 'ufo_scan', undefined, 'scared');
        commandAction('zhenya', 'hide_in_booth', null, 'scared');
        commandAction('viktor', 'hide_in_booth', null, 'scared');
        commandAction('yaroslav', 'hide_in_booth', null, 'scared');
      }
    },
    update,
    dispose: () => {
      for (const a of actors) a.statusTex.dispose();
    },
  };
}
