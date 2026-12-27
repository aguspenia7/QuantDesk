"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AreaSeries,
  ColorType,
  createChart,
  UTCTimestamp,
} from "lightweight-charts";
import {
  ArrowRight,
  BellPlus,
  Briefcase,
  CheckCircle2,
  Info,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { EquityMacroCardDTO } from "@/app/api/signals/equities/route";
import { PriceAlertDraft, PriceAlertModal } from "@/components/markets/PriceAlertModal";
import { useAppTheme } from "@/components/providers/ThemeProvider";
import {
  PORTFOLIO_PERIODS,
  PortfolioMode,
  PortfolioPeriodKey,
  PortfolioPeriodSummary,
  PortfolioPositionRecord,
} from "@/lib/quant/portfolio-sim";

interface PortfolioApiResponse {
  mode: PortfolioMode;
  currency: "USD" | "ARS";
  initialCapital: number;
  cclRate: number;
  cclSource: string;
  tranchePct: number;
  minOpportunityScore: number;
  maxTranchesPerAsset: number;
  feePerSidePct: number;
  assetsEvaluated: string[];
  cached: boolean;
  simulatedAt: string;
  periods: PortfolioPeriodSummary[];
}

const MODE_CONFIG: Array<{
  id: PortfolioMode;
  label: string;
  currency: "USD" | "ARS";
  defaultCapital: number;
  defaultFee: number;
  presets: Array<{ label: string; value: number }>;
}> = [
  {
    id: "USD_STOCKS",
    label: "Acciones USA (USD)",
    currency: "USD",
    defaultCapital: 10_000,
    defaultFee: 0.1,
    presets: [
      { label: "$5K", value: 5_000 },
      { label: "$10K", value: 10_000 },
      { label: "$25K", value: 25_000 },
      { label: "$50K", value: 50_000 },
    ],
  },
  {
    id: "CEDEARS_ARS",
    label: "CEDEARs (ARS)",
    currency: "ARS",
    defaultCapital: 10_000_000,
    defaultFee: 0.5,
    presets: [
      { label: "$5M", value: 5_000_000 },
      { label: "$10M", value: 10_000_000 },
      { label: "$25M", value: 25_000_000 },
      { label: "$50M", value: 50_000_000 },
    ],
  },
  {
    id: "USD_GLOBAL",
    label: "Global + Crypto (USD)",
    currency: "USD",
    defaultCapital: 10_000,
    defaultFee: 0.1,
    presets: [
      { label: "$5K", value: 5_000 },
      { label: "$10K", value: 10_000 },
      { label: "$25K", value: 25_000 },
      { label: "$50K", value: 50_000 },
    ],
  },
];

function formatMoney(value: number, currency: "USD" | "ARS", compact = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (currency === "ARS") {
    if (compact && abs >= 1_000_000) {
      return `${sign}$${(abs / 1_000_000).toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}M`;
    }
    return `${sign}$${Math.round(abs).toLocaleString("es-AR")}`;
  }
  if (compact && abs >= 100_000) {
    return `${sign}$${(abs / 1_000).toLocaleString("en-US", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}K`;
  }
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: abs >= 100 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateAr(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "short",
    year: "2-digit",
  });
}

