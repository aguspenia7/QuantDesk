export interface ClassifiedNews {
  market: "CRYPTO" | "USA" | "MACRO";
  symbol: string;
  assetLabel: string;
  prefix: string;
  /** Ultra-short wire summary for critical/high events (null for regular headlines so translated full title is used) */
  eventSummary: string | null;
  shortHeadline: string;
  impact: "CRITICAL" | "HIGH" | "NORMAL";
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL";
  eventTag: string | null;
}

interface EntityRule {
  pattern: RegExp;
  market: "CRYPTO" | "USA" | "MACRO";
  symbol: string;
  label: string;
  ceoName?: string;
}

const ENTITY_RULES: EntityRule[] = [
  // Top USA Stocks & CEDEARs
  { pattern: /\b(nvidia|nvda|jensen huang)\b/i, market: "USA", symbol: "NVDA", label: "Nvidia", ceoName: "Jensen Huang" },
  { pattern: /\b(tesla|tsla|elon musk)\b/i, market: "USA", symbol: "TSLA", label: "Tesla", ceoName: "Elon Musk" },
  { pattern: /\b(apple|aapl|tim cook)\b/i, market: "USA", symbol: "AAPL", label: "Apple", ceoName: "Tim Cook" },
  { pattern: /\b(microsoft|msft|satya nadella)\b/i, market: "USA", symbol: "MSFT", label: "Microsoft", ceoName: "Satya Nadella" },
  { pattern: /\b(amazon|amzn|andy jassy)\b/i, market: "USA", symbol: "AMZN", label: "Amazon", ceoName: "Andy Jassy" },
  { pattern: /\b(meta platforms|facebook|zuckerberg|\bmeta\b)\b/i, market: "USA", symbol: "META", label: "Meta", ceoName: "Mark Zuckerberg" },
  { pattern: /\b(alphabet|google|googl|sundar pichai)\b/i, market: "USA", symbol: "GOOGL", label: "Google", ceoName: "Sundar Pichai" },
  { pattern: /\b(\bamd\b|advanced micro|lisa su)\b/i, market: "USA", symbol: "AMD", label: "AMD", ceoName: "Lisa Su" },
  { pattern: /\b(mercadolibre|meli|galperin)\b/i, market: "USA", symbol: "MELI", label: "MercadoLibre", ceoName: "Marcos Galperin" },
  { pattern: /\b(coca-cola|coca cola|\bko\b)\b/i, market: "USA", symbol: "KO", label: "Coca-Cola" },
  { pattern: /\b(palantir|pltr|alex karp)\b/i, market: "USA", symbol: "PLTR", label: "Palantir", ceoName: "Alex Karp" },
  { pattern: /\b(coinbase|\bcoin\b|brian armstrong)\b/i, market: "USA", symbol: "COIN", label: "Coinbase", ceoName: "Brian Armstrong" },
  { pattern: /\b(netflix|nflx)\b/i, market: "USA", symbol: "NFLX", label: "Netflix" },
  { pattern: /\b(s&p 500|s&p500|\bspy\b)\b/i, market: "USA", symbol: "SPY", label: "S&P 500" },
  { pattern: /\b(nasdaq|\bqqq\b)\b/i, market: "USA", symbol: "QQQ", label: "Nasdaq 100" },

  // Major Crypto
  { pattern: /\b(bitcoin|\bbtc\b)\b/i, market: "CRYPTO", symbol: "BTCUSDT", label: "Bitcoin" },
  { pattern: /\b(ethereum|\beth\b|vitalik)\b/i, market: "CRYPTO", symbol: "ETHUSDT", label: "Ethereum" },
  { pattern: /\b(solana|\bsol\b)\b/i, market: "CRYPTO", symbol: "SOLUSDT", label: "Solana" },
  { pattern: /\b(ripple|\bxrp\b)\b/i, market: "CRYPTO", symbol: "XRPUSDT", label: "XRP" },
  { pattern: /\b(binance|\bbnb\b|\bcz\b)\b/i, market: "CRYPTO", symbol: "BNBUSDT", label: "BNB / Binance" },
  { pattern: /\b(chainlink|\blink\b)\b/i, market: "CRYPTO", symbol: "LINKUSDT", label: "Chainlink" },
  { pattern: /\b(dogecoin|\bdoge\b)\b/i, market: "CRYPTO", symbol: "DOGEUSDT", label: "Dogecoin" },
  { pattern: /\b(avalanche|\bavax\b)\b/i, market: "CRYPTO", symbol: "AVAXUSDT", label: "Avalanche" },
  { pattern: /\b(tether|usdt|usdc|stablecoin)\b/i, market: "CRYPTO", symbol: "BTCUSDT", label: "Crypto / Stablecoins" },

  // Macro / Central Banks
  { pattern: /\b(federal reserve|\bfed\b|jerome powell|fomc|cpi|inflation|interest rate|tariff|tariffs)\b/i, market: "MACRO", symbol: "SPY", label: "Macro / FED" },
];

