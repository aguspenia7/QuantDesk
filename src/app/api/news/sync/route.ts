import { NextResponse } from "next/server";
import { isDemoMode } from "@/lib/demo";
import { fetchAllLiveMarketNews, syncMarketNews } from "@/lib/news";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    if (isDemoMode()) {
      const items = await fetchAllLiveMarketNews();
      return NextResponse.json({
        ok: true,
        fetchedCount: items.length,
        createdCount: 0,
        syncedAt: new Date().toISOString(),
      });
    }
    const result = await syncMarketNews({ notify: true });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error sincronizando noticias";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
