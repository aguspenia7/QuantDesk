import { prisma } from "@/lib/db";
import { CclQuote } from "@/lib/types";
import { TtlCache } from "./cache";

const CCL_ENDPOINT = "https://dolarapi.com/v1/dolares/contadoconliqui";
const cclCache = new TtlCache<CclQuote>("dolarapi-ccl", 60_000);

interface DolarApiResponse {
  compra: number;
  venta: number;
  fechaActualizacion: string;
}

export async function getCclRate(forceRefresh = false): Promise<CclQuote | null> {
  if (!forceRefresh) {
    const cached = cclCache.get("ccl");
    if (cached) {
      return { ...cached, source: "cache" };
    }
  }

  try {
    const res = await fetch(CCL_ENDPOINT, {
      cache: "no-store",
      signal: AbortSignal.timeout(7_000),
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      throw new Error(`DolarAPI HTTP ${res.status}`);
    }

    const data = (await res.json()) as DolarApiResponse;
    const compra = Number(data.compra);
    const venta = Number(data.venta);

    if (!Number.isFinite(venta) || venta <= 0) {
      throw new Error("Invalid CCL rate payload");
    }

    const quote: CclQuote = {
      compra: Number.isFinite(compra) && compra > 0 ? compra : venta,
      venta,
      promedio: Number.isFinite(compra) && compra > 0 ? (compra + venta) / 2 : venta,
      fechaActualizacion: data.fechaActualizacion || new Date().toISOString(),
      source: "live",
    };

    cclCache.set("ccl", quote);

    // Persist last known CCL in SQLite locally; skip redundant DB writes on serverless Vercel
    if (process.env.VERCEL !== "1") {
      prisma.appConfig
        .upsert({
          where: { id: "default" },
          update: {
            lastCclRate: venta,
            lastCclUpdatedAt: new Date(),
          },
          create: {
            id: "default",
            lastCclRate: venta,
            lastCclUpdatedAt: new Date(),
          },
        })
        .catch(() => {});
    }

    return quote;
  } catch {
    const stale = cclCache.getStale("ccl");
    if (stale) {
      return { ...stale, source: "fallback" };
    }

    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
    if (cfg?.lastCclRate && cfg.lastCclRate > 0) {
      return {
        compra: cfg.lastCclRate,
        venta: cfg.lastCclRate,
        promedio: cfg.lastCclRate,
        fechaActualizacion: (cfg.lastCclUpdatedAt ?? new Date()).toISOString(),
        source: "fallback",
      };
    }

    return null;
  }
}
