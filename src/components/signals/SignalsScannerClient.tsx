"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Bell,
  CheckCircle2,
  Loader2,
  Radar,
  RefreshCw,
  Sliders,
  Sparkles,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react";
import { BybitFollowModal, FollowableSignal } from "@/components/bybit/BybitFollowModal";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPrice, formatTimeAgo } from "@/lib/format";
import { RadarEntry, ScanResult } from "@/lib/engine/scanner";
import { MarketType, Timeframe } from "@/lib/types";

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

interface EmittedSignalDTO {
  id: string;
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  type: "COMPRA" | "LONG" | "SHORT";
  status: "ACTIVE" | "WON" | "LOST" | "CANCELLED";
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  currency: "USDT" | "USD" | "ARS";
  reasons: string[];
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

  const [timeframe, setTimeframe] = useState<Timeframe>("15m");
  const [market, setMarket] = useState<"ALL" | MarketType>("ALL");
  const [alertsTfFilter, setAlertsTfFilter] = useState<"ALL" | Timeframe>("ALL");
  const [alertsMarketFilter, setAlertsMarketFilter] = useState<"ALL" | MarketType>("ALL");
  const [bybitConnected, setBybitConnected] = useState<boolean>(false);
  const [bybitTestnet, setBybitTestnet] = useState<boolean>(false);
  const [minScore, setMinScore] = useState<number>(65);
  const [radar, setRadar] = useState<RadarEntry[]>([]);
  const [emittedSignals, setEmittedSignals] = useState<EmittedSignalDTO[]>([]);
  const [bybitOrders, setBybitOrders] = useState<BybitOrderDTO[]>([]);
  const [selectedToFollow, setSelectedToFollow] = useState<FollowableSignal | null>(null);

