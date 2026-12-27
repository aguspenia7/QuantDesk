export type MarketType = "CRYPTO" | "STOCK_FUTURES" | "USA" | "CEDEAR";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export type SignalType = "COMPRA" | "VENTA" | "LONG" | "SHORT";
export type SignalStatus = "ACTIVE" | "WON" | "LOST" | "CANCELLED" | "INVALIDATED";

export interface Candle {
  time: number; // Unix timestamp in seconds (TradingView lightweight-charts format)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CclQuote {
  compra: number;
  venta: number;
  promedio: number;
  fechaActualizacion: string;
  source: "live" | "cache" | "fallback";
}

export interface AssetQuote {
  id: string;
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string | null;
  cedearRatio: number | null;
  currency: "USDT" | "USD" | "ARS";
  isActive: boolean;
  isWatchlist: boolean;
  price: number | null;
  change24h: number | null;
  /** For CEDEARs: underlying US stock price in USD */
  underlyingUsdPrice?: number | null;
  /** For USA / CEDEAR: NYSE/NASDAQ market state (REGULAR, PRE, POST, CLOSED) */
  marketState?: string | null;
  high24h?: number | null;
  low24h?: number | null;
  volume24h?: number | null;
  updatedAt: string | null;
}

export interface MarketPricesResponse {
  ccl: CclQuote | null;
  assets: AssetQuote[];
  fetchedAt: string;
  sources: {
    binance: "ok" | "degraded";
    yahoo: "ok" | "degraded";
    dolarapi: "ok" | "degraded";
  };
}
