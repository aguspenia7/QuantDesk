"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Bell,
  BellPlus,
  Building2,
  CheckCircle2,
  Loader2,
  Radar,
  RefreshCw,
  Sliders,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import { BybitFollowModal, FollowableSignal } from "@/components/bybit/BybitFollowModal";
import { PriceAlertDraft, PriceAlertModal } from "@/components/markets/PriceAlertModal";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPrice, formatTimeAgo } from "@/lib/format";
import { RadarEntry, ScanResult } from "@/lib/engine/scanner";
import { EquityMacroCardDTO } from "@/app/api/signals/equities/route";
import { MarketType, Timeframe } from "@/lib/types";

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

interface EmittedSignalDTO {
  id: string;
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
  status: "ACTIVE" | "WON" | "LOST" | "CANCELLED" | "INVALIDATED";
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  currency: "USDT" | "USD" | "ARS";
  reasons: string[];
  indicatorsSnapshot?: {
    historicalEdge?: {
      winRate: number;
      totalReturnPct: number;
      profitFactor: number;
      totalTrades: number;
      periodDays: number;
      grade: string;
    } | null;
  };
  createdAt: string;
}

interface BybitOrderDTO {
  id: string;
  symbol: string;
  side: string;
  marginUsd: number;
  leverage: number;
  notionalUsd: number;
  qty: string;
  entryPrice: number;
  takeProfit: number | null;
  stopLoss: number | null;
  testnet: boolean;
  status: string;
  error: string | null;
  createdAt: string;
}

