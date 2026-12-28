"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  History,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import { RiskCalculatorCard } from "@/components/trades/RiskCalculatorCard";
import { formatPrice, formatTimeAgo } from "@/lib/format";
import { resolveCanonicalSymbol } from "@/lib/market/default-assets";

interface LiveAccountSummary {
  accountType: string;
  totalEquity: number;
  walletBalance: number;
  availableBalance: number;
  marginInUse: number;
  unrealizedPnl: number;
  unrealizedRoiPercent: number;
}

interface LivePosition {
  key: string;
  orderId: string | null;
  symbol: string;
  side: "Buy" | "Sell";
  direction: "LONG" | "SHORT";
  size: number;
  qtyStr: string;
  entryPrice: number;
  markPrice: number;
  positionValue: number;
  marginUsd: number;
  leverage: number;
  unrealisedPnl: number;
  roiPercent: number;
  takeProfit: number | null;
  stopLoss: number | null;
  liqPrice: number | null;
  openedAt: string | null;
  followedSignal: {
    id: string;
    timeframe: string;
    type: string;
    score: number;
    signalEntryPrice: number;
  } | null;
}

interface FollowedOrderRow {
  id: string;
  symbol: string;
  side: string;
  direction: "LONG" | "SHORT";
  marginUsd: number;
  leverage: number;
  notionalUsd: number;
  qty: string;
  entryPrice: number;
  livePrice: number | null;
  exitPrice?: number | null;
  takeProfit: number | null;
  stopLoss: number | null;
  status: string;
  error?: string | null;
  pnlUsd: number | null;
  roiPercent: number | null;
  createdAt: string;
  signal: {
    timeframe: string;
    type: string;
    score: number;
  } | null;
}

interface ClosedPnlRow {
  id: string;
  symbol: string;
  side: string;
  qty: number;
  avgEntryPrice: number;
  avgExitPrice: number;
  closedPnl: number;
  leverage: number;
  createdTime: number;
  updatedTime: number;
}

interface PortfolioPayload {
  connected: boolean;
  demoMode: boolean;
  testnet: boolean;
  error?: string;
  account: LiveAccountSummary | null;
  positions: LivePosition[];
  followedOrders: FollowedOrderRow[];
  closedPnl: ClosedPnlRow[];
  syncedAt: string;
}

