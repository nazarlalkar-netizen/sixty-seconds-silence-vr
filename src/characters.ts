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

interface CharacterBones {
  hips: THREE.Bone | null;
  spine: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
  leftEye: THREE.Bone | null;
  rightEye: THREE.Bone | null;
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
  modelRoot: THREE.Group | null;
  bones: CharacterBones;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  morphs: MorphBinding[];
  faceLight: THREE.PointLight;
  audio: THREE.PositionalAudio;
  analyser: AnalyserNode;
  analyserData: Uint8Array<ArrayBuffer>;
  speakingClipEnd: number;
  position: THREE.Vector3;
  homePos: THREE.Vector3;
  targetPos: THREE.Vector3;
  emotion: NpcEmotion;
  action: NpcAction;
  actionTimer: number;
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
  { id: 'zhenya', name: 'Женя', height: 1.67, pos: [-0.82, 0, -0.45] },
  { id: 'viktor', name: 'Віктор', height: 1.78, pos: [1.95, 0, -0.9] },
  { id: 'yaroslav', name: 'Ярослав', height: 1.76, pos: [0.45, 0, -4.1] },
];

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

    // Subtle soft night rim-fill near character face so ARKit expressions stay readable in rain/dark
    const faceLight = new THREE.PointLight('#b8cde0', 1.45, 3.6, 2.0);
    faceLight.position.set(0, cfg.height - 0.1, 0.72);
    root.add(faceLight);

    // Spatial 3D voice anchored straight to head height!
    const audio = new THREE.PositionalAudio(audioListener);
    audio.setRefDistance(2.2);
    audio.setMaxDistance(28);
    audio.setRolloffFactor(1.1);
    audio.position.set(0, cfg.height - 0.12, 0.08);
    root.add(audio);

    const ctx = audioListener.context;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    audio.getOutput().connect(analyser);

    return {
      id: cfg.id,
      displayName: cfg.name,
      heightMeters: cfg.height,
      root,
      modelRoot: null,
      bones: {
        hips: null, spine: null, spine1: null, spine2: null, neck: null, head: null,
        leftEye: null, rightEye: null, leftArm: null, leftForeArm: null, leftHand: null,
        rightArm: null, rightForeArm: null, rightHand: null,
        leftUpLeg: null, leftLeg: null, rightUpLeg: null, rightLeg: null,
      },
      restQuats: new Map(),
      morphs: [],
      faceLight,
      audio,
      analyser,
      analyserData: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      speakingClipEnd: 0,
      position: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      homePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      targetPos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      emotion: 'neutral',
      action: 'idle',
      actionTimer: 0,
      walkPhase: idx * 2.1,
      breathPhase: idx * 1.7,
      blinkTimer: 1.8 + idx * 0.9,
      blinkValue: 0,
      heldProp: null,
      pendingPickupKind: null,
      dodgeCooldown: 0,
      splashCooldown: 0,
    };
  });

  const getActor = (id: CharacterId) => actors.find((a) => a.id === id) ?? actors[0];

  // Load manifest JSON
  fetch('/audio/voice/manifest.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((m: VoiceManifest | null) => {
      manifest = m;
    })
    .catch(() => undefined);

  // Load all 3 GLB models with exact real-world heights and ARKit morph bindings!
  for (const actor of actors) {
    loader.load(
      `/models/${actor.id}.glb`,
      (gltf) => {
        const model = gltf.scene;
        // Measure bounding box to scale precisely to real height and ground feet at y = 0
        const box = new THREE.Box3().setFromObject(model);
        const curH = Math.max(0.1, box.max.y - box.min.y);
        const scale = actor.heightMeters / curH;
        model.scale.setScalar(scale);

        const scaledBox = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBox.min.y;

        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
          if (obj instanceof THREE.SkinnedMesh && obj.morphTargetDictionary && obj.morphTargetInfluences) {
            actor.morphs.push({
              mesh: obj,
              dict: obj.morphTargetDictionary,
              influences: obj.morphTargetInfluences,
            });
          }
        });

        const b = actor.bones;
        b.hips = findBone(model, 'Hips');
        b.spine = findBone(model, 'Spine');
        b.spine1 = findBone(model, 'Spine1');
        b.spine2 = findBone(model, 'Spine2');
        b.neck = findBone(model, 'Neck');
        b.head = findBone(model, 'Head');
        b.leftEye = findBone(model, 'LeftEye');
        b.rightEye = findBone(model, 'RightEye');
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

        // Store rest quaternions for additive procedural rotations
        Object.values(b).forEach((bone) => {
          if (bone) actor.restQuats.set(bone, bone.quaternion.clone());
        });

        // Immediately drop arms down naturally from T-pose (even before time starts!)
        actor.root.add(model);
        actor.modelRoot = model;
        actor.root.updateMatrixWorld(true);
        const relaxArm = (arm: THREE.Bone | null, targetDirX: number, targetDirY: number, targetDirZ: number) => {
          if (!arm || !arm.parent) return;
          const rest = actor.restQuats.get(arm);
          if (!rest) return;
          const pWorldQ = new THREE.Quaternion();
          arm.parent.getWorldQuaternion(pWorldQ);
          const curWorldQ = pWorldQ.clone().multiply(rest);
          const curDir = new THREE.Vector3(0, 1, 0).applyQuaternion(curWorldQ).normalize();
          const desDir = new THREE.Vector3(targetDirX, targetDirY, targetDirZ).applyQuaternion(actor.root.quaternion).normalize();
          const deltaQ = new THREE.Quaternion().setFromUnitVectors(curDir, desDir);
          const newWorldQ = deltaQ.multiply(curWorldQ);
          arm.quaternion.copy(pWorldQ.invert().multiply(newWorldQ));
          // Save relaxed pose as baseline rest quaternion!
          actor.restQuats.set(arm, arm.quaternion.clone());
        };
        relaxArm(b.leftArm, 0.16, -0.98, 0.06);
        relaxArm(b.rightArm, -0.16, -0.98, 0.06);
        loadedCount++;
      },
      undefined,
      (err) => {
        console.warn(`Failed to load /models/${actor.id}.glb`, err);
      },
    );
  }

  const playBuffer = (actor: CharacterActor, buffer: AudioBuffer, text: string, emotion?: NpcEmotion) => {
    if (emotion) actor.emotion = emotion;
    onSubtitle(actor.displayName, text, Math.max(4.5, buffer.duration + 1.2));
    try {
      if (actor.audio.isPlaying) actor.audio.stop();
      actor.audio.setBuffer(buffer);
      actor.audio.play();
      actor.speakingClipEnd = performance.now() + buffer.duration * 1000;
    } catch {
      actor.speakingClipEnd = performance.now() + 2500;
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
    const cached = decodedBuffers.get(entry.url);
    if (cached) {
      playBuffer(actor, cached, text, emotion);
      return;
    }
    audioLoader.load(entry.url, (buf) => {
      decodedBuffers.set(entry.url, buf);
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
    a.actionTimer = 10;
    if (emotion) a.emotion = emotion;
    a.pendingPickupKind = null;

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
        m.influences[idx] = THREE.MathUtils.lerp(m.influences[idx], value, 0.32);
      }
    }
  };

  const applyRotOffset = (actor: CharacterActor, bone: THREE.Bone | null, rx: number, ry: number, rz: number) => {
    if (!bone) return;
    const rest = actor.restQuats.get(bone);
    if (!rest) return;
    const off = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    bone.quaternion.copy(rest).multiply(off);
  };

  const tmpVec = new THREE.Vector3();

  const update = (
    elapsed: number,
    delta: number,
    timeMode: TimeMode,
    playerPos: THREE.Vector3,
    ufoPos: THREE.Vector3,
    ufoScanning: boolean,
  ) => {
    const dt = timeMode === 'frozen' ? 0 : Math.min(delta, 0.05);

    // Autonomous reaction to active UFO scan beam: run into shack!
    if (ufoScanning && timeMode === 'running') {
      for (const a of actors) {
        if (a.action === 'idle' || a.action === 'follow_player') {
          commandAction(a.id, 'hide_in_booth', null, 'scared');
        }
      }
    }

    // Occasional lively Ukrainian banter between characters while idle
    if (timeMode === 'running') {
      banterTimer -= dt;
      if (banterTimer <= 0 && loadedCount >= 3) {
        banterTimer = 24 + Math.random() * 14;
        const r = Math.random();
        if (r < 0.35) speakClip('yaroslav', 'car_worry', undefined, 'scared');
        else if (r < 0.7) speakClip('zhenya', 'argue_viktor', undefined, 'warm');
        else speakClip('viktor', 'equipment', undefined, 'angry');
      }
    }

    for (const a of actors) {
      if (a.dodgeCooldown > 0) a.dodgeCooldown -= delta;
      if (a.splashCooldown > 0) a.splashCooldown -= delta;

      if (dt > 0) {
        a.breathPhase += dt * 1.9;
        a.blinkTimer -= dt;
        if (a.blinkTimer <= 0) {
          a.blinkTimer = 2.4 + Math.random() * 3.2;
          a.blinkValue = 1.0;
        }
        a.blinkValue = Math.max(0, a.blinkValue - dt * 7.5);

        if (a.action === 'follow_player' || a.action === 'come_to_player') {
          a.targetPos.set(playerPos.x + (a.id === 'zhenya' ? -1.1 : a.id === 'viktor' ? 1.3 : 0.4), 0, playerPos.z - 1.3);
        }

        // Physical pickup / bring item logic
        if (a.pendingPickupKind && !a.heldProp) {
          const targetProp =
            physics.props.find((p) => !p.broken && p.kind === a.pendingPickupKind) ??
            physics.findNearestProp(a.position, 8);
          if (targetProp) {
            const distToItem = a.position.distanceTo(targetProp.mesh.position);
            if (distToItem > 0.95) {
              a.targetPos.set(targetProp.mesh.position.x, 0, targetProp.mesh.position.z);
            } else {
              a.heldProp = targetProp;
              physics.grabProp(targetProp, `npc_${a.id}`);
              if (targetProp.kind === 'flashlight') physics.setPropGadgetActive(targetProp, true);
              if (a.action === 'throw_item_at_alien') {
                physics.releaseProp(targetProp, new THREE.Vector3(0, 3.2, -9.5));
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

        // Walk smoothly toward targetPos
        const dx = a.targetPos.x - a.position.x;
        const dz = a.targetPos.z - a.position.z;
        const dist = Math.hypot(dx, dz);
        const moving = dist > 0.35 && a.action !== 'cover_head';
        if (moving) {
          const speed = a.action === 'hide_in_booth' ? 2.4 : 1.45;
          a.position.x += (dx / dist) * speed * dt;
          a.position.z += (dz / dist) * speed * dt;
          a.walkPhase += dt * (speed * 4.2);
          const targetYaw = Math.atan2(dx, dz);
          a.root.rotation.y = THREE.MathUtils.lerp(a.root.rotation.y, targetYaw, 0.14);
        } else {
          // Turn naturally to face player (or UFO if pointing!)
          const look = a.action === 'point_at_ufo' ? ufoPos : playerPos;
          const targetYaw = Math.atan2(look.x - a.position.x, look.z - a.position.z);
          a.root.rotation.y = THREE.MathUtils.lerp(a.root.rotation.y, targetYaw, 0.08);

          // Deliver carried item to player when close
          if (a.heldProp && a.action === 'bring_item_to_player' && a.position.distanceTo(playerPos) < 1.8) {
            physics.releaseProp(a.heldProp, new THREE.Vector3(0, 0.2, 0));
            a.heldProp = null;
            a.action = 'idle';
          }
        }
        a.root.position.copy(a.position);

        // Attach held physics object to RightHand bone!
        if (a.heldProp && a.bones.rightHand) {
          a.bones.rightHand.getWorldPosition(tmpVec);
          physics.moveGrabbedProp(a.heldProp, tmpVec);
        }

        // Skeletal procedural animation on 73-joint Avaturn/Mixamo rig
        const breath = Math.sin(a.breathPhase) * 0.025;
        applyRotOffset(a, a.bones.spine1, breath, 0, 0);

        const swing = moving ? Math.sin(a.walkPhase) * 0.42 : 0;
        applyRotOffset(a, a.bones.leftUpLeg, swing, 0, 0);
        applyRotOffset(a, a.bones.rightUpLeg, -swing, 0, 0);
        applyRotOffset(a, a.bones.leftLeg, swing < 0 ? Math.abs(swing) * 0.55 : 0.05, 0, 0);
        applyRotOffset(a, a.bones.rightLeg, -swing < 0 ? Math.abs(swing) * 0.55 : 0.05, 0, 0);

        // Relaxed natural arms (relative to downward rest baseline!)
        if (a.action === 'point_at_ufo') {
          applyRotOffset(a, a.bones.rightArm, -2.35, 0, -0.25);
          applyRotOffset(a, a.bones.rightForeArm, -0.15, 0, 0);
          applyRotOffset(a, a.bones.leftArm, 0.04, 0, 0);
        } else if (a.action === 'cover_head') {
          applyRotOffset(a, a.bones.spine, 0.32, 0, 0);
          applyRotOffset(a, a.bones.leftArm, -2.1, -0.35, 0.25);
          applyRotOffset(a, a.bones.rightArm, -2.1, 0.35, -0.25);
        } else if (a.heldProp) {
          applyRotOffset(a, a.bones.rightArm, -1.15, 0.1, 0);
          applyRotOffset(a, a.bones.rightForeArm, -0.55, 0, 0);
          applyRotOffset(a, a.bones.leftArm, 0.04, 0, 0);
        } else {
          // Subtle relaxed arm swing & slight natural elbow bend
          applyRotOffset(a, a.bones.leftArm, -swing * 0.65 + Math.sin(a.breathPhase) * 0.03, 0, 0);
          applyRotOffset(a, a.bones.rightArm, swing * 0.65 - Math.sin(a.breathPhase) * 0.03, 0, 0);
          applyRotOffset(a, a.bones.leftForeArm, -0.18, 0, 0);
          applyRotOffset(a, a.bones.rightForeArm, -0.18, 0, 0);
        }

        // Subtle head nod toward player / sky
        const headPitch = a.action === 'point_at_ufo' ? -0.38 : Math.sin(elapsed * 0.9 + a.breathPhase) * 0.04;
        applyRotOffset(a, a.bones.head, headPitch, 0, 0);

        // Real-time ARKit Lip-Sync from PositionalAudio AnalyserNode!
        let mouthOpen = 0;
        if (a.audio.isPlaying || performance.now() < a.speakingClipEnd) {
          a.analyser.getByteFrequencyData(a.analyserData);
          let sum = 0;
          for (let i = 1; i < 18; i++) sum += a.analyserData[i];
          const amp = sum / (17 * 255);
          mouthOpen = Math.min(0.95, amp * 3.8 + (a.audio.isPlaying ? 0.08 : 0));
        }

        setMorph(a, 'eyeBlinkLeft', a.blinkValue);
        setMorph(a, 'eyeBlinkRight', a.blinkValue);
        setMorph(a, 'jawOpen', mouthOpen);
        setMorph(a, 'mouthFunnel', mouthOpen * 0.25);
        setMorph(a, 'mouthPucker', mouthOpen * 0.14);

        // Emotions on ARKit brow/eye/mouth blendshapes
        const isWarm = a.emotion === 'warm' || a.emotion === 'happy';
        const isScared = a.emotion === 'scared' || a.emotion === 'surprised';
        const isAngry = a.emotion === 'angry' || a.emotion === 'suspicious';
        setMorph(a, 'mouthSmileLeft', isWarm ? 0.55 : 0);
        setMorph(a, 'mouthSmileRight', isWarm ? 0.55 : 0);
        setMorph(a, 'browInnerUp', isScared ? 0.72 : 0);
        setMorph(a, 'eyeWideLeft', isScared ? 0.55 : 0);
        setMorph(a, 'eyeWideRight', isScared ? 0.55 : 0);
        setMorph(a, 'browDownLeft', isAngry ? 0.75 : 0);
        setMorph(a, 'browDownRight', isAngry ? 0.75 : 0);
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
        const score = dot * 2.2 - dist * 0.18;
        if (score > bestScore) {
          bestScore = score;
          best = a.id;
        }
      }
      return best;
    },
    speakClip,
    speakAudioBase64,
    commandAction,
    notifyGlassBreak: () => {
      const pick: CharacterId = Math.random() < 0.45 ? 'viktor' : Math.random() < 0.7 ? 'yaroslav' : 'zhenya';
      speakClip(pick, 'glass_break', undefined, pick === 'viktor' ? 'angry' : 'surprised');
    },
    notifyFlare: () => {
      speakClip('zhenya', 'flare', undefined, 'happy');
    },
    notifyWaterSplash: (dropPos) => {
      for (const a of actors) {
        if (a.splashCooldown <= 0 && a.position.distanceTo(dropPos) < 1.05) {
          a.splashCooldown = 9;
          speakClip(a.id, 'water_splash', undefined, a.id === 'viktor' ? 'angry' : 'surprised');
          break;
        }
      }
    },
    notifyThrownProp: (prop) => {
      for (const a of actors) {
        if (a.dodgeCooldown <= 0 && a.position.distanceTo(prop.mesh.position) < 1.5) {
          a.dodgeCooldown = 7;
          a.position.x += a.position.x >= prop.mesh.position.x ? 0.55 : -0.55;
          speakClip(a.id, 'dodge', undefined, 'surprised');
          break;
        }
      }
    },
    notifyTimeEvent: (kind) => {
      if (kind === 'freeze' && !timeFreezeWarned) {
        timeFreezeWarned = true;
        speakClip('zhenya', 'freeze_laugh', undefined, 'happy');
      } else if (kind === 'rewind' && !rewindWarned) {
        rewindWarned = true;
        speakClip('zhenya', 'rewind_wow', undefined, 'surprised');
      }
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
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    },
  };
}
