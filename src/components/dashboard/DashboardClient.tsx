"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  Send,
  Target,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { BybitFollowModal, FollowableSignal } from "@/components/bybit/BybitFollowModal";
import { LiveMarketTable } from "@/components/markets/LiveMarketTable";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPercent, formatPrice } from "@/lib/format";

export interface SignalRecord {
  id: string;
  assetId: string;
  symbol: string;
  market: "CRYPTO" | "STOCK_FUTURES" | "USA" | "CEDEAR";
  timeframe: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
  status: "ACTIVE" | "WON" | "LOST" | "CANCELLED" | "INVALIDATED";
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  exitPrice: number | null;
  pnlPercent: number | null;
  currency: "USDT" | "USD" | "ARS";
  reasons: string[];
  notifiedTelegram: boolean;
  createdAt: string;
  closedAt: string | null;
}

interface SignalsApiResponse {
  kpis: {
    total: number;
    active: number;
    won: number;
    lost: number;
    cancelled: number;
    winRate: number;
    avgPnlPercent: number;
    profitFactor: number;
    byMarket: Record<
      string,
      { total: number; active: number; won: number; lost: number; winRate: number }
    >;
  };
  scheduler: {
    started: boolean;
    isScanning: boolean;
    isTracking: boolean;
    lastScanAt: string | null;
    lastTrackAt: string | null;
  };
  signals: SignalRecord[];
}

