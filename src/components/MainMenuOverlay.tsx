import React, { useState } from 'react';
import {
  ChevronRight,
  Coins,
  Eye,
  EyeOff,
  Flame,
  Lock,
  LogIn,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Sliders,
  Trophy,
  Users,
} from 'lucide-react';
import {
  BIKE_MODELS,
  FORK_OPTIONS,
  HANDLEBAR_OPTIONS,
  PAINT_FINISHES,
  RIDER_PRESETS,
  WHEEL_OPTIONS,
  type PlayerLoadout,
} from '../types/customization';
import type { CityWorldData } from '../types/city';
import type {
  LeaderboardEntryDoc,
  MatchPlayerDoc,
  MatchRoomDoc,
  PhaseSize,
  PlayMode,
  TeamId,
  UserProfileDoc,
} from '../types/multiplayer';
import { MultiplayerLobbySection } from './MultiplayerLobbySection';
import type { DailyStreakStatus } from '../services/gameStore';

interface MainMenuOverlayProps {
  city: CityWorldData;
  equippedLoadout: PlayerLoadout;
  showRider: boolean;
  isAuthenticated: boolean;
  userDisplayName: string | null;
  profile: UserProfileDoc | null;
  playMode: PlayMode;
  selectedPhase: PhaseSize;
  selectedTeam: TeamId;
  waitingRooms: MatchRoomDoc[];
  activeMatch: MatchRoomDoc | null;
  matchPlayers: MatchPlayerDoc[];
  leaderboardEntries: LeaderboardEntryDoc[];
  currentUid: string | null;
  busy: boolean;
  errorMsg: string | null;
  onToggleShowRider: () => void;
  onSelectPlayMode: (mode: PlayMode) => void;
  onStartSoloPractice: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectPhase: (phase: PhaseSize) => void;
  onSelectTeam: (team: TeamId) => void;
  onCreateRoom: () => void;
  onJoinRoom: (room: MatchRoomDoc) => void;
  onJoinByCode: (codeOrId: string) => void;
  onSwitchLobbyTeam: (team: TeamId) => void;
  onPayAndReady: () => void;
  onLeaveRoom: () => void;
  onOpenCoinShop: () => void;
  onOpenMods: () => void;
  streakStatus: DailyStreakStatus;
  onOpenDailyStreak: () => void;
  onRefreshRooms?: () => void;
  refreshingRooms?: boolean;
  onOpenRankingTab?: () => void;
  onRefreshLeaderboard?: () => void;
  refreshingLeaderboard?: boolean;
}

type MenuTab = 'play' | 'ranking';

function formatRecordTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function SegmentedStatBar({ label, value }: { label: string; value: number }) {
  const segments = 5;
  const filledFloat = Math.max(0, Math.min(segments, (value / 100) * segments));
  const fullCount = Math.floor(filledFloat);
  const partialRatio = filledFloat - fullCount;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-[11px] uppercase tracking-[0.12em]">
        <span className="text-slate-300 font-medium">{label}</span>
        <span className="font-mono font-semibold text-white tabular-nums">{value}</span>
      </div>
      <div className="grid grid-cols-5 gap-1">
        {Array.from({ length: segments }).map((_, idx) => {
          const fillPct =
            idx < fullCount ? 100 : idx === fullCount ? Math.round(partialRatio * 100) : 0;
          return (
            <div key={idx} className="h-1.5 bg-white/12 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-300"
                style={{ width: `${fillPct}%` }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const MainMenuOverlay: React.FC<MainMenuOverlayProps> = ({
  city,
  equippedLoadout,
  showRider,
  isAuthenticated,
  userDisplayName,
  profile,
  playMode,
  selectedPhase,
  selectedTeam,
  waitingRooms,
  activeMatch,
  matchPlayers,
  leaderboardEntries,
  currentUid,
  busy,
  errorMsg,
  onToggleShowRider,
  onSelectPlayMode,
  onStartSoloPractice,
  onSignIn,
  onSignOut,
  onSelectPhase,
  onSelectTeam,
  onCreateRoom,
  onJoinRoom,
  onJoinByCode,
  onSwitchLobbyTeam,
  onPayAndReady,
  onLeaveRoom,
  onOpenCoinShop,
  onOpenMods,
  streakStatus,
  onOpenDailyStreak,
  onRefreshRooms,
  refreshingRooms = false,
  onOpenRankingTab,
  onRefreshLeaderboard,
  refreshingLeaderboard = false,
}) => {
  const [activeTab, setActiveTab] = useState<MenuTab>('play');

  const inMatchLock = Boolean(activeMatch);
  const effectiveTab: MenuTab = inMatchLock ? 'play' : activeTab;
  const coins = profile?.coins ?? 0;

  const selectedRider =
    RIDER_PRESETS.find((r) => r.id === equippedLoadout.riderId) ?? RIDER_PRESETS[0];
  const selectedBike =
    BIKE_MODELS.find((b) => b.id === equippedLoadout.bikeModelId) ?? BIKE_MODELS[0];
  const selectedWheel =
    WHEEL_OPTIONS.find((w) => w.id === equippedLoadout.wheelId) ?? WHEEL_OPTIONS[0];
  const selectedBar =
    HANDLEBAR_OPTIONS.find((h) => h.id === equippedLoadout.handlebarId) ??
    HANDLEBAR_OPTIONS[0];
  const selectedFork =
    FORK_OPTIONS.find((f) => f.id === equippedLoadout.forkId) ?? FORK_OPTIONS[0];
  const selectedPaint =
    PAINT_FINISHES.find((p) => p.id === equippedLoadout.paintId) ?? PAINT_FINISHES[0];

  const speedStat = Math.min(100, Math.round(selectedBike.speedBonus * 80));
  const climbStat = Math.min(100, Math.round(selectedBike.climbBonus * 82));
  const gripStat = Math.min(100, Math.round(selectedWheel.gripBonus * 84));

  const handleSelectTab = (tab: MenuTab) => {
    if (inMatchLock && tab !== 'play') return;
    setActiveTab(tab);
    if (tab === 'ranking') {
      onOpenRankingTab?.();
    }
  };

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between">
      {/* Subtle architectural edge vignette for readable typography without blocking 3D showcase */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#070a10]/85 via-[#070a10]/35 to-transparent"
      />
      <div
        aria-hidden="true"
        className="hidden md:block absolute inset-y-0 left-0 w-[440px] bg-gradient-to-r from-[#070a10]/70 via-[#070a10]/25 to-transparent"
      />

      {/* TOP BROADCAST UTILITY BAR (3 clean architectural zones, zero floating card clutter) */}
      <header className="relative z-10 pointer-events-auto bg-[#090d14]/92 border-b border-white/10 px-3 sm:px-5 lg:px-8">
        <div className="max-w-[1440px] mx-auto h-14 flex items-center justify-between gap-3">
          {/* Left Zone: Brand Wordmark + Circuit Tag */}
          <div className="flex items-center gap-3.5 min-w-0">
            <h1 className="font-display italic font-bold text-xl sm:text-2xl tracking-[0.12em] uppercase text-white leading-none shrink-0">
              LA <span className="text-amber-400">FUGA</span>
            </h1>
            <span aria-hidden="true" className="hidden lg:block h-4 w-px bg-white/15 shrink-0" />
            <div className="hidden lg:flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-slate-400 truncate">
              <span className="text-slate-200 font-medium truncate">{city.name}</span>
              <span aria-hidden="true" className="text-slate-600">
                /
              </span>
              <span className="font-mono tabular-nums text-slate-400">3.4 KM</span>
            </div>
          </div>

          {/* Center Zone (Desktop): Architectural Navigation Tabs */}
          <nav
            aria-label="Menú principal"
            className="hidden md:flex items-stretch h-14 gap-1 lg:gap-2"
          >
            <button
              type="button"
              onClick={() => handleSelectTab('play')}
              className={`px-3.5 lg:px-4 h-full text-xs font-display font-semibold uppercase tracking-[0.14em] border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                effectiveTab === 'play'
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Play className="w-3.5 h-3.5 text-amber-400" />
              Carrera
            </button>
            <button
              type="button"
              disabled={inMatchLock}
              onClick={onOpenMods}
              title={
                inMatchLock
                  ? 'Solo puedes modificar fuera de la partida'
                  : 'Personalizar Personaje, Bicicleta y Piezas'
              }
              className="px-3.5 lg:px-4 h-full text-xs font-display font-semibold uppercase tracking-[0.14em] border-b-2 border-transparent text-slate-300 hover:text-white hover:border-white/30 transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
            >
              {inMatchLock ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
              )}
              Garaje y Skins
            </button>
            <button
              type="button"
              disabled={inMatchLock}
              onClick={() => handleSelectTab('ranking')}
              className={`px-3.5 lg:px-4 h-full text-xs font-display font-semibold uppercase tracking-[0.14em] border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 ${
                effectiveTab === 'ranking'
                  ? 'border-amber-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              Ranking
            </button>
          </nav>

          {/* Right Zone: Coins, Streak, Account */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Wallet & Shop */}
            <div className="flex items-center border border-white/12 bg-white/[0.03] divide-x divide-white/12">
              <div className="px-2.5 py-1.5 flex items-center gap-1.5 text-xs font-mono font-semibold text-amber-300 tabular-nums">
                <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{isAuthenticated ? coins.toLocaleString() : '—'}</span>
              </div>
              <button
                type="button"
                onClick={onOpenCoinShop}
                className="px-2 sm:px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-200 hover:text-amber-300 hover:bg-white/[0.04] transition-colors flex items-center gap-1 whitespace-nowrap"
                title="Abrir tienda de monedas"
              >
                <Plus className="w-3 h-3 text-amber-400" />
                <span className="hidden sm:inline">Tienda</span>
              </button>
            </div>

            {/* Daily Streak */}
            <button
              type="button"
              onClick={onOpenDailyStreak}
              className={`px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                isAuthenticated && streakStatus.canClaimNow
                  ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 border-amber-300'
                  : 'bg-white/[0.03] hover:bg-white/[0.07] text-slate-200 border-white/12'
              }`}
              title="Racha diaria 24h y recompensas"
            >
              <Flame
                className={`w-3.5 h-3.5 shrink-0 ${
                  isAuthenticated && streakStatus.canClaimNow ? 'text-slate-950' : 'text-amber-400'
                }`}
              />
              <span className="tabular-nums">
                {isAuthenticated
                  ? streakStatus.canClaimNow
                    ? `Día ${streakStatus.nextDay}`
                    : `${streakStatus.currentStreak}/15`
                  : 'Racha'}
              </span>
            </button>

            {/* Account */}
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1.5 border border-white/12 bg-white/[0.03] hover:bg-white/[0.07] text-xs text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors"
                title="Cerrar sesión"
              >
                <span className="hidden sm:inline max-w-[96px] truncate font-medium">
                  {userDisplayName || 'Piloto'}
                </span>
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                disabled={busy}
                className="px-3 py-1.5 bg-white/[0.06] hover:bg-white/12 border border-white/15 text-slate-100 text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 text-amber-400" />
                Entrar
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Sub-Nav */}
        <div className="md:hidden grid grid-cols-3 border-t border-white/10 -mx-3 sm:-mx-5">
          <button
            type="button"
            onClick={() => handleSelectTab('play')}
            className={`py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] border-b-2 flex items-center justify-center gap-1.5 ${
              effectiveTab === 'play'
                ? 'border-amber-400 text-white bg-white/[0.04]'
                : 'border-transparent text-slate-400'
            }`}
          >
            <Play className="w-3 h-3 text-amber-400" />
            Carrera
          </button>
          <button
            type="button"
            disabled={inMatchLock}
            onClick={onOpenMods}
            className="py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] border-b-2 border-transparent text-slate-300 flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            {inMatchLock ? (
              <Lock className="w-3 h-3 text-amber-400" />
            ) : (
              <Sliders className="w-3 h-3 text-amber-400" />
            )}
            Garaje
          </button>
          <button
            type="button"
            disabled={inMatchLock}
            onClick={() => handleSelectTab('ranking')}
            className={`py-2 text-[11px] font-display font-semibold uppercase tracking-[0.12em] border-b-2 flex items-center justify-center gap-1.5 disabled:opacity-40 ${
              effectiveTab === 'ranking'
                ? 'border-amber-400 text-white bg-white/[0.04]'
                : 'border-transparent text-slate-400'
            }`}
          >
            <Trophy className="w-3 h-3 text-amber-400" />
            Ranking
          </button>
        </div>
      </header>

      {/* Mobile Upper-Right Showcase Rider Visibility Toggle */}
      <button
        type="button"
        onClick={onToggleShowRider}
        className="md:hidden pointer-events-auto fixed top-[104px] right-3 z-20 px-2.5 py-1.5 bg-[#090d14]/90 hover:bg-[#111827] text-slate-200 border border-white/15 text-[11px] font-semibold uppercase tracking-wider transition-colors flex items-center gap-1.5"
      >
        {showRider ? (
          <EyeOff className="w-3.5 h-3.5 text-amber-400" />
        ) : (
          <Eye className="w-3.5 h-3.5 text-amber-400" />
        )}
        {showRider ? 'Solo bici' : 'Ver ciclista'}
      </button>

      {/* MAIN STUDIO WORKSPACE: Left Docked Operations Blade + Open Center-Right 3D Stage */}
      <div className="relative z-10 flex-1 flex flex-col md:flex-row items-stretch md:items-center justify-end md:justify-between px-0 sm:px-4 md:px-5 lg:px-8 pb-0 sm:pb-4 md:pb-6 pt-2 overflow-hidden">
        {/* LEFT ARCHITECTURAL OPERATIONS PANEL */}
        <aside className="pointer-events-auto w-full md:w-[375px] lg:w-[405px] max-h-[50dvh] md:max-h-[calc(100dvh-108px)] bg-[#090d14]/92 border-t md:border border-white/12 shadow-2xl flex flex-col overflow-hidden shrink-0">
          {effectiveTab === 'play' ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Sleek Mode Selector Header */}
              {!inMatchLock && (
                <div className="grid grid-cols-2 border-b border-white/10 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectPlayMode('solo')}
                    className={`py-2.5 px-3 text-[11px] font-display font-semibold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5 border-b-2 ${
                      playMode === 'solo'
                        ? 'border-amber-400 bg-white/[0.05] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 text-amber-400" />
                    Solo Práctica
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectPlayMode('multiplayer')}
                    className={`py-2.5 px-3 text-[11px] font-display font-semibold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5 border-b-2 ${
                      playMode === 'multiplayer'
                        ? 'border-amber-400 bg-white/[0.05] text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-amber-400" />
                    Multijugador
                  </button>
                </div>
              )}

              <div className="p-4 lg:p-5 overflow-y-auto space-y-4 flex-1">
                {errorMsg && playMode === 'solo' && !inMatchLock && (
                  <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 px-3 py-2">
                    {errorMsg}
                  </div>
                )}

                {playMode === 'solo' && !inMatchLock ? (
                  <div className="space-y-4">
                    <div>
                      <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-amber-400">
                        Sesión Lista · Circuito Abierto
                      </div>
                      <h2 className="mt-1 font-display font-bold text-lg text-white tracking-wide">
                        {selectedRider.name}
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {selectedRider.role} · {city.name}
                      </p>
                    </div>

                    {/* Clean Hairline Spec Rows */}
                    <div className="border-y border-white/10 divide-y divide-white/10 text-xs">
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-400 uppercase tracking-[0.1em] text-[10px]">
                          Bicicleta
                        </span>
                        <span className="font-semibold text-white truncate">
                          {selectedBike.name}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-400 uppercase tracking-[0.1em] text-[10px]">
                          Configuración
                        </span>
                        <span className="text-slate-200 truncate">
                          {selectedPaint.name} · {selectedWheel.name}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-2">
                        <span className="text-slate-400 uppercase tracking-[0.1em] text-[10px]">
                          Modalidad
                        </span>
                        <span className="text-slate-300">Práctica libre · Sin apuesta</span>
                      </div>
                    </div>

                    {/* Mobile Spec Bars (Desktop shows these prominently bottom-right of showcase) */}
                    <div className="md:hidden grid grid-cols-3 gap-2 pt-0.5">
                      <div className="border border-white/10 bg-white/[0.02] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-400">
                          Velocidad
                        </div>
                        <div className="font-mono font-bold text-sm text-amber-400 tabular-nums">
                          {speedStat}
                        </div>
                      </div>
                      <div className="border border-white/10 bg-white/[0.02] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-400">
                          Tracción
                        </div>
                        <div className="font-mono font-bold text-sm text-white tabular-nums">
                          {climbStat}
                        </div>
                      </div>
                      <div className="border border-white/10 bg-white/[0.02] px-2.5 py-2">
                        <div className="text-[9px] uppercase tracking-wider text-slate-400">
                          Agarre
                        </div>
                        <div className="font-mono font-bold text-sm text-white tabular-nums">
                          {gripStat}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        onClick={onStartSoloPractice}
                        className="w-full py-3.5 px-5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-sm uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-2 whitespace-nowrap shadow-lg"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        Iniciar Práctica
                      </button>

                      <button
                        type="button"
                        onClick={onOpenMods}
                        className="w-full py-2.5 px-4 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 border border-white/12 text-xs font-semibold uppercase tracking-[0.12em] transition-colors flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2">
                          <Sliders className="w-3.5 h-3.5 text-amber-400" />
                          Personalizar Bici y Piloto
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <MultiplayerLobbySection
                    isAuthenticated={isAuthenticated}
                    coins={coins}
                    selectedPhase={selectedPhase}
                    selectedTeam={selectedTeam}
                    waitingRooms={waitingRooms}
                    activeMatch={activeMatch}
                    matchPlayers={matchPlayers}
                    currentUid={currentUid}
                    busy={busy}
                    errorMsg={errorMsg}
                    onSignIn={onSignIn}
                    onSelectPhase={onSelectPhase}
                    onSelectTeam={onSelectTeam}
                    onCreateRoom={onCreateRoom}
                    onJoinRoom={onJoinRoom}
                    onJoinByCode={onJoinByCode}
                    onSwitchLobbyTeam={onSwitchLobbyTeam}
                    onPayAndReady={onPayAndReady}
                    onLeaveRoom={onLeaveRoom}
                    onRefreshRooms={onRefreshRooms}
                    refreshingRooms={refreshingRooms}
                  />
                )}
              </div>
            </div>
          ) : (
            /* RANKING LEADERBOARD VIEW */
            <div className="flex flex-col flex-1 min-h-0">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
                <span className="text-[11px] font-display font-semibold uppercase tracking-[0.14em] text-white">
                  Top 10 Circuito
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-amber-400 tabular-nums">3.4 KM</span>
                  {onRefreshLeaderboard && isAuthenticated && (
                    <button
                      type="button"
                      onClick={onRefreshLeaderboard}
                      disabled={refreshingLeaderboard}
                      title="Actualizar tabla de récords"
                      className="px-2 py-0.5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/12 text-[11px] text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 text-amber-400 ${
                          refreshingLeaderboard ? 'animate-spin' : ''
                        }`}
                      />
                      Actualizar
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 overflow-y-auto space-y-2 flex-1">
                {errorMsg && (
                  <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 px-3 py-2">
                    {errorMsg}
                  </div>
                )}

                {!isAuthenticated ? (
                  <div className="p-4 border border-white/10 bg-white/[0.02] text-center space-y-3">
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Inicia sesión con Google para consultar los récords oficiales de vuelta y
                      registrar tus tiempos.
                    </p>
                    <button
                      type="button"
                      onClick={onSignIn}
                      disabled={busy}
                      className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Entrar con Google
                    </button>
                  </div>
                ) : leaderboardEntries.length === 0 ? (
                  <div className="p-4 border border-white/10 bg-white/[0.02] text-center text-xs text-slate-400">
                    Aún no hay tiempos registrados. Completa el circuito para fijar el primer récord.
                  </div>
                ) : (
                  <div className="divide-y divide-white/10 border border-white/10">
                    {leaderboardEntries.map((entry, idx) => {
                      const isMe = entry.uid === currentUid;
                      const bikeName =
                        BIKE_MODELS.find((b) => b.id === entry.bikeModelId)?.name ??
                        entry.bikeModelId;
                      return (
                        <div
                          key={entry.uid}
                          className={`px-3 py-2.5 flex items-center justify-between gap-2.5 text-xs ${
                            isMe ? 'bg-amber-400/12' : 'bg-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 font-mono font-bold flex items-center justify-center shrink-0 text-[11px] tabular-nums ${
                                idx === 0
                                  ? 'bg-amber-400 text-slate-950'
                                  : idx < 3
                                  ? 'bg-white/15 text-white'
                                  : 'bg-white/5 text-slate-400'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {entry.playerName}
                                {isMe && (
                                  <span className="ml-1.5 text-[10px] text-amber-400 font-mono">
                                    (TÚ)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {bikeName} · {(entry.bestDistanceMeters / 1000).toFixed(2)} km
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-amber-300 tabular-nums">
                              {formatRecordTime(entry.bestTimeSeconds)}
                            </div>
                            <div className="text-[10px] text-slate-500 uppercase tracking-wider">
                              Vuelta
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-3.5 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleSelectTab('play')}
                  className="w-full py-2.5 px-4 bg-amber-400 hover:bg-amber-300 text-slate-950 font-display font-bold text-xs uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Volver a Carrera
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* BOTTOM-RIGHT AAA SPEC TELEMETRY PANEL ON OPEN 3D STAGE (Desktop & Tablet) */}
        <div className="hidden md:flex flex-col items-end justify-end self-end pointer-events-none">
          <div className="pointer-events-auto w-[300px] lg:w-[335px] bg-[#090d14]/90 border border-white/12 border-t-2 border-t-amber-400 p-4 shadow-2xl space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display italic font-bold text-base lg:text-lg text-amber-400 tracking-wide truncate">
                  {selectedBike.name}
                </h3>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {selectedPaint.name} · {selectedBar.name} · {selectedFork.name}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <SegmentedStatBar label="Velocidad Punta" value={speedStat} />
              <SegmentedStatBar label="Tracción" value={climbStat} />
              <SegmentedStatBar label="Agarre" value={gripStat} />
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={inMatchLock}
                onClick={onOpenMods}
                className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300 hover:text-amber-300 transition-colors flex items-center gap-1.5 disabled:opacity-40"
              >
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                Garaje
              </button>

              <button
                type="button"
                onClick={onToggleShowRider}
                className="px-2.5 py-1 bg-white/[0.04] hover:bg-white/[0.08] border border-white/12 text-slate-200 text-[11px] font-semibold uppercase tracking-wider transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                {showRider ? (
                  <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Eye className="w-3.5 h-3.5 text-amber-400" />
                )}
                {showRider ? 'Solo bici' : 'Ver ciclista'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
