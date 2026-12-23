export type GameMode = 'story' | 'sandbox';

export type DifficultyId = 'story' | 'realism' | 'hardcore';

export type WeatherMode = 'storm' | 'calm';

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
  | 'radio';

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  subtitle: string;
  massMultiplier: number;
  throwBoost: number;
  grabAssistRadius: number;
  accentHex: string;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  story: {
    id: 'story',
    label: 'СЮЖЕТ',
    subtitle: 'Легка вага · допомога хвату',
    massMultiplier: 0.6,
    throwBoost: 1.45,
    grabAssistRadius: 0.72,
    accentHex: '#7ed1b6',
  },
  realism: {
    id: 'realism',
    label: 'РЕАЛІЗМ',
    subtitle: 'Чесна вага · інерція',
    massMultiplier: 1.0,
    throwBoost: 1.0,
    grabAssistRadius: 0.42,
    accentHex: '#9dc4de',
  },
  hardcore: {
    id: 'hardcore',
    label: 'ХАРДКОР',
    subtitle: 'Важкі предмети · агресивні вороги',
    massMultiplier: 1.75,
    throwBoost: 0.78,
    grabAssistRadius: 0.24,
    accentHex: '#d88c55',
  },
};

export interface WalkableZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  roofY?: number;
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
  | 'act_1_arrival'
  | 'act_2_ufo'
  | 'act_3_breach'
  | 'act_4_power'
  | 'act_5_finale'
  | 'ending_transmit'
  | 'ending_escape'
  | 'complete';

export type SandboxAction =
  | 'spawn_water'
  | 'spawn_cloth'
  | 'spawn_soft'
  | 'spawn_glass'
  | 'spawn_extinguisher'
  | 'spawn_flashlight'
  | 'spawn_flare'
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

export type PostureMode = 'standing' | 'sitting' | 'lying';

export interface UfoBeamState {
  active: boolean;
  x: number;
  z: number;
  radius: number;
}
