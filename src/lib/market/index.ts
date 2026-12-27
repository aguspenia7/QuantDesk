import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { AssetQuote, MarketPricesResponse, MarketType } from "@/lib/types";
import { fetchBinanceTickers } from "./binance";
import { TtlCache } from "./cache";
import { calculateCedearPriceArs } from "./cedears";
import { DEFAULT_ASSETS } from "./default-assets";
import { getCclRate } from "./dolarapi";
import { fetchYahooQuotes } from "./yahoo";

interface CachedDbAsset {
  id: string;
  symbol: string;
  displayName: string;
  market: string;
  baseSymbol: string | null;
  cedearRatio: number | null;
  currency: string;
  isActive: boolean;
  isWatchlist: boolean;
  lastPrice: number | null;
  priceChange24h: number | null;
  lastUpdatedAt: Date | null;
}

const assetListCache = new TtlCache<CachedDbAsset[]>("db-watchlist-assets", 20_000);

export async function getLiveMarketSnapshot(): Promise<MarketPricesResponse> {
  let dbAssets: CachedDbAsset[] | undefined;

  // In public DEMO_MODE on serverless Vercel, read the static 30-asset watchlist in memory (0 DB connections!)
  if (isDemoMode()) {
    dbAssets = DEFAULT_ASSETS;
  } else {
    await ensureSqliteWal();
    dbAssets = assetListCache.get("watchlist");
    if (!dbAssets) {
      try {
        dbAssets = await prisma.asset.findMany({
          where: { isWatchlist: true },
          orderBy: [{ market: "asc" }, { symbol: "asc" }],
        });
        assetListCache.set("watchlist", dbAssets);
      } catch {
        dbAssets = DEFAULT_ASSETS;
      }
    }
  }

  const cryptoSymbols = dbAssets
    .filter((a) => a.market === "CRYPTO")
    .map((a) => a.symbol);

  const yahooSymbols = Array.from(
    new Set(
      dbAssets
        .filter((a) => a.market === "USA" || a.market === "CEDEAR" || a.market === "STOCK_FUTURES")
        .map((a) =>
          a.market === "CEDEAR"
            ? a.baseSymbol || a.symbol.replace(".CEDEAR", "")
            : a.market === "STOCK_FUTURES"
              ? a.baseSymbol || a.symbol.replace(/-PERP$/, "")
              : a.symbol,
        ),
    ),
  );

  const [binanceRes, yahooRes, cclRes] = await Promise.allSettled([
    fetchBinanceTickers(cryptoSymbols),
    fetchYahooQuotes(yahooSymbols),
    getCclRate(),
  ]);

  const binanceMap = binanceRes.status === "fulfilled" ? binanceRes.value : {};
  const yahooMap = yahooRes.status === "fulfilled" ? yahooRes.value : {};
  const ccl = cclRes.status === "fulfilled" ? cclRes.value : null;

  const sources: MarketPricesResponse["sources"] = {
    binance:
      cryptoSymbols.length === 0 || (binanceRes.status === "fulfilled" && Object.keys(binanceMap).length > 0)
        ? "ok"
        : "degraded",
    yahoo:
      yahooSymbols.length === 0 || (yahooRes.status === "fulfilled" && Object.keys(yahooMap).length > 0)
        ? "ok"
        : "degraded",
    dolarapi: ccl && ccl.source !== "fallback" ? "ok" : "degraded",
  };

  const nowIso = new Date().toISOString();

  const assets: AssetQuote[] = dbAssets.map((asset) => {
    const market = asset.market as MarketType;

    if (market === "CRYPTO") {
      const q = binanceMap[asset.symbol];
      return {
        id: asset.id,
        symbol: asset.symbol,
        displayName: asset.displayName,
        market,
        baseSymbol: asset.baseSymbol,
        cedearRatio: null,
        currency: "USDT",
        isActive: asset.isActive,
        isWatchlist: asset.isWatchlist,
        price: q ? q.price : asset.lastPrice,
        change24h: q ? q.change24h : asset.priceChange24h,
        high24h: q?.high24h ?? null,
        low24h: q?.low24h ?? null,
        volume24h: q?.volume24h ?? null,
        updatedAt: q?.updatedAt ?? asset.lastUpdatedAt?.toISOString() ?? null,
      };
    }

    if (market === "STOCK_FUTURES") {
      const underlyingTicker = asset.baseSymbol || asset.symbol.replace(/-PERP$/, "");
      const q = yahooMap[underlyingTicker];
      return {
        id: asset.id,
        symbol: asset.symbol,
        displayName: asset.displayName,
        market,
        baseSymbol: underlyingTicker,
        cedearRatio: null,
        currency: "USDT",
        isActive: asset.isActive,
        isWatchlist: asset.isWatchlist,
        price: q ? q.price : asset.lastPrice,
        change24h: q ? q.change24h : asset.priceChange24h,
        marketState: q?.marketState ?? null,
        high24h: q?.high24h ?? null,
        low24h: q?.low24h ?? null,
        volume24h: q?.volume24h ?? null,
        updatedAt: q?.updatedAt ?? asset.lastUpdatedAt?.toISOString() ?? null,
      };
    }

    if (market === "USA") {
      const q = yahooMap[asset.symbol];
      return {
        id: asset.id,
        symbol: asset.symbol,
        displayName: asset.displayName,
        market,
        baseSymbol: asset.baseSymbol,
        cedearRatio: null,
        currency: "USD",
        isActive: asset.isActive,
        isWatchlist: asset.isWatchlist,
        price: q ? q.price : asset.lastPrice,
        change24h: q ? q.change24h : asset.priceChange24h,
        marketState: q?.marketState ?? null,
        high24h: q?.high24h ?? null,
        low24h: q?.low24h ?? null,
        volume24h: q?.volume24h ?? null,
        updatedAt: q?.updatedAt ?? asset.lastUpdatedAt?.toISOString() ?? null,
      };
    }

    // CEDEAR synthetic pricing in ARS
    const underlyingTicker = asset.baseSymbol || asset.symbol.replace(".CEDEAR", "");
    const underlying = yahooMap[underlyingTicker];
    const ratio = asset.cedearRatio ?? 1;
    const cclVenta = ccl?.venta ?? null;

    let estimatedArs: number | null = asset.lastPrice;
    if (underlying && cclVenta) {
      estimatedArs = calculateCedearPriceArs(underlying.price, cclVenta, ratio);
    }

    return {
      id: asset.id,
      symbol: asset.symbol,
      displayName: asset.displayName,
      market: "CEDEAR",
      baseSymbol: underlyingTicker,
      cedearRatio: ratio,
      currency: "ARS",
      isActive: asset.isActive,
      isWatchlist: asset.isWatchlist,
      price: estimatedArs,
      change24h: underlying ? underlying.change24h : asset.priceChange24h,
      underlyingUsdPrice: underlying?.price ?? null,
      marketState: underlying?.marketState ?? null,
      updatedAt: underlying?.updatedAt ?? asset.lastUpdatedAt?.toISOString() ?? null,
    };
  });

  return {
    ccl,
    assets,
    fetchedAt: nowIso,
    sources,
  };
}
