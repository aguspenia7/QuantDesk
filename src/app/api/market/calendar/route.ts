import { NextRequest, NextResponse } from "next/server";
import { fetchNextEarningsDate, getUpcomingMacroEvents } from "@/lib/market/calendar";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase() || "";
  const [earnings, macroEvents] = await Promise.all([
    symbol ? fetchNextEarningsDate(symbol) : Promise.resolve(null),
    Promise.resolve(getUpcomingMacroEvents(35)),
  ]);

  return NextResponse.json(
    { earnings, macroEvents },
    { headers: { "Cache-Control": "no-store" } },
  );
}
