"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AreaSeries,
  ColorType,
  createChart,
  UTCTimestamp,
} from "lightweight-charts";
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Trophy,
  XCircle,
} from "lucide-react";
import { TopWinRateEntry } from "@/app/api/quant/top-winrate/route";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useAppTheme } from "@/components/providers/ThemeProvider";
import { BacktestResult } from "@/lib/quant/backtest";

const BT_TIMEFRAMES = ["15m", "1h", "4h", "1d"] as const;
const RANK_TIMEFRAMES = ["15m", "1h", "4h"] as const;

export function BacktestClient() {
  const searchParams = useSearchParams();
  const { assets } = useMarketData();
  const { chartColors, isDark } = useAppTheme();

  const paramSym = searchParams.get("symbol")?.toUpperCase();
  const rawTf = searchParams.get("timeframe") || "1h";
  const initialTf = BT_TIMEFRAMES.includes(rawTf as (typeof BT_TIMEFRAMES)[number])
    ? (rawTf as (typeof BT_TIMEFRAMES)[number])
    : "1h";

  // Default to Top Win Rate Ranking unless user explicitly jumped from a specific asset chart
  const [activeTab, setActiveTab] = useState<"RANKING" | "SINGLE">(
    paramSym ? "SINGLE" : "RANKING",
  );

  // --- SINGLE ASSET SIMULATOR STATE ---
  const [symbol, setSymbol] = useState(paramSym || "BTCUSDT");
  const [timeframe, setTimeframe] = useState<(typeof BT_TIMEFRAMES)[number]>(initialTf);
  const [initialCapital, setInitialCapital] = useState(1000);
  const [riskPerTradePct, setRiskPerTradePct] = useState(2);
  const [minScore, setMinScore] = useState(76);
  const [defaultRiskReward, setDefaultRiskReward] = useState(1.8);
  const [enableInvalidation, setEnableInvalidation] = useState(true);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);

  // --- TOP WIN RATE RANKING STATE ---
  const [rankMarket, setRankMarket] = useState<"ALL" | "CRYPTO" | "STOCK_FUTURES">("ALL");
  const [rankTfs, setRankTfs] = useState<Array<"15m" | "1h" | "4h">>(["15m", "1h", "4h"]);
  const [rankMinScore, setRankMinScore] = useState(74);
  const [rankMinTrades, setRankMinTrades] = useState(15);
  const [rankSortBy, setRankSortBy] = useState<"WILSON" | "WIN_RATE" | "PROFIT_FACTOR">("WILSON");
  const [rankInvalidation, setRankInvalidation] = useState(false);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankError, setRankError] = useState<string | null>(null);
  const [rankEntries, setRankEntries] = useState<TopWinRateEntry[]>([]);
  const [rankMeta, setRankMeta] = useState<{ scannedPairs: number; scannedAt: string } | null>(null);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const runSimulation = useCallback(
    async (
      overrideSym?: string,
      overrideTf?: (typeof BT_TIMEFRAMES)[number],
      overrideScore?: number,
      overrideInvalidation?: boolean,
    ) => {
      const targetSym = overrideSym ?? symbol;
      const targetTf = overrideTf ?? timeframe;
      const targetScore = overrideScore ?? minScore;
      const targetInv = overrideInvalidation ?? enableInvalidation;
      setRunning(true);
      setError(null);
      try {
        const res = await fetch("/api/quant/backtest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbol: targetSym,
            timeframe: targetTf,
            initialCapital,
            riskPerTradePct,
            minScore: targetScore,
            defaultRiskReward,
            enableInvalidation: targetInv,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "No se pudo ejecutar el backtest.");
          setResult(null);
          return;
        }
        setResult(json as BacktestResult);
      } catch {
        setError("Error de red ejecutando la simulación.");
      } finally {
        setRunning(false);
      }
    },
    [symbol, timeframe, initialCapital, riskPerTradePct, minScore, defaultRiskReward, enableInvalidation],
  );

  const runRanking = useCallback(
    async (forceRefresh = false) => {
      if (rankTfs.length === 0) return;
      setRankLoading(true);
      setRankError(null);
      try {
        const res = await fetch("/api/quant/top-winrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            marketFilter: rankMarket,
            timeframes: rankTfs,
            minScore: rankMinScore,
            defaultRiskReward,
            minTrades: rankMinTrades,
            sortBy: rankSortBy,
            enableInvalidation: rankInvalidation,
            forceRefresh,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setRankError(json.error || "No se pudo calcular el ranking.");
          return;
        }
        setRankEntries((json.entries ?? []) as TopWinRateEntry[]);
        setRankMeta({
          scannedPairs: json.scannedPairs ?? 0,
          scannedAt: json.scannedAt ?? new Date().toISOString(),
        });
      } catch {
        setRankError("Error de red consultando el ranking de Win Rate.");
      } finally {
        setRankLoading(false);
      }
    },
    [rankMarket, rankTfs, rankMinScore, defaultRiskReward, rankMinTrades, rankSortBy, rankInvalidation],
  );

  useEffect(() => {
    if (activeTab === "RANKING" && rankEntries.length === 0 && !rankLoading) {
      void runRanking(false);
    } else if (activeTab === "SINGLE" && !result && !running) {
      void runSimulation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const toggleRankTf = (tf: "15m" | "1h" | "4h") => {
    setRankTfs((prev) => {
      if (prev.includes(tf)) {
        return prev.length > 1 ? prev.filter((x) => x !== tf) : prev;
      }
      return [...prev, tf];
    });
  };

  const handleInspectFromRanking = (entry: TopWinRateEntry) => {
    const tf = entry.timeframe as (typeof BT_TIMEFRAMES)[number];
    setSymbol(entry.symbol);
    setTimeframe(tf);
    setMinScore(rankMinScore);
    setEnableInvalidation(rankInvalidation);
    setActiveTab("SINGLE");
    void runSimulation(entry.symbol, tf, rankMinScore, rankInvalidation);
  };

  // Render interactive TradingView Lightweight Area Chart for Equity Curve
  useEffect(() => {
    if (activeTab !== "SINGLE") return;
    const container = chartContainerRef.current;
    if (!container || !result || result.equityCurve.length === 0) return;

    const isPositive = result.finalEquity >= result.initialCapital;
    const lineColor = isPositive
      ? isDark
        ? "#10B981"
        : "#059669"
      : isDark
        ? "#F43F5E"
        : "#E11D48";

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 290,
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: chartColors.text,
        fontFamily: '"Inter", "Segoe UI", ui-sans-serif, system-ui, sans-serif',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: chartColors.grid },
        horzLines: { color: chartColors.grid },
      },
      rightPriceScale: { borderColor: chartColors.border },
      timeScale: {
        borderColor: chartColors.border,
        timeVisible: timeframe !== "1d",
        secondsVisible: false,
      },
    });

    const area = chart.addSeries(AreaSeries, {
      lineColor,
      topColor: isPositive ? "rgba(16, 185, 129, 0.28)" : "rgba(244, 63, 94, 0.28)",
      bottomColor: isPositive ? "rgba(16, 185, 129, 0.01)" : "rgba(244, 63, 94, 0.01)",
      lineWidth: 2,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });

    area.setData(
      result.equityCurve.map((pt) => ({
        time: pt.time as UTCTimestamp,
        value: pt.value,
      })),
    );
    chart.timeScale().fitContent();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) chart.applyOptions({ width: w });
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [activeTab, result, chartColors, isDark, timeframe]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
            <FlaskConical className="h-5 w-5 text-amber-400" />
            Backtesting &amp; Ranking Top Win Rate (Futuros)
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Encontrá automáticamente los futuros (<b className="text-body">Crypto y Perpetuos de Acciones</b>) con mayor tasa de aciertos en <b className="text-body">15m, 1h y 4h</b> antes de operar en Bybit.
          </p>
        </div>

        {/* Main Sub-View Tabs */}
        <div className="surface-subtle inline-flex rounded-2xl p-1">
          <button
            type="button"
            onClick={() => setActiveTab("RANKING")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === "RANKING"
                ? "bg-amber-400 text-zinc-950 shadow-sm"
                : "text-muted hover:text-main"
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            Top Win Rate (Futuros)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("SINGLE")}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === "SINGLE"
                ? "bg-amber-400 text-zinc-950 shadow-sm"
                : "text-muted hover:text-main"
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Simulador Individual
          </button>
        </div>
      </div>

      {/* =========================================================
          TAB 1: TOP WIN RATE RANKING (CRYPTO + STOCK PERPETUALS)
         ========================================================= */}
      {activeTab === "RANKING" ? (
        <div className="space-y-5">
          {/* Ranking Filter Controls */}
          <section className="surface-card rounded-2xl p-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-muted">
                    Mercado de Futuros
                  </label>
                  <div className="surface-subtle flex items-center gap-1 rounded-xl p-1 text-xs">
                    {(
                      [
                        { id: "ALL", label: "Todos" },
                        { id: "STOCK_FUTURES", label: "Futuros Acciones" },
                        { id: "CRYPTO", label: "Crypto Perps" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setRankMarket(m.id)}
                        className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                          rankMarket === m.id ? "btn-primary" : "text-muted hover:text-main"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-muted">
                    Temporalidades
                  </label>
                  <div className="surface-subtle flex items-center gap-1 rounded-xl p-1 text-xs">
                    {RANK_TIMEFRAMES.map((tf) => {
                      const active = rankTfs.includes(tf);
                      return (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => toggleRankTf(tf)}
                          className={`rounded-lg px-3 py-1.5 font-mono font-bold transition ${
                            active ? "btn-primary" : "text-muted hover:text-main"
                          }`}
                        >
                          {tf}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-muted">
                    Mín. operaciones (validez)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="surface-subtle flex items-center gap-1 rounded-xl p-1 text-xs">
                      {[10, 15, 25, 40].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRankMinTrades(n)}
                          className={`rounded-lg px-2.5 py-1.5 font-mono font-bold transition ${
                            rankMinTrades === n ? "btn-primary" : "text-muted hover:text-main"
                          }`}
                        >
                          &ge;{n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold text-muted">
                    Score mín. / Ordenar por
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={65}
                      max={92}
                      value={rankMinScore}
                      onChange={(e) => setRankMinScore(Number(e.target.value) || 76)}
                      className="surface-input w-16 rounded-xl px-2.5 py-2 font-mono text-xs"
                      title="Score mínimo de confluencia SMC"
                    />
                    <select
                      value={rankSortBy}
                      onChange={(e) =>
                        setRankSortBy(e.target.value as "WILSON" | "WIN_RATE" | "PROFIT_FACTOR")
                      }
                      className="surface-input rounded-xl px-2.5 py-2 text-xs font-semibold"
                    >
                      <option value="WILSON">Win Rate Validado (Muestra)</option>
                      <option value="WIN_RATE">Win Rate Puro</option>
                      <option value="PROFIT_FACTOR">Profit Factor</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-body" title="Por defecto evalúa TP vs SL puros para no distorsionar el Win Rate">
                  <input
                    type="checkbox"
                    checked={rankInvalidation}
                    onChange={(e) => setRankInvalidation(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-400"
                  />
                  Incluir cierre por invalidación
                </label>

                <button
                  type="button"
                  onClick={() => void runRanking(true)}
                  disabled={rankLoading}
                  className="flex items-center gap-2 rounded-full bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
                >
                  {rankLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {rankLoading ? "Escaneando futuros..." : "Buscar Mayor Win Rate"}
                </button>
              </div>
            </div>
          </section>

          {rankError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
              {rankError}
            </div>
          )}

          {rankLoading && rankEntries.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-20 text-muted">
              <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
              <p className="mt-3 text-sm font-semibold text-main">
                Corriendo backtests walk-forward en Crypto y Futuros de Acciones...
              </p>
              <p className="mt-1 text-xs text-muted">
                Analizando hasta 2 años de historial (1.500 a 3.400 velas por activo) en {rankTfs.join(", ")} para validar muestras grandes (&ge;{rankMinTrades} operaciones).
              </p>
            </div>
          ) : rankEntries.length > 0 ? (
            <>
              {/* Podium Top 3 Highlight Cards */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {rankEntries.slice(0, 3).map((item, idx) => {
                  const isStock = item.market === "STOCK_FUTURES";
                  const medalColors = [
                    "border-amber-400/50 bg-amber-400/[0.06]",
                    "border-emerald-500/35 bg-emerald-500/[0.04]",
                    "border-sky-500/35 bg-sky-500/[0.04]",
                  ];
                  return (
                    <div
                      key={`${item.symbol}-${item.timeframe}-top`}
                      className={`surface-card flex flex-col justify-between rounded-2xl border p-5 ${medalColors[idx]}`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-amber-400">
                            <Trophy className="h-4 w-4" />#{idx + 1} MEJOR WIN RATE
                          </span>
                          <span className="rounded-full bg-zinc-800/80 px-2.5 py-0.5 font-mono text-[11px] font-bold text-main">
                            {item.timeframe}
                          </span>
                        </div>

                        <div className="mt-3 flex items-baseline justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-lg font-bold text-main">
                                {item.symbol}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                  isStock
                                    ? "bg-sky-500/15 text-sky-400"
                                    : "bg-violet-500/15 text-violet-300"
                                }`}
                              >
                                {isStock ? "FUT. ACCIÓN" : "CRYPTO"}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted">{item.displayName}</div>
                          </div>

                          <div className="text-right font-mono tabular-nums">
                            <div className="text-2xl font-bold text-emerald-400">
                              {item.winRate.toFixed(1)}%
                            </div>
                            <div className="text-[10px] text-muted">
                              Validado: <b className="text-body">{item.wilsonWinRate.toFixed(1)}%</b>
                            </div>
                          </div>
                        </div>

                        <div className="surface-subtle mt-3 grid grid-cols-3 gap-2 rounded-xl p-2.5 font-mono text-[11px] tabular-nums">
                          <div>
                            <div className="font-sans text-[10px] text-muted">
                              Muestra ({item.totalTrades} ops)
                            </div>
                            <div className="font-bold text-main">
                              <span className="text-emerald-400">{item.wins}G</span> /{" "}
                              <span className="text-rose-400">{item.losses}P</span>
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[10px] text-muted">Histórico</div>
                            <div className="font-bold text-amber-400">
                              {item.periodDays}d · PF {item.profitFactor}
                            </div>
                          </div>
                          <div>
                            <div className="font-sans text-[10px] text-muted">Retorno</div>
                            <div
                              className={`font-bold ${
                                item.totalReturnPct >= 0 ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {item.totalReturnPct >= 0 ? "+" : ""}
                              {item.totalReturnPct}%
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-theme-soft pt-3">
                        <button
                          type="button"
                          onClick={() => handleInspectFromRanking(item)}
                          className="text-xs font-bold text-amber-400 hover:underline"
                        >
                          Ver Curva y Trades →
                        </button>
                        <Link
                          href={`/markets?symbol=${encodeURIComponent(item.symbol)}&timeframe=${encodeURIComponent(item.timeframe)}`}
                          className="surface-subtle inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-body hover:text-main"
                        >
                          <BarChart3 className="h-3.5 w-3.5" />
                          Gráfico
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Full Ranked Table */}
              <section className="surface-card overflow-hidden rounded-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-theme px-5 py-3.5">
                  <div>
                    <h2 className="text-sm font-bold text-main">
                      Ranking Completo de Futuros por Win Rate ({rankEntries.length})
                    </h2>
                    {rankMeta && (
                      <p className="text-[11px] text-muted">
                        {rankMeta.scannedPairs} combinaciones (activo × temporalidad) evaluadas con walk-forward real.
                      </p>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-theme bg-[#101013] font-mono text-[10px] uppercase text-muted">
                      <tr>
                        <th className="px-4 py-3">#</th>
                        <th className="px-3 py-3">Futuro</th>
                        <th className="px-3 py-3 text-center">Temporalidad</th>
                        <th className="px-3 py-3">Win Rate (Validado)</th>
                        <th className="px-3 py-3 text-center">Muestra (Ops · Período)</th>
                        <th className="px-3 py-3 text-right">Profit Factor</th>
                        <th className="px-3 py-3 text-right">Retorno Neto</th>
                        <th className="px-3 py-3 text-right">Max DD</th>
                        <th className="px-4 py-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/50">
                      {rankEntries.map((row, idx) => {
                        const isStock = row.market === "STOCK_FUTURES";
                        return (
                          <tr
                            key={`${row.symbol}-${row.timeframe}`}
                            className="transition hover:bg-zinc-800/30"
                          >
                            <td className="px-4 py-3 font-mono font-bold text-muted">
                              #{idx + 1}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-main">
                                  {row.symbol}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                                    isStock
                                      ? "bg-sky-500/15 text-sky-400"
                                      : "bg-violet-500/15 text-violet-300"
                                  }`}
                                >
                                  {isStock ? "FUT. ACCIÓN" : "CRYPTO"}
                                </span>
                              </div>
                              <div className="text-[10px] text-muted">{row.displayName}</div>
                            </td>
                            <td className="px-3 py-3 text-center">
                              <span className="surface-subtle rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold text-main">
                                {row.timeframe}
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-2.5">
                                <div>
                                  <span
                                    className={`font-mono text-sm font-bold tabular-nums ${
                                      row.winRate >= 70
                                        ? "text-emerald-400"
                                        : row.winRate >= 50
                                          ? "text-amber-400"
                                          : "text-rose-400"
                                    }`}
                                  >
                                    {row.winRate.toFixed(1)}%
                                  </span>
                                  <div className="font-mono text-[10px] text-muted">
                                    Wilson {row.wilsonWinRate.toFixed(1)}%
                                  </div>
                                </div>
                                <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800 sm:block">
                                  <div
                                    className={`h-full rounded-full ${
                                      row.winRate >= 70
                                        ? "bg-emerald-400"
                                        : row.winRate >= 50
                                          ? "bg-amber-400"
                                          : "bg-rose-400"
                                    }`}
                                    style={{ width: `${Math.min(100, row.winRate)}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-mono tabular-nums">
                              <div className="flex items-center justify-center gap-1.5">
                                <span className="font-bold text-main">{row.totalTrades} ops</span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                    row.sampleQuality === "ALTA"
                                      ? "bg-emerald-500/15 text-emerald-400"
                                      : row.sampleQuality === "MEDIA"
                                        ? "bg-amber-500/15 text-amber-400"
                                        : "bg-zinc-700/60 text-muted"
                                  }`}
                                >
                                  {row.sampleQuality}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-muted">
                                <b className="text-emerald-400">{row.wins}G</b> /{" "}
                                <b className="text-rose-400">{row.losses}P</b>
                                {row.invalidated > 0 && (
                                  <span className="ml-1 text-orange-400">
                                    · {row.invalidated} inv
                                  </span>
                                )}
                                <span className="ml-1">· {row.periodDays}d</span>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-amber-400">
                              {row.profitFactor}
                            </td>
                            <td
                              className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${
                                row.totalReturnPct >= 0 ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {row.totalReturnPct >= 0 ? "+" : ""}
                              {row.totalReturnPct}%
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-rose-400">
                              -{row.maxDrawdownPct.toFixed(1)}%
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleInspectFromRanking(row)}
                                  className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-400 hover:bg-amber-500/25"
                                >
                                  Simular
                                </button>
                                <Link
                                  href={`/markets?symbol=${encodeURIComponent(row.symbol)}&timeframe=${encodeURIComponent(row.timeframe)}`}
                                  className="surface-subtle rounded-full px-2.5 py-1 text-[11px] font-semibold text-body hover:text-main"
                                >
                                  Gráfico →
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <div className="surface-card rounded-2xl px-6 py-14 text-center text-xs text-muted">
              No hubo combinaciones que superen &ge; {rankMinTrades} operaciones con Score &ge; {rankMinScore}. Probá bajar el mínimo de operaciones a <b>&ge;10</b> o el score mínimo a <b>72</b> y tocar <b>Buscar Mayor Win Rate</b>.
            </div>
          )}
        </div>
      ) : (
        /* =========================================================
           TAB 2: SINGLE ASSET WALK-FORWARD SIMULATOR
           ========================================================= */
        <div className="space-y-6">
          <section className="surface-card rounded-2xl p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">Activo</label>
                <select
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs focus:border-amber-500 focus:outline-none"
                >
                  {assets.length > 0 ? (
                    assets.map((a) => (
                      <option key={a.id} value={a.symbol}>
                        {a.symbol} — {a.displayName} ({a.market})
                      </option>
                    ))
                  ) : (
                    <option value="BTCUSDT">BTCUSDT — Bitcoin</option>
                  )}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Temporalidad</label>
                <div className="surface-subtle grid grid-cols-4 gap-1 rounded-xl p-1">
                  {BT_TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`rounded-lg py-1.5 font-mono text-xs font-bold transition ${
                        timeframe === tf ? "btn-primary" : "text-muted hover:text-main"
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Capital Inicial (USD)</label>
                <input
                  type="number"
                  min={50}
                  max={1000000}
                  value={initialCapital}
                  onChange={(e) => setInitialCapital(Math.max(50, Number(e.target.value) || 1000))}
                  className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Riesgo / Trade (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={10}
                  value={riskPerTradePct}
                  onChange={(e) => setRiskPerTradePct(Math.max(0.5, Number(e.target.value) || 2))}
                  className="surface-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Score Mín. / R:R</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    min={60}
                    max={95}
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value) || 78)}
                    className="surface-input w-full rounded-xl px-2.5 py-2 font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min={1.2}
                    max={4}
                    value={defaultRiskReward}
                    onChange={(e) => setDefaultRiskReward(Number(e.target.value) || 1.8)}
                    className="surface-input w-full rounded-xl px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-theme-soft pt-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-body">
                <input
                  type="checkbox"
                  checked={enableInvalidation}
                  onChange={(e) => setEnableInvalidation(e.target.checked)}
                  className="h-4 w-4 accent-amber-400"
                />
                Activar cierre temprano por invalidación de vela cerrada (EMA 200 / BOS contrario)
              </label>

              <div className="flex items-center gap-2">
                <Link
                  href={`/markets?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`}
                  className="surface-subtle inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-body hover:text-main"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Ver gráfico
                </Link>
                <button
                  type="button"
                  onClick={() => void runSimulation()}
                  disabled={running}
                  className="flex items-center gap-2 rounded-full bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
                >
                  {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                  {running ? "Simulando velas..." : "Ejecutar Backtest"}
                </button>
              </div>
            </div>
          </section>

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
              {error}
            </div>
          )}

          {result && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                <div className="surface-card rounded-2xl p-4">
                  <div className="text-[11px] font-medium text-muted">Retorno Neto</div>
                  <div
                    className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                      result.totalReturnPct >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {result.totalReturnPct >= 0 ? "+" : ""}
                    {result.totalReturnPct}%
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-muted">
                    ${result.finalEquity.toFixed(2)} ({result.totalReturnUsd >= 0 ? "+" : ""}$
                    {result.totalReturnUsd.toFixed(2)})
                  </div>
                </div>

                <div className="surface-card rounded-2xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>Win Rate (TP/SL)</span>
                    <Award className="h-3.5 w-3.5 text-emerald-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-400">
                    {result.winRate.toFixed(1)}%
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    Validado Wilson: <b className="text-body">{result.wilsonWinRate.toFixed(1)}%</b> · {result.periodDays}d
                  </div>
                </div>

                <div className="surface-card rounded-2xl p-4">
                  <div className="text-[11px] font-medium text-muted">Profit Factor</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-400">
                    {result.profitFactor}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    {result.profitFactor >= 1.5
                      ? "Ventaja sólida"
                      : result.profitFactor >= 1
                        ? "Rentable"
                        : "Ajustar parámetros"}
                  </div>
                </div>

                <div className="surface-card rounded-2xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>Max Drawdown</span>
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-400">
                    -{result.maxDrawdownPct.toFixed(2)}%
                  </div>
                  <div className="mt-1 text-[11px] text-muted">Caída máx. desde pico</div>
                </div>

                <div className="surface-card rounded-2xl p-4">
                  <div className="text-[11px] font-medium text-muted">Trades Simulados</div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-main">
                    {result.totalTrades}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    <b className="text-emerald-400">{result.wins}G</b> ·{" "}
                    <b className="text-rose-400">{result.losses}P</b> ·{" "}
                    <b className="text-orange-400">{result.invalidated} Inv</b>
                  </div>
                </div>

                <div className="surface-card rounded-2xl p-4">
                  <div className="text-[11px] font-medium text-muted">Mejor / Peor Trade</div>
                  <div className="mt-2 flex items-baseline gap-2 font-mono text-sm font-bold tabular-nums">
                    <span className="text-emerald-400">+{result.bestTradePct.toFixed(2)}%</span>
                    <span className="text-muted">/</span>
                    <span className="text-rose-400">{result.worstTradePct.toFixed(2)}%</span>
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    {result.barsTested} velas evaluadas
                  </div>
                </div>
              </div>

              <section className="surface-card rounded-2xl p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-main">
                      Curva de Capital Simulada — {result.symbol} ({result.timeframe})
                    </h2>
                    <p className="text-[11px] text-muted">
                      Ventana: {new Date(result.fromTime * 1000).toLocaleDateString("es-AR")} →{" "}
                      {new Date(result.toTime * 1000).toLocaleDateString("es-AR")} · Riesgo {riskPerTradePct}% por trade
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold ${
                      result.totalReturnUsd >= 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {result.totalReturnUsd >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    Capital Final: ${result.finalEquity.toFixed(2)} USD
                  </span>
                </div>
                <div
                  className="overflow-hidden rounded-xl border"
                  style={{ borderColor: "var(--border-main)" }}
                >
                  <div ref={chartContainerRef} className="w-full" />
                </div>
              </section>

              <section className="surface-card overflow-hidden rounded-2xl">
                <div className="border-b border-theme px-5 py-3.5">
                  <h2 className="text-sm font-bold text-main">
                    Detalle de Operaciones Simuladas ({result.trades.length})
                  </h2>
                </div>

                {result.trades.length === 0 ? (
                  <div className="px-6 py-12 text-center text-xs text-muted">
                    El filtro de confianza ({minScore}/100) no encontró entradas válidas en estas {result.barsTested} velas. Probá bajar el score mínimo a 75 o cambiar la temporalidad.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-theme bg-[#101013] font-mono text-[10px] uppercase text-muted">
                        <tr>
                          <th className="px-4 py-3"># / Fecha Entrada</th>
                          <th className="px-3 py-3">Tipo</th>
                          <th className="px-3 py-3 text-center">Score</th>
                          <th className="px-3 py-3 text-right">Entrada → Salida</th>
                          <th className="px-3 py-3">Motivo de cierre</th>
                          <th className="px-3 py-3 text-right">Resultado</th>
                          <th className="px-4 py-3 text-right">Capital</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/50">
                        {result.trades.map((t) => (
                          <tr key={t.id} className="hover:bg-zinc-800/30">
                            <td className="px-4 py-2.5 font-mono text-[11px] text-muted">
                              #{t.id} ·{" "}
                              {new Date(t.entryTime * 1000).toLocaleString("es-AR", {
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              })}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  t.direction === "BEARISH"
                                    ? "bg-rose-500/15 text-rose-400"
                                    : "bg-emerald-500/15 text-emerald-400"
                                }`}
                              >
                                {t.type}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono font-bold text-amber-400">
                              {t.score}/100
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-main">
                              ${t.entryPrice} → ${t.exitPrice}
                            </td>
                            <td className="max-w-xs truncate px-3 py-2.5 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  t.outcome === "WON"
                                    ? "text-emerald-400"
                                    : t.outcome === "LOST"
                                      ? "text-rose-400"
                                      : "text-orange-400"
                                }`}
                              >
                                {t.outcome === "WON" && <CheckCircle2 className="h-3 w-3" />}
                                {t.outcome === "LOST" && <XCircle className="h-3 w-3" />}
                                {t.outcome === "INVALIDATED" && <AlertTriangle className="h-3 w-3" />}
                                {t.exitReason}
                              </span>
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                                t.pnlUsd >= 0 ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {t.pnlUsd >= 0 ? "+" : ""}${t.pnlUsd.toFixed(2)} ({t.pnlPercent >= 0 ? "+" : ""}
                              {t.pnlPercent}%)
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-body">
                              ${t.equityAfter.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
