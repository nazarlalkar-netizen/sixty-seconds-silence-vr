import type { AliensHandle } from './aliens';
import type { SilenceAudioEngine } from './audio';
import type { CharactersSystemHandle } from './characters';
import type { EnvironmentHandle } from './environment';
import type { PhysicsWorldHandle } from './physics';
import type { RadioSubtitle, StoryStage, TimeMode } from './types';
import type { UfoHandle } from './ufo';

export interface StoryDirectorHandle {
  start: () => void;
  stop: () => void;
  isActive: () => boolean;
  getStage: () => StoryStage;
  onBeaconPressed: () => void;
  onChoice: (choice: 'pulse' | 'protect') => void;
  notifyTimeFreezeTest: () => void;
  notifyDistraction: () => void;
  update: (
    delta: number,
    timeMode: TimeMode,
    onSubtitle: (sub: RadioSubtitle | null) => void,
    onStageUi: (stage: StoryStage, objectiveText: string | null) => void,
  ) => void;
}

/**
 * 5-stage interactive story director where Zhenya, Viktor, and Yaroslav drive the action:
 * 1. «Перед бурею» — intro under rain, test time-freeze / props.
 * 2. «Тінь у хмарах» — radio crackle, lightning, UFO emerges, dash into shack via NavGraph.
 * 3. «Непрохані гості» — antigravity beam + articulated aliens stalking bridge; distract w/ flare or foam.
 * 4. «Запуск передавача» — carry heavy energy battery to transmitter beacon on helipad.
 * 5. «60 секунд тиші» — final dramatic choice: activate pulse OR shield partners -> ending -> replay/sandbox.
 */
