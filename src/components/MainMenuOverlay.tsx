import React, { useState } from 'react';
import { Bike, Eye, EyeOff, MapPin, Play, Sliders, User } from 'lucide-react';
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

interface MainMenuOverlayProps {
  city: CityWorldData;
  loadout: PlayerLoadout;
  showRider: boolean;
  onToggleShowRider: () => void;
  onChangeLoadout: (next: PlayerLoadout) => void;
  onStartRace: () => void;
  onOpenCitySelector: () => void;
}

type MenuTab = 'play' | 'rider' | 'bike' | 'mods';

export const MainMenuOverlay: React.FC<MainMenuOverlayProps> = ({
  city,
  loadout,
  showRider,
  onToggleShowRider,
  onChangeLoadout,
  onStartRace,
  onOpenCitySelector,
}) => {
  const [activeTab, setActiveTab] = useState<MenuTab>('play');

  const selectedRider = RIDER_PRESETS.find((r) => r.id === loadout.riderId) ?? RIDER_PRESETS[0];
  const selectedBike = BIKE_MODELS.find((b) => b.id === loadout.bikeModelId) ?? BIKE_MODELS[0];
  const selectedWheel = WHEEL_OPTIONS.find((w) => w.id === loadout.wheelId) ?? WHEEL_OPTIONS[0];
  const selectedBar =
    HANDLEBAR_OPTIONS.find((h) => h.id === loadout.handlebarId) ?? HANDLEBAR_OPTIONS[0];
  const selectedFork = FORK_OPTIONS.find((f) => f.id === loadout.forkId) ?? FORK_OPTIONS[0];
  const selectedPaint = PAINT_FINISHES.find((p) => p.id === loadout.paintId) ?? PAINT_FINISHES[0];

  // Derived 0-100 performance bars
  const speedStat = Math.min(100, Math.round(selectedBike.speedBonus * 80));
  const climbStat = Math.min(100, Math.round(selectedBike.climbBonus * 82));
  const gripStat = Math.min(100, Math.round(selectedWheel.gripBonus * 84));

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex items-end lg:items-center justify-center p-2.5 sm:p-4 lg:p-6">
      {/* Mobile floating toggle in upper open showcase stage */}
      <button
        type="button"
        onClick={onToggleShowRider}
        className="lg:hidden pointer-events-auto fixed top-3 right-3 z-30 px-3 py-1.5 bg-slate-950/90 hover:bg-slate-900 text-slate-100 border border-white/15 text-xs font-medium rounded-lg shadow-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
      >
        {showRider ? <EyeOff className="w-3.5 h-3.5 text-amber-400" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
        {showRider ? 'Solo bici' : 'Ver ciclista'}
      </button>

      <div className="w-full max-w-[940px] flex flex-col lg:flex-row items-center justify-center gap-4 lg:gap-10">
        <div className="pointer-events-auto w-full max-w-[420px] lg:max-w-[400px] max-h-[53dvh] lg:max-h-[88vh] bg-slate-950/92 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden shrink-0">
          {/* Title Branding */}
          <div className="px-4 pt-3 pb-2.5 lg:px-6 lg:pt-5 lg:pb-4 border-b border-white/10 flex items-baseline justify-between gap-3 lg:block">
            <div>
              <div className="text-[11px] lg:text-xs font-medium text-amber-400 tracking-wide">
                Circuito Cerrado · Terrazas y Montaña
              </div>
              <h1 className="text-2xl lg:text-4xl font-bold font-display tracking-tight text-white mt-0.5 lg:mt-1">
                LA FUGA
              </h1>
            </div>
            <p className="text-[11px] lg:text-xs text-slate-400 lg:mt-1 truncate max-w-[140px] lg:max-w-none">
              {city.name}
            </p>
          </div>

          {/* Segmented Navigation Tabs */}
          <div className="grid grid-cols-4 gap-1 p-1.5 lg:p-2 bg-slate-900/90 border-b border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className={`py-1.5 lg:py-2 px-1.5 lg:px-2 rounded-lg text-[11px] lg:text-xs font-semibold transition-colors flex flex-col items-center gap-0.5 lg:gap-1 whitespace-nowrap ${
                activeTab === 'play'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              Jugar
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rider')}
              className={`py-1.5 lg:py-2 px-1.5 lg:px-2 rounded-lg text-[11px] lg:text-xs font-semibold transition-colors flex flex-col items-center gap-0.5 lg:gap-1 whitespace-nowrap ${
                activeTab === 'rider'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Personaje
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bike')}
              className={`py-1.5 lg:py-2 px-1.5 lg:px-2 rounded-lg text-[11px] lg:text-xs font-semibold transition-colors flex flex-col items-center gap-0.5 lg:gap-1 whitespace-nowrap ${
                activeTab === 'bike'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Bike className="w-3.5 h-3.5" />
              Bicicleta
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mods')}
              className={`py-1.5 lg:py-2 px-1.5 lg:px-2 rounded-lg text-[11px] lg:text-xs font-semibold transition-colors flex flex-col items-center gap-0.5 lg:gap-1 whitespace-nowrap ${
                activeTab === 'mods'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              Piezas
            </button>
          </div>

          {/* Tab Content */}
          <div className="p-4 lg:p-6 overflow-y-auto space-y-3.5 lg:space-y-5 flex-1">
          {activeTab === 'play' && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <div className="text-xs text-slate-400">Configuración Actual</div>
                <div className="text-sm font-semibold text-white">
                  {selectedRider.name} · {selectedBike.name}
                </div>
                <div className="text-xs text-slate-400">
                  {selectedPaint.name} / {selectedWheel.name} / {selectedBar.name} / {selectedFork.name}
                </div>
              </div>

              {/* Performance Stats */}
              <div className="space-y-2.5 pt-1">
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
                    <div className="h-full bg-emerald-400" style={{ width: `${gripStat}%` }} />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={onStartRace}
                  className="w-full py-3.5 px-5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm rounded-xl shadow-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Jugar Circuito
                </button>

                <button
                  type="button"
                  onClick={onOpenCitySelector}
                  className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-slate-200 border border-white/15 font-medium text-xs rounded-xl transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5 text-amber-400" />
                  Cambiar Escenario / Ciudad
                </button>
              </div>
            </div>
          )}

          {activeTab === 'rider' && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-400">Elige tu Ciclista</div>
              {RIDER_PRESETS.map((rider) => {
                const active = rider.id === loadout.riderId;
                return (
                  <button
                    key={rider.id}
                    type="button"
                    onClick={() => onChangeLoadout({ ...loadout, riderId: rider.id })}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : 'bg-slate-900/70 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: rider.jerseyColor }}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">{rider.name}</div>
                        <div className="text-xs text-slate-400 truncate">{rider.role}</div>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-amber-400 shrink-0">
                      {active ? 'Activo' : 'Elegir'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'bike' && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-400">Modelos de Bicicleta</div>
              {BIKE_MODELS.map((model) => {
                const active = model.id === loadout.bikeModelId;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() =>
                      onChangeLoadout({
                        ...loadout,
                        bikeModelId: model.id,
                        wheelId: model.defaultWheel,
                        handlebarId: model.defaultHandlebar,
                        forkId: model.defaultFork,
                      })
                    }
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors space-y-1 ${
                      active
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : 'bg-slate-900/70 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{model.name}</span>
                      <span className="text-xs font-medium text-amber-400">
                        {active ? 'Equipada' : 'Seleccionar'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{model.summary}</p>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'mods' && (
            <div className="space-y-4">
              {/* Paint Finish */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Pintura del Cuadro</div>
                <div className="grid grid-cols-6 gap-2">
                  {PAINT_FINISHES.map((paint) => {
                    const active = paint.id === loadout.paintId;
                    return (
                      <button
                        key={paint.id}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, paintId: paint.id })}
                        title={paint.name}
                        aria-label={paint.name}
                        className={`h-9 rounded-lg border-2 transition-transform ${
                          active ? 'border-white scale-105' : 'border-white/20 hover:border-white/50'
                        }`}
                        style={{ backgroundColor: paint.hex }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Wheels */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Ruedas y Neumáticos</div>
                <div className="grid grid-cols-2 gap-2">
                  {WHEEL_OPTIONS.map((wheel) => {
                    const active = wheel.id === loadout.wheelId;
                    return (
                      <button
                        key={wheel.id}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, wheelId: wheel.id })}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors whitespace-nowrap truncate ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {wheel.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Handlebars */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Volante / Manillar</div>
                <div className="grid grid-cols-2 gap-2">
                  {HANDLEBAR_OPTIONS.map((bar) => {
                    const active = bar.id === loadout.handlebarId;
                    return (
                      <button
                        key={bar.id}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, handlebarId: bar.id })}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors whitespace-nowrap truncate ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {bar.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Forks */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Horquilla y Suspensión</div>
                <div className="grid grid-cols-1 gap-2">
                  {FORK_OPTIONS.map((fork) => {
                    const active = fork.id === loadout.forkId;
                    return (
                      <button
                        key={fork.id}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, forkId: fork.id })}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors whitespace-nowrap truncate ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : 'bg-slate-900 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {fork.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer CTA inside non-play tabs */}
        {activeTab !== 'play' && (
          <div className="px-4 py-2.5 lg:px-6 lg:py-3.5 border-t border-white/10 bg-slate-900/70 flex items-center gap-2">
            <button
              type="button"
              onClick={onStartRace}
              className="flex-1 py-2 lg:py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Jugar Circuito
            </button>
          </div>
        )}
        </div>

        {/* Open 3D Showcase Stage beside Centered Menu */}
        <div className="hidden lg:flex flex-1 min-h-[430px] flex-col justify-end items-center pb-2 pointer-events-none">
          <div className="pointer-events-auto bg-slate-950/85 border border-white/15 rounded-xl px-4 py-2.5 shadow-xl flex items-center gap-4">
            <div className="text-xs text-slate-300 whitespace-nowrap">
              <span className="font-semibold text-white">{selectedBike.name}</span>
              <span aria-hidden="true" className="mx-2 text-slate-500">·</span>
              <span>{selectedWheel.name}</span>
              <span aria-hidden="true" className="mx-2 text-slate-500">·</span>
              <span>{selectedBar.name}</span>
            </div>
            <button
              type="button"
              onClick={onToggleShowRider}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/10 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {showRider ? <EyeOff className="w-3.5 h-3.5 text-amber-400" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}
              {showRider ? 'Ocultar ciclista' : 'Ver ciclista'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
