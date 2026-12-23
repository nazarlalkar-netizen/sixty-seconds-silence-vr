import type { AliensHandle } from './aliens';
import type { SilenceAudioEngine } from './audio';
import type { CharactersSystemHandle } from './characters';
import type { EnvironmentHandle } from './environment';
import type { RadioSubtitle, StoryStage, TimeMode } from './types';
import type { UfoHandle } from './ufo';

export interface StoryDirectorHandle {
  start: () => void;
  stop: () => void;
  isActive: () => boolean;
  getStage: () => StoryStage;
  onBeaconPressed: () => void;
  update: (delta: number, timeMode: TimeMode, onSubtitle: (sub: RadioSubtitle | null) => void) => void;
}

export function createStoryDirector(
  ufo: UfoHandle,
  aliens: AliensHandle,
  env: EnvironmentHandle,
  audio: SilenceAudioEngine,
  characters: CharactersSystemHandle,
): StoryDirectorHandle {
  let active = false;
  let stage: StoryStage = 'evidence';
  let timer = 0;

  const start = () => {
    active = true;
    stage = 'evidence';
    timer = 0;
    ufo.setBehavior('hidden');
    aliens.hideAll();
    env.setBeaconState('idle');
    audio.setStoryTension(0.15);
  };

  const stop = () => {
    active = false;
    audio.setStoryTension(0.45);
  };

  const onBeaconPressed = () => {
    if (!active) return;
    if (stage === 'activate_beacon' || stage === 'aliens_scan') {
      stage = 'complete';
      timer = 0;
      env.setBeaconState('active');
      ufo.setBehavior('hidden');
      aliens.hideAll();
      audio.setStoryTension(0.2);
      audio.playChronoOpen();
      characters.speakClip('zhenya', 'agree_help', 'Сигнал пішов! Ми встигли! Фух… оце так нічка.', 'happy');
    }
  };

  const update = (delta: number, timeMode: TimeMode, onSubtitle: (sub: RadioSubtitle | null) => void) => {
    if (!active || timeMode !== 'running') return;
    timer += Math.min(delta, 0.05);

    if (stage === 'evidence' && timer > 0.5 && timer < 0.7) {
      characters.speakClip('zhenya', 'greet', undefined, 'warm');
    }
    if (stage === 'evidence' && timer >= 7.5) {
      stage = 'radio_static';
      timer = 0;
      audio.setStoryTension(0.38);
      audio.playRadioCrackle();
      characters.speakClip('viktor', 'greet', undefined, 'suspicious');
    } else if (stage === 'radio_static' && timer >= 7.0) {
      stage = 'ufo_approach';
      timer = 0;
      ufo.setBehavior('patrol');
      audio.setStoryTension(0.6);
      characters.notifyUfoState('appear');
    } else if (stage === 'ufo_approach' && timer >= 8.5) {
      stage = 'ufo_flyover';
      timer = 0;
      ufo.setBehavior('flyover');
      audio.setStoryTension(0.88);
      characters.speakClip('yaroslav', 'car_worry', undefined, 'scared');
    } else if (stage === 'ufo_flyover' && timer >= 7.5) {
      stage = 'aliens_scan';
      timer = 0;
      ufo.setBehavior('scan');
      aliens.spawnSquad(-27.5);
      env.setBeaconState('ready');
      audio.setStoryTension(1.0);
      characters.notifyUfoState('scan');
    } else if (stage === 'aliens_scan' && timer >= 12.0) {
      stage = 'activate_beacon';
      timer = 0;
      onSubtitle({
        speaker: 'МЕТА',
        text: 'Перейди мостиком на вертолітний майданчик та увімкни передавач!',
        ttl: 6.5,
      });
    }
  };

  return {
    start,
    stop,
    isActive: () => active,
    getStage: () => stage,
    onBeaconPressed,
    update,
  };
}
