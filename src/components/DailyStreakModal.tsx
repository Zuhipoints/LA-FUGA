import React from 'react';
import {
  Check,
  Clock,
  Coins,
  Flame,
  Gift,
  Lock,
  LogIn,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DAILY_STREAK_REWARDS,
  type UnlockedSkinPartKey,
} from '../types/multiplayer';
import type {
  DailyStreakClaimResult,
  DailyStreakStatus,
} from '../services/gameStore';

interface DailyStreakModalProps {
  open: boolean;
  isAuthenticated: boolean;
  coins: number;
  streakStatus: DailyStreakStatus;
  lastClaimResult: DailyStreakClaimResult | null;
  busy: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onClaimReward: () => void;
  onOpenMods: () => void;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
    secs
  ).padStart(2, '0')}`;
}

const VAQUERO_PIECES: {
  key: UnlockedSkinPartKey;
  zone: string;
  name: string;
  day: number;
}[] = [
  { key: 'vaquero:shoes', zone: 'Zapatos', name: 'Botas Vaqueras', day: 2 },
  { key: 'vaquero:legs', zone: 'Pantalones', name: 'Jeans + Hebilla Dorada', day: 4 },
  { key: 'vaquero:chest', zone: 'Pecho', name: 'Chaleco Cuero & Pañuelo', day: 6 },
  { key: 'vaquero:head', zone: 'Cabeza', name: 'Sombrero Texano', day: 7 },
];

export const DailyStreakModal: React.FC<DailyStreakModalProps> = ({
  open,
  isAuthenticated,
  coins,
  streakStatus,
  lastClaimResult,
  busy,
  errorMsg,
  onClose,
  onSignIn,
  onClaimReward,
  onOpenMods,
}) => {
  if (!open) return null;

  const unlockedSet = new Set<UnlockedSkinPartKey>(streakStatus.unlockedSkinParts);
  const unlockedVaqueroCount = VAQUERO_PIECES.filter((p) => unlockedSet.has(p.key)).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-streak-title"
    >
      <div className="w-full max-w-3xl max-h-[92dvh] bg-slate-900 border border-amber-400/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 bg-slate-950 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/45 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="daily-streak-title"
                className="text-base sm:text-lg font-bold font-display text-white truncate"
              >
                Racha Diaria · 24 Horas
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Conéctate cada día para ganar monedas y desbloquear la Skin Vaquero por partes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 bg-amber-500/15 border border-amber-400/40 rounded-lg flex items-center gap-1.5 text-xs font-bold text-amber-300 tabular-nums">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              <span>{isAuthenticated ? coins.toLocaleString() : '—'}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
              aria-label="Cerrar racha diaria"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-xl px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {lastClaimResult && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-emerald-200">
                  ¡Día {lastClaimResult.claimedDay} reclamado! +{lastClaimResult.coinsAwarded.toLocaleString()} monedas de oro
                </div>
                {lastClaimResult.unlockedPartLabel ? (
                  <div className="text-amber-200 font-semibold">
                    Nueva pieza Vaquero desbloqueada: {lastClaimResult.unlockedPartLabel}
                  </div>
                ) : (
                  <div className="text-emerald-300/90">
                    Vuelve en 24 horas para continuar tu racha y evitar que se reinicie.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Status Summary Banner */}
          <div className="p-3.5 rounded-xl bg-slate-950/85 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-white">
                  Racha actual: {isAuthenticated ? `${streakStatus.currentStreak} / 7 días` : 'Inicia sesión'}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold text-amber-300">
                  Vaquero: {unlockedVaqueroCount} / 4 piezas
                </span>
              </div>

              {!isAuthenticated ? (
                <p className="text-xs text-slate-400">
                  Entra con tu cuenta de Google para guardar tu progreso diario y reclamar tus premios.
                </p>
              ) : streakStatus.canClaimNow ? (
                <p className="text-xs text-emerald-300">
                  {streakStatus.wasResetByExpiry
                    ? 'Pasaron más de 48h sin conectarte: tu racha volvió al Día 1. ¡Reclama hoy para retomarla!'
                    : streakStatus.msUntilReset > 0
                    ? `¡Premio del Día ${streakStatus.nextDay} disponible! Reclámalo antes de ${formatCountdown(
                        streakStatus.msUntilReset
                      )} para no perder la racha.`
                    : `¡Tu premio del Día ${streakStatus.nextDay} está listo para reclamar!`}
                </p>
              ) : (
                <p className="text-xs text-sky-300 flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  Próximo premio (Día {streakStatus.nextDay}) en{' '}
                  <strong className="font-mono text-white">
                    {formatCountdown(streakStatus.msUntilNextClaim)}
                  </strong>
                </p>
              )}
            </div>

            {isAuthenticated && !streakStatus.canClaimNow && (
              <div className="text-[11px] text-slate-400 sm:text-right shrink-0">
                Ventana máxima: <strong className="text-slate-200">48h</strong>
                <div>Si faltas un día vuelve al Día 1</div>
              </div>
            )}
          </div>

          {/* 7-Day Reward Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {DAILY_STREAK_REWARDS.map((reward) => {
              const isClaimedInCycle =
                isAuthenticated && reward.day <= streakStatus.currentStreak;
              const isCurrentTarget = isAuthenticated && reward.day === streakStatus.nextDay;
              const isClaimableNow = isCurrentTarget && streakStatus.canClaimNow;
              const isNextWaiting = isCurrentTarget && !streakStatus.canClaimNow;
              const partAlreadyOwned = reward.skinPart ? unlockedSet.has(reward.skinPart) : false;

              return (
                <div
                  key={reward.day}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                    reward.day === 7 ? 'col-span-2 sm:col-span-2' : ''
                  } ${
                    isClaimableNow
                      ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/10'
                      : isClaimedInCycle
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : isNextWaiting
                      ? 'bg-slate-800/90 border-sky-400/60'
                      : 'bg-slate-950/75 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-200">
                      Día {reward.day}
                    </span>

                    {isClaimedInCycle ? (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                        <Check className="w-3 h-3" />
                        Listo
                      </span>
                    ) : isClaimableNow ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                        ¡Hoy!
                      </span>
                    ) : isNextWaiting ? (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                        En cola
                      </span>
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-amber-300 tabular-nums">
                      <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>+{reward.coins.toLocaleString()}</span>
                    </div>

                    {reward.skinPartLabel ? (
                      <div
                        className={`px-2 py-1.5 rounded-lg border text-[11px] leading-snug ${
                          partAlreadyOwned
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                            : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1">
                          <Gift className="w-3 h-3 shrink-0" />
                          <span>Pieza Vaquero</span>
                        </div>
                        <div className="text-[10px] opacity-95 mt-0.5">
                          {reward.skinPartLabel}
                          {partAlreadyOwned && !isClaimedInCycle ? ' (Ya obtenida)' : ''}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400">Bono de monedas</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Vaquero 4-Part Set Progress */}
          <div className="p-3.5 rounded-xl bg-slate-950/85 border border-amber-400/25 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="text-xs font-bold text-white">
                  Skin Vaquero por Partes (Gratuita en Racha)
                </div>
                <div className="text-[11px] text-slate-400">
                  Las piezas desbloqueadas quedan guardadas para siempre y puedes combinarlas en Modificaciones.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMods();
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-400/40 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <Sliders className="w-3.5 h-3.5" />
                {unlockedVaqueroCount > 0 ? 'Equipar en Modificaciones' : 'Previsualizar en 3D'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {VAQUERO_PIECES.map((piece) => {
                const owned = unlockedSet.has(piece.key);
                return (
                  <div
                    key={piece.key}
                    className={`px-2.5 py-2 rounded-lg border text-xs ${
                      owned
                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
                        : 'bg-slate-900/75 border-white/10 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>{piece.zone}</span>
                      <span className={owned ? 'text-emerald-300' : 'text-amber-300'}>
                        {owned ? 'Tuya' : `Día ${piece.day}`}
                      </span>
                    </div>
                    <div className="font-semibold text-[11px] mt-0.5 truncate">{piece.name}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-4 py-3 sm:px-6 bg-slate-950 border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
          {!isAuthenticated ? (
            <button
              type="button"
              onClick={onSignIn}
              disabled={busy}
              className="flex-1 sm:flex-none px-5 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs sm:text-sm rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <LogIn className="w-4 h-4" />
              Entrar con Google para Reclamar
            </button>
          ) : streakStatus.canClaimNow ? (
            <button
              type="button"
              onClick={onClaimReward}
              disabled={busy}
              className="flex-1 sm:flex-none px-5 py-2.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs sm:text-sm rounded-xl transition-colors flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20"
            >
              <Gift className="w-4 h-4" />
              {busy
                ? 'Reclamando...'
                : `Reclamar Día ${streakStatus.nextDay} (+${streakStatus.nextReward.coins.toLocaleString()} Monedas)`}
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="flex-1 sm:flex-none px-5 py-2.5 bg-slate-800 text-slate-300 border border-white/10 font-bold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 tabular-nums cursor-not-allowed"
            >
              <Clock className="w-4 h-4 text-sky-400" />
              Disponible en {formatCountdown(streakStatus.msUntilNextClaim)}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors shrink-0"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
