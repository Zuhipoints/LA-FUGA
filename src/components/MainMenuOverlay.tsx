import React, { useState } from 'react';
import {
  Coins,
  Eye,
  EyeOff,
  Flame,
  Lock,
  LogIn,
  LogOut,
  Play,
  Plus,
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
}

type MenuTab = 'play' | 'ranking';

function formatRecordTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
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
  };

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex items-end md:items-center justify-center p-2.5 sm:p-4 md:p-5 lg:p-6">
      {/* Phone floating toggle in upper open showcase stage */}
      <button
        type="button"
        onClick={onToggleShowRider}
        className="md:hidden pointer-events-auto fixed top-3 right-3 z-30 px-3 py-1.5 bg-slate-950/90 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg shadow-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
      >
        {showRider ? (
          <EyeOff className="w-3.5 h-3.5 text-amber-400" />
        ) : (
          <Eye className="w-3.5 h-3.5 text-emerald-400" />
        )}
        {showRider ? 'Solo bici' : 'Ver ciclista'}
      </button>

      <div className="w-full max-w-[1020px] flex flex-col md:flex-row items-center justify-center gap-4 md:gap-6 lg:gap-10">
        <div className="pointer-events-auto w-full max-w-[460px] md:w-[410px] lg:w-[450px] max-h-[58dvh] md:max-h-[88dvh] bg-slate-950/92 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden shrink-0">
          {/* Title Branding + Gold Wallet & Account */}
          <div className="px-4 pt-3 pb-2.5 md:px-5 md:pt-4 md:pb-3 border-b border-white/10 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-medium text-amber-400 tracking-wide">
                  Circuito Cerrado · {city.name}
                </div>
                <h1 className="text-2xl md:text-3xl font-bold font-display tracking-tight text-white leading-tight">
                  LA FUGA
                </h1>
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5">
                  <div className="px-2.5 py-1 bg-amber-500/15 border border-amber-400/40 rounded-lg flex items-center gap-1.5 text-xs font-bold text-amber-300 tabular-nums">
                    <Coins className="w-3.5 h-3.5 text-amber-400" />
                    <span>{isAuthenticated ? coins.toLocaleString() : '—'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenCoinShop}
                    className="px-2 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap"
                    title="Abrir tienda de monedas"
                  >
                    <Plus className="w-3 h-3" />
                    Tienda
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={onOpenDailyStreak}
                    className={`relative px-2 py-1 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap border ${
                      isAuthenticated && streakStatus.canClaimNow
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-300 shadow-md shadow-amber-500/20'
                        : 'bg-slate-800/90 hover:bg-slate-700 text-amber-300 border-amber-400/40'
                    }`}
                    title="Ver racha diaria cada 24 horas y Skin Vaquero"
                  >
                    <Flame className="w-3 h-3 shrink-0" />
                    <span>
                      {isAuthenticated
                        ? streakStatus.canClaimNow
                          ? `Racha Día ${streakStatus.nextDay}`
                          : `Racha ${streakStatus.currentStreak}/15`
                        : 'Racha 24h'}
                    </span>
                    {isAuthenticated && streakStatus.canClaimNow && (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                      />
                    )}
                  </button>

                  {isAuthenticated ? (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 transition-colors"
                      title="Cerrar sesión"
                    >
                      <span className="max-w-[100px] truncate">{userDisplayName || 'Cuenta'}</span>
                      <LogOut className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignIn}
                      disabled={busy}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors"
                    >
                      <LogIn className="w-3 h-3 text-amber-400" />
                      Entrar
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Clean Main Navigation: Jugar + Modificaciones (Modal) + Ranking */}
          <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-slate-900/90 border-b border-white/10">
            <button
              type="button"
              onClick={() => handleSelectTab('play')}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                effectiveTab === 'play'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              Jugar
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
              className="py-2 px-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap bg-slate-800/80 hover:bg-slate-800 text-slate-100 border border-white/10 disabled:opacity-40"
            >
              {inMatchLock ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
              )}
              Modificaciones
            </button>
            <button
              type="button"
              disabled={inMatchLock}
              onClick={() => handleSelectTab('ranking')}
              title="Top 10 Ranking de Kilometraje y Récord de Vuelta"
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 ${
                effectiveTab === 'ranking'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              Ranking
            </button>
          </div>

          {/* Tab Content */}
          <div className="p-3.5 md:p-4 lg:p-5 overflow-y-auto space-y-3.5 flex-1">
            {errorMsg && (effectiveTab !== 'play' || playMode === 'solo') && !inMatchLock && (
              <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}
            {effectiveTab === 'play' && (
              <div className="space-y-3.5">
                {/* Solo vs Multijugador Switch */}
                {!inMatchLock && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-900 rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => onSelectPlayMode('solo')}
                      className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                        playMode === 'solo'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Solo Práctica
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectPlayMode('multiplayer')}
                      className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                        playMode === 'multiplayer'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      Multijugador
                    </button>
                  </div>
                )}

                {playMode === 'solo' && !inMatchLock ? (
                  <div className="space-y-3.5">
                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-400">Equipamiento Listo</div>
                      <div className="text-sm font-semibold text-white">
                        {selectedRider.name} · {selectedBike.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {selectedPaint.name} / {selectedWheel.name} / {selectedBar.name} /{' '}
                        {selectedFork.name}
                      </div>
                    </div>

                    {/* Performance Stats */}
                    <div className="space-y-2 pt-1">
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-slate-300 tabular-nums">
                          <span>Velocidad Punta</span>
                          <span className="font-mono text-white">{speedStat}</span>
                        </div>
                        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-sky-400" style={{ width: `${speedStat}%` }} />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-slate-300 tabular-nums">
                          <span>Tracción en Ascenso</span>
                          <span className="font-mono text-white">{climbStat}</span>
                        </div>
                        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-400" style={{ width: `${climbStat}%` }} />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-xs text-slate-300 tabular-nums">
                          <span>Agarre en Curvas</span>
                          <span className="font-mono text-white">{gripStat}</span>
                        </div>
                        <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-400"
                            style={{ width: `${gripStat}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-3 py-2">
                      Práctica libre gratuita · Sin costo ni recompensa en monedas
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={onStartSoloPractice}
                        className="w-full py-3 px-5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        Iniciar Solo Práctica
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
                  />
                )}
              </div>
            )}

            {/* TOP 10 RANKING LEADERBOARD */}
            {effectiveTab === 'ranking' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Top 10 · Mejor Kilometraje y Vuelta</span>
                  <span className="text-amber-400 font-semibold">Circuito 3.4 km</span>
                </div>

                {!isAuthenticated ? (
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-white/10 text-center space-y-2.5">
                    <p className="text-xs text-slate-300">
                      Entra con tu cuenta de Google para ver el Ranking Top 10 y registrar tus
                      récords de vuelta.
                    </p>
                    <button
                      type="button"
                      onClick={onSignIn}
                      disabled={busy}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg inline-flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Entrar con Google
                    </button>
                  </div>
                ) : leaderboardEntries.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-900/80 border border-white/10 text-center text-xs text-slate-400">
                    Todavía no hay tiempos registrados. ¡Completa el circuito para inaugurar el
                    Top 10!
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {leaderboardEntries.map((entry, idx) => {
                      const isMe = entry.uid === currentUid;
                      const bikeName =
                        BIKE_MODELS.find((b) => b.id === entry.bikeModelId)?.name ??
                        entry.bikeModelId;
                      return (
                        <div
                          key={entry.uid}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2.5 text-xs ${
                            isMe
                              ? 'bg-amber-500/15 border-amber-400/60'
                              : 'bg-slate-900/75 border-white/10'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-lg font-bold font-mono flex items-center justify-center shrink-0 text-[11px] ${
                                idx === 0
                                  ? 'bg-amber-400 text-slate-950'
                                  : idx === 1
                                  ? 'bg-slate-300 text-slate-950'
                                  : idx === 2
                                  ? 'bg-orange-400 text-slate-950'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {entry.playerName}
                                {isMe && (
                                  <span className="ml-1.5 text-[10px] text-amber-300 font-normal">
                                    (Tú)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {bikeName} · {(entry.bestDistanceMeters / 1000).toFixed(2)} km
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-emerald-300 tabular-nums">
                              {formatRecordTime(entry.bestTimeSeconds)}
                            </div>
                            <div className="text-[10px] text-slate-400">Récord vuelta</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer CTA inside Shop/Garage tabs */}
          {effectiveTab !== 'play' && (
            <div className="px-4 py-2.5 md:px-5 md:py-3 border-t border-white/10 bg-slate-900/80 flex items-center justify-between gap-2">
              {!isAuthenticated ? (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Entrar con Google para Comprar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab('play')}
                  className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Ir a Jugar
                </button>
              )}
            </div>
          )}
        </div>

        {/* Open 3D Showcase Stage beside Centered Menu (Tablet & Desktop) */}
        <div className="hidden md:flex flex-1 min-h-[380px] lg:min-h-[430px] flex-col justify-end items-center pb-2 pointer-events-none">
          <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-3.5 py-2 lg:px-4 lg:py-2.5 shadow-xl flex items-center gap-3 lg:gap-4 max-w-full">
            <div className="text-xs text-slate-300 truncate">
              <span className="font-semibold text-white">{selectedBike.name}</span>
              <span aria-hidden="true" className="mx-1.5 lg:mx-2 text-slate-500">
                ·
              </span>
              <span className="hidden lg:inline">{selectedWheel.name}</span>
              <span aria-hidden="true" className="hidden lg:inline mx-2 text-slate-500">
                ·
              </span>
              <span className="hidden xl:inline">{selectedBar.name}</span>
            </div>
            <button
              type="button"
              onClick={onToggleShowRider}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/10 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {showRider ? (
                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
              )}
              {showRider ? 'Ocultar ciclista' : 'Ver ciclista'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
