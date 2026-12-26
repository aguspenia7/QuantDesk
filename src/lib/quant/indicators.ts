import { Candle } from "@/lib/types";

export interface TimedValue {
  time: number;
  value: number;
}

/**
 * Exponential Moving Average (EMA) initialized with SMA of the first `period` closes.
 * Matches TradingView's ta.ema(close, period).
 */
export function calculateEMA(candles: Candle[], period: number): TimedValue[] {
  if (period <= 0 || candles.length < period) return [];

  const result: TimedValue[] = [];
  const k = 2 / (period + 1);

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += candles[i].close;
  }
  let ema = sum / period;
  result.push({ time: candles[period - 1].time, value: ema });

  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    result.push({ time: candles[i].time, value: ema });
  }

  return result;
}

/**
 * Linearly Weighted Moving Average (WMA).
 * Matches TradingView's ta.wma(close, period).
 */
export function calculateWMA(candles: Candle[], period: number): TimedValue[] {
  if (period <= 0 || candles.length < period) return [];

  const result: TimedValue[] = [];
  const denominator = (period * (period + 1)) / 2;

  for (let i = period - 1; i < candles.length; i++) {
    let weightedSum = 0;
    for (let j = 0; j < period; j++) {
      weightedSum += candles[i - period + 1 + j].close * (j + 1);
    }
    result.push({
      time: candles[i].time,
      value: weightedSum / denominator,
    });
  }

  return result;
}

/**
 * Relative Strength Index (RSI) using Wilder's smoothing (RMA).
 * Matches TradingView's ta.rsi(close, period).
 */
export function calculateRSI(candles: Candle[], period = 14): TimedValue[] {
  if (period <= 0 || candles.length <= period) return [];

  const result: TimedValue[] = [];
  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta > 0) gainSum += delta;
    else lossSum += -delta;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const computeRsi = (g: number, l: number): number => {
    if (l === 0 && g === 0) return 50;
    if (l === 0) return 100;
    if (g === 0) return 0;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  result.push({
    time: candles[period].time,
    value: computeRsi(avgGain, avgLoss),
  });

  for (let i = period + 1; i < candles.length; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    result.push({
      time: candles[i].time,
      value: computeRsi(avgGain, avgLoss),
    });
  }

  return result;
}

/**
 * Average True Range (ATR) using Wilder's smoothing (RMA).
 */
export function calculateATR(candles: Candle[], period = 14): TimedValue[] {
  if (period <= 0 || candles.length < period) return [];

  const trueRanges: number[] = new Array(candles.length);
  trueRanges[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < candles.length; i++) {
    const highLow = candles[i].high - candles[i].low;
    const highPrevClose = Math.abs(candles[i].high - candles[i - 1].close);
    const lowPrevClose = Math.abs(candles[i].low - candles[i - 1].close);
    trueRanges[i] = Math.max(highLow, highPrevClose, lowPrevClose);
  }

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += trueRanges[i];
  }

  let atr = sum / period;
  const result: TimedValue[] = [{ time: candles[period - 1].time, value: atr }];

  for (let i = period; i < candles.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result.push({ time: candles[i].time, value: atr });
  }

  return result;
}
