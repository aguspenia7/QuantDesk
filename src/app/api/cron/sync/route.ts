import { NextRequest, NextResponse } from "next/server";
import { runCloudSync } from "@/lib/engine/cloud-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  try {
    const force =
      req.nextUrl.searchParams.get("force") === "1" ||
      req.headers.get("user-agent")?.includes("vercel-cron") === true;
    const summary = await runCloudSync(force);
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error ejecutando sync cloud";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
