import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { validateBinanceSymbol } from "@/lib/market/binance";
import { DEFAULT_ASSETS } from "@/lib/market/default-assets";
import { validateYahooSymbol } from "@/lib/market/yahoo";

export const dynamic = "force-dynamic";

const createAssetSchema = z.object({
  symbol: z.string().min(1).max(24),
  market: z.enum(["CRYPTO", "USA", "CEDEAR"]),
  displayName: z.string().min(1).max(64).optional(),
  cedearRatio: z.number().positive().optional(),
});

export async function GET() {
  if (isDemoMode()) {
    return NextResponse.json({ assets: DEFAULT_ASSETS });
  }
  await ensureSqliteWal();
  const assets = await prisma.asset.findMany({
    orderBy: [{ market: "asc" }, { symbol: "asc" }],
  });
  return NextResponse.json({ assets });
}

export async function POST(req: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json(
      { error: "Modo Demo público: el alta de nuevos activos está deshabilitada." },
      { status: 403 },
    );
  }
  await ensureSqliteWal();
  try {
    const body = await req.json();
    const parsed = createAssetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos invalidos", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { market } = parsed.data;
    const rawSymbol = parsed.data.symbol.trim().toUpperCase();

    if (market === "CRYPTO") {
      const normalized = rawSymbol.endsWith("USDT") ? rawSymbol : `${rawSymbol}USDT`;
      const baseSymbol = normalized.replace(/USDT$/, "");

      const existing = await prisma.asset.findUnique({ where: { symbol: normalized } });
      if (existing) {
        return NextResponse.json({ error: `El par ${normalized} ya existe` }, { status: 409 });
      }

      const live = await validateBinanceSymbol(normalized);
      if (!live) {
        return NextResponse.json(
          { error: `No se encontro el par ${normalized} en Binance Spot` },
          { status: 404 },
        );
      }

      const created = await prisma.asset.create({
        data: {
          symbol: normalized,
          displayName: parsed.data.displayName?.trim() || baseSymbol,
          market: "CRYPTO",
          baseSymbol,
          cedearRatio: null,
          currency: "USDT",
          lastPrice: live.price,
          priceChange24h: live.change24h,
          lastUpdatedAt: new Date(),
        },
      });

      return NextResponse.json({ asset: created }, { status: 201 });
    }

    if (market === "USA") {
      const existing = await prisma.asset.findUnique({ where: { symbol: rawSymbol } });
      if (existing) {
        return NextResponse.json({ error: `El ticker ${rawSymbol} ya existe` }, { status: 409 });
      }

      const live = await validateYahooSymbol(rawSymbol);
      if (!live) {
        return NextResponse.json(
          { error: `No se encontro el ticker ${rawSymbol} en Yahoo Finance` },
          { status: 404 },
        );
      }

      const created = await prisma.asset.create({
        data: {
          symbol: live.symbol,
          displayName: parsed.data.displayName?.trim() || live.displayName,
          market: "USA",
          baseSymbol: live.symbol,
          cedearRatio: null,
          currency: "USD",
          lastPrice: live.price,
          priceChange24h: live.change24h,
          lastUpdatedAt: new Date(),
        },
      });

      return NextResponse.json({ asset: created }, { status: 201 });
    }

    // CEDEAR
    const baseTicker = rawSymbol.replace(/\.CEDEAR$/, "");
    const cedearSymbol = `${baseTicker}.CEDEAR`;
    const ratio = parsed.data.cedearRatio;

    if (!ratio || ratio <= 0) {
      return NextResponse.json(
        { error: "Debe indicar un ratio de conversion valido para el CEDEAR" },
        { status: 400 },
      );
    }

    const existing = await prisma.asset.findUnique({ where: { symbol: cedearSymbol } });
    if (existing) {
      return NextResponse.json({ error: `El CEDEAR ${cedearSymbol} ya existe` }, { status: 409 });
    }

    const live = await validateYahooSymbol(baseTicker);
    if (!live) {
      return NextResponse.json(
        { error: `No se encontro el subyacente ${baseTicker} en Yahoo Finance` },
        { status: 404 },
      );
    }

    const created = await prisma.asset.create({
      data: {
        symbol: cedearSymbol,
        displayName: parsed.data.displayName?.trim() || `${live.displayName} CEDEAR`,
        market: "CEDEAR",
        baseSymbol: live.symbol,
        cedearRatio: ratio,
        currency: "ARS",
        lastUpdatedAt: new Date(),
      },
    });

    return NextResponse.json({ asset: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error creando activo";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
