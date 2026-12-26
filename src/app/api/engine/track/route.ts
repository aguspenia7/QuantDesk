import { NextResponse } from "next/server";
import { trackActiveSignals } from "@/lib/engine/tracker";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const result = await trackActiveSignals();
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error verificando TP/SL";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
