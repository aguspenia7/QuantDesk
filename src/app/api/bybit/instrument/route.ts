import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { getBybitInstrumentInfo } from "@/lib/bybit/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureSqliteWal();
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) {
    return NextResponse.json({ error: "Parámetro symbol requerido" }, { status: 400 });
  }

  const demoMode = isDemoMode();
  let testnet = false;
  let bybitConfigured = demoMode;

  if (!demoMode) {
    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
    testnet = cfg?.bybitTestnet ?? false;
    bybitConfigured = Boolean(cfg?.bybitEnabled && cfg?.bybitApiKey && cfg?.bybitApiSecret);
  }

  const info = await getBybitInstrumentInfo(symbol, testnet);
  if (!info) {
    return NextResponse.json(
      { error: `No se encontró el contrato perpetuo ${symbol} en Bybit Linear.` },
      { status: 404 },
    );
  }

  return NextResponse.json(
    {
      info,
      testnet: demoMode ? true : testnet,
      demoMode,
      bybitConfigured,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
