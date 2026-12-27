import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import {
  getBybitInstrumentInfo,
  placeBybitLinearMarketOrder,
  roundToStep,
  setBybitLeverage,
} from "@/lib/bybit/client";

export const dynamic = "force-dynamic";

const orderSchema = z.object({
  signalId: z.string().optional(),
  symbol: z.string().min(3).max(24),
  side: z.enum(["Buy", "Sell"]),
  marginUsd: z.number().positive().max(100_000),
  leverage: z.number().int().min(1).max(100),
  attachTpSl: z.boolean().default(true),
  takeProfit: z.number().positive().optional().nullable(),
  stopLoss: z.number().positive().optional().nullable(),
});

export async function GET() {
  await ensureSqliteWal();
  const orders = await prisma.bybitOrder.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return NextResponse.json({ orders }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  await ensureSqliteWal();
  try {
    const body = await req.json();
    const parsed = orderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "Parámetros de orden inválidos", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const demoMode = isDemoMode();
    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });

    if (!demoMode && (!cfg?.bybitEnabled || !cfg.bybitApiKey || !cfg.bybitApiSecret)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Tu cuenta de Bybit no está configurada o habilitada. Cargá tu API Key y Secret en Ajustes.",
        },
        { status: 400 },
      );
    }

    const { signalId, symbol, side, marginUsd, leverage, attachTpSl, takeProfit, stopLoss } =
      parsed.data;
    const cleanSymbol = symbol.trim().toUpperCase();
    const testnet = demoMode ? false : cfg?.bybitTestnet ?? false;

    const inst = await getBybitInstrumentInfo(cleanSymbol, testnet);
    if (!inst) {
      return NextResponse.json(
        { ok: false, error: `El par ${cleanSymbol} no está disponible en Bybit Futuros Perpetuos.` },
        { status: 404 },
      );
    }

    // Use the exact Bybit Linear contract symbol resolved (e.g. NVDA-PERP -> NVDAUSDT)
    const executionSymbol = inst.symbol;

    if (leverage > inst.maxLeverage) {
      return NextResponse.json(
        { ok: false, error: `La palanca máxima para ${cleanSymbol} en Bybit es x${inst.maxLeverage}.` },
        { status: 400 },
      );
    }

    const notionalUsd = marginUsd * leverage;
    const rawQty = notionalUsd / inst.lastPrice;
    const qtyStr = roundToStep(rawQty, inst.qtyStep, "floor");
    const finalQty = Number(qtyStr);
    const effectiveNotional = finalQty * inst.lastPrice;

    const minUsdNeeded = Math.max(inst.minNotionalValue, inst.minOrderQty * inst.lastPrice);
    if (finalQty < inst.minOrderQty || effectiveNotional < inst.minNotionalValue) {
      const minMargin = (minUsdNeeded / leverage) * 1.05;
      return NextResponse.json(
        {
          ok: false,
          error: `Monto por debajo del mínimo de Bybit para ${cleanSymbol} ($${minUsdNeeded.toFixed(2)} nocional). Con palanca x${leverage} necesitás al menos $${minMargin.toFixed(2)} USD de margen.`,
        },
        { status: 400 },
      );
    }

    // Validate TP/SL relative to live execution price before attaching
    let tpStr: string | undefined;
    let slStr: string | undefined;
    if (attachTpSl) {
      if (takeProfit) {
        const tpValid =
          side === "Buy" ? takeProfit > inst.lastPrice : takeProfit < inst.lastPrice;
        if (tpValid) tpStr = roundToStep(takeProfit, inst.tickSize, "nearest");
      }
      if (stopLoss) {
        const slValid =
          side === "Buy" ? stopLoss < inst.lastPrice : stopLoss > inst.lastPrice;
        if (slValid) slStr = roundToStep(stopLoss, inst.tickSize, "nearest");
      }
    }

    // In public DEMO_MODE: simulate execution cleanly with live Bybit market prices & rules (zero API keys needed)
    if (demoMode) {
      const demoOrder = await prisma.bybitOrder.create({
        data: {
          signalId: signalId ?? null,
          symbol: cleanSymbol,
          side,
          marginUsd,
          leverage,
          notionalUsd: Number(effectiveNotional.toFixed(2)),
          qty: qtyStr,
          entryPrice: inst.lastPrice,
          takeProfit: tpStr ? Number(tpStr) : null,
          stopLoss: slStr ? Number(slStr) : null,
          bybitOrderId: `DEMO-${Date.now().toString(36).toUpperCase()}`,
          testnet: true,
          status: "SIMULATED",
          error: null,
        },
      });
      return NextResponse.json({
        ok: true,
        simulated: true,
        order: demoOrder,
      });
    }

    const creds = {
      apiKey: cfg!.bybitApiKey!,
      apiSecret: cfg!.bybitApiSecret!,
      testnet,
    };

    // 1. Set leverage on Bybit
    const levRes = await setBybitLeverage(creds, executionSymbol, leverage);
    if (!levRes.ok) {
      await prisma.bybitOrder.create({
        data: {
          signalId: signalId ?? null,
          symbol: cleanSymbol,
          side,
          marginUsd,
          leverage,
          notionalUsd: effectiveNotional,
          qty: qtyStr,
          entryPrice: inst.lastPrice,
          takeProfit: takeProfit ?? null,
          stopLoss: stopLoss ?? null,
          testnet,
          status: "FAILED",
          error: `Error configurando palanca x${leverage}: ${levRes.error}`,
        },
      });
      return NextResponse.json(
        { ok: false, error: `Error configurando palanca x${leverage}: ${levRes.error}` },
        { status: 400 },
      );
    }

    // 2. Submit market order to Bybit V5
    const orderRes = await placeBybitLinearMarketOrder(creds, {
      symbol: executionSymbol,
      side,
      qty: qtyStr,
      takeProfit: tpStr,
      stopLoss: slStr,
    });

    const savedOrder = await prisma.bybitOrder.create({
      data: {
        signalId: signalId ?? null,
        symbol: cleanSymbol,
        side,
        marginUsd,
        leverage,
        notionalUsd: Number(effectiveNotional.toFixed(2)),
        qty: qtyStr,
        entryPrice: inst.lastPrice,
        takeProfit: tpStr ? Number(tpStr) : null,
        stopLoss: slStr ? Number(slStr) : null,
        bybitOrderId: orderRes.orderId ?? null,
        testnet,
        status: orderRes.ok ? "SUBMITTED" : "FAILED",
        error: orderRes.error ?? null,
      },
    });

    if (!orderRes.ok) {
      return NextResponse.json(
        { ok: false, error: orderRes.error, order: savedOrder },
        { status: 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      order: savedOrder,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error enviando orden a Bybit";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
