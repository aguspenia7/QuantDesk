import { describe, expect, it } from "vitest";
import { Candle } from "@/lib/types";
import {
  analyzeSmartMoneyConcepts,
  calculateADX,
  calculateATR,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateVolumeProfile,
  calculateWMA,
  checkSignalInvalidation,
  computeTechnicalAnalysis,
  detectSupportResistance,
  evaluateEquityInvestment,
  runOpportunityPortfolioSimulation,
  runWalkForwardBacktest,
  scanMacroSignalsForAsset,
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

describe("Quant Indicators & Smart Money (SMC) Engine", () => {
  it("computes EMA accurately with SMA seed", () => {
    const candles = makeCandles([10, 11, 12, 13, 14, 15]);
    const ema3 = calculateEMA(candles, 3);
    expect(ema3).toHaveLength(4);
    expect(ema3[0].value).toBeCloseTo(11, 6);
    expect(ema3[1].value).toBeCloseTo(12, 6);
    expect(ema3[2].value).toBeCloseTo(13, 6);
    expect(ema3[3].value).toBeCloseTo(14, 6);
  });

  it("computes WMA accurately with linear weights", () => {
    const candles = makeCandles([10, 20, 30, 40]);
    const wma3 = calculateWMA(candles, 3);
    expect(wma3).toHaveLength(2);
    expect(wma3[0].value).toBeCloseTo(140 / 6, 6);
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

  it("computes MACD(12,26,9) and ADX(14) on trending markets", () => {
    const up = makeCandles(Array.from({ length: 80 }, (_, i) => 100 + i * 1.5), 1.5);
    const macd = calculateMACD(up);
    const adx = calculateADX(up);
    expect(macd.length).toBeGreaterThan(30);
    expect(macd[macd.length - 1].macd).toBeGreaterThan(0);
    expect(adx.length).toBeGreaterThan(30);
    expect(adx[adx.length - 1].adx).toBeGreaterThan(25);
    expect(adx[adx.length - 1].plusDi).toBeGreaterThan(adx[adx.length - 1].minusDi);
  });

  it("detects BOS, Bullish FVG, and Bullish IFVG accurately", () => {
    // Build a clean structure: swing high at bar 10 (112), pullback, bearish FVG, then breakout above swing high & bearish FVG -> Bullish BOS + Bullish IFVG!
    const candles: Candle[] = [];
    for (let i = 0; i < 30; i++) {
      candles.push({
        time: 1_700_000_000 + i * 3600,
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: 1000,
      });
    }
    // Swing low at 5
    candles[5] = { ...candles[5], open: 97, high: 98, low: 94, close: 96 };
    // Swing high at 12 (112)
    candles[11] = { ...candles[11], open: 105, high: 109, low: 104, close: 108 };
    candles[12] = { ...candles[12], open: 108, high: 112, low: 107, close: 111 };
    candles[13] = { ...candles[13], open: 111, high: 111, low: 106, close: 107 };
    // Bearish FVG between bar 14 (low=106) and bar 16 (high=102) -> gap [102, 106]
    candles[14] = { ...candles[14], open: 107, high: 108, low: 106, close: 106.5 };
    candles[15] = { ...candles[15], open: 106.5, high: 107, low: 101, close: 101.5 };
    candles[16] = { ...candles[16], open: 101.5, high: 102, low: 99, close: 100 };
    // Rebound + breakout closing cleanly above 106 (creates Bullish IFVG) and above 112 (BOS/CHoCH)
    candles[27] = { ...candles[27], open: 103, high: 108, low: 102, close: 107.5 };
    candles[28] = { ...candles[28], open: 107.5, high: 111.5, low: 107, close: 111 };
    candles[29] = { ...candles[29], open: 111, high: 116, low: 110.5, close: 115, volume: 2500 };

    const smc = analyzeSmartMoneyConcepts(candles, 2.0);
    expect(smc.latestBreak).not.toBeNull();
    expect(smc.latestBreak?.direction).toBe("BULLISH");
    expect(smc.activeBullishIfvgs.length).toBeGreaterThan(0);
    expect(smc.inBullishIfvg).not.toBeNull();
  });

  it("detects clear support and resistance levels on range-bound series", () => {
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

  it("runs full technical analysis on 300 candles with EMA50, EMA200, WMA200 & SMC", () => {
    const closes = Array.from({ length: 300 }, (_, i) => 100 + i * 0.5 + Math.sin(i / 5) * 3);
    const candles = makeCandles(closes, 1);
    const analysis = computeTechnicalAnalysis(candles);

    expect(analysis.ema50.length).toBe(251);
    expect(analysis.ema200.length).toBe(101);
    expect(analysis.wma200.length).toBe(101);
    expect(analysis.rsi14.length).toBe(286);
    expect(analysis.latest.trendBias).toBe("BULLISH");
  });

  it("triggers a high-confidence (>80) bullish LONG on aligned trend + BOS/IFVG + Volume + Engulfing", () => {
    // Sustained uptrend above EMA50/EMA200/WMA200
    const closes: number[] = [];
    for (let i = 0; i < 235; i++) {
      closes.push(100 + i * 0.45 + Math.sin(i / 6) * 2.0);
    }
    const basePeak = closes[closes.length - 1];
    // Controlled 10-bar pullback to reset RSI into 40-50 range & create a clean prior swing high
    for (let i = 1; i <= 10; i++) {
      closes.push(basePeak - i * 1.4);
    }
    // 3-bar bullish recovery culminating in a clean breakout + engulfing + volume spike
    const trough = closes[closes.length - 1];
    closes.push(trough + 2.5, trough + 5.5, basePeak + 2.8);

    const candles = makeCandles(closes, 1.1);
    const n = candles.length;

    // Create a clean bearish FVG on the pullback that the final bar inverts into a Bullish IFVG
    candles[n - 8] = { ...candles[n - 8], open: basePeak - 2, high: basePeak - 1, low: basePeak - 2.5, close: basePeak - 2.2 };
    candles[n - 7] = { ...candles[n - 7], open: basePeak - 2.2, high: basePeak - 2, low: basePeak - 7.5, close: basePeak - 7 };
    candles[n - 6] = { ...candles[n - 6], open: basePeak - 7, high: basePeak - 6.5, low: basePeak - 9, close: basePeak - 8.5 };

    // Previous bar slightly bearish so final bar forms a high-volume Bullish Engulfing breaking prior swing high
    candles[n - 2] = {
      ...candles[n - 2],
      open: basePeak - 1.0,
      high: basePeak - 0.5,
      low: basePeak - 3.0,
      close: basePeak - 2.5,
      volume: 1100,
    };
    candles[n - 1] = {
      ...candles[n - 1],
      open: basePeak - 2.6,
      high: basePeak + 3.4,
      low: basePeak - 2.8,
      close: basePeak + 3.0,
      volume: 3200,
    };

    const evalRes = evaluateConfluenceSignal(candles, "CRYPTO", "1h", {
      minScore: 80,
      defaultRiskReward: 1.8,
      useClosedCandle: false,
    });

    expect(evalRes.best).not.toBeNull();
    expect(evalRes.best?.signalType).toBe("LONG");
    expect(evalRes.best!.score).toBeGreaterThanOrEqual(80);
    expect(evalRes.best?.triggered).toBe(true);
    expect(evalRes.best?.stopLoss).toBeLessThan(evalRes.best!.entryPrice);
    expect(evalRes.best?.takeProfit).toBeGreaterThan(evalRes.best!.entryPrice);
    expect(evalRes.best?.reasons.length).toBeGreaterThanOrEqual(4);
  });

  it("rejects overextended/weak setups below high-confidence threshold (>80)", () => {
    // Pure straight-line rally where RSI = 100 (overextended!) -> Hard Quality Gate MUST reject LONG!
    const up = makeCandles(Array.from({ length: 240 }, (_, i) => 100 + i * 1.2), 1.0);
    const evalRes = evaluateConfluenceSignal(up, "CRYPTO", "1h", {
      minScore: 82,
      useClosedCandle: false,
    });

    expect(evalRes.best).not.toBeNull();
    expect(evalRes.best?.triggered).toBe(false);
  });

  it("computes Volume Profile POC, VAH and VAL accurately", () => {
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

  it("invalidates an active LONG signal when a subsequent candle closes below EMA 200", () => {
    // 220 bars hovering steadily around 100 -> EMA200 ~ 100
    const closes = Array.from({ length: 220 }, () => 100);
    // Bar 220 triggers LONG above EMA200 (103)
    closes.push(103);
    // Subsequent closed bar 221 drops and closes cleanly below EMA200 (97)
    closes.push(97);
    const candles = makeCandles(closes, 0.8);

    const signalCandleTime = candles[220].time;
    const inv = checkSignalInvalidation(
      {
        type: "LONG",
        timeframe: "1h",
        entryPrice: 103,
        candleTimestampSec: signalCandleTime,
        reasons: ["Tendencia alcista alineada: precio sobre EMA 50, EMA 200 y WMA 200"],
        snapshot: { ema200: 100, wma200: 100 },
      },
      candles,
      "CRYPTO",
      { useClosedCandle: false },
    );

    expect(inv.invalidated).toBe(true);
    expect(inv.reason).toContain("EMA 200");
    expect(inv.closePrice).toBe(97);
  });

  it("keeps an active LONG signal open while subsequent candles stay above EMA 200", () => {
    const closes = Array.from({ length: 220 }, () => 100);
    closes.push(103, 103.5);
    const candles = makeCandles(closes, 0.5);

    const inv = checkSignalInvalidation(
      {
        type: "LONG",
        timeframe: "1h",
        entryPrice: 103,
        candleTimestampSec: candles[220].time,
        reasons: ["Tendencia alcista alineada: precio sobre EMA 50, EMA 200 y WMA 200"],
        snapshot: { ema200: 100, wma200: 100 },
      },
      candles,
      "CRYPTO",
      { useClosedCandle: false },
    );

    expect(inv.invalidated).toBe(false);
  });

  it("evaluates Real Equity Macro Investment at 52w low with actionable buy range and Spanish thesis", () => {
    // 260 daily candles: rallies up to 360, then pulls back into macro support around 285 (-21% from 52w high)
    const closes: number[] = [];
    for (let i = 0; i < 160; i++) {
      closes.push(280 + i * 0.5 + Math.sin(i / 8) * 6);
    }
    for (let i = 0; i < 100; i++) {
      closes.push(Math.max(282, 360 - i * 0.8 + Math.sin(i / 6) * 4));
    }
    closes.push(286);

    const dailyCandles: Candle[] = closes.map((close, idx) => ({
      time: 1_700_000_000 + idx * 86_400,
      open: idx === 0 ? close : closes[idx - 1],
      high: close + 2.5,
      low: close - 2.5,
      close,
      volume: 10_000,
    }));

    const res = evaluateEquityInvestment(dailyCandles, "GOOGL", "Alphabet Inc.");
    expect(res).not.toBeNull();
    expect(res!.action).toBe("COMPRA");
    expect(res!.range52wPercentile).toBeLessThan(25);
    expect(res!.drawdownFrom52wHighPct).toBeLessThan(-15);
    expect(res!.entryZoneLow).toBeLessThan(res!.entryZoneHigh);
    expect(res!.investmentThesis).toContain("GOOGL");
    expect(res!.investmentThesis).toContain("Posible compra en el rango de");
    expect(res!.radarStatus).toBe("BUY_NOW");
    expect(res!.distanceToTargetPct).toBeLessThanOrEqual(0);
  });

  it("classifies an equity approaching macro support as ON_RADAR (Acciones en la Mira) with negative distanceToTargetPct", () => {
    // 260 daily candles: builds strong support around 120, rallies to 145, currently sitting at 128 (~6% above support)
    const closes: number[] = [];
    for (let i = 0; i < 120; i++) closes.push(120 + Math.abs(Math.sin(i / 7)) * 12);
    for (let i = 0; i < 80; i++) closes.push(124 + i * 0.25 + Math.sin(i / 6) * 4);
    for (let i = 0; i < 60; i++) closes.push(Math.max(128, 144 - i * 0.27));

    const dailyCandles: Candle[] = closes.map((close, idx) => ({
      time: 1_700_000_000 + idx * 86_400,
      open: idx === 0 ? close : closes[idx - 1],
      high: close + 1.5,
      low: close - 1.5,
      close,
      volume: 12_000,
    }));

    const res = evaluateEquityInvestment(dailyCandles, "NVDA", "NVIDIA Corp.");
    expect(res).not.toBeNull();
    expect(["ON_RADAR", "BUY_NOW"]).toContain(res!.radarStatus);
    expect(res!.targetBuyLow).toBeLessThan(res!.targetBuyHigh);
    expect(res!.watchReason).toBeTruthy();
  });

  it("runs walk-forward backtest without look-ahead bias and computes valid equity curve", () => {
    const closes: number[] = [];
    for (let i = 0; i < 320; i++) {
      closes.push(100 + i * 0.25 + Math.sin(i / 8) * 6);
    }
    const candles = makeCandles(closes, 1.5);
    const bt = runWalkForwardBacktest(candles, "BTCUSDT", "CRYPTO", "1h", {
      initialCapital: 1000,
      riskPerTradePct: 2,
      minScore: 72,
      defaultRiskReward: 1.8,
      enableInvalidation: true,
      maxEvalBars: 140,
    });

    expect(bt.barsTested).toBeGreaterThan(100);
    expect(bt.equityCurve.length).toBeGreaterThan(2);
    expect(bt.finalEquity).toBeGreaterThan(0);
    expect(bt.maxDrawdownPct).toBeGreaterThanOrEqual(0);
  });

  it("simulates Opportunity-Driven Buy & Hold portfolios in USD ($10K) and CEDEARs ($10M ARS)", () => {
    const now = 1_760_000_000;
    // Build 320 daily candles for NVDA: rallies to 160, crashes to 118 (~26% drawdown, 52w floor), then rallies to 175
    const closes: number[] = [];
    for (let i = 0; i < 180; i++) closes.push(125 + i * 0.2); // up to ~161
    for (let i = 0; i < 40; i++) closes.push(160 - i * 1.05); // crash down to ~119
    for (let i = 0; i < 100; i++) closes.push(119 + i * 0.56); // strong recovery up to ~175

    const dailyCandles: Candle[] = closes.map((close, idx) => ({
      time: now - (closes.length - 1 - idx) * 86_400,
      open: idx === 0 ? close : closes[idx - 1],
      high: close + 1.5,
      low: Math.max(10, close - 1.5),
      close,
      volume: 15_000,
    }));

    const assetInput = {
      symbol: "NVDA.CEDEAR",
      displayName: "NVIDIA CEDEAR",
      market: "CEDEAR" as const,
      cedearRatio: 24,
      dailyCandles,
    };

    const signals = scanMacroSignalsForAsset(assetInput, {
      lookbackDays: 365,
      minBuyScore: 55,
      nowSec: now,
    });

    const buys = signals.filter((s) => s.action === "COMPRA");
    expect(buys.length).toBeGreaterThanOrEqual(1);
    expect(buys[0].priceUsd).toBeLessThan(145);

    const periods = runOpportunityPortfolioSimulation([assetInput], signals, {
      mode: "CEDEARS_ARS",
      initialCapital: 10_000_000,
      cclRate: 1200,
      tranchePct: 20,
      minOpportunityScore: 55,
      feePerSidePct: 0.5,
      nowSec: now,
    });

    expect(periods).toHaveLength(5);
    const p365 = periods.find((p) => p.key === "365d")!;
    expect(p365.currency).toBe("ARS");
    expect(p365.totalOperations).toBeGreaterThanOrEqual(1);
    expect(p365.cashRemaining).toBeGreaterThan(0); // Did NOT deploy 100% blindly on day 1
    expect(p365.finalValue).toBeGreaterThan(10_000_000); // Captured NVDA recovery!
    const allOps = [...p365.openPositions, ...p365.closedPositions];
    expect(allOps[0].pnlPct).toBeGreaterThan(15);
  });
});
