import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { fetchBinanceDeepCandles } from "@/lib/market/binance";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { fetchYahooDeepCandles } from "@/lib/market/yahoo";
import { runWalkForwardBacktest } from "@/lib/quant/backtest";
import { MarketType, Timeframe } from "@/lib/types";

export const dynamic = "force-dynamic";

export interface TopWinRateEntry {
  symbol: string;
  displayName: string;
  market: "CRYPTO" | "STOCK_FUTURES";
  timeframe: Timeframe;
  winRate: number;
  wilsonWinRate: number;
  sampleQuality: "ALTA" | "MEDIA" | "BAJA";
  overallPositiveRate: number;
  profitFactor: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  totalTrades: number;
  resolvedTrades: number;
  wins: number;
  losses: number;
  invalidated: number;
  bestTradePct: number;
  barsTested: number;
  periodDays: number;
}

const requestSchema = z.object({
  marketFilter: z.enum(["ALL", "CRYPTO", "STOCK_FUTURES"]).default("ALL"),
  timeframes: z.array(z.enum(["15m", "1h", "4h"])).min(1).default(["15m", "1h", "4h"]),
  minScore: z.number().min(60).max(95).default(74),
  defaultRiskReward: z.number().min(1.2).max(4).default(1.8),
  minTrades: z.number().int().min(3).max(80).default(15),
  sortBy: z.enum(["WILSON", "WIN_RATE", "PROFIT_FACTOR"]).default("WILSON"),
  enableInvalidation: z.boolean().default(false),
  forceRefresh: z.boolean().default(false),
});

interface CachedRank {
  key: string;
  fetchedAt: number;
  scannedPairs: number;
  entries: TopWinRateEntry[];
}
const rankCache = new Map<string, CachedRank>();
const CACHE_TTL_MS = 12 * 60_000;

