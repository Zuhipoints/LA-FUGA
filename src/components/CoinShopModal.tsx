import React, { useState } from 'react';
import { CheckCircle2, Coins, CreditCard, LogIn, Sparkles, X } from 'lucide-react';
import { COIN_SHOP_PACKAGES } from '../types/multiplayer';

interface CoinShopModalProps {
  open: boolean;
  coins: number;
  isAuthenticated: boolean;
  busy: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onBuyPack: (packageId: string) => Promise<number | null>;
}

export const CoinShopModal: React.FC<CoinShopModalProps> = ({
  open,
  coins,
  isAuthenticated,
  busy,
  errorMsg,
  onClose,
  onSignIn,
  onBuyPack,
}) => {
  const [creditedCoins, setCreditedCoins] = useState<number | null>(null);

  if (!open) return null;

  const handleBuy = async (packageId: string) => {
    setCreditedCoins(null);
    const added = await onBuyPack(packageId);
    if (added && added > 0) {
      setCreditedCoins(added);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coin-shop-title"
    >
      <div className="w-full max-w-xl max-h-[90dvh] bg-slate-900 border border-amber-400/35 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-slate-950 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Coins className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="coin-shop-title"
                className="text-base sm:text-lg font-bold font-display text-white truncate"
              >
                Tienda de Monedas de Oro
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Prototipo de recarga en USD ($) · Acreditación inmediata en tu cuenta
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0"
            aria-label="Cerrar tienda de monedas"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Balance Strip */}
        <div className="px-4 py-2.5 sm:px-6 bg-slate-900/90 border-b border-white/10 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-300">Saldo actual de monedas</span>
          <div className="px-3 py-1 bg-amber-500/15 border border-amber-400/40 rounded-lg flex items-center gap-1.5 text-sm font-bold text-amber-300 tabular-nums">
            <Coins className="w-4 h-4 text-amber-400" />
            <span>{isAuthenticated ? coins.toLocaleString() : '—'}</span>
          </div>
        </div>

        {/* Packages Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-3.5 flex-1">
          {errorMsg && (
            <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-xl px-3.5 py-2.5">
              {errorMsg}
            </div>
          )}

          {creditedCoins !== null && (
            <div className="text-xs text-emerald-200 bg-emerald-950/70 border border-emerald-400/40 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                ¡Recarga completada! Se acreditaron{' '}
                <strong className="text-white">+{creditedCoins.toLocaleString()}</strong> monedas de
                oro.
              </span>
            </div>
          )}

          {!isAuthenticated && (
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-amber-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-300">
                Inicia sesión con Google para guardar las monedas compradas en tu cuenta.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                disabled={busy}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Entrar con Google
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {COIN_SHOP_PACKAGES.map((pkg) => (
              <div
                key={pkg.id}
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 transition-colors ${
                  pkg.badge
                    ? 'bg-amber-500/10 border-amber-400/50'
                    : 'bg-slate-950/75 border-white/12'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Coins className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="text-lg font-bold font-display text-white tabular-nums">
                        {pkg.coins.toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">Monedas de oro</div>
                  </div>
                  {pkg.badge && (
                    <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center gap-1 shrink-0">
                      <Sparkles className="w-2.5 h-2.5" />
                      {pkg.badge}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-[11px] font-medium text-emerald-300">
                    {pkg.bonusLabel || 'Paquete estándar'}
                  </span>
                  <button
                    type="button"
                    disabled={busy || !isAuthenticated}
                    onClick={() => void handleBuy(pkg.id)}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors tabular-nums shrink-0"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    {pkg.priceUsd} USD
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 bg-slate-950 border-t border-white/10 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400">
            Modo prototipo: no se realiza ningún cobro bancario real.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors shrink-0"
          >
            Volver al Menú
          </button>
        </div>
      </div>
    </div>
  );
};
