"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Clock,
  ExternalLink,
  Landmark,
  Loader2,
  PieChart,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatTimeAgo } from "@/lib/format";

type ViewSection = "SIGNALS" | "PORTFOLIOS";
type MarketSegmentTab = "ALL" | "CRYPTO" | "USA" | "CEDEAR";

interface WhaleAlertDTO {
  id: string;
  category: "INSTITUTIONAL_13F" | "ARK_DAILY" | "CRYPTO_WHALE";
  marketSegment: "CRYPTO" | "USA";
  hasCedear: boolean;
  cedearRatio: number | null;
  chartSymbol: string | null;
  whaleId: string;
  whaleName: string;
  symbol: string;
  assetName: string;
  action: "NEW_POSITION" | "BUY" | "SELL" | "EXIT_POSITION" | "CALL" | "PUT";
  instrument: "STOCK" | "CALL" | "PUT" | "CRYPTO" | "SPOT" | "FUTUROS";
  usdValue: number;
  sharesOrQty: number | null;
  changePercent: number | null;
  portfolioWeight: number | null;
  summary: string;
  details: {
    filingDate?: string;
    reportDate?: string;
    fund?: string;
    prevShares?: number;
    newShares?: number;
    totalHoldingUsd?: number;
    sourceUrl?: string;
    txHash?: string;
    exchange?: string;
  };
  occurredAt: string;
}

interface WhalePortfolioDTO {
  whaleId: string;
  whaleName: string;
  asOfDate: string;
  source: string;
  totalValueUsd: number;
  holdingsCount: number;
  callsCount: number;
  putsCount: number;
  holdings: Array<{
    id: string;
    symbol: string;
    assetName: string;
    instrument: "STOCK" | "CALL" | "PUT";
    shares: number;
    valueUsd: number;
    weight: number;
    hasCedear: boolean;
    cedearRatio: number | null;
  }>;
}

interface WhalesApiResponse {
  kpis: {
    totalAlerts: number;
    totalBuyUsd: number;
    totalSellUsd: number;
    optionsCount: number;
    cryptoCount: number;
    usaCount: number;
    cedearCount: number;
  };
  alerts: WhaleAlertDTO[];
  portfolios: WhalePortfolioDTO[];
}

function formatUsdCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

const ACTION_BADGES: Record<
  WhaleAlertDTO["action"],
  { label: string; className: string }
> = {
  NEW_POSITION: {
    label: "INCORPORÓ",
    className: "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35",
  },
  BUY: {
    label: "COMPRÓ / AUMENTÓ",
    className: "bg-emerald-500/15 text-emerald-400",
  },
  SELL: {
    label: "VENDIÓ / REDUJO",
    className: "bg-rose-500/15 text-rose-400",
  },
  EXIT_POSITION: {
    label: "SACÓ DEL PORTAFOLIO",
    className: "bg-rose-500/20 text-rose-300 border border-rose-500/35",
  },
  CALL: {
    label: "OPCIONES CALL",
    className: "bg-teal-500/20 text-teal-300 border border-teal-500/35",
  },
  PUT: {
    label: "OPCIONES PUT",
    className: "bg-amber-500/20 text-amber-300 border border-amber-500/35",
  },
};