export function PortfolioSimClient() {
  const { chartColors, isDark } = useAppTheme();

  const [mode, setMode] = useState<PortfolioMode>("USD_STOCKS");
  const [initialCapital, setInitialCapital] = useState<number>(10_000);
  const [tranchePct, setTranchePct] = useState<number>(20);
  const [minOpportunityScore, setMinOpportunityScore] = useState<number>(62);
  const [feePerSidePct, setFeePerSidePct] = useState<number>(0.1);

  const [selectedPeriod, setSelectedPeriod] = useState<PortfolioPeriodKey>("365d");
  const [listTab, setListTab] = useState<"OPEN" | "CLOSED" | "WATCHLIST">("OPEN");
  const [radarItems, setRadarItems] = useState<EquityMacroCardDTO[]>([]);
  const [alertDraft, setAlertDraft] = useState<PriceAlertDraft | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PortfolioApiResponse | null>(null);

  const chartRef = useRef<HTMLDivElement | null>(null);
  const activeModeCfg = MODE_CONFIG.find((m) => m.id === mode) ?? MODE_CONFIG[0];

  const runSimulation = useCallback(
    async (overrides?: {
      mode?: PortfolioMode;
      initialCapital?: number;
      feePerSidePct?: number;
      forceRefresh?: boolean;
    }) => {
      const targetMode = overrides?.mode ?? mode;
      const targetCapital = overrides?.initialCapital ?? initialCapital;
      const targetFee = overrides?.feePerSidePct ?? feePerSidePct;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/quant/portfolio-sim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: targetMode,
            initialCapital: targetCapital,
            tranchePct,
            minOpportunityScore,
            maxTranchesPerAsset: 2,
            feePerSidePct: targetFee,
            forceRefresh: overrides?.forceRefresh ?? false,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "No se pudo simular la cartera.");
          return;
        }
        setData(json as PortfolioApiResponse);
      } catch {
        setError("Error de red ejecutando la simulación.");
      } finally {
        setLoading(false);
      }
    },
    [mode, initialCapital, tranchePct, minOpportunityScore, feePerSidePct],
  );

  useEffect(() => {
    void runSimulation();
    fetch("/api/signals/equities", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.items)) {
          setRadarItems(d.items as EquityMacroCardDTO[]);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleModeSwitch = (nextMode: PortfolioMode) => {
    const cfg = MODE_CONFIG.find((m) => m.id === nextMode) ?? MODE_CONFIG[0];
    const nextCap =
      activeModeCfg.currency !== cfg.currency ? cfg.defaultCapital : initialCapital;

    setMode(nextMode);
    setInitialCapital(nextCap);
    setFeePerSidePct(cfg.defaultFee);
    void runSimulation({
      mode: nextMode,
      initialCapital: nextCap,
      feePerSidePct: cfg.defaultFee,
    });
  };

  const activePeriod =
    data?.periods.find((p) => p.key === selectedPeriod) ??
    data?.periods[data.periods.length - 1] ??
    null;

  // Render clean TradingView Area Chart
  useEffect(() => {
    const container = chartRef.current;
    if (!container || !activePeriod || activePeriod.equityCurve.length === 0) return;

    const isPos = activePeriod.finalValue >= activePeriod.initialCapital;
    const lineColor = isPos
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
        timeVisible: false,
        secondsVisible: false,
      },
    });

    const area = chart.addSeries(AreaSeries, {
      lineColor,
      topColor: isPos ? "rgba(16, 185, 129, 0.24)" : "rgba(244, 63, 94, 0.24)",
      bottomColor: isPos ? "rgba(16, 185, 129, 0.01)" : "rgba(244, 63, 94, 0.01)",
      lineWidth: 2,
      priceFormat: {
        type: "price",
        precision: activePeriod.currency === "ARS" ? 0 : 2,
        minMove: activePeriod.currency === "ARS" ? 1 : 0.01,
      },
    });

    area.setData(
      activePeriod.equityCurve.map((pt) => ({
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
  }, [activePeriod, chartColors, isDark]);

  const currency = data?.currency ?? activeModeCfg.currency;
  const cclRate = data?.cclRate ?? 1250;

  return (
    <div className="space-y-5">
      {/* Top Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
            <Briefcase className="h-5 w-5 text-amber-400" />
            Cartera Simulada
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Arranca en liquidez, compra oportunidades reales y rota capital si un activo rechaza resistencia o rompe soporte.
          </p>
        </div>

        {/* Clean Mode Segmented Control */}
        <div className="surface-subtle inline-flex flex-wrap items-center gap-1 rounded-2xl p-1">
          {MODE_CONFIG.map((cfg) => (
            <button
              key={cfg.id}
              type="button"
              onClick={() => handleModeSwitch(cfg.id)}
              disabled={loading}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                mode === cfg.id
                  ? "bg-amber-400 text-zinc-950 shadow-sm"
                  : "text-muted hover:text-main"
              }`}
            >
              {cfg.label}
            </button>
          ))}
        </div>
      </div>

      {/* Compact Single-Row Controls */}
      <section className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-4">
          {/* Capital */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">Capital:</span>
            <input
              type="number"
              min={100}
              step={activeModeCfg.currency === "ARS" ? 500_000 : 500}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value) || 0))}
              className="surface-input w-32 rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold text-main"
            />
            <div className="hidden items-center gap-1 sm:flex">
              {activeModeCfg.presets.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setInitialCapital(p.value)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-bold transition ${
                    initialCapital === p.value
                      ? "bg-amber-400 text-zinc-950"
                      : "surface-subtle text-muted hover:text-main"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tranche */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">Por oportunidad:</span>
            <div className="surface-subtle inline-flex gap-0.5 rounded-xl p-0.5">
              {[15, 20, 25].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTranchePct(pct)}
                  className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold transition ${
                    tranchePct === pct ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          {/* Filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">Filtro:</span>
            <select
              value={minOpportunityScore}
              onChange={(e) => setMinOpportunityScore(Number(e.target.value))}
              className="surface-input rounded-xl px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value={70}>Exigente (≥70)</option>
              <option value={62}>Balanceado (≥62)</option>
              <option value={54}>Activo (≥54)</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void runSimulation()}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          {loading ? "Simulando..." : "Simular"}
        </button>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl py-20 text-muted">
          <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
          <p className="mt-3 text-sm font-semibold text-main">
            Simulando cartera histórica ({activeModeCfg.label})...
          </p>
          <p className="mt-1 text-xs text-muted">
            Evaluando oportunidades de compra, rechazos en resistencia y rupturas de soporte día por día.
          </p>
        </div>
      ) : data && activePeriod ? (
        <>
          {/* HERO PERFORMANCE CARD + MINIMALIST PERIOD PILLS + CHART */}
          <section className="surface-card overflow-hidden rounded-2xl p-5">
            {/* Hero Top Row: Big Balance on Left, Sleek 30D / 2M / 3M / 6M / 1A Switcher on Right */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4">
              <div>
                <div className="text-xs font-medium text-muted">
                  Valor de Cartera ({activePeriod.label}) · Inicio:{" "}
                  <span className="font-mono text-body">
                    {formatMoney(activePeriod.initialCapital, currency)} {currency}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-3 font-mono tabular-nums">
                  <span className="text-3xl font-bold tracking-tight text-main">
                    {formatMoney(activePeriod.finalValue, currency)}
                    <span className="ml-1.5 text-sm font-normal text-muted">{currency}</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      activePeriod.netProfit >= 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {activePeriod.netProfit >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {activePeriod.netReturnPct >= 0 ? "+" : ""}
                    {activePeriod.netReturnPct}% ({activePeriod.netProfit >= 0 ? "+" : ""}
                    {formatMoney(activePeriod.netProfit, currency, true)})
                  </span>
                </div>
                {currency === "ARS" && cclRate > 0 && (
                  <div className="mt-1 font-mono text-[11px] text-sky-400">
                    ≈ {formatMoney(activePeriod.finalValue / cclRate, "USD")} USD al CCL actual ($
                    {cclRate.toLocaleString("es-AR")})
                  </div>
                )}
              </div>

              {/* Clean TradingView-style Period Selector */}
              <div className="flex flex-col items-end gap-1.5">
                <div className="surface-subtle inline-flex items-center gap-1 rounded-xl p-1">
                  {PORTFOLIO_PERIODS.map((p) => {
                    const active = selectedPeriod === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setSelectedPeriod(p.key)}
                        className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition ${
                          active
                            ? "bg-amber-400 text-zinc-950 shadow-sm"
                            : "text-muted hover:text-main"
                        }`}
                      >
                        {p.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <span className="font-mono text-[10px] text-muted">
                  {data.assetsEvaluated.length} activos puros · Sin acciones crypto en USA/CEDEARs
                </span>
              </div>
            </div>

            {/* Equity Curve */}
            <div ref={chartRef} className="w-full" />

            {/* Clean 4-Metric Summary Strip */}
            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-theme-soft pt-4 sm:grid-cols-4">
              <div>
                <div className="text-[11px] text-muted">Invertido vs Liquidez</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-main">
                  {activePeriod.investedPct}% invertido
                </div>
                <div className="font-mono text-[11px] text-muted">
                  Cash libre: {formatMoney(activePeriod.cashRemaining, currency, true)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-muted">Acierto · Ganancias / Pérdidas</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-emerald-400">
                  {activePeriod.winRate.toFixed(1)}%{" "}
                  <span className="text-[11px] font-normal text-muted">
                    ({activePeriod.winners}G / {activePeriod.losers}P)
                  </span>
                </div>
                <div className="font-mono text-[11px] tabular-nums">
                  <span className="text-emerald-400">
                    +{formatMoney(activePeriod.grossGains, currency, true)}
                  </span>{" "}
                  ·{" "}
                  <span className="text-rose-400">
                    -{formatMoney(activePeriod.grossLosses, currency, true)}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-muted">Realizado vs Abierto</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-main">
                  {activePeriod.realizedProfit >= 0 ? "+" : ""}
                  {formatMoney(activePeriod.realizedProfit, currency, true)}{" "}
                  <span className="text-[10px] font-normal text-muted">cerrado</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-muted">
                  Abierto: {activePeriod.unrealizedProfit >= 0 ? "+" : ""}
                  {formatMoney(activePeriod.unrealizedProfit, currency, true)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-muted">Riesgo &amp; Gestión Activa</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-rose-400">
                  -{activePeriod.maxDrawdownPct.toFixed(1)}%{" "}
                  <span className="text-[10px] font-normal text-muted">Max DD</span>
                </div>
                <div className="font-mono text-[11px] text-muted">
                  {activePeriod.activeCount} activas · {activePeriod.closedCount} ventas (
                  {activePeriod.rotationsCount} rot.)
                </div>
              </div>
            </div>
          </section>

          {/* CLEAN TABBED POSITIONS & ROTATION LOG */}
          <section className="surface-card overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme px-5 py-3.5">
              <div className="surface-subtle inline-flex rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setListTab("OPEN")}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                    listTab === "OPEN" ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  En Cartera Hoy ({activePeriod.openPositions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListTab("CLOSED")}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                    listTab === "CLOSED" ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  Ventas &amp; Rotaciones ({activePeriod.closedPositions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListTab("WATCHLIST")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                    listTab === "WATCHLIST" ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  <Target className="h-3.5 w-3.5" />
                  En la Mira ({radarItems.filter((r) => r.radarStatus === "ON_RADAR" || r.radarStatus === "BUY_NOW").length})
                </button>
              </div>

              {activePeriod.bestPick && (
                <div className="font-mono text-[11px] text-muted">
                  Mejor oportunidad:{" "}
                  <b className="text-emerald-400">
                    {activePeriod.bestPick.symbol} +{activePeriod.bestPick.pnlPct}%
                  </b>
                </div>
              )}
            </div>

            {listTab === "OPEN" ? (
              activePeriod.openPositions.length === 0 ? (
                <div className="px-6 py-12 text-center text-xs text-muted">
                  Sin posiciones abiertas en este período ({activePeriod.label}). Todo el capital está en efectivo esperando la próxima oportunidad.
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/50">
                  {activePeriod.openPositions.map((pos) => (
                    <PositionRow key={pos.id} pos={pos} currency={currency} />
                  ))}
                  {activePeriod.cashRemaining > 0 && (
                    <div className="flex items-center justify-between bg-zinc-900/25 px-5 py-3.5">
                      <div>
                        <span className="font-mono text-xs font-bold text-amber-400">
                          LIQUIDEZ DISPONIBLE ({currency})
                        </span>
                        <span className="ml-2 text-[11px] text-muted">
                          Lista para aprovechar la próxima caída
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-main">
                        {formatMoney(activePeriod.cashRemaining, currency)} {currency}
                      </span>
                    </div>
                  )}
                </div>
              )
            ) : listTab === "CLOSED" ? (
              activePeriod.closedPositions.length === 0 ? (
                <div className="px-6 py-12 text-center text-xs text-muted">
                  No fue necesario liquidar ni rotar ninguna posición en {activePeriod.label}: mantener las oportunidades compradas fue la opción óptima.
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/50">
                  {activePeriod.closedPositions.map((pos) => (
                    <PositionRow key={pos.id} pos={pos} currency={currency} />
                  ))}
                </div>
              )
            ) : (
              (() => {
                const CRYPTO_PROXIES = new Set(["COIN", "MSTR", "IREN", "RIOT", "MARA"]);
                const watched = radarItems
                  .filter((r) => {
                    if (mode !== "USD_GLOBAL" && CRYPTO_PROXIES.has(r.symbol.toUpperCase())) return false;
                    if (mode === "CEDEARS_ARS" && !r.cedearSymbol) return false;
                    return r.radarStatus === "BUY_NOW" || r.radarStatus === "ON_RADAR";
                  })
                  .sort((a, b) => {
                    if (a.radarStatus !== b.radarStatus) return a.radarStatus === "BUY_NOW" ? -1 : 1;
                    return b.distanceToTargetPct - a.distanceToTargetPct;
                  });

                if (watched.length === 0) {
                  return (
                    <div className="px-6 py-12 text-center text-xs text-muted">
                      Cargando acciones en la mira o ninguna cerca de zona de compra en este momento.
                    </div>
                  );
                }

                return (
                  <div className="divide-y divide-zinc-800/50">
                    {watched.slice(0, 14).map((item) => {
                      const isNow = item.radarStatus === "BUY_NOW";
                      const showArs = currency === "ARS" && item.cedearTargetLowArs && item.cedearTargetHighArs && item.cedearPriceArs;
                      const symLink = mode === "CEDEARS_ARS" && item.cedearSymbol ? item.cedearSymbol : item.symbol;
                      return (
                        <div key={`w-${item.symbol}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-zinc-800/20">
                          <div className="min-w-0 max-w-2xl space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/markets?symbol=${encodeURIComponent(symLink)}&timeframe=1d`}
                                className="font-mono text-sm font-bold text-main hover:text-amber-400"
                              >
                                {symLink}
                              </Link>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isNow
                                    ? "bg-emerald-500/15 text-emerald-400"
                                    : "bg-amber-400/20 text-amber-300"
                                }`}
                              >
                                {isNow
                                  ? "EN ZONA DE COMPRA AHORA"
                                  : `EN LA MIRA · Falta ${item.distanceToTargetPct}%`}
                              </span>
                              <span className="font-mono text-[10px] text-muted">
                                Score {item.score}/100
                              </span>
                            </div>
                            <p className="text-[11px] text-body">{item.watchReason}</p>
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="text-right font-mono text-xs tabular-nums">
                              <div className="text-muted">
                                Hoy:{" "}
                                <b className="text-main">
                                  {showArs
                                    ? formatMoney(item.cedearPriceArs!, "ARS")
                                    : formatMoney(item.currentPrice, "USD")}
                                </b>
                              </div>
                              <div className="text-emerald-400">
                                Zona:{" "}
                                <b>
                                  {showArs
                                    ? `${formatMoney(item.cedearTargetLowArs!, "ARS")}–${formatMoney(item.cedearTargetHighArs!, "ARS")}`
                                    : `$${item.targetBuyLow.toFixed(2)}–$${item.targetBuyHigh.toFixed(2)}`}
                                </b>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setAlertDraft({
                                  symbol: item.symbol,
                                  market: "USA",
                                  displayName: item.displayName,
                                  currentPrice: item.currentPrice,
                                  currency: "USD",
                                  suggestedPrice: item.targetBuyHigh,
                                  suggestedNote: `En la mira cartera real: compra en $${item.targetBuyLow}–$${item.targetBuyHigh} USD`,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-300"
                            >
                              <BellPlus className="h-3.5 w-3.5" />
                              Avisarme
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </section>

          <PriceAlertModal draft={alertDraft} onClose={() => setAlertDraft(null)} />

          {/* Compact Methodology Note */}
          <div className="surface-subtle flex items-start gap-2.5 rounded-2xl border border-theme-soft px-4 py-3 text-[11px] text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="leading-relaxed">
              <b className="text-body">Gestión activa inteligente:</b> compra únicamente oportunidades macro reales y mantiene los ganadores mientras sigan sanos. Solo vende si hay{" "}
              <b className="text-body">ruptura clara de soporte</b> (protección de capital),{" "}
              <b className="text-body">rechazo fuerte en resistencia con ganancias acumuladas</b>, o{" "}
              <b className="text-body">rotación hacia una mejor oportunidad</b> cuando hace falta liquidez. Acciones dependientes de crypto (<code className="font-mono">COIN</code>, <code className="font-mono">MSTR</code>, <code className="font-mono">IREN</code>) están excluidas de Acciones USA y CEDEARs.
            </p>
          </div>
        </>
      ) : null}
    </div>
  );
}

function PositionRow({
  pos,
  currency,
}: {
  pos: PortfolioPositionRecord;
  currency: "USD" | "ARS";
}) {
  const isGain = pos.pnlAmount >= 0;
  const isOpen = pos.exitTime === null;

  const badgeStyle =
    pos.status === "EN CARTERA"
      ? "bg-emerald-500/15 text-emerald-400"
      : pos.status === "ROTADA (MEJOR OPORTUNIDAD)"
        ? "bg-sky-500/15 text-sky-400"
        : pos.status === "VENDIDA (RESISTENCIA)"
          ? "bg-amber-400/20 text-amber-300"
          : "bg-rose-500/15 text-rose-400";

  const BadgeIcon =
    pos.status === "EN CARTERA"
      ? CheckCircle2
      : pos.status === "ROTADA (MEJOR OPORTUNIDAD)"
        ? RefreshCw
        : pos.status === "VENDIDA (RESISTENCIA)"
          ? Sparkles
          : ShieldAlert;

  return (
    <div className="space-y-2 px-5 py-4 transition hover:bg-zinc-800/20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/markets?symbol=${encodeURIComponent(pos.symbol)}`}
              className="font-mono text-sm font-bold text-main hover:text-amber-400"
            >
              {pos.symbol}
            </Link>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeStyle}`}
            >
              <BadgeIcon className="h-3 w-3" />
              {pos.status}
            </span>
            {pos.tier === "GRAN OPORTUNIDAD" && (
              <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                ★ Gran Oportunidad
              </span>
            )}
            {isOpen && pos.weightPct > 0 && (
              <span className="font-mono text-[10px] text-muted">{pos.weightPct}% cartera</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted">
            <span>
              Compra {formatDateAr(pos.buyTime)}:{" "}
              <b className="text-main">{formatMoney(pos.buyPriceDisplay, currency)}</b>
            </span>
            <ArrowRight className="h-3 w-3" />
            <span>
              {isOpen ? "Hoy:" : `Venta ${formatDateAr(pos.exitTime!)}:`}{" "}
              <b className={isGain ? "text-emerald-400" : "text-rose-400"}>
                {formatMoney(pos.exitPriceDisplay, currency)}
              </b>
            </span>
          </div>
        </div>

        <div className="text-right font-mono tabular-nums">
          <div
            className={`text-sm font-bold ${isGain ? "text-emerald-400" : "text-rose-400"}`}
          >
            {isGain ? "+" : ""}
            {pos.pnlPct}% ({isGain ? "+" : ""}
            {formatMoney(pos.pnlAmount, currency, true)})
          </div>
          <div className="text-[11px] text-muted">
            {formatMoney(pos.investedAmount, currency, true)} →{" "}
            <b className="text-body">{formatMoney(pos.currentOrExitValue, currency, true)}</b>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <p className="max-w-3xl leading-relaxed text-body">
          {pos.exitReason ? (
            <>
              <b className="text-main">Salida:</b> {pos.exitReason}
            </>
          ) : (
            pos.buyThesis
          )}
        </p>
        <Link
          href={`/markets?symbol=${encodeURIComponent(pos.symbol)}`}
          className="shrink-0 font-bold text-amber-400 hover:underline"
        >
          Ver gráfico →
        </Link>
      </div>
    </div>
  );
}