export async function POST(req: NextRequest) {
  try {
    let rawBody: unknown = {};
    try {
      rawBody = await req.json();
    } catch {
      rawBody = {};
    }

    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Parámetros inválidos para el ranking de Win Rate." },
        { status: 400 },
      );
    }

    const {
      marketFilter,
      timeframes,
      minScore,
      defaultRiskReward,
      minTrades,
      sortBy,
      enableInvalidation,
      forceRefresh,
    } = parsed.data;

    const cacheKey = `v2:${marketFilter}:${[...timeframes].sort().join(",")}:${minScore}:${defaultRiskReward}:${minTrades}:${sortBy}:${enableInvalidation}`;
    const cached = rankCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return NextResponse.json(
        {
          scannedPairs: cached.scannedPairs,
          entries: cached.entries,
          cached: true,
          scannedAt: new Date(cached.fetchedAt).toISOString(),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    // Load active futures assets (CRYPTO + STOCK_FUTURES)
    let allAssets: Array<{
      symbol: string;
      displayName: string;
      market: string;
      baseSymbol: string | null;
    }>;

    if (isDemoMode()) {
      allAssets = DEFAULT_ASSETS;
    } else {
      await ensureSqliteWal();
      allAssets = await prisma.asset.findMany({
        where: { isActive: true, market: { in: ["CRYPTO", "STOCK_FUTURES"] } },
        select: { symbol: true, displayName: true, market: true, baseSymbol: true },
        orderBy: { symbol: "asc" },
      });
    }

    // Prioritize Crypto + top high-liquidity Stock Perpetuals (up to 24 assets)
    const PRIORITY_SYMBOLS = new Set([
      "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT",
      "NVDA-PERP", "TSLA-PERP", "META-PERP", "AAPL-PERP", "MSFT-PERP",
      "AMZN-PERP", "GOOGL-PERP", "AMD-PERP", "PLTR-PERP", "COIN-PERP",
      "MSTR-PERP", "MU-PERP", "MRNA-PERP", "NBIS-PERP", "IREN-PERP",
      "ASTS-PERP", "RKLB-PERP", "SPY-PERP", "QQQ-PERP", "NFLX-PERP",
      "AVGO-PERP", "HOOD-PERP", "SOFI-PERP",
    ]);

    const filtered = allAssets.filter((a) => {
      if (marketFilter === "CRYPTO") return a.market === "CRYPTO";
      if (marketFilter === "STOCK_FUTURES") return a.market === "STOCK_FUTURES";
      return a.market === "CRYPTO" || a.market === "STOCK_FUTURES";
    });

    const targetAssets = filtered
      .sort((a, b) => {
        const aPrio = PRIORITY_SYMBOLS.has(a.symbol) ? 0 : 1;
        const bPrio = PRIORITY_SYMBOLS.has(b.symbol) ? 0 : 1;
        if (aPrio !== bPrio) return aPrio - bPrio;
        return a.symbol.localeCompare(b.symbol);
      })
      .slice(0, 22);

    // Order tasks by asset first so Yahoo 60m/2y cache is immediately reused between 1h & 4h
    const tasks: Array<{
      asset: (typeof targetAssets)[number];
      tf: Timeframe;
    }> = [];
    for (const asset of targetAssets) {
      for (const tf of timeframes) {
        tasks.push({ asset, tf });
      }
    }

    const entries: TopWinRateEntry[] = [];
    const BATCH_SIZE = 6;

    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async ({ asset, tf }) => {
          const market = asset.market as MarketType;
          const candles =
            market === "CRYPTO"
              ? await fetchBinanceDeepCandles(
                  asset.symbol,
                  tf,
                  tf === "15m" ? 3000 : tf === "1h" ? 2800 : 2000,
                )
              : await fetchYahooDeepCandles(
                  asset.baseSymbol || asset.symbol.replace(/-PERP$/, ""),
                  tf,
                );

          if (!candles || candles.length < 220) return null;

          const bt = runWalkForwardBacktest(candles, asset.symbol, market, tf, {
            initialCapital: 1000,
            riskPerTradePct: 2,
            minScore,
            defaultRiskReward,
            enableInvalidation,
            maxEvalBars: 2800,
            entryStep: 1,
          });

          const resolvedTrades = bt.wins + bt.losses;
          const closedCount = bt.trades.filter((t) => t.outcome !== "OPEN_END").length;
          const evaluatedSample = enableInvalidation ? closedCount : resolvedTrades;

          if (evaluatedSample < minTrades) {
            return null;
          }

          return {
            symbol: asset.symbol,
            displayName: asset.displayName,
            market: market as "CRYPTO" | "STOCK_FUTURES",
            timeframe: tf,
            winRate: bt.winRate,
            wilsonWinRate: bt.wilsonWinRate,
            sampleQuality: bt.sampleQuality,
            overallPositiveRate: bt.overallPositiveRate,
            profitFactor: bt.profitFactor,
            totalReturnPct: bt.totalReturnPct,
            maxDrawdownPct: bt.maxDrawdownPct,
            totalTrades: bt.totalTrades,
            resolvedTrades,
            wins: bt.wins,
            losses: bt.losses,
            invalidated: bt.invalidated,
            bestTradePct: bt.bestTradePct,
            barsTested: bt.barsTested,
            periodDays: bt.periodDays,
          } satisfies TopWinRateEntry;
        }),
      );

      for (const r of settled) {
        if (r.status === "fulfilled" && r.value) {
          entries.push(r.value);
        }
      }
    }

    entries.sort((a, b) => {
      if (sortBy === "PROFIT_FACTOR") {
        if (b.profitFactor !== a.profitFactor) return b.profitFactor - a.profitFactor;
        if (b.wilsonWinRate !== a.wilsonWinRate) return b.wilsonWinRate - a.wilsonWinRate;
        return b.totalTrades - a.totalTrades;
      }
      if (sortBy === "WIN_RATE") {
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        if (b.totalTrades !== a.totalTrades) return b.totalTrades - a.totalTrades;
        return b.profitFactor - a.profitFactor;
      }
      // Default "WILSON": statistically validated win rate (rewards high win rate + large sample)
      if (b.wilsonWinRate !== a.wilsonWinRate) return b.wilsonWinRate - a.wilsonWinRate;
      if (b.winRate !== a.winRate) return b.winRate - a.winRate;
      if (b.totalTrades !== a.totalTrades) return b.totalTrades - a.totalTrades;
      return b.profitFactor - a.profitFactor;
    });

    const topEntries = entries.slice(0, 45);
    rankCache.set(cacheKey, {
      key: cacheKey,
      fetchedAt: Date.now(),
      scannedPairs: tasks.length,
      entries: topEntries,
    });

    return NextResponse.json(
      {
        scannedPairs: tasks.length,
        entries: topEntries,
        cached: false,
        scannedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error escaneando ranking de Win Rate";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
