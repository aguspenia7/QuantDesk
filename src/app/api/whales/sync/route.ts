import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { syncWhaleTrackers, WhaleSyncSource } from "@/lib/whales";

export const dynamic = "force-dynamic";

const syncBodySchema = z
  .object({
    sources: z.array(z.enum(["13F", "ARK", "CRYPTO"])).optional(),
    notify: z.boolean().optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  try {
    let rawBody: unknown = undefined;
    try {
      rawBody = await req.json();
    } catch {
      rawBody = undefined;
    }

    const parsed = syncBodySchema.safeParse(rawBody);
    const opts = parsed.success && parsed.data ? parsed.data : {};

    const result = await syncWhaleTrackers({
      sources: opts.sources as WhaleSyncSource[] | undefined,
      notify: opts.notify ?? true,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error sincronizando ballenas";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
