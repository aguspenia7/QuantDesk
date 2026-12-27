import { Candle, Timeframe } from "@/lib/types";
import { TtlCache } from "./cache";

export interface YahooStockQuote {
  symbol: string;
  displayName?: string;
  price: number;
  change24h: number;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  marketState: string | null;
  updatedAt: string;
}

const quoteCache = new TtlCache<YahooStockQuote>("yahoo-quotes", 45_000);
const candleCache = new TtlCache<Candle[]>("yahoo-candles", 60_000);

const YAHOO_HOSTS = [
  "https://query1.finance.yahoo.com",
  "https://query2.finance.yahoo.com",
];

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json",
};

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        regularMarketPrice?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        regularMarketTime?: number;
        currentTradingPeriod?: {
          regular?: { start?: number; end?: number };
          pre?: { start?: number; end?: number };
          post?: { start?: number; end?: number };
        };
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

function inferMarketState(meta: NonNullable<NonNullable<YahooChartResponse["chart"]>["result"]>[0]["meta"]): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const periods = meta?.currentTradingPeriod;
  if (periods?.regular?.start && periods?.regular?.end) {
    if (nowSec >= periods.regular.start && nowSec <= periods.regular.end) return "REGULAR";
  }
  if (periods?.pre?.start && periods?.pre?.end) {
    if (nowSec >= periods.pre.start && nowSec <= periods.pre.end) return "PRE";
  }
  if (periods?.post?.start && periods?.post?.end) {
    if (nowSec >= periods.post.start && nowSec <= periods.post.end) return "POST";
  }
  return "CLOSED";
}

