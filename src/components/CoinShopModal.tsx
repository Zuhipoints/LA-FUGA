import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Landmark,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  computeBsAmount,
  fetchOfficialBcvRate,
  formatBs,
  type BcvRateInfo,
} from '../services/bcvService';
import {
  COIN_SHOP_PACKAGES,
  PAGOMOVIL_RECIPIENT,
  type CoinShopPackage,
  type PagoMovilRequestDoc,
} from '../types/multiplayer';

interface CoinShopModalProps {
  open: boolean;
  coins: number;
  isAuthenticated: boolean;
  isAdmin: boolean;
  userRequests: PagoMovilRequestDoc[];
  adminPendingRequests: PagoMovilRequestDoc[];
  adminApprovedRequests: PagoMovilRequestDoc[];
  busy: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onSubmitPagoMovil: (payload: {
    packageId: string;
    bcvRate: number;
    senderPhoneLast4: string;
    referenceLast6: string;
    paidBs: number;
  }) => Promise<PagoMovilRequestDoc | null>;
  onApprovePagoMovil: (requestId: string) => Promise<number | null>;
  onRejectPagoMovil: (requestId: string, reason: string) => Promise<boolean>;
  onOpenAdminTab?: () => void;
  onRefreshShopData?: () => void;
  refreshingShop?: boolean;
  onRefreshAdminData?: () => void;
  refreshingAdmin?: boolean;
}

type ShopTab = 'buy' | 'admin';

