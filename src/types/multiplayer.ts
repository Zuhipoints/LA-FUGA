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
    winnersLabel: '1 ganador · 1º: 10,000',
    prizes: [10000],
  },
  {
    size: 6,
    label: 'Fase 6 Jugadores',
    winnersLabel: '3 ganadores · 10k / 7k / 4k',
    prizes: [10000, 7000, 4000],
  },
  {
    size: 9,
    label: 'Fase 9 Jugadores',
    winnersLabel: '3 ganadores · 10k / 7k / 4k',
    prizes: [10000, 7000, 4000],
  },
  {
    size: 12,
    label: 'Fase 12 Jugadores',
    winnersLabel: '3 ganadores · 10k / 7k / 4k',
    prizes: [10000, 7000, 4000],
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
  if (finishOrder === 1) return 10000;
  if (phaseSize > 3 && finishOrder === 2) return 7000;
  if (phaseSize > 3 && finishOrder === 3) return 4000;
  return 0;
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
  { id: 'pack-starter', coins: 2500, priceUsd: '$1.99', priceUsdValue: 1.99 },
  {
    id: 'pack-popular',
    coins: 7500,
    priceUsd: '$4.99',
    priceUsdValue: 4.99,
    badge: 'Popular',
    bonusLabel: '+15% extra',
  },
  {
    id: 'pack-pro',
    coins: 18000,
    priceUsd: '$9.99',
    priceUsdValue: 9.99,
    bonusLabel: '+25% extra',
  },
  {
    id: 'pack-elite',
    coins: 45000,
    priceUsd: '$19.99',
    priceUsdValue: 19.99,
    badge: 'Mejor Valor',
    bonusLabel: '+40% extra',
  },
  {
    id: 'pack-legend',
    coins: 120000,
    priceUsd: '$49.99',
    priceUsdValue: 49.99,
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
  finished: boolean;
  finishOrder: number;
  finishTimeSeconds: number;
  rewardClaimed: boolean;
  abandoned: boolean;
}
