import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { closeBybitLinearPosition } from "@/lib/bybit/client";

export const dynamic = "force-dynamic";

const closeSchema = z.object({
  orderId: z.string().optional().nullable(),
  symbol: z.string().min(3).max(24),
  side: z.enum(["Buy", "Sell"]),
  qty: z.string().min(1),
});

export async function POST(req: NextRequest) {
  await ensureSqliteWal();
  try {
    const body = await req.json();
    const parsed = closeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Parámetros inválidos para cerrar la posición." },
        { status: 400 },
      );
    }

    const { orderId, symbol, side, qty } = parsed.data;
    const demoMode = isDemoMode();

    if (demoMode) {
      if (orderId) {
        await prisma.bybitOrder.update({
          where: { id: orderId },
          data: { status: "CLOSED_DEMO" },
        });
      }
      return NextResponse.json({
        ok: true,
        simulated: true,
        message: `Posición demo de ${symbol} cerrada.`,
      });
    }

    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
    if (!cfg?.bybitEnabled || !cfg.bybitApiKey || !cfg.bybitApiSecret) {
      return NextResponse.json(
        { ok: false, error: "Cuenta de Bybit no configurada." },
        { status: 400 },
      );
    }

    const res = await closeBybitLinearPosition(
      {
        apiKey: cfg.bybitApiKey,
        apiSecret: cfg.bybitApiSecret,
        testnet: cfg.bybitTestnet,
      },
      {
        symbol,
        positionSide: side,
        qty,
      },
    );

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error || "No se pudo cerrar la posición en Bybit." },
        { status: 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      orderId: res.orderId,
      message: `Posición de ${symbol} cerrada a mercado en Bybit.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error cerrando posición en Bybit";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
