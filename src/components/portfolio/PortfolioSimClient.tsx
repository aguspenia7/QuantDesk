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
  Award,
  Briefcase,
  CheckCircle2,
  Coins,
  Info,
  Loader2,
  PiggyBank,
  Play,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { useAppTheme } from "@/components/providers/ThemeProvider";
import {
  PortfolioMode,
  PortfolioPeriodKey,
  PortfolioPeriodSummary,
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
  feeBuyPct: number;
  assetsEvaluated: string[];
  cached: boolean;
  simulatedAt: string;
  periods: PortfolioPeriodSummary[];
}

const MODE_CONFIG: Array<{
  id: PortfolioMode;
  label: string;
  sub: string;
  currency: "USD" | "ARS";
  defaultCapital: number;
  defaultFee: number;
  presets: Array<{ label: string; value: number }>;
}> = [
  {
    id: "USD_STOCKS",
    label: "Acciones USA (USD)",
    sub: "20 líderes de Wall Street · Compra en caídas y mantener",
    currency: "USD",
    defaultCapital: 10_000,
    defaultFee: 0.1,
    presets: [
      { label: "$1K", value: 1_000 },
      { label: "$5K", value: 5_000 },
      { label: "$10K", value: 10_000 },
      { label: "$25K", value: 25_000 },
      { label: "$50K", value: 50_000 },
    ],
  },
  {
    id: "CEDEARS_ARS",
    label: "CEDEARs (Pesos ARS)",
    sub: "18 CEDEARs BYMA · Valuado en Pesos + USD CCL",
    currency: "ARS",
    defaultCapital: 10_000_000,
    defaultFee: 0.5,
    presets: [
      { label: "$1M", value: 1_000_000 },
      { label: "$5M", value: 5_000_000 },
      { label: "$10M", value: 10_000_000 },
      { label: "$25M", value: 25_000_000 },
      { label: "$50M", value: 50_000_000 },
    ],
  },
  {
    id: "USD_GLOBAL",
    label: "Global USD (Acciones + Crypto)",
    sub: "Acciones USA + BTC, ETH, SOL en descuentos macro",
    currency: "USD",
    defaultCapital: 10_000,
    defaultFee: 0.1,
    presets: [
      { label: "$1K", value: 1_000 },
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

export function PortfolioSimClient() {
  const { chartColors, isDark } = useAppTheme();

  const [mode, setMode] = useState<PortfolioMode>("USD_STOCKS");
  const [initialCapital, setInitialCapital] = useState<number>(10_000);
  const [tranchePct, setTranchePct] = useState<number>(15);
  const [minOpportunityScore, setMinOpportunityScore] = useState<number>(62);
  const [maxTranchesPerAsset, setMaxTranchesPerAsset] = useState<number>(2);
  const [feeBuyPct, setFeeBuyPct] = useState<number>(0.1);

  const [selectedPeriod, setSelectedPeriod] = useState<PortfolioPeriodKey>("365d");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PortfolioApiResponse | null>(null);

  const chartRef = useRef<HTMLDivElement | null>(null);
  const activeModeCfg = MODE_CONFIG.find((m) => m.id === mode) ?? MODE_CONFIG[0];

  const runSimulation = useCallback(
    async (overrides?: {
      mode?: PortfolioMode;
      initialCapital?: number;
      feeBuyPct?: number;
      forceRefresh?: boolean;
    }) => {
      const targetMode = overrides?.mode ?? mode;
      const targetCapital = overrides?.initialCapital ?? initialCapital;
      const targetFee = overrides?.feeBuyPct ?? feeBuyPct;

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
            maxTranchesPerAsset,
            feeBuyPct: targetFee,
            forceRefresh: overrides?.forceRefresh ?? false,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "No se pudo simular la cartera de oportunidades.");
          return;
        }
        setData(json as PortfolioApiResponse);
      } catch {
        setError("Error de red ejecutando la simulación de cartera.");
      } finally {
        setLoading(false);
      }
    },
    [mode, initialCapital, tranchePct, minOpportunityScore, maxTranchesPerAsset, feeBuyPct],
  );

  useEffect(() => {
    void runSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleModeSwitch = (nextMode: PortfolioMode) => {
    const cfg = MODE_CONFIG.find((m) => m.id === nextMode) ?? MODE_CONFIG[0];
    const nextCap =
      activeModeCfg.currency !== cfg.currency ? cfg.defaultCapital : initialCapital;

    setMode(nextMode);
    setInitialCapital(nextCap);
    setFeeBuyPct(cfg.defaultFee);
    void runSimulation({
      mode: nextMode,
      initialCapital: nextCap,
      feeBuyPct: cfg.defaultFee,
    });
  };

  const activePeriod =
    data?.periods.find((p) => p.key === selectedPeriod) ??
    data?.periods[data.periods.length - 1] ??
    null;

  // Render daily mark-to-market equity curve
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
      height: 300,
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
      topColor: isPos ? "rgba(16, 185, 129, 0.28)" : "rgba(244, 63, 94, 0.28)",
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
            <Briefcase className="h-5 w-5 text-amber-400" />
            Cartera Simulada de Oportunidades (Buy &amp; Hold)
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Arrancás <b className="text-body">100% en efectivo (liquidez)</b> y comprás solo cuando aparecen{" "}
            <b className="text-body">grandes oportunidades macro</b> (caídas fuertes / soportes anuales como NVDA en descuento o META en corrección),{" "}
            <b className="text-body">manteniendo los activos para captar todo su potencial</b>.
          </p>
        </div>

        {data && (
          <div className="surface-subtle flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-[11px] text-muted">
            <span>{data.assetsEvaluated.length} activos monitoreados</span>
            <span>·</span>
            <span>CCL: ${cclRate.toLocaleString("es-AR")}</span>
          </div>
        )}
      </div>

      {/* Mode Selector Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {MODE_CONFIG.map((cfg) => {
          const active = mode === cfg.id;
          return (
            <button
              key={cfg.id}
              type="button"
              onClick={() => handleModeSwitch(cfg.id)}
              disabled={loading}
              className={`surface-card flex flex-col items-start rounded-2xl border p-4 text-left transition ${
                active
                  ? "border-amber-400/70 bg-amber-400/[0.07]"
                  : "border-theme hover:border-amber-400/30"
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-bold text-main">{cfg.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                    cfg.currency === "ARS"
                      ? "bg-sky-500/15 text-sky-400"
                      : "bg-emerald-500/15 text-emerald-400"
                  }`}
                >
                  {cfg.currency}
                </span>
              </div>
              <span className="mt-1 text-[11px] text-muted">{cfg.sub}</span>
            </button>
          );
        })}
      </div>

      {/* Configuration Controls */}
      <section className="surface-card rounded-2xl p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
          {/* Capital Input + Quick Presets */}
          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-[11px] font-semibold text-muted">
              Liquidez Inicial ({activeModeCfg.currency})
            </label>
            <input
              type="number"
              min={100}
              step={activeModeCfg.currency === "ARS" ? 500_000 : 500}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value) || 0))}
              className="surface-input w-full rounded-xl px-3 py-2 font-mono text-sm font-bold text-main"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activeModeCfg.presets.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setInitialCapital(p.value)}
                  className={`rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold transition ${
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

          {/* Tranche Size */}
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-muted">
              Capital por oportunidad
            </label>
            <div className="surface-subtle grid grid-cols-4 gap-1 rounded-xl p-1">
              {[10, 15, 20, 25].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTranchePct(pct)}
                  className={`rounded-lg py-1.5 font-mono text-[11px] font-bold transition ${
                    tranchePct === pct ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <div className="mt-1.5 text-[10px] text-muted">
              ≈ {formatMoney(initialCapital * (tranchePct / 100), activeModeCfg.currency, true)} por señal
            </div>
          </div>

          {/* Opportunity Selectivity */}
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-muted">
              Filtro de Oportunidad
            </label>
            <select
              value={minOpportunityScore}
              onChange={(e) => setMinOpportunityScore(Number(e.target.value))}
              className="surface-input w-full rounded-xl px-3 py-2 text-xs font-semibold"
            >
              <option value={70}>Muy Exigente (Solo grandes caídas ≥70)</option>
              <option value={62}>Balanceado (Descuentos macro ≥62)</option>
              <option value={54}>Oportunista (Más retrocesos ≥54)</option>
            </select>
            <div className="mt-1.5 text-[10px] text-muted">
              Grandes oportunidades asignan 1.25×
            </div>
          </div>

          {/* Max Tranches per Asset (DCA) */}
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-muted">
              Compras máx. / activo
            </label>
            <div className="surface-subtle grid grid-cols-3 gap-1 rounded-xl p-1">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMaxTranchesPerAsset(n)}
                  className={`rounded-lg py-1.5 font-mono text-xs font-bold transition ${
                    maxTranchesPerAsset === n ? "btn-primary" : "text-muted hover:text-main"
                  }`}
                >
                  {n}×
                </button>
              ))}
            </div>
            <div className="mt-1.5 text-[10px] text-muted">
              Comisión compra: {feeBuyPct}%
            </div>
          </div>

          {/* Run Button */}
          <div className="flex flex-col justify-end">
            <button
              type="button"
              onClick={() => void runSimulation()}
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-amber-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {loading ? "Escaneando..." : "Simular Cartera"}
            </button>
          </div>
        </div>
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
            Escaneando 2 años de velas diarias para detectar oportunidades reales...
          </p>
          <p className="mt-1 text-xs text-muted">
            Simulando compra escalonada en caídas y mantenimiento (Buy &amp; Hold) en 30d, 2m, 3m, 6m y 1 año.
          </p>
        </div>
      ) : data && activePeriod ? (
        <>
          {/* ALL-PERIODS COMPARISON STRIP */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-main">
                Retorno por Período — Tocá un horizonte para inspeccionar las compras
              </h2>
              <span className="text-[11px] text-muted">
                Partiendo 100% en efectivo con{" "}
                <b className="font-mono text-body">
                  {formatMoney(data.initialCapital, currency)} {currency}
                </b>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {data.periods.map((p) => {
                const isSelected = p.key === activePeriod.key;
                const isPos = p.netProfit >= 0;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setSelectedPeriod(p.key)}
                    className={`surface-card flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-amber-400 bg-amber-400/[0.08] shadow-sm"
                        : "border-theme hover:border-amber-400/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-main">
                        {p.label}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          isPos
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-rose-500/15 text-rose-400"
                        }`}
                      >
                        {p.netReturnPct >= 0 ? "+" : ""}
                        {p.netReturnPct}%
                      </span>
                    </div>

                    <div className="mt-3 font-mono tabular-nums">
                      <div className="text-lg font-bold text-main">
                        {formatMoney(p.finalValue, currency, true)}
                        <span className="ml-1 text-[10px] font-normal text-muted">{currency}</span>
                      </div>
                      <div
                        className={`text-xs font-semibold ${
                          isPos ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {p.netProfit >= 0 ? "+" : ""}
                        {formatMoney(p.netProfit, currency, true)}
                      </div>
                    </div>

                    <div className="mt-3 space-y-1 border-t border-theme-soft pt-2 font-mono text-[10px] text-muted">
                      <div className="flex items-center justify-between">
                        <span>{p.opportunitiesCaptured} compras</span>
                        <span>
                          Acierto: <b className="text-body">{p.winRate.toFixed(0)}%</b>
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Invertido: {p.investedPct}%</span>
                        <span>Cash: {Math.max(0, Math.round(100 - p.investedPct))}%</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* FOCUSED PERIOD KPI ROW */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            <div className="surface-card rounded-2xl p-4">
              <div className="text-[11px] font-medium text-muted">
                Valor Hoy ({activePeriod.label})
              </div>
              <div
                className={`mt-2 font-mono text-xl font-bold tabular-nums ${
                  activePeriod.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {formatMoney(activePeriod.finalValue, currency, true)}{" "}
                <span className="text-xs font-normal text-muted">{currency}</span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted">
                {activePeriod.netReturnPct >= 0 ? "+" : ""}
                {activePeriod.netReturnPct}% ({activePeriod.netProfit >= 0 ? "+" : ""}
                {formatMoney(activePeriod.netProfit, currency, true)})
              </div>
              {currency === "ARS" && cclRate > 0 && (
                <div className="mt-0.5 font-mono text-[10px] text-sky-400">
                  ≈ {formatMoney(activePeriod.finalValue / cclRate, "USD")} USD CCL
                </div>
              )}
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                <span>Invertido vs Liquidez</span>
                <PiggyBank className="h-3.5 w-3.5 text-amber-400" />
              </div>
              <div className="mt-2 font-mono text-sm font-bold tabular-nums text-main">
                {formatMoney(activePeriod.investedCapital, currency, true)}{" "}
                <span className="text-[10px] font-normal text-amber-400">
                  ({activePeriod.investedPct}%)
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-muted">
                Cash libre: {formatMoney(activePeriod.cashRemaining, currency, true)}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-amber-400"
                  style={{ width: `${Math.min(100, activePeriod.investedPct)}%` }}
                />
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="text-[11px] font-medium text-muted">ROI sobre lo Invertido</div>
              <div
                className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                  activePeriod.roiOnInvestedPct >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {activePeriod.roiOnInvestedPct >= 0 ? "+" : ""}
                {activePeriod.roiOnInvestedPct}%
              </div>
              <div className="mt-1 text-[10px] text-muted">
                Rendimiento puro del capital desplegado
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                <span>Ganancias vs Pérdidas</span>
                <Coins className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-2 font-mono text-sm font-bold tabular-nums text-emerald-400">
                +{formatMoney(activePeriod.grossGains, currency, true)}
              </div>
              <div className="font-mono text-sm font-bold tabular-nums text-rose-400">
                -{formatMoney(activePeriod.grossLosses, currency, true)}
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted">
                Comisiones: -{formatMoney(activePeriod.feesPaid, currency, true)}
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                <span>Oportunidades en Verde</span>
                <Award className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-400">
                {activePeriod.winRate.toFixed(1)}%
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted">
                <span className="text-emerald-400">{activePeriod.winners} ganan</span> ·{" "}
                <span className="text-rose-400">{activePeriod.losers} bajan</span>
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-muted">
                <span>Max Drawdown</span>
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-400">
                -{activePeriod.maxDrawdownPct.toFixed(2)}%
              </div>
              <div className="mt-1 font-mono text-[10px] text-muted">
                {activePeriod.bestPick ? (
                  <>
                    Top:{" "}
                    <b className="text-emerald-400">
                      {activePeriod.bestPick.symbol} +{activePeriod.bestPick.pnlPct}%
                    </b>
                  </>
                ) : (
                  "Sin compras en ventana"
                )}
              </div>
            </div>
          </div>

          {/* DAILY MARK-TO-MARKET EQUITY CURVE */}
          <section className="surface-card overflow-hidden rounded-2xl p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-main">
                  Evolución Diaria de tu Cartera — {activePeriod.label} ({activeModeCfg.label})
                </h2>
                <p className="text-[11px] text-muted">
                  Tu capital se mantiene plano en efectivo hasta que surgen oportunidades macro reales, y luego evoluciona día a día con tus posiciones mantenidas.
                </p>
              </div>
            </div>
            <div ref={chartRef} className="w-full" />
          </section>

          {/* ASSET BREAKDOWN + CAPTURED OPPORTUNITIES TIMELINE */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Composición de Cartera Actual */}
            <section className="surface-card overflow-hidden rounded-2xl lg:col-span-5">
              <div className="border-b border-theme px-5 py-3.5">
                <h2 className="text-sm font-bold text-main">
                  Composición Actual ({activePeriod.assetBreakdown.length} activos + Liquidez)
                </h2>
                <p className="text-[11px] text-muted">
                  Precio promedio de compra vs precio de hoy y ganancia acumulada sin vender.
                </p>
              </div>

              {activePeriod.assetBreakdown.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-muted">
                  En los últimos {activePeriod.label} el mercado no ofreció caídas suficientemente profundas para comprar con este filtro. Tu capital quedó 100% protegido en efectivo.
                </div>
              ) : (
                <div className="max-h-[480px] divide-y divide-zinc-800/50 overflow-y-auto">
                  {activePeriod.assetBreakdown.map((a) => {
                    const pos = a.pnlAmount >= 0;
                    return (
                      <div
                        key={a.symbol}
                        className="flex items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-zinc-800/30"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/markets?symbol=${encodeURIComponent(a.symbol)}`}
                              className="font-mono text-xs font-bold text-main hover:text-amber-400"
                            >
                              {a.symbol}
                            </Link>
                            <span className="surface-subtle rounded-full px-2 py-0.5 font-mono text-[9px] font-bold text-muted">
                              {a.weightPct}% cartera
                            </span>
                            {a.buys > 1 && (
                              <span className="font-mono text-[9px] text-amber-400">
                                {a.buys} compras
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-muted">
                            Prom. {formatMoney(a.avgBuyPriceDisplay, currency)} → Hoy{" "}
                            <b className="text-body">{formatMoney(a.currentPriceDisplay, currency)}</b>
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={`text-xs font-bold ${
                              pos ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {pos ? "+" : ""}
                            {formatMoney(a.pnlAmount, currency, true)} ({pos ? "+" : ""}
                            {a.pnlPct}%)
                          </div>
                          <div className="text-[10px] text-muted">
                            Vale {formatMoney(a.currentValue, currency, true)}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Remaining Cash row */}
                  {activePeriod.cashRemaining > 0 && (
                    <div className="flex items-center justify-between gap-3 bg-zinc-900/30 px-5 py-3">
                      <div>
                        <div className="font-mono text-xs font-bold text-amber-400">
                          LIQUIDEZ ({currency})
                        </div>
                        <div className="text-[10px] text-muted">
                          Disponible esperando próximas oportunidades
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs font-bold tabular-nums text-main">
                        {formatMoney(activePeriod.cashRemaining, currency, true)}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Opportunities Timeline (Cards with exact thesis!) */}
            <section className="surface-card overflow-hidden rounded-2xl lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-theme px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-bold text-main">
                    Oportunidades Captadas y Mantenidas ({activePeriod.lots.length})
                  </h2>
                  <p className="text-[11px] text-muted">
                    Cada alerta macro real ejecutada a medida que surgió — mantenida hasta hoy sin techo artificial.
                  </p>
                </div>
                {activePeriod.opportunitiesSkippedNoCash > 0 && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-400">
                    +{activePeriod.opportunitiesSkippedNoCash} sin liquidez restante
                  </span>
                )}
              </div>

              {activePeriod.lots.length === 0 ? (
                <div className="px-5 py-12 text-center text-xs text-muted">
                  No aparecieron oportunidades con Score &ge; {minOpportunityScore} en los últimos{" "}
                  <b>{activePeriod.label}</b>. Probá seleccionar <b>6 Meses</b> o <b>1 Año</b>, o cambiar el filtro a <b>Oportunista (&ge;54)</b>.
                </div>
              ) : (
                <div className="max-h-[480px] divide-y divide-zinc-800/50 overflow-y-auto">
                  {activePeriod.lots.map((lot) => {
                    const pos = lot.pnlAmount >= 0;
                    const isBig = lot.tier === "GRAN OPORTUNIDAD";
                    return (
                      <div key={lot.id} className="space-y-2 px-5 py-4 hover:bg-zinc-800/20">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                  isBig
                                    ? "bg-amber-400/20 text-amber-300"
                                    : "bg-emerald-500/15 text-emerald-400"
                                }`}
                              >
                                <Sparkles className="h-3 w-3" />
                                {lot.tier} ({lot.score}/100)
                              </span>
                              <Link
                                href={`/markets?symbol=${encodeURIComponent(lot.symbol)}`}
                                className="font-mono text-sm font-bold text-main hover:text-amber-400"
                              >
                                {lot.symbol}
                              </Link>
                              <span className="font-mono text-[10px] text-muted">
                                {new Date(lot.buyTime * 1000).toLocaleDateString("es-AR", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                              <span className="text-muted">
                                Compra:{" "}
                                <b className="text-main">
                                  {formatMoney(lot.buyPriceDisplay, currency)}
                                </b>
                              </span>
                              <span className="text-muted">→</span>
                              <span className="text-muted">
                                Hoy:{" "}
                                <b className={pos ? "text-emerald-400" : "text-rose-400"}>
                                  {formatMoney(lot.currentPriceDisplay, currency)}
                                </b>
                              </span>
                              <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-muted">
                                Caída al comprar: {lot.drawdownAtBuyPct}%
                              </span>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums">
                            <div
                              className={`inline-flex items-center gap-1 text-sm font-bold ${
                                pos ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {pos ? (
                                <TrendingUp className="h-3.5 w-3.5" />
                              ) : (
                                <TrendingDown className="h-3.5 w-3.5" />
                              )}
                              {pos ? "+" : ""}
                              {lot.pnlPct}%
                            </div>
                            <div
                              className={`text-xs font-semibold ${
                                pos ? "text-emerald-400" : "text-rose-400"
                              }`}
                            >
                              {pos ? "+" : ""}
                              {formatMoney(lot.pnlAmount, currency, true)}
                            </div>
                            <div className="text-[10px] text-muted">
                              Invertido {formatMoney(lot.investedAmount, currency, true)} →{" "}
                              {formatMoney(lot.currentValue, currency, true)}
                            </div>
                          </div>
                        </div>

                        <p className="text-[11px] leading-relaxed text-body">
                          {lot.thesis}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex flex-wrap gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                              {pos ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <XCircle className="h-3 w-3 text-rose-400" />
                              )}
                              Mantenida en cartera (sin venta temprana)
                            </span>
                            <span className="surface-subtle rounded-full px-2 py-0.5 text-[10px] text-muted">
                              {lot.valuationLabel}
                            </span>
                          </div>
                          <Link
                            href={`/markets?symbol=${encodeURIComponent(lot.symbol)}`}
                            className="text-[11px] font-bold text-amber-400 hover:underline"
                          >
                            Ver gráfico →
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Methodology Transparency Box */}
          <div className="surface-subtle flex items-start gap-2.5 rounded-2xl border border-theme-soft px-4 py-3 text-[11px] text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="leading-relaxed">
              <b className="text-body">Cartera de Acumulación por Oportunidades (cero trading corto):</b> el simulador arranca{" "}
              <b className="text-body">100% en liquidez</b> y analiza día a día velas diarias de 2 años sin <i>look-ahead bias</i>. Solo compra cuando un activo cae a zona de descuento real (caída relevante desde máximos de 52 semanas, soporte macro diario, RSI enfriado o EMA 200 diaria), y{" "}
              <b className="text-body">mantiene la posición abierta hasta hoy</b> para capturar todo el potencial alcista.{" "}
              {currency === "ARS" && (
                <>
                  En <b className="text-body">CEDEARs (ARS)</b> se descuentan comisiones del {data.feeBuyPct}% y los precios se expresan en Pesos al{" "}
                  <b className="text-body">Dólar CCL actual (${cclRate.toLocaleString("es-AR")})</b> para medir crecimiento real del capital en moneda dura.
                </>
              )}
            </p>
          </div>
        </>
      ) : null}
    </div>
  );
}
