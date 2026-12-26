import { Candle, Timeframe } from "@/lib/types";
import { TtlCache } from "./cache";

const BINANCE_REST_BASE = "https://api.binance.com";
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
  const url = `${BINANCE_REST_BASE}/api/v3/ticker/24hr?symbols=${symbolsParam}`;

  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(7_000),
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error(`Binance ticker error HTTP ${res.status}`);
  }

  const rows = (await res.json()) as RawBinance24hTicker[];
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
  const url = `${BINANCE_REST_BASE}/api/v3/ticker/24hr?symbol=${encodeURIComponent(clean)}`;

  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(7_000),
  });

  if (!res.ok) return null;

  const row = (await res.json()) as RawBinance24hTicker;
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

export async function fetchBinanceCandles(
  symbol: string,
  timeframe: Timeframe,
  limit = 500,
): Promise<Candle[]> {
  const clean = symbol.trim().toUpperCase();
  const cacheKey = `${clean}:${timeframe}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached) return cached;

  const url = `${BINANCE_REST_BASE}/api/v3/klines?symbol=${encodeURIComponent(clean)}&interval=${timeframe}&limit=${limit}`;
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
    headers: { Accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error(`Binance klines HTTP ${res.status} for ${clean}`);
  }

  const rows = (await res.json()) as RawBinanceKline[];
  const candles: Candle[] = [];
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
