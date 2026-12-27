import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { calculateCedearPriceArs } from "@/lib/market/cedears";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { getCclRate } from "@/lib/market/dolarapi";
import { fetchYahooCandles } from "@/lib/market/yahoo";
import {
  EquityInvestmentEvaluation,
  evaluateEquityInvestment,
} from "@/lib/quant/equity-investment";

export const dynamic = "force-dynamic";

export interface EquityMacroCardDTO extends EquityInvestmentEvaluation {
  cedearSymbol: string | null;
  cedearRatio: number | null;
  cedearPriceArs: number | null;
  cedearZoneLowArs: number | null;
  cedearZoneHighArs: number | null;
  cedearTargetLowArs: number | null;
  cedearTargetHighArs: number | null;
}

let cachedEquitiesMacro: {
  fetchedAt: number;
  cclRate: number | null;
  items: EquityMacroCardDTO[];
} | null = null;

const MACRO_CACHE_TTL_MS = 5 * 60_000;

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (
    !forceRefresh &&
    cachedEquitiesMacro &&
    Date.now() - cachedEquitiesMacro.fetchedAt < MACRO_CACHE_TTL_MS
  ) {
    return NextResponse.json(
      {
        cclRate: cachedEquitiesMacro.cclRate,
        items: cachedEquitiesMacro.items,
        fetchedAt: new Date(cachedEquitiesMacro.fetchedAt).toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  let assets: Array<{
    symbol: string;
    displayName: string;
    market: string;
    baseSymbol: string | null;
    cedearRatio: number | null;
  }>;

  if (isDemoMode()) {
    assets = DEFAULT_ASSETS;
  } else {
    await ensureSqliteWal();
    assets = await prisma.asset.findMany({
      where: { isActive: true, market: { in: ["USA", "CEDEAR"] } },
      select: {
        symbol: true,
        displayName: true,
        market: true,
        baseSymbol: true,
        cedearRatio: true,
      },
      orderBy: { symbol: "asc" },
    });
  }

  const usaAssets = assets.filter((a) => a.market === "USA");
  const cedearByBase = new Map<string, { symbol: string; ratio: number }>();
  for (const a of assets) {
    if (a.market === "CEDEAR" && a.baseSymbol && a.cedearRatio) {
      cedearByBase.set(a.baseSymbol.toUpperCase(), {
        symbol: a.symbol,
        ratio: a.cedearRatio,
      });
    }
  }

  const ccl = await getCclRate();
  const cclRate = ccl?.venta ?? null;

  const items: EquityMacroCardDTO[] = [];
  const BATCH_SIZE = 6;

  for (let i = 0; i < usaAssets.length; i += BATCH_SIZE) {
    const batch = usaAssets.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (asset) => {
        const candles = await fetchYahooCandles(asset.symbol, "1d", 600);
        if (!candles || candles.length < 90) return null;
        const evalRes = evaluateEquityInvestment(candles, asset.symbol, asset.displayName);
        if (!evalRes) return null;

        const ced = cedearByBase.get(asset.symbol.toUpperCase());
        const cedearPriceArs =
          ced && cclRate
            ? Number(calculateCedearPriceArs(evalRes.currentPrice, cclRate, ced.ratio).toFixed(2))
            : null;
        const cedearZoneLowArs =
          ced && cclRate
            ? Number(calculateCedearPriceArs(evalRes.entryZoneLow, cclRate, ced.ratio).toFixed(2))
            : null;
        const cedearZoneHighArs =
          ced && cclRate
            ? Number(calculateCedearPriceArs(evalRes.entryZoneHigh, cclRate, ced.ratio).toFixed(2))
            : null;
        const cedearTargetLowArs =
          ced && cclRate
            ? Number(calculateCedearPriceArs(evalRes.targetBuyLow, cclRate, ced.ratio).toFixed(2))
            : null;
        const cedearTargetHighArs =
          ced && cclRate
            ? Number(calculateCedearPriceArs(evalRes.targetBuyHigh, cclRate, ced.ratio).toFixed(2))
            : null;

        return {
          ...evalRes,
          cedearSymbol: ced?.symbol ?? null,
          cedearRatio: ced?.ratio ?? null,
          cedearPriceArs,
          cedearZoneLowArs,
          cedearZoneHighArs,
          cedearTargetLowArs,
          cedearTargetHighArs,
        } satisfies EquityMacroCardDTO;
      }),
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        items.push(r.value);
      }
    }
  }

  // Sort by highest investment conviction score first
  items.sort((a, b) => b.score - a.score);
  cachedEquitiesMacro = { fetchedAt: Date.now(), cclRate, items };

  return NextResponse.json(
    {
      cclRate,
      items,
      fetchedAt: new Date(cachedEquitiesMacro.fetchedAt).toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
