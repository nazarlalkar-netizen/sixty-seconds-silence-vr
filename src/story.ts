import type { AliensHandle } from './aliens';
import type { SilenceAudioEngine } from './audio';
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
): StoryDirectorHandle {
  let active = false;
  let stage: StoryStage = 'evidence';
  let timer = 0;

  const pushSub = (onSubtitle: (sub: RadioSubtitle | null) => void, speaker: string, text: string, ttl = 5.5) => {
    audio.playRadioCrackle();
    onSubtitle({ speaker, text, ttl });
  };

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
    }
  };

  const update = (delta: number, timeMode: TimeMode, onSubtitle: (sub: RadioSubtitle | null) => void) => {
    if (!active || timeMode !== 'running') return;
    timer += Math.min(delta, 0.05);

    if (stage === 'evidence' && timer > 0.6 && timer < 0.8) {
      pushSub(
        onSubtitle,
        'ДИСПЕТЧЕР',
        '«Штаб-1, мы потеряли связь с сектором. Осмотри крышу и запусти время клавишей A/X или часами.»',
        6.5,
      );
    }
    if (stage === 'evidence' && timer >= 7.5) {
      stage = 'radio_static';
      timer = 0;
      audio.setStoryTension(0.35);
      pushSub(
        onSubtitle,
        'РАЦИЯ',
        '«...пшш... радар зашкаливает прямо над твоим зданием! Не смотри в луч... укройся в будке...»',
        6.0,
      );
    } else if (stage === 'radio_static' && timer >= 6.5) {
      stage = 'ufo_approach';
      timer = 0;
      ufo.setBehavior('patrol');
      audio.setStoryTension(0.55);
      pushSub(onSubtitle, 'НАБЛЮДАТЕЛЬ', '«Объект вышел из облаков. Готовь хроно-гранату и заморозку времени!»', 5.5);
    } else if (stage === 'ufo_approach' && timer >= 8.0) {
      stage = 'ufo_flyover';
      timer = 0;
      ufo.setBehavior('flyover');
      audio.setStoryTension(0.85);
      pushSub(onSubtitle, 'ТРЕВОГА', '«Низкий пролёт! Держись, идёт гравитационная волна!»', 5.0);
    } else if (stage === 'ufo_flyover' && timer >= 7.5) {
      stage = 'aliens_scan';
      timer = 0;
      ufo.setBehavior('scan');
      aliens.spawnSquad(-27.5);
      env.setBeaconState('ready');
      audio.setStoryTension(1.0);
      pushSub(
        onSubtitle,
        'ШТАБ',
        '«Контакт на соседней крыше! Брось сигнальную шашку или огнетушитель, чтобы отвлечь их — затем активируй передатчик!»',
        7.5,
      );
    } else if (stage === 'aliens_scan' && timer >= 12.0) {
      stage = 'activate_beacon';
      timer = 0;
      pushSub(onSubtitle, 'ЦЕЛЬ', '«Перейди по металлическому мостику на вертолётную площадку и включи маяк.»', 6.5);
    } else if (stage === 'complete' && timer > 0.2 && timer < 0.4) {
      pushSub(onSubtitle, 'ШТАБ', '«Сигнал принят! Объект отходит. Глава «Первый контакт» завершена — свободный режим открыт.»', 9.0);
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
