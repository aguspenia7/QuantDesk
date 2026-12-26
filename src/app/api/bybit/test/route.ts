import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { getBybitOpenPositions, getBybitWalletBalance } from "@/lib/bybit/client";

export const dynamic = "force-dynamic";

function maskKey(val: string): string {
  if (val.length <= 10) return "••••••••";
  return `${val.slice(0, 6)}••••••${val.slice(-4)}`;
}

export async function POST(req: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json(
      {
        ok: false,
        error: "Modo Demo público activo: las pruebas de API Key están deshabilitadas. Podés simular órdenes desde Radar de Señales.",
      },
      { status: 403 },
    );
  }
  await ensureSqliteWal();
  try {
    let body: { apiKey?: string; apiSecret?: string; testnet?: boolean } = {};
    try {
      body = (await req.json()) as { apiKey?: string; apiSecret?: string; testnet?: boolean };
    } catch {
      body = {};
    }

    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });

    const keyInput = body.apiKey?.trim();
    const secretInput = body.apiSecret?.trim();

    const apiKey =
      keyInput && !keyInput.includes("••••") ? keyInput : cfg?.bybitApiKey || "";
    const apiSecret =
      secretInput && !secretInput.includes("••••") ? secretInput : cfg?.bybitApiSecret || "";
    const testnet = typeof body.testnet === "boolean" ? body.testnet : cfg?.bybitTestnet ?? false;

    if (!apiKey || !apiSecret) {
      return NextResponse.json(
        { ok: false, error: "Ingresá tu BYBIT_API_KEY y BYBIT_API_SECRET primero." },
        { status: 400 },
      );
    }

    const creds = { apiKey, apiSecret, testnet };
    const [balRes, positions] = await Promise.all([
      getBybitWalletBalance(creds),
      getBybitOpenPositions(creds),
    ]);

    if (!balRes.ok) {
      return NextResponse.json({ ok: false, error: balRes.error }, { status: 400 });
    }

    // Auto-persist verified credentials and enable Bybit so the account stays connected immediately
    await prisma.appConfig.upsert({
      where: { id: "default" },
      update: {
        bybitApiKey: apiKey,
        bybitApiSecret: apiSecret,
        bybitTestnet: testnet,
        bybitEnabled: true,
      },
      create: {
        id: "default",
        bybitApiKey: apiKey,
        bybitApiSecret: apiSecret,
        bybitTestnet: testnet,
        bybitEnabled: true,
      },
    });

    return NextResponse.json({
      ok: true,
      autoSaved: true,
      testnet,
      bybitApiKeyMasked: maskKey(apiKey),
      balance: balRes.balance,
      positions,
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const message = raw.includes("Unknown argument")
      ? "El servidor tiene en memoria la versión anterior de la base de datos. Frená npm run dev con Ctrl+C y volvé a iniciarlo."
      : "Error conectando con Bybit. Verificá tus claves e intentá nuevamente.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
