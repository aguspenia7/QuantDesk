import { MarketType } from "@/lib/types";

export interface DefaultAssetDef {
  id: string;
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string | null;
  cedearRatio: number | null;
  currency: "USDT" | "USD" | "ARS";
  isActive: boolean;
  isWatchlist: boolean;
  lastPrice: number | null;
  priceChange24h: number | null;
  lastUpdatedAt: Date | null;
}

const RAW_DEFAULT_ASSETS: Array<{
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string | null;
  cedearRatio: number | null;
  currency: "USDT" | "USD" | "ARS";
}> = [
  // Crypto (Binance / Bybit USDT Perpetuals)
  { symbol: "BTCUSDT", displayName: "Bitcoin", market: "CRYPTO", baseSymbol: "BTC", cedearRatio: null, currency: "USDT" },
  { symbol: "ETHUSDT", displayName: "Ethereum", market: "CRYPTO", baseSymbol: "ETH", cedearRatio: null, currency: "USDT" },
  { symbol: "SOLUSDT", displayName: "Solana", market: "CRYPTO", baseSymbol: "SOL", cedearRatio: null, currency: "USDT" },
  { symbol: "BNBUSDT", displayName: "BNB", market: "CRYPTO", baseSymbol: "BNB", cedearRatio: null, currency: "USDT" },
  { symbol: "XRPUSDT", displayName: "XRP", market: "CRYPTO", baseSymbol: "XRP", cedearRatio: null, currency: "USDT" },
  { symbol: "LINKUSDT", displayName: "Chainlink", market: "CRYPTO", baseSymbol: "LINK", cedearRatio: null, currency: "USDT" },

  // Futuros Perpetuos de Acciones (Bybit Perps — Trading Long/Short)
  { symbol: "NVDA-PERP", displayName: "NVIDIA Perpetuo", market: "STOCK_FUTURES", baseSymbol: "NVDA", cedearRatio: null, currency: "USDT" },
  { symbol: "TSLA-PERP", displayName: "Tesla Perpetuo", market: "STOCK_FUTURES", baseSymbol: "TSLA", cedearRatio: null, currency: "USDT" },
  { symbol: "AAPL-PERP", displayName: "Apple Perpetuo", market: "STOCK_FUTURES", baseSymbol: "AAPL", cedearRatio: null, currency: "USDT" },
  { symbol: "MSFT-PERP", displayName: "Microsoft Perpetuo", market: "STOCK_FUTURES", baseSymbol: "MSFT", cedearRatio: null, currency: "USDT" },
  { symbol: "AMZN-PERP", displayName: "Amazon Perpetuo", market: "STOCK_FUTURES", baseSymbol: "AMZN", cedearRatio: null, currency: "USDT" },
  { symbol: "META-PERP", displayName: "Meta Perpetuo", market: "STOCK_FUTURES", baseSymbol: "META", cedearRatio: null, currency: "USDT" },
  { symbol: "GOOGL-PERP", displayName: "Alphabet Perpetuo", market: "STOCK_FUTURES", baseSymbol: "GOOGL", cedearRatio: null, currency: "USDT" },
  { symbol: "AMD-PERP", displayName: "AMD Perpetuo", market: "STOCK_FUTURES", baseSymbol: "AMD", cedearRatio: null, currency: "USDT" },
  { symbol: "PLTR-PERP", displayName: "Palantir Perpetuo", market: "STOCK_FUTURES", baseSymbol: "PLTR", cedearRatio: null, currency: "USDT" },
  { symbol: "COIN-PERP", displayName: "Coinbase Perpetuo", market: "STOCK_FUTURES", baseSymbol: "COIN", cedearRatio: null, currency: "USDT" },
  { symbol: "SPY-PERP", displayName: "S&P 500 Perpetuo", market: "STOCK_FUTURES", baseSymbol: "SPY", cedearRatio: null, currency: "USDT" },
  { symbol: "QQQ-PERP", displayName: "Nasdaq 100 Perpetuo", market: "STOCK_FUTURES", baseSymbol: "QQQ", cedearRatio: null, currency: "USDT" },

  // Acciones y ETFs USA
  { symbol: "AAPL", displayName: "Apple Inc.", market: "USA", baseSymbol: "AAPL", cedearRatio: null, currency: "USD" },
  { symbol: "MSFT", displayName: "Microsoft Corp.", market: "USA", baseSymbol: "MSFT", cedearRatio: null, currency: "USD" },
  { symbol: "NVDA", displayName: "NVIDIA Corp.", market: "USA", baseSymbol: "NVDA", cedearRatio: null, currency: "USD" },
  { symbol: "MELI", displayName: "MercadoLibre Inc.", market: "USA", baseSymbol: "MELI", cedearRatio: null, currency: "USD" },
  { symbol: "SPY", displayName: "SPDR S&P 500 ETF", market: "USA", baseSymbol: "SPY", cedearRatio: null, currency: "USD" },
  { symbol: "QQQ", displayName: "Invesco QQQ Trust", market: "USA", baseSymbol: "QQQ", cedearRatio: null, currency: "USD" },
  { symbol: "TSLA", displayName: "Tesla Inc.", market: "USA", baseSymbol: "TSLA", cedearRatio: null, currency: "USD" },
  { symbol: "AMZN", displayName: "Amazon.com Inc.", market: "USA", baseSymbol: "AMZN", cedearRatio: null, currency: "USD" },
  { symbol: "GOOGL", displayName: "Alphabet Inc.", market: "USA", baseSymbol: "GOOGL", cedearRatio: null, currency: "USD" },
  { symbol: "META", displayName: "Meta Platforms Inc.", market: "USA", baseSymbol: "META", cedearRatio: null, currency: "USD" },
  { symbol: "AMD", displayName: "AMD Inc.", market: "USA", baseSymbol: "AMD", cedearRatio: null, currency: "USD" },
  { symbol: "KO", displayName: "Coca-Cola Co.", market: "USA", baseSymbol: "KO", cedearRatio: null, currency: "USD" },

  // CEDEARs Argentina (Ratios BYMA)
  { symbol: "AAPL.CEDEAR", displayName: "Apple CEDEAR", market: "CEDEAR", baseSymbol: "AAPL", cedearRatio: 20, currency: "ARS" },
  { symbol: "MSFT.CEDEAR", displayName: "Microsoft CEDEAR", market: "CEDEAR", baseSymbol: "MSFT", cedearRatio: 30, currency: "ARS" },
  { symbol: "NVDA.CEDEAR", displayName: "NVIDIA CEDEAR", market: "CEDEAR", baseSymbol: "NVDA", cedearRatio: 24, currency: "ARS" },
  { symbol: "MELI.CEDEAR", displayName: "MercadoLibre CEDEAR", market: "CEDEAR", baseSymbol: "MELI", cedearRatio: 120, currency: "ARS" },
  { symbol: "KO.CEDEAR", displayName: "Coca-Cola CEDEAR", market: "CEDEAR", baseSymbol: "KO", cedearRatio: 5, currency: "ARS" },
  { symbol: "SPY.CEDEAR", displayName: "S&P 500 CEDEAR", market: "CEDEAR", baseSymbol: "SPY", cedearRatio: 20, currency: "ARS" },
  { symbol: "AMZN.CEDEAR", displayName: "Amazon CEDEAR", market: "CEDEAR", baseSymbol: "AMZN", cedearRatio: 144, currency: "ARS" },
  { symbol: "GOOGL.CEDEAR", displayName: "Alphabet CEDEAR", market: "CEDEAR", baseSymbol: "GOOGL", cedearRatio: 58, currency: "ARS" },
  { symbol: "TSLA.CEDEAR", displayName: "Tesla CEDEAR", market: "CEDEAR", baseSymbol: "TSLA", cedearRatio: 15, currency: "ARS" },
  { symbol: "META.CEDEAR", displayName: "Meta CEDEAR", market: "CEDEAR", baseSymbol: "META", cedearRatio: 24, currency: "ARS" },
  { symbol: "AMD.CEDEAR", displayName: "AMD CEDEAR", market: "CEDEAR", baseSymbol: "AMD", cedearRatio: 10, currency: "ARS" },
  { symbol: "QQQ.CEDEAR", displayName: "QQQ Nasdaq CEDEAR", market: "CEDEAR", baseSymbol: "QQQ", cedearRatio: 20, currency: "ARS" },
];

export const DEFAULT_ASSETS: DefaultAssetDef[] = RAW_DEFAULT_ASSETS.map((a) => ({
  ...a,
  id: `default-${a.symbol.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
  isActive: true,
  isWatchlist: true,
  lastPrice: null,
  priceChange24h: null,
  lastUpdatedAt: null,
}));

export function findDefaultAsset(symbol: string): DefaultAssetDef | undefined {
  const clean = symbol.trim().toUpperCase();
  return DEFAULT_ASSETS.find((a) => a.symbol === clean);
}
