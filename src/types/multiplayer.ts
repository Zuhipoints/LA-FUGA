import type { PlayerLoadout } from './customization';

export type PlayMode = 'solo' | 'multiplayer';
export type PhaseSize = 3 | 6 | 9 | 12;
export type TeamId = 'ambar' | 'esmeralda' | 'cobalto';
export type MatchStatus = 'waiting' | 'racing' | 'finished';

export const MULTIPLAYER_ENTRY_COST = 1000;
export const INITIAL_USER_COINS = 2500;

export const PHASE_OPTIONS: {
  size: PhaseSize;
  label: string;
  winnersLabel: string;
  prizes: number[];
}[] = [
  {
    size: 3,
    label: 'Fase 3 Jugadores',
    winnersLabel: '1 ganador · 1º: 3,000',
    prizes: [3000],
  },
  {
    size: 6,
    label: 'Fase 6 Jugadores',
    winnersLabel: '1 ganador · 1º: 5,000',
    prizes: [5000],
  },
  {
    size: 9,
    label: 'Fase 9 Jugadores',
    winnersLabel: '1 ganador · 1º: 8,000',
    prizes: [8000],
  },
  {
    size: 12,
    label: 'Fase 12 Jugadores',
    winnersLabel: '1 ganador · 1º: 11,000',
    prizes: [11000],
  },
];

export const TEAM_CONFIG: Record<
  TeamId,
  { id: TeamId; name: string; colorHex: string; badgeBg: string; borderClass: string }
> = {
  ambar: {
    id: 'ambar',
    name: 'Equipo Ámbar',
    colorHex: '#f59e0b',
    badgeBg: 'bg-amber-500/20 text-amber-300',
    borderClass: 'border-amber-400',
  },
  esmeralda: {
    id: 'esmeralda',
    name: 'Equipo Esmeralda',
    colorHex: '#10b981',
    badgeBg: 'bg-emerald-500/20 text-emerald-300',
    borderClass: 'border-emerald-400',
  },
  cobalto: {
    id: 'cobalto',
    name: 'Equipo Cobalto',
    colorHex: '#0ea5e9',
    badgeBg: 'bg-sky-500/20 text-sky-300',
    borderClass: 'border-sky-400',
  },
};

export function getPrizeForPlacement(phaseSize: PhaseSize, finishOrder: number): number {
  if (finishOrder !== 1) return 0;
  switch (phaseSize) {
    case 3:
      return 3000;
    case 6:
      return 5000;
    case 9:
      return 8000;
    case 12:
      return 11000;
    default:
      return 0;
  }
}

export const ADMIN_VALIDATOR_EMAIL = 'cristhiangriman001@gmail.com';

export const PAGOMOVIL_RECIPIENT = {
  bankCode: '0102',
  bankName: 'Banco de Venezuela',
  cedula: '20754001',
  phone: '04128064774',
} as const;

export interface CoinShopPackage {
  id: string;
  coins: number;
  priceUsd: string;
  priceUsdValue: number;
  badge?: string;
  bonusLabel?: string;
}

export const COIN_SHOP_PACKAGES: CoinShopPackage[] = [
  { id: 'pack-starter', coins: 2500, priceUsd: '$0.50', priceUsdValue: 0.5 },
  {
    id: 'pack-popular',
    coins: 7500,
    priceUsd: '$1.25',
    priceUsdValue: 1.25,
    badge: 'Popular',
    bonusLabel: '+20% extra',
  },
  {
    id: 'pack-pro',
    coins: 18000,
    priceUsd: '$2.50',
    priceUsdValue: 2.5,
    bonusLabel: '+30% extra',
  },
  {
    id: 'pack-elite',
    coins: 45000,
    priceUsd: '$5.00',
    priceUsdValue: 5.0,
    badge: 'Mejor Valor',
    bonusLabel: '+45% extra',
  },
  {
    id: 'pack-legend',
    coins: 120000,
    priceUsd: '$12.50',
    priceUsdValue: 12.5,
    bonusLabel: 'Máximo ahorro',
  },
];

export type PagoMovilStatus = 'pending' | 'approved' | 'rejected';

export interface PagoMovilRequestDoc {
  id: string;
  uid: string;
  playerName: string;
  packageId: string;
  coins: number;
  usdAmount: number;
  bcvRate: number;
  expectedBs: number;
  paidBs: number;
  senderPhoneLast4: string;
  referenceLast6: string;
  targetBank: string;
  targetCedula: string;
  targetPhone: string;
  status: PagoMovilStatus;
  rejectionReason: string;
  reviewedBy: string;
  createdAt?: unknown;
}

