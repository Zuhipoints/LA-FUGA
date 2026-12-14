import React from 'react';
import { CheckCircle2, Coins, LogOut, Users } from 'lucide-react';
import {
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
  onSwitchLobbyTeam: (team: TeamId) => void;
  onPayAndReady: () => void;
  onLeaveRoom: () => void;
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
  onSwitchLobbyTeam,
  onPayAndReady,
  onLeaveRoom,
}) => {
  if (!isAuthenticated) {
    return (
      <div className="space-y-3 bg-slate-900/80 border border-white/10 rounded-xl p-4 text-center">
        <Users className="w-6 h-6 text-amber-400 mx-auto" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-white">Inicia sesión para Multijugador</div>
          <p className="text-xs text-slate-400">
            Conecta tu cuenta de Google para guardar tus monedas de oro, desbloqueos de tienda y competir en salas de 3, 6, 9 o 12 jugadores.
          </p>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          disabled={busy}
          className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl transition-colors"
        >
          {busy ? 'Conectando...' : 'Entrar con Google'}
        </button>
      </div>
    );
  }

  // Inside an active waiting room!
  if (activeMatch) {
    const me = matchPlayers.find((p) => p.uid === currentUid);
    const phaseInfo = PHASE_OPTIONS.find((p) => p.size === activeMatch.phaseSize) ?? PHASE_OPTIONS[0];
    const readyCount = matchPlayers.filter((p) => p.ready).length;
    const allSlotsFilled = matchPlayers.length >= activeMatch.phaseSize;

    return (
      <div className="space-y-3">
        <div className="bg-slate-900 border border-amber-400/35 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-amber-400">
                Sala · {phaseInfo.label}
              </div>
              <div className="text-[11px] text-slate-300 truncate">{activeMatch.cityName}</div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-xs font-bold text-white">
                {matchPlayers.length} / {activeMatch.phaseSize} jugadores
              </div>
              <div className="text-[11px] text-emerald-400">
                {readyCount} / {activeMatch.phaseSize} listos
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 border-t border-white/10 pt-1.5">
            {activeMatch.phaseSize === 3
              ? 'Premio único: 1º Lugar 10,000 monedas · Inscripción: 1,000 monedas'
              : 'Premios: 1º 10,000 · 2º 7,000 · 3º 4,000 monedas · Inscripción: 1,000'}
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
            : `Esperando ${activeMatch.phaseSize - matchPlayers.length} jugador(es) más. Modificar bici bloqueado dentro de la partida.`}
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
  const filteredRooms = waitingRooms.filter((r) => r.phaseSize === selectedPhase);

  return (
    <div className="space-y-3">
      {/* Phase selector (3 / 6 / 9 / 12) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Fase Multijugador</span>
          <span className="text-amber-400 font-semibold">Entrada: 1,000 monedas</span>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {PHASE_OPTIONS.map((ph) => {
            const active = ph.size === selectedPhase;
            return (
              <button
                key={ph.size}
                type="button"
                onClick={() => onSelectPhase(ph.size)}
                className={`py-2 px-1 rounded-lg border text-xs font-bold transition-colors tabular-nums ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-900 text-slate-300 border-white/10 hover:border-white/25'
                }`}
              >
                {ph.size} Jug.
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-2.5 py-1.5">
          {activePhase.winnersLabel} monedas de oro
        </div>
      </div>

      {/* Team selector */}
      <div className="space-y-1.5">
        <div className="text-xs text-slate-400">Elige tu Equipo</div>
        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(TEAM_CONFIG) as TeamId[]).map((tid) => {
            const t = TEAM_CONFIG[tid];
            const active = selectedTeam === tid;
            return (
              <button
                key={tid}
                type="button"
                onClick={() => onSelectTeam(tid)}
                className={`px-2 py-2 rounded-lg border text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                  active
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

      {errorMsg && (
        <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2">
          {errorMsg}
        </div>
      )}

      <button
        type="button"
        disabled={busy || coins < MULTIPLAYER_ENTRY_COST}
        onClick={onCreateRoom}
        className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl transition-colors"
      >
        {busy
          ? 'Creando Sala...'
          : coins < MULTIPLAYER_ENTRY_COST
          ? 'Necesitas 1,000 monedas para participar'
          : `Crear Sala · Fase ${selectedPhase} Jugadores`}
      </button>

      {/* Open waiting rooms */}
      <div className="space-y-1.5">
        <div className="text-[11px] text-slate-400">
          Salas abiertas (Fase {selectedPhase})
        </div>
        {filteredRooms.length === 0 ? (
          <div className="text-xs text-slate-500 bg-slate-900/60 border border-white/10 rounded-lg px-3 py-2.5 text-center">
            No hay salas en espera de {selectedPhase} jugadores. Crea una para comenzar.
          </div>
        ) : (
          <div className="space-y-2">
            {filteredRooms.map((room) => (
              <div
                key={room.id}
                className="flex items-center justify-between gap-2 bg-slate-900 border border-white/10 rounded-lg px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{room.cityName}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    {room.playerCount} / {room.phaseSize} · Listos: {room.readyCount}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || room.playerCount >= room.phaseSize}
                  onClick={() => onJoinRoom(room)}
                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-lg shrink-0"
                >
                  Unirse
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