interface EventPattern {
  regex: RegExp;
  tag: string;
  impact: "CRITICAL" | "HIGH";
  sentiment: "BULLISH" | "BEARISH";
  summarize: (entity: EntityRule | null, rawTitle: string) => string;
}

const EVENT_PATTERNS: EventPattern[] = [
  // CRITICAL BEARISH
  {
    regex: /\b(ceo|chief executive|founder|chairman|director ejecutivo).{0,35}(resign|resigns|step down|steps down|stepping down|ousted|fired|quits|departs|leaves|renuncia|dimite|despedido|deja su cargo)\b|\b(resign|resigns|steps down|ousted|fired|renuncia|dimite).{0,35}(ceo|chief executive|director ejecutivo)\b/i,
    tag: "CEO",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: (e) => (e?.ceoName ? `Renuncia CEO ${e.ceoName}` : "Renuncia / salida del CEO"),
  },
  {
    regex: /\b(bankruptcy|chapter 11|insolvent|insolvency|halts withdrawals|freezes withdrawals|collapse|collapses|quiebra|bancarrota|insolvencia|congela retiros)\b/i,
    tag: "CRISIS",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: () => "Alerta crítica de insolvencia / quiebra",
  },
  {
    regex: /\b(hacked|hack|hackeo|hackean|exploit|exploited|drained|stolen|robados|breach).{0,35}(\$|million|millones|billion|funds|wallet|protocol|exchange|cripto)\b|\b(\$|million|millones|billion).{0,25}(hack|hackeo|exploit|stolen|robados|drained)\b/i,
    tag: "HACK",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: () => "Hackeo / exploit millonario reportado",
  },
  {
    regex: /\b(sec sues|sec charges|doj charges|indicted|criminal charges|fraud charges|antitrust lawsuit|sued by|subpoena|federal probe|investigation into|demanda antimonopolio|demanda de la sec|investigaci[oó]n federal|acusado de fraude)\b/i,
    tag: "REGULACIÓN",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: () => "Demanda / investigación regulatoria",
  },
  {
    regex: /\b(export ban|export restriction|china ban|bans chip|sanctions|tariffs? hit|new tariffs?)\b/i,
    tag: "REGULACIÓN",
    impact: "HIGH",
    sentiment: "BEARISH",
    summarize: () => "Restricción regulatoria / nuevos aranceles",
  },
  {
    regex: /\b(misses earnings|earnings miss|cuts guidance|lowers forecast|slashed forecast|revenue drops|profit plunges|disappointing earnings)\b/i,
    tag: "BALANCES",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: () => "Balance debajo de lo esperado / recorte de guía",
  },
  {
    regex: /\b(mass layoffs|layoffs|cuts \d+%? jobs|job cuts|product recall|recalls \d+)\b/i,
    tag: "EMPRESA",
    impact: "HIGH",
    sentiment: "BEARISH",
    summarize: (_, title) => (/recall/i.test(title) ? "Recall masivo de productos" : "Recorte de personal / reestructuración"),
  },
  {
    regex: /\b(rate hike|hikes rates|hawkish|hotter inflation|inflation surges|cpi jumps|cpi higher than expected)\b/i,
    tag: "MACRO",
    impact: "CRITICAL",
    sentiment: "BEARISH",
    summarize: () => "Inflación alta / presión de tasas FED",
  },
  {
    regex: /\b(plunges|crashes|tumbles|slumps|sinks|dives|sell-off|selloff|liquidations?)\b/i,
    tag: "PRECIO",
    impact: "HIGH",
    sentiment: "BEARISH",
    summarize: () => "Fuerte caída y presión vendedora",
  },

  // CRITICAL BULLISH
  {
    regex: /\b(etf approved|approves?.{0,20}etf|spot etf approval|sec approves)\b/i,
    tag: "ETF",
    impact: "CRITICAL",
    sentiment: "BULLISH",
    summarize: () => "Aprobación de ETF Spot confirmada",
  },
  {
    regex: /\b(beats earnings|earnings beat|blowout earnings|record revenue|raises guidance|lifts forecast|crushes estimates)\b/i,
    tag: "BALANCES",
    impact: "CRITICAL",
    sentiment: "BULLISH",
    summarize: () => "Balance supera expectativas / sube guía",
  },
  {
    regex: /\b(rate cut|cuts interest rates|fed cuts|dovish|cooling inflation|cpi cools|inflation falls)\b/i,
    tag: "MACRO",
    impact: "CRITICAL",
    sentiment: "BULLISH",
    summarize: () => "Baja de tasas / inflación más baja",
  },
  {
    regex: /\b(stock split|buyback|share repurchase|\$\d+[bm] buyback)\b/i,
    tag: "EMPRESA",
    impact: "HIGH",
    sentiment: "BULLISH",
    summarize: (_, title) => (/split/i.test(title) ? "Anuncio de Stock Split" : "Programa de recompra de acciones"),
  },
  {
    regex: /\b(acquires|acquisition|buyout|merger|strategic partnership|major deal|billion deal|partners with)\b/i,
    tag: "ACUERDO",
    impact: "HIGH",
    sentiment: "BULLISH",
    summarize: (_, title) => (/partner|deal/i.test(title) ? "Alianza estratégica / contrato clave" : "Adquisición / fusión anunciada"),
  },
  {
    regex: /\b(record inflow|massive inflow|etf inflows|institutional buying|adds bitcoin|buys \d+.*btc)\b/i,
    tag: "ETF",
    impact: "HIGH",
    sentiment: "BULLISH",
    summarize: () => "Fuerte ingreso institucional / ETFs",
  },
  {
    regex: /\b(surges|soars|rallies|jumps|all-time high|new record high|breakout)\b/i,
    tag: "PRECIO",
    impact: "HIGH",
    sentiment: "BULLISH",
    summarize: () => "Fuerte impulso alcista / ruptura",
  },
];

