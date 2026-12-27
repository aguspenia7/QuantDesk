import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { scanMarketsForSignals } from "./scanner";
import { trackActiveSignals } from "./tracker";

export interface CloudSyncSummary {
  ok: boolean;
  skipped: boolean;
  cleanedLowScore: number;
  cleanedExpired: number;
  trackedCount: number;
  closedCount: number;
  createdCount: number;
  scannedCount: number;
  syncedAt: string;
}

const globalSync = globalThis as unknown as {
  __quantCloudSync?: {
    lastRunAt: number;
    inFlight: Promise<CloudSyncSummary> | null;
  };
};

function getSyncState() {
  if (!globalSync.__quantCloudSync) {
    globalSync.__quantCloudSync = { lastRunAt: 0, inFlight: null };
  }
  return globalSync.__quantCloudSync;
}

export function isCloudSyncStale(maxAgeMs = 12 * 60_000): boolean {
  const s = getSyncState();
  return Date.now() - s.lastRunAt > maxAgeMs;
}

export async function runCloudSync(force = false): Promise<CloudSyncSummary> {
  const state = getSyncState();
  const COOLDOWN_MS = 8 * 60_000;

  if (state.inFlight) {
    return state.inFlight;
  }

  if (!force && Date.now() - state.lastRunAt < COOLDOWN_MS) {
    return {
      ok: true,
      skipped: true,
      cleanedLowScore: 0,
      cleanedExpired: 0,
      trackedCount: 0,
      closedCount: 0,
      createdCount: 0,
      scannedCount: 0,
      syncedAt: new Date(state.lastRunAt).toISOString(),
    };
  }

  const job = (async (): Promise<CloudSyncSummary> => {
    await ensureSqliteWal();

    // 1. Ensure cloud AppConfig uses the strict >= 82 threshold
    const cfg = await prisma.appConfig.upsert({
      where: { id: "default" },
      update: {},
      create: { id: "default", minConfluenceScore: 82, defaultRiskReward: 1.8 },
    });
    if (isDemoMode() && cfg.minConfluenceScore < 82) {
      await prisma.appConfig.update({
        where: { id: "default" },
        data: { minConfluenceScore: 82 },
      });
    }

    // 2. Clean legacy low-score (<82) ACTIVE signals & stale intraday (>24h) ACTIVE signals
    const lowRes = await prisma.signal.updateMany({
      where: {
        status: "ACTIVE",
        score: { lt: Math.max(80, cfg.minConfluenceScore) },
      },
      data: { status: "CANCELLED", closedAt: new Date() },
    });

    const staleCutoff = new Date(Date.now() - 24 * 60 * 60_000);
    const expRes = await prisma.signal.updateMany({
      where: {
        status: "ACTIVE",
        timeframe: { in: ["1m", "5m", "15m", "1h"] },
        createdAt: { lt: staleCutoff },
      },
      data: { status: "CANCELLED", closedAt: new Date() },
    });

    // 3. Evaluate TP/SL & closed-candle invalidation on remaining active signals
    const trackRes = await trackActiveSignals();

    // 4. Scan top liquid Crypto & Stock Perpetuals (24/7) cleanly within serverless budget
    const scanRes = await scanMarketsForSignals({
      timeframes: ["15m", "1h", "4h"],
      market: "ALL",
      minScoreOverride: Math.max(82, cfg.minConfluenceScore),
      persistSignals: true,
      silent: true,
      prioritySymbolsOnly: true,
    });

    state.lastRunAt = Date.now();
    return {
      ok: true,
      skipped: false,
      cleanedLowScore: lowRes.count,
      cleanedExpired: expRes.count,
      trackedCount: trackRes.checkedCount,
      closedCount: trackRes.closedSignals.length,
      createdCount: scanRes.createdSignals.length,
      scannedCount: scanRes.scannedCount,
      syncedAt: new Date(state.lastRunAt).toISOString(),
    };
  })();

  state.inFlight = job;
  try {
    return await job;
  } finally {
    state.inFlight = null;
  }
}
