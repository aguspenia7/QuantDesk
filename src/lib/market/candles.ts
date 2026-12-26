import { ensureSqliteWal, prisma } from "@/lib/db";
import { computeTechnicalAnalysis, TechnicalAnalysisResult } from "@/lib/quant";
import { Candle, MarketType, Timeframe } from "@/lib/types";
import { fetchBinanceCandles } from "./binance";
import { TtlCache } from "./cache";
import { convertCandlesToCedearArs } from "./cedears";
import { getCclRate } from "./dolarapi";
import { fetchYahooCandles } from "./yahoo";

interface CachedAssetMeta {
  id: string;
  symbol: string;
  displayName: string;
  market: string;
  baseSymbol: string | null;
  cedearRatio: number | null;
  currency: string;
}

const assetMetaCache = new TtlCache<CachedAssetMeta>("db-asset-meta", 60_000);

export interface MarketCandlesPayload {
  asset: {
    id: string;
    symbol: string;
    displayName: string;
    market: MarketType;
    baseSymbol: string | null;
    cedearRatio: number | null;
    currency: "USDT" | "USD" | "ARS";
  };
  timeframe: Timeframe;
  displayMode: "usd" | "ars";
  displayCurrency: "USDT" | "USD" | "ARS";
  cclRate: number | null;
  candles: Candle[];
  analysis: TechnicalAnalysisResult;
  fetchedAt: string;
}

export async function getMarketCandlesWithAnalysis(
  symbol: string,
  timeframe: Timeframe,
  requestedMode: "usd" | "ars" = "usd",
): Promise<MarketCandlesPayload> {
  await ensureSqliteWal();
  const cleanSymbol = symbol.trim().toUpperCase();

  let dbAsset = assetMetaCache.get(cleanSymbol);
  if (!dbAsset) {
    const found = await prisma.asset.findUnique({
      where: { symbol: cleanSymbol },
      select: {
        id: true,
        symbol: true,
        displayName: true,
        market: true,
        baseSymbol: true,
        cedearRatio: true,
        currency: true,
      },
    });
    if (!found) {
      throw new Error(`Activo ${cleanSymbol} no encontrado`);
    }
    dbAsset = found;
    assetMetaCache.set(cleanSymbol, dbAsset);
  }

  const market = dbAsset.market as MarketType;
  let candles: Candle[] = [];
  let cclRate: number | null = null;
  let displayMode: "usd" | "ars" = "usd";
  let displayCurrency: "USDT" | "USD" | "ARS" = dbAsset.currency as "USDT" | "USD" | "ARS";

  if (market === "CRYPTO") {
    candles = await fetchBinanceCandles(dbAsset.symbol, timeframe, 500);
    displayCurrency = "USDT";
  } else if (market === "USA") {
    candles = await fetchYahooCandles(dbAsset.symbol, timeframe, 500);
    displayCurrency = "USD";
  } else {
    // CEDEAR: fetch underlying US stock candles + live CCL
    const underlyingTicker = dbAsset.baseSymbol || dbAsset.symbol.replace(".CEDEAR", "");
    const [rawCandles, ccl] = await Promise.all([
      fetchYahooCandles(underlyingTicker, timeframe, 500),
      getCclRate(),
    ]);
    cclRate = ccl?.venta ?? null;

    if (requestedMode === "ars" && cclRate && dbAsset.cedearRatio) {
      candles = convertCandlesToCedearArs(rawCandles, cclRate, dbAsset.cedearRatio);
      displayMode = "ars";
      displayCurrency = "ARS";
    } else {
      candles = rawCandles;
      displayMode = "usd";
      displayCurrency = "USD";
    }
  }

  const analysis = computeTechnicalAnalysis(candles);

  return {
    asset: {
      id: dbAsset.id,
      symbol: dbAsset.symbol,
      displayName: dbAsset.displayName,
      market,
      baseSymbol: dbAsset.baseSymbol,
      cedearRatio: dbAsset.cedearRatio,
      currency: dbAsset.currency as "USDT" | "USD" | "ARS",
    },
    timeframe,
    displayMode,
    displayCurrency,
    cclRate,
    candles,
    analysis,
    fetchedAt: new Date().toISOString(),
  };
}