async function fetchSingleYahooQuote(symbol: string): Promise<YahooStockQuote | null> {
  const clean = symbol.trim().toUpperCase();

  for (const host of YAHOO_HOSTS) {
    try {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(clean)}?interval=1d&range=5d`;
      const res = await fetch(url, {
        cache: "no-store",
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(7_000),
      });

      if (!res.ok) continue;

      const json = (await res.json()) as YahooChartResponse;
      const item = json.chart?.result?.[0];
      const meta = item?.meta;
      if (!meta || typeof meta.regularMarketPrice !== "number") continue;

      const price = meta.regularMarketPrice;
      const rawCloses = item?.indicators?.quote?.[0]?.close ?? [];
      const validCloses = rawCloses.filter((v): v is number => typeof v === "number" && Number.isFinite(v));

      let prevClose: number | undefined = meta.previousClose;
      if (typeof prevClose !== "number" || !Number.isFinite(prevClose) || prevClose <= 0) {
        if (validCloses.length >= 2) {
          prevClose = validCloses[validCloses.length - 2];
        } else {
          prevClose = meta.chartPreviousClose;
        }
      }

      const change24h =
        typeof prevClose === "number" && Number.isFinite(prevClose) && prevClose > 0
          ? ((price - prevClose) / prevClose) * 100
          : 0;

      const parsed: YahooStockQuote = {
        symbol: (meta.symbol || clean).toUpperCase(),
        displayName: meta.shortName || meta.longName || clean,
        price,
        change24h,
        high24h: typeof meta.regularMarketDayHigh === "number" ? meta.regularMarketDayHigh : null,
        low24h: typeof meta.regularMarketDayLow === "number" ? meta.regularMarketDayLow : null,
        volume24h: typeof meta.regularMarketVolume === "number" ? meta.regularMarketVolume : null,
        marketState: inferMarketState(meta),
        updatedAt: new Date().toISOString(),
      };

      quoteCache.set(clean, parsed);
      return parsed;
    } catch {
      // Try next host
    }
  }

  return quoteCache.getStale(clean) ?? null;
}

export async function fetchYahooQuotes(
  symbols: string[],
): Promise<Record<string, YahooStockQuote>> {
  const normalized = Array.from(
    new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
  );
  if (normalized.length === 0) return {};

  const result: Record<string, YahooStockQuote> = {};
  const toFetch: string[] = [];

  for (const sym of normalized) {
    const cached = quoteCache.get(sym);
    if (cached) {
      result[sym] = cached;
    } else {
      toFetch.push(sym);
    }
  }

  // Batch requests in chunks of 8 to load 40+ equities quickly without hammering Yahoo Finance
  const BATCH_SIZE = 8;
  for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
    const batch = toFetch.slice(i, i + BATCH_SIZE);
    const settled = await Promise.all(batch.map((sym) => fetchSingleYahooQuote(sym)));
    for (let j = 0; j < batch.length; j++) {
      const q = settled[j];
      if (q) {
        result[batch[j]] = q;
      }
    }
  }

  return result;
}

export async function validateYahooSymbol(
  symbol: string,
): Promise<{ symbol: string; displayName: string; price: number; change24h: number } | null> {
  const q = await fetchSingleYahooQuote(symbol);
  if (!q) return null;
  return {
    symbol: q.symbol,
    displayName: q.displayName || q.symbol,
    price: q.price,
    change24h: q.change24h,
  };
}

function aggregateCandlesTo4h(hourlyCandles: Candle[]): Candle[] {
  const BUCKET_SECONDS = 4 * 3600;
  const buckets = new Map<number, Candle>();

  for (const c of hourlyCandles) {
    const bucketTime = Math.floor(c.time / BUCKET_SECONDS) * BUCKET_SECONDS;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

const YAHOO_TIMEFRAME_PARAMS: Record<Timeframe, { interval: string; range: string; ttlMs: number }> = {
  "1m": { interval: "1m", range: "5d", ttlMs: 12_000 },
  "5m": { interval: "5m", range: "60d", ttlMs: 20_000 },
  "15m": { interval: "15m", range: "60d", ttlMs: 30_000 },
  "1h": { interval: "60m", range: "6mo", ttlMs: 45_000 },
  "4h": { interval: "60m", range: "2y", ttlMs: 60_000 },
  "1d": { interval: "1d", range: "3y", ttlMs: 120_000 },
};

export async function fetchYahooCandles(
  symbol: string,
  timeframe: Timeframe,
  limit = 500,
): Promise<Candle[]> {
  const clean = symbol.trim().toUpperCase();
  const cacheKey = `${clean}:${timeframe}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached) return cached;

  const { interval, range, ttlMs } = YAHOO_TIMEFRAME_PARAMS[timeframe];

  for (const host of YAHOO_HOSTS) {
    try {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(clean)}?interval=${interval}&range=${range}&includePrePost=false`;
      const res = await fetch(url, {
        cache: "no-store",
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(9_000),
      });

      if (!res.ok) continue;

      const json = (await res.json()) as YahooChartResponse;
      const item = json.chart?.result?.[0];
      const timestamps = item?.timestamp ?? [];
      const quote = item?.indicators?.quote?.[0];
      if (!quote || timestamps.length === 0) continue;

      const opens = quote.open ?? [];
      const highs = quote.high ?? [];
      const lows = quote.low ?? [];
      const closes = quote.close ?? [];
      const volumes = quote.volume ?? [];

      const rawCandles: Candle[] = [];
      let prevTime = -1;

      for (let i = 0; i < timestamps.length; i++) {
        const time = timestamps[i];
        const open = opens[i];
        const high = highs[i];
        const low = lows[i];
        const close = closes[i];
        const volume = volumes[i];

        if (
          typeof time !== "number" ||
          typeof open !== "number" ||
          typeof high !== "number" ||
          typeof low !== "number" ||
          typeof close !== "number" ||
          !Number.isFinite(open) ||
          !Number.isFinite(high) ||
          !Number.isFinite(low) ||
          !Number.isFinite(close) ||
          time <= prevTime
        ) {
          continue;
        }

        prevTime = time;
        rawCandles.push({
          time,
          open,
          high,
          low,
          close,
          volume: typeof volume === "number" && Number.isFinite(volume) ? volume : 0,
        });
      }

      const processed =
        timeframe === "4h" ? aggregateCandlesTo4h(rawCandles) : rawCandles;
      const sliced = processed.slice(-limit);

      candleCache.set(cacheKey, sliced, ttlMs);
      return sliced;
    } catch {
      // Try next host
    }
  }

  const stale = candleCache.getStale(cacheKey);
  if (stale) return stale;

  throw new Error(`No se pudieron obtener velas históricas de Yahoo Finance para ${clean}`);
}

const YAHOO_DEEP_PARAMS: Record<Timeframe, { interval: string; range: string; maxBars: number }> = {
  "1m": { interval: "1m", range: "7d", maxBars: 2500 },
  "5m": { interval: "5m", range: "60d", maxBars: 3500 },
  "15m": { interval: "15m", range: "60d", maxBars: 2000 },
  "1h": { interval: "60m", range: "2y", maxBars: 3500 },
  "4h": { interval: "60m", range: "2y", maxBars: 1400 },
  "1d": { interval: "1d", range: "5y", maxBars: 1500 },
};

const deepYahooCache = new TtlCache<Candle[]>("yahoo-deep-candles", 15 * 60_000);

/**
 * Fetches maximum free historical candles from Yahoo Finance for deep walk-forward
 * backtesting (60d for 15m ≈ 1,550 bars; 2y for 1h ≈ 3,400 bars; 2y for 4h ≈ 1,000 bars).
 * Reuses the raw `60m / 2y` response between `1h` and `4h` to halve HTTP traffic.
 */
export async function fetchYahooDeepCandles(
  symbol: string,
  timeframe: Timeframe,
  maxBarsOverride?: number,
): Promise<Candle[]> {
  const clean = symbol.trim().toUpperCase();
  const cfg = YAHOO_DEEP_PARAMS[timeframe];
  const limit = maxBarsOverride ?? cfg.maxBars;

  const finalCacheKey = `deep:${clean}:${timeframe}:${limit}`;
  const cachedFinal = deepYahooCache.get(finalCacheKey);
  if (cachedFinal) return cachedFinal;

  // Shared raw key so 1h and 4h reuse the exact same `60m & range=2y` HTTP call
  const rawKey = `raw:${clean}:${cfg.interval}:${cfg.range}`;
  let rawCandles = deepYahooCache.get(rawKey);

  if (!rawCandles) {
    for (const host of YAHOO_HOSTS) {
      try {
        const url = `${host}/v8/finance/chart/${encodeURIComponent(clean)}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;
        const res = await fetch(url, {
          cache: "no-store",
          headers: DEFAULT_HEADERS,
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) continue;

        const json = (await res.json()) as YahooChartResponse;
        const item = json.chart?.result?.[0];
        const timestamps = item?.timestamp ?? [];
        const quote = item?.indicators?.quote?.[0];
        if (!quote || timestamps.length === 0) continue;

        const opens = quote.open ?? [];
        const highs = quote.high ?? [];
        const lows = quote.low ?? [];
        const closes = quote.close ?? [];
        const volumes = quote.volume ?? [];

        const parsed: Candle[] = [];
        let prevTime = -1;
        for (let i = 0; i < timestamps.length; i++) {
          const time = timestamps[i];
          const open = opens[i];
          const high = highs[i];
          const low = lows[i];
          const close = closes[i];
          const volume = volumes[i];
          if (
            typeof time !== "number" ||
            typeof open !== "number" ||
            typeof high !== "number" ||
            typeof low !== "number" ||
            typeof close !== "number" ||
            !Number.isFinite(open) ||
            !Number.isFinite(high) ||
            !Number.isFinite(low) ||
            !Number.isFinite(close) ||
            time <= prevTime
          ) {
            continue;
          }
          prevTime = time;
          parsed.push({
            time,
            open,
            high,
            low,
            close,
            volume: typeof volume === "number" && Number.isFinite(volume) ? volume : 0,
          });
        }

        if (parsed.length > 0) {
          rawCandles = parsed;
          deepYahooCache.set(rawKey, rawCandles, 15 * 60_000);
          break;
        }
      } catch {
        // Try next host
      }
    }
  }

  if (!rawCandles || rawCandles.length === 0) {
    return fetchYahooCandles(clean, timeframe, limit);
  }

  const processed =
    timeframe === "4h" ? aggregateCandlesTo4h(rawCandles) : rawCandles;
  const sliced = processed.slice(-limit);
  deepYahooCache.set(finalCacheKey, sliced, 15 * 60_000);
  return sliced;
}
