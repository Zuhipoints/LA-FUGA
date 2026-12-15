export type BikeModelId =
  | 'mtb-enduro'
  | 'ruta-aero'
  | 'gravel-terrazas'
  | 'downhill-pro'
  | 'pro-neon'
  | 'pro-dorada'
  | 'pro-spiderman';
export type WheelTypeId = 'knobby-mtb' | 'gravel-mix' | 'aero-carbon' | 'slick-road';
export type HandlebarTypeId = 'flat-trail' | 'drop-race' | 'riser-bmx' | 'flared-gravel';
export type ForkTypeId = 'rigid-carbon' | 'xc-120' | 'double-crown';
export type RiderId = 'mateo' | 'valeria' | 'diego' | 'camila';

export interface RiderPreset {
  id: RiderId;
  name: string;
  role: string;
  priceCoins: number;
  jerseyColor: string;
  shortsColor: string;
  skinColor: string;
  hairColor: string;
  hasStubble?: boolean;
  helmetColor: string;
  visorColor: string;
  helmetStyle: 'enduro' | 'aero' | 'urban' | 'fullface';
}

export interface BikeModelPreset {
  id: BikeModelId;
  name: string;
  summary: string;
  priceCoins: number;
  defaultWheel: WheelTypeId;
  defaultHandlebar: HandlebarTypeId;
  defaultFork: ForkTypeId;
  tireRadius: number;
  tubeScale: number;
  speedBonus: number;
  climbBonus: number;
  comingSoon?: boolean;
  proLabel?: string;
}

export interface PaintFinish {
  id: string;
  name: string;
  priceCoins: number;
  hex: string;
  metalness: number;
  roughness: number;
}

export interface WheelOption {
  id: WheelTypeId;
  name: string;
  priceCoins: number;
  tireThickness: number;
  deepRim: boolean;
  spokeCount: number;
  gripBonus: number;
}

export interface HandlebarOption {
  id: HandlebarTypeId;
  name: string;
  priceCoins: number;
  width: number;
  rise: number;
  isDrop: boolean;
}

export interface ForkOption {
  id: ForkTypeId;
  name: string;
  priceCoins: number;
  isSuspension: boolean;
  isDoubleCrown: boolean;
}

export interface PlayerLoadout {
  riderId: RiderId;
  bikeModelId: BikeModelId;
  paintId: string;
  wheelId: WheelTypeId;
  handlebarId: HandlebarTypeId;
  forkId: ForkTypeId;
}

export const RIDER_PRESETS: RiderPreset[] = [
  {
    id: 'mateo',
    name: 'Mateo Rojas',
    role: 'Estilo Street · Terrazas',
    priceCoins: 0,
    jerseyColor: '#131926',
    shortsColor: '#1e3a8a',
    skinColor: '#d99672',
    hairColor: '#181414',
    hasStubble: true,
    helmetColor: '#151922',
    visorColor: '#0f172a',
    helmetStyle: 'urban',
  },
  {
    id: 'valeria',
    name: 'Valeria Silva',
    role: 'Escaladora de Montaña',
    priceCoins: 5000,
    jerseyColor: '#f43f5e',
    shortsColor: '#111827',
    skinColor: '#e5b293',
    hairColor: '#2c1810',
    hasStubble: false,
    helmetColor: '#fef08a',
    visorColor: '#1e293b',
    helmetStyle: 'aero',
  },
  {
    id: 'diego',
    name: 'Diego Méndez',
    role: 'Descenso Panamericana',
    priceCoins: 5000,
    jerseyColor: '#10b981',
    shortsColor: '#0f172a',
    skinColor: '#b97c5b',
    hairColor: '#111111',
    hasStubble: true,
    helmetColor: '#1e293b',
    visorColor: '#f59e0b',
    helmetStyle: 'fullface',
  },
  {
    id: 'camila',
    name: 'Camila Vega',
    role: 'Corredora Gravel',
    priceCoins: 5000,
    jerseyColor: '#f59e0b',
    shortsColor: '#1e293b',
    skinColor: '#cf9370',
    hairColor: '#3b2116',
    hasStubble: false,
    helmetColor: '#e2e8f0',
    visorColor: '#0284c7',
    helmetStyle: 'enduro',
  },
];

