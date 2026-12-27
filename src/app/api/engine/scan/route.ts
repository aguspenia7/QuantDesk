import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { scanMarketsForSignals } from "@/lib/engine/scanner";
import { MarketType, Timeframe } from "@/lib/types";

export const dynamic = "force-dynamic";

const scanBodySchema = z
  .object({
    timeframes: z.array(z.enum(["1m", "5m", "15m", "1h", "4h", "1d"])).optional(),
    market: z.enum(["ALL", "CRYPTO", "STOCK_FUTURES", "USA", "CEDEAR"]).optional(),
    minScoreOverride: z.number().min(30).max(95).optional(),
    persistSignals: z.boolean().optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  try {
    let rawBody: unknown = undefined;
    try {
      rawBody = await req.json();
    } catch {
      rawBody = undefined;
    }

    const parsed = scanBodySchema.safeParse(rawBody);
    const opts = parsed.success && parsed.data ? parsed.data : {};

    const result = await scanMarketsForSignals({
      timeframes: opts.timeframes as Timeframe[] | undefined,
      market: opts.market as MarketType | "ALL" | undefined,
      minScoreOverride: opts.minScoreOverride,
      persistSignals: opts.persistSignals ?? true,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error ejecutando scanner";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
