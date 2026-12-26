"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Eye,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from "lucide-react";
import { BybitFollowModal, FollowableSignal } from "@/components/bybit/BybitFollowModal";
import { AddAssetModal } from "@/components/markets/AddAssetModal";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPercent, formatPrice, formatTimeAgo } from "@/lib/format";
import { MarketCandlesPayload } from "@/lib/market/candles";
import { MarketType, Timeframe } from "@/lib/types";
import {
  ActiveSignalOverlay,
  ChartSignalMarker,
  ChartVisibility,
  TradingTerminalChart,
} from "./TradingTerminalChart";

const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
const VALID_TF_SET = new Set<Timeframe>(TIMEFRAMES);

interface AssetSignalRecord {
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
  exitPrice: number | null;
  pnlPercent: number | null;
  currency: "USDT" | "USD" | "ARS";
  reasons: string[];
  indicatorsSnapshot: {
    underlyingUsdEntry?: number | null;
    underlyingUsdStopLoss?: number | null;
    underlyingUsdTakeProfit?: number | null;
  };
  candleTimestamp: string;
  createdAt: string;
  closedAt: string | null;
}

function parseTimeframeParam(raw: string | null): Timeframe | null {
  if (!raw) return null;
  const lower = raw.toLowerCase() as Timeframe;
  return VALID_TF_SET.has(lower) ? lower : null;
}

