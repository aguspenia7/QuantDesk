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
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useAppTheme } from "@/components/providers/ThemeProvider";
import { BacktestResult } from "@/lib/quant/backtest";

const BT_TIMEFRAMES = ["15m", "1h", "4h", "1d"] as const;

export function BacktestClient() {
  const searchParams = useSearchParams();
  const { assets } = useMarketData();
  const { chartColors, isDark } = useAppTheme();

  const initialSym = searchParams.get("symbol")?.toUpperCase() || "BTCUSDT";
  const rawTf = searchParams.get("timeframe") || "1h";
  const initialTf = BT_TIMEFRAMES.includes(rawTf as (typeof BT_TIMEFRAMES)[number])
    ? (rawTf as (typeof BT_TIMEFRAMES)[number])
    : "1h";

  const [symbol, setSymbol] = useState(initialSym);
  const [timeframe, setTimeframe] = useState<(typeof BT_TIMEFRAMES)[number]>(initialTf);
  const [initialCapital, setInitialCapital] = useState(1000);
  const [riskPerTradePct, setRiskPerTradePct] = useState(2);
  const [minScore, setMinScore] = useState(80);
  const [defaultRiskReward, setDefaultRiskReward] = useState(1.8);
  const [enableInvalidation, setEnableInvalidation] = useState(true);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const runSimulation = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/quant/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          timeframe,
          initialCapital,
          riskPerTradePct,
          minScore,
          defaultRiskReward,
          enableInvalidation,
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
  }, [symbol, timeframe, initialCapital, riskPerTradePct, minScore, defaultRiskReward, enableInvalidation]);

  // Auto-run initial simulation on load for immediate visual feedback
  useEffect(() => {
    void runSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render interactive TradingView Lightweight Area Chart for Equity Curve
  useEffect(() => {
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
  }, [result, chartColors, isDark, timeframe]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
            <FlaskConical className="h-5 w-5 text-amber-400" />
            Simulador de Backtesting Walk-Forward (SMC)
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Probá el motor cuantitativo barra por barra sobre datos históricos reales (sin sesgo de futuro) antes de operar capital real.
          </p>
        </div>

        <Link
          href={`/markets?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`}
          className="surface-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-main hover:border-amber-500/40"
        >
          <BarChart3 className="h-3.5 w-3.5 text-amber-400" />
          Ver gráfico de {symbol}
        </Link>
      </div>

      {/* Controls Card */}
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
                onChange={(e) => setMinScore(Number(e.target.value) || 80)}
                className="surface-input w-full rounded-xl px-2.5 py-2 font-mono text-xs"
                title="Confianza mínima (60-95)"
              />
              <input
                type="number"
                step="0.1"
                min={1.2}
                max={4}
                value={defaultRiskReward}
                onChange={(e) => setDefaultRiskReward(Number(e.target.value) || 1.8)}
                className="surface-input w-full rounded-xl px-2.5 py-2 font-mono text-xs"
                title="Ratio Riesgo/Beneficio"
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
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-400">
          {error}
        </div>
      )}

      {result && (
        <>
          {/* KPIs */}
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
                Positivas totales: {result.overallPositiveRate.toFixed(1)}%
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

          {/* Equity Curve Chart */}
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

          {/* Simulated Trades Table */}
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
  );
}
