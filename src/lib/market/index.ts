import { ensureSqliteWal, prisma } from "@/lib/db";
import { AssetQuote, MarketPricesResponse, MarketType } from "@/lib/types";
import { fetchBinanceTickers } from "./binance";
import { calculateCedearPriceArs } from "./cedears";
import { getCclRate } from "./dolarapi";
import { fetchYahooQuotes } from "./yahoo";

export async function getLiveMarketSnapshot(): Promise<MarketPricesResponse> {
  await ensureSqliteWal();

  const dbAssets = await prisma.asset.findMany({
    where: { isWatchlist: true },
    orderBy: [{ market: "asc" }, { symbol: "asc" }],
  });

  const cryptoSymbols = dbAssets
    .filter((a) => a.market === "CRYPTO")
    .map((a) => a.symbol);

  const yahooSymbols = Array.from(
    new Set(
      dbAssets
        .filter((a) => a.market === "USA" || a.market === "CEDEAR")
        .map((a) => (a.market === "CEDEAR" ? a.baseSymbol || a.symbol.replace(".CEDEAR", "") : a.symbol)),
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
  const dbUpdates: Promise<unknown>[] = [];

  const assets: AssetQuote[] = dbAssets.map((asset) => {
    const market = asset.market as MarketType;

    if (market === "CRYPTO") {
      const q = binanceMap[asset.symbol];
      const price = q ? q.price : asset.lastPrice;
      const change24h = q ? q.change24h : asset.priceChange24h;

      if (q) {
        dbUpdates.push(
          prisma.asset
            .update({
              where: { id: asset.id },
              data: {
                lastPrice: q.price,
                priceChange24h: q.change24h,
                lastUpdatedAt: new Date(),
              },
            })
            .catch(() => {}),
        );
      }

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
        price,
        change24h,
        high24h: q?.high24h ?? null,
        low24h: q?.low24h ?? null,
        volume24h: q?.volume24h ?? null,
        updatedAt: q?.updatedAt ?? asset.lastUpdatedAt?.toISOString() ?? null,
      };
    }

    if (market === "USA") {
      const q = yahooMap[asset.symbol];
      const price = q ? q.price : asset.lastPrice;
      const change24h = q ? q.change24h : asset.priceChange24h;

      if (q) {
        dbUpdates.push(
          prisma.asset
            .update({
              where: { id: asset.id },
              data: {
                lastPrice: q.price,
                priceChange24h: q.change24h,
                lastUpdatedAt: new Date(),
              },
            })
            .catch(() => {}),
        );
      }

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
        price,
        change24h,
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
      dbUpdates.push(
        prisma.asset
          .update({
            where: { id: asset.id },
            data: {
              lastPrice: estimatedArs,
              priceChange24h: underlying.change24h,
              lastUpdatedAt: new Date(),
            },
          })
          .catch(() => {}),
      );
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

  // Fire-and-forget cache persistence into SQLite
  void Promise.allSettled(dbUpdates);

  return {
    ccl,
    assets,
    fetchedAt: nowIso,
    sources,
  };
}
