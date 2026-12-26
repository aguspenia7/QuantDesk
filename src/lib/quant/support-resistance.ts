import { Candle } from "@/lib/types";
import { calculateATR } from "./indicators";

export interface SupportResistanceLevel {
  price: number;
  type: "SUPPORT" | "RESISTANCE";
  touches: number;
  strength: number; // Normalized score (1-100)
  lastTouchTime: number;
}

export interface DetectSROptions {
  lookback?: number;
  pivotWindow?: number;
  maxSupports?: number;
  maxResistances?: number;
}

interface PivotPoint {
  price: number;
  time: number;
  index: number;
}

interface PriceCluster {
  sumPrice: number;
  count: number;
  lastTouchTime: number;
  lastIndex: number;
}

/**
 * Automatically detects key Support & Resistance horizontal levels
 * using local fractal pivots over the last N candles followed by
 * volatility-adaptive clustering.
 */
export function detectSupportResistance(
  candles: Candle[],
  options: DetectSROptions = {},
): SupportResistanceLevel[] {
  const {
    lookback = 180,
    pivotWindow = 5,
    maxSupports = 3,
    maxResistances = 3,
  } = options;

  if (candles.length < pivotWindow * 2 + 3) return [];

  const slice = candles.slice(-lookback);
  const currentPrice = slice[slice.length - 1].close;
  const atrSeries = calculateATR(slice, 14);
  const latestAtr =
    atrSeries.length > 0 ? atrSeries[atrSeries.length - 1].value : currentPrice * 0.01;

  // Cluster merge tolerance adapts to asset volatility
  const tolerance = Math.max(currentPrice * 0.0055, latestAtr * 0.6);

  const pivots: PivotPoint[] = [];

  for (let i = pivotWindow; i < slice.length - pivotWindow; i++) {
    const candidateHigh = slice[i].high;
    const candidateLow = slice[i].low;

    let isPivotHigh = true;
    let isPivotLow = true;

    for (let j = i - pivotWindow; j <= i + pivotWindow; j++) {
      if (j === i) continue;
      if (slice[j].high > candidateHigh) isPivotHigh = false;
      if (slice[j].low < candidateLow) isPivotLow = false;
      if (!isPivotHigh && !isPivotLow) break;
    }

    if (isPivotHigh) {
      pivots.push({ price: candidateHigh, time: slice[i].time, index: i });
    }
    if (isPivotLow) {
      pivots.push({ price: candidateLow, time: slice[i].time, index: i });
    }
  }

  if (pivots.length === 0) return [];

  // Sort by price to cluster adjacent pivots cleanly
  const sortedPivots = [...pivots].sort((a, b) => a.price - b.price);
  const clusters: PriceCluster[] = [];

  for (const pivot of sortedPivots) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(pivot.price - last.sumPrice / last.count) <= tolerance) {
      last.sumPrice += pivot.price;
      last.count += 1;
      if (pivot.time > last.lastTouchTime) {
        last.lastTouchTime = pivot.time;
        last.lastIndex = pivot.index;
      }
    } else {
      clusters.push({
        sumPrice: pivot.price,
        count: 1,
        lastTouchTime: pivot.time,
        lastIndex: pivot.index,
      });
    }
  }

  // Enrich cluster touch count by checking wick interactions across the window
  const rawLevels = clusters.map((cluster) => {
    const levelPrice = cluster.sumPrice / cluster.count;
    let wickTouches = 0;
    let lastTouchTime = cluster.lastTouchTime;

    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const touchesHigh = Math.abs(c.high - levelPrice) <= tolerance * 0.55;
      const touchesLow = Math.abs(c.low - levelPrice) <= tolerance * 0.55;
      if (touchesHigh || touchesLow) {
        wickTouches += 1;
        if (c.time > lastTouchTime) lastTouchTime = c.time;
      }
    }

    const totalTouches = Math.max(cluster.count, wickTouches);
    const distanceRatio = Math.abs(levelPrice - currentPrice) / currentPrice;
    const recencyFactor = (cluster.lastIndex + 1) / slice.length; // 0..1

    // Prefer strong, recent, and actionable levels near current price
    const rawScore =
      totalTouches * 18 + recencyFactor * 20 - Math.min(distanceRatio * 120, 40);

    return {
      price: levelPrice,
      type: levelPrice <= currentPrice ? ("SUPPORT" as const) : ("RESISTANCE" as const),
      touches: totalTouches,
      rawScore,
      lastTouchTime,
      distanceRatio,
    };
  });

  // Minimum vertical spacing between rendered lines so the chart stays uncluttered
  const minLineSpacing = Math.max(currentPrice * 0.008, latestAtr * 0.85);

  const pickBest = (
    candidates: typeof rawLevels,
    limit: number,
  ): SupportResistanceLevel[] => {
    const ordered = [...candidates]
      .filter((c) => c.distanceRatio <= 0.28) // Within 28% of current price
      .sort((a, b) => b.rawScore - a.rawScore);

    const chosen: typeof rawLevels = [];
    for (const item of ordered) {
      if (chosen.length >= limit) break;
      const tooClose = chosen.some(
        (existing) => Math.abs(existing.price - item.price) < minLineSpacing,
      );
      if (!tooClose) {
        chosen.push(item);
      }
    }

    const maxScore = Math.max(...chosen.map((c) => c.rawScore), 1);
    return chosen.map((c) => ({
      price: c.price,
      type: c.type,
      touches: c.touches,
      strength: Math.max(15, Math.min(100, Math.round((c.rawScore / maxScore) * 100))),
      lastTouchTime: c.lastTouchTime,
    }));
  };

  const supports = pickBest(
    rawLevels.filter((l) => l.type === "SUPPORT"),
    maxSupports,
  ).sort((a, b) => b.price - a.price); // Closest support first

  const resistances = pickBest(
    rawLevels.filter((l) => l.type === "RESISTANCE"),
    maxResistances,
  ).sort((a, b) => a.price - b.price); // Closest resistance first

  return [...resistances, ...supports];
}
