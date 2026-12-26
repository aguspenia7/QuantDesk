import { prisma } from "@/lib/db";
import { syncMarketNews } from "@/lib/news";
import { syncWhaleTrackers } from "@/lib/whales";
import { scanMarketsForSignals } from "./scanner";
import { trackActiveSignals } from "./tracker";

interface SchedulerState {
  started: boolean;
  isScanning: boolean;
  isTracking: boolean;
  isSyncingWhales: boolean;
  isSyncingNews: boolean;
  lastScanAt: string | null;
  lastTrackAt: string | null;
  lastWhaleSyncAt: string | null;
  lastNewsSyncAt: string | null;
  scanTimer: ReturnType<typeof setTimeout> | null;
  trackTimer: ReturnType<typeof setTimeout> | null;
  cryptoWhaleTimer: ReturnType<typeof setTimeout> | null;
  instWhaleTimer: ReturnType<typeof setTimeout> | null;
  newsTimer: ReturnType<typeof setTimeout> | null;
}

const globalScheduler = globalThis as unknown as {
  __quantScheduler?: SchedulerState;
};

function getState(): SchedulerState {
  if (!globalScheduler.__quantScheduler) {
    globalScheduler.__quantScheduler = {
      started: false,
      isScanning: false,
      isTracking: false,
      isSyncingWhales: false,
      isSyncingNews: false,
      lastScanAt: null,
      lastTrackAt: null,
      lastWhaleSyncAt: null,
      lastNewsSyncAt: null,
      scanTimer: null,
      trackTimer: null,
      cryptoWhaleTimer: null,
      instWhaleTimer: null,
      newsTimer: null,
    };
  }
  return globalScheduler.__quantScheduler;
}

export function getSchedulerStatus() {
  const s = getState();
  return {
    started: s.started,
    isScanning: s.isScanning,
    isTracking: s.isTracking,
    isSyncingWhales: s.isSyncingWhales,
    lastScanAt: s.lastScanAt,
    lastTrackAt: s.lastTrackAt,
    lastWhaleSyncAt: s.lastWhaleSyncAt,
  };
}

export function startBackgroundEngine(): void {
  const state = getState();
  if (state.started) return;
  state.started = true;

  const runTrackerLoop = async () => {
    let nextDelayMs = 30_000;
    try {
      const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
      nextDelayMs = Math.max(15, cfg?.trackerIntervalSec ?? 30) * 1000;

      if (!state.isTracking) {
        state.isTracking = true;
        try {
          const res = await trackActiveSignals();
          state.lastTrackAt = res.trackedAt;
        } finally {
          state.isTracking = false;
        }
      }
    } catch {
      // Resilient background loop
    } finally {
      state.trackTimer = setTimeout(runTrackerLoop, nextDelayMs);
    }
  };

  let firstScanCycle = true;
  const runScannerLoop = async () => {
    let nextDelayMs = 120_000;
    try {
      const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });
      nextDelayMs = Math.max(60, cfg?.scannerIntervalSec ?? 120) * 1000;

      if (cfg?.scannerEnabled !== false && !state.isScanning) {
        state.isScanning = true;
        try {
          // First scan on server boot populates silently so entering the app never floods old popups
          const res = await scanMarketsForSignals({
            persistSignals: true,
            silent: firstScanCycle,
          });
          firstScanCycle = false;
          state.lastScanAt = res.scannedAt;
        } finally {
          state.isScanning = false;
        }
      }
    } catch {
      // Resilient background loop
    } finally {
      state.scanTimer = setTimeout(runScannerLoop, nextDelayMs);
    }
  };

  let firstCryptoWhaleCycle = true;
  const runCryptoWhalesLoop = async () => {
    try {
      if (!state.isSyncingWhales) {
        state.isSyncingWhales = true;
        try {
          const res = await syncWhaleTrackers({
            sources: ["CRYPTO"],
            notify: !firstCryptoWhaleCycle,
          });
          firstCryptoWhaleCycle = false;
          state.lastWhaleSyncAt = res.syncedAt;
        } finally {
          state.isSyncingWhales = false;
        }
      }
    } catch {
      // Resilient background loop
    } finally {
      state.cryptoWhaleTimer = setTimeout(runCryptoWhalesLoop, 600_000); // Every 10 min (mega-whales >= $10M only)
    }
  };

  let firstInstWhaleCycle = true;
  const runInstWhalesLoop = async () => {
    try {
      const res = await syncWhaleTrackers({
        sources: ["13F", "ARK"],
        notify: !firstInstWhaleCycle,
      });
      firstInstWhaleCycle = false;
      state.lastWhaleSyncAt = res.syncedAt;
    } catch {
      // Resilient background loop
    } finally {
      state.instWhaleTimer = setTimeout(runInstWhalesLoop, 1_800_000); // Every 30 min
    }
  };

  let firstNewsCycle = true;
  const runNewsLoop = async () => {
    try {
      if (!state.isSyncingNews) {
        state.isSyncingNews = true;
        try {
          const res = await syncMarketNews({ notify: !firstNewsCycle });
          firstNewsCycle = false;
          state.lastNewsSyncAt = res.syncedAt;
        } finally {
          state.isSyncingNews = false;
        }
      }
    } catch {
      // Resilient background loop
    } finally {
      state.newsTimer = setTimeout(runNewsLoop, 120_000); // Every 2 min
    }
  };

  // Delay initial boot ticks slightly so Next.js finishes startup cleanly
  state.trackTimer = setTimeout(runTrackerLoop, 12_000);
  state.scanTimer = setTimeout(runScannerLoop, 25_000);
  state.cryptoWhaleTimer = setTimeout(runCryptoWhalesLoop, 40_000);
  state.instWhaleTimer = setTimeout(runInstWhalesLoop, 55_000);
  state.newsTimer = setTimeout(runNewsLoop, 30_000);
}