  const [loading, setLoading] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  const loadEmittedAndOrders = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ status: "ACTIVE", limit: "60" });
      if (alertsTfFilter !== "ALL") qs.set("timeframe", alertsTfFilter);
      if (alertsMarketFilter !== "ALL") qs.set("market", alertsMarketFilter);

      const [sigRes, ordRes] = await Promise.all([
        fetch(`/api/signals?${qs.toString()}`, { cache: "no-store" }),
        fetch("/api/bybit/order", { cache: "no-store" }),
      ]);
      if (sigRes.ok) {
        const sJson = await sigRes.json();
        setEmittedSignals((sJson?.signals ?? []) as EmittedSignalDTO[]);
      }
      if (ordRes.ok) {
        const oJson = await ordRes.json();
        setBybitOrders((oJson?.orders ?? []) as BybitOrderDTO[]);
      }
    } catch {
      // Non-fatal
    }
  }, [alertsTfFilter, alertsMarketFilter]);

  useEffect(() => {
    void loadEmittedAndOrders();
  }, [loadEmittedAndOrders, lastEventSeq]);

  // Load saved default minScore & Bybit connection status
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

  const runScan = useCallback(
    async (persistSignals: boolean) => {
      setLoading(true);
      setSummary(null);
      try {
        const res = await fetch("/api/engine/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timeframes: [timeframe],
            market,
            minScoreOverride: minScore,
            persistSignals,
          }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) {
          setSummary(data.error || "Error ejecutando escaneo");
          return;
        }
        setRadar(data.radar);
        setSummary(
          persistSignals
            ? `Escaneo completado (${data.scannedCount} activos en ${timeframe}): ${data.createdSignals.length} señal(es) nueva(s) registrada(s).`
            : `Radar actualizado (${data.scannedCount} activos evaluados en ${timeframe}, sin emitir señales).`,
        );
        if (persistSignals) {
          await loadEmittedAndOrders();
        }
      } finally {
        setLoading(false);
      }
    },
    [timeframe, market, minScore, loadEmittedAndOrders],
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
          <h1 className="text-xl font-bold tracking-tight text-white">
            Radar de Señales &amp; Ejecución Bybit
          </h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Elegí solo las alertas que querés seguir, seleccioná palanca y margen (ej. x25 con $0.30 o x10 con $1) y ejecutá directo en tu cuenta de Bybit.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/settings"
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
              bybitConnected
                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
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
            className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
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

      {/* Dedicated Section: Emitted Active Alerts — Pick Which Ones to Follow on Bybit */}
      <section className="surface-card rounded-2xl p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Alertas Activas Listas para Seguir ({emittedSignals.length})
              </h2>
              <p className="text-[11px] text-zinc-400">
                Filtrá por temporalidad o mercado y hacé clic en la alerta Crypto que quieras operar en Bybit.
              </p>
            </div>
          </div>

          {/* Timeframe & Market Filters for Active Alerts */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-[#0A0A0D] p-1">
              {(["ALL", ...TIMEFRAMES] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setAlertsTfFilter(tf)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                    alertsTfFilter === tf
                      ? "bg-amber-400 text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {tf === "ALL" ? "Todas" : tf}
                </button>
              ))}
            </div>

            <select
              value={alertsMarketFilter}
              onChange={(e) => setAlertsMarketFilter(e.target.value as "ALL" | MarketType)}
              className="rounded-full border border-zinc-800 bg-[#0A0A0D] px-3 py-1.5 text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
            >
              <option value="ALL">Mercado: Todos</option>
              <option value="CRYPTO">Crypto</option>
              <option value="USA">Acciones USA</option>
              <option value="CEDEAR">CEDEARs</option>
            </select>
          </div>
        </div>

        {emittedSignals.length === 0 ? (
          <div className="rounded-xl border border-zinc-800 bg-[#0A0A0D] px-4 py-8 text-center text-xs text-zinc-400">
            No hay alertas activas en este momento. Hacé clic en{" "}
            <b className="text-emerald-400">Escanear y Emitir Señales</b> abajo para buscar oportunidades ahora.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {emittedSignals.map((sig) => {
              const isShort = sig.type === "SHORT";
              const isCrypto = sig.market === "CRYPTO";
              return (
                <div
                  key={sig.id}
                  onClick={() => {
                    if (isCrypto) setSelectedToFollow(sig);
                  }}
                  className={`group flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#0A0A0D] p-4 transition ${
                    isCrypto
                      ? "cursor-pointer hover:border-amber-400/50 hover:bg-zinc-900/90"
                      : "hover:border-zinc-700"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-white">
                          {sig.market === "CEDEAR"
                            ? sig.symbol.replace(".CEDEAR", "")
                            : sig.symbol}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isShort
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-emerald-500/20 text-emerald-300"
                          }`}
                        >
                          {sig.type}
                        </span>
                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                          {sig.timeframe}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {formatTimeAgo(sig.createdAt)}
                      </span>
                    </div>

                    {/* Confidence Pill & Bar */}
                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <span className="text-[11px] font-medium text-zinc-400">
                        Confianza de la señal
                      </span>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full rounded-full ${
                              sig.score >= 80
                                ? "bg-emerald-400"
                                : sig.score >= 65
                                  ? "bg-amber-400"
                                  : "bg-zinc-500"
                            }`}
                            style={{ width: `${Math.min(100, sig.score)}%` }}
                          />
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                            sig.score >= 80
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {sig.score}/100
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-zinc-950/80 p-2.5 font-mono text-[11px] tabular-nums">
                      <div>
                        <div className="font-sans text-[10px] text-zinc-500">Entrada</div>
                        <div className="font-bold text-zinc-100">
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
                      <p className="mt-2.5 line-clamp-2 text-[11px] text-zinc-400">
                        {sig.reasons.slice(0, 2).join(" · ")}
                      </p>
                    )}
                  </div>

                  <div className="mt-3.5 flex items-center justify-between border-t border-zinc-800/80 pt-3">
                    <Link
                      href={`/markets?symbol=${encodeURIComponent(sig.symbol)}&timeframe=${encodeURIComponent(sig.timeframe)}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-amber-300"
                    >
                      <BarChart3 className="h-3.5 w-3.5" /> Ver gráfico
                    </Link>

                    {isCrypto ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedToFollow(sig);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300"
                      >
                        <Zap className="h-3.5 w-3.5" />
                        Seguir en Bybit
                      </button>
                    ) : (
                      <span className="rounded-full bg-zinc-800 px-2.5 py-1 text-[10px] font-semibold text-zinc-400">
                        {sig.market === "CEDEAR" ? "CEDEAR (BYMA)" : "Acción USA"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Scanner Controls */}
      <section className="surface-card flex flex-wrap items-end justify-between gap-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-zinc-400">
              Temporalidad
            </label>
            <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-[#0A0A0D] p-1">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-full px-3.5 py-1 font-mono text-xs font-bold transition ${
                    timeframe === tf
                      ? "bg-amber-400 text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-zinc-400">
              Mercado
            </label>
            <select
              value={market}
              onChange={(e) => setMarket(e.target.value as "ALL" | MarketType)}
              className="rounded-xl border border-zinc-800 bg-[#0A0A0D] px-3 py-2 text-xs text-zinc-200 focus:border-amber-400 focus:outline-none"
            >
              <option value="ALL">Todos los mercados</option>
              <option value="CRYPTO">Crypto (Binance / Bybit)</option>
              <option value="USA">Acciones USA</option>
              <option value="CEDEAR">CEDEARs (Argentina)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
              <Sliders className="h-3 w-3" />
              Confianza mínima: <span className="font-mono font-bold text-amber-300">{minScore} pts</span>
            </label>
            <input
              type="range"
              min={45}
              max={90}
              step={5}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-36 accent-amber-400"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void runScan(false)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-[#0A0A0D] px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5 text-amber-400" />}
            Solo Radar
          </button>
          <button
            onClick={() => void runScan(true)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Escanear y Emitir Señales
          </button>
        </div>
      </section>

      {summary && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          {summary}
        </div>
      )}

      {/* Radar Results Table */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3.5">
          <h2 className="text-sm font-bold text-white">
            Ranking de Confluencia en Vivo ({radar.length} activos)
          </h2>
          <span className="text-xs text-zinc-400">
            Ordenado de mayor a menor probabilidad técnica
          </span>
        </div>

        {radar.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Radar className="h-6 w-6 text-amber-400" />
            <p className="mt-2 text-sm font-medium text-zinc-200">
              Ejecutá un escaneo para ver el ranking en vivo
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800/80 bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Activo</th>
                  <th className="px-3 py-2.5">Sesgo / Tipo</th>
                  <th className="px-3 py-2.5">Confluencia</th>
                  <th className="px-3 py-2.5 text-right">RSI 14</th>
                  <th className="px-3 py-2.5 text-right">Entrada</th>
                  <th className="px-3 py-2.5 text-right">Stop Loss</th>
                  <th className="px-3 py-2.5 text-right">Take Profit</th>
                  <th className="px-4 py-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {radar.map((item) => {
                  const isShort = item.signalType === "SHORT";
                  return (
                    <tr
                      key={`${item.assetId}-${item.timeframe}`}
                      className={`transition hover:bg-zinc-800/30 ${
                        item.triggered ? "bg-amber-500/[0.04]" : ""
                      }`}
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/markets?symbol=${encodeURIComponent(item.symbol)}&timeframe=${encodeURIComponent(item.timeframe)}`}
                          className="group flex items-center gap-1.5 font-mono font-bold text-zinc-100 hover:text-amber-300"
                        >
                          <BarChart3 className="h-3.5 w-3.5 text-zinc-500 group-hover:text-amber-400" />
                          <span>
                            {item.market === "CEDEAR"
                              ? item.symbol.replace(".CEDEAR", "")
                              : item.symbol}
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-3 font-mono">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isShort
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-emerald-500/15 text-emerald-400"
                          }`}
                        >
                          {item.signalType}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-7 font-bold tabular-nums ${
                              item.triggered
                                ? "text-emerald-400"
                                : item.score >= 50
                                  ? "text-amber-300"
                                  : "text-zinc-400"
                            }`}
                          >
                            {item.score}
                          </span>
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className={`h-full rounded-full ${
                                item.triggered
                                  ? "bg-emerald-400"
                                  : item.score >= 50
                                    ? "bg-amber-400"
                                    : "bg-zinc-600"
                              }`}
                              style={{ width: `${item.score}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-300">
                        {item.rsi14 !== null ? item.rsi14.toFixed(1) : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-zinc-100">
                        {formatPrice(item.entryPrice, item.currency)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-rose-400">
                        {formatPrice(item.stopLoss, item.currency)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-400">
                        {formatPrice(item.takeProfit, item.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {item.market === "CRYPTO" ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedToFollow({
                                symbol: item.symbol,
                                market: item.market,
                                timeframe: item.timeframe,
                                type: item.signalType,
                                score: item.score,
                                entryPrice: item.entryPrice,
                                stopLoss: item.stopLoss,
                                takeProfit: item.takeProfit,
                                riskRewardRatio: item.riskRewardRatio,
                                currency: item.currency,
                                reasons: item.reasons,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-3 py-1 text-[11px] font-bold text-amber-300 ring-1 ring-amber-400/35 hover:bg-amber-400 hover:text-zinc-950"
                          >
                            <Zap className="h-3 w-3" /> Bybit
                          </button>
                        ) : (
                          <span className="text-[11px] text-zinc-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Bybit Executed Orders Log */}
      {bybitOrders.length > 0 && (
        <section className="surface-card overflow-hidden rounded-2xl">
          <div className="border-b border-zinc-800/80 px-5 py-3.5">
            <h2 className="text-sm font-bold text-white">
              Últimas Órdenes Enviadas a Bybit ({bybitOrders.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead className="border-b border-zinc-800/80 bg-[#101013] text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Par</th>
                  <th className="px-3 py-2.5">Dirección</th>
                  <th className="px-3 py-2.5 text-right">Margen / Palanca</th>
                  <th className="px-3 py-2.5 text-right">Posición</th>
                  <th className="px-3 py-2.5 text-right">TP / SL</th>
                  <th className="px-4 py-2.5 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {bybitOrders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="px-4 py-2.5 text-[11px] text-zinc-400">
                      {formatTimeAgo(ord.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-white">
                      {ord.symbol}{" "}
                      <span className="text-[10px] font-normal text-zinc-500">
                        {ord.testnet ? "(Demo)" : "(Real)"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ord.side === "Sell"
                            ? "bg-rose-500/15 text-rose-400"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {ord.side === "Sell" ? "SHORT" : "LONG"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-amber-300">
                      ${ord.marginUsd.toFixed(2)} · x{ord.leverage}
                    </td>
                    <td className="px-3 py-2.5 text-right text-zinc-200">
                      ${ord.notionalUsd.toFixed(2)} ({ord.qty})
                    </td>
                    <td className="px-3 py-2.5 text-right text-[11px]">
                      <span className="text-emerald-400">
                        {ord.takeProfit ? `$${ord.takeProfit}` : "—"}
                      </span>{" "}
                      /{" "}
                      <span className="text-rose-400">
                        {ord.stopLoss ? `$${ord.stopLoss}` : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {ord.status === "SIMULATED" ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Simulada (Demo)
                        </span>
                      ) : ord.status === "SUBMITTED" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Enviada
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-rose-400"
                          title={ord.error || ""}
                        >
                          <XCircle className="h-3.5 w-3.5" /> Error
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <BybitFollowModal
        signal={selectedToFollow}
        onClose={() => setSelectedToFollow(null)}
        onExecuted={() => void loadEmittedAndOrders()}
      />
    </div>
  );
}
