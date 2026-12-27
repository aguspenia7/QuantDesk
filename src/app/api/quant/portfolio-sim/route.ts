import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchBinanceDeepCandles } from "@/lib/market/binance";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { getCclRate } from "@/lib/market/dolarapi";
import { fetchYahooDeepCandles } from "@/lib/market/yahoo";
import {
  DailyAssetSignal,
  OpportunityAssetInput,
  PortfolioMode,
  runOpportunityPortfolioSimulation,
  scanMacroSignalsForAsset,
} from "@/lib/quant/portfolio-sim";
import { MarketType } from "@/lib/types";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  mode: z.enum(["USD_STOCKS", "CEDEARS_ARS", "USD_GLOBAL"]).default("USD_STOCKS"),
  initialCapital: z.number().min(100).max(500_000_000).default(10_000),
  tranchePct: z.number().min(5).max(50).default(20),
  minOpportunityScore: z.number().min(48).max(82).default(62),
  maxTranchesPerAsset: z.number().int().min(1).max(3).default(2),
  feePerSidePct: z.number().min(0).max(2.5).optional(),
  forceRefresh: z.boolean().default(false),
});

// Explicitly exclude crypto-dependent stocks from pure US Equities & CEDEARs
const CRYPTO_PROXY_BASES = new Set(["COIN", "MSTR", "IREN", "RIOT", "MARA", "CLSK", "HUT"]);

interface UniverseSpec {
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string | null;
  cedearRatio: number | null;
}

function getOpportunityUniverse(mode: PortfolioMode): UniverseSpec[] {
  const bySym = new Map(DEFAULT_ASSETS.map((a) => [a.symbol, a]));
  const pick = (symbols: string[], excludeCryptoProxies: boolean): UniverseSpec[] =>
    symbols
      .map((s) => bySym.get(s))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .filter((a) => {
        if (!excludeCryptoProxies) return true;
        const base = (a.baseSymbol || a.symbol.replace(/(\.CEDEAR|-PERP)$/i, "")).toUpperCase();
        return !CRYPTO_PROXY_BASES.has(base);
      })
      .map((a) => ({
        symbol: a.symbol,
        displayName: a.displayName,
        market: a.market,
        baseSymbol: a.baseSymbol,
        cedearRatio: a.cedearRatio,
      }));

  if (mode === "USD_STOCKS") {
    return pick(
      [
        "NVDA", "META", "GOOGL", "AAPL", "MSFT", "AMZN", "TSLA", "AMD",
        "AVGO", "MU", "PLTR", "MELI", "NFLX", "MRNA", "RKLB", "ASTS",
        "LLY", "KO", "JPM", "SPY", "QQQ",
      ],
      true,
    );
  }

  if (mode === "CEDEARS_ARS") {
    const cedearOrder = [
      "NVDA.CEDEAR", "META.CEDEAR", "GOOGL.CEDEAR", "AAPL.CEDEAR",
      "MSFT.CEDEAR", "AMZN.CEDEAR", "TSLA.CEDEAR", "MELI.CEDEAR",
      "AMD.CEDEAR", "AVGO.CEDEAR", "PLTR.CEDEAR", "NFLX.CEDEAR",
      "KO.CEDEAR", "JPM.CEDEAR", "V.CEDEAR", "BABA.CEDEAR",
      "SPY.CEDEAR", "QQQ.CEDEAR",
    ];
    const picked = pick(cedearOrder, true);
    if (picked.length > 0) return picked;

    return DEFAULT_ASSETS.filter((a) => {
      if (a.market !== "CEDEAR") return false;
      const base = (a.baseSymbol || a.symbol.replace(/\.CEDEAR$/i, "")).toUpperCase();
      return !CRYPTO_PROXY_BASES.has(base);
    })
      .slice(0, 18)
      .map((a) => ({
        symbol: a.symbol,
        displayName: a.displayName,
        market: a.market,
        baseSymbol: a.baseSymbol,
        cedearRatio: a.cedearRatio,
      }));
  }

  // USD_GLOBAL — Crypto + Crypto Proxies + Top US Tech
  return pick(
    [
      "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT",
      "COIN", "MSTR", "NVDA", "META", "GOOGL", "AAPL", "MSFT",
      "AMZN", "TSLA", "AMD", "AVGO", "PLTR", "MELI", "SPY", "QQQ",
    ],
    false,
  );
}

interface UniverseCacheEntry {
  fetchedAt: number;
  assets: OpportunityAssetInput[];
  signals: DailyAssetSignal[];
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
      feePerSidePct,
      forceRefresh,
    } = parsed.data;

    const universe = getOpportunityUniverse(mode);
    const cacheKey = `opp-portfolio:v3:${mode}`;

    const cclQuote = await getCclRate().catch(() => null);
    const cclRate = cclQuote?.venta ?? 1250;

    let cached = !forceRefresh ? universeCache.get(cacheKey) : undefined;
    if (cached && Date.now() - cached.fetchedAt >= CACHE_TTL_MS) {
      cached = undefined;
    }

    let assetsData: OpportunityAssetInput[];
    let allSignals: DailyAssetSignal[];
    let fromCache = false;

    if (cached) {
      assetsData = cached.assets;
      allSignals = cached.signals;
      fromCache = true;
    } else {
      assetsData = [];
      allSignals = [];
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

            const signals = scanMacroSignalsForAsset(assetInput, {
              lookbackDays: 375,
              minBuyScore: 48,
            });

            return { assetInput, signals };
          }),
        );

        for (const r of settled) {
          if (r.status === "fulfilled" && r.value) {
            assetsData.push(r.value.assetInput);
            allSignals.push(...r.value.signals);
          }
        }
      }

      universeCache.set(cacheKey, {
        fetchedAt: Date.now(),
        assets: assetsData,
        signals: allSignals,
      });
    }

    const effectiveFeePct = feePerSidePct ?? (mode === "CEDEARS_ARS" ? 0.5 : 0.1);

    const periods = runOpportunityPortfolioSimulation(assetsData, allSignals, {
      mode,
      initialCapital,
      cclRate,
      tranchePct,
      minOpportunityScore,
      maxTranchesPerAsset,
      cooldownDaysPerAsset: 25,
      feePerSidePct: effectiveFeePct,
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
        feePerSidePct: effectiveFeePct,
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
