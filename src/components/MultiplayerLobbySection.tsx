import React, { useState } from 'react';
import { Check, CheckCircle2, Coins, Copy, ExternalLink, Hash, LogOut, RefreshCw, Users } from 'lucide-react';
import {
  getPrizeForPlacement,
  MULTIPLAYER_ENTRY_COST,
  PHASE_OPTIONS,
  TEAM_CONFIG,
  type MatchPlayerDoc,
  type MatchRoomDoc,
  type PhaseSize,
  type TeamId,
} from '../types/multiplayer';

interface MultiplayerLobbySectionProps {
  isAuthenticated: boolean;
  coins: number;
  selectedPhase: PhaseSize;
  selectedTeam: TeamId;
  waitingRooms: MatchRoomDoc[];
  activeMatch: MatchRoomDoc | null;
  matchPlayers: MatchPlayerDoc[];
  currentUid: string | null;
  busy: boolean;
  errorMsg: string | null;
  onSignIn: () => void;
  onSelectPhase: (phase: PhaseSize) => void;
  onSelectTeam: (team: TeamId) => void;
  onCreateRoom: () => void;
  onJoinRoom: (room: MatchRoomDoc) => void;
  onJoinByCode: (codeOrId: string) => void;
  onSwitchLobbyTeam: (team: TeamId) => void;
  onPayAndReady: () => void;
  onLeaveRoom: () => void;
  onRefreshRooms?: () => void;
  refreshingRooms?: boolean;
}

function getRoomCode(roomId: string): string {
  const parts = roomId.split('_');
  const tail = parts[parts.length - 1] || roomId;
  return tail.toUpperCase();
}

