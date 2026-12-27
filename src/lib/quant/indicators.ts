import { Candle } from "@/lib/types";

export interface TimedValue {
  time: number;
  value: number;
}

export interface MacdPoint {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
}

export interface AdxPoint {
  time: number;
  adx: number;
  plusDi: number;
  minusDi: number;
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
 * Linearly Weighted Moving Average (WMA) computed in O(N) sliding-window time.
 * Matches TradingView's ta.wma(close, period).
 */
export function calculateWMA(candles: Candle[], period: number): TimedValue[] {
  if (period <= 0 || candles.length < period) return [];

  const result: TimedValue[] = new Array(candles.length - period + 1);
  const denominator = (period * (period + 1)) / 2;

  let windowSum = 0;
  let weightedSum = 0;
  for (let j = 0; j < period; j++) {
    const close = candles[j].close;
    windowSum += close;
    weightedSum += close * (j + 1);
  }
  result[0] = {
    time: candles[period - 1].time,
    value: weightedSum / denominator,
  };

  for (let i = period; i < candles.length; i++) {
    const entering = candles[i].close;
    const leaving = candles[i - period].close;
    weightedSum = weightedSum - windowSum + period * entering;
    windowSum = windowSum - leaving + entering;
    result[i - period + 1] = {
      time: candles[i].time,
      value: weightedSum / denominator,
    };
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

/**
 * MACD (12, 26, 9) using EMA smoothing.
 */
export function calculateMACD(
  candles: Candle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdPoint[] {
  if (candles.length < slowPeriod + signalPeriod) return [];

  const fastEma = calculateEMA(candles, fastPeriod);
  const slowEma = calculateEMA(candles, slowPeriod);
  const fastMap = new Map(fastEma.map((p) => [p.time, p.value]));

  const macdLine: TimedValue[] = [];
  for (const s of slowEma) {
    const f = fastMap.get(s.time);
    if (f !== undefined) {
      macdLine.push({ time: s.time, value: f - s.value });
    }
  }

  if (macdLine.length < signalPeriod) return [];

  const k = 2 / (signalPeriod + 1);
  let sum = 0;
  for (let i = 0; i < signalPeriod; i++) {
    sum += macdLine[i].value;
  }
  let sig = sum / signalPeriod;

  const out: MacdPoint[] = [
    {
      time: macdLine[signalPeriod - 1].time,
      macd: macdLine[signalPeriod - 1].value,
      signal: sig,
      histogram: macdLine[signalPeriod - 1].value - sig,
    },
  ];

  for (let i = signalPeriod; i < macdLine.length; i++) {
    sig = macdLine[i].value * k + sig * (1 - k);
    out.push({
      time: macdLine[i].time,
      macd: macdLine[i].value,
      signal: sig,
      histogram: macdLine[i].value - sig,
    });
  }

  return out;
}

/**
 * Average Directional Index (ADX 14) + DI+ / DI- using Wilder's smoothing.
 * Measures trend strength (>20 trending, <16 choppy range).
 */
export function calculateADX(candles: Candle[], period = 14): AdxPoint[] {
  if (candles.length < period * 2 + 1) return [];

  const tr: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const curr = candles[i];
    const prev = candles[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;

    plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);

    const hl = curr.high - curr.low;
    const hc = Math.abs(curr.high - prev.close);
    const lc = Math.abs(curr.low - prev.close);
    tr.push(Math.max(hl, hc, lc));
  }

  let smoothTr = 0;
  let smoothPlusDm = 0;
  let smoothMinusDm = 0;
  for (let i = 0; i < period; i++) {
    smoothTr += tr[i];
    smoothPlusDm += plusDm[i];
    smoothMinusDm += minusDm[i];
  }

  const dxList: Array<{ time: number; dx: number; plusDi: number; minusDi: number }> = [];

  const pushDx = (idx: number, sTr: number, sPlus: number, sMinus: number) => {
    const pDi = sTr > 0 ? (sPlus / sTr) * 100 : 0;
    const mDi = sTr > 0 ? (sMinus / sTr) * 100 : 0;
    const sum = pDi + mDi;
    const dx = sum > 0 ? (Math.abs(pDi - mDi) / sum) * 100 : 0;
    dxList.push({
      time: candles[idx + 1].time,
      dx,
      plusDi: pDi,
      minusDi: mDi,
    });
  };

  pushDx(period - 1, smoothTr, smoothPlusDm, smoothMinusDm);

  for (let i = period; i < tr.length; i++) {
    smoothTr = smoothTr - smoothTr / period + tr[i];
    smoothPlusDm = smoothPlusDm - smoothPlusDm / period + plusDm[i];
    smoothMinusDm = smoothMinusDm - smoothMinusDm / period + minusDm[i];
    pushDx(i, smoothTr, smoothPlusDm, smoothMinusDm);
  }

  if (dxList.length < period) return [];

  let adxSum = 0;
  for (let i = 0; i < period; i++) {
    adxSum += dxList[i].dx;
  }
  let adx = adxSum / period;

  const result: AdxPoint[] = [
    {
      time: dxList[period - 1].time,
      adx,
      plusDi: dxList[period - 1].plusDi,
      minusDi: dxList[period - 1].minusDi,
    },
  ];

  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i].dx) / period;
    result.push({
      time: dxList[i].time,
      adx,
      plusDi: dxList[i].plusDi,
      minusDi: dxList[i].minusDi,
    });
  }

  return result;
}

/**
 * Relative Volume Ratio: latest candle volume divided by SMA(period) volume.
 */
export function calculateVolumeRatio(candles: Candle[], period = 20): number | null {
  if (candles.length < period + 1) return null;
  const lastVol = candles[candles.length - 1].volume;
  let sum = 0;
  for (let i = candles.length - 1 - period; i < candles.length - 1; i++) {
    sum += candles[i].volume;
  }
  const avg = sum / period;
  if (avg <= 0) return null;
  return Number((lastVol / avg).toFixed(2));
}