export function createStoryDirector(
  ufo: UfoHandle,
  aliens: AliensHandle,
  env: EnvironmentHandle,
  audio: SilenceAudioEngine,
  characters: CharactersSystemHandle,
  physics: PhysicsWorldHandle,
  triggerLightning: () => void,
): StoryDirectorHandle {
  let active = false;
  let stage: StoryStage = 'stage_1_storm';
  let timer = 0;
  let s1Step = 0;
  let s2Step = 0;
  let s3Step = 0;
  let s4Step = 0;
  let s5Step = 0;
  let playerTestedFreeze = false;
  let playerDistracted = false;
  let lastNotifiedStage: StoryStage | null = null;

  const enterStage = (next: StoryStage, onStageUi?: (s: StoryStage, obj: string | null) => void) => {
    stage = next;
    timer = 0;
    lastNotifiedStage = next;

    if (next === 'stage_1_storm') {
      ufo.setBehavior('hidden');
      aliens.hideAll();
      env.setBeaconState('idle');
      audio.setStoryTension(0.18);
      s1Step = 0;
      onStageUi?.(next, 'ЕТАП 1 · Перед бурею: спробуй зупинити час або торкнись напарників');
    } else if (next === 'stage_2_shadow') {
      audio.setStoryTension(0.55);
      audio.playRadioCrackle();
      triggerLightning();
      ufo.setBehavior('patrol');
      s2Step = 0;
      onStageUi?.(next, 'ЕТАП 2 · Тінь у хмарах: біжіть до технічної будки!');
    } else if (next === 'stage_3_guests') {
      ufo.setBehavior('scan');
      aliens.spawnSquad(-27.5);
      audio.setStoryTension(0.84);
      s3Step = 0;
      onStageUi?.(next, 'ЕТАП 3 · Непрохані гості: відволічи прибульців шашкою, піною чи хроно-куполом!');
    } else if (next === 'stage_4_transmitter') {
      env.setBeaconState('ready');
      audio.setStoryTension(0.92);
      s4Step = 0;
      onStageUi?.(next, 'ЕТАП 4 · Перенеси енергобатарею до передавача на майданчику (або натисни кнопку)');
    } else if (next === 'stage_5_silence') {
      ufo.setBehavior('flyover');
      audio.setStoryTension(1.0);
      triggerLightning();
      s5Step = 0;
      onStageUi?.(next, 'ЕТАП 5 · 60 секунд тиші: зроби фінальний вибір!');
    } else if (next === 'ending_pulse') {
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playChronoOpen();
      audio.setStoryTension(0.2);
      characters.speakClip('zhenya', 'ending_pulse', undefined, 'happy', 'story');
      characters.navigateTo('zhenya', -0.5, -2.0);
      characters.navigateTo('yaroslav', 1.2, -2.4);
      characters.navigateTo('viktor', 2.4, -1.6);
      onStageUi?.(next, 'ФІНАЛ · Імпульс спрацював — об’єкт відступив');
    } else if (next === 'ending_protect') {
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playChronoOpen();
      audio.setStoryTension(0.25);
      characters.speakClip('zhenya', 'ending_protect', undefined, 'warm', 'story');
      characters.navigateTo('zhenya', -0.2, -1.6);
      characters.navigateTo('yaroslav', 0.9, -2.2);
      characters.navigateTo('viktor', 2.0, -1.2);
      onStageUi?.(next, 'ФІНАЛ · Команда врятована');
    } else if (next === 'complete') {
      onStageUi?.(next, null);
    }
  };

  const start = () => {
    active = true;
    playerTestedFreeze = false;
    playerDistracted = false;
    s1Step = s2Step = s3Step = s4Step = s5Step = 0;
    characters.clearSpeech();
    enterStage('stage_1_storm');
  };

  const stop = () => {
    active = false;
    audio.setStoryTension(0.45);
  };

  const onChoice = (choice: 'pulse' | 'protect') => {
    if (!active) return;
    if (stage === 'stage_5_silence') {
      enterStage(choice === 'pulse' ? 'ending_pulse' : 'ending_protect');
    }
  };

  const onBeaconPressed = () => {
    if (!active) return;
    if (stage === 'stage_3_guests' || stage === 'stage_4_transmitter') {
      enterStage('stage_5_silence');
    } else if (stage === 'stage_5_silence') {
      enterStage('ending_pulse');
    }
  };

  const batteryDistToBeacon = (): number => {
    const bat = physics.props.find((p) => p.kind === 'battery' && !p.broken);
    if (!bat) return Infinity;
    return bat.mesh.position.distanceTo(env.beaconWorldPos);
  };

  const update = (
    delta: number,
    timeMode: TimeMode,
    _onSubtitle: (sub: RadioSubtitle | null) => void,
    onStageUi: (stage: StoryStage, objectiveText: string | null) => void,
  ) => {
    if (!active) return;

    // Emit initial UI sync once after start()
    if (lastNotifiedStage === stage && stage === 'stage_1_storm' && s1Step === 0 && timer === 0) {
      onStageUi('stage_1_storm', 'ЕТАП 1 · Перед бурею: спробуй зупинити час або торкнись напарників');
    }

    if (timeMode !== 'running') return;
    timer += Math.min(delta, 0.05);

    if (stage === 'stage_1_storm') {
      if (s1Step === 0 && timer >= 0.8) {
        s1Step = 1;
        characters.navigateTo('viktor', 4.5, -2.4, 'idle');
        characters.navigateTo('yaroslav', -4.8, -5.8, 'idle');
        characters.speakClip('zhenya', 'story_s1_intro', undefined, 'warm', 'story');
      } else if (s1Step === 1 && timer >= 6.5) {
        s1Step = 2;
        characters.speakClip('viktor', 'story_s1_grumble', undefined, 'angry', 'story');
      } else if (s1Step === 2 && timer >= 12.0) {
        s1Step = 3;
        characters.speakClip('yaroslav', 'story_s1_car', undefined, 'scared', 'story');
      } else if (s1Step === 3 && (playerTestedFreeze || timer >= 20.0)) {
        enterStage('stage_2_shadow', onStageUi);
      }
    } else if (stage === 'stage_2_shadow') {
      if (s2Step === 0 && timer >= 0.6) {
        s2Step = 1;
        characters.commandAction('zhenya', 'point_at_ufo', null, 'scared');
        characters.commandAction('yaroslav', 'point_at_ufo', null, 'scared');
        characters.speakClip('zhenya', 'ufo_appear', undefined, 'scared', 'story');
      } else if (s2Step === 1 && timer >= 5.5) {
        s2Step = 2;
        characters.speakClip('viktor', 'story_s2_refuse', undefined, 'angry', 'story');
      } else if (s2Step === 2 && timer >= 10.0) {
        s2Step = 3;
        characters.commandAction('zhenya', 'hide_in_booth', null, 'scared');
        characters.commandAction('yaroslav', 'hide_in_booth', null, 'scared');
        characters.commandAction('viktor', 'hide_in_booth', null, 'scared');
      } else if (s2Step === 3 && timer >= 15.5) {
        enterStage('stage_3_guests', onStageUi);
      }
    } else if (stage === 'stage_3_guests') {
      if (s3Step === 0 && timer >= 0.8) {
        s3Step = 1;
        characters.speakClip('zhenya', 'story_s3_coord', undefined, 'scared', 'story');
      } else if (s3Step === 1 && timer >= 7.0) {
        s3Step = 2;
        characters.speakClip('yaroslav', 'story_s3_hint', undefined, 'surprised', 'story');
      } else if (s3Step === 2 && (playerDistracted || timer >= 20.0)) {
        enterStage('stage_4_transmitter', onStageUi);
      }
    } else if (stage === 'stage_4_transmitter') {
      if (s4Step === 0 && timer >= 0.6) {
        s4Step = 1;
        characters.speakClip('zhenya', 'story_s4_battery', undefined, 'warm', 'story');
        characters.navigateTo('yaroslav', -2.6, -24.8);
      } else if (s4Step === 1 && (batteryDistToBeacon() < 2.6 || timer >= 28.0)) {
        enterStage('stage_5_silence', onStageUi);
      }
    } else if (stage === 'stage_5_silence') {
      if (s5Step === 0 && timer >= 0.5) {
        s5Step = 1;
        characters.speakClip('viktor', 'story_s5_help', undefined, 'surprised', 'story');
      } else if (s5Step === 1 && timer >= 5.5) {
        s5Step = 2;
        characters.speakClip('yaroslav', 'story_s5_final', undefined, 'scared', 'story');
      } else if (s5Step === 2 && timer >= 10.5) {
        s5Step = 3;
        characters.speakClip('zhenya', 'story_s5_final', undefined, 'warm', 'story');
      }
    } else if ((stage === 'ending_pulse' || stage === 'ending_protect') && timer >= 7.5) {
      enterStage('complete', onStageUi);
    }
  };

  return {
    start,
    stop,
    isActive: () => active,
    getStage: () => stage,
    onBeaconPressed,
    onChoice,
    notifyTimeFreezeTest: () => {
      playerTestedFreeze = true;
    },
    notifyDistraction: () => {
      playerDistracted = true;
    },
    update,
  };
}
