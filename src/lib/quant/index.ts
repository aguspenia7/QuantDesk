import { Candle } from "@/lib/types";
import {
  AdxPoint,
  calculateADX,
  calculateATR,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateVolumeRatio,
  calculateWMA,
  MacdPoint,
  TimedValue,
} from "./indicators";
import { analyzeSmartMoneyConcepts, SmcAnalysisResult } from "./smc";
import {
  detectSupportResistance,
  SupportResistanceLevel,
} from "./support-resistance";
import { calculateVolumeProfile, VolumeProfileResult } from "./volume-profile";

export interface TechnicalAnalysisResult {
  ema50: TimedValue[];
  ema200: TimedValue[];
  wma200: TimedValue[];
  rsi14: TimedValue[];
  atr14: TimedValue[];
  macd: MacdPoint[];
  adx14: AdxPoint[];
  levels: SupportResistanceLevel[];
  volumeProfile: VolumeProfileResult | null;
  smc: SmcAnalysisResult;
  latest: {
    price: number | null;
    ema50: number | null;
    ema200: number | null;
    wma200: number | null;
    rsi14: number | null;
    atr14: number | null;
    macdHistogram: number | null;
    prevMacdHistogram: number | null;
    macdLine: number | null;
    macdSignal: number | null;
    adx14: number | null;
    plusDi: number | null;
    minusDi: number | null;
    volumeRatio: number | null;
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
  const ema50 = calculateEMA(candles, 50);
  const ema200 = calculateEMA(candles, 200);
  const wma200 = calculateWMA(candles, 200);
  const rsi14 = calculateRSI(candles, 14);
  const atr14 = calculateATR(candles, 14);
  const macd = calculateMACD(candles, 12, 26, 9);
  const adx14 = calculateADX(candles, 14);
  const volumeRatio = calculateVolumeRatio(candles, 20);
  const levels = detectSupportResistance(candles);
  const volumeProfile = calculateVolumeProfile(candles);

  const lastPrice = candles.length > 0 ? candles[candles.length - 1].close : null;
  const lastEma50 = ema50.length > 0 ? ema50[ema50.length - 1].value : null;
  const lastEma = ema200.length > 0 ? ema200[ema200.length - 1].value : null;
  const lastWma = wma200.length > 0 ? wma200[wma200.length - 1].value : null;
  const lastRsi = rsi14.length > 0 ? rsi14[rsi14.length - 1].value : null;
  const lastAtr = atr14.length > 0 ? atr14[atr14.length - 1].value : null;
  const lastMacd = macd.length > 0 ? macd[macd.length - 1] : null;
  const prevMacd = macd.length >= 2 ? macd[macd.length - 2] : null;
  const lastAdx = adx14.length > 0 ? adx14[adx14.length - 1] : null;

  const smc = analyzeSmartMoneyConcepts(
    candles,
    lastAtr ?? (lastPrice ? lastPrice * 0.01 : 1),
  );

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
    ema50,
    ema200,
    wma200,
    rsi14,
    atr14,
    macd,
    adx14,
    levels,
    volumeProfile,
    smc,
    latest: {
      price: lastPrice,
      ema50: lastEma50,
      ema200: lastEma,
      wma200: lastWma,
      rsi14: lastRsi,
      atr14: lastAtr,
      macdHistogram: lastMacd?.histogram ?? null,
      prevMacdHistogram: prevMacd?.histogram ?? null,
      macdLine: lastMacd?.macd ?? null,
      macdSignal: lastMacd?.signal ?? null,
      adx14: lastAdx?.adx ?? null,
      plusDi: lastAdx?.plusDi ?? null,
      minusDi: lastAdx?.minusDi ?? null,
      volumeRatio,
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

export * from "./backtest";
export * from "./equity-investment";
export * from "./indicators";
export * from "./invalidation";
export * from "./portfolio-sim";
export * from "./smc";
export * from "./support-resistance";
export * from "./volume-profile";