function cleanFullTitle(raw: string): string {
  // Remove trailing source suffixes like " - Reuters", " | Bloomberg" — NEVER truncate with "..."
  return raw
    .replace(/\s+[-|—–]\s+[A-Za-z0-9\s.&'()]{2,35}$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Classifies a raw financial headline into Asset, Market, Impact, Sentiment,
 * and produces a clean Spanish headline or event summary (without ugly "..." truncation).
 */
export function classifyNewsHeadline(
  rawTitle: string,
  hintMarket?: "CRYPTO" | "USA",
  hintCategories?: string,
): ClassifiedNews {
  const combined = `${rawTitle} ${hintCategories || ""}`;

  let matchedEntity: EntityRule | null = null;
  for (const rule of ENTITY_RULES) {
    if (rule.pattern.test(combined)) {
      matchedEntity = rule;
      break;
    }
  }

  const market: "CRYPTO" | "USA" | "MACRO" =
    matchedEntity?.market ?? hintMarket ?? "USA";
  const symbol =
    matchedEntity?.symbol ?? (market === "CRYPTO" ? "BTCUSDT" : "SPY");
  const assetLabel =
    matchedEntity?.label ?? (market === "CRYPTO" ? "Mercado Crypto" : "Wall Street");

  const prefix =
    symbol === "BTCUSDT"
      ? "BTC"
      : symbol === "ETHUSDT"
        ? "ETH"
        : symbol === "SOLUSDT"
          ? "SOL"
          : symbol.replace(/USDT$/, "");

  for (const ev of EVENT_PATTERNS) {
    if (ev.regex.test(rawTitle)) {
      const shortBody = ev.summarize(matchedEntity, rawTitle);
      return {
        market,
        symbol,
        assetLabel,
        prefix,
        eventSummary: `${prefix}: ${shortBody}`,
        shortHeadline: `${prefix}: ${shortBody}`,
        impact: ev.impact,
        sentiment: ev.sentiment,
        eventTag: ev.tag,
      };
    }
  }

  // Fallback lightweight sentiment detection for normal news (EN + ES)
  const bearWords = /\b(drop|drops|fall|falls|down|decline|loss|warning|risk|fear|slump|cut|cuts|delay|delays|probe|lawsuit|downgrade|cae|caen|ca[ií]da|baja|desploma|desplome|p[eé]rdida|riesgo|alerta|recorta|demanda|investiga)\b/i;
  const bullWords = /\b(rise|rises|gain|gains|up|growth|upgrade|bullish|launch|launches|expand|expands|boost|beats|strong|record|sube|suben|subida|alza|dispara|r[eé]cord|supera|crece|crecimiento|alcista|lanza|impulsa|aprobado|aprueba)\b/i;

  const isBear = bearWords.test(rawTitle);
  const isBull = bullWords.test(rawTitle);
  const sentiment: "BULLISH" | "BEARISH" | "NEUTRAL" =
    isBear && !isBull ? "BEARISH" : isBull && !isBear ? "BULLISH" : "NEUTRAL";

  return {
    market,
    symbol,
    assetLabel,
    prefix,
    eventSummary: null,
    shortHeadline: `${prefix}: ${cleanFullTitle(rawTitle)}`,
    impact: "NORMAL",
    sentiment,
    eventTag: market === "CRYPTO" ? "CRYPTO" : market === "MACRO" ? "MACRO" : "MERCADO",
  };
}
