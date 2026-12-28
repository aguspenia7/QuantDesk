"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellPlus,
  CalendarClock,
  CheckCircle2,
  Eye,
  FlaskConical,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Star,
  TrendingDown,
  TrendingUp,
  XCircle,
  Zap,
} from "lucide-react";
import { BybitFollowModal, FollowableSignal } from "@/components/bybit/BybitFollowModal";
import { AddAssetModal } from "@/components/markets/AddAssetModal";
import { PriceAlertDraft, PriceAlertModal } from "@/components/markets/PriceAlertModal";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPercent, formatPrice, formatTimeAgo } from "@/lib/format";
import { MarketCandlesPayload } from "@/lib/market/candles";
import { resolveCanonicalSymbol } from "@/lib/market/default-assets";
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

  const rawInitial = searchParams.get("symbol")?.toUpperCase() || "BTCUSDT";
  const initialSymbol = resolveCanonicalSymbol(rawInitial);
  const initialTf = parseTimeframeParam(searchParams.get("timeframe")) ?? "1h";

  const [selectedSymbol, setSelectedSymbol] = useState<string>(initialSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTf);
  const [cedearMode, setCedearMode] = useState<"usd" | "ars">("usd");
  const [marketFilter, setMarketFilter] = useState<"ALL" | MarketType>("ALL");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [priceAlertDraft, setPriceAlertDraft] = useState<PriceAlertDraft | null>(null);
  const [calendarInfo, setCalendarInfo] = useState<{
    earningsLabel: string | null;
    earningsImminent: boolean;
    nextMacroTitle: string | null;
    nextMacroDays: number | null;
  } | null>(null);

  const [visibility, setVisibility] = useState<ChartVisibility>({
    ema200: true,
    wma200: true,
    levels: true,
    volumeProfile: true,
    signalLevels: true,
    rsi14: true,
  });

  // Load persisted Watchlist favorites from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("quantdesk_favorites_v1");
      if (saved) {
        const arr = JSON.parse(saved) as string[];
        if (Array.isArray(arr)) setFavorites(arr);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleFavorite = (sym: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(sym) ? prev.filter((s) => s !== sym) : [sym, ...prev];
      try {
        localStorage.setItem("quantdesk_favorites_v1", JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const [chartData, setChartData] = useState<MarketCandlesPayload | null>(null);
  const [assetSignals, setAssetSignals] = useState<AssetSignalRecord[]>([]);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [followSignal, setFollowSignal] = useState<FollowableSignal | null>(null);
  const [loadingChart, setLoadingChart] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);

  useEffect(() => {
    const rawParamSym = searchParams.get("symbol")?.toUpperCase();
    const paramSym = rawParamSym ? resolveCanonicalSymbol(rawParamSym, assets) : null;
    const paramTf = parseTimeframeParam(searchParams.get("timeframe"));
    if (paramSym && paramSym !== selectedSymbol) {
      setSelectedSymbol(paramSym);
      setSelectedSignalId(null);
    }
    if (paramTf && paramTf !== timeframe) {
      setTimeframe(paramTf);
    }
  }, [searchParams, assets, selectedSymbol, timeframe]);

  const activeAsset = useMemo(() => {
    const canonical = resolveCanonicalSymbol(selectedSymbol, assets);
    return (
      assets.find((a) => a.symbol.toUpperCase() === canonical) ??
      assets.find((a) => a.symbol.toUpperCase() === selectedSymbol.toUpperCase()) ??
      assets[0] ??
      null
    );
  }, [assets, selectedSymbol]);

  // Sibling instruments sharing the same underlying equity (Real Stock <-> Equity Perpetual <-> CEDEAR)
  const siblingInstruments = useMemo(() => {
    if (!activeAsset || activeAsset.market === "CRYPTO") return null;
    const root = (
      activeAsset.baseSymbol ||
      activeAsset.symbol.replace(/(-PERP|\.CEDEAR)$/i, "")
    ).toUpperCase();
    const equity = assets.find((a) => a.market === "USA" && a.symbol.toUpperCase() === root) ?? null;
    const perp =
      assets.find(
        (a) =>
          a.market === "STOCK_FUTURES" &&
          (a.baseSymbol?.toUpperCase() === root || a.symbol.toUpperCase() === `${root}-PERP`),
      ) ?? null;
    const cedear =
      assets.find(
        (a) =>
          a.market === "CEDEAR" &&
          (a.baseSymbol?.toUpperCase() === root || a.symbol.toUpperCase() === `${root}.CEDEAR`),
      ) ?? null;
    const count = [equity, perp, cedear].filter(Boolean).length;
    return count >= 2 ? { root, equity, perp, cedear } : null;
  }, [activeAsset, assets]);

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

  const fetchChartData = useCallback(
    async (silent = false) => {
      if (!selectedSymbol) return;
      if (!silent) setLoadingChart(true);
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
        if (!silent) {
          setChartError(err instanceof Error ? err.message : "Error cargando datos del gráfico");
        }
      } finally {
        if (!silent) setLoadingChart(false);
      }
    },
    [selectedSymbol, timeframe, cedearMode, activeAsset?.market],
  );

  useEffect(() => {
    void fetchChartData(false);
  }, [fetchChartData]);

  // Live 24/7 auto-refresh every 12s when viewing Stock Perpetuals so weekend candles move in real time!
  useEffect(() => {
    if (activeAsset?.market !== "STOCK_FUTURES") return;
    const timer = setInterval(() => {
      void fetchChartData(true);
    }, 12_000);
    return () => clearInterval(timer);
  }, [activeAsset?.market, fetchChartData]);

  useEffect(() => {
    void fetchAssetSignals();
  }, [fetchAssetSignals, lastEventSeq]);

  // Fetch Earnings & upcoming US Macro Calendar (FED/CPI) for the active symbol
  useEffect(() => {
    if (!selectedSymbol) return;
    let cancelled = false;
    fetch(`/api/market/calendar?symbol=${encodeURIComponent(selectedSymbol)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        const firstMacro = d.macroEvents?.[0] ?? null;
        setCalendarInfo({
          earningsLabel: d.earnings?.label ?? null,
          earningsImminent: Boolean(d.earnings?.isImminent),
          nextMacroTitle: firstMacro ? `${firstMacro.title} (${firstMacro.date})` : null,
          nextMacroDays: firstMacro ? firstMacro.daysUntil : null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedSymbol]);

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
    const favSet = new Set(favorites);
    const list = assets.filter((a) => {
      if (onlyFavorites && !favSet.has(a.symbol)) return false;
      if (marketFilter !== "ALL" && a.market !== marketFilter) return false;
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.displayName.toLowerCase().includes(q) ||
        (a.baseSymbol?.toLowerCase().includes(q) ?? false)
      );
    });
    // Sort starred favorites to the very top
    return list.sort((a, b) => Number(favSet.has(b.symbol)) - Number(favSet.has(a.symbol)));
  }, [assets, marketFilter, search, favorites, onlyFavorites]);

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
        ? { label: "Sobreventa", hint: "Zona de posible rebote", color: "text-emerald-400" }
        : latest.rsi14 >= 70
          ? { label: "Sobrecompra", hint: "Zona estirada", color: "text-rose-400" }
          : { label: "Equilibrado", hint: "Rango neutral", color: "text-amber-400" };

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[276px_minmax(0,1fr)]">
      {/* Left Panel: Minimalist Watchlist */}
      <aside className="surface-card flex max-h-[850px] flex-col overflow-hidden rounded-2xl">
        <div className="border-b border-theme p-3.5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-main">Watchlist</h2>
              <p className="text-[11px] text-muted">{filteredWatchlist.length} activos</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnlyFavorites((v) => !v)}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  onlyFavorites
                    ? "border-amber-400/50 bg-amber-400/15 text-amber-400"
                    : "surface-subtle text-muted hover:text-main"
                }`}
                title="Filtrar solo mis favoritos"
              >
                <Star className={`h-3 w-3 ${onlyFavorites ? "fill-amber-400 text-amber-400" : ""}`} />
                {favorites.length}
              </button>
              <button
                onClick={() => setModalOpen(true)}
                className="btn-primary flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Sumar
              </button>
            </div>
          </div>

          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar ticker..."
              className="surface-input w-full rounded-xl py-2 pl-9 pr-3 text-xs placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="surface-subtle grid grid-cols-5 gap-1 rounded-xl p-1">
            {(
              [
                { id: "ALL", label: "Todos" },
                { id: "CRYPTO", label: "Crypto" },
                { id: "STOCK_FUTURES", label: "Fut.Acc" },
                { id: "USA", label: "USA" },
                { id: "CEDEAR", label: "CEDEAR" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setMarketFilter(m.id)}
                className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                  marketFilter === m.id
                    ? "btn-primary shadow-sm"
                    : "text-muted hover:text-main"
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
                className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left transition ${
                  isSelected
                    ? "bg-amber-500/12 ring-1 ring-inset ring-amber-500/35"
                    : "hover:bg-zinc-800/30"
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
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => toggleFavorite(item.symbol, e)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          toggleFavorite(item.symbol, e as unknown as React.MouseEvent);
                        }
                      }}
                      className="shrink-0 text-muted hover:text-amber-400"
                      title={favorites.includes(item.symbol) ? "Quitar de favoritos" : "Fijar en favoritos"}
                    >
                      <Star
                        className={`h-3 w-3 ${
                          favorites.includes(item.symbol)
                            ? "fill-amber-400 text-amber-400"
                            : "opacity-40 hover:opacity-100"
                        }`}
                      />
                    </span>
                    <span className="text-xs font-bold text-main">
                      {item.market === "CEDEAR"
                        ? item.symbol.replace(".CEDEAR", "")
                        : item.symbol}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        item.market === "CRYPTO"
                          ? "bg-violet-500/15 text-violet-300"
                          : item.market === "STOCK_FUTURES"
                            ? "bg-sky-500/15 text-sky-400"
                            : item.market === "USA"
                              ? "bg-teal-500/15 text-teal-300"
                              : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {item.market === "CEDEAR"
                        ? `${item.cedearRatio}:1`
                        : item.market === "STOCK_FUTURES"
                          ? "PERP"
                          : item.market}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-muted">
                    {item.displayName}
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-xs font-bold text-main">
                    {formatPrice(item.price, item.currency)}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] font-semibold ${
                      item.change24h === null
                        ? "text-muted"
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

      {/* Right Panel: Chart + 3 Minimalist Indicator Cards + Alerts & S/R */}
      <div className="min-w-0 space-y-5">
        <section className="surface-card rounded-2xl p-5">
          {/* Asset Header & Live Price */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-theme pb-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl font-bold tracking-tight text-main">
                    {activeAsset?.market === "CEDEAR"
                      ? activeAsset.symbol.replace(".CEDEAR", " (CEDEAR)")
                      : selectedSymbol}
                  </h1>
                  {activeAsset && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        activeAsset.market === "CRYPTO"
                          ? "bg-violet-500/15 text-violet-300"
                          : activeAsset.market === "STOCK_FUTURES"
                            ? "bg-sky-500/15 text-sky-400"
                            : activeAsset.market === "USA"
                              ? "bg-teal-500/15 text-teal-300"
                              : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {activeAsset.market === "CRYPTO"
                        ? "Crypto Perp"
                        : activeAsset.market === "STOCK_FUTURES"
                          ? activeAsset.marketState?.includes("24_7")
                            ? "Futuro 24/7 LIVE"
                            : "Futuro Acción"
                          : activeAsset.market === "USA"
                            ? "Acción Real USA"
                            : "CEDEAR"}
                    </span>
                  )}
                  {activeAsset?.market === "STOCK_FUTURES" && chartData?.dataSourceLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                      {chartData.dataSourceLabel}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {activeAsset?.displayName ?? "Cargando activo..."}
                  {activeAsset?.market === "CEDEAR" && activeAsset.cedearRatio && (
                    <span className="ml-2 font-medium text-amber-400">
                      · Ratio {activeAsset.cedearRatio}:1 · CCL{" "}
                      {ccl ? formatPrice(ccl.venta, "ARS") : "—"}
                    </span>
                  )}
                </p>
              </div>

              {activeAsset && (
                <div className="flex items-center gap-2.5 border-l border-theme pl-4 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-main">
                    {formatPrice(activeAsset.price, activeAsset.currency)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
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
                    <span className="text-xs text-muted">
                      (USA {formatPrice(activeAsset.underlyingUsdPrice, "USD")})
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Instant Switcher: Acción Real <-> Futuro Perpetuo (Bybit) <-> CEDEAR */}
              {siblingInstruments && (
                <div
                  className="surface-subtle flex items-center gap-1 rounded-full p-1 text-[11px]"
                  title="Cambiar entre la Acción Real, su Futuro Perpetuo en Bybit o su CEDEAR"
                >
                  {siblingInstruments.equity && (
                    <button
                      type="button"
                      onClick={() => handleSelectAsset(siblingInstruments.equity!.symbol, "1d")}
                      className={`rounded-full px-2.5 py-1 font-semibold transition ${
                        activeAsset?.market === "USA"
                          ? "btn-primary shadow-sm"
                          : "text-muted hover:text-main"
                      }`}
                    >
                      Acción Real
                    </button>
                  )}
                  {siblingInstruments.perp && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectAsset(
                          siblingInstruments.perp!.symbol,
                          timeframe === "1d" ? "15m" : timeframe,
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold transition ${
                        activeAsset?.market === "STOCK_FUTURES"
                          ? "bg-amber-400 font-bold text-zinc-950 shadow-sm"
                          : "text-muted hover:text-main"
                      }`}
                    >
                      <Zap className="h-3 w-3" />
                      Futuro Bybit
                    </button>
                  )}
                  {siblingInstruments.cedear && (
                    <button
                      type="button"
                      onClick={() => handleSelectAsset(siblingInstruments.cedear!.symbol, "1d")}
                      className={`rounded-full px-2.5 py-1 font-semibold transition ${
                        activeAsset?.market === "CEDEAR"
                          ? "btn-primary shadow-sm"
                          : "text-muted hover:text-main"
                      }`}
                    >
                      CEDEAR
                    </button>
                  )}
                </div>
              )}

              {activeAsset?.market === "CEDEAR" && (
                <div className="surface-subtle flex items-center rounded-full p-1 text-xs">
                  <button
                    onClick={() => setCedearMode("usd")}
                    className={`rounded-full px-3 py-1 font-semibold transition ${
                      cedearMode === "usd"
                        ? "btn-primary"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    USD (USA)
                  </button>
                  <button
                    onClick={() => setCedearMode("ars")}
                    className={`rounded-full px-3 py-1 font-semibold transition ${
                      cedearMode === "ars"
                        ? "btn-primary"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    Pesos (ARS)
                  </button>
                </div>
              )}

              {activeAsset && activeAsset.price !== null && (
                <button
                  type="button"
                  onClick={() =>
                    setPriceAlertDraft({
                      symbol: activeAsset.symbol,
                      market: activeAsset.market,
                      displayName: activeAsset.displayName,
                      currentPrice: activeAsset.price!,
                      currency: activeAsset.currency,
                    })
                  }
                  className="surface-subtle flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-amber-400 transition hover:border-amber-500/40"
                  title="Crear alerta cuando el precio alcance un nivel objetivo"
                >
                  <BellPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Alerta</span>
                </button>
              )}

              <Link
                href={`/backtest?symbol=${encodeURIComponent(selectedSymbol)}&timeframe=${encodeURIComponent(
                  timeframe === "1m" || timeframe === "5m" ? "15m" : timeframe,
                )}`}
                className="surface-subtle flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-violet-300 transition hover:border-violet-500/40"
                title="Simular estrategia SMC históricamente en este activo"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Backtest</span>
              </Link>

              <button
                onClick={() => {
                  void fetchChartData();
                  void fetchAssetSignals();
                }}
                disabled={loadingChart}
                className="surface-subtle flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-body transition hover:text-main disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingChart ? "animate-spin text-amber-400" : ""}`}
                />
                Actualizar
              </button>
            </div>
          </div>

          {/* Earnings & Upcoming US Macro Calendar Banner (FED/CPI protection) */}
          {calendarInfo && (calendarInfo.earningsLabel || (calendarInfo.nextMacroTitle && (calendarInfo.nextMacroDays ?? 99) <= 10)) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
              {calendarInfo.earningsLabel && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                    calendarInfo.earningsImminent
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-400"
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {calendarInfo.earningsImminent ? "⚠️ " : ""}
                  {calendarInfo.earningsLabel}
                </span>
              )}
              {calendarInfo.nextMacroTitle && (calendarInfo.nextMacroDays ?? 99) <= 10 && (
                <span className="surface-subtle inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium text-body">
                  <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
                  Próximo Macro: <b>{calendarInfo.nextMacroTitle}</b> (en {calendarInfo.nextMacroDays}d)
                </span>
              )}
            </div>
          )}

          {/* Timeframes + Compact Indicator Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="surface-subtle flex items-center gap-1 rounded-full p-1">
              {TIMEFRAMES.map((tf) => {
                const hasActiveInTf = assetSignals.some(
                  (s) => s.timeframe === tf && s.status === "ACTIVE",
                );
                return (
                  <button
                    key={tf}
                    onClick={() => handleChangeTimeframe(tf)}
                    className={`relative rounded-full px-3 py-1 font-mono text-xs font-bold transition ${
                      timeframe === tf
                        ? "btn-primary shadow-sm"
                        : "text-muted hover:text-main"
                    }`}
                  >
                    {tf}
                    {hasActiveInTf && (
                      <span
                        className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-400"
                        title={`Hay una señal activa en ${tf}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "ema200", label: "EMA 200", dot: "bg-amber-500" },
                  { key: "wma200", label: "WMA 200", dot: "bg-purple-500" },
                  { key: "levels", label: "S/R", dot: "bg-emerald-500" },
                  { key: "volumeProfile", label: "Volume Profile", dot: "bg-orange-500" },
                  { key: "signalLevels", label: "TP/SL", dot: "bg-amber-400" },
                  { key: "rsi14", label: "RSI", dot: "bg-teal-500" },
                ] as const
              ).map((ind) => {
                const active = visibility[ind.key];
                return (
                  <button
                    key={ind.key}
                    onClick={() => toggleIndicator(ind.key)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "border-theme bg-zinc-800/80 text-main"
                        : "border-transparent text-muted opacity-65 hover:opacity-100"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${active ? ind.dot : "bg-zinc-500"}`}
                    />
                    {ind.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Highlighted Signal Banner (Clean Modelo 4 strip) */}
          {highlightedSignal && overlayForChart && (
            <div
              className={`mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                highlightedSignal.type === "SHORT"
                  ? "border-rose-500/35 bg-rose-500/10"
                  : "border-emerald-500/35 bg-emerald-500/10"
              }`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    highlightedSignal.type === "SHORT"
                      ? "bg-rose-500 text-white"
                      : "bg-emerald-500 text-white"
                  }`}
                >
                  {highlightedSignal.type} ({highlightedSignal.timeframe})
                </span>
                <span className="font-semibold text-main">
                  Confianza {highlightedSignal.score}/100
                </span>
                <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
                  <span className="text-body">
                    Entrada <b className="text-main">{formatPrice(overlayForChart.entryPrice, displayCurrency)}</b>
                  </span>
                  <span className="text-emerald-400">
                    TP <b>{formatPrice(overlayForChart.takeProfit, displayCurrency)}</b>
                  </span>
                  <span className="text-rose-400">
                    SL <b>{formatPrice(overlayForChart.stopLoss, displayCurrency)}</b>
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {(highlightedSignal.market === "CRYPTO" ||
                  highlightedSignal.market === "STOCK_FUTURES") && (
                  <button
                    type="button"
                    onClick={() => setFollowSignal(highlightedSignal)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 shadow-sm transition hover:bg-amber-300"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Seguir en Bybit →
                  </button>
                )}
              </div>
            </div>
          )}

          {!highlightedSignal && activeSignalOtherTf && (
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-main">
                <Bell className="h-4 w-4 text-amber-400" />
                <span>
                  Señal activa en <b>{activeSignalOtherTf.timeframe}</b> ({activeSignalOtherTf.type} · Confianza {activeSignalOtherTf.score}/100).
                </span>
              </div>
              <button
                onClick={() => handleInspectSignal(activeSignalOtherTf)}
                className="rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-zinc-950 hover:bg-amber-300"
              >
                Abrir {activeSignalOtherTf.timeframe} →
              </button>
            </div>
          )}

          {/* Main Chart Area */}
          {loadingChart && !chartData ? (
            <div className="surface-subtle flex h-[510px] flex-col items-center justify-center rounded-xl text-muted">
              <Loader2 className="h-7 w-7 animate-spin text-amber-400" />
              <p className="mt-3 text-xs">Cargando velas e indicadores técnicos...</p>
            </div>
          ) : chartError ? (
            <div className="flex h-[510px] flex-col items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 p-6 text-center">
              <p className="text-sm font-semibold text-rose-400">{chartError}</p>
              <button
                onClick={() => void fetchChartData()}
                className="btn-primary mt-3 rounded-full px-4 py-1.5 text-xs font-semibold"
              >
                Reintentar
              </button>
            </div>
          ) : chartData && chartData.candles.length > 0 ? (
            <div className="relative">
              {loadingChart && (
                <div className="surface-card absolute right-3 top-12 z-20 flex items-center gap-1.5 rounded-full px-3 py-1 text-xs text-amber-400">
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
            <div className="surface-subtle flex h-[400px] items-center justify-center rounded-xl text-xs text-muted">
              Sin velas disponibles para este activo.
            </div>
          )}
        </section>

        {/* Modelo 4 Signature Row: 3 Clean Horizontal Indicator Cards */}
        {chartData && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Card 1: Tendencia EMA / WMA 200 */}
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">
                  Tendencia ({timeframe})
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    latest?.trendBias === "BULLISH"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : latest?.trendBias === "BEARISH"
                        ? "bg-rose-500/15 text-rose-400"
                        : "bg-zinc-800 text-muted"
                  }`}
                >
                  {latest?.trendBias === "BULLISH" ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : latest?.trendBias === "BEARISH" ? (
                    <TrendingDown className="h-3 w-3" />
                  ) : null}
                  {latest?.trendBias === "BULLISH"
                    ? "Alcista"
                    : latest?.trendBias === "BEARISH"
                      ? "Bajista"
                      : "Neutral"}
                </span>
              </div>

              <div className="mt-3 space-y-2 font-mono text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-amber-400">EMA 200</span>
                  <div className="text-right">
                    <span className="font-bold text-main">
                      {latest?.ema200 != null ? formatPrice(latest.ema200, displayCurrency) : "N/D"}
                    </span>
                    <span
                      className={`ml-2 text-[11px] ${
                        (emaDiffPct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {formatPercent(emaDiffPct)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-sans text-purple-400">WMA 200</span>
                  <div className="text-right">
                    <span className="font-bold text-main">
                      {latest?.wma200 != null ? formatPrice(latest.wma200, displayCurrency) : "N/D"}
                    </span>
                    <span
                      className={`ml-2 text-[11px] ${
                        (wmaDiffPct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {formatPercent(wmaDiffPct)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Compact SMC badges (BOS / CHoCH / FVG / IFVG / ADX) */}
              {chartData.analysis.smc && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-theme-soft pt-2.5">
                  {chartData.analysis.smc.latestBreak && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        chartData.analysis.smc.latestBreak.direction === "BULLISH"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {chartData.analysis.smc.latestBreak.kind}{" "}
                      {chartData.analysis.smc.latestBreak.direction === "BULLISH" ? "Alcista" : "Bajista"}
                    </span>
                  )}
                  {(chartData.analysis.smc.inBullishIfvg || chartData.analysis.smc.inBearishIfvg) && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                      IFVG Activo
                    </span>
                  )}
                  {(chartData.analysis.smc.inBullishFvg || chartData.analysis.smc.inBearishFvg) && (
                    <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-300">
                      FVG Activo
                    </span>
                  )}
                  {latest?.adx14 != null && (
                    <span className="surface-subtle rounded-full px-2 py-0.5 font-mono text-[10px] text-muted">
                      ADX {latest.adx14.toFixed(0)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Card 2: RSI (14) Gauge */}
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
                  <Activity className="h-3.5 w-3.5 text-amber-400" />
                  RSI (14)
                </span>
                <span className={`text-xs font-bold ${rsiState.color}`}>
                  {rsiState.label}
                </span>
              </div>

              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold tabular-nums text-main">
                  {latest?.rsi14 != null ? latest.rsi14.toFixed(1) : "—"}
                </span>
                <span className="text-[11px] text-muted">{rsiState.hint}</span>
              </div>

              <div className="surface-subtle relative mt-3 h-2 w-full overflow-hidden rounded-full">
                <div className="absolute inset-y-0 left-0 w-[30%] bg-emerald-500/25" />
                <div className="absolute inset-y-0 right-0 w-[30%] bg-rose-500/25" />
                {latest?.rsi14 != null && (
                  <div
                    className="absolute top-0 h-full w-2.5 -translate-x-1/2 rounded-full bg-amber-500 shadow"
                    style={{ left: `${Math.min(100, Math.max(0, latest.rsi14))}%` }}
                  />
                )}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
                <span>30</span>
                <span>50</span>
                <span>70</span>
              </div>
            </div>

            {/* Card 3: Volume Profile */}
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">Volume Profile</span>
                <span className="rounded-full bg-teal-500/12 px-2 py-0.5 text-[10px] font-bold text-teal-400">
                  {latest?.volumeProfilePosition === "ABOVE_VAH"
                    ? "Sobre VAH"
                    : latest?.volumeProfilePosition === "BELOW_VAL"
                      ? "Bajo VAL"
                      : "Zona de Valor"}
                </span>
              </div>

              {chartData.analysis.volumeProfile ? (
                <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                  <div className="surface-subtle rounded-lg p-2">
                    <div className="font-sans text-[10px] text-muted">VAL</div>
                    <div className="mt-0.5 truncate font-bold text-main">
                      {formatPrice(chartData.analysis.volumeProfile.val, displayCurrency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 p-2">
                    <div className="font-sans text-[10px] font-semibold text-orange-400">POC</div>
                    <div className="mt-0.5 truncate font-bold text-orange-400">
                      {formatPrice(chartData.analysis.volumeProfile.poc, displayCurrency)}
                    </div>
                  </div>
                  <div className="surface-subtle rounded-lg p-2">
                    <div className="font-sans text-[10px] text-muted">VAH</div>
                    <div className="mt-0.5 truncate font-bold text-main">
                      {formatPrice(chartData.analysis.volumeProfile.vah, displayCurrency)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-4 text-xs text-muted">Sin datos de perfil de volumen.</div>
              )}
            </div>
          </div>
        )}

        {/* Lower Clean Grid: Saved Alerts + Support/Resistance */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Saved Alerts for this Asset */}
          <section className="surface-card rounded-2xl p-5">
            <div className="mb-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-bold text-main">
                  Alertas de{" "}
                  {activeAsset?.market === "CEDEAR"
                    ? activeAsset.symbol.replace(".CEDEAR", " (CEDEAR)")
                    : selectedSymbol}
                </h2>
              </div>
              <span className="surface-subtle rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                {assetSignals.length} guardadas
              </span>
            </div>

            {assetSignals.length === 0 ? (
              <div className="surface-subtle rounded-xl px-4 py-8 text-center text-xs text-muted">
                Todavía no hay alertas registradas para este activo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {assetSignals.slice(0, 6).map((sig) => {
                  const isShort = sig.type === "SHORT";
                  const isInspected = highlightedSignal?.id === sig.id;
                  return (
                    <button
                      key={sig.id}
                      type="button"
                      onClick={() => handleInspectSignal(sig)}
                      className={`w-full rounded-xl border p-3.5 text-left transition ${
                        isInspected
                          ? "border-amber-500/50 bg-amber-500/10"
                          : "border-theme bg-zinc-950/50 hover:bg-zinc-800/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isShort
                                ? "bg-rose-500/15 text-rose-400"
                                : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            {sig.type}
                          </span>
                          <span className="surface-subtle rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-body">
                            {sig.timeframe}
                          </span>
                          <span className="text-xs font-bold text-amber-400">
                            {sig.score}/100
                          </span>
                          {isInspected && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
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
                                    ? "bg-amber-500/15 text-amber-400"
                                    : sig.status === "INVALIDATED"
                                      ? "bg-orange-500/15 text-orange-400"
                                      : "surface-subtle text-muted"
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
                                  : sig.status === "INVALIDATED"
                                    ? `Invalidada ${formatPercent(sig.pnlPercent)}`
                                    : "Cancelada"}
                          </span>
                          <span className="text-muted">{formatTimeAgo(sig.createdAt)}</span>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                        <span className="text-muted">
                          Entrada <b className="text-main">{formatPrice(sig.entryPrice, sig.currency)}</b>
                        </span>
                        <span className="text-muted">
                          TP <b className="text-emerald-400">{formatPrice(sig.takeProfit, sig.currency)}</b>
                        </span>
                        <span className="text-muted">
                          SL <b className="text-rose-400">{formatPrice(sig.stopLoss, sig.currency)}</b>
                        </span>
                      </div>

                      {sig.reasons[0] && (
                        <p className="mt-1.5 truncate text-[11px] text-body">{sig.reasons[0]}</p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Support & Resistance Levels */}
          {chartData && (
            <section className="surface-card rounded-2xl p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-bold text-main">Soportes y Resistencias</h2>
                </div>
                <span className="surface-subtle rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                  {chartData.analysis.levels.length} niveles
                </span>
              </div>

              {chartData.analysis.levels.length === 0 ? (
                <div className="surface-subtle rounded-xl py-8 text-center text-xs text-muted">
                  Sin niveles significativos en esta ventana.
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
                        className="surface-subtle flex items-center justify-between rounded-xl px-3.5 py-2.5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              isSupport
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {isSupport ? "Soporte" : "Resistencia"}
                          </span>
                          <span className="font-mono text-sm font-bold tabular-nums text-main">
                            {formatPrice(lvl.price, displayCurrency)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                          <span className="font-sans text-[11px] text-muted">
                            {lvl.touches} toques
                          </span>
                          <span className={isSupport ? "text-emerald-400" : "text-rose-400"}>
                            {formatPercent(distPct)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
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

      <PriceAlertModal
        draft={priceAlertDraft}
        onClose={() => setPriceAlertDraft(null)}
      />
    </div>
  );
}