export function MarketsTerminal() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { assets, ccl, refreshPrices, flashMap } = useMarketData();
  const { lastEventSeq } = useNotifications();

  const initialSymbol = searchParams.get("symbol")?.toUpperCase() || "BTCUSDT";
  const initialTf = parseTimeframeParam(searchParams.get("timeframe")) ?? "1h";

  const [selectedSymbol, setSelectedSymbol] = useState<string>(initialSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTf);
  const [cedearMode, setCedearMode] = useState<"usd" | "ars">("usd");
  const [marketFilter, setMarketFilter] = useState<"ALL" | MarketType>("ALL");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const [visibility, setVisibility] = useState<ChartVisibility>({
    ema200: true,
    wma200: true,
    levels: true,
    volumeProfile: true,
    signalLevels: true,
    rsi14: true,
  });

  const [chartData, setChartData] = useState<MarketCandlesPayload | null>(null);
  const [assetSignals, setAssetSignals] = useState<AssetSignalRecord[]>([]);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [followSignal, setFollowSignal] = useState<FollowableSignal | null>(null);
  const [loadingChart, setLoadingChart] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);

  useEffect(() => {
    const paramSym = searchParams.get("symbol")?.toUpperCase();
    const paramTf = parseTimeframeParam(searchParams.get("timeframe"));
    if (paramSym && paramSym !== selectedSymbol) {
      setSelectedSymbol(paramSym);
      setSelectedSignalId(null);
    }
    if (paramTf && paramTf !== timeframe) {
      setTimeframe(paramTf);
    }
  }, [searchParams, selectedSymbol, timeframe]);

  const activeAsset = useMemo(
    () => assets.find((a) => a.symbol === selectedSymbol) ?? assets[0] ?? null,
    [assets, selectedSymbol],
  );

  const fetchAssetSignals = useCallback(async () => {
    if (!selectedSymbol) return;
    try {
      const res = await fetch(
        `/api/signals?symbol=${encodeURIComponent(selectedSymbol)}&limit=8`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const json = await res.json();
      setAssetSignals((json?.signals ?? []) as AssetSignalRecord[]);
    } catch {
      // Keep previous list
    }
  }, [selectedSymbol]);

  const fetchChartData = useCallback(async () => {
    if (!selectedSymbol) return;
    setLoadingChart(true);
    setChartError(null);
    try {
      const mode = activeAsset?.market === "CEDEAR" ? cedearMode : "usd";
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(selectedSymbol)}&timeframe=${timeframe}&mode=${mode}`,
        { cache: "no-store" },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setChartData(data as MarketCandlesPayload);
    } catch (err) {
      setChartError(err instanceof Error ? err.message : "Error cargando datos del gráfico");
    } finally {
      setLoadingChart(false);
    }
  }, [selectedSymbol, timeframe, cedearMode, activeAsset?.market]);

  useEffect(() => {
    void fetchChartData();
  }, [fetchChartData]);

  useEffect(() => {
    void fetchAssetSignals();
  }, [fetchAssetSignals, lastEventSeq]);

  const highlightedSignal = useMemo<AssetSignalRecord | null>(() => {
    if (selectedSignalId) {
      const picked = assetSignals.find((s) => s.id === selectedSignalId);
      if (picked && picked.timeframe === timeframe) return picked;
    }
    return (
      assetSignals.find((s) => s.timeframe === timeframe && s.status === "ACTIVE") ??
      assetSignals.find((s) => s.timeframe === timeframe) ??
      null
    );
  }, [assetSignals, selectedSignalId, timeframe]);

  const activeSignalOtherTf = useMemo<AssetSignalRecord | null>(() => {
    if (highlightedSignal && highlightedSignal.status === "ACTIVE") return null;
    return (
      assetSignals.find((s) => s.status === "ACTIVE" && s.timeframe !== timeframe) ?? null
    );
  }, [assetSignals, highlightedSignal, timeframe]);

  const overlayForChart = useMemo<ActiveSignalOverlay | null>(() => {
    if (!highlightedSignal || !chartData) return null;
    const snap = highlightedSignal.indicatorsSnapshot || {};
    const useUsdUnderlying =
      chartData.asset.market === "CEDEAR" &&
      chartData.displayMode === "usd" &&
      typeof snap.underlyingUsdEntry === "number" &&
      typeof snap.underlyingUsdStopLoss === "number" &&
      typeof snap.underlyingUsdTakeProfit === "number";

    return {
      id: highlightedSignal.id,
      type: highlightedSignal.type,
      status: highlightedSignal.status,
      entryPrice: useUsdUnderlying ? snap.underlyingUsdEntry! : highlightedSignal.entryPrice,
      stopLoss: useUsdUnderlying ? snap.underlyingUsdStopLoss! : highlightedSignal.stopLoss,
      takeProfit: useUsdUnderlying ? snap.underlyingUsdTakeProfit! : highlightedSignal.takeProfit,
      score: highlightedSignal.score,
    };
  }, [highlightedSignal, chartData]);

  const signalMarkers = useMemo<ChartSignalMarker[]>(() => {
    return assetSignals
      .filter((s) => s.timeframe === timeframe)
      .map((s) => ({
        id: s.id,
        time: Math.floor(new Date(s.candleTimestamp || s.createdAt).getTime() / 1000),
        type: s.type,
        status: s.status,
        score: s.score,
      }));
  }, [assetSignals, timeframe]);

  const filteredWatchlist = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (marketFilter !== "ALL" && a.market !== marketFilter) return false;
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q) ||
        (a.baseSymbol?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [assets, marketFilter, search]);

  const handleSelectAsset = (symbol: string, nextTf?: Timeframe) => {
    const tfToUse = nextTf ?? timeframe;
    setSelectedSymbol(symbol);
    setSelectedSignalId(null);
    if (nextTf) setTimeframe(nextTf);
    router.replace(
      `/markets?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(tfToUse)}`,
      { scroll: false },
    );
  };

  const handleChangeTimeframe = (nextTf: Timeframe) => {
    setTimeframe(nextTf);
    router.replace(
      `/markets?symbol=${encodeURIComponent(selectedSymbol)}&timeframe=${encodeURIComponent(nextTf)}`,
      { scroll: false },
    );
  };

  const handleInspectSignal = (sig: AssetSignalRecord) => {
    setSelectedSignalId(sig.id);
    if (sig.timeframe !== timeframe) {
      handleChangeTimeframe(sig.timeframe);
    }
  };

  const toggleIndicator = (key: keyof ChartVisibility) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const latest = chartData?.analysis.latest;
  const displayCurrency = chartData?.displayCurrency ?? activeAsset?.currency ?? "USD";

  const emaDiffPct =
    latest?.price && latest.ema200
      ? ((latest.price - latest.ema200) / latest.ema200) * 100
      : null;
  const wmaDiffPct =
    latest?.price && latest.wma200
      ? ((latest.price - latest.wma200) / latest.wma200) * 100
      : null;

  const rsiState =
    latest?.rsi14 === null || latest?.rsi14 === undefined
      ? { label: "Sin datos", hint: "Esperando velas", color: "text-zinc-400" }
      : latest.rsi14 <= 30
        ? { label: "Sobreventa", hint: "Precio castigado · posible rebote", color: "text-emerald-400" }
        : latest.rsi14 >= 70
          ? { label: "Sobrecompra", hint: "Precio estirado · riesgo de corrección", color: "text-rose-400" }
          : { label: "Equilibrado", hint: "Fuerza en rango saludable", color: "text-amber-400" };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[290px_minmax(0,1fr)]">
      {/* Left Panel: Clean Modern Watchlist */}
      <aside className="surface-card flex max-h-[840px] flex-col overflow-hidden rounded-2xl">
        <div className="border-b border-zinc-800/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-white">Activos</h2>
              <p className="text-[11px] text-zinc-400">{filteredWatchlist.length} en seguimiento</p>
            </div>
            <button
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-1 rounded-full bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-400/30 transition hover:bg-amber-500/25"
            >
              <Plus className="h-3.5 w-3.5" />
              Sumar
            </button>
          </div>

          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar activo..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/70 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-xl bg-zinc-950/70 p-1">
            {(
              [
                { id: "ALL", label: "Todos" },
                { id: "CRYPTO", label: "Crypto" },
                { id: "USA", label: "USA" },
                { id: "CEDEAR", label: "CEDEAR" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setMarketFilter(m.id)}
                className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                  marketFilter === m.id
                    ? "bg-amber-500/20 text-amber-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 divide-y divide-zinc-800/50 overflow-y-auto">
          {filteredWatchlist.map((item) => {
            const isSelected = item.symbol === selectedSymbol;
            const isUp = (item.change24h ?? 0) >= 0;
            const flash = flashMap[item.symbol];
            return (
              <button
                key={`${item.id}-${flash?.seq ?? 0}`}
                onClick={() => handleSelectAsset(item.symbol)}
                className={`flex w-full items-center justify-between px-4 py-3 text-left transition ${
                  isSelected
                    ? "bg-amber-500/12 ring-1 ring-inset ring-amber-500/30"
                    : "hover:bg-zinc-800/40"
                } ${
                  flash?.dir === "up"
                    ? "animate-flash-up"
                    : flash?.dir === "down"
                      ? "animate-flash-down"
                      : ""
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-white">
                      {item.market === "CEDEAR"
                        ? item.symbol.replace(".CEDEAR", "")
                        : item.symbol}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        item.market === "CRYPTO"
                          ? "bg-violet-500/15 text-violet-300"
                          : item.market === "USA"
                            ? "bg-teal-500/15 text-teal-300"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {item.market === "CEDEAR" ? `${item.cedearRatio}:1` : item.market}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {item.displayName}
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-xs font-bold text-zinc-100">
                    {formatPrice(item.price, item.currency)}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] font-semibold ${
                      item.change24h === null
                        ? "text-zinc-500"
                        : isUp
                          ? "text-emerald-400"
                          : "text-rose-400"
                    }`}
                  >
                    {formatPercent(item.change24h)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Panel: Chart + Saved Alerts + Friendly Indicator Breakdown */}
      <div className="min-w-0 space-y-5">
        <section className="surface-card rounded-2xl p-5">
          {/* Asset Title & Live Price */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/70 pb-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl font-bold tracking-tight text-white">
                    {activeAsset?.market === "CEDEAR"
                      ? activeAsset.symbol.replace(".CEDEAR", " (CEDEAR)")
                      : selectedSymbol}
                  </h1>
                  {activeAsset && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        activeAsset.market === "CRYPTO"
                          ? "bg-violet-500/15 text-violet-300"
                          : activeAsset.market === "USA"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {activeAsset.market === "CRYPTO"
                        ? "Criptomoneda"
                        : activeAsset.market === "USA"
                          ? "Acción USA"
                          : "CEDEAR Argentina"}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {activeAsset?.displayName ?? "Cargando activo..."}
                  {activeAsset?.market === "CEDEAR" && activeAsset.cedearRatio && (
                    <span className="ml-2 text-amber-300/90">
                      · Ratio {activeAsset.cedearRatio}:1 · CCL{" "}
                      {ccl ? formatPrice(ccl.venta, "ARS") : "—"}
                    </span>
                  )}
                </p>
              </div>

              {activeAsset && (
                <div className="flex items-center gap-2.5 border-l border-zinc-800 pl-4 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-white">
                    {formatPrice(activeAsset.price, activeAsset.currency)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-bold ${
                      (activeAsset.change24h ?? 0) >= 0
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {(activeAsset.change24h ?? 0) >= 0 ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {formatPercent(activeAsset.change24h)}
                  </span>
                  {activeAsset.market === "CEDEAR" && activeAsset.underlyingUsdPrice && (
                    <span className="text-xs text-zinc-400">
                      (USA {formatPrice(activeAsset.underlyingUsdPrice, "USD")})
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeAsset?.market === "CEDEAR" && (
                <div className="flex items-center rounded-full border border-zinc-800 bg-zinc-950/80 p-1 text-xs">
                  <button
                    onClick={() => setCedearMode("usd")}
                    className={`rounded-full px-3 py-1 font-semibold transition ${
                      cedearMode === "usd"
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    En USD (USA)
                  </button>
                  <button
                    onClick={() => setCedearMode("ars")}
                    className={`rounded-full px-3 py-1 font-semibold transition ${
                      cedearMode === "ars"
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    En Pesos (ARS)
                  </button>
                </div>
              )}

              <button
                onClick={() => {
                  void fetchChartData();
                  void fetchAssetSignals();
                }}
                disabled={loadingChart}
                className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingChart ? "animate-spin text-amber-400" : ""}`}
                />
                Actualizar
              </button>
            </div>
          </div>

          {/* Timeframes + Clean Indicator Toggle Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-950/80 p-1">
              {TIMEFRAMES.map((tf) => {
                const hasActiveInTf = assetSignals.some(
                  (s) => s.timeframe === tf && s.status === "ACTIVE",
                );
                return (
                  <button
                    key={tf}
                    onClick={() => handleChangeTimeframe(tf)}
                    className={`relative rounded-full px-3.5 py-1 font-mono text-xs font-bold transition ${
                      timeframe === tf
                        ? "bg-amber-500 text-zinc-950 shadow-sm"
                        : "text-zinc-400 hover:bg-zinc-800/70 hover:text-white"
                    }`}
                  >
                    {tf}
                    {hasActiveInTf && (
                      <span
                        className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                          timeframe === tf ? "bg-zinc-950" : "bg-amber-400"
                        }`}
                        title={`Hay una señal activa en ${tf}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <SlidersHorizontal className="mr-1 h-3.5 w-3.5 text-zinc-500" />
              {(
                [
                  { key: "ema200", label: "EMA 200", dot: "bg-amber-400" },
                  { key: "wma200", label: "WMA 200", dot: "bg-purple-400" },
                  { key: "levels", label: "Soporte / Resist.", dot: "bg-emerald-400" },
                  { key: "volumeProfile", label: "Volume Profile", dot: "bg-orange-400" },
                  { key: "signalLevels", label: "Señal (TP/SL)", dot: "bg-amber-400" },
                  { key: "rsi14", label: "RSI", dot: "bg-teal-400" },
                ] as const
              ).map((ind) => {
                const active = visibility[ind.key];
                return (
                  <button
                    key={ind.key}
                    onClick={() => toggleIndicator(ind.key)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-zinc-700 bg-zinc-800/90 text-white"
                        : "border-zinc-800/70 bg-zinc-950/60 text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${active ? ind.dot : "bg-zinc-600"}`}
                    />
                    {ind.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Highlighted Signal Card above chart */}
          {highlightedSignal && overlayForChart && (
            <div
              className={`mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                highlightedSignal.type === "SHORT"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-100"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
              }`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    highlightedSignal.type === "SHORT"
                      ? "bg-rose-500 text-white"
                      : "bg-emerald-500 text-zinc-950"
                  }`}
                >
                  {highlightedSignal.type} · {highlightedSignal.timeframe}
                </span>
                <span className="font-semibold">
                  Confianza {highlightedSignal.score}/100
                </span>
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                  <span>
                    Entrada <b>{formatPrice(overlayForChart.entryPrice, displayCurrency)}</b>
                  </span>
                  <span className="text-emerald-300">
                    Objetivo (TP) <b>{formatPrice(overlayForChart.takeProfit, displayCurrency)}</b>
                  </span>
                  <span className="text-rose-300">
                    Stop Loss <b>{formatPrice(overlayForChart.stopLoss, displayCurrency)}</b>
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="hidden text-xs opacity-90 sm:inline">
                  {highlightedSignal.reasons[0] || ""}
                </span>
                {highlightedSignal.market === "CRYPTO" && (
                  <button
                    type="button"
                    onClick={() => setFollowSignal(highlightedSignal)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1 text-xs font-bold text-zinc-950 transition hover:bg-amber-300"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Seguir en Bybit
                  </button>
                )}
              </div>
            </div>
          )}

          {!highlightedSignal && activeSignalOtherTf && (
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-400" />
                <span>
                  Tenés una señal activa en <b>{activeSignalOtherTf.timeframe}</b> (
                  {activeSignalOtherTf.type} · Confianza {activeSignalOtherTf.score}/100).
                </span>
              </div>
              <button
                onClick={() => handleInspectSignal(activeSignalOtherTf)}
                className="rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-zinc-950 hover:bg-amber-300"
              >
                Ver señal en {activeSignalOtherTf.timeframe} →
              </button>
            </div>
          )}

          {/* Main Chart Area */}
          {loadingChart && !chartData ? (
            <div className="flex h-[540px] flex-col items-center justify-center rounded-xl border border-zinc-800 bg-[#0D0D10] text-zinc-400">
              <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
              <p className="mt-3 text-xs">Cargando velas e indicadores técnicos...</p>
            </div>
          ) : chartError ? (
            <div className="flex h-[540px] flex-col items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 p-6 text-center">
              <p className="text-sm font-semibold text-rose-300">{chartError}</p>
              <button
                onClick={() => void fetchChartData()}
                className="mt-3 rounded-full bg-zinc-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-zinc-700"
              >
                Reintentar
              </button>
            </div>
          ) : chartData && chartData.candles.length > 0 ? (
            <div className="relative">
              {loadingChart && (
                <div className="absolute right-3 top-12 z-20 flex items-center gap-1.5 rounded-full bg-zinc-900/90 px-3 py-1 text-xs text-amber-300 ring-1 ring-amber-500/30">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Actualizando...
                </div>
              )}
              <TradingTerminalChart
                symbol={chartData.asset.symbol}
                market={chartData.asset.market}
                timeframe={chartData.timeframe}
                currency={displayCurrency}
                candles={chartData.candles}
                analysis={chartData.analysis}
                visibility={visibility}
                activeSignal={overlayForChart}
                signalMarkers={signalMarkers}
              />
            </div>
          ) : (
            <div className="flex h-[400px] items-center justify-center rounded-xl border border-zinc-800 bg-[#0D0D10] text-xs text-zinc-500">
              Sin velas disponibles para este activo.
            </div>
          )}
        </section>

        {/* Saved Alerts for this Asset */}
        <section className="surface-card rounded-2xl p-5">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                <Bell className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  Últimas Alertas de{" "}
                  <span className="text-amber-400">
                    {activeAsset?.market === "CEDEAR"
                      ? activeAsset.symbol.replace(".CEDEAR", " (CEDEAR)")
                      : selectedSymbol}
                  </span>
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Hacé clic en cualquiera para proyectar su Entrada, TP y Stop Loss en el gráfico.
                </p>
              </div>
            </div>
            <span className="rounded-full bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-300">
              {assetSignals.length} guardadas
            </span>
          </div>

          {assetSignals.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/50 px-4 py-8 text-center text-xs text-zinc-400">
              Todavía no se dispararon alertas para este activo. Apenas el sistema detecte una oportunidad aparecerá guardada acá.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {assetSignals.map((sig) => {
                const isShort = sig.type === "SHORT";
                const isInspected = highlightedSignal?.id === sig.id;
                return (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => handleInspectSignal(sig)}
                    className={`w-full rounded-xl border p-4 text-left transition ${
                      isInspected
                        ? "border-amber-400/50 bg-amber-500/10"
                        : "border-zinc-800/80 bg-zinc-950/50 hover:border-zinc-700 hover:bg-zinc-900/70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isShort
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-emerald-500/15 text-emerald-400"
                          }`}
                        >
                          {sig.type}
                        </span>
                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-300">
                          {sig.timeframe}
                        </span>
                        <span className="text-xs font-bold text-amber-300">
                          {sig.score}/100
                        </span>
                        {isInspected && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            <Eye className="h-3 w-3" /> En gráfico
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${
                            sig.status === "WON"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : sig.status === "LOST"
                                ? "bg-rose-500/15 text-rose-400"
                                : sig.status === "ACTIVE"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {sig.status === "WON" && <CheckCircle2 className="h-3 w-3" />}
                          {sig.status === "LOST" && <XCircle className="h-3 w-3" />}
                          {sig.status === "ACTIVE"
                            ? "Activa"
                            : sig.status === "WON"
                              ? `Ganada ${formatPercent(sig.pnlPercent)}`
                              : sig.status === "LOST"
                                ? `Perdida ${formatPercent(sig.pnlPercent)}`
                                : "Cancelada"}
                        </span>
                        <span className="text-zinc-400">{formatTimeAgo(sig.createdAt)}</span>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums">
                      <span className="text-zinc-400">
                        Entrada{" "}
                        <b className="text-white">
                          {formatPrice(sig.entryPrice, sig.currency)}
                        </b>
                      </span>
                      <span className="text-zinc-400">
                        TP{" "}
                        <b className="text-emerald-400">
                          {formatPrice(sig.takeProfit, sig.currency)}
                        </b>
                      </span>
                      <span className="text-zinc-400">
                        SL{" "}
                        <b className="text-rose-400">
                          {formatPrice(sig.stopLoss, sig.currency)}
                        </b>
                      </span>
                    </div>

                    {sig.reasons.length > 0 && (
                      <ul className="mt-2.5 space-y-1 text-xs text-zinc-300">
                        {sig.reasons.map((r, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                            <span>{r}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Friendly Indicator Summary + Support & Resistance Cards */}
        {chartData && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Friendly Technical Summary */}
            <section className="surface-card rounded-2xl p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                    <Activity className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      Resumen de Indicadores ({timeframe})
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      Lectura simple del estado actual del activo
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                    latest?.trendBias === "BULLISH"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : latest?.trendBias === "BEARISH"
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-zinc-800 text-zinc-300"
                  }`}
                >
                  {latest?.trendBias === "BULLISH" ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : latest?.trendBias === "BEARISH" ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : null}
                  {latest?.trendBias === "BULLISH"
                    ? "Tendencia Alcista"
                    : latest?.trendBias === "BEARISH"
                      ? "Tendencia Bajista"
                      : "Tendencia Neutral"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 p-3.5">
                  <div className="text-xs font-semibold text-amber-400">Media EMA 200</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-white">
                    {latest?.ema200 !== null && latest?.ema200 !== undefined
                      ? formatPrice(latest.ema200, displayCurrency)
                      : "N/D"}
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    Precio{" "}
                    <span
                      className={
                        emaDiffPct === null
                          ? "text-zinc-500"
                          : emaDiffPct >= 0
                            ? "font-semibold text-emerald-400"
                            : "font-semibold text-rose-400"
                      }
                    >
                      {formatPercent(emaDiffPct)}
                    </span>{" "}
                    vs media
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 p-3.5">
                  <div className="text-xs font-semibold text-purple-400">Media WMA 200</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-white">
                    {latest?.wma200 !== null && latest?.wma200 !== undefined
                      ? formatPrice(latest.wma200, displayCurrency)
                      : "N/D"}
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    Precio{" "}
                    <span
                      className={
                        wmaDiffPct === null
                          ? "text-zinc-500"
                          : wmaDiffPct >= 0
                            ? "font-semibold text-emerald-400"
                            : "font-semibold text-rose-400"
                      }
                    >
                      {formatPercent(wmaDiffPct)}
                    </span>{" "}
                    vs media
                  </div>
                </div>

                {/* Friendly RSI Card with gauge bar */}
                <div className="col-span-2 rounded-xl border border-zinc-800/70 bg-zinc-950/60 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-400">
                      Fuerza del Precio (RSI 14)
                    </span>
                    <span className={`text-xs font-bold ${rsiState.color}`}>
                      {latest?.rsi14 !== null && latest?.rsi14 !== undefined
                        ? `${latest.rsi14.toFixed(1)} · ${rsiState.label}`
                        : "—"}
                    </span>
                  </div>
                  <div className="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div className="absolute inset-y-0 left-0 w-[30%] bg-emerald-500/25" />
                    <div className="absolute inset-y-0 right-0 w-[30%] bg-rose-500/25" />
                    {latest?.rsi14 !== null && latest?.rsi14 !== undefined && (
                      <div
                        className="absolute top-0 h-full w-2.5 -translate-x-1/2 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b]"
                        style={{ left: `${Math.min(100, Math.max(0, latest.rsi14))}%` }}
                      />
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                    <span>0 (Sobreventa)</span>
                    <span>{rsiState.hint}</span>
                    <span>100 (Sobrecompra)</span>
                  </div>
                </div>

                {/* Friendly Volume Profile Card */}
                {chartData.analysis.volumeProfile && (
                  <div className="col-span-2 rounded-xl border border-orange-500/25 bg-orange-500/[0.05] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-orange-300">
                        Volume Profile (Dónde operó más dinero)
                      </span>
                      <span className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                        {latest?.volumeProfilePosition === "ABOVE_VAH"
                          ? "Arriba de zona de valor"
                          : latest?.volumeProfilePosition === "BELOW_VAL"
                            ? "Debajo de zona de valor"
                            : "Dentro de zona justa"}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-3 font-mono text-xs tabular-nums">
                      <div className="rounded-lg bg-zinc-950/60 p-2.5">
                        <div className="font-sans text-[10px] text-teal-400">Piso Valor (VAL)</div>
                        <div className="mt-0.5 font-bold text-white">
                          {formatPrice(chartData.analysis.volumeProfile.val, displayCurrency)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-zinc-950/60 p-2.5 ring-1 ring-orange-400/30">
                        <div className="font-sans text-[10px] text-orange-400">
                          Precio Justo (POC)
                        </div>
                        <div className="mt-0.5 font-bold text-orange-300">
                          {formatPrice(chartData.analysis.volumeProfile.poc, displayCurrency)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-zinc-950/60 p-2.5">
                        <div className="font-sans text-[10px] text-teal-400">Techo Valor (VAH)</div>
                        <div className="mt-0.5 font-bold text-white">
                          {formatPrice(chartData.analysis.volumeProfile.vah, displayCurrency)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Friendly Support & Resistance Panel */}
            <section className="surface-card rounded-2xl p-5">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white">
                      Pisos y Techos Clave (Soportes / Resistencias)
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      Zonas donde el precio rebotó varias veces
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-300">
                  {chartData.analysis.levels.length} niveles
                </span>
              </div>

              {chartData.analysis.levels.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-400">
                  No se detectaron niveles significativos en esta ventana.
                </div>
              ) : (
                <div className="space-y-2">
                  {chartData.analysis.levels.map((lvl, idx) => {
                    const isSupport = lvl.type === "SUPPORT";
                    const distPct = latest?.price
                      ? ((lvl.price - latest.price) / latest.price) * 100
                      : null;
                    return (
                      <div
                        key={`${lvl.type}-${idx}`}
                        className="flex items-center justify-between rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              isSupport
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {isSupport ? "Soporte (Piso)" : "Resistencia (Techo)"}
                          </span>
                          <span className="font-mono text-sm font-bold tabular-nums text-white">
                            {formatPrice(lvl.price, displayCurrency)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                          <span className="font-sans text-[11px] text-zinc-400">
                            {lvl.touches} rebotes
                          </span>
                          <span className={isSupport ? "text-emerald-400" : "text-rose-400"}>
                            {formatPercent(distPct)}
                          </span>
                          <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-zinc-800 sm:block">
                            <div
                              className={`h-full rounded-full ${
                                isSupport ? "bg-emerald-400" : "bg-rose-400"
                              }`}
                              style={{ width: `${lvl.strength}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      <AddAssetModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={refreshPrices}
      />

      <BybitFollowModal
        signal={followSignal}
        onClose={() => setFollowSignal(null)}
      />
    </div>
  );
}
