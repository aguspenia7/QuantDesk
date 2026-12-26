import { Candle } from "@/lib/types";

/**
 * Computes synthetic CEDEAR ARS price from US underlying stock price,
 * live CCL FX rate, and the official BYMA conversion ratio.
 */
export function calculateCedearPriceArs(
  underlyingUsdPrice: number,
  cclRate: number,
  cedearRatio: number,
): number {
  if (
    !Number.isFinite(underlyingUsdPrice) ||
    !Number.isFinite(cclRate) ||
    !Number.isFinite(cedearRatio) ||
    cedearRatio <= 0
  ) {
    return 0;
  }
  return (underlyingUsdPrice * cclRate) / cedearRatio;
}

/**
 * Converts a USD OHLCV candle series to estimated ARS CEDEAR prices
 * using the active CCL rate and BYMA conversion ratio.
 */
export function convertCandlesToCedearArs(
  candles: Candle[],
  cclRate: number,
  cedearRatio: number,
): Candle[] {
  if (!Number.isFinite(cclRate) || !Number.isFinite(cedearRatio) || cedearRatio <= 0) {
    return candles;
  }
  const factor = cclRate / cedearRatio;
  return candles.map((c) => ({
    time: c.time,
    open: c.open * factor,
    high: c.high * factor,
    low: c.low * factor,
    close: c.close * factor,
    volume: c.volume,
  }));
}
