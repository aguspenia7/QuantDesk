import { Candle, Timeframe } from "@/lib/types";
import { TtlCache } from "./cache";

export type StockPerpVenue = "BYBIT_LINEAR" | "HYPERLIQUID_XYZ" | "BYBIT_XSTOCK";

export interface StockPerpQuote {
  baseSymbol: string;
  venue: StockPerpVenue;
  venueSymbol: string;
  price: number;
  change24h: number;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  marketState: "PERP_24_7";
  updatedAt: string;
}

interface VenueSnapshot {
  byBase: Record<string, StockPerpQuote>;
  fetchedAt: number;
}

const snapshotCache = new TtlCache<VenueSnapshot>("stock-perps-snapshot", 8_000);
const candleCache = new TtlCache<Candle[]>("stock-perps-candles", 12_000);
const deepCandleCache = new TtlCache<Candle[]>("stock-perps-deep-candles", 10 * 60_000);

const BYBIT_HOSTS = [
  "https://api.bybit.com",
  "https://api.bytick.com",
];

const BYBIT_INTERVAL_MAP: Record<Timeframe, string> = {
  "1m": "1",
  "5m": "5",
  "15m": "15",
  "1h": "60",
  "4h": "240",
  "1d": "D",
};

const TF_MS_MAP: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
};

// Only map true 1:1 stock aliases (NEVER map index contracts like XYZ100/SP500 to ETFs like QQQ/SPY!)
const HYPERLIQUID_ALIAS_TO_BASE: Record<string, string> = {};

interface BybitTickerRow {
  symbol?: string;
  lastPrice?: string;
  markPrice?: string;
  price24hPcnt?: string;
  highPrice24h?: string;
  lowPrice24h?: string;
  turnover24h?: string;
  volume24h?: string;
}