export function DashboardClient() {
  const { assets } = useMarketData();
  const { lastEventSeq } = useNotifications();

  const [data, setData] = useState<SignalsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Filters
  const [marketFilter, setMarketFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [tfFilter, setTfFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [followSignal, setFollowSignal] = useState<FollowableSignal | null>(null);

  const livePriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of assets) {
      if (a.price !== null) map.set(a.symbol, a.price);
    }
    return map;
  }, [assets]);

  const fetchSignals = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (marketFilter !== "ALL") qs.set("market", marketFilter);
      if (typeFilter !== "ALL") qs.set("type", typeFilter);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (tfFilter !== "ALL") qs.set("timeframe", tfFilter);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/signals?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as SignalsApiResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [marketFilter, typeFilter, statusFilter, tfFilter, search]);

  useEffect(() => {
    void fetchSignals();
  }, [fetchSignals, lastEventSeq]);

  // Periodic refresh every 30s
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchSignals();
    }, 30_000);
    return () => clearInterval(timer);
  }, [fetchSignals]);

  const handleRunScan = async () => {
    setScanning(true);
    setActionBanner(null);
    try {
      const res = await fetch("/api/engine/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ persistSignals: true }),
      });
      const json = await res.json();
      if (res.ok) {
        setActionBanner(
          `Escaneo completado: ${json.scannedCount} pares evaluados · ${json.createdSignals.length} señal(es) nueva(s) emitida(s).`,
        );
        await fetchSignals();
      }
    } finally {
      setScanning(false);
    }
  };

  const handleRunTrack = async () => {
    setTracking(true);
    setActionBanner(null);
    try {
      const res = await fetch("/api/engine/track", { method: "POST" });
      const json = await res.json();
      if (res.ok) {
        setActionBanner(
          `Seguimiento TP/SL ejecutado: ${json.checkedCount} señal(es) activa(s) verificada(s) · ${json.closedSignals.length} cerrada(s).`,
        );
        await fetchSignals();
      }
    } finally {
      setTracking(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: "CANCELLED" | "WON" | "LOST") => {
    await fetch(`/api/signals/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await fetchSignals();
  };

  const handleDeleteSignal = async (id: string) => {
    if (!confirm("¿Eliminar esta señal del historial?")) return;
    await fetch(`/api/signals/${id}`, { method: "DELETE" });
    await fetchSignals();
  };

  const kpis = data?.kpis;
  const resolved = (kpis?.won ?? 0) + (kpis?.lost ?? 0);

  return (
    <div className="space-y-6">
      {/* Header & Engine Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            Panel Principal y Rendimiento
          </h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Seguimiento automático de oportunidades detectadas, tasa de aciertos y cotizaciones en vivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleRunTrack}
            disabled={tracking}
            className="flex items-center gap-2 rounded-full border border-zinc-700/80 bg-zinc-900/80 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
          >
            {tracking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
            )}
            Evaluar TP / SL
          </button>
          <button
            onClick={handleRunScan}
            disabled={scanning}
            className="flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-emerald-400 px-4 py-2 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-60"
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Radar className="h-3.5 w-3.5" />
            )}
            {scanning ? "Buscando señales..." : "Buscar Nuevas Señales"}
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <span>{actionBanner}</span>
          <button
            onClick={() => setActionBanner(null)}
            className="font-semibold text-amber-300 hover:text-white"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Primary KPIs Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {/* Win Rate */}
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Tasa de Aciertos
            </span>
            <div className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400">
              <Award className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-emerald-400">
            {resolved > 0 ? `${(kpis?.winRate ?? 0).toFixed(1)}%` : "—"}
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-400 transition-all"
              style={{ width: `${resolved > 0 ? Math.min(100, kpis?.winRate ?? 0) : 0}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
            <span>
              {resolved > 0
                ? `${kpis?.won ?? 0} de ${resolved} cerradas`
                : "Esperando 1er cierre"}
            </span>
            <span className="font-mono">
              {resolved > 0 ? `PF ${kpis?.profitFactor ?? 0}` : "SMC v2"}
            </span>
          </div>
        </div>

        {/* Total Signals */}
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-zinc-400">Señales Emitidas</span>
            <div className="rounded-xl bg-amber-500/15 p-2 text-amber-400">
              <Target className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-white">
            {kpis?.total ?? 0}
          </div>
          <div className="mt-2.5 text-xs text-zinc-400">
            Resultado prom.:{" "}
            <span
              className={`font-mono font-semibold ${
                (kpis?.avgPnlPercent ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {formatPercent(kpis?.avgPnlPercent ?? 0)}
            </span>
          </div>
        </div>

        {/* Active Signals */}
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-zinc-400">En Curso (Activas)</span>
            <div className="rounded-xl bg-amber-500/15 p-2 text-amber-400">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-amber-300">
            {kpis?.active ?? 0}
          </div>
          <div className="mt-2.5 text-xs text-zinc-400">
            Siguiendo TP y SL en vivo
          </div>
        </div>

        {/* Won */}
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-zinc-400">Ganadas (TP)</span>
            <div className="rounded-xl bg-emerald-500/15 p-2 text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-emerald-400">
            {kpis?.won ?? 0}
          </div>
          <div className="mt-2.5 text-xs text-zinc-400">
            Objetivo alcanzado
          </div>
        </div>

        {/* Lost */}
        <div className="surface-card rounded-2xl p-5">
          <div className="flex items-start justify-between">
            <span className="text-xs font-medium text-zinc-400">Perdidas (SL)</span>
            <div className="rounded-xl bg-rose-500/15 p-2 text-rose-400">
              <XCircle className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 font-mono text-3xl font-bold tabular-nums text-rose-400">
            {kpis?.lost ?? 0}
          </div>
          <div className="mt-2.5 text-xs text-zinc-400">
            Stop Loss tocado
          </div>
        </div>
      </div>

      {/* Market Win-Rate Breakdown */}
      {kpis && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              { key: "CRYPTO", label: "Crypto Perps", badge: "text-violet-300 bg-violet-500/15" },
              { key: "STOCK_FUTURES", label: "Futuros Acciones", badge: "text-sky-400 bg-sky-500/15" },
              { key: "USA", label: "Acciones Reales", badge: "text-teal-300 bg-teal-500/15" },
              { key: "CEDEAR", label: "CEDEARs (ARS)", badge: "text-amber-300 bg-amber-500/15" },
            ] as const
          ).map((m) => {
            const stat = kpis.byMarket[m.key];
            const mResolved = (stat?.won ?? 0) + (stat?.lost ?? 0);
            return (
              <div
                key={m.key}
                className="surface-card flex items-center justify-between rounded-2xl px-5 py-4 text-xs"
              >
                <div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${m.badge}`}>
                    {m.label}
                  </span>
                  <div className="mt-2 text-xs text-zinc-400">
                    Total <b className="text-zinc-200">{stat?.total ?? 0}</b> · Activas{" "}
                    <b className="text-amber-300">{stat?.active ?? 0}</b> ·{" "}
                    <b className="text-emerald-400">{stat?.won ?? 0} ganadas</b> /{" "}
                    <b className="text-rose-400">{stat?.lost ?? 0} perdidas</b>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-zinc-400">Aciertos</div>
                  <div className="font-mono text-xl font-bold tabular-nums text-white">
                    {mResolved > 0 ? `${(stat?.winRate ?? 0).toFixed(1)}%` : "—"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Filterable Signals History Table */}
      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-4 py-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Historial de Señales ({data?.signals.length ?? 0})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ticker..."
                className="w-32 rounded-lg border border-zinc-800 bg-[#0A0A0D] py-1.5 pl-8 pr-2.5 font-mono text-xs uppercase text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={marketFilter}
              onChange={(e) => setMarketFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Mercado: Todos</option>
              <option value="CRYPTO">Crypto Perps</option>
              <option value="STOCK_FUTURES">Futuros de Acciones</option>
              <option value="USA">Acciones Reales USA</option>
              <option value="CEDEAR">CEDEARs</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Tipo: Todos</option>
              <option value="COMPRA">COMPRA</option>
              <option value="VENTA">VENTA</option>
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Estado: Todos</option>
              <option value="ACTIVE">Activas</option>
              <option value="WON">Ganadas (TP)</option>
              <option value="LOST">Perdidas (SL)</option>
              <option value="INVALIDATED">Invalidadas</option>
              <option value="CANCELLED">Canceladas</option>
            </select>

            <select
              value={tfFilter}
              onChange={(e) => setTfFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">TF: Todas</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
              <option value="1d">1d</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Fecha / Hora</th>
                <th className="px-3 py-2.5">Activo</th>
                <th className="px-3 py-2.5">Tipo / TF</th>
                <th className="px-3 py-2.5 text-center">Confianza</th>
                <th className="px-3 py-2.5 text-right">Entrada</th>
                <th className="px-3 py-2.5 text-right">Stop Loss</th>
                <th className="px-3 py-2.5 text-right">Take Profit</th>
                <th className="px-3 py-2.5 text-right">PnL / Live</th>
                <th className="px-3 py-2.5 text-center">Estado</th>
                <th className="px-4 py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {loading && !data ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-zinc-500">
                    Cargando historial de señales...
                  </td>
                </tr>
              ) : !data || data.signals.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-zinc-300">
                      No hay señales registradas para los filtros actuales
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Hacé clic en <span className="text-amber-400">Escanear Mercados</span> o abrí{" "}
                      <Link href="/signals" className="text-amber-400 underline">
                        Señales & Scanner
                      </Link>{" "}
                      para evaluar todos los activos en tiempo real.
                    </p>
                  </td>
                </tr>
              ) : (
                data.signals.map((sig) => {
                  const isShort = sig.type === "SHORT" || sig.type === "VENTA";
                  const livePrice = livePriceMap.get(sig.symbol);
                  const livePnl =
                    sig.status === "ACTIVE" && livePrice
                      ? isShort
                        ? ((sig.entryPrice - livePrice) / sig.entryPrice) * 100
                        : ((livePrice - sig.entryPrice) / sig.entryPrice) * 100
                      : sig.pnlPercent;
                  const expanded = expandedId === sig.id;

                  return (
                    <React.Fragment key={sig.id}>
                      <tr className="transition hover:bg-zinc-800/30">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-zinc-400">
                          {new Date(sig.createdAt).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
                        </td>
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/markets?symbol=${encodeURIComponent(sig.symbol)}&timeframe=${encodeURIComponent(sig.timeframe)}`}
                            className="group flex items-center gap-1.5 font-mono font-bold text-zinc-100 hover:text-amber-300"
                          >
                            <BarChart3 className="h-3.5 w-3.5 text-zinc-500 group-hover:text-amber-400" />
                            <span>
                              {sig.market === "CEDEAR"
                                ? sig.symbol.replace(".CEDEAR", "")
                                : sig.symbol}
                            </span>
                            <span
                              className={`rounded px-1 py-0.5 text-[9px] font-semibold ${
                                sig.market === "CRYPTO"
                                  ? "bg-violet-500/15 text-violet-300"
                                  : sig.market === "STOCK_FUTURES"
                                    ? "bg-sky-500/15 text-sky-400"
                                    : sig.market === "USA"
                                      ? "bg-teal-500/15 text-teal-300"
                                      : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {sig.market === "STOCK_FUTURES" ? "FUT. ACC" : sig.market}
                            </span>
                          </Link>
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isShort
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            {sig.type}
                          </span>
                          <span className="ml-1.5 text-[11px] text-zinc-400">{sig.timeframe}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-300">
                            {sig.score}/100
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-100">
                          {formatPrice(sig.entryPrice, sig.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-rose-400">
                          {formatPrice(sig.stopLoss, sig.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-400">
                          {formatPrice(sig.takeProfit, sig.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                          <span
                            className={
                              livePnl === null || livePnl === undefined
                                ? "text-zinc-500"
                                : livePnl >= 0
                                  ? "text-emerald-400"
                                  : "text-rose-400"
                            }
                          >
                            {formatPercent(livePnl)}
                          </span>
                          <div className="text-[10px] font-normal text-zinc-500">
                            R:R 1:{sig.riskRewardRatio}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                              sig.status === "WON"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : sig.status === "LOST"
                                  ? "bg-rose-500/15 text-rose-400"
                                  : sig.status === "ACTIVE"
                                    ? "bg-amber-500/15 text-amber-300"
                                    : sig.status === "INVALIDATED"
                                      ? "bg-orange-500/15 text-orange-400"
                                      : "bg-zinc-800 text-zinc-400"
                            }`}
                          >
                            {sig.status === "ACTIVE"
                              ? "ACTIVA"
                              : sig.status === "WON"
                                ? "GANADA"
                                : sig.status === "LOST"
                                  ? "PERDIDA"
                                  : sig.status === "INVALIDATED"
                                    ? "INVALIDADA"
                                    : "CANCELADA"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {sig.status === "ACTIVE" &&
                              (sig.market === "CRYPTO" || sig.market === "STOCK_FUTURES") && (
                              <button
                                onClick={() => setFollowSignal(sig)}
                                className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-1 font-mono text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/35 hover:bg-amber-400 hover:text-zinc-950"
                                title="Seguir esta alerta en Bybit eligiendo palanca y monto"
                              >
                                <Zap className="h-3 w-3" /> Bybit
                              </button>
                            )}
                            {sig.notifiedTelegram && (
                              <span
                                title="Notificada por Telegram"
                                className="rounded p-1 text-amber-400"
                              >
                                <Send className="h-3 w-3" />
                              </span>
                            )}
                            <button
                              onClick={() => setExpandedId(expanded ? null : sig.id)}
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                              title="Ver motivos de confluencia"
                            >
                              {expanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {sig.status === "ACTIVE" && (
                              <button
                                onClick={() => void handleUpdateStatus(sig.id, "CANCELLED")}
                                className="rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                                title="Cancelar señal activa"
                              >
                                Cancelar
                              </button>
                            )}
                            <button
                              onClick={() => void handleDeleteSignal(sig.id)}
                              className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                              title="Eliminar registro"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-[#0A0A0D]/80">
                          <td colSpan={10} className="px-5 py-3">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-400">
                                  Motivos de Confluencia ({sig.score}/100)
                                </div>
                                <ul className="space-y-1 text-xs text-zinc-300">
                                  {sig.reasons.map((r, i) => (
                                    <li key={i} className="flex items-center gap-2">
                                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                      {r}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              {sig.status === "ACTIVE" && (
                                <div className="flex items-center gap-2 font-mono text-[11px]">
                                  <button
                                    onClick={() => void handleUpdateStatus(sig.id, "WON")}
                                    className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20"
                                  >
                                    Marcar TP
                                  </button>
                                  <button
                                    onClick={() => void handleUpdateStatus(sig.id, "LOST")}
                                    className="rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                                  >
                                    Marcar SL
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Watchlist Section */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-200">
            Cotizaciones en Tiempo Real (Crypto · USA · CEDEARs ARS)
          </h2>
          <Link
            href="/markets"
            className="font-mono text-[11px] text-amber-400 hover:text-amber-300"
          >
            Abrir Terminal de Gráficos →
          </Link>
        </div>
        <LiveMarketTable compact />
      </div>

      <BybitFollowModal
        signal={followSignal}
        onClose={() => setFollowSignal(null)}
      />
    </div>
  );
}
