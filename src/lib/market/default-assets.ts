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

interface EquityMasterDef {
  symbol: string;
  name: string;
  cedearRatio?: number;
}

/**
 * 43 Top Global Equities & ETFs — each gets BOTH:
 * 1) Real Equity ("USA") for Macro Investment (1D/Weekly valuation & buy/sell ranges)
 * 2) Equity Perpetual ("STOCK_FUTURES", `${symbol}-PERP`) for Bybit tactical Long/Short trading
 * Plus top Argentina BYMA CEDEARs where `cedearRatio` is listed.
 */
const EQUITY_MASTER_LIST: EquityMasterDef[] = [
  // Mega-Cap Tech & Indices
  { symbol: "NVDA", name: "NVIDIA Corp.", cedearRatio: 24 },
  { symbol: "AAPL", name: "Apple Inc.", cedearRatio: 20 },
  { symbol: "MSFT", name: "Microsoft Corp.", cedearRatio: 30 },
  { symbol: "AMZN", name: "Amazon.com Inc.", cedearRatio: 144 },
  { symbol: "GOOGL", name: "Alphabet Inc.", cedearRatio: 58 },
  { symbol: "META", name: "Meta Platforms Inc.", cedearRatio: 24 },
  { symbol: "TSLA", name: "Tesla Inc.", cedearRatio: 15 },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", cedearRatio: 20 },
  { symbol: "QQQ", name: "Invesco QQQ Trust", cedearRatio: 20 },

  // High-Momentum AI, Semis, Space, Biotech & Data Centers (user requested + leaders)
  { symbol: "MRNA", name: "Moderna Inc.", cedearRatio: 19 },
  { symbol: "SNDK", name: "SanDisk Corp." },
  { symbol: "MU", name: "Micron Technology", cedearRatio: 5 },
  { symbol: "NBIS", name: "Nebius Group N.V." },
  { symbol: "IREN", name: "IREN Limited" },
  { symbol: "ASTS", name: "AST SpaceMobile" },
  { symbol: "RKLB", name: "Rocket Lab USA" },
  { symbol: "AMD", name: "AMD Inc.", cedearRatio: 10 },
  { symbol: "AVGO", name: "Broadcom Inc.", cedearRatio: 39 },
  { symbol: "TSM", name: "Taiwan Semiconductor", cedearRatio: 9 },
  { symbol: "ARM", name: "Arm Holdings" },
  { symbol: "SMCI", name: "Super Micro Computer" },
  { symbol: "ORCL", name: "Oracle Corp.", cedearRatio: 3 },
  { symbol: "INTC", name: "Intel Corp.", cedearRatio: 5 },
  { symbol: "VRT", name: "Vertiv Holdings" },
  { symbol: "OKLO", name: "Oklo Inc." },
  { symbol: "IONQ", name: "IonQ Inc." },

  // Software, Fintech, Crypto-Proxies & Consumer Leaders
  { symbol: "PLTR", name: "Palantir Technologies", cedearRatio: 3 },
  { symbol: "COIN", name: "Coinbase Global", cedearRatio: 27 },
  { symbol: "MSTR", name: "Strategy (MicroStrategy)" },
  { symbol: "HOOD", name: "Robinhood Markets" },
  { symbol: "SOFI", name: "SoFi Technologies" },
  { symbol: "HIMS", name: "Hims & Hers Health" },
  { symbol: "APP", name: "AppLovin Corp." },
  { symbol: "CRWD", name: "CrowdStrike Holdings" },
  { symbol: "NFLX", name: "Netflix Inc.", cedearRatio: 48 },
  { symbol: "SPOT", name: "Spotify Technology", cedearRatio: 28 },
  { symbol: "UBER", name: "Uber Technologies", cedearRatio: 2 },
  { symbol: "MELI", name: "MercadoLibre Inc.", cedearRatio: 120 },
  { symbol: "BABA", name: "Alibaba Group", cedearRatio: 9 },
  { symbol: "JPM", name: "JPMorgan Chase", cedearRatio: 15 },
  { symbol: "V", name: "Visa Inc.", cedearRatio: 18 },
  { symbol: "KO", name: "Coca-Cola Co.", cedearRatio: 5 },
  { symbol: "LLY", name: "Eli Lilly & Co.", cedearRatio: 56 },

  // Space, Quantum, Nuclear, eVTOL & Next-Gen AI
  { symbol: "SPCX", name: "SPCX (Space & New Issue ETF)" },
  { symbol: "DXYZ", name: "Destiny Tech100 (SpaceX / OpenAI)" },
  { symbol: "LUNR", name: "Intuitive Machines" },
  { symbol: "RGTI", name: "Rigetti Computing" },
  { symbol: "QBTS", name: "D-Wave Quantum" },
  { symbol: "SOUN", name: "SoundHound AI" },
  { symbol: "BBAI", name: "BigBear.ai Holdings" },
  { symbol: "TEM", name: "Tempus AI" },
  { symbol: "ACHR", name: "Archer Aviation" },
  { symbol: "JOBY", name: "Joby Aviation" },
  { symbol: "SMR", name: "NuScale Power" },
  { symbol: "CEG", name: "Constellation Energy" },
  { symbol: "VST", name: "Vistra Corp." },
  { symbol: "GEV", name: "GE Vernova" },
  { symbol: "LMT", name: "Lockheed Martin", cedearRatio: 20 },

  // Semis, Cloud, Cyber & Enterprise Leaders
  { symbol: "ASML", name: "ASML Holding", cedearRatio: 146 },
  { symbol: "PANW", name: "Palo Alto Networks" },
  { symbol: "SNOW", name: "Snowflake Inc." },
  { symbol: "NET", name: "Cloudflare Inc." },
  { symbol: "SHOP", name: "Shopify Inc.", cedearRatio: 107 },
  { symbol: "CRM", name: "Salesforce Inc.", cedearRatio: 18 },
  { symbol: "NOW", name: "ServiceNow Inc." },
  { symbol: "ANET", name: "Arista Networks" },

  // Fintech, Healthcare, Energy & Commodity/Crypto ETFs
  { symbol: "NU", name: "Nu Holdings (Nubank)", cedearRatio: 2 },
  { symbol: "PYPL", name: "PayPal Holdings", cedearRatio: 8 },
  { symbol: "UNH", name: "UnitedHealth Group", cedearRatio: 33 },
  { symbol: "NVO", name: "Novo Nordisk" },
  { symbol: "XOM", name: "Exxon Mobil", cedearRatio: 10 },
  { symbol: "GLD", name: "SPDR Gold Trust ETF", cedearRatio: 50 },
  { symbol: "SLV", name: "iShares Silver Trust ETF" },
  { symbol: "IBIT", name: "iShares Bitcoin Trust ETF" },
];

