import React, { useEffect, useState } from 'react';
import {
  Bike,
  Check,
  Coins,
  Lock,
  LogIn,
  Plus,
  Sliders,
  Trash2,
  User,
  X,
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
import type { UserProfileDoc } from '../types/multiplayer';
import type { ShopCategory } from '../services/gameStore';
import { LoadoutPreview3D, type PreviewFocusZone } from './LoadoutPreview3D';

type ModsTab = 'rider' | 'bike' | 'parts';

interface ModificationsModalProps {
  open: boolean;
  equippedLoadout: PlayerLoadout;
  previewLoadout: PlayerLoadout;
  isAuthenticated: boolean;
  profile: UserProfileDoc | null;
  busy: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onOpenCoinShop: () => void;
  onPreviewLoadout: (next: PlayerLoadout) => void;
  onEquipLoadout: (next: PlayerLoadout) => void;
  onPurchaseItem: (
    category: ShopCategory,
    itemId: string,
    priceCoins: number,
    nextLoadout: PlayerLoadout
  ) => void;
  onSaveCustomName: (rawName: string) => Promise<boolean>;
}

export const ModificationsModal: React.FC<ModificationsModalProps> = ({
  open,
  equippedLoadout,
  previewLoadout,
  isAuthenticated,
  profile,
  busy,
  errorMsg,
  onClose,
  onSignIn,
  onOpenCoinShop,
  onPreviewLoadout,
  onEquipLoadout,
  onPurchaseItem,
  onSaveCustomName,
}) => {
  const [activeTab, setActiveTab] = useState<ModsTab>('rider');
  const [focusZone, setFocusZone] = useState<PreviewFocusZone>('rider');
  const [nameInput, setNameInput] = useState(profile?.customName ?? '');
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);

  useEffect(() => {
    setNameInput(profile?.customName ?? '');
  }, [profile?.customName]);

  if (!open) return null;

  const coins = profile?.coins ?? 0;
  const unlockedRiders = profile?.unlockedRiders ?? ['mateo'];
  const unlockedBikes = profile?.unlockedBikes ?? ['mtb-enduro'];
  const unlockedWheels = profile?.unlockedWheels ?? ['knobby-mtb'];
  const unlockedHandlebars = profile?.unlockedHandlebars ?? ['flat-trail'];
  const unlockedForks = profile?.unlockedForks ?? ['xc-120'];
  const unlockedPaints = profile?.unlockedPaints ?? ['amber'];

  const selectedRider =
    RIDER_PRESETS.find((r) => r.id === previewLoadout.riderId) ?? RIDER_PRESETS[0];
  const selectedBike =
    BIKE_MODELS.find((b) => b.id === previewLoadout.bikeModelId) ?? BIKE_MODELS[0];
  const selectedWheel =
    WHEEL_OPTIONS.find((w) => w.id === previewLoadout.wheelId) ?? WHEEL_OPTIONS[0];
  const selectedPaint =
    PAINT_FINISHES.find((p) => p.id === previewLoadout.paintId) ?? PAINT_FINISHES[0];

  const hasUnownedPreview =
    !unlockedRiders.includes(previewLoadout.riderId) ||
    !unlockedBikes.includes(previewLoadout.bikeModelId) ||
    !unlockedPaints.includes(previewLoadout.paintId) ||
    !unlockedWheels.includes(previewLoadout.wheelId) ||
    !unlockedHandlebars.includes(previewLoadout.handlebarId) ||
    !unlockedForks.includes(previewLoadout.forkId);

  const speedStat = Math.min(100, Math.round(selectedBike.speedBonus * 80));
  const climbStat = Math.min(100, Math.round(selectedBike.climbBonus * 82));
  const gripStat = Math.min(100, Math.round(selectedWheel.gripBonus * 84));

  const handleClose = () => {
    onPreviewLoadout(equippedLoadout);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mods-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[94dvh] bg-slate-900 border border-amber-400/35 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-3.5 bg-slate-950 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Sliders className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="mods-modal-title"
                className="text-base sm:text-lg font-bold font-display text-white truncate"
              >
                Modificaciones y Tienda
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Toca cualquier artículo para previsualizarlo en 3D antes de comprarlo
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
              onClick={onOpenCoinShop}
              className="px-2 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap"
              title="Comprar monedas"
            >
              <Plus className="w-3 h-3" />
              <span className="hidden sm:inline">Monedas</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0"
              aria-label="Cerrar modificaciones"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Content: 3D Live Preview Stage + Controls */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <div className="w-full md:w-[44%] shrink-0 flex flex-col">
            <LoadoutPreview3D
              loadout={previewLoadout}
              focusZone={focusZone}
              onFocusZoneChange={setFocusZone}
              hasUnownedPreview={hasUnownedPreview}
              comingSoon={Boolean(selectedBike.comingSoon)}
              previewSummary={`${selectedRider.name} · ${selectedBike.name} (${selectedPaint.name})`}
            />
          </div>

          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {/* Sub-Tabs: Personaje | Bicicleta | Piezas */}
            <div className="grid grid-cols-3 gap-1.5 p-2 bg-slate-950/75 border-b border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('rider');
                  setFocusZone('rider');
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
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
                onClick={() => {
                  setActiveTab('bike');
                  setFocusZone('full');
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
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
                onClick={() => {
                  setActiveTab('parts');
                  setFocusZone('front');
                }}
                className={`py-2 px-2 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                  activeTab === 'parts'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                Piezas
              </button>
            </div>

            {/* Live Stats Strip */}
            <div className="px-4 py-2 sm:px-5 bg-slate-900/90 border-b border-white/10 grid grid-cols-3 gap-3 text-[11px] tabular-nums shrink-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-400">Velocidad</span>
                <span className="font-mono font-bold text-sky-300">{speedStat}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-400">Ascenso</span>
                <span className="font-mono font-bold text-amber-300">{climbStat}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-400">Agarre</span>
                <span className="font-mono font-bold text-emerald-300">{gripStat}</span>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 flex-1">
          {errorMsg && (
            <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {activeTab === 'rider' && (
            <div className="space-y-3">
              {/* Unique Alphanumeric Custom Character Name */}
              <div className="p-3 rounded-xl bg-slate-950/80 border border-sky-400/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    Nombre Personal del Ciclista
                  </span>
                  <span className="text-[10px] text-sky-300">Solo letras y números</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={nameInput}
                    maxLength={20}
                    disabled={!isAuthenticated || busy}
                    onChange={(e) => {
                      const filtered = e.target.value.replace(/[^a-zA-Z0-9]/g, '');
                      setNameInput(filtered);
                      setNameFeedback(null);
                    }}
                    placeholder="Ej. ElRayo2026"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={
                      !isAuthenticated ||
                      busy ||
                      nameInput.trim().length < 3 ||
                      nameInput.trim() === (profile?.customName ?? '')
                    }
                    onClick={() => {
                      setNameFeedback(null);
                      void onSaveCustomName(nameInput.trim()).then((ok) => {
                        if (ok) {
                          setNameFeedback('Nombre guardado y reservado exclusivamente para ti.');
                        }
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs shrink-0"
                  >
                    Guardar
                  </button>
                  {profile?.customName && (
                    <button
                      type="button"
                      disabled={!isAuthenticated || busy}
                      onClick={() => {
                        setNameFeedback(null);
                        void onSaveCustomName('').then((ok) => {
                          if (ok) {
                            setNameInput('');
                            setNameFeedback('Nombre liberado y disponible nuevamente en la red.');
                          }
                        });
                      }}
                      title="Borrar y liberar este nombre"
                      className="p-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-300 border border-rose-500/40 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  {profile?.customName ? (
                    <span className="text-emerald-300">
                      Reservado en red:{' '}
                      <strong className="text-white">{profile.customName}</strong>
                    </span>
                  ) : (
                    <span>Mínimo 3 caracteres (sin espacios ni símbolos).</span>
                  )}
                </div>
                {nameFeedback && (
                  <div className="text-[11px] text-emerald-300">{nameFeedback}</div>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Tienda de Personajes</span>
                <span className="text-amber-400">5,000 monedas c/u</span>
              </div>

              {RIDER_PRESETS.map((rider) => {
                const unlocked = unlockedRiders.includes(rider.id);
                const equipped = equippedLoadout.riderId === rider.id;
                const previewing = previewLoadout.riderId === rider.id;
                const nextLoadout = { ...equippedLoadout, riderId: rider.id };

                return (
                  <div
                    key={rider.id}
                    onClick={() => {
                      setFocusZone('rider');
                      onPreviewLoadout({ ...previewLoadout, riderId: rider.id });
                      if (unlocked) onEquipLoadout(nextLoadout);
                    }}
                    className={`cursor-pointer p-3 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                      equipped
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : previewing
                        ? 'bg-slate-800/90 border-sky-400/60'
                        : 'bg-slate-950/70 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: rider.jerseyColor }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">
                            {rider.name}
                          </span>
                          {!unlocked && previewing && (
                            <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                              Vista previa
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate">{rider.role}</div>
                      </div>
                    </div>

                    {unlocked ? (
                      <span className="text-xs font-semibold text-emerald-400 shrink-0 flex items-center gap-1">
                        {equipped ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Activo
                          </>
                        ) : (
                          'Equipar'
                        )}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || !isAuthenticated || coins < rider.priceCoins}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPurchaseItem('rider', rider.id, rider.priceCoins, nextLoadout);
                        }}
                        className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-[11px] rounded-lg shrink-0 flex items-center gap-1 tabular-nums"
                      >
                        <Coins className="w-3 h-3" />
                        {rider.priceCoins.toLocaleString()}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'bike' && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-400">Tienda de Bicicletas</div>
              {BIKE_MODELS.map((model) => {
                const isComingSoon = Boolean(model.comingSoon);
                const unlocked = !isComingSoon && unlockedBikes.includes(model.id);
                const equipped = !isComingSoon && equippedLoadout.bikeModelId === model.id;
                const previewing = previewLoadout.bikeModelId === model.id;
                const nextLoadout: PlayerLoadout = {
                  ...equippedLoadout,
                  bikeModelId: model.id,
                  wheelId: unlockedWheels.includes(model.defaultWheel)
                    ? model.defaultWheel
                    : equippedLoadout.wheelId,
                  handlebarId: unlockedHandlebars.includes(model.defaultHandlebar)
                    ? model.defaultHandlebar
                    : equippedLoadout.handlebarId,
                  forkId: unlockedForks.includes(model.defaultFork)
                    ? model.defaultFork
                    : equippedLoadout.forkId,
                };

                return (
                  <div
                    key={model.id}
                    onClick={() => {
                      setFocusZone('full');
                      onPreviewLoadout({
                        ...previewLoadout,
                        bikeModelId: model.id,
                        wheelId: model.defaultWheel,
                        handlebarId: model.defaultHandlebar,
                        forkId: model.defaultFork,
                      });
                      if (unlocked && !isComingSoon) onEquipLoadout(nextLoadout);
                    }}
                    className={`cursor-pointer p-3 rounded-xl border transition-colors space-y-1 ${
                      equipped
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : previewing
                        ? isComingSoon
                          ? 'bg-slate-800/95 border-cyan-400/70'
                          : 'bg-slate-800/90 border-sky-400/60'
                        : isComingSoon
                        ? 'bg-slate-950/90 border-amber-400/35 hover:border-amber-300/60'
                        : 'bg-slate-950/70 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-white truncate">
                          {model.name}
                        </span>
                        {model.proLabel && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold shrink-0 ${
                              model.id === 'pro-neon'
                                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                                : model.id === 'pro-spiderman'
                                ? 'bg-gradient-to-r from-red-500/25 to-blue-500/25 text-red-200 border border-red-400/50'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                            }`}
                          >
                            {model.proLabel}
                          </span>
                        )}
                        {!unlocked && previewing && (
                          <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                            Vista previa
                          </span>
                        )}
                      </div>
                      {isComingSoon ? (
                        <button
                          type="button"
                          disabled
                          onClick={(e) => e.stopPropagation()}
                          className="px-2.5 py-1 bg-slate-800 border border-amber-400/40 text-amber-300 font-bold text-[11px] rounded-lg shrink-0 flex items-center gap-1 cursor-not-allowed opacity-90"
                        >
                          <Lock className="w-3 h-3" />
                          Próximamente
                        </button>
                      ) : unlocked ? (
                        <span className="text-xs font-semibold text-emerald-400 shrink-0 flex items-center gap-1">
                          {equipped ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Equipada
                            </>
                          ) : (
                            'Elegir'
                          )}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || !isAuthenticated || coins < model.priceCoins}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPurchaseItem('bike', model.id, model.priceCoins, nextLoadout);
                          }}
                          className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-[11px] rounded-lg shrink-0 flex items-center gap-1 tabular-nums"
                        >
                          <Coins className="w-3 h-3" />
                          {model.priceCoins.toLocaleString()}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{model.summary}</p>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'parts' && (
            <div className="space-y-4">
              {/* Paint Finish */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Pintura: <strong className="text-slate-200">{selectedPaint.name}</strong>
                  </span>
                  <span className="text-amber-400 font-mono">
                    {unlockedPaints.includes(selectedPaint.id)
                      ? 'Desbloqueada'
                      : `${selectedPaint.priceCoins.toLocaleString()} monedas`}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-2">
                  {PAINT_FINISHES.map((paint) => {
                    const unlocked = unlockedPaints.includes(paint.id);
                    const equipped = equippedLoadout.paintId === paint.id;
                    const previewing = previewLoadout.paintId === paint.id;
                    return (
                      <button
                        key={paint.id}
                        type="button"
                        onClick={() => {
                          setFocusZone('full');
                          onPreviewLoadout({ ...previewLoadout, paintId: paint.id });
                          if (unlocked) {
                            onEquipLoadout({ ...equippedLoadout, paintId: paint.id });
                          }
                        }}
                        title={`${paint.name}${
                          unlocked ? '' : ` · ${paint.priceCoins.toLocaleString()} monedas`
                        }`}
                        aria-label={paint.name}
                        className={`relative h-9 rounded-lg border-2 transition-transform flex items-center justify-center ${
                          equipped
                            ? 'border-amber-400 scale-105'
                            : previewing
                            ? 'border-sky-300 scale-105'
                            : 'border-white/20 hover:border-white/50'
                        }`}
                        style={{ backgroundColor: paint.hex }}
                      >
                        {!unlocked && <Lock className="w-3.5 h-3.5 text-white drop-shadow" />}
                      </button>
                    );
                  })}
                </div>
                {!unlockedPaints.includes(previewLoadout.paintId) && (
                  <button
                    type="button"
                    disabled={busy || !isAuthenticated || coins < selectedPaint.priceCoins}
                    onClick={() =>
                      onPurchaseItem('paint', selectedPaint.id, selectedPaint.priceCoins, {
                        ...equippedLoadout,
                        paintId: selectedPaint.id,
                      })
                    }
                    className="w-full py-1.5 px-3 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-xs rounded-lg flex items-center justify-center gap-1.5"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    Comprar pintura {selectedPaint.name} ({selectedPaint.priceCoins.toLocaleString()})
                  </button>
                )}
              </div>

              {/* Wheels */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Ruedas y Neumáticos</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {WHEEL_OPTIONS.map((wheel) => {
                    const unlocked = unlockedWheels.includes(wheel.id);
                    const equipped = equippedLoadout.wheelId === wheel.id;
                    const previewing = previewLoadout.wheelId === wheel.id;
                    const nextLoadout = { ...equippedLoadout, wheelId: wheel.id };
                    return (
                      <div
                        key={wheel.id}
                        onClick={() => {
                          setFocusZone('wheels');
                          onPreviewLoadout({ ...previewLoadout, wheelId: wheel.id });
                          if (unlocked) onEquipLoadout(nextLoadout);
                        }}
                        className={`cursor-pointer px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                          equipped
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : previewing
                            ? 'bg-slate-800 border-sky-400 text-white'
                            : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium truncate">{wheel.name}</span>
                          {!unlocked && previewing && (
                            <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                              Vista previa
                            </span>
                          )}
                        </div>
                        {unlocked ? (
                          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                            {equipped ? 'Equipada' : 'Usar'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !isAuthenticated || coins < wheel.priceCoins}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPurchaseItem('wheel', wheel.id, wheel.priceCoins, nextLoadout);
                            }}
                            className="px-2 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-[11px] rounded flex items-center gap-1 tabular-nums shrink-0"
                          >
                            <Coins className="w-3 h-3" />
                            {wheel.priceCoins.toLocaleString()}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Handlebars */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Volante / Manillar</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {HANDLEBAR_OPTIONS.map((bar) => {
                    const unlocked = unlockedHandlebars.includes(bar.id);
                    const equipped = equippedLoadout.handlebarId === bar.id;
                    const previewing = previewLoadout.handlebarId === bar.id;
                    const nextLoadout = { ...equippedLoadout, handlebarId: bar.id };
                    return (
                      <div
                        key={bar.id}
                        onClick={() => {
                          setFocusZone('front');
                          onPreviewLoadout({ ...previewLoadout, handlebarId: bar.id });
                          if (unlocked) onEquipLoadout(nextLoadout);
                        }}
                        className={`cursor-pointer px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                          equipped
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : previewing
                            ? 'bg-slate-800 border-sky-400 text-white'
                            : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium truncate">{bar.name}</span>
                          {!unlocked && previewing && (
                            <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                              Vista previa
                            </span>
                          )}
                        </div>
                        {unlocked ? (
                          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                            {equipped ? 'Equipada' : 'Usar'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !isAuthenticated || coins < bar.priceCoins}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPurchaseItem('handlebar', bar.id, bar.priceCoins, nextLoadout);
                            }}
                            className="px-2 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-[11px] rounded flex items-center gap-1 tabular-nums shrink-0"
                          >
                            <Coins className="w-3 h-3" />
                            {bar.priceCoins.toLocaleString()}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Forks */}
              <div className="space-y-2">
                <div className="text-xs text-slate-400">Horquilla y Suspensión</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {FORK_OPTIONS.map((fork) => {
                    const unlocked = unlockedForks.includes(fork.id);
                    const equipped = equippedLoadout.forkId === fork.id;
                    const previewing = previewLoadout.forkId === fork.id;
                    const nextLoadout = { ...equippedLoadout, forkId: fork.id };
                    return (
                      <div
                        key={fork.id}
                        onClick={() => {
                          setFocusZone('front');
                          onPreviewLoadout({ ...previewLoadout, forkId: fork.id });
                          if (unlocked) onEquipLoadout(nextLoadout);
                        }}
                        className={`cursor-pointer px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                          equipped
                            ? 'bg-amber-500/20 border-amber-400 text-white'
                            : previewing
                            ? 'bg-slate-800 border-sky-400 text-white'
                            : 'bg-slate-950/70 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium truncate">{fork.name}</span>
                          {!unlocked && previewing && (
                            <span className="text-[10px] text-sky-300 font-semibold shrink-0">
                              Vista previa
                            </span>
                          )}
                        </div>
                        {unlocked ? (
                          <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                            {equipped ? 'Equipada' : 'Usar'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !isAuthenticated || coins < fork.priceCoins}
                            onClick={(e) => {
                              e.stopPropagation();
                              onPurchaseItem('fork', fork.id, fork.priceCoins, nextLoadout);
                            }}
                            className="px-2 py-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-bold text-[11px] rounded flex items-center gap-1 tabular-nums shrink-0"
                          >
                            <Coins className="w-3 h-3" />
                            {fork.priceCoins.toLocaleString()}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 bg-slate-950 border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
          {!isAuthenticated ? (
            <button
              type="button"
              onClick={onSignIn}
              disabled={busy}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition-colors flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5" />
              Entrar con Google para Comprar
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              Los cambios equipados se guardan automáticamente.
            </span>
          )}
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors shrink-0"
          >
            Volver al Menú
          </button>
        </div>
      </div>
    </div>
  );
};
