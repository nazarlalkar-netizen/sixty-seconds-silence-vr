export type TimeMode = 'frozen' | 'running' | 'rewinding';

export type DifficultyId = 'story' | 'realism' | 'hardcore';

export type PropKind = 'barrel' | 'crate' | 'debris' | 'glass' | 'battery';

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  subtitle: string;
  timeLimit: number;
  massMultiplier: number;
  throwBoost: number;
  grabAssistRadius: number;
  thawRadius: number;
  accentHex: string;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  story: {
    id: 'story',
    label: 'СЮЖЕТ',
    subtitle: 'Лёгкий вес · помощь захвата',
    timeLimit: 60,
    massMultiplier: 0.55,
    throwBoost: 1.55,
    grabAssistRadius: 0.68,
    thawRadius: 0.72,
    accentHex: '#6fe3c1',
  },
  realism: {
    id: 'realism',
    label: 'РЕАЛИЗМ',
    subtitle: 'Честный вес · инерция',
    timeLimit: 60,
    massMultiplier: 1.0,
    throwBoost: 1.0,
    grabAssistRadius: 0.38,
    thawRadius: 0.58,
    accentHex: '#7fd4ff',
  },
  hardcore: {
    id: 'hardcore',
    label: 'ХАРДКОР',
    subtitle: 'Тяжёлые объекты · 35 сек',
    timeLimit: 35,
    massMultiplier: 1.9,
    throwBoost: 0.74,
    grabAssistRadius: 0.2,
    thawRadius: 0.42,
    accentHex: '#f28b50',
  },
};

export interface CollisionImpactEvent {
  kindA: PropKind | 'static';
  kindB: PropKind | 'static';
  speed: number;
}

export interface SimulationStateSnapshot {
  timeMode: TimeMode;
  remainingTime: number;
  timeLimit: number;
  difficulty: DifficultyId;
  ufoPulse: number;
  frozenObjectCount: number;
}

export interface HapticPulseRequest {
  hand: 'left' | 'right' | 'both';
  intensity: number;
  durationMs: number;
}
