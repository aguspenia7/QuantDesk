import { Candle } from "@/lib/types";

export interface VolumeProfileBin {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  totalVolume: number;
  buyVolume: number;
  sellVolume: number;
  volumePercent: number; // % of max bin volume (0..100) for rendering
  isPoc: boolean;
  inValueArea: boolean;
  nodeType: "HVN" | "LVN" | "NORMAL";
}

export interface VolumeProfileResult {
  bins: VolumeProfileBin[];
  poc: number;
  vah: number;
  val: number;
  totalVolume: number;
  pricePosition: "ABOVE_VAH" | "IN_VALUE_AREA" | "BELOW_VAL";
  nearestHvn: number | null;
  nearestLvn: number | null;
  buyRatioAtPrice: number; // 0..1 buying pressure near current price
}

export interface VolumeProfileOptions {
  lookback?: number;
  numBins?: number;
  valueAreaPercent?: number;
}

/**
 * Computes institutional Volume Profile (VPVR) over the last N candles:
 * - Point of Control (POC): price level with maximum traded volume
 * - Value Area (VAH / VAL): price range containing 70% of total volume around POC
 * - High Volume Nodes (HVN) & Low Volume Nodes (LVN)
 * - Estimated Buy/Sell volume split per price bin
 */
export function calculateVolumeProfile(
  candles: Candle[],
  options: VolumeProfileOptions = {},
): VolumeProfileResult | null {
  const { lookback = 150, numBins = 36, valueAreaPercent = 0.7 } = options;

  if (candles.length < 10) return null;

  const slice = candles.slice(-lookback);
  let minPrice = Infinity;
  let maxPrice = -Infinity;

  for (const c of slice) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
    return null;
  }

  const step = (maxPrice - minPrice) / numBins;
  const rawBins = Array.from({ length: numBins }, (_, i) => ({
    priceLow: minPrice + i * step,
    priceHigh: minPrice + (i + 1) * step,
    priceMid: minPrice + (i + 0.5) * step,
    totalVolume: 0,
    buyVolume: 0,
    sellVolume: 0,
  }));

  let grandTotalVolume = 0;

  for (const c of slice) {
    const vol = c.volume > 0 ? c.volume : 1; // Fallback weight if volume is missing
    const range = Math.max(c.high - c.low, 1e-9);
    // Estimate buying vs selling pressure using close location inside bar range
    const closeLoc = Math.max(0.15, Math.min(0.85, (c.close - c.low) / range));

    const startIdx = Math.max(0, Math.min(numBins - 1, Math.floor((c.low - minPrice) / step)));
    const endIdx = Math.max(0, Math.min(numBins - 1, Math.floor((c.high - minPrice) / step)));
    const span = endIdx - startIdx + 1;
    const perBinVol = vol / span;

    for (let b = startIdx; b <= endIdx; b++) {
      rawBins[b].totalVolume += perBinVol;
      rawBins[b].buyVolume += perBinVol * closeLoc;
      rawBins[b].sellVolume += perBinVol * (1 - closeLoc);
    }
    grandTotalVolume += vol;
  }

  if (grandTotalVolume <= 0) return null;

  // Locate Point of Control (POC)
  let pocIdx = 0;
  let maxBinVol = 0;
  for (let i = 0; i < numBins; i++) {
    if (rawBins[i].totalVolume > maxBinVol) {
      maxBinVol = rawBins[i].totalVolume;
      pocIdx = i;
    }
  }

  // Expand Value Area (70% of volume) outward from POC
  const targetVaVol = grandTotalVolume * valueAreaPercent;
  let vaLowIdx = pocIdx;
  let vaHighIdx = pocIdx;
  let accVol = rawBins[pocIdx].totalVolume;

  while (accVol < targetVaVol && (vaLowIdx > 0 || vaHighIdx < numBins - 1)) {
    const upVol = vaHighIdx < numBins - 1 ? rawBins[vaHighIdx + 1].totalVolume : -1;
    const downVol = vaLowIdx > 0 ? rawBins[vaLowIdx - 1].totalVolume : -1;

    if (upVol >= downVol && vaHighIdx < numBins - 1) {
      vaHighIdx += 1;
      accVol += rawBins[vaHighIdx].totalVolume;
    } else if (vaLowIdx > 0) {
      vaLowIdx -= 1;
      accVol += rawBins[vaLowIdx].totalVolume;
    } else {
      break;
    }
  }

  const avgBinVol = grandTotalVolume / numBins;
  const hvnThreshold = avgBinVol * 1.4;
  const lvnThreshold = avgBinVol * 0.45;

  const bins: VolumeProfileBin[] = rawBins.map((b, i) => {
    let nodeType: "HVN" | "LVN" | "NORMAL" = "NORMAL";
    if (b.totalVolume >= hvnThreshold) nodeType = "HVN";
    else if (b.totalVolume <= lvnThreshold) nodeType = "LVN";

    return {
      ...b,
      volumePercent: maxBinVol > 0 ? Number(((b.totalVolume / maxBinVol) * 100).toFixed(1)) : 0,
      isPoc: i === pocIdx,
      inValueArea: i >= vaLowIdx && i <= vaHighIdx,
      nodeType,
    };
  });

  const poc = bins[pocIdx].priceMid;
  const vah = bins[vaHighIdx].priceHigh;
  const val = bins[vaLowIdx].priceLow;

  const currentPrice = slice[slice.length - 1].close;
  const pricePosition: VolumeProfileResult["pricePosition"] =
    currentPrice > vah
      ? "ABOVE_VAH"
      : currentPrice < val
        ? "BELOW_VAL"
        : "IN_VALUE_AREA";

  // Find nearest HVN & LVN relative to current price
  let nearestHvn: number | null = null;
  let minHvnDist = Infinity;
  let nearestLvn: number | null = null;
  let minLvnDist = Infinity;

  for (const b of bins) {
    const dist = Math.abs(b.priceMid - currentPrice);
    if (b.nodeType === "HVN" && dist < minHvnDist) {
      minHvnDist = dist;
      nearestHvn = b.priceMid;
    }
    if (b.nodeType === "LVN" && dist < minLvnDist) {
      minLvnDist = dist;
      nearestLvn = b.priceMid;
    }
  }

  // Buy ratio around current price (+/- 1 bin)
  const currBinIdx = Math.max(0, Math.min(numBins - 1, Math.floor((currentPrice - minPrice) / step)));
  let localBuy = 0;
  let localTotal = 0;
  for (let i = Math.max(0, currBinIdx - 1); i <= Math.min(numBins - 1, currBinIdx + 1); i++) {
    localBuy += bins[i].buyVolume;
    localTotal += bins[i].totalVolume;
  }
  const buyRatioAtPrice = localTotal > 0 ? localBuy / localTotal : 0.5;

  return {
    bins,
    poc,
    vah,
    val,
    totalVolume: grandTotalVolume,
    pricePosition,
    nearestHvn,
    nearestLvn,
    buyRatioAtPrice,
  };
}
