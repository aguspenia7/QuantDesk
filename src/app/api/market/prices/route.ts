import { NextResponse } from "next/server";
import { getLiveMarketSnapshot } from "@/lib/market";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snapshot = await getLiveMarketSnapshot();
    return NextResponse.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error obteniendo precios";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
