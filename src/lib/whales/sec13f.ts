export interface TrackedWhaleFund {
  whaleId: string;
  whaleName: string;
  cikPadded: string;
  cikNum: string;
}

export const TRACKED_SEC_WHALES: TrackedWhaleFund[] = [
  {
    whaleId: "ARK",
    whaleName: "Cathie Wood (ARK Invest)",
    cikPadded: "0001697748",
    cikNum: "1697748",
  },
  {
    whaleId: "BERKSHIRE",
    whaleName: "Warren Buffett (Berkshire Hathaway)",
    cikPadded: "0001067983",
    cikNum: "1067983",
  },
  {
    whaleId: "SCION",
    whaleName: "Michael Burry (Scion Asset Mgmt)",
    cikPadded: "0001649339",
    cikNum: "1649339",
  },
  {
    whaleId: "PERSHING",
    whaleName: "Bill Ackman (Pershing Square)",
    cikPadded: "0001336528",
    cikNum: "1336528",
  },
  {
    whaleId: "DUQUESNE",
    whaleName: "Stanley Druckenmiller (Duquesne)",
    cikPadded: "0001536411",
    cikNum: "1536411",
  },
  {
    whaleId: "THIEL",
    whaleName: "Peter Thiel (Thiel Macro)",
    cikPadded: "0001562087",
    cikNum: "1562087",
  },
];

const SEC_HEADERS = {
  "User-Agent": "QuantTerminalResearch/1.0 (contact@quantterminal.local)",
  Accept: "application/json, application/xml, text/xml",
};

interface Parsed13FHolding {
  key: string; // cusip + putCall
  cusip: string;
  issuer: string;
  ticker: string;
  valueUsd: number;
  shares: number;
  putCall: "CALL" | "PUT" | null;
}

export interface Sec13FWhaleMove {
  externalKey: string;
  category: "INSTITUTIONAL_13F";
  whaleId: string;
  whaleName: string;
  symbol: string;
  assetName: string;
  action: "NEW_POSITION" | "BUY" | "SELL" | "EXIT_POSITION" | "CALL" | "PUT";
  instrument: "STOCK" | "CALL" | "PUT";
  usdValue: number;
  sharesOrQty: number;
  changePercent: number | null;
  portfolioWeight: number | null;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: Date;
}

const ISSUER_TO_TICKER: Array<[RegExp, string]> = [
  [/TESLA/i, "TSLA"],
  [/NVIDIA/i, "NVDA"],
  [/APPLE INC/i, "AAPL"],
  [/MICROSOFT/i, "MSFT"],
  [/AMAZON/i, "AMZN"],
  [/ALPHABET/i, "GOOGL"],
  [/META PLATFORMS/i, "META"],
  [/PALANTIR/i, "PLTR"],
  [/COINBASE/i, "COIN"],
  [/ROBINHOOD/i, "HOOD"],
  [/ROKU/i, "ROKU"],
  [/ROBLOX/i, "RBLX"],
  [/MERCADOLIBRE/i, "MELI"],
  [/PAMPA ENERGIA/i, "PAM"],
  [/YPF SOCIEDAD|YPF S A/i, "YPF"],
  [/GRUPO FINANCIERO GALICIA/i, "GGAL"],
  [/VISTA ENERGY/i, "VIST"],
  [/GLOBANT/i, "GLOB"],
  [/DESPEGAR/i, "DESP"],
  [/COCA[\s-]*COLA/i, "KO"],
  [/ADVANCED MICRO/i, "AMD"],
  [/ALIBABA/i, "BABA"],
  [/JD[\.\s]*COM/i, "JD"],
  [/BAIDU/i, "BIDU"],
  [/OCCIDENTAL PETE/i, "OXY"],
  [/BANK OF AMERICA|BANK AMER/i, "BAC"],
  [/AMERICAN EXPRESS/i, "AXP"],
  [/CHEVRON/i, "CVX"],
  [/CHIPOTLE/i, "CMG"],
  [/HILTON WORLDWIDE/i, "HLT"],
  [/RESTAURANT BRANDS/i, "QSR"],
  [/UBER TECH/i, "UBER"],
  [/NETFLIX/i, "NFLX"],
  [/SPOTIFY/i, "SPOT"],
  [/SHOPIFY/i, "SHOP"],
  [/BLOCK INC/i, "XYZ"],
  [/CIRCLE/i, "CRCL"],
  [/TEMPUS AI/i, "TEM"],
  [/CRISPR/i, "CRSP"],
  [/DRAFTKINGS/i, "DKNG"],
  [/BROADCOM/i, "AVGO"],
  [/TAIWAN SEMI/i, "TSM"],
  [/ELI LILLY/i, "LLY"],
  [/UNITEDHEALTH/i, "UNH"],
  [/PFIZER/i, "PFE"],
  [/HALLIBURTON/i, "HAL"],
  [/LULULEMON/i, "LULU"],
  [/ESTEE LAUDER/i, "EL"],
  [/MOLINA HEALTH/i, "MOH"],
  [/BRUKER/i, "BRKR"],
  [/NIKE/i, "NKE"],
  [/DOMINOS PIZZA/i, "DPZ"],
  [/CHUBB/i, "CB"],
  [/MOODYS/i, "MCO"],
  [/KRAFT HEINZ/i, "KHC"],
  [/SIRIUS XM/i, "SIRI"],
  [/VERISIGN/i, "VRSN"],
  [/DAVITA/i, "DVA"],
  [/KROGER/i, "KR"],
  [/VISA INC/i, "V"],
  [/MASTERCARD/i, "MA"],
  [/JPMORGAN/i, "JPM"],
  [/CITIGROUP/i, "C"],
  [/SPDR S&P 500/i, "SPY"],
  [/INVESCO QQQ/i, "QQQ"],
  [/ISHARES/i, "ETF"],
];

