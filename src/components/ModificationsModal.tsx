import React, { useEffect, useState } from 'react';
import {
  Bike,
  Check,
  Coins,
  Flame,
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
  CHARACTER_SKIN_SETS,
  FORK_OPTIONS,
  HANDLEBAR_OPTIONS,
  PAINT_FINISHES,
  RIDER_PRESETS,
  sanitizePersistedLoadout,
  WHEEL_OPTIONS,
  type CharacterSkinPart,
  type CharacterSkinSetId,
  type PlayerLoadout,
} from '../types/customization';
import {
  DAILY_STREAK_REWARDS,
  type UnlockedSkinPartKey,
  type UserProfileDoc,
} from '../types/multiplayer';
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
  onOpenDailyStreak?: () => void;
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
  onOpenDailyStreak,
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

  const unlockedSkinParts: UnlockedSkinPartKey[] = profile?.unlockedSkinParts ?? [];

  const isSkinPartUnlocked = (
    skinId: CharacterSkinSetId | undefined,
    part: CharacterSkinPart
  ): boolean => {
    if (!skinId || skinId !== 'vaquero') return false;
    return unlockedSkinParts.includes(`vaquero:${part}` as UnlockedSkinPartKey);
  };

  const isFullSkinSetUnlocked = (skinId: CharacterSkinSetId): boolean =>
    (['head', 'chest', 'legs', 'shoes'] as CharacterSkinPart[]).every((p) =>
      isSkinPartUnlocked(skinId, p)
    );

  const skinPartKeys: {
    part: CharacterSkinPart;
    field: keyof Pick<PlayerLoadout, 'headSkinId' | 'chestSkinId' | 'legsSkinId' | 'shoesSkinId'>;
    label: string;
  }[] = [
    { part: 'head', field: 'headSkinId', label: 'Cabeza' },
    { part: 'chest', field: 'chestSkinId', label: 'Pecho' },
    { part: 'legs', field: 'legsSkinId', label: 'Pantalones' },
    { part: 'shoes', field: 'shoesSkinId', label: 'Zapatos' },
  ];

  const hasLockedModularPreview = skinPartKeys.some(({ part, field }) => {
    const skinId = previewLoadout[field];
    return Boolean(skinId && !isSkinPartUnlocked(skinId, part));
  });

  const hasVaqueroLockedPreview = skinPartKeys.some(({ part, field }) => {
    const skinId = previewLoadout[field];
    return skinId === 'vaquero' && !isSkinPartUnlocked('vaquero', part);
  });

  const hasUnownedPreview =
    !unlockedRiders.includes(previewLoadout.riderId) ||
    !unlockedBikes.includes(previewLoadout.bikeModelId) ||
    !unlockedPaints.includes(previewLoadout.paintId) ||
    !unlockedWheels.includes(previewLoadout.wheelId) ||
    !unlockedHandlebars.includes(previewLoadout.handlebarId) ||
    !unlockedForks.includes(previewLoadout.forkId) ||
    hasLockedModularPreview;

  const speedStat = Math.min(100, Math.round(selectedBike.speedBonus * 80));
  const climbStat = Math.min(100, Math.round(selectedBike.climbBonus * 82));
  const gripStat = Math.min(100, Math.round(selectedWheel.gripBonus * 84));

  const hasActiveModularSkin = Boolean(
    previewLoadout.headSkinId ||
      previewLoadout.chestSkinId ||
      previewLoadout.legsSkinId ||
      previewLoadout.shoesSkinId
  );

  const hasEquippedModularSkin = Boolean(
    equippedLoadout.headSkinId ||
      equippedLoadout.chestSkinId ||
      equippedLoadout.legsSkinId ||
      equippedLoadout.shoesSkinId
  );

  const activeFullSkinSet =
    hasActiveModularSkin &&
    previewLoadout.headSkinId &&
    previewLoadout.headSkinId === previewLoadout.chestSkinId &&
    previewLoadout.headSkinId === previewLoadout.legsSkinId &&
    previewLoadout.headSkinId === previewLoadout.shoesSkinId
      ? CHARACTER_SKIN_SETS.find((s) => s.id === previewLoadout.headSkinId)
      : null;

  const clearModularSkins = () => {
    const { headSkinId: _h, chestSkinId: _c, legsSkinId: _l, shoesSkinId: _s, ...base } =
      previewLoadout;
    void _h;
    void _c;
    void _l;
    void _s;
    onPreviewLoadout(base);
    if (hasEquippedModularSkin) {
      const {
        headSkinId: _eh,
        chestSkinId: _ec,
        legsSkinId: _el,
        shoesSkinId: _es,
        ...equippedBase
      } = equippedLoadout;
      void _eh;
      void _ec;
      void _el;
      void _es;
      onEquipLoadout(equippedBase);
    }
  };

  const toggleSkinSet = (skinId: CharacterSkinSetId) => {
    setFocusZone('rider');
    if (activeFullSkinSet?.id === skinId) {
      clearModularSkins();
      return;
    }
    const nextPreview: PlayerLoadout = {
      ...previewLoadout,
      headSkinId: skinId,
      chestSkinId: skinId,
      legsSkinId: skinId,
      shoesSkinId: skinId,
    };
    onPreviewLoadout(nextPreview);

    if (skinId === 'vaquero' && isFullSkinSetUnlocked('vaquero')) {
      const nextEquipped = sanitizePersistedLoadout(
        {
          ...equippedLoadout,
          headSkinId: 'vaquero',
          chestSkinId: 'vaquero',
          legsSkinId: 'vaquero',
          shoesSkinId: 'vaquero',
        },
        unlockedSkinParts,
        unlockedPaints
      );
      onEquipLoadout(nextEquipped);
    }
  };

  const toggleSkinPart = (
    part: CharacterSkinPart,
    field: 'headSkinId' | 'chestSkinId' | 'legsSkinId' | 'shoesSkinId',
    skinId: CharacterSkinSetId
  ) => {
    setFocusZone('rider');
    const nextPreview = { ...previewLoadout };
    if (nextPreview[field] === skinId) {
      delete nextPreview[field];
    } else {
      nextPreview[field] = skinId;
    }
    onPreviewLoadout(nextPreview);

    if (isSkinPartUnlocked(skinId, part)) {
      const nextEquipped = { ...equippedLoadout };
      if (nextEquipped[field] === skinId) {
        delete nextEquipped[field];
      } else {
        nextEquipped[field] = skinId;
      }
      onEquipLoadout(sanitizePersistedLoadout(nextEquipped, unlockedSkinParts, unlockedPaints));
    }
  };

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
              comingSoon={Boolean(selectedBike.comingSoon || hasLockedModularPreview)}
              comingSoonLabel={
                selectedBike.comingSoon
                  ? 'Edición PRO · Próximamente'
                  : hasVaqueroLockedPreview
                  ? 'Racha Diaria · Vista Previa'
                  : 'Skin por Partes · Próximamente'
              }
              previewSummary={
                activeFullSkinSet
                  ? isFullSkinSetUnlocked(activeFullSkinSet.id)
                    ? `${activeFullSkinSet.name} (Equipada) · ${selectedBike.name}`
                    : activeFullSkinSet.unlockSource === 'streak'
                    ? `${activeFullSkinSet.name} (Racha Diaria) · ${selectedBike.name}`
                    : `${activeFullSkinSet.name} (Próximamente) · ${selectedBike.name}`
                  : hasActiveModularSkin
                  ? hasLockedModularPreview
                    ? `${selectedRider.name} · Mix Skins (Vista Previa)`
                    : `${selectedRider.name} · Vaquero (${unlockedSkinParts.length}/4)`
                  : `${selectedRider.name} · ${selectedBike.name} (${selectedPaint.name})`
              }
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

              {/* Modular 4-Part Character Skins (Vaquero unlocks via Daily Streak; others Próximamente) */}
              <div className="pt-3 mt-2 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">
                        Skins por Partes (4 Piezas)
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-bold flex items-center gap-1">
                        <Flame className="w-2.5 h-2.5" />
                        Vaquero en Racha 24h
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Desbloquea las piezas de Vaquero con la Racha Diaria o previsualiza los próximos héroes en 3D
                    </p>
                  </div>
                  {(hasActiveModularSkin || hasEquippedModularSkin) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFocusZone('rider');
                        clearModularSkins();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-[11px] font-semibold text-slate-200 shrink-0"
                    >
                      Quitar Skin
                    </button>
                  )}
                </div>

                {CHARACTER_SKIN_SETS.map((skinSet) => {
                  const isStreakSet = skinSet.unlockSource === 'streak';
                  const isFullPreview = activeFullSkinSet?.id === skinSet.id;
                  const isFullUnlocked = isFullSkinSetUnlocked(skinSet.id);
                  const isFullEquipped =
                    isFullUnlocked &&
                    equippedLoadout.headSkinId === skinSet.id &&
                    equippedLoadout.chestSkinId === skinSet.id &&
                    equippedLoadout.legsSkinId === skinSet.id &&
                    equippedLoadout.shoesSkinId === skinSet.id;
                  const unlockedCount = skinPartKeys.filter(({ part }) =>
                    isSkinPartUnlocked(skinSet.id, part)
                  ).length;
                  const activeCount = skinPartKeys.filter(
                    ({ field }) => previewLoadout[field] === skinSet.id
                  ).length;

                  return (
                    <div
                      key={skinSet.id}
                      className={`p-3 rounded-xl border transition-colors space-y-2.5 ${
                        isFullEquipped
                          ? 'bg-emerald-500/10 border-emerald-400/70'
                          : isFullPreview
                          ? 'bg-slate-800/95 border-amber-400/75'
                          : activeCount > 0
                          ? 'bg-slate-900/90 border-sky-400/55'
                          : 'bg-slate-950/85 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-4 h-4 rounded-full shrink-0 border border-white/40"
                            style={{
                              background: `linear-gradient(135deg, ${skinSet.primaryHex} 50%, ${skinSet.secondaryHex} 50%)`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-white truncate">
                                {skinSet.name}
                              </span>
                              {isStreakSet ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    isFullUnlocked
                                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                                      : 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                                  }`}
                                >
                                  Racha Diaria ({unlockedCount}/4)
                                </span>
                              ) : (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border bg-gradient-to-r ${skinSet.badgeColor}`}
                                >
                                  Próximamente
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 leading-snug">
                              {skinSet.tagline}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isStreakSet && !isFullUnlocked && onOpenDailyStreak && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenDailyStreak();
                              }}
                              className="px-2 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[11px] font-bold flex items-center gap-1"
                            >
                              <Flame className="w-3 h-3" />
                              Racha
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleSkinSet(skinSet.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 transition-colors ${
                              isFullEquipped
                                ? 'bg-emerald-500 text-slate-950'
                                : isFullPreview
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-400/40'
                            }`}
                          >
                            {isFullEquipped
                              ? 'Equipada'
                              : isFullUnlocked
                              ? 'Equipar Set'
                              : isFullPreview
                              ? 'Viendo Set'
                              : 'Set Completo'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {skinPartKeys.map(({ part, field, label }) => {
                          const partUnlocked = isSkinPartUnlocked(skinSet.id, part);
                          const partEquipped = partUnlocked && equippedLoadout[field] === skinSet.id;
                          const partPreview = previewLoadout[field] === skinSet.id;
                          const unlockDay = isStreakSet
                            ? DAILY_STREAK_REWARDS.find(
                                (r) => r.skinPart === `vaquero:${part}`
                              )?.day
                            : undefined;

                          return (
                            <button
                              key={part}
                              type="button"
                              onClick={() => toggleSkinPart(part, field, skinSet.id)}
                              className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                                partEquipped
                                  ? 'bg-emerald-500/20 border-emerald-400 text-white'
                                  : partPreview
                                  ? 'bg-sky-500/20 border-sky-400 text-white'
                                  : partUnlocked
                                  ? 'bg-slate-900/95 hover:bg-slate-800 border-emerald-400/40 text-slate-200'
                                  : 'bg-slate-900/80 hover:bg-slate-800 border-white/10 text-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 text-[9px] uppercase tracking-wider font-bold">
                                <span className="text-slate-400">{label}</span>
                                {partEquipped ? (
                                  <span className="text-emerald-300">Activa</span>
                                ) : partUnlocked ? (
                                  <span className="text-emerald-300">Usar</span>
                                ) : unlockDay ? (
                                  <span className="text-amber-300">Día {unlockDay}</span>
                                ) : (
                                  <Lock className="w-2.5 h-2.5 text-slate-500" />
                                )}
                              </div>
                              <div className="text-[11px] font-semibold truncate mt-0.5">
                                {skinSet.partLabels[part]}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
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
                      : selectedPaint.streakOnly
                      ? `Racha Día ${selectedPaint.streakDay}`
                      : `${selectedPaint.priceCoins.toLocaleString()} monedas`}
                  </span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-7 gap-2">
                  {PAINT_FINISHES.map((paint) => {
                    const unlocked = unlockedPaints.includes(paint.id);
                    const equipped = equippedLoadout.paintId === paint.id;
                    const previewing = previewLoadout.paintId === paint.id;
                    const swatchStyle: React.CSSProperties = paint.stripeHex
                      ? {
                          background: `linear-gradient(135deg, ${paint.hex} 0%, ${paint.hex} 38%, ${paint.stripeHex} 38%, ${paint.stripeHex} 56%, ${paint.hex} 56%, ${paint.hex} 72%, ${paint.stripeHex} 72%, ${paint.stripeHex} 84%, ${paint.hex} 84%)`,
                        }
                      : { backgroundColor: paint.hex };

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
                          unlocked
                            ? ''
                            : paint.streakOnly
                            ? ` · Exclusiva Racha Día ${paint.streakDay}`
                            : ` · ${paint.priceCoins.toLocaleString()} monedas`
                        }`}
                        aria-label={paint.name}
                        className={`relative h-9 rounded-lg border-2 transition-transform flex items-center justify-center ${
                          equipped
                            ? 'border-amber-400 scale-105'
                            : previewing
                            ? 'border-sky-300 scale-105'
                            : 'border-white/20 hover:border-white/50'
                        }`}
                        style={swatchStyle}
                      >
                        {!unlocked && (
                          <span className="px-1 py-0.5 rounded bg-slate-950/75 flex items-center gap-0.5 text-[9px] font-bold text-white">
                            <Lock className="w-2.5 h-2.5" />
                            {paint.streakOnly ? `D${paint.streakDay}` : ''}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {!unlockedPaints.includes(previewLoadout.paintId) &&
                  (selectedPaint.streakOnly ? (
                    <button
                      type="button"
                      onClick={() => {
                        handleClose();
                        onOpenDailyStreak?.();
                      }}
                      className="w-full py-1.5 px-3 bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/50 text-fuchsia-200 font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Flame className="w-3.5 h-3.5 text-amber-300" />
                      Pintura Única · Desbloquea en Racha Día {selectedPaint.streakDay}
                    </button>
                  ) : (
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
                      Comprar pintura {selectedPaint.name} (
                      {selectedPaint.priceCoins.toLocaleString()})
                    </button>
                  ))}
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
