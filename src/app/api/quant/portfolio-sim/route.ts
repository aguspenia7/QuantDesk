import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchBinanceDeepCandles } from "@/lib/market/binance";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { getCclRate } from "@/lib/market/dolarapi";
import { fetchYahooDeepCandles } from "@/lib/market/yahoo";
import {
  DetectedMacroOpportunity,
  OpportunityAssetInput,
  PortfolioMode,
  runOpportunityPortfolioSimulation,
  scanMacroOpportunitiesForAsset,
} from "@/lib/quant/portfolio-sim";
import { MarketType } from "@/lib/types";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  mode: z.enum(["USD_STOCKS", "CEDEARS_ARS", "USD_GLOBAL"]).default("USD_STOCKS"),
  initialCapital: z.number().min(100).max(500_000_000).default(10_000),
  tranchePct: z.number().min(5).max(50).default(16),
  minOpportunityScore: z.number().min(48).max(82).default(62),
  maxTranchesPerAsset: z.number().int().min(1).max(3).default(2),
  feeBuyPct: z.number().min(0).max(2.5).optional(),
  forceRefresh: z.boolean().default(false),
});

interface UniverseSpec {
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string | null;
  cedearRatio: number | null;
}

function getOpportunityUniverse(mode: PortfolioMode): UniverseSpec[] {
  const bySym = new Map(DEFAULT_ASSETS.map((a) => [a.symbol, a]));
  const pick = (symbols: string[]): UniverseSpec[] =>
    symbols
      .map((s) => bySym.get(s))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((a) => ({
        symbol: a.symbol,
        displayName: a.displayName,
        market: a.market,
        baseSymbol: a.baseSymbol,
        cedearRatio: a.cedearRatio,
      }));

  if (mode === "USD_STOCKS") {
    return pick([
      "NVDA", "META", "GOOGL", "AAPL", "MSFT", "AMZN", "TSLA", "AMD",
      "AVGO", "MU", "PLTR", "MELI", "NFLX", "MRNA", "RKLB", "ASTS",
      "COIN", "SPY", "QQQ", "JPM",
    ]);
  }

  if (mode === "USD_GLOBAL") {
    return pick([
      "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT",
      "NVDA", "META", "GOOGL", "AAPL", "MSFT", "AMZN", "TSLA",
      "AMD", "AVGO", "MU", "PLTR", "MELI", "SPY", "QQQ",
    ]);
  }

  // CEDEARS_ARS — Top 18 Argentine CEDEARs
  const cedearOrder = [
    "NVDA.CEDEAR", "META.CEDEAR", "GOOGL.CEDEAR", "AAPL.CEDEAR",
    "MSFT.CEDEAR", "AMZN.CEDEAR", "TSLA.CEDEAR", "MELI.CEDEAR",
    "AMD.CEDEAR", "AVGO.CEDEAR", "PLTR.CEDEAR", "NFLX.CEDEAR",
    "COIN.CEDEAR", "KO.CEDEAR", "JPM.CEDEAR", "SPY.CEDEAR",
    "QQQ.CEDEAR", "BABA.CEDEAR",
  ];
  const picked = pick(cedearOrder);
  if (picked.length > 0) return picked;

  return DEFAULT_ASSETS.filter((a) => a.market === "CEDEAR")
    .slice(0, 18)
    .map((a) => ({
      symbol: a.symbol,
      displayName: a.displayName,
      market: a.market,
      baseSymbol: a.baseSymbol,
      cedearRatio: a.cedearRatio,
    }));
}

interface UniverseCacheEntry {
  fetchedAt: number;
  assets: OpportunityAssetInput[];
  opportunities: DetectedMacroOpportunity[];
}
const universeCache = new Map<string, UniverseCacheEntry>();
const CACHE_TTL_MS = 15 * 60_000;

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
        { error: "Parámetros inválidos para la cartera simulada." },
        { status: 400 },
      );
    }

    const {
      mode,
      initialCapital,
      tranchePct,
      minOpportunityScore,
      maxTranchesPerAsset,
      feeBuyPct,
      forceRefresh,
    } = parsed.data;

    const universe = getOpportunityUniverse(mode);
    const cacheKey = `opp-portfolio:v2:${mode}`;

    const cclQuote = await getCclRate().catch(() => null);
    const cclRate = cclQuote?.venta ?? 1250;

    let cached = !forceRefresh ? universeCache.get(cacheKey) : undefined;
    if (cached && Date.now() - cached.fetchedAt >= CACHE_TTL_MS) {
      cached = undefined;
    }

    let assetsData: OpportunityAssetInput[];
    let allOpportunities: DetectedMacroOpportunity[];
    let fromCache = false;

    if (cached) {
      assetsData = cached.assets;
      allOpportunities = cached.opportunities;
      fromCache = true;
    } else {
      assetsData = [];
      allOpportunities = [];
      const BATCH_SIZE = 7;

      for (let i = 0; i < universe.length; i += BATCH_SIZE) {
        const batch = universe.slice(i, i + BATCH_SIZE);
        const settled = await Promise.allSettled(
          batch.map(async (spec) => {
            const dailyCandles =
              spec.market === "CRYPTO"
                ? await fetchBinanceDeepCandles(spec.symbol, "1d", 760)
                : await fetchYahooDeepCandles(
                    spec.baseSymbol || spec.symbol.replace(/(-PERP|\.CEDEAR)$/i, ""),
                    "1d",
                    760,
                  );

            if (!dailyCandles || dailyCandles.length < 150) return null;

            const assetInput: OpportunityAssetInput = {
              symbol: spec.symbol,
              displayName: spec.displayName,
              market: spec.market,
              cedearRatio: spec.cedearRatio,
              dailyCandles,
            };

            // Pre-scan down to score >= 48 so user can adjust strictness instantly from cache
            const opps = scanMacroOpportunitiesForAsset(assetInput, {
              lookbackDays: 375,
              minScore: 48,
              cooldownDays: 22,
            });

            return { assetInput, opps };
          }),
        );

        for (const r of settled) {
          if (r.status === "fulfilled" && r.value) {
            assetsData.push(r.value.assetInput);
            allOpportunities.push(...r.value.opps);
          }
        }
      }

      universeCache.set(cacheKey, {
        fetchedAt: Date.now(),
        assets: assetsData,
        opportunities: allOpportunities,
      });
    }

    const effectiveFeePct = feeBuyPct ?? (mode === "CEDEARS_ARS" ? 0.5 : 0.1);

    const periods = runOpportunityPortfolioSimulation(assetsData, allOpportunities, {
      mode,
      initialCapital,
      cclRate,
      tranchePct,
      minOpportunityScore,
      maxTranchesPerAsset,
      cooldownDaysPerAsset: 28,
      feeBuyPct: effectiveFeePct,
    });

    return NextResponse.json(
      {
        mode,
        currency: mode === "CEDEARS_ARS" ? "ARS" : "USD",
        initialCapital,
        cclRate,
        cclSource: cclQuote?.source ?? "fallback",
        tranchePct,
        minOpportunityScore,
        maxTranchesPerAsset,
        feeBuyPct: effectiveFeePct,
        assetsEvaluated: assetsData.map((a) => a.symbol),
        cached: fromCache,
        simulatedAt: new Date().toISOString(),
        periods,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error simulando la cartera de oportunidades";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
