export type TimeMode = 'frozen' | 'running' | 'rewinding';

export type GameMode = 'story' | 'sandbox';

export type DifficultyId = 'story' | 'realism' | 'hardcore';

export type WeatherMode = 'storm' | 'calm';

export type SpotTimeAction = 'freeze' | 'accelerate' | 'rewind';

export type PropKind =
  | 'barrel'
  | 'crate'
  | 'debris'
  | 'battery'
  | 'glass_bottle'
  | 'glass_lamp'
  | 'monitor'
  | 'water_bottle'
  | 'jerrycan'
  | 'gel_ball'
  | 'foam_block'
  | 'crush_can'
  | 'flashlight'
  | 'extinguisher'
  | 'flare'
  | 'radio'
  | 'chrono_grenade';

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
    grabAssistRadius: 0.72,
    thawRadius: 0.8,
    accentHex: '#7ed1b6',
  },
  realism: {
    id: 'realism',
    label: 'РЕАЛИЗМ',
    subtitle: 'Честный вес · инерция',
    timeLimit: 60,
    massMultiplier: 1.0,
    throwBoost: 1.0,
    grabAssistRadius: 0.42,
    thawRadius: 0.62,
    accentHex: '#9dc4de',
  },
  hardcore: {
    id: 'hardcore',
    label: 'ХАРДКОР',
    subtitle: 'Тяжёлый вес · 40 сек',
    timeLimit: 40,
    massMultiplier: 1.85,
    throwBoost: 0.74,
    grabAssistRadius: 0.24,
    thawRadius: 0.46,
    accentHex: '#d88c55',
  },
};

export interface ChronoDomeState {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  remaining: number;
  maxDuration: number;
}

export interface WalkableZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  roofY?: number; // rain shelter ceiling if present
}

export interface StaticBoxColliderDef {
  center: [number, number, number];
  halfExtents: [number, number, number];
}

export interface CollisionImpactEvent {
  kindA: PropKind | 'shard' | 'static';
  kindB: PropKind | 'shard' | 'static';
  speed: number;
  x: number;
  y: number;
  z: number;
}

export type StoryStage =
  | 'stage_1_storm'
  | 'stage_2_shadow'
  | 'stage_3_guests'
  | 'stage_4_transmitter'
  | 'stage_5_silence'
  | 'ending_pulse'
  | 'ending_protect'
  | 'complete';

export type SandboxAction =
  | 'spawn_water'
  | 'spawn_cloth'
  | 'spawn_soft'
  | 'spawn_glass'
  | 'spawn_extinguisher'
  | 'spawn_flashlight'
  | 'spawn_flare'
  | 'spawn_chrono'
  | 'clear_spawned'
  | 'event_flyover'
  | 'event_aliens'
  | 'event_scan'
  | 'toggle_weather';

export interface RadioSubtitle {
  speaker: string;
  text: string;
  ttl: number;
}
