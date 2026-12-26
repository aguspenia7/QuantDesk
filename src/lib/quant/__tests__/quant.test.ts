import { describe, expect, it } from "vitest";
import { Candle } from "@/lib/types";
import {
  calculateATR,
  calculateEMA,
  calculateRSI,
  calculateVolumeProfile,
  calculateWMA,
  computeTechnicalAnalysis,
  detectSupportResistance,
} from "../index";
import { evaluateConfluenceSignal } from "../signals";

function makeCandles(closes: number[], spread = 1): Candle[] {
  return closes.map((close, idx) => ({
    time: 1_700_000_000 + idx * 3600,
    open: idx === 0 ? close : closes[idx - 1],
    high: close + spread,
    low: Math.max(0.01, close - spread),
    close,
    volume: 1000,
  }));
}

describe("Quant Indicators Engine", () => {
  it("computes EMA accurately with SMA seed", () => {
    const candles = makeCandles([10, 11, 12, 13, 14, 15]);
    const ema3 = calculateEMA(candles, 3);
    expect(ema3).toHaveLength(4);
    // Seed SMA(10, 11, 12) = 11
    expect(ema3[0].value).toBeCloseTo(11, 6);
    // Next: k = 2/(3+1) = 0.5 -> 13*0.5 + 11*0.5 = 12
    expect(ema3[1].value).toBeCloseTo(12, 6);
    expect(ema3[2].value).toBeCloseTo(13, 6);
    expect(ema3[3].value).toBeCloseTo(14, 6);
  });

  it("computes WMA accurately with linear weights", () => {
    const candles = makeCandles([10, 20, 30, 40]);
    const wma3 = calculateWMA(candles, 3);
    expect(wma3).toHaveLength(2);
    // (10*1 + 20*2 + 30*3) / 6 = 140 / 6 = 23.333333
    expect(wma3[0].value).toBeCloseTo(140 / 6, 6);
    // (20*1 + 30*2 + 40*3) / 6 = 200 / 6 = 33.333333
    expect(wma3[1].value).toBeCloseTo(200 / 6, 6);
  });

  it("computes RSI(14) near 100 on pure uptrend and near 0 on pure downtrend", () => {
    const up = makeCandles(Array.from({ length: 40 }, (_, i) => 100 + i * 2));
    const rsiUp = calculateRSI(up, 14);
    expect(rsiUp.length).toBe(26);
    expect(rsiUp[rsiUp.length - 1].value).toBe(100);

    const down = makeCandles(Array.from({ length: 40 }, (_, i) => 200 - i * 2));
    const rsiDown = calculateRSI(down, 14);
    expect(rsiDown[rsiDown.length - 1].value).toBe(0);
  });

  it("computes RSI(14) around 50 on symmetric oscillation", () => {
    const osc = makeCandles(Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 100 : 102)));
    const rsi = calculateRSI(osc, 14);
    const last = rsi[rsi.length - 1].value;
    expect(last).toBeGreaterThan(42);
    expect(last).toBeLessThan(58);
  });

  it("computes ATR(14) for constant range candles", () => {
    const flat = makeCandles(Array.from({ length: 30 }, () => 100), 2.5);
    const atr = calculateATR(flat, 14);
    expect(atr.length).toBe(17);
    expect(atr[atr.length - 1].value).toBeCloseTo(5, 6);
  });

  it("detects clear support and resistance levels on range-bound series", () => {
    // Oscillate cleanly between 90 (support) and 110 (resistance), ending at 100
    const closes: number[] = [];
    for (let i = 0; i < 120; i++) {
      const wave = Math.sin((i / 20) * Math.PI * 2);
      closes.push(100 + wave * 10);
    }
    closes.push(100);
    const candles = makeCandles(closes, 0.5);
    const levels = detectSupportResistance(candles, { pivotWindow: 3 });

    const supports = levels.filter((l) => l.type === "SUPPORT");
    const resistances = levels.filter((l) => l.type === "RESISTANCE");

    expect(supports.length).toBeGreaterThan(0);
    expect(resistances.length).toBeGreaterThan(0);
    expect(supports[0].price).toBeGreaterThan(88);
    expect(supports[0].price).toBeLessThan(93);
    expect(resistances[0].price).toBeGreaterThan(107);
    expect(resistances[0].price).toBeLessThan(112);
  });

  it("runs full technical analysis on 300 candles with EMA200 & WMA200", () => {
    const closes = Array.from({ length: 300 }, (_, i) => 100 + i * 0.5 + Math.sin(i / 5) * 3);
    const candles = makeCandles(closes, 1);
    const analysis = computeTechnicalAnalysis(candles);

    expect(analysis.ema200.length).toBe(101);
    expect(analysis.wma200.length).toBe(101);
    expect(analysis.rsi14.length).toBe(286);
    expect(analysis.latest.trendBias).toBe("BULLISH");
  });

  it("triggers a bullish LONG signal on uptrend pullback + oversold RSI rebound", () => {
    // Long uptrend above EMA200/WMA200 followed by sharp pullback into support and bullish rebound candle
    const closes: number[] = [];
    for (let i = 0; i < 230; i++) {
      closes.push(100 + i * 0.45 + Math.sin(i / 6) * 2.5);
    }
    // Sharp 14-bar pullback while remaining above EMA200 (~155)
    const peak = closes[closes.length - 1];
    for (let i = 1; i <= 14; i++) {
      closes.push(peak - i * 2.2);
    }
    // Rebound candle
    const trough = closes[closes.length - 1];
    closes.push(trough + 3.5);

    const candles = makeCandles(closes, 1.2);
    // Give the last candle a strong bullish lower wick
    const last = candles[candles.length - 1];
    last.open = trough;
    last.low = trough - 3.0;
    last.close = trough + 3.5;

    const evalRes = evaluateConfluenceSignal(candles, "CRYPTO", "1h", {
      minScore: 55,
      defaultRiskReward: 2.0,
      useClosedCandle: false,
    });

    expect(evalRes.best).not.toBeNull();
    expect(evalRes.best?.signalType).toBe("LONG");
    expect(evalRes.best?.triggered).toBe(true);
    expect(evalRes.best?.stopLoss).toBeLessThan(evalRes.best!.entryPrice);
    expect(evalRes.best?.takeProfit).toBeGreaterThan(evalRes.best!.entryPrice);
    expect(evalRes.best?.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("triggers a bearish SHORT signal on downtrend rally + overbought RSI & Volume Profile rejection", () => {
    const closes: number[] = [];
    for (let i = 0; i < 230; i++) {
      closes.push(300 - i * 0.45 + Math.sin(i / 6) * 2.5);
    }
    const lowBase = closes[closes.length - 1];
    for (let i = 1; i <= 14; i++) {
      closes.push(lowBase + i * 2.2);
    }
    const bounceTop = closes[closes.length - 1];
    closes.push(bounceTop - 3.5);

    const candles = makeCandles(closes, 1.2);
    // Give higher volume around bounceTop so Volume Profile forms VAH/POC resistance right there
    for (let i = 150; i < candles.length - 15; i++) {
      if (Math.abs(candles[i].close - bounceTop) < 5) {
        candles[i].volume = 25_000;
      }
    }
    const last = candles[candles.length - 1];
    last.open = bounceTop;
    last.high = bounceTop + 3.0;
    last.close = bounceTop - 3.5;

    const evalRes = evaluateConfluenceSignal(candles, "USA", "4h", {
      minScore: 55,
      defaultRiskReward: 2.0,
      useClosedCandle: false,
    });

    expect(evalRes.best).not.toBeNull();
    expect(evalRes.best?.signalType).toBe("SHORT");
    expect(evalRes.best?.triggered).toBe(true);
    expect(evalRes.best?.stopLoss).toBeGreaterThan(evalRes.best!.entryPrice);
    expect(evalRes.best?.takeProfit).toBeLessThan(evalRes.best!.entryPrice);
  });

  it("computes Volume Profile POC, VAH and VAL accurately", () => {
    // Concentrate 80% of volume around price 100, with light tails at 85 and 115
    const candles: Candle[] = [];
    for (let i = 0; i < 100; i++) {
      const isCore = i >= 10 && i < 90;
      const c = isCore ? 100 + Math.sin(i) * 1.5 : i < 10 ? 86 : 114;
      candles.push({
        time: 1_700_000_000 + i * 3600,
        open: c - 0.3,
        high: c + 0.8,
        low: c - 0.8,
        close: c + 0.3,
        volume: isCore ? 10_000 : 500,
      });
    }
    const vp = calculateVolumeProfile(candles, { numBins: 30 });
    expect(vp).not.toBeNull();
    expect(vp!.poc).toBeGreaterThan(97);
    expect(vp!.poc).toBeLessThan(103);
    expect(vp!.vah).toBeGreaterThan(vp!.poc);
    expect(vp!.val).toBeLessThan(vp!.poc);
    expect(vp!.bins.some((b) => b.isPoc)).toBe(true);
  });
});