const CRYPTO_ASSETS: Array<{
  symbol: string;
  displayName: string;
  market: MarketType;
  baseSymbol: string;
  cedearRatio: null;
  currency: "USDT";
}> = [
  { symbol: "BTCUSDT", displayName: "Bitcoin", market: "CRYPTO", baseSymbol: "BTC", cedearRatio: null, currency: "USDT" },
  { symbol: "ETHUSDT", displayName: "Ethereum", market: "CRYPTO", baseSymbol: "ETH", cedearRatio: null, currency: "USDT" },
  { symbol: "SOLUSDT", displayName: "Solana", market: "CRYPTO", baseSymbol: "SOL", cedearRatio: null, currency: "USDT" },
  { symbol: "BNBUSDT", displayName: "BNB", market: "CRYPTO", baseSymbol: "BNB", cedearRatio: null, currency: "USDT" },
  { symbol: "XRPUSDT", displayName: "XRP", market: "CRYPTO", baseSymbol: "XRP", cedearRatio: null, currency: "USDT" },
  { symbol: "LINKUSDT", displayName: "Chainlink", market: "CRYPTO", baseSymbol: "LINK", cedearRatio: null, currency: "USDT" },
  { symbol: "DOGEUSDT", displayName: "Dogecoin", market: "CRYPTO", baseSymbol: "DOGE", cedearRatio: null, currency: "USDT" },
  { symbol: "AVAXUSDT", displayName: "Avalanche", market: "CRYPTO", baseSymbol: "AVAX", cedearRatio: null, currency: "USDT" },
  { symbol: "SUIUSDT", displayName: "Sui", market: "CRYPTO", baseSymbol: "SUI", cedearRatio: null, currency: "USDT" },
];

