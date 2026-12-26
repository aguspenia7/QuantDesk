"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  Clock,
  ExternalLink,
  Flame,
  Loader2,
  Newspaper,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatTimeAgo } from "@/lib/format";

type MarketTab = "ALL" | "CRYPTO" | "USA" | "CEDEAR";
type ImpactFilter = "ALL" | "HIGH_ONLY" | "CRITICAL";
type SentimentFilter = "ALL" | "BULLISH" | "BEARISH";

interface NewsItemDTO {
  id: string;
  market: "CRYPTO" | "USA" | "MACRO";
  symbol: string;
  assetLabel: string;
  shortHeadline: string;
  originalTitle: string;
  source: string;
  url: string;
  impact: "CRITICAL" | "HIGH" | "NORMAL";
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL";
  eventTag: string | null;
  hasCedear: boolean;
  cedearRatio: number | null;
  chartSymbol: string | null;
  publishedAt: string;
}

interface NewsApiPayload {
  kpis: {
    total: number;
    criticalOrHigh: number;
    bullish: number;
    bearish: number;
    cryptoCount: number;
    usaCount: number;
    cedearCount: number;
  };
  news: NewsItemDTO[];
}

export function NewsClient() {
  const { lastEventSeq } = useNotifications();

  const [marketTab, setMarketTab] = useState<MarketTab>("ALL");
  const [impactFilter, setImpactFilter] = useState<ImpactFilter>("ALL");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("ALL");
  const [search, setSearch] = useState("");

  const [data, setData] = useState<NewsApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const fetchNews = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("market", marketTab);
    params.set("impact", impactFilter);
    params.set("sentiment", sentimentFilter);
    if (search.trim()) params.set("search", search.trim());
    params.set("limit", "70");

    try {
      const res = await fetch(`/api/news?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as NewsApiPayload;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, [marketTab, impactFilter, sentimentFilter, search]);

  useEffect(() => {
    void fetchNews();
  }, [fetchNews, lastEventSeq]);

  const handleSync = async () => {
    setSyncing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/news/sync", { method: "POST" });
      const json = await res.json();
      if (res.ok && json.ok) {
        setBanner(
          `Wire actualizado: ${json.fetchedCount} titulares procesados · ${json.createdCount} nueva(s) noticia(s).`,
        );
        await fetchNews();
      } else {
        setBanner(json.error || "No se pudo sincronizar noticias.");
      }
    } finally {
      setSyncing(false);
    }
  };

  const kpis = data?.kpis;
  const news = data?.news ?? [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-main">
            <Newspaper className="h-5 w-5 text-amber-400" />
            Noticias de Mercado en Vivo
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Breaking Wire de <b className="text-body">Crypto, Acciones USA y CEDEARs</b> traducido al español con alertas instantáneas al costado izquierdo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing}
            className="flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Actualizando..." : "Actualizar Wire"}
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="font-semibold underline">
            Cerrar
          </button>
        </div>
      )}

      {/* Compact KPIs */}
      {kpis && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="surface-card rounded-2xl p-4">
            <div className="text-xs font-medium text-muted">Titulares en vivo</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-main">
              {kpis.total}
            </div>
            <div className="mt-1 text-[11px] text-muted">
              {kpis.usaCount} USA/Macro · {kpis.cryptoCount} Crypto
            </div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Alto Impacto / Urgentes</span>
              <Flame className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-400">
              {kpis.criticalOrHigh}
            </div>
            <div className="mt-1 text-[11px] text-muted">
              Disparan notificación izquierda
            </div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Sesgo Alcista</span>
              <TrendingUp className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-400">
              {kpis.bullish}
            </div>
            <div className="mt-1 text-[11px] text-muted">Catalizadores positivos</div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Sesgo Bajista</span>
              <TrendingDown className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-400">
              {kpis.bearish}
            </div>
            <div className="mt-1 text-[11px] text-muted">Riesgos / caídas / alertas</div>
          </div>
        </div>
      )}

      {/* Main Breaking Wire Panel */}
      <section className="surface-card overflow-hidden rounded-2xl">
        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme px-4 py-3">
          {/* Market Tabs */}
          <div className="surface-subtle flex items-center gap-1 rounded-full p-1">
            {(
              [
                { id: "ALL", label: "Todas", count: kpis?.total ?? 0 },
                { id: "USA", label: "Acciones USA", count: kpis?.usaCount ?? 0 },
                { id: "CEDEAR", label: "CEDEARs", count: kpis?.cedearCount ?? 0 },
                { id: "CRYPTO", label: "Crypto", count: kpis?.cryptoCount ?? 0 },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMarketTab(t.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  marketTab === t.id ? "btn-primary" : "text-muted hover:text-main"
                }`}
              >
                {t.label}{" "}
                <span className="ml-0.5 font-mono text-[10px] opacity-75">{t.count}</span>
              </button>
            ))}
          </div>

          {/* Search + Impact + Sentiment */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="NVDA, BTC, CEO..."
                className="surface-input w-36 rounded-full py-1.5 pl-8 pr-3 font-mono text-xs placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={impactFilter}
              onChange={(e) => setImpactFilter(e.target.value as ImpactFilter)}
              className="surface-input rounded-full px-3 py-1.5 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Impacto: Todos</option>
              <option value="HIGH_ONLY">Solo Alto Impacto</option>
              <option value="CRITICAL">Solo Críticas / Urgentes</option>
            </select>

            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value as SentimentFilter)}
              className="surface-input rounded-full px-3 py-1.5 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Sesgo: Todos</option>
              <option value="BULLISH">Alcistas (↑)</option>
              <option value="BEARISH">Bajistas (↓)</option>
            </select>
          </div>
        </div>

        {/* Feed List */}
        <div className="divide-y divide-zinc-800/50">
          {loading && !data ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              <p className="mt-3 text-xs">Cargando noticias de Crypto y Wall Street en vivo...</p>
            </div>
          ) : news.length === 0 ? (
            <div className="px-6 py-14 text-center text-xs text-muted">
              No se encontraron noticias para los filtros seleccionados.
            </div>
          ) : (
            news.map((item) => {
              const isBear = item.sentiment === "BEARISH";
              const isBull = item.sentiment === "BULLISH";
              const isCritical = item.impact === "CRITICAL";
              const isHigh = item.impact === "HIGH";

              return (
                <div
                  key={item.id}
                  className={`flex flex-col justify-between gap-3 px-5 py-4 transition hover:bg-zinc-800/30 sm:flex-row sm:items-center ${
                    isCritical
                      ? isBear
                        ? "border-l-2 border-l-rose-500 bg-rose-500/[0.03]"
                        : "border-l-2 border-l-emerald-500 bg-emerald-500/[0.03]"
                      : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {/* Top Tags Row */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-400">
                        <Clock className="h-2.5 w-2.5" />
                        {formatTimeAgo(item.publishedAt)}
                      </span>

                      {isCritical ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-400">
                          <AlertTriangle className="h-3 w-3" />
                          CRÍTICA
                        </span>
                      ) : isHigh ? (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400">
                          ALTO IMPACTO
                        </span>
                      ) : null}

                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          isBear
                            ? "bg-rose-500/15 text-rose-400"
                            : isBull
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "surface-subtle text-muted"
                        }`}
                      >
                        {isBear ? "↓ BAJISTA" : isBull ? "↑ ALCISTA" : "NEUTRAL"}
                      </span>

                      {item.eventTag && (
                        <span className="surface-subtle rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-body">
                          {item.eventTag}
                        </span>
                      )}

                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          item.market === "CRYPTO"
                            ? "bg-violet-500/15 text-violet-300"
                            : "bg-teal-500/15 text-teal-300"
                        }`}
                      >
                        {item.symbol.replace(/USDT$/, "")}
                      </span>

                      {item.hasCedear && item.cedearRatio && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-400">
                          CEDEAR {item.cedearRatio}:1
                        </span>
                      )}
                    </div>

                    {/* Full Spanish Direct Headline (Never truncated with "...") */}
                    <h3 className="mt-2 text-[14px] font-bold leading-snug text-main">
                      {item.shortHeadline}
                    </h3>

                    <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted">
                      <span className="font-semibold text-body">{item.source}</span>
                      <span>
                        {new Date(item.publishedAt).toLocaleString("es-AR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex shrink-0 items-center gap-2">
                    {item.chartSymbol && (
                      <Link
                        href={`/markets?symbol=${encodeURIComponent(item.chartSymbol)}`}
                        className="surface-subtle inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-body transition hover:text-main"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        Ver gráfico
                      </Link>
                    )}
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-theme px-3 py-1.5 text-[11px] font-semibold text-amber-400 transition hover:border-amber-500/50"
                    >
                      Fuente
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
