import { Candle } from "@/lib/types";
import {
  calculateATR,
  calculateEMA,
  calculateRSI,
  calculateWMA,
  TimedValue,
} from "./indicators";
import {
  detectSupportResistance,
  SupportResistanceLevel,
} from "./support-resistance";
import { calculateVolumeProfile, VolumeProfileResult } from "./volume-profile";

export interface TechnicalAnalysisResult {
  ema200: TimedValue[];
  wma200: TimedValue[];
  rsi14: TimedValue[];
  atr14: TimedValue[];
  levels: SupportResistanceLevel[];
  volumeProfile: VolumeProfileResult | null;
  latest: {
    price: number | null;
    ema200: number | null;
    wma200: number | null;
    rsi14: number | null;
    atr14: number | null;
    nearestSupport: SupportResistanceLevel | null;
    nearestResistance: SupportResistanceLevel | null;
    poc: number | null;
    vah: number | null;
    val: number | null;
    volumeProfilePosition: "ABOVE_VAH" | "IN_VALUE_AREA" | "BELOW_VAL" | null;
    trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
  };
}

export function computeTechnicalAnalysis(candles: Candle[]): TechnicalAnalysisResult {
  const ema200 = calculateEMA(candles, 200);
  const wma200 = calculateWMA(candles, 200);
  const rsi14 = calculateRSI(candles, 14);
  const atr14 = calculateATR(candles, 14);
  const levels = detectSupportResistance(candles);
  const volumeProfile = calculateVolumeProfile(candles);

  const lastPrice = candles.length > 0 ? candles[candles.length - 1].close : null;
  const lastEma = ema200.length > 0 ? ema200[ema200.length - 1].value : null;
  const lastWma = wma200.length > 0 ? wma200[wma200.length - 1].value : null;
  const lastRsi = rsi14.length > 0 ? rsi14[rsi14.length - 1].value : null;
  const lastAtr = atr14.length > 0 ? atr14[atr14.length - 1].value : null;

  const supports = levels
    .filter((l) => l.type === "SUPPORT")
    .sort((a, b) => b.price - a.price);
  const resistances = levels
    .filter((l) => l.type === "RESISTANCE")
    .sort((a, b) => a.price - b.price);

  let trendBias: "BULLISH" | "BEARISH" | "NEUTRAL" = "NEUTRAL";
  if (lastPrice !== null && lastEma !== null && lastWma !== null) {
    if (lastPrice > lastEma && lastPrice > lastWma) trendBias = "BULLISH";
    else if (lastPrice < lastEma && lastPrice < lastWma) trendBias = "BEARISH";
  } else if (lastPrice !== null && lastEma !== null) {
    trendBias = lastPrice > lastEma ? "BULLISH" : "BEARISH";
  }

  return {
    ema200,
    wma200,
    rsi14,
    atr14,
    levels,
    volumeProfile,
    latest: {
      price: lastPrice,
      ema200: lastEma,
      wma200: lastWma,
      rsi14: lastRsi,
      atr14: lastAtr,
      nearestSupport: supports[0] ?? null,
      nearestResistance: resistances[0] ?? null,
      poc: volumeProfile?.poc ?? null,
      vah: volumeProfile?.vah ?? null,
      val: volumeProfile?.val ?? null,
      volumeProfilePosition: volumeProfile?.pricePosition ?? null,
      trendBias,
    },
  };
}

export * from "./indicators";
export * from "./support-resistance";
export * from "./volume-profile";