export function SignalsScannerClient() {
  const { lastEventSeq } = useNotifications();

  // Top-level separation between Leveraged Futures (Bybit) vs Real Equities Investment (Macro)
  const [worldTab, setWorldTab] = useState<"FUTURES" | "EQUITIES">("FUTURES");

  const [timeframe, setTimeframe] = useState<Timeframe>("15m");
  const [futuresMarketScan, setFuturesMarketScan] = useState<"ALL" | "CRYPTO" | "STOCK_FUTURES">("ALL");
  const [alertsTfFilter, setAlertsTfFilter] = useState<"ALL" | Timeframe>("ALL");
  const [alertsFuturesFilter, setAlertsFuturesFilter] = useState<"ALL_FUTURES" | "CRYPTO" | "STOCK_FUTURES">("ALL_FUTURES");
  const [equityTab, setEquityTab] = useState<"BUY_NOW" | "ON_RADAR" | "SELL_ZONE">("BUY_NOW");

  const [bybitConnected, setBybitConnected] = useState<boolean>(false);
  const [bybitTestnet, setBybitTestnet] = useState<boolean>(false);
  const [minScore, setMinScore] = useState<number>(82);
  const [radar, setRadar] = useState<RadarEntry[]>([]);
  const [emittedSignals, setEmittedSignals] = useState<EmittedSignalDTO[]>([]);
  const [bybitOrders, setBybitOrders] = useState<BybitOrderDTO[]>([]);
  const [selectedToFollow, setSelectedToFollow] = useState<FollowableSignal | null>(null);
  const [priceAlertDraft, setPriceAlertDraft] = useState<PriceAlertDraft | null>(null);

  const [equitiesMacro, setEquitiesMacro] = useState<EquityMacroCardDTO[]>([]);
  const [loadingEquities, setLoadingEquities] = useState(false);

  const [loading, setLoading] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const cloudSyncTriggeredRef = React.useRef(false);

  const loadEmittedAndOrders = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ status: "ACTIVE", limit: "80" });
      if (alertsTfFilter !== "ALL") qs.set("timeframe", alertsTfFilter);
      if (alertsFuturesFilter !== "ALL_FUTURES") qs.set("market", alertsFuturesFilter);

      const [sigRes, ordRes] = await Promise.all([
        fetch(`/api/signals?${qs.toString()}`, { cache: "no-store" }),
        fetch("/api/bybit/order", { cache: "no-store" }),
      ]);
      if (sigRes.ok) {
        const sJson = await sigRes.json();
        setEmittedSignals((sJson?.signals ?? []) as EmittedSignalDTO[]);

        // On serverless DEMO_MODE (Vercel), trigger 1 silent fresh sync when signals are stale (>12m)
        if (sJson?.staleDemoSync && !cloudSyncTriggeredRef.current) {
          cloudSyncTriggeredRef.current = true;
          setSyncingCloud(true);
          fetch("/api/cron/sync", { method: "POST" })
            .then((r) => (r.ok ? r.json() : null))
            .then(async (syncData) => {
              if (syncData && !syncData.skipped) {
                const freshRes = await fetch(`/api/signals?${qs.toString()}`, {
                  cache: "no-store",
                });
                if (freshRes.ok) {
                  const freshJson = await freshRes.json();
                  setEmittedSignals((freshJson?.signals ?? []) as EmittedSignalDTO[]);
                }
              }
            })
            .catch(() => {})
            .finally(() => setSyncingCloud(false));
        }
      }
      if (ordRes.ok) {
        const oJson = await ordRes.json();
        setBybitOrders((oJson?.orders ?? []) as BybitOrderDTO[]);
      }
    } catch {
      // Non-fatal
    }
  }, [alertsTfFilter, alertsFuturesFilter]);

  const loadEquitiesMacro = useCallback(async (forceRefresh = false) => {
    setLoadingEquities(true);
    try {
      const res = await fetch(
        forceRefresh ? "/api/signals/equities?refresh=1" : "/api/signals/equities",
        { cache: "no-store" },
      );
      if (res.ok) {
        const json = await res.json();
        setEquitiesMacro((json?.items ?? []) as EquityMacroCardDTO[]);
      }
    } finally {
      setLoadingEquities(false);
    }
  }, []);

  useEffect(() => {
    void loadEmittedAndOrders();
  }, [loadEmittedAndOrders, lastEventSeq]);

  useEffect(() => {
    if (worldTab === "EQUITIES" && equitiesMacro.length === 0) {
      void loadEquitiesMacro();
    }
  }, [worldTab, equitiesMacro.length, loadEquitiesMacro]);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.config?.minConfluenceScore === "number") {
          setMinScore(d.config.minConfluenceScore);
        }
        setBybitConnected(
          Boolean(
            d?.config?.bybitEnabled && d?.config?.hasBybitKey && d?.config?.hasBybitSecret,
          ),
        );
        setBybitTestnet(Boolean(d?.config?.bybitTestnet));
      })
      .catch(() => {});
  }, []);

  const futuresActiveSignals = useMemo(
    () =>
      emittedSignals.filter(
        (s) => s.market === "CRYPTO" || s.market === "STOCK_FUTURES",
      ),
    [emittedSignals],
  );

  const buyNowEquities = useMemo(
    () =>
      equitiesMacro
        .filter((e) => e.radarStatus === "BUY_NOW")
        .sort((a, b) => b.score - a.score),
    [equitiesMacro],
  );

  const onRadarEquities = useMemo(
    () =>
      equitiesMacro
        .filter((e) => e.radarStatus === "ON_RADAR")
        .sort((a, b) => b.distanceToTargetPct - a.distanceToTargetPct), // Closest pullback first (-3% before -15%)
    [equitiesMacro],
  );

  const sellZoneEquities = useMemo(
    () =>
      equitiesMacro
        .filter((e) => e.radarStatus === "SELL_ZONE")
        .sort((a, b) => b.score - a.score),
    [equitiesMacro],
  );

  const activeEquityCards = useMemo(() => {
    if (equityTab === "BUY_NOW") return buyNowEquities;
    if (equityTab === "ON_RADAR") return onRadarEquities;
    return sellZoneEquities;
  }, [equityTab, buyNowEquities, onRadarEquities, sellZoneEquities]);

  const runScan = useCallback(
    async (persistSignals: boolean) => {
      setLoading(true);
      setSummary(null);
      try {
        const targetMarket =
          worldTab === "EQUITIES"
            ? "USA"
            : futuresMarketScan === "ALL"
              ? "ALL"
              : futuresMarketScan;
        const targetTf = worldTab === "EQUITIES" ? "1d" : timeframe;

        const res = await fetch("/api/engine/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timeframes: [targetTf],
            market: targetMarket,
            minScoreOverride: minScore,
            persistSignals,
          }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) {
          setSummary(data.error || "Error ejecutando escaneo");
          return;
        }
        setRadar(
          worldTab === "FUTURES"
            ? data.radar.filter((r) => r.market === "CRYPTO" || r.market === "STOCK_FUTURES")
            : data.radar.filter((r) => r.market === "USA" || r.market === "CEDEAR"),
        );
        setSummary(
          persistSignals
            ? `Escaneo completado (${data.scannedCount} activos en ${targetTf}): ${data.createdSignals.length} señal(es) nueva(s) registrada(s).`
            : `Radar actualizado (${data.scannedCount} activos evaluados en ${targetTf}, sin emitir señales).`,
        );
        if (persistSignals) {
          await loadEmittedAndOrders();
          if (worldTab === "EQUITIES") await loadEquitiesMacro();
        }
      } finally {
        setLoading(false);
      }
    },
    [worldTab, timeframe, futuresMarketScan, minScore, loadEmittedAndOrders, loadEquitiesMacro],
  );

  const handleTrack = async () => {
    setTracking(true);
    try {
      const res = await fetch("/api/engine/track", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setSummary(
          `Tracker TP/SL: ${data.checkedCount} señal(es) activa(s) evaluada(s) · ${data.closedSignals.length} cerrada(s).`,
        );
        await loadEmittedAndOrders();
      }
    } finally {
      setTracking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-main">
            Radar de Señales — Futuros vs Inversión en Acciones
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Separamos el trading táctico apalancado (<b className="text-body">Crypto + Futuros de Acciones Bybit</b>) de la inversión de capital real (<b className="text-body">Acciones USA + CEDEARs en soportes macro y valuación anual</b>).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/settings"
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              bybitConnected
                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-amber-400/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            {bybitConnected
              ? `Bybit Conectado (${bybitTestnet ? "Demo" : "Real"})`
              : "Conectar Bybit"}
          </Link>
          <button
            onClick={handleTrack}
            disabled={tracking}
            className="surface-card flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-main hover:border-amber-500/40 disabled:opacity-50"
          >
            {tracking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
            )}
            Evaluar TP / SL
          </button>
        </div>
      </div>

      {/* Main Two-World Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="surface-subtle inline-flex rounded-2xl p-1">
          <button
            type="button"
            onClick={() => setWorldTab("FUTURES")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              worldTab === "FUTURES"
                ? "bg-amber-400 text-zinc-950 shadow-sm"
                : "text-muted hover:text-main"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Futuros Perpetuos (Crypto &amp; Acciones Bybit)
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                worldTab === "FUTURES" ? "bg-black/15 text-zinc-950" : "bg-zinc-800/80 text-body"
              }`}
            >
              {futuresActiveSignals.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setWorldTab("EQUITIES")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              worldTab === "EQUITIES"
                ? "bg-amber-400 text-zinc-950 shadow-sm"
                : "text-muted hover:text-main"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Inversión en Acciones Reales &amp; CEDEARs (Macro)
          </button>
        </div>
      </div>

      {summary && (
        <div className="flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          <span>{summary}</span>
          <button onClick={() => setSummary(null)} className="font-semibold underline">
            Cerrar
          </button>
        </div>
      )}

      {/* =========================================================
          WORLD 1: FUTUROS PERPETUOS (CRYPTO + STOCK_FUTURES BYBIT)
         ========================================================= */}
      {worldTab === "FUTURES" ? (
        <>
          <section className="surface-card rounded-2xl p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <Bell className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-bold text-main">
                    Alertas Activas de Futuros ({futuresActiveSignals.length})
                    {syncingCloud && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Actualizando señales en vivo...
                      </span>
                    )}
                  </h2>
                  <p className="text-[11px] text-muted">
                    Señales tácticas SMC (&ge;82/100) en Crypto y Futuros de Acciones (NVDA, TSLA, AAPL, GOOGL, SPY, etc.) con auto-cierre por invalidación en Bybit.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="surface-subtle flex items-center gap-1 rounded-full p-1">
                  {(["ALL", ...TIMEFRAMES] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setAlertsTfFilter(tf)}
                      className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        alertsTfFilter === tf ? "btn-primary" : "text-muted hover:text-main"
                      }`}
                    >
                      {tf === "ALL" ? "Todas" : tf}
                    </button>
                  ))}
                </div>

                <select
                  value={alertsFuturesFilter}
                  onChange={(e) =>
                    setAlertsFuturesFilter(
                      e.target.value as "ALL_FUTURES" | "CRYPTO" | "STOCK_FUTURES",
                    )
                  }
                  className="surface-input rounded-full px-3 py-1.5 text-xs focus:border-amber-400 focus:outline-none"
                >
                  <option value="ALL_FUTURES">Futuros: Todos</option>
                  <option value="CRYPTO">Solo Crypto Perps</option>
                  <option value="STOCK_FUTURES">Solo Futuros de Acciones</option>
                </select>
              </div>
            </div>

            {futuresActiveSignals.length === 0 ? (
              <div className="surface-subtle rounded-xl px-4 py-8 text-center text-xs text-muted">
                No hay alertas activas de Futuros con confianza &ge; 82/100 en este filtro. Tocá{" "}
                <b className="text-emerald-400">Escanear y Emitir Señales</b> abajo para analizar Crypto y Futuros de Acciones ahora.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {futuresActiveSignals.map((sig) => {
                  const isShort = sig.type === "SHORT";
                  const isStockPerp = sig.market === "STOCK_FUTURES";
                  return (
                    <div
                      key={sig.id}
                      onClick={() => setSelectedToFollow(sig)}
                      className="surface-subtle group flex cursor-pointer flex-col justify-between rounded-xl p-4 transition hover:border-amber-400/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-main">
                              {sig.symbol}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isShort
                                  ? "bg-rose-500/20 text-rose-400"
                                  : "bg-emerald-500/20 text-emerald-400"
                              }`}
                            >
                              {sig.type}
                            </span>
                            <span className="rounded-full bg-zinc-800/80 px-2 py-0.5 font-mono text-[10px] text-body">
                              {sig.timeframe}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                isStockPerp
                                  ? "bg-sky-500/15 text-sky-400"
                                  : "bg-violet-500/15 text-violet-300"
                              }`}
                            >
                              {isStockPerp ? "FUT. ACCIÓN" : "CRYPTO"}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-muted">
                            {formatTimeAgo(sig.createdAt)}
                          </span>
                        </div>

                        {/* Confidence Bar */}
                        <div className="mt-2.5 flex items-center justify-between text-[11px]">
                          <span className="text-muted">Confianza SMC</span>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className={`h-full rounded-full ${
                                  sig.score >= 85
                                    ? "bg-emerald-400"
                                    : sig.score >= 70
                                      ? "bg-amber-400"
                                      : "bg-zinc-500"
                                }`}
                                style={{ width: `${Math.min(100, sig.score)}%` }}
                              />
                            </div>
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-400">
                              {sig.score}/100
                            </span>
                          </div>
                        </div>

                        {/* Historical Win Rate & Return Badge for THIS exact asset + timeframe */}
                        {sig.indicatorsSnapshot?.historicalEdge &&
                          sig.indicatorsSnapshot.historicalEdge.totalTrades > 0 && (
                            <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/[0.07] px-2.5 py-1.5 font-mono text-[10px]">
                              <span className="font-sans font-semibold text-emerald-300">
                                Histórico {sig.timeframe} ({sig.indicatorsSnapshot.historicalEdge.totalTrades} ops)
                              </span>
                              <span className="font-bold tabular-nums text-main">
                                <b className="text-emerald-400">
                                  {sig.indicatorsSnapshot.historicalEdge.winRate.toFixed(1)}% WR
                                </b>{" "}
                                ·{" "}
                                <b
                                  className={
                                    sig.indicatorsSnapshot.historicalEdge.totalReturnPct >= 0
                                      ? "text-amber-300"
                                      : "text-rose-400"
                                  }
                                >
                                  {sig.indicatorsSnapshot.historicalEdge.totalReturnPct >= 0 ? "+" : ""}
                                  {sig.indicatorsSnapshot.historicalEdge.totalReturnPct.toFixed(1)}%
                                </b>
                              </span>
                            </div>
                          )}

                        <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-zinc-950/60 p-2.5 font-mono text-[11px] tabular-nums">
                          <div>
                            <div className="font-sans text-[10px] text-muted">Entrada</div>
                            <div className="font-bold text-main">
                              {formatPrice(sig.entryPrice, sig.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[10px] text-emerald-400">TP</div>
                            <div className="font-bold text-emerald-400">
                              {formatPrice(sig.takeProfit, sig.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[10px] text-rose-400">SL</div>
                            <div className="font-bold text-rose-400">
                              {formatPrice(sig.stopLoss, sig.currency)}
                            </div>
                          </div>
                        </div>

                        {sig.reasons.length > 0 && (
                          <p className="mt-2 line-clamp-2 text-[11px] text-muted">
                            {sig.reasons.slice(0, 2).join(" · ")}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-theme-soft pt-3">
                        <Link
                          href={`/markets?symbol=${encodeURIComponent(sig.symbol)}&timeframe=${encodeURIComponent(sig.timeframe)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-main"
                        >
                          <BarChart3 className="h-3.5 w-3.5" /> Ver gráfico
                        </Link>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedToFollow(sig);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold text-zinc-950 transition hover:bg-amber-300"
                        >
                          <Zap className="h-3 w-3" />
                          Seguir en Bybit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Tactical Futures Scanner Controls */}
          <section className="surface-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Sliders className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-bold text-main">Escáner de Futuros:</span>
                <div className="surface-subtle flex items-center gap-1 rounded-full p-1">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setTimeframe(tf)}
                      className={`rounded-full px-2.5 py-1 font-mono text-xs font-bold transition ${
                        timeframe === tf ? "btn-primary" : "text-muted hover:text-main"
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
                <select
                  value={futuresMarketScan}
                  onChange={(e) =>
                    setFuturesMarketScan(
                      e.target.value as "ALL" | "CRYPTO" | "STOCK_FUTURES",
                    )
                  }
                  className="surface-input rounded-xl px-3 py-1.5 text-xs"
                >
                  <option value="ALL">Crypto + Futuros Acciones</option>
                  <option value="CRYPTO">Solo Crypto</option>
                  <option value="STOCK_FUTURES">Solo Futuros de Acciones</option>
                </select>
                <div className="flex items-center gap-1.5 text-xs text-muted">
                  <span>Mín:</span>
                  <input
                    type="number"
                    min={50}
                    max={95}
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value))}
                    className="surface-input w-16 rounded-lg px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void runScan(false)}
                  disabled={loading}
                  className="surface-subtle flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-main transition hover:border-amber-500/40 disabled:opacity-50"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5 text-amber-400" />}
                  Solo Radar
                </button>
                <button
                  onClick={() => void runScan(true)}
                  disabled={loading}
                  className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Escanear y Emitir Señales
                </button>
              </div>
            </div>

            {radar.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-theme bg-[#101013] font-mono text-[10px] uppercase text-muted">
                    <tr>
                      <th className="px-3 py-2.5">Activo</th>
                      <th className="px-3 py-2.5">Tipo</th>
                      <th className="px-3 py-2.5 text-center">Score SMC</th>
                      <th className="px-3 py-2.5 text-right">Entrada</th>
                      <th className="px-3 py-2.5 text-right">TP / SL</th>
                      <th className="px-3 py-2.5">Motivo principal</th>
                      <th className="px-3 py-2.5 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50">
                    {radar.slice(0, 20).map((r) => (
                      <tr key={`${r.assetId}-${r.timeframe}`} className="hover:bg-zinc-800/30">
                        <td className="px-3 py-2.5 font-mono font-bold text-main">
                          {r.symbol}{" "}
                          <span className="ml-1 rounded bg-zinc-800/80 px-1.5 py-0.5 text-[9px] text-muted">
                            {r.market === "STOCK_FUTURES" ? "FUT. ACC" : "CRYPTO"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.signalType === "SHORT"
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            {r.signalType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono font-bold text-amber-400">
                          {r.score}/100
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-main">
                          {formatPrice(r.entryPrice, r.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums">
                          <span className="text-emerald-400">{formatPrice(r.takeProfit, r.currency)}</span>{" "}
                          / <span className="text-rose-400">{formatPrice(r.stopLoss, r.currency)}</span>
                        </td>
                        <td className="max-w-xs truncate px-3 py-2.5 text-[11px] text-muted">
                          {r.reasons[0] || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link
                            href={`/markets?symbol=${encodeURIComponent(r.symbol)}&timeframe=${encodeURIComponent(r.timeframe)}`}
                            className="font-semibold text-amber-400 hover:underline"
                          >
                            Gráfico →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Compact Recent Bybit Orders Link */}
          {bybitOrders.length > 0 && (
            <section className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5 text-xs">
              <div className="flex items-center gap-2 text-body">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>
                  Tenés <b>{bybitOrders.length}</b> orden(es) registradas en Bybit. Seguí tu saldo disponible y PyG en vivo desde tu panel dedicado.
                </span>
              </div>
              <Link
                href="/trades"
                className="rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-amber-300"
              >
                Abrir Mis Operaciones →
              </Link>
            </section>
          )}
        </>
      ) : (
        /* =========================================================
           WORLD 2: INVERSIÓN EN ACCIONES REALES & CEDEARS (3 CATEGORÍAS CLARAS)
           ========================================================= */
        <section className="space-y-4">
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div className="surface-subtle inline-flex flex-wrap items-center gap-1 rounded-2xl p-1 text-xs">
              <button
                type="button"
                onClick={() => setEquityTab("BUY_NOW")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-bold transition ${
                  equityTab === "BUY_NOW"
                    ? "bg-emerald-500 text-zinc-950 shadow-sm"
                    : "text-muted hover:text-main"
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Zona de Oportunidades
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                    equityTab === "BUY_NOW" ? "bg-black/15 text-zinc-950" : "bg-zinc-800/80 text-body"
                  }`}
                >
                  {buyNowEquities.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEquityTab("ON_RADAR")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-bold transition ${
                  equityTab === "ON_RADAR"
                    ? "bg-amber-400 text-zinc-950 shadow-sm"
                    : "text-muted hover:text-main"
                }`}
              >
                <Target className="h-3.5 w-3.5" />
                Acciones en la Mira
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                    equityTab === "ON_RADAR" ? "bg-black/15 text-zinc-950" : "bg-zinc-800/80 text-body"
                  }`}
                >
                  {onRadarEquities.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEquityTab("SELL_ZONE")}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 font-bold transition ${
                  equityTab === "SELL_ZONE"
                    ? "bg-rose-500 text-white shadow-sm"
                    : "text-muted hover:text-main"
                }`}
              >
                <TrendingDown className="h-3.5 w-3.5" />
                Zona de Toma de Ganancias
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                    equityTab === "SELL_ZONE" ? "bg-black/20 text-white" : "bg-zinc-800/80 text-body"
                  }`}
                >
                  {sellZoneEquities.length}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadEquitiesMacro(true)}
              disabled={loadingEquities}
              className="surface-subtle flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-body hover:text-main disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-amber-400 ${loadingEquities ? "animate-spin" : ""}`} />
              Actualizar
            </button>
          </div>

          {loadingEquities && equitiesMacro.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-16 text-muted">
              <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
              <p className="mt-3 text-xs">
                Analizando 2 años de velas diarias/semanales, soportes macro y rango de 52 semanas...
              </p>
            </div>
          ) : equityTab === "ON_RADAR" ? (
            /* TAB 2: ACCIONES EN LA MIRA (CLEAN DEDICATED GRID) */
            onRadarEquities.length === 0 ? (
              <div className="surface-card rounded-2xl px-6 py-12 text-center text-xs text-muted">
                No hay acciones esperando retroceso inmediato en este momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {onRadarEquities.map((item) => {
                  const absDist = Math.abs(item.distanceToTargetPct);
                  const proximityPct = Math.max(15, Math.min(92, Math.round(100 - absDist * 4.2)));
                  return (
                    <div
                      key={`radar-${item.symbol}`}
                      className="surface-card flex flex-col justify-between rounded-2xl border border-amber-400/25 p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/markets?symbol=${encodeURIComponent(item.symbol)}&timeframe=1d`}
                                className="font-mono text-base font-bold text-main hover:text-amber-400"
                              >
                                {item.symbol}
                              </Link>
                              {item.cedearRatio && (
                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-400">
                                  CEDEAR {item.cedearRatio}:1
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted">{item.displayName}</div>
                          </div>

                          <span className="rounded-full bg-amber-400/20 px-2.5 py-1 font-mono text-xs font-bold text-amber-300">
                            Falta {item.distanceToTargetPct}%
                          </span>
                        </div>

                        <div className="surface-subtle mt-3.5 rounded-xl p-3 font-mono text-xs tabular-nums">
                          <div className="flex items-center justify-between">
                            <span className="font-sans text-[11px] text-muted">Precio hoy</span>
                            <b className="text-sm text-main">${item.currentPrice.toFixed(2)} USD</b>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between">
                            <span className="font-sans text-[11px] text-emerald-400">Zona que esperamos</span>
                            <b className="text-sm text-emerald-400">
                              ${item.targetBuyLow.toFixed(2)} – ${item.targetBuyHigh.toFixed(2)}
                            </b>
                          </div>
                          {item.cedearTargetLowArs && item.cedearTargetHighArs && (
                            <div className="mt-1 flex items-center justify-between text-[11px] text-amber-400">
                              <span className="font-sans">En CEDEAR (ARS)</span>
                              <b>
                                {formatPrice(item.cedearTargetLowArs, "ARS")} –{" "}
                                {formatPrice(item.cedearTargetHighArs, "ARS")}
                              </b>
                            </div>
                          )}
                        </div>

                        <div className="mt-3">
                          <div className="mb-1 flex items-center justify-between text-[10px] text-muted">
                            <span>Cercanía al punto de entrada</span>
                            <span className="font-mono font-semibold text-amber-400">
                              {absDist.toFixed(1)}% por encima
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-amber-400"
                              style={{ width: `${proximityPct}%` }}
                            />
                          </div>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-body">
                          {item.watchReason}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-2 border-t border-theme-soft pt-3 text-xs">
                        <Link
                          href={`/markets?symbol=${encodeURIComponent(item.symbol)}&timeframe=1d`}
                          className="inline-flex items-center gap-1 font-semibold text-body hover:text-main"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          Gráfico 1D
                        </Link>
                        <button
                          type="button"
                          onClick={() =>
                            setPriceAlertDraft({
                              symbol: item.symbol,
                              market: "USA",
                              displayName: item.displayName,
                              currentPrice: item.currentPrice,
                              currency: "USD",
                              suggestedPrice: item.targetBuyHigh,
                              suggestedNote: `En la mira: entrada macro ($${item.targetBuyLow}–$${item.targetBuyHigh} USD)`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-300"
                        >
                          <BellPlus className="h-3.5 w-3.5" />
                          Avisarme al llegar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : activeEquityCards.length === 0 ? (
            <div className="surface-card rounded-2xl px-6 py-12 text-center text-xs text-muted">
              {equityTab === "BUY_NOW"
                ? "Por ahora no hay acciones en zona de oportunidad inmediata. Revisá «Acciones en la Mira» para ver cuáles están cerca."
                : "No hay acciones en zona extrema de toma de ganancias en este momento."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {activeEquityCards.map((eq) => {
                const isBuy = eq.action === "COMPRA";
                const valBadgeColor =
                  eq.valuationLabel === "DESCUENTO PROFUNDO"
                    ? "bg-emerald-500/20 text-emerald-400"
                    : eq.valuationLabel === "VALUACIÓN ATRACTIVA"
                      ? "bg-teal-500/20 text-teal-400"
                      : eq.valuationLabel === "SOBREVALUADA"
                        ? "bg-rose-500/20 text-rose-400"
                        : eq.valuationLabel === "ZONA EXIGENTE"
                          ? "bg-orange-500/20 text-orange-400"
                          : "surface-subtle text-muted";

                return (
                  <div
                    key={eq.symbol}
                    className={`surface-card flex flex-col justify-between rounded-2xl p-5 ${
                      eq.triggered
                        ? isBuy
                          ? "border-emerald-500/40"
                          : "border-rose-500/40"
                        : ""
                    }`}
                  >
                    <div>
                      {/* Card Header */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-base font-bold text-main">
                              {eq.symbol}
                            </span>
                            <span className="text-xs text-muted">{eq.displayName}</span>
                            {eq.cedearRatio && (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-400">
                                CEDEAR {eq.cedearRatio}:1
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${valBadgeColor}`}>
                              {eq.valuationLabel}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                isBuy
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : "bg-rose-500/15 text-rose-400"
                              }`}
                            >
                              {isBuy ? (
                                <TrendingUp className="h-3 w-3" />
                              ) : (
                                <TrendingDown className="h-3 w-3" />
                              )}
                              {eq.triggered
                                ? isBuy
                                  ? "OPORTUNIDAD DE COMPRA"
                                  : "ZONA DE TOMA DE GANANCIAS"
                                : isBuy
                                  ? "SEGUIMIENTO COMPRA"
                                  : "SEGUIMIENTO VENTA"}
                            </span>
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums">
                          <div className="text-lg font-bold text-main">
                            ${eq.currentPrice.toFixed(2)}{" "}
                            <span className="text-[11px] font-normal text-muted">USD</span>
                          </div>
                          <div className="text-[11px] font-bold text-amber-400">
                            Score Macro: {eq.score}/100
                          </div>
                        </div>
                      </div>

                      {/* Plain-Spanish Equity Research Thesis */}
                      <p className="mt-3 rounded-xl border border-theme-soft bg-zinc-950/40 p-3 text-xs leading-relaxed text-body">
                        {eq.investmentThesis}
                      </p>

                      {/* Actionable Accumulation / Distribution RANGE Box */}
                      <div
                        className={`mt-3 rounded-xl border p-3 ${
                          isBuy
                            ? "border-emerald-500/35 bg-emerald-500/[0.06]"
                            : "border-rose-500/35 bg-rose-500/[0.06]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-bold ${
                              isBuy ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {isBuy ? "Rango sugerido de compra:" : "Rango sugerido de venta / toma:"}
                          </span>
                          <span className="font-mono text-sm font-bold tabular-nums text-main">
                            ${eq.entryZoneLow.toFixed(2)} – ${eq.entryZoneHigh.toFixed(2)} USD
                          </span>
                        </div>
                        {eq.cedearZoneLowArs && eq.cedearZoneHighArs && (
                          <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-amber-400">
                            <span className="font-sans">Equivalente CEDEAR (ARS):</span>
                            <span className="font-bold">
                              {formatPrice(eq.cedearZoneLowArs, "ARS")} –{" "}
                              {formatPrice(eq.cedearZoneHighArs, "ARS")}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* 52-Week Range Visual Gauge */}
                      <div className="mt-3.5">
                        <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-muted">
                          <span>Mín 52s: ${eq.low52w.toFixed(2)}</span>
                          <span className="font-semibold text-body">
                            Percentil {eq.range52wPercentile}% ({eq.drawdownFrom52wHighPct}% desde máx.)
                          </span>
                          <span>Máx 52s: ${eq.high52w.toFixed(2)}</span>
                        </div>
                        <div className="surface-subtle relative h-2 w-full overflow-hidden rounded-full">
                          <div className="absolute inset-y-0 left-0 w-[30%] bg-emerald-500/25" />
                          <div className="absolute inset-y-0 right-0 w-[20%] bg-rose-500/25" />
                          <div
                            className="absolute top-0 h-full w-2.5 -translate-x-1/2 rounded-full bg-amber-400 shadow"
                            style={{ left: `${eq.range52wPercentile}%` }}
                          />
                        </div>
                      </div>

                      {/* Macro Technical Specs */}
                      <div className="surface-subtle mt-3 grid grid-cols-2 gap-2 rounded-xl p-2.5 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                        <div>
                          <div className="font-sans text-[10px] text-muted">Soporte Macro</div>
                          <div className="font-bold text-emerald-400">
                            ${eq.macroSupport?.toFixed(2) ?? "—"}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-muted">Resist. Macro</div>
                          <div className="font-bold text-rose-400">
                            ${eq.macroResistance?.toFixed(2) ?? "—"}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-muted">EMA 200 (1D)</div>
                          <div className="font-bold text-amber-400">
                            ${eq.ema200Daily?.toFixed(2) ?? "—"}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[10px] text-muted">RSI 1D / 1W</div>
                          <div className="font-bold text-main">
                            {eq.dailyRsi14 ?? "—"} / {eq.weeklyRsi14 ?? "—"}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Links */}
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-theme-soft pt-3 text-[11px]">
                      <div className="font-mono text-muted">
                        Obj. Macro: <b className="text-emerald-400">${eq.takeProfit.toFixed(2)}</b> · Stop:{" "}
                        <b className="text-rose-400">${eq.stopLoss.toFixed(2)}</b> (R:R 1:{eq.riskRewardRatio})
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPriceAlertDraft({
                              symbol: eq.symbol,
                              market: "USA",
                              displayName: eq.displayName,
                              currentPrice: eq.currentPrice,
                              currency: "USD",
                              suggestedPrice: isBuy ? eq.entryZoneHigh : eq.entryZoneLow,
                              suggestedNote: isBuy
                                ? `Rango macro de compra ($${eq.entryZoneLow}–$${eq.entryZoneHigh})`
                                : `Rango macro de venta ($${eq.entryZoneLow}–$${eq.entryZoneHigh})`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-400 hover:bg-amber-500/20"
                        >
                          <BellPlus className="h-3.5 w-3.5" />
                          Avisarme
                        </button>
                        <Link
                          href={`/markets?symbol=${encodeURIComponent(eq.symbol)}&timeframe=1d`}
                          className="surface-subtle inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold text-body hover:text-main"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          Gráfico 1D
                        </Link>
                        {eq.cedearSymbol && (
                          <Link
                            href={`/markets?symbol=${encodeURIComponent(eq.cedearSymbol)}&timeframe=1d`}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-400 hover:bg-amber-500/25"
                          >
                            CEDEAR (ARS)
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <BybitFollowModal
        signal={selectedToFollow}
        onClose={() => setSelectedToFollow(null)}
        onExecuted={() => void loadEmittedAndOrders()}
      />

      <PriceAlertModal
        draft={priceAlertDraft}
        onClose={() => setPriceAlertDraft(null)}
      />
    </div>
  );
}
