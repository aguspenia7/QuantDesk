import { NextRequest, NextResponse } from "next/server";
import { getCclRate } from "@/lib/market/dolarapi";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const force = req.nextUrl.searchParams.get("refresh") === "true";
  const ccl = await getCclRate(force);
  if (!ccl) {
    return NextResponse.json(
      { error: "No se pudo obtener la cotizacion del Dolar CCL" },
      { status: 503 },
    );
  }
  return NextResponse.json(ccl, {
    headers: { "Cache-Control": "no-store" },
  });
}
