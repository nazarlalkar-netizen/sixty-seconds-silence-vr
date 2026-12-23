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
  getShortObjective: () => string;
  onBeaconPressed: () => void;
  onChoice: (choice: 'transmit' | 'escape') => void;
  notifyDistraction: () => void;
  notifyPlayerTalked: () => void;
  update: (
    delta: number,
    playerZ: number,
    onSubtitle: (sub: RadioSubtitle | null) => void,
    onStageUi: (stage: StoryStage, objectiveText: string | null) => void,
  ) => void;
}

/**
 * Paced, crystal-clear 5-act VR thriller («Перший контакт VR»):
 * Act 1 (0–1 min, ZERO aliens, ZERO UFO!): calm atmospheric intro; talk to team or check parapet.
 * Act 2 (UFO emerges): lights flicker & die, thunder, colossal UFO drifts out behind clouds.
 * Act 3 (First Contact): beam sweeps helipad, ONE eerie scout alien appears; crouch / turn off flashlight / distract.
 * Act 4 (Power): carry battery case across bridge to emergency transmitter console.
 * Act 5 (Finale): dramatic climax choice under UFO beam -> ending -> replay / sandbox.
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
  let playerTalked = false;
  let playerDistracted = false;
  let uiPendingSync = false;

  const getObjectiveText = (s: StoryStage): string | null => {
    switch (s) {
      case 'act_1_arrival':
        return 'Поговори з Женею або перевір дивний сигнал біля парапету (попереду)';
      case 'act_2_ufo':
        return 'Світло зникло! Глянь на небо — і заходь у технічну будку';
      case 'act_3_breach':
        return 'На сусідньому даху ОДИН прибулець: присядь (B/C) або відволічи його предметом';
      case 'act_4_power':
        return 'Перенеси кейс-акумулятор через міст до передавача на майданчику';
      case 'act_5_finale':
        return 'Фінальний вибір: запусти передавач або прикрий команду!';
      case 'ending_transmit':
        return 'Сигнал пішов — об’єкт відступив у хмари';
      case 'ending_escape':
        return 'Команда врятована';
      default:
        return null;
    }
  };

  const getShortObjective = (): string => {
    switch (stage) {
      case 'act_1_arrival': return 'Іди до парапету';
      case 'act_2_ufo': return 'Заходь у будку';
      case 'act_3_breach': return 'Стелс / відволічи';
      case 'act_4_power': return 'Акум. -> передавач';
      case 'act_5_finale': return 'Фінальний вибір';
      default: return 'Вільна гра';
    }
  };

  const enterStage = (next: StoryStage, onStageUi?: (s: StoryStage, obj: string | null) => void) => {
    stage = next;
    timer = 0;
    step = 0;
    uiPendingSync = !onStageUi;

    if (next === 'act_1_arrival') {
      env.setRooftopLightsOn(true);
      ufo.setBehavior('hidden');
      aliens.hideAll();
      env.setBeaconState('idle');
      audio.setStoryTension(0.14);
    } else if (next === 'act_2_ufo') {
      env.setRooftopLightsOn(false);
      audio.setStoryTension(0.58);
      audio.playRadioCrackle();
      audio.playBraam();
      triggerLightning();
      ufo.setBehavior('patrol');
      characters.recordEvent('Світло на даху згасло — із хмар вийшло гігантське НЛО!');
    } else if (next === 'act_3_breach') {
      ufo.setBehavior('scan');
      aliens.spawnSingleOnHelipad(); // ONE eerie scout first — zero instant chaos!
      audio.setStoryTension(0.8);
      audio.playBraam();
      characters.recordEvent('На сусідньому даху з’явився один розвідник прибульців.');
    } else if (next === 'act_4_power') {
      env.setBeaconState('ready');
      audio.setStoryTension(0.88);
      characters.recordEvent('Треба принести кейс-акумулятор до передавача.');
    } else if (next === 'act_5_finale') {
      ufo.setBehavior('flyover');
      audio.setStoryTension(1.0);
      audio.playBraam();
      triggerLightning();
      characters.recordEvent('Фінальний проліт НЛО!');
    } else if (next === 'ending_transmit') {
      env.setRooftopLightsOn(true);
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playBraam();
      audio.setStoryTension(0.18);
      characters.clearSpeech();
      characters.queueBanter([
        { speaker: 'zhenya', clipId: 'ending_transmit', emotion: 'happy', priority: 'story' },
        { speaker: 'yaroslav', clipId: 'ending_car_ok', emotion: 'happy', priority: 'story' },
      ]);
      characters.navigateTo('zhenya', -0.5, -2.0);
      characters.navigateTo('yaroslav', 1.2, -2.4);
      characters.navigateTo('viktor', 2.4, -1.6);
    } else if (next === 'ending_escape') {
      env.setRooftopLightsOn(true);
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.playBraam();
      audio.setStoryTension(0.2);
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
    playerTalked = false;
    playerDistracted = false;
    characters.clearSpeech();
    enterStage('act_1_arrival');
  };

  const stop = () => {
    active = false;
    env.setRooftopLightsOn(true);
    audio.setStoryTension(0.35);
  };

  const onChoice = (choice: 'transmit' | 'escape') => {
    if (!active) return;
    if (stage === 'act_5_finale') enterStage(choice === 'transmit' ? 'ending_transmit' : 'ending_escape');
  };

  const onBeaconPressed = () => {
    if (!active) return;
    if (stage === 'act_3_breach' || stage === 'act_4_power') enterStage('act_5_finale');
    else if (stage === 'act_5_finale') enterStage('ending_transmit');
  };

  const batteryDistToBeacon = (): number => {
    const bat = physics.props.find((p) => p.kind === 'battery' && !p.broken);
    if (!bat) return Infinity;
    return bat.mesh.position.distanceTo(env.beaconWorldPos);
  };

  const update = (
    delta: number,
    playerZ: number,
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
      if (step === 0 && timer >= 1.5) {
        step = 1;
        characters.navigateTo('viktor', 4.5, -2.4, 'idle');
        characters.navigateTo('yaroslav', -4.2, -5.0, 'idle');
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'story_s1_intro', emotion: 'warm', priority: 'story' },
          { speaker: 'viktor', clipId: 'story_s1_grumble', emotion: 'angry', priority: 'story' },
        ]);
      } else if (step === 1 && (playerZ < -4.2 || (playerTalked && timer >= 20) || timer >= 42)) {
        enterStage('act_2_ufo', onStageUi);
      }
    } else if (stage === 'act_2_ufo') {
      if (step === 0 && timer >= 0.8) {
        step = 1;
        characters.commandAction('zhenya', 'point_at_ufo', null, 'scared');
        characters.commandAction('yaroslav', 'point_at_ufo', null, 'scared');
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'ufo_appear', emotion: 'scared', priority: 'story' },
          { speaker: 'viktor', clipId: 'story_s2_refuse', emotion: 'angry', priority: 'story' },
        ]);
      } else if (step === 1 && timer >= 11.5) {
        step = 2;
        characters.commandAction('zhenya', 'hide_in_booth', null, 'scared');
        characters.commandAction('yaroslav', 'hide_in_booth', null, 'scared');
        characters.commandAction('viktor', 'hide_in_booth', null, 'scared');
      } else if (step === 2 && timer >= 19.0) {
        enterStage('act_3_breach', onStageUi);
      }
    } else if (stage === 'act_3_breach') {
      if (step === 0 && timer >= 1.0) {
        step = 1;
        characters.queueBanter([
          { speaker: 'zhenya', clipId: 'stealth_whisper', emotion: 'scared', priority: 'story' },
          { speaker: 'yaroslav', clipId: 'story_s3_hint', emotion: 'surprised', priority: 'story' },
        ]);
      } else if (step === 1 && (playerDistracted || timer >= 28.0)) {
        enterStage('act_4_power', onStageUi);
      }
    } else if (stage === 'act_4_power') {
      if (step === 0 && timer >= 0.8) {
        step = 1;
        characters.speakClip('zhenya', 'story_s4_battery', undefined, 'warm', 'story');
        characters.navigateTo('yaroslav', -2.6, -24.8);
      } else if (step === 1 && (batteryDistToBeacon() < 2.8 || timer >= 36.0)) {
        enterStage('act_5_finale', onStageUi);
      }
    } else if (stage === 'act_5_finale') {
      if (step === 0 && timer >= 0.6) {
        step = 1;
        characters.queueBanter([
          { speaker: 'viktor', clipId: 'story_s5_help', emotion: 'surprised', priority: 'story' },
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
    getShortObjective,
    onBeaconPressed,
    onChoice,
    notifyDistraction: () => { playerDistracted = true; },
    notifyPlayerTalked: () => { playerTalked = true; },
    update,
  };
}
