import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { computeTechnicalAnalysis, TechnicalAnalysisResult } from "@/lib/quant";
import { Candle, MarketType, Timeframe } from "@/lib/types";
import { fetchBinanceCandles } from "./binance";
import { TtlCache } from "./cache";
import { convertCandlesToCedearArs } from "./cedears";
import { findDefaultAsset, resolveCanonicalSymbol } from "./default-assets";
import { getCclRate } from "./dolarapi";
import { fetchStockPerpCandles } from "./stock-perps";
import { fetchYahooCandles, fetchYahooQuotes } from "./yahoo";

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
  dataSourceLabel?: string | null;
  candles: Candle[];
  analysis: TechnicalAnalysisResult;
  fetchedAt: string;
}

export async function getMarketCandlesWithAnalysis(
  symbol: string,
  timeframe: Timeframe,
  requestedMode: "usd" | "ars" = "usd",
): Promise<MarketCandlesPayload> {
  const cleanSymbol = resolveCanonicalSymbol(symbol);

  let dbAsset: CachedAssetMeta | undefined = assetMetaCache.get(cleanSymbol);

  // Zero-DB lookup for default assets in public DEMO_MODE (eliminates serverless Postgres pool exhaustion)
  if (!dbAsset && isDemoMode()) {
    const def = findDefaultAsset(cleanSymbol);
    if (def) {
      dbAsset = def;
      assetMetaCache.set(cleanSymbol, dbAsset);
    }
  }

  if (!dbAsset) {
    await ensureSqliteWal();
    try {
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
      if (found) {
        dbAsset = found;
        assetMetaCache.set(cleanSymbol, dbAsset);
      }
    } catch {
      // Fall through to default/dynamic resolver
    }
  }

  // Always check DEFAULT_ASSETS if not found in DB (fixes newly added assets like RKLB-PERP / SPCX)
  if (!dbAsset) {
    const def = findDefaultAsset(cleanSymbol);
    if (def) {
      dbAsset = def;
      assetMetaCache.set(cleanSymbol, dbAsset);
    }
  }

  // Final dynamic fallback so any valid stock/perp/crypto ticker (from News/Whales/URL) opens smoothly
  if (!dbAsset && /^[A-Z0-9.\-]{1,18}$/.test(cleanSymbol)) {
    const inferredMarket: MarketType = cleanSymbol.endsWith("-PERP")
      ? "STOCK_FUTURES"
      : cleanSymbol.endsWith(".CEDEAR")
        ? "CEDEAR"
        : cleanSymbol.endsWith("USDT")
          ? "CRYPTO"
          : "USA";
    const inferredBase = cleanSymbol.replace(/(-PERP|\.CEDEAR|USDT)$/i, "") || cleanSymbol;
    dbAsset = {
      id: `dynamic-${cleanSymbol.toLowerCase()}`,
      symbol: cleanSymbol,
      displayName: cleanSymbol,
      market: inferredMarket,
      baseSymbol: inferredBase,
      cedearRatio: null,
      currency:
        inferredMarket === "CRYPTO" || inferredMarket === "STOCK_FUTURES"
          ? "USDT"
          : inferredMarket === "CEDEAR"
            ? "ARS"
            : "USD",
    };
  }

  if (!dbAsset) {
    throw new Error(`Activo ${cleanSymbol} no encontrado`);
  }

  const market = dbAsset.market as MarketType;
  let candles: Candle[] = [];
  let cclRate: number | null = null;
  let displayMode: "usd" | "ars" = "usd";
  let displayCurrency: "USDT" | "USD" | "ARS" = dbAsset.currency as "USDT" | "USD" | "ARS";
  let dataSourceLabel: string | null = null;

  if (market === "CRYPTO") {
    candles = await fetchBinanceCandles(dbAsset.symbol, timeframe, 500);
    displayCurrency = "USDT";
    dataSourceLabel = "Binance 24/7";
  } else if (market === "STOCK_FUTURES") {
    const underlyingTicker = dbAsset.baseSymbol || dbAsset.symbol.replace(/-PERP$/, "");
    // Validate 24/7 Perp price against Yahoo reference close to prevent crypto-ticker collisions!
    const refMap: Record<string, { price?: number }> = await fetchYahooQuotes([
      underlyingTicker,
    ]).catch((): Record<string, { price?: number }> => ({}));
    const refPx = refMap[underlyingTicker.toUpperCase()]?.price;
    const perpRes = await fetchStockPerpCandles(underlyingTicker, timeframe, 500, refPx);
    if (perpRes && perpRes.candles.length >= 25) {
      candles = perpRes.candles;
      dataSourceLabel =
        perpRes.venue === "BYBIT_LINEAR"
          ? `Bybit Perp 24/7 (${perpRes.venueSymbol})`
          : perpRes.venue === "HYPERLIQUID_XYZ"
            ? `Hyperliquid Perp 24/7 (${perpRes.venueSymbol})`
            : `Bybit xStock 24/7 (${perpRes.venueSymbol})`;
    } else {
      candles = await fetchYahooCandles(underlyingTicker, timeframe, 500);
      dataSourceLabel = "Yahoo Finance (Horario Bolsa USA)";
    }
    displayCurrency = "USDT";
  } else if (market === "USA") {
    candles = await fetchYahooCandles(dbAsset.symbol, timeframe, 500);
    displayCurrency = "USD";
    dataSourceLabel = "Bolsa USA (Yahoo Finance)";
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
    dataSourceLabel,
    candles,
    analysis,
    fetchedAt: new Date().toISOString(),
  };
}
