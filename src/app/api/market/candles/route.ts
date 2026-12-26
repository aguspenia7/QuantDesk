import { NextRequest, NextResponse } from "next/server";
import { getMarketCandlesWithAnalysis } from "@/lib/market/candles";
import { Timeframe } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_TIMEFRAMES = new Set<Timeframe>(["1m", "5m", "15m", "1h", "4h", "1d"]);

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim();
  const tfParam = (req.nextUrl.searchParams.get("timeframe") || "1h") as Timeframe;
  const modeParam = req.nextUrl.searchParams.get("mode") === "ars" ? "ars" : "usd";

  if (!symbol) {
    return NextResponse.json({ error: "Parámetro symbol requerido" }, { status: 400 });
  }
  if (!VALID_TIMEFRAMES.has(tfParam)) {
    return NextResponse.json(
      { error: "Temporalidad inválida. Usar: 1m, 5m, 15m, 1h, 4h, 1d" },
      { status: 400 },
    );
  }

  try {
    const payload = await getMarketCandlesWithAnalysis(symbol, tfParam, modeParam);
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error cargando velas";
    const status = message.includes("no encontrado") ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