export interface LeaderboardEntryDoc {
  uid: string;
  playerName: string;
  bestTimeSeconds: number;
  bestDistanceMeters: number;
  bikeModelId: string;
}

export const DAILY_STREAK_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const DAILY_STREAK_RESET_WINDOW_MS = 48 * 60 * 60 * 1000;

export type UnlockedSkinPartKey =
  | 'vaquero:head'
  | 'vaquero:chest'
  | 'vaquero:legs'
  | 'vaquero:shoes';

export const DAILY_STREAK_MAX_DAYS = 15;

export interface DailyStreakDayReward {
  day: number;
  coins: number;
  skinPart?: UnlockedSkinPartKey;
  skinPartLabel?: string;
  paintId?: string;
  paintLabel?: string;
}

export const DAILY_STREAK_REWARDS: DailyStreakDayReward[] = [
  { day: 1, coins: 250 },
  {
    day: 2,
    coins: 400,
    skinPart: 'vaquero:shoes',
    skinPartLabel: 'Botas Vaqueras (Zapatos)',
  },
  {
    day: 3,
    coins: 550,
    paintId: 'streak-celeste',
    paintLabel: 'Pintura Celeste',
  },
  {
    day: 4,
    coins: 750,
    skinPart: 'vaquero:legs',
    skinPartLabel: 'Jeans + Hebilla Dorada (Pantalones)',
  },
  {
    day: 5,
    coins: 900,
    paintId: 'streak-lila',
    paintLabel: 'Pintura Lila',
  },
  {
    day: 6,
    coins: 1100,
    skinPart: 'vaquero:chest',
    skinPartLabel: 'Chaleco Cuero & Pañuelo (Pecho)',
  },
  {
    day: 7,
    coins: 1500,
    skinPart: 'vaquero:head',
    skinPartLabel: 'Sombrero Texano (Cabeza)',
  },
  {
    day: 8,
    coins: 1650,
    paintId: 'streak-rosado',
    paintLabel: 'Pintura Rosado',
  },
  { day: 9, coins: 1800 },
  {
    day: 10,
    coins: 2000,
    paintId: 'streak-purpura',
    paintLabel: 'Pintura Púrpura',
  },
  { day: 11, coins: 2200 },
  {
    day: 12,
    coins: 2500,
    paintId: 'streak-fucsia',
    paintLabel: 'Pintura Fucsia',
  },
  {
    day: 13,
    coins: 2800,
    paintId: 'streak-azul-blanco',
    paintLabel: 'Pintura Azul con Rayas Blancas',
  },
  { day: 14, coins: 3200 },
  {
    day: 15,
    coins: 5000,
    paintId: 'streak-negro-dorado',
    paintLabel: 'Pintura Negro con Rayas Doradas',
  },
];

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  customName?: string;
  coins: number;
  unlockedRiders: string[];
  unlockedBikes: string[];
  unlockedWheels: string[];
  unlockedHandlebars: string[];
  unlockedForks: string[];
  unlockedPaints: string[];
  unlockedSkinParts?: UnlockedSkinPartKey[];
  streakCount?: number;
  lastStreakClaimAt?: unknown;
  loadout: PlayerLoadout;
  activeMatchId: string;
  racesPlayed: number;
  racesWon: number;
}

export interface MatchRoomDoc {
  id: string;
  hostUid: string;
  cityId: string;
  cityName: string;
  phaseSize: PhaseSize;
  entryCost: number;
  status: MatchStatus;
  playerCount: number;
  readyCount: number;
  finishCount: number;
  winner1Uid: string;
  winner1Name: string;
  winner2Uid: string;
  winner2Name: string;
  winner3Uid: string;
  winner3Name: string;
}

export interface MatchPlayerDoc {
  uid: string;
  displayName: string;
  team: TeamId;
  slotIndex: number;
  loadout: PlayerLoadout;
  ready: boolean;
  entryPaid: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitchAngle: number;
  speed: number;
  checkpointIndex: number;
  elbowDir?: -1 | 0 | 1;
  elbowWide?: boolean;
  isSpinning360?: boolean;
  canThrowSeq?: number;
  bananaSeq?: number;
  bananaX?: number;
  bananaZ?: number;
  finished: boolean;
  finishOrder: number;
  finishTimeSeconds: number;
  rewardClaimed: boolean;
  abandoned: boolean;
}