export const BIKE_MODELS: BikeModelPreset[] = [
  {
    id: 'mtb-enduro',
    name: 'Enduro Trail 29',
    summary: 'Equilibrada para subidas y curvas en terrazas de tierra',
    priceCoins: 0,
    defaultWheel: 'knobby-mtb',
    defaultHandlebar: 'flat-trail',
    defaultFork: 'xc-120',
    tireRadius: 0.37,
    tubeScale: 1.05,
    speedBonus: 1.0,
    climbBonus: 1.08,
  },
  {
    id: 'gravel-terrazas',
    name: 'Gravel Terrazas',
    summary: 'Ágil en cambios de ritmo y transiciones asfalto-tierra',
    priceCoins: 4500,
    defaultWheel: 'gravel-mix',
    defaultHandlebar: 'flared-gravel',
    defaultFork: 'rigid-carbon',
    tireRadius: 0.36,
    tubeScale: 0.95,
    speedBonus: 1.06,
    climbBonus: 1.04,
  },
  {
    id: 'ruta-aero',
    name: 'Ruta Aero Carbon',
    summary: 'Máxima velocidad punta en rectas y bajadas asfaltadas',
    priceCoins: 7500,
    defaultWheel: 'aero-carbon',
    defaultHandlebar: 'drop-race',
    defaultFork: 'rigid-carbon',
    tireRadius: 0.355,
    tubeScale: 0.88,
    speedBonus: 1.12,
    climbBonus: 0.96,
  },
  {
    id: 'downhill-pro',
    name: 'Downhill Pro DH',
    summary: 'Chasis reforzado y máxima estabilidad en descensos rápidos',
    priceCoins: 10500,
    defaultWheel: 'knobby-mtb',
    defaultHandlebar: 'riser-bmx',
    defaultFork: 'double-crown',
    tireRadius: 0.38,
    tubeScale: 1.22,
    speedBonus: 1.04,
    climbBonus: 0.92,
  },
  {
    id: 'pro-neon',
    name: 'Apex PRO Neón LED',
    summary:
      'Skin PRO edición limitada: cuadro completamente NEÓN con tiras LED cian/magenta, radios iluminados y luz LED inferior',
    priceCoins: 25000,
    defaultWheel: 'aero-carbon',
    defaultHandlebar: 'drop-race',
    defaultFork: 'rigid-carbon',
    tireRadius: 0.36,
    tubeScale: 1.08,
    speedBonus: 1.18,
    climbBonus: 1.12,
    comingSoon: true,
    proLabel: 'SKIN PRO NEÓN',
  },
  {
    id: 'pro-dorada',
    name: 'Sovereign PRO Dorada 24K',
    summary:
      'Skin PRO edición de lujo: chasis oro cepillado 24K, transmisión dorada y detalles carbono obsidiana',
    priceCoins: 35000,
    defaultWheel: 'aero-carbon',
    defaultHandlebar: 'drop-race',
    defaultFork: 'double-crown',
    tireRadius: 0.37,
    tubeScale: 1.14,
    speedBonus: 1.2,
    climbBonus: 1.14,
    comingSoon: true,
    proLabel: 'SKIN PRO DORADA',
  },
  {
    id: 'pro-spiderman',
    name: 'Arácnido PRO Spider-Man',
    summary:
      'Skin PRO edición héroe: cuadro rojo carmesí y azul real con telaraña negra, emblema arácnido y doble faro ojo LED',
    priceCoins: 30000,
    defaultWheel: 'aero-carbon',
    defaultHandlebar: 'drop-race',
    defaultFork: 'rigid-carbon',
    tireRadius: 0.365,
    tubeScale: 1.12,
    speedBonus: 1.19,
    climbBonus: 1.13,
    comingSoon: true,
    proLabel: 'SKIN PRO SPIDER-MAN',
  },
];

export const PAINT_FINISHES: PaintFinish[] = [
  { id: 'amber', name: 'Ámbar Fuga', priceCoins: 0, hex: '#f59e0b', metalness: 0.72, roughness: 0.22 },
  { id: 'crimson', name: 'Rojo Rally', priceCoins: 800, hex: '#dc2626', metalness: 0.68, roughness: 0.2 },
  { id: 'carbon', name: 'Negro Carbono', priceCoins: 1000, hex: '#1e293b', metalness: 0.35, roughness: 0.45 },
  { id: 'cobalt', name: 'Azul Eléctrico', priceCoins: 1200, hex: '#0284c7', metalness: 0.75, roughness: 0.18 },
  { id: 'emerald', name: 'Verde Montaña', priceCoins: 1400, hex: '#059669', metalness: 0.65, roughness: 0.24 },
  { id: 'titanium', name: 'Titanio Cepillado', priceCoins: 2000, hex: '#cbd5e1', metalness: 0.88, roughness: 0.18 },
];

export const WHEEL_OPTIONS: WheelOption[] = [
  { id: 'knobby-mtb', name: 'Tacos MTB', priceCoins: 0, tireThickness: 0.052, deepRim: false, spokeCount: 8, gripBonus: 1.06 },
  { id: 'gravel-mix', name: 'Mixta Gravel', priceCoins: 1500, tireThickness: 0.042, deepRim: false, spokeCount: 10, gripBonus: 1.02 },
  { id: 'slick-road', name: 'Slick Ruta', priceCoins: 2400, tireThickness: 0.028, deepRim: false, spokeCount: 12, gripBonus: 0.95 },
  { id: 'aero-carbon', name: 'Aro Perfil Alto', priceCoins: 3800, tireThickness: 0.032, deepRim: true, spokeCount: 6, gripBonus: 0.97 },
];

export const HANDLEBAR_OPTIONS: HandlebarOption[] = [
  { id: 'flat-trail', name: 'Recto Trail', priceCoins: 0, width: 0.62, rise: 0.0, isDrop: false },
  { id: 'flared-gravel', name: 'Flared Gravel', priceCoins: 1200, width: 0.54, rise: -0.02, isDrop: true },
  { id: 'riser-bmx', name: 'Elevado DH', priceCoins: 1800, width: 0.68, rise: 0.07, isDrop: false },
  { id: 'drop-race', name: 'Drop Carrera', priceCoins: 2600, width: 0.46, rise: -0.04, isDrop: true },
];

export const FORK_OPTIONS: ForkOption[] = [
  { id: 'xc-120', name: 'Suspensión XC 120mm', priceCoins: 0, isSuspension: true, isDoubleCrown: false },
  { id: 'rigid-carbon', name: 'Rígida Carbono', priceCoins: 1600, isSuspension: false, isDoubleCrown: false },
  { id: 'double-crown', name: 'Doble Pletina DH', priceCoins: 4200, isSuspension: true, isDoubleCrown: true },
];

export const DEFAULT_LOADOUT: PlayerLoadout = {
  riderId: 'mateo',
  bikeModelId: 'mtb-enduro',
  paintId: 'amber',
  wheelId: 'knobby-mtb',
  handlebarId: 'flat-trail',
  forkId: 'xc-120',
};
