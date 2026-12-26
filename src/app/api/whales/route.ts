import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { getCedearInfo } from "@/lib/whales/cedear-map";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureSqliteWal();

  const params = req.nextUrl.searchParams;
  const marketTab = (params.get("market") || "ALL").toUpperCase(); // ALL | CRYPTO | USA | CEDEAR
  const whaleId = params.get("whaleId");
  const action = params.get("action");
  const search = params.get("search")?.trim().toUpperCase();
  const limitParam = Number(params.get("limit") || 150);
  const take = Number.isFinite(limitParam) ? Math.min(250, Math.max(1, Math.floor(limitParam))) : 150;

  const MIN_DISPLAY_WHALE_USD = 10_000_000;

  const where: Record<string, unknown> = {
    usdValue: { gte: MIN_DISPLAY_WHALE_USD },
  };
  if (whaleId && whaleId !== "ALL") where.whaleId = whaleId;
  if (action && action !== "ALL") where.action = action;
  if (marketTab === "CRYPTO") {
    where.category = "CRYPTO_WHALE";
  } else if (marketTab === "USA" || marketTab === "CEDEAR") {
    where.category = { not: "CRYPTO_WHALE" };
  }
  if (search) {
    where.OR = [
      { symbol: { contains: search } },
      { assetName: { contains: search } },
      { whaleName: { contains: search } },
    ];
  }

  const [rawAlerts, allForStats, portfolioRows, dbAssets] = await Promise.all([
    prisma.whaleAlert.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { usdValue: "desc" }],
      take: marketTab === "CEDEAR" ? 250 : take,
    }),
    prisma.whaleAlert.findMany({
      where: { usdValue: { gte: MIN_DISPLAY_WHALE_USD } },
      select: {
        category: true,
        symbol: true,
        action: true,
        instrument: true,
        usdValue: true,
      },
    }),
    prisma.whalePortfolioHolding.findMany({
      orderBy: [{ whaleId: "asc" }, { valueUsd: "desc" }],
    }),
    isDemoMode()
      ? Promise.resolve(DEFAULT_ASSETS)
      : prisma.asset.findMany({
          select: { symbol: true, market: true, baseSymbol: true, cedearRatio: true },
        }),
  ]);

  // Map watchlist symbols & DB CEDEAR ratios for direct chart links
  const watchlistSymbolSet = new Set(dbAssets.map((a) => a.symbol));
  const dbCedearRatioByBase = new Map<string, number>();
  for (const a of dbAssets) {
    if (a.market === "CEDEAR" && a.baseSymbol && a.cedearRatio) {
      dbCedearRatioByBase.set(a.baseSymbol.toUpperCase(), a.cedearRatio);
    }
  }

  const resolveCedear = (symbol: string, isCrypto: boolean) => {
    if (isCrypto) return { hasCedear: false, cedearRatio: null as number | null };
    const clean = symbol.trim().toUpperCase().replace(/\.CEDEAR$/, "");
    const dbRatio = dbCedearRatioByBase.get(clean);
    if (dbRatio) return { hasCedear: true, cedearRatio: dbRatio };
    const mapped = getCedearInfo(clean);
    return { hasCedear: mapped.hasCedear, cedearRatio: mapped.ratio };
  };

  // Market counts & KPIs
  let totalBuyUsd = 0;
  let totalSellUsd = 0;
  let optionsCount = 0;
  let cryptoCount = 0;
  let usaCount = 0;
  let cedearCount = 0;

  for (const r of allForStats) {
    const isCrypto = r.category === "CRYPTO_WHALE";
    if (isCrypto) {
      cryptoCount += 1;
    } else {
      usaCount += 1;
      if (resolveCedear(r.symbol, false).hasCedear) {
        cedearCount += 1;
      }
    }
    if (r.action === "NEW_POSITION" || r.action === "BUY" || r.action === "CALL") {
      totalBuyUsd += r.usdValue;
    } else if (r.action === "SELL" || r.action === "EXIT_POSITION" || r.action === "PUT") {
      totalSellUsd += r.usdValue;
    }
    if (r.instrument === "CALL" || r.instrument === "PUT") optionsCount += 1;
  }

  const enrichedAlerts = rawAlerts
    .map((a) => {
      const isCrypto = a.category === "CRYPTO_WHALE";
      const { hasCedear, cedearRatio } = resolveCedear(a.symbol, isCrypto);
      let details: Record<string, unknown> = {};
      try {
        details = JSON.parse(a.details) as Record<string, unknown>;
      } catch {
        details = {};
      }

      const cedearSymbol = `${a.symbol}.CEDEAR`;
      const chartSymbol = isCrypto
        ? watchlistSymbolSet.has(a.symbol)
          ? a.symbol
          : null
        : marketTab === "CEDEAR" && watchlistSymbolSet.has(cedearSymbol)
          ? cedearSymbol
          : watchlistSymbolSet.has(a.symbol)
            ? a.symbol
            : watchlistSymbolSet.has(cedearSymbol)
              ? cedearSymbol
              : null;

      return {
        id: a.id,
        category: a.category,
        marketSegment: isCrypto ? "CRYPTO" : "USA",
        hasCedear,
        cedearRatio,
        chartSymbol,
        whaleId: a.whaleId,
        whaleName: a.whaleName,
        symbol: a.symbol,
        assetName: a.assetName,
        action: a.action,
        instrument: a.instrument,
        usdValue: a.usdValue,
        sharesOrQty: a.sharesOrQty,
        changePercent: a.changePercent,
        portfolioWeight: a.portfolioWeight,
        summary: a.summary,
        details,
        occurredAt: a.occurredAt.toISOString(),
        createdAt: a.createdAt.toISOString(),
      };
    })
    .filter((item) => (marketTab === "CEDEAR" ? item.hasCedear : true))
    .slice(0, take);

  // Group stored portfolios by whaleId
  const portfoliosByWhale = new Map<
    string,
    {
      whaleId: string;
      whaleName: string;
      asOfDate: string;
      source: string;
      totalValueUsd: number;
      holdingsCount: number;
      callsCount: number;
      putsCount: number;
      holdings: Array<{
        id: string;
        symbol: string;
        assetName: string;
        instrument: string;
        shares: number;
        valueUsd: number;
        weight: number;
        hasCedear: boolean;
        cedearRatio: number | null;
      }>;
    }
  >();

  for (const row of portfolioRows) {
    const { hasCedear, cedearRatio } = resolveCedear(row.symbol, false);
    let group = portfoliosByWhale.get(row.whaleId);
    if (!group) {
      group = {
        whaleId: row.whaleId,
        whaleName: row.whaleName,
        asOfDate: row.asOfDate,
        source: row.source,
        totalValueUsd: 0,
        holdingsCount: 0,
        callsCount: 0,
        putsCount: 0,
        holdings: [],
      };
      portfoliosByWhale.set(row.whaleId, group);
    }
    group.totalValueUsd += row.valueUsd;
    group.holdingsCount += 1;
    if (row.instrument === "CALL") group.callsCount += 1;
    if (row.instrument === "PUT") group.putsCount += 1;
    group.holdings.push({
      id: row.id,
      symbol: row.symbol,
      assetName: row.assetName,
      instrument: row.instrument,
      shares: row.shares,
      valueUsd: row.valueUsd,
      weight: row.weight,
      hasCedear,
      cedearRatio,
    });
  }

  return NextResponse.json(
    {
      kpis: {
        totalAlerts: allForStats.length,
        totalBuyUsd,
        totalSellUsd,
        optionsCount,
        cryptoCount,
        usaCount,
        cedearCount,
      },
      alerts: enrichedAlerts,
      portfolios: Array.from(portfoliosByWhale.values()),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
