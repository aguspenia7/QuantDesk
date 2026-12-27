"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { formatPrice } from "@/lib/format";

export interface FollowableSignal {
  id?: string;
  symbol: string;
  market: string;
  timeframe: string;
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  currency: "USDT" | "USD" | "ARS";
  reasons?: string[];
}

interface BybitInstrumentPayload {
  info: {
    symbol: string;
    tickSize: string;
    qtyStep: string;
    minOrderQty: number;
    minNotionalValue: number;
    maxLeverage: number;
    lastPrice: number;
  };
  testnet: boolean;
  demoMode?: boolean;
  bybitConfigured: boolean;
}

interface PresetOption {
  id: string;
  label: string;
  tag: string;
  marginUsd: number;
  leverage: number;
}

const PRESET_OPTIONS: PresetOption[] = [
  { id: "p1", label: "x25 · $0.30", tag: "Micro Scalp", marginUsd: 0.3, leverage: 25 },
  { id: "p2", label: "x20 · $0.50", tag: "Micro Seguro", marginUsd: 0.5, leverage: 20 },
  { id: "p3", label: "x10 · $1.00", tag: "Equilibrado", marginUsd: 1.0, leverage: 10 },
  { id: "p4", label: "x25 · $1.00", tag: "Agresivo", marginUsd: 1.0, leverage: 25 },
  { id: "p5", label: "x10 · $2.50", tag: "Moderado", marginUsd: 2.5, leverage: 10 },
  { id: "p6", label: "x5 · $5.00", tag: "Conservador", marginUsd: 5.0, leverage: 5 },
  { id: "p7", label: "x10 · $5.00", tag: "Estándar", marginUsd: 5.0, leverage: 10 },
  { id: "p8", label: "x20 · $5.00", tag: "Avanzado", marginUsd: 5.0, leverage: 20 },
];

interface BybitFollowModalProps {
  signal: FollowableSignal | null;
  onClose: () => void;
  onExecuted?: () => void;
}