function guessTicker(issuer: string, cusip: string): string {
  for (const [re, sym] of ISSUER_TO_TICKER) {
    if (re.test(issuer)) return sym;
  }
  // Fallback: concise cleaned uppercase acronym from first word
  const cleaned = issuer
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)[0];
  return cleaned && cleaned.length <= 6 ? cleaned : cusip.slice(0, 6);
}

function formatUsdShort(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

function extractXmlTag(block: string, tagName: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tagName}>`, "i");
  const match = block.match(re);
  return match ? match[1].trim() : null;
}

function parse13FInfoTableXml(xml: string): Parsed13FHolding[] {
  const entryRe = /<(?:[\w-]+:)?infoTable\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?infoTable>/gi;
  const aggregated = new Map<string, Parsed13FHolding>();

  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(xml)) !== null) {
    const block = m[1];
    const issuer = (extractXmlTag(block, "nameOfIssuer") || "").replace(/&amp;/g, "&");
    const cusip = (extractXmlTag(block, "cusip") || "").toUpperCase();
    const rawVal = Number((extractXmlTag(block, "value") || "0").replace(/,/g, ""));
    const rawShares = Number((extractXmlTag(block, "sshPrnamt") || "0").replace(/,/g, ""));
    const rawPutCall = extractXmlTag(block, "putCall")?.toUpperCase() || null;

    if (!cusip || !Number.isFinite(rawVal) || rawVal <= 0) continue;

    const putCall: "CALL" | "PUT" | null =
      rawPutCall === "CALL" ? "CALL" : rawPutCall === "PUT" ? "PUT" : null;
    const key = `${cusip}:${putCall ?? "STOCK"}`;

    const existing = aggregated.get(key);
    if (existing) {
      existing.valueUsd += rawVal;
      existing.shares += Number.isFinite(rawShares) ? rawShares : 0;
    } else {
      aggregated.set(key, {
        key,
        cusip,
        issuer,
        ticker: guessTicker(issuer, cusip),
        valueUsd: rawVal,
        shares: Number.isFinite(rawShares) ? rawShares : 0,
        putCall,
      });
    }
  }

  return Array.from(aggregated.values());
}

async function fetchFilingInfoTable(cikNum: string, accessionNo: string): Promise<Parsed13FHolding[]> {
  const accCompact = accessionNo.replace(/-/g, "");
  const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accCompact}/index.json`;
  const idxRes = await fetch(indexUrl, {
    headers: SEC_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!idxRes.ok) return [];

  const idxJson = (await idxRes.json()) as {
    directory?: { item?: Array<{ name: string; size?: string }> };
  };
  const items = idxJson.directory?.item ?? [];
  const xmlCandidates = items
    .map((x) => x.name)
    .filter((n) => n.toLowerCase().endsWith(".xml") && !n.toLowerCase().includes("primary_doc"));

  if (xmlCandidates.length === 0) return [];

  // Prefer infotable / form13f xml
  const chosen =
    xmlCandidates.find((n) => /info|13f|table/i.test(n)) ?? xmlCandidates[0];

  const xmlUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accCompact}/${chosen}`;
  const xmlRes = await fetch(xmlUrl, {
    headers: SEC_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!xmlRes.ok) return [];

  const xmlText = await xmlRes.text();
  return parse13FInfoTableXml(xmlText);
}

export interface Sec13FPortfolioRow {
  whaleId: string;
  whaleName: string;
  asOfDate: string;
  source: "SEC_13F";
  symbol: string;
  assetName: string;
  cusip: string;
  instrument: "STOCK" | "CALL" | "PUT";
  shares: number;
  valueUsd: number;
  weight: number;
}

export interface Sec13FWhaleResult {
  moves: Sec13FWhaleMove[];
  portfolio: Sec13FPortfolioRow[];
}

export async function fetchSec13FWhaleMoves(
  fund: TrackedWhaleFund,
  maxMoves = 14,
): Promise<Sec13FWhaleResult> {
  const subUrl = `https://data.sec.gov/submissions/CIK${fund.cikPadded}.json`;
  const res = await fetch(subUrl, {
    headers: SEC_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return { moves: [], portfolio: [] };

  const sub = (await res.json()) as {
    filings?: {
      recent?: {
        form: string[];
        filingDate: string[];
        reportDate: string[];
        accessionNumber: string[];
      };
    };
  };

  const recent = sub.filings?.recent;
  if (!recent?.form) return { moves: [], portfolio: [] };

  const indices = recent.form
    .map((f, i) => (f === "13F-HR" ? i : -1))
    .filter((i) => i >= 0)
    .slice(0, 2);

  if (indices.length === 0) return { moves: [], portfolio: [] };

  const latestIdx = indices[0];
  const prevIdx = indices[1];

  const latestAcc = recent.accessionNumber[latestIdx];
  const latestFilingDate = recent.filingDate[latestIdx];
  const latestReportDate = recent.reportDate[latestIdx];
  const filingUrl = `https://www.sec.gov/Archives/edgar/data/${fund.cikNum}/${latestAcc.replace(/-/g, "")}/`;

  const [currHoldings, prevHoldings] = await Promise.all([
    fetchFilingInfoTable(fund.cikNum, latestAcc),
    prevIdx !== undefined
      ? fetchFilingInfoTable(fund.cikNum, recent.accessionNumber[prevIdx])
      : Promise.resolve([]),
  ]);

  if (currHoldings.length === 0) return { moves: [], portfolio: [] };

  const totalPortfolioUsd = currHoldings.reduce((acc, h) => acc + h.valueUsd, 0) || 1;
  const prevMap = new Map(prevHoldings.map((h) => [h.key, h]));
  const currMap = new Map(currHoldings.map((h) => [h.key, h]));

  // Build top 30 portfolio composition snapshot for this whale
  const portfolio: Sec13FPortfolioRow[] = [...currHoldings]
    .sort((a, b) => b.valueUsd - a.valueUsd)
    .slice(0, 30)
    .map((h) => ({
      whaleId: fund.whaleId,
      whaleName: fund.whaleName,
      asOfDate: latestReportDate || latestFilingDate,
      source: "SEC_13F",
      symbol: h.ticker,
      assetName: h.issuer,
      cusip: h.cusip,
      instrument: h.putCall ?? "STOCK",
      shares: h.shares,
      valueUsd: h.valueUsd,
      weight: Number(((h.valueUsd / totalPortfolioUsd) * 100).toFixed(2)),
    }));

  const moves: Sec13FWhaleMove[] = [];
  const occurredAt = new Date(`${latestFilingDate}T16:00:00Z`);

  // 1. Evaluate current holdings (NEW_POSITION, CALL, PUT, BUY, SELL)
  for (const h of currHoldings) {
    const prev = prevMap.get(h.key);
    const weight = Number(((h.valueUsd / totalPortfolioUsd) * 100).toFixed(2));
    const instrument: "STOCK" | "CALL" | "PUT" = h.putCall ?? "STOCK";

    if (!prev) {
      const action =
        h.putCall === "CALL"
          ? "CALL"
          : h.putCall === "PUT"
            ? "PUT"
            : "NEW_POSITION";

      const actionText =
        h.putCall === "CALL"
          ? `compró opciones CALL sobre ${h.ticker}`
          : h.putCall === "PUT"
            ? `compró opciones PUT sobre ${h.ticker}`
            : `incorporó ${h.ticker} (${h.issuer}) a su portafolio`;

      moves.push({
        externalKey: `13F:${fund.whaleId}:${latestAcc}:${h.key}:${action}`,
        category: "INSTITUTIONAL_13F",
        whaleId: fund.whaleId,
        whaleName: fund.whaleName,
        symbol: h.ticker,
        assetName: h.issuer,
        action,
        instrument,
        usdValue: h.valueUsd,
        sharesOrQty: h.shares,
        changePercent: 100,
        portfolioWeight: weight,
        summary: `${fund.whaleName} ${actionText} por ${formatUsdShort(h.valueUsd)} (${weight}% del fondo)`,
        details: {
          filingDate: latestFilingDate,
          reportDate: latestReportDate,
          cusip: h.cusip,
          prevShares: 0,
          newShares: h.shares,
          sourceUrl: filingUrl,
        },
        occurredAt,
      });
      continue;
    }

    // Existing position: check meaningful share changes (>= 8%) or options renewals
    const shareDiff = h.shares - prev.shares;
    const pctChange =
      prev.shares > 0 ? Number(((shareDiff / prev.shares) * 100).toFixed(1)) : 0;

    if (Math.abs(pctChange) < 8 && !h.putCall) continue;

    const unitPrice = h.shares > 0 ? h.valueUsd / h.shares : 0;
    const estDeltaUsd = Math.abs(shareDiff) * unitPrice;

    const action =
      h.putCall === "CALL"
        ? "CALL"
        : h.putCall === "PUT"
          ? "PUT"
          : shareDiff > 0
            ? "BUY"
            : "SELL";

    const verb =
      action === "CALL"
        ? `mantiene/ajustó CALLs en ${h.ticker}`
        : action === "PUT"
          ? `mantiene/ajustó PUTs en ${h.ticker}`
          : shareDiff > 0
            ? `aumentó posición en ${h.ticker} (+${pctChange}%)`
            : `redujo posición en ${h.ticker} (${pctChange}%)`;

    moves.push({
      externalKey: `13F:${fund.whaleId}:${latestAcc}:${h.key}:${action}`,
      category: "INSTITUTIONAL_13F",
      whaleId: fund.whaleId,
      whaleName: fund.whaleName,
      symbol: h.ticker,
      assetName: h.issuer,
      action,
      instrument,
      usdValue: estDeltaUsd > 0 && !h.putCall ? estDeltaUsd : h.valueUsd,
      sharesOrQty: Math.abs(shareDiff) || h.shares,
      changePercent: pctChange,
      portfolioWeight: weight,
      summary: `${fund.whaleName} ${verb} · movimiento est. ${formatUsdShort(estDeltaUsd > 0 && !h.putCall ? estDeltaUsd : h.valueUsd)} (tenencia total ${formatUsdShort(h.valueUsd)})`,
      details: {
        filingDate: latestFilingDate,
        reportDate: latestReportDate,
        cusip: h.cusip,
        prevShares: prev.shares,
        newShares: h.shares,
        totalHoldingUsd: h.valueUsd,
        sourceUrl: filingUrl,
      },
      occurredAt,
    });
  }

  // 2. Evaluate EXITED positions (was in previous quarter, completely removed now!)
  for (const prev of prevHoldings) {
    if (currMap.has(prev.key)) continue;
    const instrument: "STOCK" | "CALL" | "PUT" = prev.putCall ?? "STOCK";
    const label = prev.putCall ? `opciones ${prev.putCall} de ${prev.ticker}` : `${prev.ticker} (${prev.issuer})`;

    moves.push({
      externalKey: `13F:${fund.whaleId}:${latestAcc}:${prev.key}:EXIT`,
      category: "INSTITUTIONAL_13F",
      whaleId: fund.whaleId,
      whaleName: fund.whaleName,
      symbol: prev.ticker,
      assetName: prev.issuer,
      action: "EXIT_POSITION",
      instrument,
      usdValue: prev.valueUsd,
      sharesOrQty: prev.shares,
      changePercent: -100,
      portfolioWeight: 0,
      summary: `${fund.whaleName} sacó por completo ${label} de su portafolio (posición previa ${formatUsdShort(prev.valueUsd)})`,
      details: {
        filingDate: latestFilingDate,
        reportDate: latestReportDate,
        cusip: prev.cusip,
        prevShares: prev.shares,
        newShares: 0,
        sourceUrl: filingUrl,
      },
      occurredAt,
    });
  }

  // Keep only mega institutional moves >= $10,000,000 USD (zero small-ticket noise)
  const significantMoves = moves.filter((m) => m.usdValue >= 10_000_000);

  // Prioritize options (CALL/PUT), NEW_POSITION, EXIT_POSITION, and largest USD moves
  significantMoves.sort((a, b) => {
    const prio = (act: string) =>
      act === "CALL" || act === "PUT"
        ? 3
        : act === "NEW_POSITION" || act === "EXIT_POSITION"
          ? 2
          : 1;
    const pDiff = prio(b.action) - prio(a.action);
    if (pDiff !== 0) return pDiff;
    return b.usdValue - a.usdValue;
  });

  return {
    moves: significantMoves.slice(0, maxMoves),
    portfolio,
  };
}
