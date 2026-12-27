import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { fetchBinanceDeepCandles } from "@/lib/market/binance";
import { findDefaultAsset } from "@/lib/market/default-assets";
import { fetchYahooDeepCandles } from "@/lib/market/yahoo";
import { runWalkForwardBacktest } from "@/lib/quant/backtest";
import { MarketType, Timeframe } from "@/lib/types";

export const dynamic = "force-dynamic";

const backtestSchema = z.object({
  symbol: z.string().min(1).max(30),
  timeframe: z.enum(["15m", "1h", "4h", "1d"]).default("1h"),
  initialCapital: z.number().min(50).max(1_000_000).default(1000),
  riskPerTradePct: z.number().min(0.25).max(10).default(2),
  minScore: z.number().min(60).max(95).default(80),
  defaultRiskReward: z.number().min(1.2).max(4).default(1.8),
  enableInvalidation: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = backtestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Parámetros de backtest inválidos", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const {
      symbol,
      timeframe,
      initialCapital,
      riskPerTradePct,
      minScore,
      defaultRiskReward,
      enableInvalidation,
    } = parsed.data;
    const cleanSymbol = symbol.trim().toUpperCase();

    let market: MarketType = cleanSymbol.endsWith("USDT")
      ? "CRYPTO"
      : cleanSymbol.endsWith("-PERP")
        ? "STOCK_FUTURES"
        : cleanSymbol.endsWith(".CEDEAR")
          ? "CEDEAR"
          : "USA";
    let baseSymbol: string | null = null;

    const def = findDefaultAsset(cleanSymbol);
    if (def) {
      market = def.market;
      baseSymbol = def.baseSymbol;
    } else if (!isDemoMode()) {
      await ensureSqliteWal();
      const dbAsset = await prisma.asset.findUnique({
        where: { symbol: cleanSymbol },
        select: { market: true, baseSymbol: true },
      });
      if (dbAsset) {
        market = dbAsset.market as MarketType;
        baseSymbol = dbAsset.baseSymbol;
      }
    }

    const tf = timeframe as Timeframe;
    const candles =
      market === "CRYPTO"
        ? await fetchBinanceDeepCandles(cleanSymbol, tf, 2600)
        : await fetchYahooDeepCandles(
            baseSymbol || cleanSymbol.replace(/(-PERP|\.CEDEAR)$/i, ""),
            tf,
          );

    if (!candles || candles.length < 100) {
      return NextResponse.json(
        { error: `No hay suficientes velas históricas para simular ${cleanSymbol} en ${tf}.` },
        { status: 400 },
      );
    }

    const result = runWalkForwardBacktest(candles, cleanSymbol, market, tf, {
      initialCapital,
      riskPerTradePct,
      minScore,
      defaultRiskReward,
      enableInvalidation,
      maxEvalBars: 2800,
      entryStep: 1,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error ejecutando simulación de backtest";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