function formatUsdSigned(value: number): string {
  const abs = Math.abs(value);
  const decimals = abs < 1 ? 3 : 2;
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}$${abs.toFixed(decimals)}`;
}

function formatUsdPlain(value: number): string {
  const abs = Math.abs(value);
  const decimals = abs > 0 && abs < 0.1 ? 3 : 2;
  return `$${value.toFixed(decimals)}`;
}

function computeTpSlProgress(pos: LivePosition): number | null {
  if (!pos.takeProfit || !pos.stopLoss) return null;
  const isShort = pos.direction === "SHORT";
  const span = isShort ? pos.stopLoss - pos.takeProfit : pos.takeProfit - pos.stopLoss;
  if (span <= 0) return null;
  const raw = isShort
    ? (pos.stopLoss - pos.markPrice) / span
    : (pos.markPrice - pos.stopLoss) / span;
  return Math.max(0, Math.min(100, raw * 100));
}

export function MyTradesClient() {
  const [data, setData] = useState<PortfolioPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [closingKey, setClosingKey] = useState<string | null>(null);
  const [confirmCloseKey, setConfirmCloseKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [historyTab, setHistoryTab] = useState<"FOLLOWED" | "CLOSED">("FOLLOWED");
  const [priceAlerts, setPriceAlerts] = useState<
    Array<{
      id: string;
      symbol: string;
      displayName: string;
      direction: "ABOVE" | "BELOW";
      targetPrice: number;
      currency: "USDT" | "USD" | "ARS";
      note: string | null;
      status: string;
      triggeredPrice: number | null;
      createdAt: string;
    }>
  >([]);

  const fetchPriceAlerts = useCallback(async () => {
    try {
      const res = await fetch("/api/price-alerts", { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        setPriceAlerts(j.alerts ?? []);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const handleDeletePriceAlert = async (id: string) => {
    await fetch(`/api/price-alerts/${id}`, { method: "DELETE" });
    await fetchPriceAlerts();
  };

  const fetchPortfolio = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch("/api/bybit/portfolio", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as PortfolioPayload;
        setData(json);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchPortfolio(false);
    void fetchPriceAlerts();
    const interval = setInterval(() => {
      void fetchPortfolio(true);
    }, 8_000);
    return () => clearInterval(interval);
  }, [fetchPortfolio, fetchPriceAlerts]);

  const handleClosePosition = async (pos: LivePosition) => {
    setClosingKey(pos.key);
    setConfirmCloseKey(null);
    setBanner(null);
    try {
      const res = await fetch("/api/bybit/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: pos.orderId,
          symbol: pos.symbol,
          side: pos.side,
          qty: pos.qtyStr,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setBanner({ ok: true, text: json.message || `Posición ${pos.symbol} cerrada.` });
        await fetchPortfolio(false);
      } else {
        setBanner({ ok: false, text: json.error || "No se pudo cerrar la posición." });
      }
    } catch {
      setBanner({ ok: false, text: "Error de red al cerrar la posición." });
    } finally {
      setClosingKey(null);
    }
  };

  const closedStats = useMemo(() => {
    const rows = data?.closedPnl ?? [];
    const totalPnl = rows.reduce((acc, r) => acc + r.closedPnl, 0);
    const wins = rows.filter((r) => r.closedPnl > 0).length;
    const losses = rows.filter((r) => r.closedPnl < 0).length;

    // Build chronological cumulative PnL curve for sparkline
    const chrono = [...rows].sort((a, b) => a.updatedTime - b.updatedTime);
    let cum = 0;
    const curve = [0];
    for (const r of chrono) {
      cum += r.closedPnl;
      curve.push(Number(cum.toFixed(4)));
    }
    return { totalPnl, wins, losses, total: rows.length, curve };
  }, [data?.closedPnl]);

  if (loading && !data) {
    return (
      <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-20 text-muted">
        <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
        <p className="mt-3 text-xs">Consultando tu cuenta y posiciones en vivo de Bybit...</p>
      </div>
    );
  }

  const acc = data?.account;
  const positions = data?.positions ?? [];
  const followedOrders = data?.followedOrders ?? [];
  const closedPnl = data?.closedPnl ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
              <Wallet className="h-5 w-5 text-amber-400" />
              Mis Operaciones & Cuenta Bybit
            </h1>
            {data?.connected && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                  data.demoMode
                    ? "bg-amber-500/15 text-amber-300"
                    : data.testnet
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-emerald-500/15 text-emerald-400"
                }`}
              >
                {data.demoMode
                  ? "SIMULADOR DEMO"
                  : data.testnet
                    ? "TESTNET DEMO"
                    : "BYBIT MAINNET REAL"}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Saldo disponible, margen en juego y PyG en tiempo real calculada estrictamente{" "}
            <b className="text-body">desde tu precio real de entrada</b> al seguir cada alerta.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden items-center gap-1.5 rounded-full border border-theme px-3 py-1.5 font-mono text-[11px] text-muted sm:inline-flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            En vivo cada 8s
          </span>
          <button
            onClick={() => void fetchPortfolio(false)}
            disabled={refreshing}
            className="surface-card flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-main transition hover:border-amber-500/40 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-amber-400" : ""}`} />
            Actualizar
          </button>
          <Link
            href="/signals"
            className="flex items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300"
          >
            <Zap className="h-3.5 w-3.5" />
            Ir al Radar
          </Link>
        </div>
      </div>

      {/* Not Connected State */}
      {data && !data.connected && (
        <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border-amber-500/35 p-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-main">Conectá tu cuenta de Bybit</h2>
              <p className="mt-1 text-xs text-muted">
                {data.error ||
                  "Configurá tu API Key y Secret en Ajustes para ver tu saldo disponible, margen en operaciones activas y PyG en vivo."}
              </p>
            </div>
          </div>
          <Link
            href="/settings"
            className="rounded-full bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
          >
            Configurar Bybit en Ajustes →
          </Link>
        </div>
      )}

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
            banner.ok
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/35 bg-rose-500/10 text-rose-300"
          }`}
        >
          <span>{banner.text}</span>
          <button
            onClick={() => setBanner(null)}
            className="font-semibold underline opacity-80 hover:opacity-100"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Account Live KPIs (4 Clean Cards) */}
      {acc && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Saldo Disponible para operar */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-semibold text-muted">Disponible para operar</span>
              <div className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-main">
              {formatUsdPlain(acc.availableBalance)}
              <span className="ml-1.5 text-xs font-medium text-muted">USDT</span>
            </div>
            <p className="mt-2 text-[11px] text-muted">
              Margen libre listo para nuevas alertas
            </p>
          </div>

          {/* 2. En Operaciones Activas (Margen usado) */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-semibold text-muted">En operaciones activas</span>
              <div className="rounded-xl bg-amber-500/15 p-2 text-amber-400">
                <Layers className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-amber-400">
              {formatUsdPlain(acc.marginInUse)}
              <span className="ml-1.5 text-xs font-medium text-muted">USDT</span>
            </div>
            <p className="mt-2 text-[11px] text-muted">
              {positions.length === 0
                ? "Sin margen bloqueado"
                : `${positions.length} ${positions.length === 1 ? "operación abierta" : "operaciones abiertas"}`}
            </p>
          </div>

          {/* 3. PyG No Realizada en Conjunto */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-semibold text-muted">PyG Activas (en conjunto)</span>
              <div
                className={`rounded-xl p-2 ${
                  acc.unrealizedPnl >= 0
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-rose-500/15 text-rose-400"
                }`}
              >
                {acc.unrealizedPnl >= 0 ? (
                  <TrendingUp className="h-4 w-4" />
                ) : (
                  <TrendingDown className="h-4 w-4" />
                )}
              </div>
            </div>
            <div
              className={`mt-3 font-mono text-3xl font-bold tabular-nums ${
                acc.unrealizedPnl > 0
                  ? "text-emerald-400"
                  : acc.unrealizedPnl < 0
                    ? "text-rose-400"
                    : "text-main"
              }`}
            >
              {formatUsdSigned(acc.unrealizedPnl)}
            </div>
            <div className="mt-2 flex items-center gap-2 text-[11px]">
              <span
                className={`rounded-full px-2 py-0.5 font-mono font-bold ${
                  acc.unrealizedRoiPercent > 0
                    ? "bg-emerald-500/15 text-emerald-400"
                    : acc.unrealizedRoiPercent < 0
                      ? "bg-rose-500/15 text-rose-400"
                      : "surface-subtle text-muted"
                }`}
              >
                {acc.unrealizedRoiPercent > 0 ? "+" : ""}
                {acc.unrealizedRoiPercent.toFixed(2)}% ROI
              </span>
              <span className="text-muted">no realizada</span>
            </div>
          </div>

          {/* 4. Equity Total de la Cuenta */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-semibold text-muted">Balance Total (Equity)</span>
              <div className="rounded-xl bg-teal-500/15 p-2 text-teal-400">
                <Activity className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-main">
              {formatUsdPlain(acc.totalEquity)}
              <span className="ml-1.5 text-xs font-medium text-muted">USDT</span>
            </div>
            <p className="mt-2 font-mono text-[11px] text-muted">
              Wallet base: {formatUsdPlain(acc.walletBalance)} · {acc.accountType}
            </p>
          </div>
        </div>
      )}

      {/* Active Positions Section (Individual PnL since YOUR real entry!) */}
      <section className="surface-card rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-main">
              <Activity className="h-4 w-4 text-emerald-400" />
              Operaciones Activas — Seguimiento Individual ({positions.length})
            </h2>
            <p className="text-[11px] text-muted">
              Cada tarjeta muestra la ganancia o pérdida no realizada desde el precio exacto en el que vos abriste la operación.
            </p>
          </div>
          {positions.length > 0 && acc && (
            <div className="surface-subtle flex items-center gap-3 rounded-full px-3.5 py-1.5 font-mono text-xs">
              <span className="text-muted">Total activo:</span>
              <span
                className={`font-bold ${
                  acc.unrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {formatUsdSigned(acc.unrealizedPnl)} USD
              </span>
            </div>
          )}
        </div>

        {positions.length === 0 ? (
          <div className="surface-subtle rounded-xl px-6 py-10 text-center">
            <p className="text-sm font-semibold text-main">
              No tenés operaciones abiertas en este momento
            </p>
            <p className="mt-1 text-xs text-muted">
              Cuando sigas una alerta desde el Radar de Señales o desde Gráficos en Vivo, aparecerá acá con su PyG en tiempo real desde tu entrada.
            </p>
            <Link
              href="/signals"
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
            >
              <Zap className="h-3.5 w-3.5" />
              Ver alertas disponibles →
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {positions.map((pos) => {
              const isShort = pos.direction === "SHORT";
              const isProfit = pos.unrealisedPnl >= 0;
              const progress = computeTpSlProgress(pos);
              const isClosing = closingKey === pos.key;
              const isConfirming = confirmCloseKey === pos.key;

              return (
                <div
                  key={pos.key}
                  className={`rounded-2xl border p-4 transition ${
                    isProfit
                      ? "border-emerald-500/30 bg-emerald-500/[0.03]"
                      : "border-rose-500/30 bg-rose-500/[0.03]"
                  }`}
                >
                  {/* Card Top: Symbol + Direction + Individual Unrealised PnL */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-main">
                          {pos.symbol}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isShort
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-emerald-500/20 text-emerald-400"
                          }`}
                        >
                          {isShort ? (
                            <ArrowDownRight className="h-3 w-3" />
                          ) : (
                            <ArrowUpRight className="h-3 w-3" />
                          )}
                          {pos.direction}
                        </span>
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-400">
                          x{pos.leverage}
                        </span>
                        {pos.followedSignal && (
                          <span className="surface-subtle rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-body">
                            Alerta {pos.followedSignal.timeframe} · {pos.followedSignal.score}/100
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                        <Clock className="h-3 w-3" />
                        {pos.openedAt
                          ? `Entraste ${formatTimeAgo(pos.openedAt)}`
                          : "Posición abierta en Bybit"}
                        <span>·</span>
                        <span className="font-mono">
                          Tamaño: ${pos.positionValue.toFixed(2)} ({pos.size}{" "}
                          {pos.symbol.replace("USDT", "")})
                        </span>
                      </div>
                    </div>

                    {/* Individual Live PnL Block */}
                    <div className="text-right font-mono tabular-nums">
                      <div
                        className={`text-xl font-bold ${
                          isProfit ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {formatUsdSigned(pos.unrealisedPnl)}{" "}
                        <span className="text-xs font-normal opacity-80">USD</span>
                      </div>
                      <div
                        className={`text-xs font-bold ${
                          isProfit ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {pos.roiPercent > 0 ? "+" : ""}
                        {pos.roiPercent.toFixed(2)}% sobre tu margen
                      </div>
                    </div>
                  </div>

                  {/* Prices & Margin Grid */}
                  <div className="surface-subtle mt-3.5 grid grid-cols-2 gap-2.5 rounded-xl p-3 font-mono text-xs tabular-nums sm:grid-cols-5">
                    <div>
                      <div className="font-sans text-[10px] text-muted">Tu Entrada</div>
                      <div className="mt-0.5 font-bold text-main">
                        {formatPrice(pos.entryPrice, "USDT")}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-muted">Precio Actual</div>
                      <div className="mt-0.5 font-bold text-amber-400">
                        {formatPrice(pos.markPrice, "USDT")}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-muted">Tu Margen</div>
                      <div className="mt-0.5 font-bold text-main">
                        {formatUsdPlain(pos.marginUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-emerald-400">Take Profit</div>
                      <div className="mt-0.5 font-bold text-emerald-400">
                        {pos.takeProfit ? formatPrice(pos.takeProfit, "USDT") : "Sin TP"}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-rose-400">Stop Loss</div>
                      <div className="mt-0.5 font-bold text-rose-400">
                        {pos.stopLoss ? formatPrice(pos.stopLoss, "USDT") : "Sin SL"}
                      </div>
                    </div>
                  </div>

                  {/* Visual SL -> Entry -> TP Progress Bar */}
                  {progress !== null && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                        <span className="text-rose-400">SL</span>
                        <span className="text-muted">Camino al objetivo</span>
                        <span className="text-emerald-400">TP</span>
                      </div>
                      <div className="surface-subtle relative h-1.5 w-full overflow-hidden rounded-full">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isProfit ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Footer: Liq Price + Chart + 1-Click Close */}
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
                      {pos.liqPrice && (
                        <span className="inline-flex items-center gap-1 text-rose-400/90">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Liq: {formatPrice(pos.liqPrice, "USDT")}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/markets?symbol=${encodeURIComponent(resolveCanonicalSymbol(pos.symbol))}${
                          pos.followedSignal
                            ? `&timeframe=${encodeURIComponent(pos.followedSignal.timeframe)}`
                            : ""
                        }`}
                        className="surface-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-body transition hover:text-main"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        Ver gráfico
                      </Link>

                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleClosePosition(pos)}
                            disabled={isClosing}
                            className="inline-flex items-center gap-1 rounded-full bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-400 disabled:opacity-50"
                          >
                            {isClosing ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5" />
                            )}
                            Confirmar cierre
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCloseKey(null)}
                            className="rounded-full px-2 py-1 text-[11px] text-muted hover:text-main"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCloseKey(pos.key)}
                          disabled={isClosing}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-400 transition hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          Cerrar posición
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Ledger: Alertas que Seguí + Historial Real de Cierres Bybit */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme px-5 py-3.5">
          <div className="surface-subtle flex items-center gap-1 rounded-full p-1">
            <button
              type="button"
              onClick={() => setHistoryTab("FOLLOWED")}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                historyTab === "FOLLOWED" ? "btn-primary" : "text-muted hover:text-main"
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              Alertas que Seguí ({followedOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryTab("CLOSED")}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                historyTab === "CLOSED" ? "btn-primary" : "text-muted hover:text-main"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Cierres Realizados Bybit ({closedPnl.length})
            </button>
          </div>

          {historyTab === "CLOSED" && closedStats.total > 0 && (
            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="text-muted">
                <b className="text-emerald-400">{closedStats.wins}G</b> /{" "}
                <b className="text-rose-400">{closedStats.losses}P</b>
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-bold ${
                  closedStats.totalPnl >= 0
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-rose-500/15 text-rose-400"
                }`}
              >
                PnL Realizado: {formatUsdSigned(closedStats.totalPnl)} USD
              </span>
            </div>
          )}
        </div>

        {historyTab === "FOLLOWED" ? (
          <div className="overflow-x-auto">
            {followedOrders.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-muted">
                Todavía no seguiste ninguna alerta desde QuantDesk. Cuando apretes{" "}
                <b>Seguir en Bybit</b> en una señal, quedará registrada acá con tu PyG exacta desde tu entrada.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-theme bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Fecha Entrada</th>
                    <th className="px-3 py-3">Activo / Tipo</th>
                    <th className="px-3 py-3">Margen · Palanca</th>
                    <th className="px-3 py-3 text-right">Tu Entrada</th>
                    <th className="px-3 py-3 text-right">TP / SL</th>
                    <th className="px-3 py-3 text-right">Tu PyG (desde entrada)</th>
                    <th className="px-4 py-3 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {followedOrders.map((ord) => {
                    const isShort = ord.direction === "SHORT";
                    return (
                      <tr key={ord.id} className="transition hover:bg-zinc-800/30">
                        <td className="px-4 py-3 font-mono text-[11px] text-muted">
                          <div>
                            {new Date(ord.createdAt).toLocaleString("es-AR", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                          </div>
                          <div className="font-sans text-[10px] opacity-75">
                            {formatTimeAgo(ord.createdAt)}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/markets?symbol=${encodeURIComponent(resolveCanonicalSymbol(ord.symbol))}`}
                              className="font-mono font-bold text-main hover:text-amber-400"
                            >
                              {ord.symbol}
                            </Link>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isShort
                                  ? "bg-rose-500/15 text-rose-400"
                                  : "bg-emerald-500/15 text-emerald-400"
                              }`}
                            >
                              {ord.direction}
                            </span>
                            {ord.signal && (
                              <span className="surface-subtle rounded-full px-1.5 py-0.5 font-mono text-[10px] text-muted">
                                {ord.signal.timeframe} · {ord.signal.score}/100
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono tabular-nums text-body">
                          <b>{formatUsdPlain(ord.marginUsd)}</b> ·{" "}
                          <span className="text-amber-400">x{ord.leverage}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-main">
                          {formatPrice(ord.entryPrice, "USDT")}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] tabular-nums">
                          <div className="text-emerald-400">
                            TP {ord.takeProfit ? formatPrice(ord.takeProfit, "USDT") : "—"}
                          </div>
                          <div className="text-rose-400">
                            SL {ord.stopLoss ? formatPrice(ord.stopLoss, "USDT") : "—"}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {ord.pnlUsd !== null ? (
                            <div>
                              <div
                                className={`font-bold ${
                                  ord.pnlUsd >= 0 ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {formatUsdSigned(ord.pnlUsd)} USD
                              </div>
                              {ord.roiPercent !== null && (
                                <div
                                  className={`text-[10px] ${
                                    ord.roiPercent >= 0 ? "text-emerald-400" : "text-rose-400"
                                  }`}
                                >
                                  {ord.roiPercent > 0 ? "+" : ""}
                                  {ord.roiPercent.toFixed(1)}%
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              ord.status === "OPEN"
                                ? "bg-amber-500/15 text-amber-400"
                                : ord.status === "FAILED"
                                  ? "bg-rose-500/15 text-rose-400"
                                  : ord.status === "CLOSED_INVALIDATED"
                                    ? "bg-orange-500/15 text-orange-400"
                                    : "bg-emerald-500/15 text-emerald-400"
                            }`}
                            title={ord.error || undefined}
                          >
                            {ord.status === "OPEN" && <Activity className="h-3 w-3" />}
                            {ord.status === "CLOSED" && <CheckCircle2 className="h-3 w-3" />}
                            {ord.status === "CLOSED_INVALIDATED" && <AlertTriangle className="h-3 w-3" />}
                            {ord.status === "FAILED" && <XCircle className="h-3 w-3" />}
                            {ord.status === "OPEN"
                              ? "ABIERTA"
                              : ord.status === "FAILED"
                                ? "FALLIDA"
                                : ord.status === "CLOSED_INVALIDATED"
                                  ? "AUTO-CERRADA"
                                  : "CERRADA"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {closedPnl.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-muted">
                No hay cierres recientes registrados en tu cuenta de Bybit.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-theme bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Fecha Cierre</th>
                    <th className="px-3 py-3">Activo / Dirección</th>
                    <th className="px-3 py-3 text-right">Entrada Real</th>
                    <th className="px-3 py-3 text-right">Salida Real</th>
                    <th className="px-3 py-3 text-right">Cantidad</th>
                    <th className="px-4 py-3 text-right">PyG Realizada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {closedPnl.map((row) => {
                    const isWin = row.closedPnl >= 0;
                    return (
                      <tr key={row.id} className="transition hover:bg-zinc-800/30">
                        <td className="px-4 py-3 font-mono text-[11px] text-muted">
                          {new Date(row.updatedTime).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-main">{row.symbol}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                row.side === "SHORT"
                                  ? "bg-rose-500/15 text-rose-400"
                                  : "bg-emerald-500/15 text-emerald-400"
                              }`}
                            >
                              {row.side}
                            </span>
                            <span className="font-mono text-[10px] text-amber-400">
                              x{row.leverage}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-body">
                          {formatPrice(row.avgEntryPrice, "USDT")}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-main">
                          {formatPrice(row.avgExitPrice, "USDT")}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                          {row.qty}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${
                            isWin ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {formatUsdSigned(row.closedPnl)} USD
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>

      {/* Personal Cumulative PnL Curve (from real Bybit closed trades) */}
      {closedStats.curve.length >= 3 && (
        <section className="surface-card rounded-2xl p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-main">
                Curva de Rendimiento Personal (PnL Acumulado Bybit)
              </h2>
              <p className="text-[11px] text-muted">
                Evolución acumulada de tus últimos {closedStats.total} cierres reales ({closedStats.wins} ganadas / {closedStats.losses} perdidas).
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-xs font-bold ${
                closedStats.totalPnl >= 0
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-rose-500/15 text-rose-400"
              }`}
            >
              Acumulado: {formatUsdSigned(closedStats.totalPnl)} USD
            </span>
          </div>

          {(() => {
            const pts = closedStats.curve;
            const minV = Math.min(...pts, 0);
            const maxV = Math.max(...pts, 0);
            const span = Math.max(maxV - minV, 0.01);
            const W = 720;
            const H = 120;
            const pad = 10;
            const toX = (i: number) =>
              pad + (i / Math.max(1, pts.length - 1)) * (W - pad * 2);
            const toY = (v: number) =>
              H - pad - ((v - minV) / span) * (H - pad * 2);
            const zeroY = toY(0);
            const pathD = pts
              .map((v, i) => `${i === 0 ? "M" : "L"} ${toX(i).toFixed(1)} ${toY(v).toFixed(1)}`)
              .join(" ");
            const strokeColor = closedStats.totalPnl >= 0 ? "#10B981" : "#F43F5E";
            return (
              <div className="surface-subtle overflow-hidden rounded-xl p-2">
                <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full">
                  <line
                    x1={pad}
                    y1={zeroY}
                    x2={W - pad}
                    y2={zeroY}
                    stroke="rgba(148,163,184,0.3)"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            );
          })()}
        </section>
      )}

      {/* Position Sizing & Risk Management Calculator */}
      <RiskCalculatorCard />

      {/* Custom User Price Alerts Manager */}
      <section className="surface-card rounded-2xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-main">
                Mis Alertas de Precio Personalizadas ({priceAlerts.length})
              </h2>
              <p className="text-[11px] text-muted">
                Creá alertas desde cualquier gráfico o desde las tarjetas de Acciones Reales; te avisamos por PC y Telegram al instante.
              </p>
            </div>
          </div>
          <Link
            href="/markets"
            className="surface-subtle rounded-full px-3 py-1 text-xs font-semibold text-amber-400 hover:underline"
          >
            + Crear desde Gráficos
          </Link>
        </div>

        {priceAlerts.length === 0 ? (
          <div className="surface-subtle rounded-xl px-4 py-6 text-center text-xs text-muted">
            Todavía no creaste alertas de precio personalizadas. Hacé clic en <b>🔔 Alerta</b> en cualquier gráfico o en <b>🔔 Avisarme</b> en el módulo de Acciones Reales.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {priceAlerts.map((pa) => (
              <div
                key={pa.id}
                className="surface-subtle flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/markets?symbol=${encodeURIComponent(resolveCanonicalSymbol(pa.symbol))}`}
                      className="font-mono font-bold text-main hover:text-amber-400"
                    >
                      {pa.symbol}
                    </Link>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        pa.direction === "BELOW"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {pa.direction === "BELOW" ? "↓ Si baja a" : "↑ Si sube a"}{" "}
                      {formatPrice(pa.targetPrice, pa.currency)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        pa.status === "TRIGGERED"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {pa.status === "TRIGGERED" ? "ALCANZADA" : "ACTIVA"}
                    </span>
                  </div>
                  {pa.note && <p className="mt-1 truncate text-[11px] text-muted">{pa.note}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeletePriceAlert(pa.id)}
                  className="rounded-lg p-1.5 text-muted hover:text-rose-400"
                  title="Eliminar alerta"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
