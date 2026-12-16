export type RoadKind = 'primary' | 'secondary' | 'residential' | 'cycleway' | 'footway' | 'dirt';

export interface Point2D {
  x: number;
  z: number;
}

export interface GapJumpZone {
  id: string;
  label: string;
  x: number;
  z: number;
  heading: number;
  width: number;
  rampLength: number;
  gapLength: number;
  landingLength: number;
  rampHeight: number;
  landingHeight: number;
  pitDepth: number;
  minSpeedMs: number;
  respawnX: number;
  respawnZ: number;
  respawnHeading: number;
}

export interface CityRoad {
  id: string;
  name?: string;
  kind: RoadKind;
  points: Point2D[];
  width: number;
  jumpZones?: GapJumpZone[];
}

export interface CityBuilding {
  id: string;
  polygon: Point2D[];
  height: number;
  color: string;
  centerX: number;
  centerZ: number;
  radius: number;
}

export interface CityArea {
  id: string;
  kind: 'park' | 'water';
  polygon: Point2D[];
}

export interface ElevationGrid {
  /** World span in meters from -halfSize to +halfSize (fallback for square grids) */
  halfSize: number;
  /** Optional rectangular half-extents */
  halfSizeX?: number;
  /** Optional rectangular half-extents */
  halfSizeZ?: number;
  /** Number of samples per axis for square grids */
  size: number;
  /** Optional rectangular sample counts */
  cols?: number;
  rows?: number;
  /** Relative elevation values in meters (base = 0m at min elevation) */
  heights: Float32Array;
  /** Real-world min elevation in meters above sea level */
  minRealElevation: number;
  /** Real-world max elevation in meters above sea level */
  maxRealElevation: number;
}

export interface CheckpointNode {
  id: number;
  x: number;
  z: number;
  label: string;
}

export type TerrainHazardKind = 'water' | 'stones';

export interface TerrainHazardZone {
  id: string;
  kind: TerrainHazardKind;
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
  label?: string;
}

export interface CityWorldData {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'live' | 'preset';
  /** Half-extent of playable/rendered city zone in meters */
  worldRadius: number;
  elevation: ElevationGrid;
  roads: CityRoad[];
  buildings: CityBuilding[];
  areas: CityArea[];
  spawn: {
    x: number;
    z: number;
    heading: number;
  };
  checkpoints: CheckpointNode[];
  /** Optional continuous GPX/circuit polyline for minimap & elevation profile */
  circuitPath?: Point2D[];
  /** Water puddles & stone paths along circuit */
  hazards?: TerrainHazardZone[];
  /** Elevated gap jump zones with approach kickers, open pits & downhill landings */
  jumpZones?: GapJumpZone[];
  biome: 'coastal' | 'mountain' | 'urban' | 'historic';
}

export type CameraMode = 'chase' | 'first-person' | 'cinematic';
export type TimeOfDay = 'morning' | 'sunset' | 'night';
export type GameMode = 'circuit' | 'freeroam';

export type RedBullBonusType =
  | 'can_throw'
  | 'speed_boost'
  | 'wide_elbow'
  | 'double_jump'
  | 'banana_peel';

export interface BikeTelemetry {
  speedKmh: number;
  slopePercent: number;
  altitudeMeters: number;
  gear: number;
  autoGear: boolean;
  cadenceRpm: number;
  stamina: number; // 0..100
  distanceMeters: number;
  elapsedSeconds: number;
  currentCheckpointIndex: number;
  totalCheckpoints: number;
  circuitFinished: boolean;
  bestTimeSeconds: number | null;
  onRoad: boolean;
  playerX: number;
  playerZ: number;
  heading: number;
  activeRoadName: string;
  driftIntensity: number;
  crashed: boolean;
  crashReason: string | null;
  elbowSide: -1 | 0 | 1;
  elbowCooldownRatio: number;
  activeBonus: RedBullBonusType | null;
  bonusCharges: number;
  bonusTimer: number;
  spin360Timer: number;
  isAirborne: boolean;
  activeHazard: TerrainHazardKind | null;
  practiceBot?: {
    name: string;
    checkpointIndex: number;
    finished: boolean;
    finishTimeSeconds: number | null;
    distanceMeters: number;
    crashed: boolean;
  } | null;
}

