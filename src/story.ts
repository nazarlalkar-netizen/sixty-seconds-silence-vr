import type { AliensHandle } from './aliens';
import type { SilenceAudioEngine } from './audio';
import type { CharactersSystemHandle } from './characters';
import type { EnvironmentHandle } from './environment';
import type { PhysicsWorldHandle } from './physics';
import type { RadioSubtitle, StoryStage } from './types';
import type { UfoHandle } from './ufo';

export interface StoryDirectorHandle {
  start: () => void;
  stop: () => void;
  isActive: () => boolean;
  getStage: () => StoryStage;
  onBeaconPressed: () => void;
  onChoice: (choice: 'transmit' | 'escape') => void;
  notifyDistraction: () => void;
  update: (
    delta: number,
    onSubtitle: (sub: RadioSubtitle | null) => void,
    onStageUi: (stage: StoryStage, objectiveText: string | null) => void,
  ) => void;
}

/**
 * 5-act time-free VR thriller story («Перший контакт VR»):
 * 1. act_1_arrival  — Banter on the wet roof (Viktor's gear, Yaroslav's car, Zhenya's irony)
 * 2. act_2_ufo      — Radio crackle, lightning, monolithic UFO emerges & scans, run to shack
 * 3. act_3_breach   — Aliens breach onto the main roof hunting sound; crouch-stealth / distract
 * 4. act_4_power    — Carry heavy energy battery to the helipad transmitter under cover
 * 5. act_5_finale   — Climax choice: ЗАПУСТИТИ ПЕРЕДАВАЧ or ПРИКРИТИ КОМАНДУ -> Ending -> Complete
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
  let stage: StoryStage = 'act_1_arrival';
  let timer = 0;
  let step = 0;
  let playerDistracted = false;
  let uiPendingSync = false;

  const getObjectiveText = (s: StoryStage): string | null => {
    switch (s) {
      case 'act_1_arrival':
        return 'АКТ 1 · Перед бурею: поговори з командою або оглянь дах';
      case 'act_2_ufo':
        return 'АКТ 2 · Тінь у хмарах: ховайся у технічну будку від променя!';
      case 'act_3_breach':
        return 'АКТ 3 · Прорив на дах: присідай (B / C) і відволікай мисливців шашкою чи піною!';
      case 'act_4_power':
        return 'АКТ 4 · Перенеси важку батарею до передавача на майданчику (або натисни кнопку)';
      case 'act_5_finale':
        return 'АКТ 5 · Перший контакт: зроби фінальний вибір!';
      case 'ending_transmit':
        return 'ФІНАЛ · Сигнал прорвав тишу — об’єкт відступив';
      case 'ending_escape':
        return 'ФІНАЛ · Команда врятована';
      default:
        return null;
    }
  };

  const enterStage = (next: StoryStage, onStageUi?: (s: StoryStage, obj: string | null) => void) => {
    stage = next;
    timer = 0;
    step = 0;
    uiPendingSync = !onStageUi;

    if (next === 'act_1_arrival') {
      ufo.setBehavior('hidden');
      aliens.hideAll();
      env.setBeaconState('idle');
      audio.setStoryTension(0.18);
    } else if (next === 'act_2_ufo') {
      audio.setStoryTension(0.6);
      audio.playRadioCrackle();
      audio.playBraam();
      triggerLightning();
      ufo.setBehavior('patrol');
      characters.recordEvent('З’явилося колосальне НЛО над дахом!');
    } else if (next === 'act_3_breach') {
      ufo.setBehavior('scan');
      aliens.spawnSquad(true);
      aliens.sendToMainRoof();
      audio.setStoryTension(0.86);
      audio.playBraam();
      characters.recordEvent('Прибульці прорвалися на головний дах і шукають звук!');
    } else if (next === 'act_4_power') {
      env.setBeaconState('ready');
      audio.setStoryTension(0.92);
      characters.recordEvent('Потрібно донести важку енергобатарею до передавача.');
    } else if (next === 'act_5_finale') {
      ufo.setBehavior('flyover');
      audio.setStoryTension(1.0);
      audio.playBraam();
      triggerLightning();
      characters.recordEvent('Фінальний проліт НЛО — треба обрати: передавач чи прикриття команди!');
    } else if (next === 'ending_transmit') {
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playBraam();
      audio.setStoryTension(0.2);
      characters.clearSpeech();
      characters.queueBanter([
        { speaker: 'zhenya', clipId: 'ending_transmit', emotion: 'happy', priority: 'story' },
        { speaker: 'yaroslav', clipId: 'ending_car_ok', emotion: 'happy', priority: 'story' },
      ]);
      characters.navigateTo('zhenya', -0.5, -2.0);
      characters.navigateTo('yaroslav', 1.2, -2.4);
      characters.navigateTo('viktor', 2.4, -1.6);
    } else if (next === 'ending_escape') {
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playBraam();
      audio.setStoryTension(0.22);
      characters.clearSpeech();
      characters.queueBanter([
        { speaker: 'zhenya', clipId: 'ending_escape', emotion: 'warm', priority: 'story' },
        { speaker: 'viktor', clipId: 'ending_viktor_respect', emotion: 'warm', priority: 'story' },
      ]);
      characters.navigateTo('zhenya', -0.2, -1.6);
      characters.navigateTo('yaroslav', 0.9, -2.2);
      characters.navigateTo('viktor', 2.0, -1.2);
    }

    onStageUi?.(next, getObjectiveText(next));
  };

  const start = () => {
    active = true;
    playerDistracted = false;
    characters.clearSpeech();
    enterStage('act_1_arrival');
  };

  const stop = () => {
    active = false;
    audio.setStoryTension(0.45);
  };

  const onChoice = (choice: 'transmit' | 'escape') => {
    if (!active) return;
    if (stage === 'act_5_finale') {
      enterStage(choice === 'transmit' ? 'ending_transmit' : 'ending_escape');
    }
  };

  const onBeaconPressed = () => {
    if (!active) return;
    if (stage === 'act_3_breach' || stage === 'act_4_power') {
      enterStage('act_5_finale');
    } else if (stage === 'act_5_finale') {
      enterStage('ending_transmit');
    }
  };

  const batteryDistToBeacon = (): number => {
    const bat = physics.props.find((p) => p.kind === 'battery' && !p.broken);
    if (!bat) return Infinity;
    return bat.mesh.position.distanceTo(env.beaconWorldPos);
  };

  const update = (
    delta: number,
    _onSubtitle: (sub: RadioSubtitle | null) => void,
    onStageUi: (stage: StoryStage, objectiveText: string | null) => void,
  ) => {
    if (!active) return;

    if (uiPendingSync) {
      uiPendingSync = false;
      onStageUi(stage, getObjectiveText(stage));
    }

    timer += Math.min(delta, 0.05);

    if (stage === 'act_1_arrival') {
      if (step === 0 && timer >= 0.8) {
        step = 1;
        characters.navigateTo('viktor', 4.5, -2.4, 'idle');
        characters.navigateTo('yaroslav', -4.8, -5.8, 'idle');
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'story_s1_intro', emotion: 'warm', priority: 'story' },
          { speaker: 'viktor', clipId: 'story_s1_grumble', emotion: 'angry', priority: 'story' },
          { speaker: 'yaroslav', clipId: 'story_s1_car', emotion: 'scared', priority: 'story' },
        ]);
      } else if (step === 1 && timer >= 19.0) {
        enterStage('act_2_ufo', onStageUi);
      }
    } else if (stage === 'act_2_ufo') {
      if (step === 0 && timer >= 0.6) {
        step = 1;
        characters.commandAction('zhenya', 'point_at_ufo', null, 'scared');
        characters.commandAction('yaroslav', 'point_at_ufo', null, 'scared');
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'ufo_appear', emotion: 'scared', priority: 'story' },
          { speaker: 'viktor', clipId: 'story_s2_refuse', emotion: 'angry', priority: 'story' },
        ]);
      } else if (step === 1 && timer >= 10.5) {
        step = 2;
        characters.commandAction('zhenya', 'hide_in_booth', null, 'scared');
        characters.commandAction('yaroslav', 'hide_in_booth', null, 'scared');
        characters.commandAction('viktor', 'hide_in_booth', null, 'scared');
      } else if (step === 2 && timer >= 16.0) {
        enterStage('act_3_breach', onStageUi);
      }
    } else if (stage === 'act_3_breach') {
      if (step === 0 && timer >= 0.8) {
        step = 1;
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'story_s3_coord', emotion: 'scared', priority: 'story' },
          { speaker: 'yaroslav', clipId: 'story_s3_hint', emotion: 'surprised', priority: 'story' },
        ]);
      } else if (step === 1 && (playerDistracted || timer >= 22.0)) {
        enterStage('act_4_power', onStageUi);
      }
    } else if (stage === 'act_4_power') {
      if (step === 0 && timer >= 0.6) {
        step = 1;
        characters.speakClip('zhenya', 'story_s4_battery', undefined, 'warm', 'story');
        characters.navigateTo('yaroslav', -2.6, -24.8);
      } else if (step === 1 && (batteryDistToBeacon() < 2.8 || timer >= 28.0)) {
        enterStage('act_5_finale', onStageUi);
      }
    } else if (stage === 'act_5_finale') {
      if (step === 0 && timer >= 0.5) {
        step = 1;
        characters.queueBanter([
          { speaker: 'viktor', clipId: 'story_s5_help', emotion: 'surprised', priority: 'story' },
          { speaker: 'yaroslav', clipId: 'story_s5_final', emotion: 'scared', priority: 'story' },
          { speaker: 'zhenya', clipId: 'story_s5_final', emotion: 'warm', priority: 'story' },
        ]);
      }
    } else if ((stage === 'ending_transmit' || stage === 'ending_escape') && timer >= 9.0) {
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
    notifyDistraction: () => {
      playerDistracted = true;
    },
    update,
  };
}