async function fetchBybitCategoryTickers(
  category: "linear" | "spot",
): Promise<BybitTickerRow[]> {
  for (const host of BYBIT_HOSTS) {
    try {
      const res = await fetch(`${host}/v5/market/tickers?category=${category}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(7_000),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        retCode?: number;
        result?: { list?: BybitTickerRow[] };
      };
      if (json.retCode === 0 && Array.isArray(json.result?.list)) {
        return json.result.list;
      }
    } catch {
      // Try next host
    }
  }
  return [];
}

interface HyperliquidMetaAndCtxs {
  0?: { universe?: Array<{ name?: string }> };
  1?: Array<{
    markPx?: string;
    midPx?: string;
    oraclePx?: string;
    prevDayPx?: string;
    dayNtlVlm?: string;
  }>;
}

async function fetchHyperliquidXyzQuotes(): Promise<Record<string, StockPerpQuote>> {
  const out: Record<string, StockPerpQuote> = {};
  const nowIso = new Date().toISOString();

  try {
    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(7_500),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }),
    });
    if (!res.ok) return out;
    const json = (await res.json()) as HyperliquidMetaAndCtxs;
    const universe = json?.[0]?.universe ?? [];
    const ctxs = json?.[1] ?? [];

    for (let i = 0; i < universe.length; i++) {
      const rawName = universe[i]?.name;
      const ctx = ctxs[i];
      if (!rawName || !ctx) continue;

      const stripped = rawName.includes(":")
        ? rawName.split(":")[1].toUpperCase()
        : rawName.toUpperCase();
      const canonical = HYPERLIQUID_ALIAS_TO_BASE[stripped] ?? stripped;

      const price = Number(ctx.midPx ?? ctx.markPx ?? ctx.oraclePx);
      if (!Number.isFinite(price) || price <= 0) continue;

      const prevDay = Number(ctx.prevDayPx);
      const change24h =
        Number.isFinite(prevDay) && prevDay > 0
          ? ((price - prevDay) / prevDay) * 100
          : 0;
      const vol = Number(ctx.dayNtlVlm);

      out[canonical] = {
        baseSymbol: canonical,
        venue: "HYPERLIQUID_XYZ",
        venueSymbol: rawName, // e.g. "xyz:NVDA"
        price,
        change24h: Number(change24h.toFixed(2)),
        high24h: null,
        low24h: null,
        volume24h: Number.isFinite(vol) ? vol : null,
        marketState: "PERP_24_7",
        updatedAt: nowIso,
      };
    }
  } catch {
    // Non-fatal fallback
  }

  return out;
}

/**
 * Dynamically discovers and fetches live 24/7 Stock Perpetual & xStock prices across:
 * 1. Bybit V5 Linear Perpetuals (`NVDAUSDT`, `NVDAXUSDT`, `TSLAUSDT`, etc.)
 * 2. Hyperliquid HIP-3 `xyz` 24/7 Equity Perpetuals (`xyz:NVDA`, `xyz:TSLA`, `xyz:META`, etc.)
 * 3. Bybit V5 Spot xStocks 24/7 (`NVDAXUSDT`, `TSLAXUSDT`, `AAPLXUSDT`, `SPYXUSDT`, etc.)
 */
async function getOrBuildVenueSnapshot(requestedBases: string[]): Promise<VenueSnapshot> {
  const cached = snapshotCache.get("all");
  if (cached) return cached;

  const baseSet = new Set(requestedBases.map((b) => b.trim().toUpperCase()).filter(Boolean));
  const nowIso = new Date().toISOString();

  const [bybitLinearRes, hlRes, bybitSpotRes] = await Promise.allSettled([
    fetchBybitCategoryTickers("linear"),
    fetchHyperliquidXyzQuotes(),
    fetchBybitCategoryTickers("spot"),
  ]);

  const byBase: Record<string, StockPerpQuote> = {};

  // Layer 3 (lowest priority): Bybit Spot 24/7 xStocks (e.g. NVDAXUSDT -> NVDA)
  if (bybitSpotRes.status === "fulfilled") {
    for (const row of bybitSpotRes.value) {
      const sym = row.symbol?.toUpperCase();
      if (!sym || !sym.endsWith("XUSDT")) continue;
      const base = sym.slice(0, -5); // strip "XUSDT"
      if (baseSet.size > 0 && !baseSet.has(base)) continue;

      const price = Number(row.lastPrice);
      if (!Number.isFinite(price) || price <= 0) continue;

      const pcnt = Number(row.price24hPcnt);
      const high = Number(row.highPrice24h);
      const low = Number(row.lowPrice24h);
      const vol = Number(row.turnover24h ?? row.volume24h);

      byBase[base] = {
        baseSymbol: base,
        venue: "BYBIT_XSTOCK",
        venueSymbol: sym,
        price,
        change24h: Number.isFinite(pcnt) ? Number((pcnt * 100).toFixed(2)) : 0,
        high24h: Number.isFinite(high) ? high : null,
        low24h: Number.isFinite(low) ? low : null,
        volume24h: Number.isFinite(vol) ? vol : null,
        marketState: "PERP_24_7",
        updatedAt: nowIso,
      };
    }
  }

  // Layer 2: Hyperliquid xyz 24/7 Equity Perpetuals (real perpetual contracts trading 24/7!)
  if (hlRes.status === "fulfilled") {
    for (const [base, quote] of Object.entries(hlRes.value)) {
      byBase[base] = quote;
    }
  }

  // Layer 1 (highest priority): Bybit Linear Perpetuals (e.g. NVDAUSDT or NVDAXUSDT)
  if (bybitLinearRes.status === "fulfilled") {
    for (const row of bybitLinearRes.value) {
      const sym = row.symbol?.toUpperCase();
      if (!sym || !sym.endsWith("USDT")) continue;

      let matchedBase: string | null = null;
      const plainBase = sym.slice(0, -4); // e.g. NVDA from NVDAUSDT
      const xBase = sym.endsWith("XUSDT") ? sym.slice(0, -5) : null; // e.g. NVDA from NVDAXUSDT

      if (baseSet.has(plainBase)) {
        matchedBase = plainBase;
      } else if (xBase && baseSet.has(xBase)) {
        matchedBase = xBase;
      }

      if (!matchedBase) continue;

      const price = Number(row.lastPrice ?? row.markPrice);
      if (!Number.isFinite(price) || price <= 0) continue;

      const pcnt = Number(row.price24hPcnt);
      const high = Number(row.highPrice24h);
      const low = Number(row.lowPrice24h);
      const vol = Number(row.turnover24h ?? row.volume24h);

      byBase[matchedBase] = {
        baseSymbol: matchedBase,
        venue: "BYBIT_LINEAR",
        venueSymbol: sym,
        price,
        change24h: Number.isFinite(pcnt) ? Number((pcnt * 100).toFixed(2)) : 0,
        high24h: Number.isFinite(high) ? high : null,
        low24h: Number.isFinite(low) ? low : null,
        volume24h: Number.isFinite(vol) ? vol : null,
        marketState: "PERP_24_7",
        updatedAt: nowIso,
      };
    }
  }

  const snap: VenueSnapshot = { byBase, fetchedAt: Date.now() };
  snapshotCache.set("all", snap, 8_000);
  return snap;
}

export async function fetchStockPerpQuotes(
  baseSymbols: string[],
  referenceYahooPrices?: Record<string, number>,
): Promise<Record<string, StockPerpQuote>> {
  const normalized = Array.from(
    new Set(baseSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
  );
  if (normalized.length === 0) return {};

  const snap = await getOrBuildVenueSnapshot(normalized);
  const result: Record<string, StockPerpQuote> = {};
  for (const base of normalized) {
    const q = snap.byBase[base];
    if (!q) continue;

    // Critical sanity check: reject crypto ticker collisions (e.g. APPUSDT crypto $0.004 vs AppLovin $500)
    // or index-vs-ETF mismatches (> 18% deviation from Yahoo reference price)
    const refPx = referenceYahooPrices?.[base];
    if (typeof refPx === "number" && refPx > 0) {
      const deviation = Math.abs(q.price - refPx) / refPx;
      if (deviation > 0.18) {
        continue;
      }
    }

    result[base] = q;
  }
  return result;
}

async function fetchBybitKlines(
  category: "linear" | "spot",
  venueSymbol: string,
  timeframe: Timeframe,
  limit = 500,
): Promise<Candle[]> {
  const interval = BYBIT_INTERVAL_MAP[timeframe];
  const capped = Math.min(1000, Math.max(50, limit));

  for (const host of BYBIT_HOSTS) {
    try {
      const url = `${host}/v5/market/kline?category=${category}&symbol=${encodeURIComponent(venueSymbol)}&interval=${interval}&limit=${capped}`;
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        retCode?: number;
        result?: { list?: string[][] };
      };
      if (json.retCode !== 0 || !Array.isArray(json.result?.list)) continue;

      // Bybit returns newest-first -> reverse to strictly ascending timestamps
      const rows = json.result.list.slice().reverse();
      const candles: Candle[] = [];
      let prevTime = -1;
      for (const r of rows) {
        const time = Math.floor(Number(r[0]) / 1000);
        const open = Number(r[1]);
        const high = Number(r[2]);
        const low = Number(r[3]);
        const close = Number(r[4]);
        const volume = Number(r[5]);
        if (
          !Number.isFinite(time) ||
          !Number.isFinite(open) ||
          !Number.isFinite(high) ||
          !Number.isFinite(low) ||
          !Number.isFinite(close) ||
          time <= prevTime
        ) {
          continue;
        }
        prevTime = time;
        candles.push({
          time,
          open,
          high,
          low,
          close,
          volume: Number.isFinite(volume) ? volume : 0,
        });
      }
      if (candles.length > 0) return candles;
    } catch {
      // Try next host
    }
  }
  return [];
}

async function fetchHyperliquidKlines(
  venueSymbol: string,
  timeframe: Timeframe,
  limit = 500,
): Promise<Candle[]> {
  try {
    const endTime = Date.now();
    const startTime = endTime - Math.min(4500, limit + 10) * TF_MS_MAP[timeframe];

    const res = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(8_500),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        type: "candleSnapshot",
        req: {
          coin: venueSymbol,
          interval: timeframe,
          startTime,
          endTime,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      t?: number;
      o?: string;
      h?: string;
      l?: string;
      c?: string;
      v?: string;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return [];

    const candles: Candle[] = [];
    let prevTime = -1;
    for (const r of rows) {
      const time = Math.floor(Number(r.t) / 1000);
      const open = Number(r.o);
      const high = Number(r.h);
      const low = Number(r.l);
      const close = Number(r.c);
      const volume = Number(r.v);
      if (
        !Number.isFinite(time) ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close) ||
        time <= prevTime
      ) {
        continue;
      }
      prevTime = time;
      candles.push({
        time,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) ? volume : 0,
      });
    }
    return candles.slice(-limit);
  } catch {
    return [];
  }
}

/**
 * Fetches live 24/7 candlestick history for a Stock Perpetual from Bybit Linear /
 * Hyperliquid `xyz` Perp / Bybit Spot xStock. Returns `null` if the ticker is not
 * listed on any 24/7 venue so callers can gracefully fall back to Yahoo Finance.
 */
export async function fetchStockPerpCandles(
  baseSymbol: string,
  timeframe: Timeframe,
  limit = 500,
  referencePrice?: number,
): Promise<{ candles: Candle[]; venue: StockPerpVenue; venueSymbol: string } | null> {
  const cleanBase = baseSymbol.trim().toUpperCase().replace(/-PERP$/i, "");
  const cacheKey = `perp-kline:${cleanBase}:${timeframe}:${limit}`;
  const snap = await getOrBuildVenueSnapshot([cleanBase]);
  const quote = snap.byBase[cleanBase];
  if (!quote) return null;

  // Reject price mismatches / crypto ticker collisions
  if (typeof referencePrice === "number" && referencePrice > 0) {
    const dev = Math.abs(quote.price - referencePrice) / referencePrice;
    if (dev > 0.18) return null;
  }

  const cached = candleCache.get(cacheKey);
  if (cached && cached.length > 0) {
    return { candles: cached, venue: quote.venue, venueSymbol: quote.venueSymbol };
  }

  let candles: Candle[] = [];
  if (quote.venue === "BYBIT_LINEAR") {
    candles = await fetchBybitKlines("linear", quote.venueSymbol, timeframe, limit);
  } else if (quote.venue === "HYPERLIQUID_XYZ") {
    candles = await fetchHyperliquidKlines(quote.venueSymbol, timeframe, limit);
  } else if (quote.venue === "BYBIT_XSTOCK") {
    candles = await fetchBybitKlines("spot", quote.venueSymbol, timeframe, limit);
  }

  if (candles.length < 25) return null;

  const ttl =
    timeframe === "1m"
      ? 6_000
      : timeframe === "5m"
        ? 10_000
        : timeframe === "15m"
          ? 12_000
          : 25_000;
  candleCache.set(cacheKey, candles, ttl);
  return { candles, venue: quote.venue, venueSymbol: quote.venueSymbol };
}

/**
 * Deep 24/7 candle fetcher for backtesting stock perpetuals (uses Hyperliquid up to 3,500 bars
 * or Bybit up to 1,000 bars when available).
 */
export async function fetchStockPerpDeepCandles(
  baseSymbol: string,
  timeframe: Timeframe,
  totalBars = 2400,
): Promise<Candle[] | null> {
  const cleanBase = baseSymbol.trim().toUpperCase().replace(/-PERP$/i, "");
  const cacheKey = `perp-deep:${cleanBase}:${timeframe}:${totalBars}`;
  const cached = deepCandleCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  const snap = await getOrBuildVenueSnapshot([cleanBase]);
  const quote = snap.byBase[cleanBase];
  if (!quote) return null;

  let candles: Candle[] = [];
  if (quote.venue === "HYPERLIQUID_XYZ") {
    candles = await fetchHyperliquidKlines(quote.venueSymbol, timeframe, totalBars);
  } else if (quote.venue === "BYBIT_LINEAR") {
    candles = await fetchBybitKlines("linear", quote.venueSymbol, timeframe, Math.min(1000, totalBars));
  } else if (quote.venue === "BYBIT_XSTOCK") {
    candles = await fetchBybitKlines("spot", quote.venueSymbol, timeframe, Math.min(1000, totalBars));
  }

  if (candles.length < 220) return null;
  deepCandleCache.set(cacheKey, candles, 10 * 60_000);
  return candles;
}
