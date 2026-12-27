import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { fetchBinanceCandles } from "@/lib/market/binance";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { fetchYahooCandles } from "@/lib/market/yahoo";
import { runWalkForwardBacktest } from "@/lib/quant/backtest";
import { MarketType, Timeframe } from "@/lib/types";

export const dynamic = "force-dynamic";

export interface TopWinRateEntry {
  symbol: string;
  displayName: string;
  market: "CRYPTO" | "STOCK_FUTURES";
  timeframe: Timeframe;
  winRate: number;
  overallPositiveRate: number;
  profitFactor: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  totalTrades: number;
  wins: number;
  losses: number;
  invalidated: number;
  bestTradePct: number;
  barsTested: number;
}

const requestSchema = z.object({
  marketFilter: z.enum(["ALL", "CRYPTO", "STOCK_FUTURES"]).default("ALL"),
  timeframes: z.array(z.enum(["15m", "1h", "4h"])).min(1).default(["15m", "1h", "4h"]),
  minScore: z.number().min(60).max(95).default(78),
  defaultRiskReward: z.number().min(1.2).max(4).default(1.8),
  minTrades: z.number().int().min(1).max(10).default(2),
  enableInvalidation: z.boolean().default(true),
  forceRefresh: z.boolean().default(false),
});

interface CachedRank {
  key: string;
  fetchedAt: number;
  scannedPairs: number;
  entries: TopWinRateEntry[];
}
const rankCache = new Map<string, CachedRank>();
const CACHE_TTL_MS = 10 * 60_000;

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
      enableInvalidation,
      forceRefresh,
    } = parsed.data;

    const cacheKey = `${marketFilter}:${[...timeframes].sort().join(",")}:${minScore}:${defaultRiskReward}:${minTrades}:${enableInvalidation}`;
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

    const targetAssets = allAssets
      .filter((a) => {
        if (marketFilter === "CRYPTO") return a.market === "CRYPTO";
        if (marketFilter === "STOCK_FUTURES") return a.market === "STOCK_FUTURES";
        return a.market === "CRYPTO" || a.market === "STOCK_FUTURES";
      })
      // Keep top 28 most liquid futures so multi-timeframe scan completes in ~4-7s
      .slice(0, 28);

    const tasks: Array<{
      asset: (typeof targetAssets)[number];
      tf: Timeframe;
    }> = [];
    for (const tf of timeframes) {
      for (const asset of targetAssets) {
        tasks.push({ asset, tf });
      }
    }

    const entries: TopWinRateEntry[] = [];
    const BATCH_SIZE = 8;

    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const batch = tasks.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async ({ asset, tf }) => {
          const market = asset.market as MarketType;
          const candles =
            market === "CRYPTO"
              ? await fetchBinanceCandles(asset.symbol, tf, 360)
              : await fetchYahooCandles(
                  asset.baseSymbol || asset.symbol.replace(/-PERP$/, ""),
                  tf,
                  360,
                );

          if (!candles || candles.length < 110) return null;

          const bt = runWalkForwardBacktest(candles, asset.symbol, market, tf, {
            initialCapital: 1000,
            riskPerTradePct: 2,
            minScore,
            defaultRiskReward,
            enableInvalidation,
            maxEvalBars: 160,
          });

          const resolved = bt.wins + bt.losses;
          const totalRelevant = resolved > 0 ? resolved : bt.totalTrades;
          if (bt.totalTrades < minTrades || totalRelevant < minTrades) return null;

          return {
            symbol: asset.symbol,
            displayName: asset.displayName,
            market: market as "CRYPTO" | "STOCK_FUTURES",
            timeframe: tf,
            winRate: bt.winRate,
            overallPositiveRate: bt.overallPositiveRate,
            profitFactor: bt.profitFactor,
            totalReturnPct: bt.totalReturnPct,
            maxDrawdownPct: bt.maxDrawdownPct,
            totalTrades: bt.totalTrades,
            wins: bt.wins,
            losses: bt.losses,
            invalidated: bt.invalidated,
            bestTradePct: bt.bestTradePct,
            barsTested: bt.barsTested,
          } satisfies TopWinRateEntry;
        }),
      );

      for (const r of settled) {
        if (r.status === "fulfilled" && r.value) {
          entries.push(r.value);
        }
      }
    }

    // Rank strictly by highest Win Rate first, then Profit Factor, then number of wins & net return
    entries.sort((a, b) => {
      if (b.winRate !== a.winRate) return b.winRate - a.winRate;
      if (b.profitFactor !== a.profitFactor) return b.profitFactor - a.profitFactor;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return b.totalReturnPct - a.totalReturnPct;
    });

    const topEntries = entries.slice(0, 40);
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
