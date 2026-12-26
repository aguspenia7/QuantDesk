import { prisma } from "@/lib/db";

export interface CryptoWhaleMove {
  externalKey: string;
  category: "CRYPTO_WHALE";
  whaleId: "BINANCE_SPOT" | "BINANCE_FUTURES" | "BYBIT_FUTURES";
  whaleName: string;
  symbol: string;
  assetName: string;
  action: "BUY" | "SELL";
  instrument: "SPOT" | "FUTUROS";
  usdValue: number;
  sharesOrQty: number;
  changePercent: null;
  portfolioWeight: null;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: Date;
}

interface RawBinanceAggTrade {
  a: number; // agg trade id
  p: string; // price
  q: string; // quantity
  T: number; // timestamp ms
  m: boolean; // true => aggressive taker SELL, false => aggressive taker BUY
}

interface BybitRecentTradeResponse {
  retCode?: number;
  result?: {
    list?: Array<{
      execId: string;
      symbol: string;
      price: string;
      size: string;
      side: "Buy" | "Sell";
      time: string;
    }>;
  };
}

const MIN_WHALE_TRADE_USD = 10_000_000;

function formatUsdShort(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  return `$${(v / 1_000).toFixed(0)}K`;
}

function aggregateSweeps(
  trades: Array<{ id: string; price: number; qty: number; ts: number; side: "BUY" | "SELL" }>,
  windowMs = 5000,
) {
  const buckets = new Map<
    string,
    {
      side: "BUY" | "SELL";
      usdTotal: number;
      qtyTotal: number;
      avgPrice: number;
      ts: number;
      firstId: string;
    }
  >();

  for (const t of trades) {
    if (!Number.isFinite(t.price) || !Number.isFinite(t.qty) || t.price <= 0 || t.qty <= 0) {
      continue;
    }
    const usd = t.price * t.qty;
    const bucket = Math.floor(t.ts / windowMs);
    const key = `${bucket}:${t.side}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.usdTotal += usd;
      existing.qtyTotal += t.qty;
      existing.avgPrice = existing.usdTotal / existing.qtyTotal;
    } else {
      buckets.set(key, {
        side: t.side,
        usdTotal: usd,
        qtyTotal: t.qty,
        avgPrice: t.price,
        ts: t.ts,
        firstId: t.id,
      });
    }
  }

  return Array.from(buckets.values())
    .filter((b) => b.usdTotal >= MIN_WHALE_TRADE_USD)
    .sort((a, b) => b.usdTotal - a.usdTotal)
    .slice(0, 3);
}

/**
 * Tracks ONLY mega institutional Crypto Whale executions (>= $10,000,000 USD)
 * on Spot (Binance Spot) and Perpetual Futures (Binance Futures & Bybit Linear).
 * Zero wallet-to-wallet transfers and zero sub-$10M noise.
 */
export async function fetchCryptoWhaleMoves(): Promise<CryptoWhaleMove[]> {
  const moves: CryptoWhaleMove[] = [];

  const cryptoAssets = await prisma.asset.findMany({
    where: { market: "CRYPTO", isActive: true },
    select: { symbol: true, displayName: true },
  });

  const targetPairs =
    cryptoAssets.length > 0
      ? cryptoAssets
      : [
          { symbol: "BTCUSDT", displayName: "Bitcoin" },
          { symbol: "ETHUSDT", displayName: "Ethereum" },
          { symbol: "SOLUSDT", displayName: "Solana" },
          { symbol: "BNBUSDT", displayName: "BNB" },
          { symbol: "XRPUSDT", displayName: "XRP" },
          { symbol: "LINKUSDT", displayName: "Chainlink" },
        ];

  await Promise.allSettled(
    targetPairs.slice(0, 8).map(async (asset) => {
      const base = asset.symbol.replace(/USDT$/, "");

      // 1. Binance Spot Whale Executions (>= $500K USD, using geo-unrestricted data-api mirror)
      try {
        const res = await fetch(
          `https://data-api.binance.vision/api/v3/aggTrades?symbol=${encodeURIComponent(asset.symbol)}&limit=1000`,
          { cache: "no-store", signal: AbortSignal.timeout(7_000) },
        );
        if (res.ok) {
          const raw = (await res.json()) as RawBinanceAggTrade[];
          const sweeps = aggregateSweeps(
            raw.map((t) => ({
              id: String(t.a),
              price: Number(t.p),
              qty: Number(t.q),
              ts: t.T,
              side: t.m ? "SELL" : "BUY",
            })),
          );

          for (const sw of sweeps) {
            const qtyLabel = sw.qtyTotal >= 100 ? sw.qtyTotal.toFixed(1) : sw.qtyTotal.toFixed(3);
            const verb = sw.side === "BUY" ? "compra Spot masiva" : "venta Spot masiva";
            moves.push({
              externalKey: `BINSPOT:${asset.symbol}:${sw.firstId}`,
              category: "CRYPTO_WHALE",
              whaleId: "BINANCE_SPOT",
              whaleName: "Ballena Spot (Binance)",
              symbol: asset.symbol,
              assetName: asset.displayName,
              action: sw.side,
              instrument: "SPOT",
              usdValue: Number(sw.usdTotal.toFixed(2)),
              sharesOrQty: Number(sw.qtyTotal.toFixed(4)),
              changePercent: null,
              portfolioWeight: null,
              summary: `Ballena ejecutó ${verb} de ${qtyLabel} ${base} (${formatUsdShort(sw.usdTotal)}) a $${sw.avgPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
              details: {
                exchange: "Binance Spot",
                venueType: "SPOT",
                avgPrice: sw.avgPrice,
              },
              occurredAt: new Date(sw.ts),
            });
          }
        }
      } catch {
        // Non-fatal
      }

      // 2. Binance USD-M Perpetual Futures Whale Executions (>= $500K USD)
      try {
        const res = await fetch(
          `https://fapi.binance.com/fapi/v1/aggTrades?symbol=${encodeURIComponent(asset.symbol)}&limit=1000`,
          { cache: "no-store", signal: AbortSignal.timeout(7_000) },
        );
        if (res.ok) {
          const raw = (await res.json()) as RawBinanceAggTrade[];
          const sweeps = aggregateSweeps(
            raw.map((t) => ({
              id: String(t.a),
              price: Number(t.p),
              qty: Number(t.q),
              ts: t.T,
              side: t.m ? "SELL" : "BUY",
            })),
          );

          for (const sw of sweeps) {
            const qtyLabel = sw.qtyTotal >= 100 ? sw.qtyTotal.toFixed(1) : sw.qtyTotal.toFixed(3);
            const verb =
              sw.side === "BUY"
                ? "entrada agresiva LONG en Futuros"
                : "entrada agresiva SHORT en Futuros";
            moves.push({
              externalKey: `BINFUT:${asset.symbol}:${sw.firstId}`,
              category: "CRYPTO_WHALE",
              whaleId: "BINANCE_FUTURES",
              whaleName: "Ballena Futuros (Binance Perp)",
              symbol: asset.symbol,
              assetName: asset.displayName,
              action: sw.side,
              instrument: "FUTUROS",
              usdValue: Number(sw.usdTotal.toFixed(2)),
              sharesOrQty: Number(sw.qtyTotal.toFixed(4)),
              changePercent: null,
              portfolioWeight: null,
              summary: `Ballena abrió ${verb} por ${qtyLabel} ${base} (${formatUsdShort(sw.usdTotal)}) a $${sw.avgPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
              details: {
                exchange: "Binance Futures",
                venueType: "FUTUROS",
                avgPrice: sw.avgPrice,
              },
              occurredAt: new Date(sw.ts),
            });
          }
        }
      } catch {
        // Non-fatal
      }

      // 3. Bybit Linear Perpetual Futures Whale Executions (>= $500K USD)
      try {
        const res = await fetch(
          `https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=${encodeURIComponent(asset.symbol)}&limit=1000`,
          { cache: "no-store", signal: AbortSignal.timeout(7_000) },
        );
        if (res.ok) {
          const json = (await res.json()) as BybitRecentTradeResponse;
          const list = json.result?.list ?? [];
          const sweeps = aggregateSweeps(
            list.map((t) => ({
              id: t.execId,
              price: Number(t.price),
              qty: Number(t.size),
              ts: Number(t.time),
              side: t.side === "Buy" ? "BUY" : "SELL",
            })),
          );

          for (const sw of sweeps) {
            const qtyLabel = sw.qtyTotal >= 100 ? sw.qtyTotal.toFixed(1) : sw.qtyTotal.toFixed(3);
            const verb =
              sw.side === "BUY"
                ? "compra agresiva LONG en Futuros Bybit"
                : "venta agresiva SHORT en Futuros Bybit";
            moves.push({
              externalKey: `BYBITFUT:${asset.symbol}:${sw.firstId}`,
              category: "CRYPTO_WHALE",
              whaleId: "BYBIT_FUTURES",
              whaleName: "Ballena Futuros (Bybit Perp)",
              symbol: asset.symbol,
              assetName: asset.displayName,
              action: sw.side,
              instrument: "FUTUROS",
              usdValue: Number(sw.usdTotal.toFixed(2)),
              sharesOrQty: Number(sw.qtyTotal.toFixed(4)),
              changePercent: null,
              portfolioWeight: null,
              summary: `Ballena ejecutó ${verb} por ${qtyLabel} ${base} (${formatUsdShort(sw.usdTotal)}) a $${sw.avgPrice.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
              details: {
                exchange: "Bybit Linear Futures",
                venueType: "FUTUROS",
                avgPrice: sw.avgPrice,
              },
              occurredAt: new Date(sw.ts),
            });
          }
        }
      } catch {
        // Non-fatal
      }
    }),
  );

  return moves;
}