export function WhalesClient() {
  const { lastEventSeq, refreshHistory } = useNotifications();

  const [section, setSection] = useState<ViewSection>("SIGNALS");
  const [marketTab, setMarketTab] = useState<MarketSegmentTab>("ALL");
  const [whaleId, setWhaleId] = useState("ALL");
  const [action, setAction] = useState("ALL");
  const [search, setSearch] = useState("");

  // Selected whale inside "Portafolios de Ballenas" section
  const [selectedPortfolioWhale, setSelectedPortfolioWhale] = useState<string>("ARK");
  const [portfolioSearch, setPortfolioSearch] = useState("");

  const [data, setData] = useState<WhalesApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingCrypto, setSyncingCrypto] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const fetchWhales = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (marketTab !== "ALL") qs.set("market", marketTab);
      if (whaleId !== "ALL") qs.set("whaleId", whaleId);
      if (action !== "ALL") qs.set("action", action);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/whales?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as WhalesApiResponse;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [marketTab, whaleId, action, search]);

  useEffect(() => {
    void fetchWhales();
  }, [fetchWhales, lastEventSeq]);

  const handleSync = async (sources: Array<"13F" | "ARK" | "CRYPTO">) => {
    const isCryptoOnly = sources.length === 1 && sources[0] === "CRYPTO";
    if (isCryptoOnly) setSyncingCrypto(true);
    else setSyncingAll(true);
    setBanner(null);

    try {
      const res = await fetch("/api/whales/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sources, notify: true }),
      });
      const json = await res.json();
      if (res.ok) {
        setBanner(
          `Sincronización completada (${sources.join(" + ")}): ${json.fetchedCount} movimientos analizados · ${json.createdCount} nuevo(s) registrado(s).`,
        );
        await Promise.all([fetchWhales(), refreshHistory()]);
      } else {
        setBanner(json.error || "No se pudo sincronizar.");
      }
    } finally {
      setSyncingAll(false);
      setSyncingCrypto(false);
    }
  };

  // Auto-sync if DB has zero whale records yet
  useEffect(() => {
    if (!loading && data && data.kpis.totalAlerts === 0 && !syncingAll) {
      void handleSync(["13F", "ARK", "CRYPTO"]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, data?.kpis.totalAlerts]);

  // Keep selected portfolio valid once loaded
  useEffect(() => {
    if (data?.portfolios && data.portfolios.length > 0) {
      const exists = data.portfolios.some((p) => p.whaleId === selectedPortfolioWhale);
      if (!exists) {
        setSelectedPortfolioWhale(data.portfolios[0].whaleId);
      }
    }
  }, [data?.portfolios, selectedPortfolioWhale]);

  const activePortfolio = useMemo(() => {
    if (!data?.portfolios) return null;
    return data.portfolios.find((p) => p.whaleId === selectedPortfolioWhale) ?? data.portfolios[0] ?? null;
  }, [data?.portfolios, selectedPortfolioWhale]);

  const filteredHoldings = useMemo(() => {
    if (!activePortfolio) return [];
    const q = portfolioSearch.trim().toLowerCase();
    if (!q) return activePortfolio.holdings;
    return activePortfolio.holdings.filter(
      (h) =>
        h.symbol.toLowerCase().includes(q) ||
        h.assetName.toLowerCase().includes(q) ||
        h.instrument.toLowerCase().includes(q),
    );
  }, [activePortfolio, portfolioSearch]);

  const kpis = data?.kpis;

  return (
    <div className="space-y-5">
      {/* Header + Sync Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100">
            <Landmark className="h-5 w-5 text-amber-400" />
            Ballenas & Institucionales
          </h1>
          <p className="text-xs text-zinc-400">
            Solo verdaderas mega-ballenas (<b className="text-amber-300">&ge; $10M USD en Crypto, Acciones USA y CEDEARs</b>): Cathie Wood, Warren Buffett, Michael Burry, Bill Ackman, Druckenmiller, Peter Thiel y barridas institucionales masivas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleSync(["CRYPTO"])}
            disabled={syncingCrypto || syncingAll}
            className="flex items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
          >
            {syncingCrypto ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Escanear Crypto
          </button>
          <button
            onClick={() => void handleSync(["13F", "ARK", "CRYPTO"])}
            disabled={syncingAll || syncingCrypto}
            className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {syncingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {syncingAll ? "Sincronizando..." : "Sincronizar Ballenas"}
          </button>
        </div>
      </div>

      {/* Top-Level Section Switcher: Señales vs Portafolios */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div className="inline-flex rounded-xl border border-zinc-800 bg-[#101013] p-1">
          <button
            onClick={() => setSection("SIGNALS")}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
              section === "SIGNALS"
                ? "bg-amber-500 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            Señales de Ballenas
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                section === "SIGNALS" ? "bg-zinc-950/20 text-zinc-950" : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {kpis?.totalAlerts ?? 0}
            </span>
          </button>
          <button
            onClick={() => setSection("PORTFOLIOS")}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
              section === "PORTFOLIOS"
                ? "bg-amber-400 text-zinc-950"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <PieChart className="h-3.5 w-3.5" />
            Portafolios de cada Ballena
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                section === "PORTFOLIOS"
                  ? "bg-zinc-950/20 text-zinc-950"
                  : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {data?.portfolios.length ?? 0}
            </span>
          </button>
        </div>

        {/* Compact Summary Stats */}
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <span className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-1.5 text-emerald-400">
            <TrendingUp className="h-3.5 w-3.5" />
            Compras/Calls: <b>{formatUsdCompact(kpis?.totalBuyUsd ?? 0)}</b>
          </span>
          <span className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-1.5 text-rose-400">
            <TrendingDown className="h-3.5 w-3.5" />
            Ventas/Puts: <b>{formatUsdCompact(kpis?.totalSellUsd ?? 0)}</b>
          </span>
          <span className="rounded-lg border border-zinc-800 bg-[#141418] px-2.5 py-1.5 text-teal-300">
            Calls/Puts: <b>{kpis?.optionsCount ?? 0}</b>
          </span>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 font-mono text-xs text-amber-200">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-amber-400 hover:text-amber-200">
            Cerrar
          </button>
        </div>
      )}

      {/* =========================================================
          SECTION 1: SEÑALES DE BALLENAS (Full width, Crypto / Acciones / CEDEARs)
         ========================================================= */}
      {section === "SIGNALS" && (
        <section className="surface-card overflow-hidden rounded-2xl">
          {/* Market Tabs Row (Crypto / Acciones USA / CEDEARs) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ALL", label: "Todos", count: kpis?.totalAlerts ?? 0, activeCls: "bg-amber-500/20 text-amber-300 ring-amber-500/40" },
                  { id: "CRYPTO", label: "Crypto", count: kpis?.cryptoCount ?? 0, activeCls: "bg-violet-500/20 text-violet-300 ring-violet-500/40" },
                  { id: "USA", label: "Acciones USA", count: kpis?.usaCount ?? 0, activeCls: "bg-amber-500/20 text-amber-300 ring-amber-500/40" },
                  { id: "CEDEAR", label: "CEDEARs (ARS)", count: kpis?.cedearCount ?? 0, activeCls: "bg-amber-500/20 text-amber-300 ring-amber-500/40" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setMarketTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    marketTab === tab.id
                      ? `${tab.activeCls} ring-1`
                      : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                  }`}
                >
                  {tab.label}
                  <span className="ml-1.5 font-mono text-[10px] opacity-80">{tab.count}</span>
                </button>
              ))}
            </div>

            {/* Secondary Filters */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="TSLA, NVDA, BTC..."
                  className="w-36 rounded-lg border border-zinc-800 bg-[#0A0A0D] py-1.5 pl-8 pr-2.5 font-mono text-xs uppercase text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <select
                value={whaleId}
                onChange={(e) => setWhaleId(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="ALL">Ballena: Todas</option>
                <option value="ARK">Cathie Wood (ARK)</option>
                <option value="BERKSHIRE">Warren Buffett (Berkshire)</option>
                <option value="SCION">Michael Burry (Scion)</option>
                <option value="PERSHING">Bill Ackman (Pershing)</option>
                <option value="DUQUESNE">Stanley Druckenmiller</option>
                <option value="THIEL">Peter Thiel (Thiel Macro)</option>
                <option value="BINANCE_SPOT">Ballenas Spot (Binance $10M+)</option>
                <option value="BINANCE_FUTURES">Ballenas Futuros (Binance $10M+)</option>
                <option value="BYBIT_FUTURES">Ballenas Futuros (Bybit $10M+)</option>
              </select>

              <select
                value={action}
                onChange={(e) => setAction(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#0A0A0D] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="ALL">Acción: Todas</option>
                <option value="NEW_POSITION">Incorporó (Nueva)</option>
                <option value="EXIT_POSITION">Sacó (Salida Total)</option>
                <option value="BUY">Compró / Aumentó</option>
                <option value="SELL">Vendió / Redujo</option>
                <option value="CALL">Opciones CALL</option>
                <option value="PUT">Opciones PUT</option>
              </select>
            </div>
          </div>

          {/* Signals Feed */}
          <div className="divide-y divide-zinc-800/60">
            {loading || (syncingAll && (!data || data.alerts.length === 0)) ? (
              <div className="flex flex-col items-center justify-center py-16 text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                <p className="mt-3 font-mono text-xs">
                  Descargando movimientos de ballenas (SEC 13F, ARK y Crypto)...
                </p>
              </div>
            ) : !data || data.alerts.length === 0 ? (
              <div className="px-6 py-14 text-center text-xs text-zinc-500">
                No se encontraron movimientos para los filtros actuales.
              </div>
            ) : (
              data.alerts.map((alert) => {
                const badge = ACTION_BADGES[alert.action] ?? {
                  label: alert.action,
                  className: "bg-zinc-800 text-zinc-300",
                };
                const isPositive =
                  alert.action === "NEW_POSITION" ||
                  alert.action === "BUY" ||
                  alert.action === "CALL";

                return (
                  <div
                    key={alert.id}
                    className="px-5 py-4 transition hover:bg-zinc-800/30"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          {/* Prominent relative time badge ("hace cuánto fue") */}
                          <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-[#0A0A0D] px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <Clock className="h-3 w-3 text-amber-400" />
                            {formatTimeAgo(alert.occurredAt)}
                          </span>

                          <span className="text-xs font-bold text-zinc-100">
                            {alert.whaleName}
                          </span>

                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                          >
                            {badge.label}
                          </span>

                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-zinc-100">
                            {alert.symbol}
                          </span>

                          {alert.marketSegment === "CRYPTO" ? (
                            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                              {alert.instrument === "FUTUROS" ? "CRYPTO FUTUROS" : "CRYPTO SPOT"}
                            </span>
                          ) : (
                            <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300">
                              USA
                            </span>
                          )}

                          {alert.hasCedear && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                              CEDEAR {alert.cedearRatio ? `${alert.cedearRatio}:1` : ""}
                            </span>
                          )}
                        </div>

                        <p className="mt-2 text-xs leading-relaxed text-zinc-200">
                          {alert.summary}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-zinc-500">
                          <span>
                            Fecha exacta:{" "}
                            {new Date(alert.occurredAt).toLocaleString("es-AR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                          </span>
                          {alert.details.reportDate && (
                            <span>Cierre 13F: {alert.details.reportDate}</span>
                          )}
                          {alert.sharesOrQty !== null && (
                            <span>
                              Cantidad:{" "}
                              {alert.sharesOrQty >= 100
                                ? Math.round(alert.sharesOrQty).toLocaleString("en-US")
                                : alert.sharesOrQty.toFixed(3)}
                            </span>
                          )}
                          {alert.portfolioWeight !== null && alert.portfolioWeight > 0 && (
                            <span>Peso en fondo: {alert.portfolioWeight}%</span>
                          )}
                          {alert.details.sourceUrl && (
                            <a
                              href={alert.details.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300"
                            >
                              Fuente oficial <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                          {alert.chartSymbol && (
                            <Link
                              href={`/markets?symbol=${encodeURIComponent(alert.chartSymbol)}`}
                              className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                            >
                              <BarChart3 className="h-3 w-3" /> Abrir gráfico
                            </Link>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div
                          className={`flex items-center justify-end gap-0.5 text-base font-bold ${
                            isPositive ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {isPositive ? (
                            <ArrowUpRight className="h-4 w-4" />
                          ) : (
                            <ArrowDownRight className="h-4 w-4" />
                          )}
                          {formatUsdCompact(alert.usdValue)}
                        </div>
                        {alert.changePercent !== null && (
                          <div
                            className={`text-[11px] font-semibold ${
                              alert.changePercent >= 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {alert.changePercent > 0 ? "+" : ""}
                            {alert.changePercent}%
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* =========================================================
          SECTION 2: PORTAFOLIOS DE CADA BALLENA (Apartado dedicado)
         ========================================================= */}
      {section === "PORTFOLIOS" && (
        <div className="space-y-4">
          {/* Whale Selector Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(data?.portfolios ?? []).map((p) => {
              const selected = activePortfolio?.whaleId === p.whaleId;
              return (
                <button
                  key={p.whaleId}
                  onClick={() => setSelectedPortfolioWhale(p.whaleId)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? "border-amber-400/60 bg-amber-500/10"
                      : "border-zinc-800/80 bg-[#141418] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <Briefcase
                      className={`h-4 w-4 shrink-0 ${
                        selected ? "text-amber-400" : "text-zinc-500"
                      }`}
                    />
                    <span className="font-mono text-[10px] text-zinc-400">
                      {p.holdingsCount} pos.
                    </span>
                  </div>
                  <div className="mt-2 truncate text-xs font-bold text-zinc-100">
                    {p.whaleName}
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums text-emerald-400">
                    {formatUsdCompact(p.totalValueUsd)}
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                    <span>13F: {p.asOfDate}</span>
                    {(p.callsCount > 0 || p.putsCount > 0) && (
                      <span className="text-teal-300">
                        {p.callsCount}C / {p.putsCount}P
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Whale Full Portfolio Composition */}
          {!activePortfolio ? (
            <div className="rounded-xl border border-zinc-800/80 bg-[#141418] p-12 text-center">
              <p className="text-sm font-medium text-zinc-300">
                Aún no se sincronizaron los portafolios SEC 13F
              </p>
              <button
                onClick={() => void handleSync(["13F", "ARK"])}
                disabled={syncingAll}
                className="mt-3 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
              >
                Sincronizar Portafolios ahora
              </button>
            </div>
          ) : (
            <section className="surface-card overflow-hidden rounded-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-bold text-zinc-100">
                    Composición del Portafolio: {activePortfolio.whaleName}
                  </h2>
                  <p className="font-mono text-[11px] text-zinc-400">
                    Top {activePortfolio.holdingsCount} posiciones oficiales (SEC 13F · Corte{" "}
                    {activePortfolio.asOfDate}) · Capital listado:{" "}
                    <span className="text-emerald-400">
                      {formatUsdCompact(activePortfolio.totalValueUsd)}
                    </span>
                  </p>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={portfolioSearch}
                    onChange={(e) => setPortfolioSearch(e.target.value)}
                    placeholder="Buscar en portafolio..."
                    className="w-48 rounded-lg border border-zinc-800 bg-[#0A0A0D] py-1.5 pl-8 pr-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800/80 bg-[#101013] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">#</th>
                      <th className="px-3 py-2.5">Activo</th>
                      <th className="px-3 py-2.5">Instrumento</th>
                      <th className="px-3 py-2.5">Disponibilidad</th>
                      <th className="px-3 py-2.5 text-right">Cantidad</th>
                      <th className="px-3 py-2.5 text-right">Valor (USD)</th>
                      <th className="px-4 py-2.5 text-right">Peso en Fondo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/50 font-mono">
                    {filteredHoldings.map((h, idx) => (
                      <tr key={h.id} className="transition hover:bg-zinc-800/30">
                        <td className="px-4 py-2.5 text-zinc-500">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-zinc-100">{h.symbol}</div>
                          <div className="font-sans text-[11px] text-zinc-400">
                            {h.assetName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              h.instrument === "CALL"
                                ? "bg-teal-500/20 text-teal-300"
                                : h.instrument === "PUT"
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-zinc-800 text-zinc-300"
                            }`}
                          >
                            {h.instrument}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                              USA
                            </span>
                            {h.hasCedear && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                                CEDEAR {h.cedearRatio}:1
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-zinc-300">
                          {Math.round(h.shares).toLocaleString("en-US")}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-400">
                          {formatUsdCompact(h.valueUsd)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800 sm:block">
                              <div
                                className="h-full rounded-full bg-amber-400"
                                style={{ width: `${Math.min(100, h.weight * 4)}%` }}
                              />
                            </div>
                            <span className="w-12 font-bold tabular-nums text-amber-300">
                              {h.weight.toFixed(2)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