export function BybitFollowModal({ signal, onClose, onExecuted }: BybitFollowModalProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>("p1");
  const [customMode, setCustomMode] = useState(false);
  const [marginUsd, setMarginUsd] = useState<number>(0.3);
  const [leverage, setLeverage] = useState<number>(25);
  const [attachTpSl, setAttachTpSl] = useState(true);

  const [instData, setInstData] = useState<BybitInstrumentPayload | null>(null);
  const [loadingInst, setLoadingInst] = useState(false);
  const [instError, setInstError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!signal) return;
    setResult(null);
    setInstError(null);
    setLoadingInst(true);

    fetch(`/api/bybit/instrument?symbol=${encodeURIComponent(signal.symbol)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setInstData(json as BybitInstrumentPayload);
      })
      .catch((err) => {
        setInstData(null);
        setInstError(err instanceof Error ? err.message : "Par no disponible en Bybit Linear");
      })
      .finally(() => setLoadingInst(false));
  }, [signal]);

  const handleSelectPreset = (p: PresetOption) => {
    setCustomMode(false);
    setSelectedPresetId(p.id);
    setMarginUsd(p.marginUsd);
    setLeverage(p.leverage);
    setResult(null);
  };

  const livePrice = instData?.info.lastPrice ?? signal?.entryPrice ?? 0;
  const notionalUsd = marginUsd * leverage;
  const estQty = livePrice > 0 ? notionalUsd / livePrice : 0;

  const minNotionalRequired = useMemo(() => {
    if (!instData) return 5;
    return Math.max(
      instData.info.minNotionalValue,
      instData.info.minOrderQty * instData.info.lastPrice,
    );
  }, [instData]);

  const belowMinimum = instData !== null && notionalUsd < minNotionalRequired;
  const exceedsMaxLev = instData !== null && leverage > instData.info.maxLeverage;

  const isShort = signal?.type === "SHORT" || signal?.type === "VENTA";

  const estProfitUsd = useMemo(() => {
    if (!signal || livePrice <= 0) return 0;
    const pct = isShort
      ? (livePrice - signal.takeProfit) / livePrice
      : (signal.takeProfit - livePrice) / livePrice;
    return pct * notionalUsd;
  }, [signal, livePrice, isShort, notionalUsd]);

  const estLossUsd = useMemo(() => {
    if (!signal || livePrice <= 0) return 0;
    const pct = isShort
      ? (signal.stopLoss - livePrice) / livePrice
      : (livePrice - signal.stopLoss) / livePrice;
    return pct * notionalUsd;
  }, [signal, livePrice, isShort, notionalUsd]);

  if (!signal) return null;

  const handleExecute = async () => {
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch("/api/bybit/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signalId: signal.id,
          symbol: signal.symbol,
          side: isShort ? "Sell" : "Buy",
          marginUsd,
          leverage,
          attachTpSl,
          takeProfit: signal.takeProfit,
          stopLoss: signal.stopLoss,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setResult({ ok: false, message: json.error || "No se pudo ejecutar la orden en Bybit." });
      } else if (json.simulated) {
        setResult({
          ok: true,
          message: `Orden SIMULADA (Modo Demo Público) registrada con precios reales de Bybit · Qty: ${json.order.qty} · ID: ${json.order.bybitOrderId}`,
        });
        onExecuted?.();
      } else {
        setResult({
          ok: true,
          message: `¡Orden ${isShort ? "SHORT" : "LONG"} abierta en Bybit (${json.order.testnet ? "Testnet" : "Mainnet"})! Qty: ${json.order.qty} · ID: ${json.order.bybitOrderId || json.order.id}`,
        });
        onExecuted?.();
      }
    } catch {
      setResult({ ok: false, message: "Error de red enviando la orden a Bybit." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        className="surface-card w-full max-w-2xl overflow-hidden rounded-2xl shadow-2xl"
        style={{ backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: "var(--border-main)" }}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                isShort
                  ? "bg-rose-500/15 text-rose-400"
                  : "bg-emerald-500/15 text-emerald-400"
              }`}
            >
              {isShort ? <TrendingDown className="h-5 w-5" /> : <TrendingUp className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">
                  Seguir en Bybit · {signal.symbol}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isShort
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  {signal.type} ({signal.timeframe})
                </span>
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300 ring-1 ring-amber-400/30">
                  Confianza {signal.score}/100
                </span>
                {instData && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      instData.demoMode
                        ? "bg-amber-500/20 text-amber-300"
                        : instData.testnet
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {instData.demoMode
                      ? "SIMULADOR DEMO"
                      : instData.testnet
                        ? "TESTNET DEMO"
                        : "MAINNET REAL"}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400">
                Elegí el margen en USD y la palanca para copiar solo esta alerta en Futuros Perpetuos USDT.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[80vh] space-y-5 overflow-y-auto p-5">
          {/* Signal Price Summary */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-[#0A0A0D] p-3.5 font-mono text-xs sm:grid-cols-4">
            <div>
              <div className="font-sans text-[11px] text-zinc-400">Precio Live Bybit</div>
              <div className="mt-0.5 text-sm font-bold text-white">
                {loadingInst ? "..." : formatPrice(livePrice, "USDT")}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-zinc-400">Entrada Señal</div>
              <div className="mt-0.5 text-sm font-bold text-zinc-200">
                {formatPrice(signal.entryPrice, "USDT")}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-emerald-400">Take Profit</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-400">
                {formatPrice(signal.takeProfit, "USDT")}
              </div>
            </div>
            <div>
              <div className="font-sans text-[11px] text-rose-400">Stop Loss</div>
              <div className="mt-0.5 text-sm font-bold text-rose-400">
                {formatPrice(signal.stopLoss, "USDT")}
              </div>
            </div>
          </div>

          {/* Preset Margin + Leverage Grid */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">
                Elegí monto y palanca (Opciones rápidas)
              </span>
              <button
                type="button"
                onClick={() => setCustomMode((v) => !v)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  customMode
                    ? "bg-amber-400 text-zinc-950"
                    : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white"
                }`}
              >
                {customMode ? "Usando personalizado" : "Personalizar monto / palanca"}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PRESET_OPTIONS.map((p) => {
                const posUsd = p.marginUsd * p.leverage;
                const tooSmall = instData !== null && posUsd < minNotionalRequired;
                const active = !customMode && selectedPresetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p)}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50"
                        : "border-zinc-800 bg-[#0A0A0D] hover:border-zinc-700 hover:bg-zinc-900"
                    } ${tooSmall ? "opacity-55" : ""}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-amber-300">
                        x{p.leverage}
                      </span>
                      <span className="text-[10px] text-zinc-400">{p.tag}</span>
                    </div>
                    <div className="mt-1 font-mono text-base font-bold text-white">
                      ${p.marginUsd.toFixed(2)} <span className="text-[11px] font-normal text-zinc-400">USD</span>
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-zinc-400">
                      Posición: <b className="text-zinc-200">${posUsd.toFixed(2)}</b>
                      {tooSmall && <span className="ml-1 text-rose-400">(bajo mín.)</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Margin & Leverage Inputs */}
          {customMode && (
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.05] p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                  Margen a arriesgar (USD)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={marginUsd}
                  onChange={(e) => setMarginUsd(Math.max(0.1, Number(e.target.value) || 0.1))}
                  className="w-full rounded-lg border border-zinc-700 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-white focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-semibold text-zinc-300">
                  <span>Palanca (Leverage)</span>
                  <span className="font-mono text-amber-300">x{leverage}</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={instData?.info.maxLeverage ? Math.min(50, instData.info.maxLeverage) : 50}
                  value={leverage}
                  onChange={(e) => setLeverage(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-400"
                />
              </div>
            </div>
          )}

          {/* Live Order Risk Preview */}
          <div className="rounded-xl border border-zinc-800 bg-[#0A0A0D] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">Resumen antes de ejecutar</span>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={attachTpSl}
                  onChange={(e) => setAttachTpSl(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-400"
                />
                Adjuntar TP y SL automáticos
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
              <div>
                <div className="font-sans text-[11px] text-zinc-500">Tu margen</div>
                <div className="mt-0.5 font-bold text-white">${marginUsd.toFixed(2)} USD</div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-zinc-500">Posición total (x{leverage})</div>
                <div className="mt-0.5 font-bold text-amber-300">
                  ${notionalUsd.toFixed(2)} USDT
                </div>
                <div className="text-[10px] text-zinc-500">
                  ~{estQty >= 1 ? estQty.toFixed(3) : estQty.toFixed(5)} {signal.symbol.replace("USDT", "")}
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-zinc-500">Ganancia est. (TP)</div>
                <div className="mt-0.5 font-bold text-emerald-400">
                  {estProfitUsd >= 0 ? "+" : ""}${estProfitUsd.toFixed(2)} USD
                </div>
              </div>
              <div>
                <div className="font-sans text-[11px] text-zinc-500">Riesgo est. (SL)</div>
                <div className="mt-0.5 font-bold text-rose-400">
                  -${Math.abs(estLossUsd).toFixed(2)} USD
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-1.5 border-t border-zinc-800/70 pt-2.5 text-[11px] text-zinc-400">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                <b>Protección por invalidación activa:</b> si una vela posterior cierra contradiciendo esta señal, tu posición en Bybit se cierra automáticamente (<code className="font-mono">reduceOnly</code>).
              </span>
            </div>
          </div>

          {/* Warnings / Validation */}
          {instError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{instError}</span>
            </div>
          )}

          {instData && !instData.bybitConfigured && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400" />
                Todavía no vinculaste tu cuenta de Bybit.
              </span>
              <Link
                href="/settings"
                onClick={onClose}
                className="rounded-full bg-amber-400 px-3 py-1 font-bold text-zinc-950 hover:bg-amber-300"
              >
                Conectar Bybit en Ajustes →
              </Link>
            </div>
          )}

          {belowMinimum && instData && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Bybit pide un mínimo nocional de <b>${minNotionalRequired.toFixed(2)} USDT</b> para{" "}
                <b>{signal.symbol}</b>. Con palanca <b>x{leverage}</b> necesitás al menos{" "}
                <b>${((minNotionalRequired / leverage) * 1.05).toFixed(2)} USD</b> de margen (elegí otra opción más arriba).
              </span>
            </div>
          )}

          {exceedsMaxLev && instData && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              La palanca máxima permitida por Bybit para {signal.symbol} es x{instData.info.maxLeverage}.
            </div>
          )}

          {result && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-3 text-xs ${
                result.ok
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-200"
              }`}
            >
              <span className="flex items-center gap-2">
                {result.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span>{result.message}</span>
              </span>
              {result.ok && (
                <Link
                  href="/trades"
                  onClick={onClose}
                  className="rounded-full bg-amber-400 px-3 py-1 font-bold text-zinc-950 hover:bg-amber-300"
                >
                  Ver en Mis Operaciones →
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="flex items-center justify-end gap-2.5 border-t px-5 py-3.5"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderColor: "var(--border-main)",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-zinc-700 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleExecute}
            disabled={
              submitting ||
              loadingInst ||
              Boolean(instError) ||
              belowMinimum ||
              exceedsMaxLev ||
              !instData?.bybitConfigured
            }
            className={`flex items-center gap-2 rounded-full px-5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
              isShort
                ? "bg-rose-500 text-white hover:bg-rose-400"
                : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
            }`}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            {submitting
              ? "Enviando orden..."
              : instData?.demoMode
                ? `Simular ${isShort ? "SHORT" : "LONG"} (Demo) · $${marginUsd.toFixed(2)} x${leverage}`
                : `Abrir ${isShort ? "SHORT" : "LONG"} · $${marginUsd.toFixed(2)} x${leverage}`}
          </button>
        </div>
      </div>
    </div>
  );
}
