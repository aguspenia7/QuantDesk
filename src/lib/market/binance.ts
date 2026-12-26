import { Candle, Timeframe } from "@/lib/types";
import { TtlCache } from "./cache";

// Official geo-unrestricted Binance public data mirror first (avoids HTTP 451 from US cloud servers like Vercel iad1)
const BINANCE_REST_HOSTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
  "https://api1.binance.com",
  "https://api.binance.us",
];

const tickerCache = new TtlCache<Record<string, BinanceTickerQuote>>("binance-tickers", 5_000);
const candleCache = new TtlCache<Candle[]>("binance-candles", 20_000);

export interface BinanceTickerQuote {
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  updatedAt: string;
}

interface RawBinance24hTicker {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  quoteVolume: string;
}

async function fetchBinanceJson<T>(pathAndQuery: string, timeoutMs = 7_500): Promise<T> {
  let lastStatus = 0;
  let lastError: unknown = null;

  for (const host of BINANCE_REST_HOSTS) {
    try {
      const res = await fetch(`${host}${pathAndQuery}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        return (await res.json()) as T;
      }
      lastStatus = res.status;
    } catch (err) {
      lastError = err;
    }
  }

  if (lastStatus > 0) {
    throw new Error(`Binance API HTTP ${lastStatus}`);
  }
  throw lastError instanceof Error ? lastError : new Error("Binance API unreachable");
}

export async function fetchBinanceTickers(
  symbols: string[],
): Promise<Record<string, BinanceTickerQuote>> {
  const normalized = Array.from(
    new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)),
  );
  if (normalized.length === 0) return {};

  const cacheKey = normalized.slice().sort().join(",");
  const cached = tickerCache.get(cacheKey);
  if (cached) return cached;

  const symbolsParam = encodeURIComponent(JSON.stringify(normalized));
  const rows = await fetchBinanceJson<RawBinance24hTicker[]>(
    `/api/v3/ticker/24hr?symbols=${symbolsParam}`,
  );

  const now = new Date().toISOString();
  const map: Record<string, BinanceTickerQuote> = {};

  for (const row of rows) {
    map[row.symbol] = {
      symbol: row.symbol,
      price: Number(row.lastPrice),
      change24h: Number(row.priceChangePercent),
      high24h: Number(row.highPrice),
      low24h: Number(row.lowPrice),
      volume24h: Number(row.quoteVolume),
      updatedAt: now,
    };
  }

  tickerCache.set(cacheKey, map);
  return map;
}

export async function validateBinanceSymbol(symbol: string): Promise<BinanceTickerQuote | null> {
  const clean = symbol.trim().toUpperCase();
  try {
    const row = await fetchBinanceJson<RawBinance24hTicker>(
      `/api/v3/ticker/24hr?symbol=${encodeURIComponent(clean)}`,
    );
    const price = Number(row.lastPrice);
    if (!Number.isFinite(price) || price <= 0) return null;

    return {
      symbol: row.symbol,
      price,
      change24h: Number(row.priceChangePercent),
      high24h: Number(row.highPrice),
      low24h: Number(row.lowPrice),
      volume24h: Number(row.quoteVolume),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function buildBinanceTickerStreamUrl(symbols: string[]): string | null {
  const streams = Array.from(
    new Set(symbols.map((s) => `${s.trim().toLowerCase()}@ticker`).filter(Boolean)),
  );
  if (streams.length === 0) return null;
  return `wss://stream.binance.com:9443/stream?streams=${streams.join("/")}`;
}

export function buildBinanceKlineStreamUrl(symbol: string, timeframe: Timeframe): string {
  return `wss://stream.binance.com:9443/ws/${symbol.trim().toLowerCase()}@kline_${timeframe}`;
}

type RawBinanceKline = [
  number, // Open time (ms)
  string, // Open
  string, // High
  string, // Low
  string, // Close
  string, // Volume
  number, // Close time
  ...unknown[],
];

const OKX_BAR_MAP: Record<Timeframe, string> = {
  "1m": "1m",
  "5m": "5m",
  "15m": "15m",
  "1h": "1H",
  "4h": "4H",
  "1d": "1D",
};

async function fetchOkxCandlesFallback(
  symbol: string,
  timeframe: Timeframe,
  limit = 300,
): Promise<Candle[]> {
  const base = symbol.replace(/USDT$/i, "");
  const instId = `${base}-USDT`;
  const bar = OKX_BAR_MAP[timeframe];
  const res = await fetch(
    `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=${bar}&limit=${Math.min(300, limit)}`,
    { cache: "no-store", signal: AbortSignal.timeout(8_000) },
  );
  if (!res.ok) throw new Error(`OKX fallback HTTP ${res.status}`);
  const json = (await res.json()) as { data?: string[][] };
  const rows = (json.data ?? []).slice().reverse();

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
  return candles;
}

export async function fetchBinanceCandles(
  symbol: string,
  timeframe: Timeframe,
  limit = 500,
): Promise<Candle[]> {
  const clean = symbol.trim().toUpperCase();
  const cacheKey = `${clean}:${timeframe}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached) return cached;

  let candles: Candle[] = [];

  try {
    const rows = await fetchBinanceJson<RawBinanceKline[]>(
      `/api/v3/klines?symbol=${encodeURIComponent(clean)}&interval=${timeframe}&limit=${limit}`,
      8_500,
    );

    let prevTime = -1;
    for (const row of rows) {
      const time = Math.floor(Number(row[0]) / 1000);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const volume = Number(row[5]);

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
  } catch {
    // Fallback to OKX public market candles if Binance mirrors are unavailable
    candles = await fetchOkxCandlesFallback(clean, timeframe, limit);
  }

  const ttl =
    timeframe === "1m"
      ? 6_000
      : timeframe === "5m"
        ? 10_000
        : timeframe === "15m"
          ? 15_000
          : 30_000;
  candleCache.set(cacheKey, candles, ttl);
  return candles;
}