const STOCK_FUTURES_ASSETS = EQUITY_MASTER_LIST.map((eq) => ({
  symbol: `${eq.symbol}-PERP`,
  displayName: `${eq.name} (Futuro)`,
  market: "STOCK_FUTURES" as MarketType,
  baseSymbol: eq.symbol,
  cedearRatio: null,
  currency: "USDT" as const,
}));

const REAL_EQUITY_ASSETS = EQUITY_MASTER_LIST.map((eq) => ({
  symbol: eq.symbol,
  displayName: eq.name,
  market: "USA" as MarketType,
  baseSymbol: eq.symbol,
  cedearRatio: null,
  currency: "USD" as const,
}));

const CEDEAR_ASSETS = EQUITY_MASTER_LIST.filter((eq) => typeof eq.cedearRatio === "number").map(
  (eq) => ({
    symbol: `${eq.symbol}.CEDEAR`,
    displayName: `${eq.name.replace(/\s+(Inc\.|Corp\.|Co\.|Group|Holdings|Technologies|N\.V\.)$/i, "")} CEDEAR`,
    market: "CEDEAR" as MarketType,
    baseSymbol: eq.symbol,
    cedearRatio: eq.cedearRatio!,
    currency: "ARS" as const,
  }),
);

const RAW_DEFAULT_ASSETS = [
  ...CRYPTO_ASSETS,
  ...STOCK_FUTURES_ASSETS,
  ...REAL_EQUITY_ASSETS,
  ...CEDEAR_ASSETS,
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

/**
 * Resolves exchange-specific aliases (e.g. Bybit `IRENUSDT`, `IRENXUSDT`, `RKLBUSDT`,
 * `NVDAXUSDT`, or Hyperliquid `xyz:IREN`) back to our canonical QuantDesk symbol
 * (`IREN-PERP`, `RKLB-PERP`, `NVDA-PERP`, `BTCUSDT`, etc.).
 */
export function resolveCanonicalSymbol(
  rawSymbol: string,
  extraAssets?: Array<{ symbol: string; market?: string; baseSymbol?: string | null }>,
): string {
  const clean = rawSymbol.trim().toUpperCase();
  if (!clean) return "BTCUSDT";

  const pool =
    extraAssets && extraAssets.length > 0
      ? [...extraAssets, ...DEFAULT_ASSETS]
      : DEFAULT_ASSETS;

  // 1. Exact symbol match (e.g. BTCUSDT, IREN-PERP, IREN, AAPL.CEDEAR)
  if (pool.some((a) => a.symbol.toUpperCase() === clean)) {
    return clean;
  }

  // 2. Hyperliquid prefix (e.g. "XYZ:IREN" -> "IREN-PERP")
  if (clean.includes(":")) {
    const afterColon = clean.split(":").pop() || "";
    const perpMatch = pool.find(
      (a) =>
        a.market === "STOCK_FUTURES" &&
        (a.symbol.toUpperCase() === `${afterColon}-PERP` ||
          a.baseSymbol?.toUpperCase() === afterColon),
    );
    if (perpMatch) return perpMatch.symbol.toUpperCase();
  }

  // 3. Bybit Stock Perpetual / xStock aliases: `<BASE>XUSDT` or `<BASE>USDT` -> `<BASE>-PERP`
  const candidateBases: string[] = [];
  if (clean.endsWith("XUSDT") && clean.length > 5) {
    candidateBases.push(clean.slice(0, -5));
  }
  if (clean.endsWith("USDT") && clean.length > 4) {
    candidateBases.push(clean.slice(0, -4));
  }
  if (clean.endsWith("PERP") && !clean.endsWith("-PERP") && clean.length > 4) {
    candidateBases.push(clean.slice(0, -4));
  }

  for (const base of candidateBases) {
    const perpMatch = pool.find(
      (a) =>
        a.market === "STOCK_FUTURES" &&
        (a.symbol.toUpperCase() === `${base}-PERP` || a.baseSymbol?.toUpperCase() === base),
    );
    if (perpMatch) return perpMatch.symbol.toUpperCase();

    const stockMatch = pool.find(
      (a) => a.market === "USA" && a.symbol.toUpperCase() === base,
    );
    if (stockMatch) return `${base}-PERP`;
  }

  return clean;
}
