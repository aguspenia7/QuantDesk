import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";

export const dynamic = "force-dynamic";

const createAlertSchema = z.object({
  symbol: z.string().min(1).max(30),
  market: z.string().min(2).max(20).default("USA"),
  displayName: z.string().min(1).max(80).optional(),
  direction: z.enum(["ABOVE", "BELOW"]),
  targetPrice: z.number().positive(),
  currency: z.enum(["USDT", "USD", "ARS"]).default("USD"),
  note: z.string().max(160).optional().nullable(),
});

// Lightweight in-memory store for public DEMO_MODE (0 extra Postgres writes needed if pool is tight)
interface DemoAlert {
  id: string;
  symbol: string;
  market: string;
  displayName: string;
  direction: "ABOVE" | "BELOW";
  targetPrice: number;
  currency: string;
  note: string | null;
  status: string;
  triggeredPrice: number | null;
  triggeredAt: string | null;
  createdAt: string;
}
const demoAlertsStore: DemoAlert[] = [];

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();

  if (isDemoMode()) {
    const filtered = symbol
      ? demoAlertsStore.filter((a) => a.symbol === symbol)
      : demoAlertsStore;
    return NextResponse.json({ alerts: filtered }, { headers: { "Cache-Control": "no-store" } });
  }

  await ensureSqliteWal();
  const where = symbol ? { symbol } : {};
  const alerts = await prisma.priceAlert.findMany({
    where,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 80,
  });

  return NextResponse.json(
    {
      alerts: alerts.map((a) => ({
        ...a,
        triggeredAt: a.triggeredAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = createAlertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos de alerta inválidos", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const cleanSymbol = d.symbol.trim().toUpperCase();

    if (isDemoMode()) {
      const created: DemoAlert = {
        id: `demo-pa-${Date.now().toString(36)}`,
        symbol: cleanSymbol,
        market: d.market,
        displayName: d.displayName || cleanSymbol,
        direction: d.direction,
        targetPrice: d.targetPrice,
        currency: d.currency,
        note: d.note?.trim() || null,
        status: "ACTIVE",
        triggeredPrice: null,
        triggeredAt: null,
        createdAt: new Date().toISOString(),
      };
      demoAlertsStore.unshift(created);
      return NextResponse.json({ ok: true, alert: created }, { status: 201 });
    }

    await ensureSqliteWal();
    const created = await prisma.priceAlert.create({
      data: {
        symbol: cleanSymbol,
        market: d.market,
        displayName: d.displayName || cleanSymbol,
        direction: d.direction,
        targetPrice: d.targetPrice,
        currency: d.currency,
        note: d.note?.trim() || null,
        status: "ACTIVE",
      },
    });

    return NextResponse.json(
      {
        ok: true,
        alert: {
          ...created,
          triggeredAt: created.triggeredAt?.toISOString() ?? null,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error creando alerta de precio";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
