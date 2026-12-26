import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { fetchAllLiveMarketNews, RawNewsArticle, syncMarketNews } from "@/lib/news";
import { looksSpanish, translateHeadlinesToSpanish } from "@/lib/news/translate";
import { getCedearInfo } from "@/lib/whales/cedear-map";

export const dynamic = "force-dynamic";

let demoNewsCache: { fetchedAt: number; items: RawNewsArticle[] } | null = null;

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const marketTab = (params.get("market") || "ALL").toUpperCase(); // ALL | CRYPTO | USA | CEDEAR | MACRO
  const impactFilter = (params.get("impact") || "ALL").toUpperCase(); // ALL | HIGH_ONLY | CRITICAL
  const sentimentFilter = (params.get("sentiment") || "ALL").toUpperCase(); // ALL | BULLISH | BEARISH
  const search = params.get("search")?.trim().toUpperCase();
  const limitParam = Number(params.get("limit") || 60);
  const take = Number.isFinite(limitParam) ? Math.min(120, Math.max(1, Math.floor(limitParam))) : 60;

  const demoMode = isDemoMode();

  let rawItems: Array<{
    id: string;
    market: string;
    symbol: string;
    assetLabel: string;
    shortHeadline: string;
    originalTitle: string;
    source: string;
    url: string;
    impact: string;
    sentiment: string;
    eventTag: string | null;
    publishedAt: Date;
  }> = [];

  let watchlistSymbols: Set<string>;

  if (demoMode) {
    watchlistSymbols = new Set(DEFAULT_ASSETS.map((a) => a.symbol));
    if (!demoNewsCache || Date.now() - demoNewsCache.fetchedAt > 90_000) {
      const live = await fetchAllLiveMarketNews();
      demoNewsCache = { fetchedAt: Date.now(), items: live };
    }
    rawItems = demoNewsCache.items.map((n, idx) => ({
      id: `demo-${idx}-${n.externalKey}`,
      ...n,
    }));
  } else {
    await ensureSqliteWal();
    const count = await prisma.newsAlert.count();
    if (count === 0) {
      await syncMarketNews({ notify: false });
    }
    const [dbNews, dbAssets] = await Promise.all([
      prisma.newsAlert.findMany({
        orderBy: [{ publishedAt: "desc" }],
        take: 150,
      }),
      prisma.asset.findMany({
        select: { symbol: true },
      }),
    ]);

    // Auto-heal any legacy truncated ("…") or untranslated English titles straight from full originalTitle
    const needsRepair = dbNews.filter((n) => {
      const body = n.shortHeadline.replace(/^[A-Z0-9]+:\s*/i, "");
      return body.endsWith("…") || body.endsWith("...") || !looksSpanish(body);
    });

    if (needsRepair.length > 0) {
      const repairedSpanish = await translateHeadlinesToSpanish(
        needsRepair.map((n) => n.originalTitle),
      );
      await Promise.allSettled(
        needsRepair.map(async (item, idx) => {
          const es = repairedSpanish[idx];
          if (!es) return;
          const prefix = item.symbol.replace(/USDT$/, "");
          const nextHeadline = es.toUpperCase().startsWith(`${prefix.toUpperCase()}:`)
            ? es
            : `${prefix}: ${es}`;
          item.shortHeadline = nextHeadline;
          await prisma.newsAlert
            .update({
              where: { id: item.id },
              data: { shortHeadline: nextHeadline },
            })
            .catch(() => {});
        }),
      );
    }

    rawItems = dbNews;
    watchlistSymbols = new Set(dbAssets.map((a) => a.symbol));
  }

  // Enrich with CEDEAR availability & chart link
  const enrichedAll = rawItems.map((n) => {
    const isCrypto = n.market === "CRYPTO";
    const cleanTicker = n.symbol.toUpperCase().replace(/\.CEDEAR$/, "");
    const cedearInfo = isCrypto
      ? { hasCedear: false, ratio: null as number | null }
      : getCedearInfo(cleanTicker);

    const cedearSym = `${cleanTicker}.CEDEAR`;
    const chartSymbol = isCrypto
      ? watchlistSymbols.has(n.symbol)
        ? n.symbol
        : null
      : marketTab === "CEDEAR" && watchlistSymbols.has(cedearSym)
        ? cedearSym
        : watchlistSymbols.has(cleanTicker)
          ? cleanTicker
          : watchlistSymbols.has(cedearSym)
            ? cedearSym
            : null;

    return {
      id: n.id,
      market: n.market,
      symbol: n.symbol,
      assetLabel: n.assetLabel,
      shortHeadline: n.shortHeadline,
      originalTitle: n.originalTitle,
      source: n.source,
      url: n.url,
      impact: n.impact as "CRITICAL" | "HIGH" | "NORMAL",
      sentiment: n.sentiment as "BULLISH" | "BEARISH" | "NEUTRAL",
      eventTag: n.eventTag,
      hasCedear: cedearInfo.hasCedear,
      cedearRatio: cedearInfo.ratio,
      chartSymbol,
      publishedAt: n.publishedAt.toISOString(),
    };
  });

  // Compute KPI counts on full dataset
  const kpis = {
    total: enrichedAll.length,
    criticalOrHigh: enrichedAll.filter((n) => n.impact === "CRITICAL" || n.impact === "HIGH").length,
    bullish: enrichedAll.filter((n) => n.sentiment === "BULLISH").length,
    bearish: enrichedAll.filter((n) => n.sentiment === "BEARISH").length,
    cryptoCount: enrichedAll.filter((n) => n.market === "CRYPTO").length,
    usaCount: enrichedAll.filter((n) => n.market === "USA" || n.market === "MACRO").length,
    cedearCount: enrichedAll.filter((n) => n.hasCedear).length,
  };

  // Apply active filters
  const filtered = enrichedAll
    .filter((n) => {
      if (marketTab === "CRYPTO" && n.market !== "CRYPTO") return false;
      if (marketTab === "USA" && n.market !== "USA" && n.market !== "MACRO") return false;
      if (marketTab === "CEDEAR" && !n.hasCedear) return false;
      if (impactFilter === "CRITICAL" && n.impact !== "CRITICAL") return false;
      if (impactFilter === "HIGH_ONLY" && n.impact === "NORMAL") return false;
      if (sentimentFilter === "BULLISH" && n.sentiment !== "BULLISH") return false;
      if (sentimentFilter === "BEARISH" && n.sentiment !== "BEARISH") return false;
      if (search) {
        const hay = `${n.symbol} ${n.assetLabel} ${n.shortHeadline} ${n.originalTitle} ${n.source}`.toUpperCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .slice(0, take);

  return NextResponse.json(
    { kpis, news: filtered },
    { headers: { "Cache-Control": "no-store" } },
  );
}
