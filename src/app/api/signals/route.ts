import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { getSchedulerStatus } from "@/lib/engine/scheduler";
import { isCloudSyncStale } from "@/lib/engine/cloud-sync";

export const dynamic = "force-dynamic";

let lastDemoHygieneMs = 0;

export async function GET(req: NextRequest) {
  await ensureSqliteWal();

  // Fast hygiene in DEMO_MODE (Vercel): purge legacy <82 active signals & align threshold
  if (isDemoMode() && Date.now() - lastDemoHygieneMs > 5 * 60_000) {
    lastDemoHygieneMs = Date.now();
    await prisma.appConfig
      .updateMany({
        where: { id: "default", minConfluenceScore: { lt: 82 } },
        data: { minConfluenceScore: 82 },
      })
      .catch(() => {});
    await prisma.signal
      .updateMany({
        where: { status: "ACTIVE", score: { lt: 82 } },
        data: { status: "CANCELLED", closedAt: new Date() },
      })
      .catch(() => {});
  }

  const params = req.nextUrl.searchParams;
  const market = params.get("market");
  const type = params.get("type");
  const status = params.get("status");
  const timeframe = params.get("timeframe");
  const symbol = params.get("symbol");
  const search = params.get("search")?.trim().toUpperCase();
  const limitParam = Number(params.get("limit") || 250);
  const take = Number.isFinite(limitParam) ? Math.min(250, Math.max(1, Math.floor(limitParam))) : 250;

  // Compute global KPIs over full signal history (unfiltered)
  const allSignals = await prisma.signal.findMany({
    select: {
      market: true,
      status: true,
      pnlPercent: true,
    },
  });

  let active = 0;
  let won = 0;
  let lost = 0;
  let cancelled = 0;
  let grossWinPnl = 0;
  let grossLossPnl = 0;
  let totalClosedPnl = 0;

  const byMarket: Record<string, { total: number; active: number; won: number; lost: number; winRate: number }> = {
    CRYPTO: { total: 0, active: 0, won: 0, lost: 0, winRate: 0 },
    STOCK_FUTURES: { total: 0, active: 0, won: 0, lost: 0, winRate: 0 },
    USA: { total: 0, active: 0, won: 0, lost: 0, winRate: 0 },
    CEDEAR: { total: 0, active: 0, won: 0, lost: 0, winRate: 0 },
  };

  for (const s of allSignals) {
    const bucket = byMarket[s.market];
    if (bucket) bucket.total += 1;

    if (s.status === "ACTIVE") {
      active += 1;
      if (bucket) bucket.active += 1;
    } else if (s.status === "WON") {
      won += 1;
      if (bucket) bucket.won += 1;
      const pnl = s.pnlPercent ?? 0;
      grossWinPnl += Math.max(0, pnl);
      totalClosedPnl += pnl;
    } else if (s.status === "LOST") {
      lost += 1;
      if (bucket) bucket.lost += 1;
      const pnl = s.pnlPercent ?? 0;
      grossLossPnl += Math.abs(Math.min(0, pnl));
      totalClosedPnl += pnl;
    } else if (s.status === "CANCELLED" || s.status === "INVALIDATED") {
      cancelled += 1;
    }
  }

  for (const key of Object.keys(byMarket)) {
    const b = byMarket[key];
    const resolved = b.won + b.lost;
    b.winRate = resolved > 0 ? Number(((b.won / resolved) * 100).toFixed(1)) : 0;
  }

  const resolvedTotal = won + lost;
  const winRate = resolvedTotal > 0 ? Number(((won / resolvedTotal) * 100).toFixed(1)) : 0;
  const avgPnlPercent =
    resolvedTotal > 0 ? Number((totalClosedPnl / resolvedTotal).toFixed(2)) : 0;
  const profitFactor =
    grossLossPnl > 0
      ? Number((grossWinPnl / grossLossPnl).toFixed(2))
      : grossWinPnl > 0
        ? 99
        : 0;

  // Filtered table query
  const where: Record<string, unknown> = {};
  if (market && market !== "ALL") where.market = market;
  if (type && type !== "ALL") where.type = type;
  if (status && status !== "ALL") where.status = status;
  if (timeframe && timeframe !== "ALL") where.timeframe = timeframe;
  if (symbol) where.symbol = symbol.toUpperCase();
  if (search) {
    where.symbol = { contains: search };
  }

  const rows = await prisma.signal.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
  });

  const signals = rows.map((r) => {
    let reasons: string[] = [];
    let indicatorsSnapshot: Record<string, unknown> = {};
    try {
      reasons = JSON.parse(r.reasons) as string[];
    } catch {
      reasons = [];
    }
    try {
      indicatorsSnapshot = JSON.parse(r.indicatorsSnapshot) as Record<string, unknown>;
    } catch {
      indicatorsSnapshot = {};
    }

    return {
      id: r.id,
      assetId: r.assetId,
      symbol: r.symbol,
      market: r.market,
      timeframe: r.timeframe,
      type: r.type,
      status: r.status,
      score: r.score,
      entryPrice: r.entryPrice,
      stopLoss: r.stopLoss,
      takeProfit: r.takeProfit,
      riskRewardRatio: r.riskRewardRatio,
      exitPrice: r.exitPrice,
      pnlPercent: r.pnlPercent,
      currency: r.currency,
      reasons,
      indicatorsSnapshot,
      notifiedTelegram: r.notifiedTelegram,
      candleTimestamp: r.candleTimestamp.toISOString(),
      createdAt: r.createdAt.toISOString(),
      closedAt: r.closedAt?.toISOString() ?? null,
    };
  });

  return NextResponse.json(
    {
      kpis: {
        total: allSignals.length,
        active,
        won,
        lost,
        cancelled,
        winRate,
        avgPnlPercent,
        profitFactor,
        byMarket,
      },
      scheduler: getSchedulerStatus(),
      staleDemoSync: isDemoMode() && isCloudSyncStale(12 * 60_000),
      signals,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