export const CoinShopModal: React.FC<CoinShopModalProps> = ({
  open,
  coins,
  isAuthenticated,
  isAdmin,
  userRequests,
  adminPendingRequests,
  adminApprovedRequests,
  busy,
  errorMsg,
  onClose,
  onSignIn,
  onSubmitPagoMovil,
  onApprovePagoMovil,
  onRejectPagoMovil,
  onOpenAdminTab,
  onRefreshShopData,
  refreshingShop = false,
  onRefreshAdminData,
  refreshingAdmin = false,
}) => {
  const [activeTab, setActiveTab] = useState<ShopTab>('buy');
  const [bcvInfo, setBcvInfo] = useState<BcvRateInfo | null>(null);
  const [bcvLoading, setBcvLoading] = useState(false);
  const [bcvError, setBcvError] = useState<string | null>(null);

  const [selectedPkg, setSelectedPkg] = useState<CoinShopPackage | null>(null);
  const [showAlreadyPaidForm, setShowAlreadyPaidForm] = useState(false);
  const [phoneLast4, setPhoneLast4] = useState('');
  const [refLast6, setRefLast6] = useState('');
  const [paidBsInput, setPaidBsInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState<PagoMovilRequestDoc | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [adminMessage, setAdminMessage] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const loadBcvRate = useCallback(async () => {
    setBcvLoading(true);
    setBcvError(null);
    try {
      const info = await fetchOfficialBcvRate();
      setBcvInfo(info);
    } catch (err) {
      setBcvError(
        err instanceof Error ? err.message : 'No se pudo obtener la tasa oficial BCV.'
      );
    } finally {
      setBcvLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadBcvRate();
  }, [open, loadBcvRate]);

  useEffect(() => {
    if (!isAdmin && activeTab === 'admin') {
      setActiveTab('buy');
    }
  }, [isAdmin, activeTab]);

  const effectiveTab: ShopTab = isAdmin ? activeTab : 'buy';

  const expectedBsForSelected = useMemo(() => {
    if (!selectedPkg || !bcvInfo) return null;
    return computeBsAmount(selectedPkg.priceUsdValue, bcvInfo.rate);
  }, [selectedPkg, bcvInfo]);

  const adminInvestmentTotals = useMemo(() => {
    let totalBs = 0;
    let totalUsd = 0;
    let totalCoins = 0;
    for (const r of adminApprovedRequests) {
      totalBs += Number(r.paidBs) || 0;
      totalUsd += Number(r.usdAmount) || 0;
      totalCoins += Number(r.coins) || 0;
    }
    return {
      count: adminApprovedRequests.length,
      totalBs,
      totalUsd,
      totalCoins,
    };
  }, [adminApprovedRequests]);

  if (!open) return null;

  const copyValue = (key: string, val: string) => {
    try {
      void navigator.clipboard?.writeText(val);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Ignore clipboard errors in restricted browsers
    }
  };

  const handleSelectPackage = (pkg: CoinShopPackage) => {
    setSelectedPkg(pkg);
    setShowAlreadyPaidForm(false);
    setPhoneLast4('');
    setRefLast6('');
    setLocalError(null);
    setSubmittedNotice(null);
    if (bcvInfo) {
      setPaidBsInput(computeBsAmount(pkg.priceUsdValue, bcvInfo.rate).toFixed(2));
    } else {
      setPaidBsInput('');
    }
  };

  const handleOpenAlreadyPaid = () => {
    setLocalError(null);
    setShowAlreadyPaidForm(true);
    if (selectedPkg && bcvInfo && !paidBsInput.trim()) {
      setPaidBsInput(computeBsAmount(selectedPkg.priceUsdValue, bcvInfo.rate).toFixed(2));
    }
  };

  const handleSubmitValidation = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!selectedPkg) return;
    if (!bcvInfo) {
      setLocalError('Actualiza la tasa oficial BCV antes de validar el pago.');
      return;
    }

    const cleanPhone4 = phoneLast4.replace(/\D/g, '').trim();
    if (!/^\d{4}$/.test(cleanPhone4)) {
      setLocalError('Ingresa exactamente los últimos 4 dígitos del teléfono emisor.');
      return;
    }

    const cleanRef6 = refLast6.replace(/\D/g, '').trim();
    if (!/^\d{6}$/.test(cleanRef6)) {
      setLocalError('Ingresa exactamente los últimos 6 dígitos de la referencia PagoMóvil.');
      return;
    }

    const normalizedBs = Number(paidBsInput.replace(',', '.').trim());
    if (!Number.isFinite(normalizedBs) || normalizedBs <= 0) {
      setLocalError('Ingresa un monto válido pagado en Bolívares (Bs.).');
      return;
    }

    const expectedBs = computeBsAmount(selectedPkg.priceUsdValue, bcvInfo.rate);
    if (normalizedBs < expectedBs * 0.99) {
      setLocalError(
        `El monto ingresado (${formatBs(normalizedBs)} Bs.) es menor al monto BCV requerido (${formatBs(expectedBs)} Bs.).`
      );
      return;
    }

    const created = await onSubmitPagoMovil({
      packageId: selectedPkg.id,
      bcvRate: bcvInfo.rate,
      senderPhoneLast4: cleanPhone4,
      referenceLast6: cleanRef6,
      paidBs: normalizedBs,
    });

    if (created) {
      setSubmittedNotice(created);
      setShowAlreadyPaidForm(false);
      setSelectedPkg(null);
      setPhoneLast4('');
      setRefLast6('');
      setPaidBsInput('');
    }
  };

  const handleApprove = async (req: PagoMovilRequestDoc) => {
    setAdminMessage(null);
    const added = await onApprovePagoMovil(req.id);
    if (added && added > 0) {
      setAdminMessage(
        `Aprobado #${req.referenceLast6}: +${added.toLocaleString()} monedas acreditadas a ${req.playerName}.`
      );
    }
  };

  const handleReject = async (req: PagoMovilRequestDoc) => {
    setAdminMessage(null);
    const reason = rejectReasons[req.id] || 'Pago no localizado en banco (0102).';
    const ok = await onRejectPagoMovil(req.id, reason);
    if (ok) {
      setAdminMessage(`Solicitud #${req.referenceLast6} rechazada.`);
    }
  };

  const combinedError = localError || errorMsg;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coin-shop-title"
    >
      <div className="w-full max-w-2xl max-h-[92dvh] bg-slate-900 border border-amber-400/35 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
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
                Tienda de Monedas · PagoMóvil BCV
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                Conversión oficial Banco Central de Venezuela + Validación Firebase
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

        {/* Balance + Live BCV Rate Bar */}
        <div className="px-4 py-2.5 sm:px-6 bg-slate-900/95 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-300">Saldo:</span>
            <div className="px-2.5 py-1 bg-amber-500/15 border border-amber-400/40 rounded-lg flex items-center gap-1.5 text-xs sm:text-sm font-bold text-amber-300 tabular-nums">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              <span>{isAuthenticated ? coins.toLocaleString() : '—'}</span>
            </div>
            {isAuthenticated && onRefreshShopData && (
              <button
                type="button"
                onClick={onRefreshShopData}
                disabled={refreshingShop || busy}
                title="Actualizar saldo y estado de recargas"
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-semibold text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 text-amber-400 ${refreshingShop ? 'animate-spin' : ''}`}
                />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-400/30 text-[11px] text-sky-200 tabular-nums flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              {bcvLoading ? (
                <span>Consultando BCV...</span>
              ) : bcvInfo ? (
                <span>
                  Tasa BCV: <strong className="text-white">{formatBs(bcvInfo.rate)} Bs./$</strong>
                </span>
              ) : (
                <span className="text-rose-300">BCV sin señal</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadBcvRate()}
              disabled={bcvLoading}
              title="Actualizar tasa oficial BCV"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${bcvLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Admin Mode Switcher (only for verified admin account) */}
        {isAdmin && (
          <div className="px-4 py-2 sm:px-6 bg-slate-950/70 border-b border-white/10 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('buy')}
              className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                effectiveTab === 'buy'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              Tienda PagoMóvil
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('admin');
                onOpenAdminTab?.();
              }}
              className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                effectiveTab === 'admin'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Validador Admin
              {adminPendingRequests.length > 0 ? ` (${adminPendingRequests.length})` : ''}
            </button>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {bcvError && (
            <div className="text-xs text-amber-200 bg-amber-950/60 border border-amber-400/40 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span>{bcvError}</span>
              <button
                type="button"
                onClick={() => void loadBcvRate()}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] shrink-0"
              >
                Reintentar
              </button>
            </div>
          )}

          {combinedError && (
            <div className="text-xs text-rose-300 bg-rose-950/70 border border-rose-500/40 rounded-xl px-3.5 py-2.5 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{combinedError}</span>
            </div>
          )}

          {submittedNotice && (
            <div className="text-xs text-emerald-200 bg-emerald-950/70 border border-emerald-400/40 rounded-xl px-3.5 py-3 space-y-1">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>¡Pago enviado al validador Firebase!</span>
              </div>
              <p className="text-slate-200 leading-relaxed">
                Referencia <strong className="font-mono">#{submittedNotice.referenceLast6}</strong>{' '}
                por <strong className="text-white">{formatBs(submittedNotice.paidBs)} Bs.</strong>{' '}
                (teléfono ****{submittedNotice.senderPhoneLast4}) recibida. Al confirmarse en
                banco se acreditarán{' '}
                <strong className="text-amber-300">
                  +{submittedNotice.coins.toLocaleString()} monedas
                </strong>
                .
              </p>
            </div>
          )}

          {!isAuthenticated && (
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-amber-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-300">
                Inicia sesión con Google para comprar monedas por PagoMóvil y validar tu recarga en Firebase.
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

          {effectiveTab === 'admin' ? (
            <div className="space-y-3">
              {/* Total Player Investment Counter (Bs. & USD) */}
              <div className="bg-slate-950/90 border border-emerald-400/35 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                    <TrendingUp className="w-4 h-4 shrink-0" />
                    <span>Inversión Total en la Tienda (Aprobados)</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {adminInvestmentTotals.count} compras ·{' '}
                    {adminInvestmentTotals.totalCoins.toLocaleString()} monedas
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                  <div className="bg-slate-900 border border-white/10 rounded-lg p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      Total Invertido en Bolívares
                    </div>
                    <div className="text-base sm:text-lg font-extrabold font-mono text-emerald-300 mt-0.5">
                      {formatBs(adminInvestmentTotals.totalBs)} Bs.
                    </div>
                  </div>
                  <div className="bg-slate-900 border border-white/10 rounded-lg p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      Valor Total en Dólares
                    </div>
                    <div className="text-base sm:text-lg font-extrabold font-mono text-amber-300 mt-0.5">
                      ${adminInvestmentTotals.totalUsd.toFixed(2)} USD
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-300 gap-2">
                <span className="font-semibold">Solicitudes PagoMóvil pendientes de validar</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-400 tabular-nums">
                    {adminPendingRequests.length} pendientes
                  </span>
                  {onRefreshAdminData && (
                    <button
                      type="button"
                      onClick={onRefreshAdminData}
                      disabled={refreshingAdmin || busy}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-semibold text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 text-emerald-400 ${
                          refreshingAdmin ? 'animate-spin' : ''
                        }`}
                      />
                      Actualizar
                    </button>
                  )}
                </div>
              </div>

              {adminMessage && (
                <div className="text-xs text-emerald-200 bg-emerald-950/70 border border-emerald-400/40 rounded-xl px-3.5 py-2.5">
                  {adminMessage}
                </div>
              )}

              {adminPendingRequests.length === 0 ? (
                <div className="text-xs text-slate-400 bg-slate-950/70 border border-white/10 rounded-xl p-6 text-center">
                  No hay pagos PagoMóvil pendientes por verificar ahora mismo.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {adminPendingRequests.map((req) => {
                    const amountMatch = req.paidBs >= req.expectedBs * 0.99;
                    return (
                      <div
                        key={req.id}
                        className="bg-slate-950/85 border border-white/12 rounded-xl p-3.5 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-white">{req.playerName}</div>
                            <div className="text-[11px] text-amber-300 font-semibold">
                              +{req.coins.toLocaleString()} monedas · ${req.usdAmount.toFixed(2)} USD
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              amountMatch
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                                : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                            }`}
                          >
                            {amountMatch ? 'Monto BCV exacto' : 'Revisar monto'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-900/90 border border-white/10 rounded-lg p-2.5 text-[11px] tabular-nums">
                          <div>
                            <div className="text-slate-400">Tel. emisor</div>
                            <div className="font-mono font-bold text-white">
                              ****{req.senderPhoneLast4}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Ref. 6 dígitos</div>
                            <div className="font-mono font-bold text-amber-300">
                              #{req.referenceLast6}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Esperado BCV</div>
                            <div className="font-mono text-slate-200">
                              {formatBs(req.expectedBs)} Bs.
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">Pagado reportado</div>
                            <div className="font-mono font-bold text-emerald-300">
                              {formatBs(req.paidBs)} Bs.
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={rejectReasons[req.id] || ''}
                            onChange={(e) =>
                              setRejectReasons((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Motivo si rechazas (opcional)"
                            className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 outline-none"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReject(req)}
                            className="px-3 py-1.5 bg-rose-950 hover:bg-rose-900 border border-rose-500/40 text-rose-200 font-semibold text-xs rounded-lg disabled:opacity-50"
                          >
                            Rechazar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApprove(req)}
                            className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-lg disabled:opacity-50"
                          >
                            Aprobar (+{req.coins.toLocaleString()})
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : selectedPkg ? (
            /* Selected Package -> PagoMóvil Checkout & ¡YA PAGUÉ! Form */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPkg(null);
                    setShowAlreadyPaidForm(false);
                    setLocalError(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Cambiar paquete
                </button>
                <div className="text-xs font-bold text-amber-300 tabular-nums">
                  {selectedPkg.coins.toLocaleString()} monedas · {selectedPkg.priceUsd} USD
                </div>
              </div>

              {/* PagoMóvil Recipient Box */}
              <div className="bg-slate-950/90 border border-emerald-400/35 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-white">
                      Datos PagoMóvil · {PAGOMOVIL_RECIPIENT.bankName}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                    Banco {PAGOMOVIL_RECIPIENT.bankCode}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-slate-900 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-400">Código Banco</div>
                      <div className="font-mono font-bold text-white text-sm">
                        {PAGOMOVIL_RECIPIENT.bankCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('bank', PAGOMOVIL_RECIPIENT.bankCode)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      title="Copiar banco"
                    >
                      {copiedField === 'bank' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="bg-slate-900 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-400">Cédula</div>
                      <div className="font-mono font-bold text-white text-sm">
                        {PAGOMOVIL_RECIPIENT.cedula}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('cedula', PAGOMOVIL_RECIPIENT.cedula)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      title="Copiar cédula"
                    >
                      {copiedField === 'cedula' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="bg-slate-900 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] text-slate-400">Teléfono</div>
                      <div className="font-mono font-bold text-white text-sm">
                        {PAGOMOVIL_RECIPIENT.phone}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyValue('phone', PAGOMOVIL_RECIPIENT.phone)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      title="Copiar teléfono"
                    >
                      {copiedField === 'phone' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Exact Bs. conversion at BCV Official Rate */}
                <div className="bg-amber-500/10 border border-amber-400/40 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-amber-200 font-medium">
                      Monto exacto a transferir (Tasa Oficial BCV)
                    </div>
                    <div className="text-xl font-extrabold font-mono text-white tabular-nums mt-0.5">
                      {expectedBsForSelected !== null
                        ? `${formatBs(expectedBsForSelected)} Bs.`
                        : 'Calculando tasa BCV...'}
                    </div>
                    {bcvInfo && (
                      <div className="text-[10px] text-slate-300 mt-0.5 tabular-nums">
                        {selectedPkg.priceUsd} USD × {formatBs(bcvInfo.rate)} Bs./$ ({bcvInfo.sourceLabel} · {bcvInfo.updatedAtLabel})
                      </div>
                    )}
                  </div>
                  {expectedBsForSelected !== null && (
                    <button
                      type="button"
                      onClick={() => copyValue('amount', expectedBsForSelected.toFixed(2))}
                      className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 shrink-0"
                    >
                      {copiedField === 'amount' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" /> Monto copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-amber-400" /> Copiar Bs.
                        </>
                      )}
                    </button>
                  )}
                </div>

                {!showAlreadyPaidForm ? (
                  <button
                    type="button"
                    disabled={!isAuthenticated || !bcvInfo || busy}
                    onClick={handleOpenAlreadyPaid}
                    className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-sm rounded-xl transition-colors shadow-lg"
                  >
                    ¡YA PAGUÉ! · Validar PagoMóvil
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => void handleSubmitValidation(e)}
                    className="space-y-3 pt-2 border-t border-white/10"
                  >
                    <div className="text-xs font-bold text-emerald-300">
                      Completa los datos de tu comprobante para validar por Firebase:
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="space-y-1 block">
                        <span className="text-[11px] text-slate-300 block">
                          Últimos 4 nº teléfono emisor
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={phoneLast4}
                          onChange={(e) => setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="Ej: 4774"
                          className="w-full bg-slate-900 border border-white/20 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
                          required
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-[11px] text-slate-300 block">
                          Últimos 6 dígitos referencia
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={refLast6}
                          onChange={(e) => setRefLast6(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Ej: 839201"
                          className="w-full bg-slate-900 border border-white/20 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
                          required
                        />
                      </label>

                      <label className="space-y-1 block">
                        <span className="text-[11px] text-slate-300 block">
                          Monto pagado en Bolívares
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={paidBsInput}
                          onChange={(e) => setPaidBsInput(e.target.value.replace(/[^0-9.,]/g, ''))}
                          placeholder={
                            expectedBsForSelected !== null
                              ? expectedBsForSelected.toFixed(2)
                              : '0.00'
                          }
                          className="w-full bg-slate-900 border border-white/20 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
                          required
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAlreadyPaidForm(false)}
                        className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs rounded-xl transition-colors"
                      >
                        {busy ? 'Validando en Firebase...' : 'Confirmar y Validar Pago'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          ) : (
            /* Packages List */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COIN_SHOP_PACKAGES.map((pkg) => {
                const bsAmount = bcvInfo ? computeBsAmount(pkg.priceUsdValue, bcvInfo.rate) : null;
                return (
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
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {pkg.bonusLabel || 'Monedas de oro'}
                        </div>
                      </div>
                      {pkg.badge && (
                        <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold flex items-center gap-1 shrink-0">
                          <Sparkles className="w-2.5 h-2.5" />
                          {pkg.badge}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <div className="tabular-nums">
                        <div className="text-xs font-bold text-white">{pkg.priceUsd} USD</div>
                        <div className="text-[11px] font-mono text-emerald-300">
                          {bsAmount !== null ? `${formatBs(bsAmount)} Bs. BCV` : 'Cargando Bs...'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !isAuthenticated}
                        onClick={() => handleSelectPackage(pkg)}
                        className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors shrink-0"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        PagoMóvil
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* User's PagoMóvil Validation History */}
          {isAuthenticated && effectiveTab === 'buy' && userRequests.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="text-xs font-semibold text-slate-300">
                Mis validaciones PagoMóvil en Firebase
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {userRequests.map((req) => (
                  <div
                    key={req.id}
                    className="bg-slate-950/80 border border-white/10 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="text-white font-semibold truncate">
                        +{req.coins.toLocaleString()} monedas · Ref #{req.referenceLast6}
                      </div>
                      <div className="text-slate-400 tabular-nums">
                        {formatBs(req.paidBs)} Bs. · Tel ****{req.senderPhoneLast4}
                        {req.status === 'rejected' && req.rejectionReason
                          ? ` · ${req.rejectionReason}`
                          : ''}
                      </div>
                    </div>
                    {req.status === 'approved' ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold flex items-center gap-1 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Aprobado
                      </span>
                    ) : req.status === 'rejected' ? (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold flex items-center gap-1 shrink-0">
                        <XCircle className="w-3 h-3" /> Rechazado
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" /> En revisión
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-6 bg-slate-950 border-t border-white/10 flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400">
            PagoMóvil BDV (0102) · Tasa BCV oficial en tiempo real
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
