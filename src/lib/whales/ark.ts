import { prisma } from "@/lib/db";

const ARK_FUNDS = [
  {
    fund: "ARKK",
    url: "https://assets.ark-funds.com/fund-documents/funds-etf-csv/ARK_INNOVATION_ETF_ARKK_HOLDINGS.csv",
  },
  {
    fund: "ARKW",
    url: "https://assets.ark-funds.com/fund-documents/funds-etf-csv/ARK_NEXT_GENERATION_INTERNET_ETF_ARKW_HOLDINGS.csv",
  },
  {
    fund: "ARKQ",
    url: "https://assets.ark-funds.com/fund-documents/funds-etf-csv/ARK_AUTONOMOUS_TECH._&_ROBOTICS_ETF_ARKQ_HOLDINGS.csv",
  },
] as const;

export interface ArkHoldingRow {
  asOfDate: string;
  fund: string;
  company: string;
  ticker: string;
  cusip: string;
  shares: number;
  marketValue: number;
  weight: number;
}

export interface ArkDailyMove {
  externalKey: string;
  category: "ARK_DAILY";
  whaleId: "ARK";
  whaleName: string;
  symbol: string;
  assetName: string;
  action: "NEW_POSITION" | "BUY" | "SELL" | "EXIT_POSITION";
  instrument: "STOCK";
  usdValue: number;
  sharesOrQty: number;
  changePercent: number | null;
  portfolioWeight: number;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: Date;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[$,%\s,]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseUsDate(dateStr: string): Date {
  // Format: MM/DD/YYYY
  const parts = dateStr.split("/");
  if (parts.length === 3) {
    const [m, d, y] = parts.map(Number);
    if (m && d && y) return new Date(Date.UTC(y, m - 1, d, 20, 0, 0));
  }
  return new Date();
}

function formatUsdShort(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

async function fetchArkFundCsv(fund: string, url: string): Promise<ArkHoldingRow[]> {
  const res = await fetch(url, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return [];

  const text = await res.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const rows: ArkHoldingRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 8) continue;
    const [asOfDate, f, company, ticker, cusip, sharesStr, mvStr, weightStr] = cols;
    if (!asOfDate || !ticker || !cusip || !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(asOfDate)) continue;

    const cleanTicker = ticker.split(/\s+/)[0].toUpperCase();
    const shares = parseNumber(sharesStr);
    const marketValue = parseNumber(mvStr);
    const weight = parseNumber(weightStr);
    if (shares <= 0 || marketValue <= 0) continue;

    rows.push({
      asOfDate,
      fund: f || fund,
      company,
      ticker: cleanTicker,
      cusip,
      shares,
      marketValue,
      weight,
    });
  }

  return rows;
}

/**
 * Fetches latest official daily ARK Invest ETF holdings, persists snapshot,
 * and diffs against the previous stored trading day to detect buys/sells/adds/exits.
 */
export async function syncArkDailyHoldings(): Promise<{
  holdings: ArkHoldingRow[];
  moves: ArkDailyMove[];
}> {
  const allHoldings: ArkHoldingRow[] = [];
  const moves: ArkDailyMove[] = [];

  for (const cfg of ARK_FUNDS) {
    try {
      const currentRows = await fetchArkFundCsv(cfg.fund, cfg.url);
      if (currentRows.length === 0) continue;

      const currentDate = currentRows[0].asOfDate;
      allHoldings.push(...currentRows);

      // Look for most recent previous date stored for this fund
      const prevDateRow = await prisma.arkHoldingSnapshot.findFirst({
        where: { fund: cfg.fund, asOfDate: { not: currentDate } },
        orderBy: { updatedAt: "desc" },
        select: { asOfDate: true },
      });

      if (prevDateRow) {
        const prevRows = await prisma.arkHoldingSnapshot.findMany({
          where: { fund: cfg.fund, asOfDate: prevDateRow.asOfDate },
        });
        const prevByCusip = new Map(prevRows.map((r) => [r.cusip, r]));
        const currByCusip = new Map(currentRows.map((r) => [r.cusip, r]));
        const occurredAt = parseUsDate(currentDate);

        for (const row of currentRows) {
          const prev = prevByCusip.get(row.cusip);
          if (!prev) {
            if (row.marketValue < 10_000_000) continue;
            moves.push({
              externalKey: `ARK:${cfg.fund}:${currentDate}:${row.cusip}:NEW`,
              category: "ARK_DAILY",
              whaleId: "ARK",
              whaleName: `Cathie Wood (${cfg.fund})`,
              symbol: row.ticker,
              assetName: row.company,
              action: "NEW_POSITION",
              instrument: "STOCK",
              usdValue: row.marketValue,
              sharesOrQty: row.shares,
              changePercent: 100,
              portfolioWeight: row.weight,
              summary: `Cathie Wood (${cfg.fund}) incorporó ${row.ticker} (${row.company}) por ${formatUsdShort(row.marketValue)} (${row.weight}% del ETF)`,
              details: {
                fund: cfg.fund,
                asOfDate: currentDate,
                prevDate: prevDateRow.asOfDate,
                prevShares: 0,
                newShares: row.shares,
                sourceUrl: cfg.url,
              },
              occurredAt,
            });
            continue;
          }

          const diff = row.shares - prev.shares;
          const pct = prev.shares > 0 ? Number(((diff / prev.shares) * 100).toFixed(2)) : 0;
          if (Math.abs(pct) < 1.5) continue;

          const estPrice = row.shares > 0 ? row.marketValue / row.shares : 0;
          const deltaUsd = Math.abs(diff) * estPrice;
          if (deltaUsd < 10_000_000) continue;

          const action = diff > 0 ? "BUY" : "SELL";
          moves.push({
            externalKey: `ARK:${cfg.fund}:${currentDate}:${row.cusip}:${action}`,
            category: "ARK_DAILY",
            whaleId: "ARK",
            whaleName: `Cathie Wood (${cfg.fund})`,
            symbol: row.ticker,
            assetName: row.company,
            action,
            instrument: "STOCK",
            usdValue: deltaUsd,
            sharesOrQty: Math.abs(diff),
            changePercent: pct,
            portfolioWeight: row.weight,
            summary: `Cathie Wood (${cfg.fund}) ${diff > 0 ? "compró" : "vendió"} ${Math.abs(Math.round(diff)).toLocaleString("en-US")} acciones de ${row.ticker} (${formatUsdShort(deltaUsd)}, ${diff > 0 ? "+" : ""}${pct}%)`,
            details: {
              fund: cfg.fund,
              asOfDate: currentDate,
              prevDate: prevDateRow.asOfDate,
              prevShares: prev.shares,
              newShares: row.shares,
              totalHoldingUsd: row.marketValue,
              sourceUrl: cfg.url,
            },
            occurredAt,
          });
        }

        for (const prev of prevRows) {
          if (currByCusip.has(prev.cusip)) continue;
          if (prev.marketValue < 10_000_000) continue;
          moves.push({
            externalKey: `ARK:${cfg.fund}:${currentDate}:${prev.cusip}:EXIT`,
            category: "ARK_DAILY",
            whaleId: "ARK",
            whaleName: `Cathie Wood (${cfg.fund})`,
            symbol: prev.ticker,
            assetName: prev.company,
            action: "EXIT_POSITION",
            instrument: "STOCK",
            usdValue: prev.marketValue,
            sharesOrQty: prev.shares,
            changePercent: -100,
            portfolioWeight: 0,
            summary: `Cathie Wood (${cfg.fund}) sacó completamente ${prev.ticker} (${prev.company}) del ETF (posición previa ${formatUsdShort(prev.marketValue)})`,
            details: {
              fund: cfg.fund,
              asOfDate: currentDate,
              prevDate: prevDateRow.asOfDate,
              prevShares: prev.shares,
              newShares: 0,
              sourceUrl: cfg.url,
            },
            occurredAt,
          });
        }
      }

      // Persist latest daily snapshot cleanly
      for (const row of currentRows) {
        await prisma.arkHoldingSnapshot
          .upsert({
            where: {
              asOfDate_fund_cusip: {
                asOfDate: row.asOfDate,
                fund: row.fund,
                cusip: row.cusip,
              },
            },
            update: {
              shares: row.shares,
              marketValue: row.marketValue,
              weight: row.weight,
            },
            create: {
              asOfDate: row.asOfDate,
              fund: row.fund,
              ticker: row.ticker,
              company: row.company,
              cusip: row.cusip,
              shares: row.shares,
              marketValue: row.marketValue,
              weight: row.weight,
            },
          })
          .catch(() => {});
      }
    } catch {
      // Resilient per fund
    }
  }

  return { holdings: allHoldings, moves };
}