export const MultiplayerLobbySection: React.FC<MultiplayerLobbySectionProps> = ({
  isAuthenticated,
  coins,
  selectedPhase,
  selectedTeam,
  waitingRooms,
  activeMatch,
  matchPlayers,
  currentUid,
  busy,
  errorMsg,
  onSignIn,
  onSelectPhase,
  onSelectTeam,
  onCreateRoom,
  onJoinRoom,
  onJoinByCode,
  onSwitchLobbyTeam,
  onPayAndReady,
  onLeaveRoom,
  onRefreshRooms,
  refreshingRooms = false,
}) => {
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  if (!isAuthenticated) {
    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    const directUrl = typeof window !== 'undefined' ? window.location.href : '';

    return (
      <div className="space-y-3 bg-white/[0.03] border border-white/10 p-4 text-center">
        <Users className="w-6 h-6 text-amber-400 mx-auto" />
        <div className="space-y-1">
          <div className="text-sm font-display font-semibold uppercase tracking-wider text-white">
            Inicia sesión para Multijugador
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Conecta tu cuenta de Google para guardar tus monedas de oro, desbloqueos de tienda y competir en salas de 3, 6, 9 o 12 jugadores.
          </p>
          <p className="text-[11px] text-amber-300/90 leading-relaxed">
            Cada jugador en otra PC debe entrar con el enlace público compartido y permitir la ventana emergente de Google.
          </p>
        </div>
        {errorMsg && (
          <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 px-3 py-2 text-left break-words">
            {errorMsg}
          </div>
        )}
        <button
          type="button"
          onClick={onSignIn}
          disabled={busy}
          className="w-full py-2.5 px-4 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-display font-bold text-xs uppercase tracking-wider transition-colors"
        >
          {busy ? 'Abriendo Google...' : 'Entrar con Google'}
        </button>
        {(inIframe || Boolean(errorMsg)) && directUrl && (
          <a
            href={directUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2 px-3 bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/12 font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
            Si no abre Google, abrir en pestaña directa
          </a>
        )}
      </div>
    );
  }

  // Inside an active waiting room!
  if (activeMatch) {
    const me = matchPlayers.find((p) => p.uid === currentUid);
    const phaseInfo = PHASE_OPTIONS.find((p) => p.size === activeMatch.phaseSize) ?? PHASE_OPTIONS[0];
    const readyCount = matchPlayers.filter((p) => p.ready).length;
    const allSlotsFilled = matchPlayers.length >= activeMatch.phaseSize;
    const roomCode = getRoomCode(activeMatch.id);

    const handleCopyCode = () => {
      try {
        void navigator.clipboard?.writeText(roomCode);
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } catch {
        // Ignore clipboard errors in restricted browsers
      }
    };

    return (
      <div className="space-y-3">
        <div className="bg-slate-900 border border-amber-400/35 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-400">
                Sala · {phaseInfo.label}
              </div>
              <div className="text-[11px] text-slate-300 truncate">{activeMatch.cityName}</div>
            </div>
            <div className="text-right tabular-nums shrink-0">
              <div className="text-xs font-bold text-white">
                {matchPlayers.length} / {activeMatch.phaseSize} jugadores
              </div>
              <div className="text-[11px] text-emerald-400">
                {readyCount} / {activeMatch.phaseSize} listos
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Código de sala:</span>
              <strong className="font-mono text-amber-300 tracking-wider">{roomCode}</strong>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-semibold text-slate-200 flex items-center gap-1 transition-colors"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" /> Copiado
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-slate-300" /> Copiar
                </>
              )}
            </button>
          </div>

          <div className="text-[11px] text-slate-400 border-t border-white/10 pt-1.5">
            Premio único (1º Lugar):{' '}
            <strong className="text-emerald-300">
              {getPrizeForPlacement(activeMatch.phaseSize, 1).toLocaleString()} monedas
            </strong>{' '}
            · Inscripción: 1,000 monedas
          </div>
        </div>

        {/* Team selector before marking ready */}
        <div className="space-y-1.5">
          <div className="text-[11px] text-slate-400">
            Tu Equipo {me?.ready ? '(bloqueado al estar listo)' : '(elige antes de pagar)'}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(Object.keys(TEAM_CONFIG) as TeamId[]).map((tid) => {
              const t = TEAM_CONFIG[tid];
              const isMine = (me?.team ?? selectedTeam) === tid;
              return (
                <button
                  key={tid}
                  type="button"
                  disabled={busy || Boolean(me?.ready)}
                  onClick={() => onSwitchLobbyTeam(tid)}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                    isMine
                      ? `bg-slate-800 ${t.borderClass} text-white`
                      : 'bg-slate-900 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: t.colorHex }}
                  />
                  <span className="truncate">{t.name.replace('Equipo ', '')}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Roster */}
        <div className="space-y-1.5">
          {matchPlayers.map((p) => {
            const team = TEAM_CONFIG[p.team];
            return (
              <div
                key={p.uid}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-white/10 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: team.colorHex }}
                  />
                  <span className="text-slate-100 font-medium truncate">
                    {p.displayName}
                    {p.uid === currentUid ? ' (Tú)' : ''}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-semibold shrink-0 flex items-center gap-1 ${
                    p.ready ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {p.ready ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" /> Listo
                    </>
                  ) : (
                    'Esperando'
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {errorMsg && (
          <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2">
            {errorMsg}
          </div>
        )}

        <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-1.5">
          {allSlotsFilled
            ? 'Sala completa. La carrera iniciará automáticamente cuando todos estén listos.'
            : `Esperando ${activeMatch.phaseSize - matchPlayers.length} jugador(es) más con código ${roomCode}. Modificar bici bloqueado dentro de la partida.`}
        </div>

        <div className="flex items-center gap-2">
          {!me?.ready ? (
            <button
              type="button"
              disabled={busy || coins < MULTIPLAYER_ENTRY_COST}
              onClick={onPayAndReady}
              className="flex-1 py-2.5 px-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <Coins className="w-3.5 h-3.5" />
              Pagar {MULTIPLAYER_ENTRY_COST.toLocaleString()} y Listo
            </button>
          ) : (
            <div className="flex-1 py-2.5 px-3 bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-semibold text-xs rounded-xl text-center">
              Inscripción Pagada · Listo
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onLeaveRoom}
            className="px-3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 font-semibold text-xs rounded-xl transition-colors flex items-center gap-1 shrink-0"
            title="Salir de la sala (reembolsa inscripción si pagaste)"
          >
            <LogOut className="w-3.5 h-3.5 text-rose-400" />
            Salir
          </button>
        </div>
      </div>
    );
  }

  // Phase & Team selection + Join/Create room
  const activePhase = PHASE_OPTIONS.find((p) => p.size === selectedPhase) ?? PHASE_OPTIONS[0];
  const sortedRooms = [...waitingRooms].sort((a, b) => {
    const aMatchesPhase = a.phaseSize === selectedPhase ? 0 : 1;
    const bMatchesPhase = b.phaseSize === selectedPhase ? 0 : 1;
    if (aMatchesPhase !== bMatchesPhase) return aMatchesPhase - bMatchesPhase;
    return b.id.localeCompare(a.id);
  });

  return (
    <div className="space-y-3">
      {/* Phase selector (3 / 6 / 9 / 12) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
          <span>Fase Multijugador</span>
          <span className="text-amber-400 font-mono font-semibold">1,000 MONEDAS</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {PHASE_OPTIONS.map((ph) => {
            const active = ph.size === selectedPhase;
            return (
              <button
                key={ph.size}
                type="button"
                onClick={() => onSelectPhase(ph.size)}
                className={`py-2 px-1 border text-xs font-mono font-bold transition-colors tabular-nums ${
                  active
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-white/[0.03] text-slate-300 border-white/12 hover:border-white/25'
                }`}
              >
                {ph.size} JUG.
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-slate-200 bg-white/[0.03] border border-white/10 px-2.5 py-1.5">
          {activePhase.winnersLabel} monedas de oro
        </div>
      </div>

      {/* Team selector */}
      <div className="space-y-1.5">
        <div className="text-[11px] uppercase tracking-wider text-slate-400">Elige tu Equipo</div>
        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(TEAM_CONFIG) as TeamId[]).map((tid) => {
            const t = TEAM_CONFIG[tid];
            const active = selectedTeam === tid;
            return (
              <button
                key={tid}
                type="button"
                onClick={() => onSelectTeam(tid)}
                className={`px-2 py-2 border text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  active
                    ? `bg-white/[0.08] ${t.borderClass} text-white`
                    : 'bg-white/[0.02] border-white/12 text-slate-400 hover:text-white'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: t.colorHex }}
                />
                <span className="truncate">{t.name.replace('Equipo ', '')}</span>
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 px-3 py-2">
          {errorMsg}
        </div>
      )}

      <button
        type="button"
        disabled={busy || coins < MULTIPLAYER_ENTRY_COST}
        onClick={onCreateRoom}
        className="w-full py-2.5 px-4 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-display font-bold text-xs uppercase tracking-[0.12em] transition-colors"
      >
        {busy
          ? 'Creando Sala...'
          : coins < MULTIPLAYER_ENTRY_COST
          ? 'Necesitas 1,000 monedas para participar'
          : `Crear Sala · ${selectedPhase} Jugadores`}
      </button>

      {/* Join by room code */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onJoinByCode(roomCodeInput);
        }}
        className="flex items-center gap-1.5"
      >
        <input
          type="text"
          value={roomCodeInput}
          onChange={(e) => setRoomCodeInput(e.target.value)}
          placeholder="Código de sala (ej. 4K9A2B)"
          className="flex-1 min-w-0 bg-white/[0.04] border border-white/15 focus:border-amber-400 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none uppercase font-mono"
        />
        <button
          type="submit"
          disabled={busy || !roomCodeInput.trim()}
          className="px-3 py-1.5 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 text-slate-100 border border-white/15 font-semibold text-xs shrink-0 transition-colors"
        >
          Entrar
        </button>
      </form>

      {/* Open waiting rooms across all phases */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Salas abiertas ({sortedRooms.length})</span>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Todas las fases</span>
            {onRefreshRooms && (
              <button
                type="button"
                onClick={onRefreshRooms}
                disabled={refreshingRooms || busy}
                title="Actualizar salas abiertas"
                className="px-2 py-0.5 bg-white/[0.04] hover:bg-white/[0.1] border border-white/12 text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 text-amber-400 ${refreshingRooms ? 'animate-spin' : ''}`} />
                Actualizar
              </button>
            )}
          </div>
        </div>
        {sortedRooms.length === 0 ? (
          <div className="text-xs text-slate-500 bg-white/[0.02] border border-white/10 px-3 py-2.5 text-center">
            No hay salas en espera activas ahora mismo. Crea una sala y comparte el código.
          </div>
        ) : (
          <div className="space-y-2 max-h-40 overflow-y-auto pr-0.5">
            {sortedRooms.map((room) => {
              const code = getRoomCode(room.id);
              const isFull = room.playerCount >= room.phaseSize;
              return (
                <div
                  key={room.id}
                  className="flex items-center justify-between gap-2 bg-white/[0.03] border border-white/10 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono font-bold text-amber-300 shrink-0">
                        {room.phaseSize} JUG.
                      </span>
                      <span className="text-[11px] font-mono font-bold text-slate-200 truncate">
                        #{code}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                      {room.playerCount} / {room.phaseSize} jugadores · Listos: {room.readyCount}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || isFull}
                    onClick={() => onJoinRoom(room)}
                    className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-display font-bold text-[11px] uppercase tracking-wider shrink-0"
                  >
                    {isFull ? 'Llena' : 'Unirse'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
