import { Candle, MarketType, SignalType, Timeframe } from "@/lib/types";
import { computeTechnicalAnalysis, TechnicalAnalysisResult } from "./index";

export interface ConfluenceOptions {
  /** High-probability threshold (>80 recommended for higher TP win rate) */
  minScore?: number;
  /** Balanced Risk:Reward (default 1.8 maximizes TP hit rate without sacrificing expectancy) */
  defaultRiskReward?: number;
  /** Strict directional dominance gap between bull & bear scores to avoid whipsaws */
  minDirectionalMargin?: number;
  /** Minimum independent confluence pillars required (out of 6) */
  minPillars?: number;
  /** Evaluate on the last closed bar (default true) to avoid intrabar repainting */
  useClosedCandle?: boolean;
}

export interface EvaluatedSignalCandidate {
  direction: "BULLISH" | "BEARISH";
  signalType: SignalType;
  score: number;
  triggered: boolean;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  reasons: string[];
  candleTimestamp: number; // Unix seconds
  snapshot: {
    rsi14: number | null;
    prevRsi14: number | null;
    ema50: number | null;
    ema200: number | null;
    wma200: number | null;
    atr14: number | null;
    macdHistogram: number | null;
    adx14: number | null;
    volumeRatio: number | null;
    nearestSupport: number | null;
    nearestResistance: number | null;
    poc: number | null;
    vah: number | null;
    val: number | null;
    volumeProfilePosition: "ABOVE_VAH" | "IN_VALUE_AREA" | "BELOW_VAL" | null;
    trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
    marketStructure: "BULLISH" | "BEARISH" | "RANGING";
    structureBreak: string | null;
    fvgActive: boolean;
    ifvgActive: boolean;
    liquiditySweep: boolean;
    candlePattern: string | null;
  };
}

export interface ConfluenceEvaluation {
  timeframe: Timeframe;
  best: EvaluatedSignalCandidate | null;
  bullishScore: number;
  bearishScore: number;
  analysis: TechnicalAnalysisResult;
}

function roundPrice(value: number): number {
  if (value >= 100) return Number(value.toFixed(2));
  if (value >= 1) return Number(value.toFixed(4));
  return Number(value.toFixed(6));
}

/**
 * High-Win-Rate Institutional Confluence Engine (6 Independent Pillars + Hard Quality Gates):
 * 1. Multi-EMA Trend Alignment (EMA 50 + EMA 200 + WMA 200) — max 18 pts
 * 2. Smart Money Market Structure: BOS, CHoCH & Liquidity Sweeps — max 22 pts
 * 3. Smart Money Imbalances: Fair Value Gaps (FVG) & Inversion FVGs (IFVG) — max 18 pts
 * 4. Volume Profile (POC/VAH/VAL/HVN) + Key Supports & Resistances — max 16 pts
 * 5. Quantitative Momentum & Trend Strength: RSI(14) + MACD(12,26,9) + ADX(14) — max 16 pts
 * 6. Candlestick Patterns (Engulfing, Pin Bar, Morning/Evening Star) + Relative Volume — max 10 pts
 *
 * Hard Quality Gates prevent low-probability trades:
 * - Default score threshold >= 82/100
 * - Never buys overextended RSI (>= 68) or sells oversold RSI (<= 32)
 * - Penalizes blind counter-trend trades lacking CHoCH/IFVG/Liquidity Sweep reversal
 * - Penalizes choppy low-ADX markets (< 16) lacking clear structural rejection
 * - Protects Stop Loss behind structural swing/support with ATR breathing room to stop wick stop-outs
 */
export function evaluateConfluenceSignal(
  candles: Candle[],
  market: MarketType,
  timeframe: Timeframe,
  options: ConfluenceOptions = {},
): ConfluenceEvaluation {
  const {
    minScore = 84,
    defaultRiskReward = 1.5,
    minDirectionalMargin = 28,
    minPillars = 4,
    useClosedCandle = true,
  } = options;

  const evalCandles =
    useClosedCandle && candles.length > 35 ? candles.slice(0, -1) : candles;
  const analysis = computeTechnicalAnalysis(evalCandles);

  if (evalCandles.length < 30) {
    return {
      timeframe,
      best: null,
      bullishScore: 0,
      bearishScore: 0,
      analysis,
    };
  }

  const lastCandle = evalCandles[evalCandles.length - 1];
  const prevCandle = evalCandles[evalCandles.length - 2];
  const price = lastCandle.close;

  const ema50 = analysis.latest.ema50;
  const ema200 = analysis.latest.ema200;
  const wma200 = analysis.latest.wma200;
  const atr14 = analysis.latest.atr14 ?? price * 0.012;
  const rsi14 = analysis.latest.rsi14;
  const prevRsi14 =
    analysis.rsi14.length >= 2
      ? analysis.rsi14[analysis.rsi14.length - 2].value
      : null;
  const macdHist = analysis.latest.macdHistogram;
  const prevMacdHist = analysis.latest.prevMacdHistogram;
  const macdLine = analysis.latest.macdLine;
  const macdSignal = analysis.latest.macdSignal;
  const adx14 = analysis.latest.adx14;
  const plusDi = analysis.latest.plusDi;
  const minusDi = analysis.latest.minusDi;
  const volumeRatio = analysis.latest.volumeRatio;

  const nearestSupport = analysis.latest.nearestSupport;
  const nearestResistance = analysis.latest.nearestResistance;
  const vp = analysis.volumeProfile;
  const smc = analysis.smc;

  // =========================================================
  // BULLISH CONFLUENCE SCORING (0 - 100 across 6 pillars)
  // =========================================================
  let bullScore = 0;
  let bullPillars = 0;
  const bullReasons: string[] = [];

  // PILLAR 1: Multi-EMA Trend Alignment (max 18)
  let bullP1 = 0;
  if (ema200 !== null && wma200 !== null) {
    if (price > ema200 && price > wma200 && (ema50 === null || (price >= ema50 * 0.992 && ema50 > ema200))) {
      bullP1 = 18;
      bullReasons.push("Tendencia alcista alineada: precio sobre EMA 50, EMA 200 y WMA 200");
    } else if (price > ema200 && price > wma200) {
      bullP1 = 15;
      bullReasons.push("Tendencia estructural alcista: precio sobre EMA 200 y WMA 200");
    } else if (price > ema200 || price > wma200) {
      bullP1 = 9;
      bullReasons.push(
        price > ema200
          ? "Precio sostenido por encima de EMA 200"
          : "Precio sostenido por encima de WMA 200",
      );
    } else if (ema50 !== null && price > ema50) {
      bullP1 = 6;
      bullReasons.push("Recuperación de corto plazo sobre EMA 50");
    }
  } else if (ema200 !== null && price > ema200) {
    bullP1 = 14;
    bullReasons.push("Precio por encima de EMA 200");
  } else if (ema50 !== null && price > ema50) {
    bullP1 = 10;
    bullReasons.push("Precio por encima de EMA 50");
  }
  bullScore += bullP1;
  if (bullP1 >= 9) bullPillars++;

  // PILLAR 2: SMC Structure — BOS / CHoCH + Liquidity Sweep (max 22)
  let bullP2 = 0;
  const hasBullReversalSmc =
    (smc.latestBreak?.direction === "BULLISH" && smc.latestBreak.kind === "CHOCH") ||
    smc.liquiditySweep?.direction === "BULLISH" ||
    Boolean(smc.inBullishIfvg);

  if (smc.latestBreak?.direction === "BULLISH") {
    const pts = smc.latestBreak.kind === "CHOCH" ? 15 : 14;
    bullP2 += pts;
    bullReasons.push(
      smc.latestBreak.kind === "CHOCH"
        ? `SMC CHoCH Alcista: cambio de estructura rompiendo ${roundPrice(smc.latestBreak.brokenLevel)}`
        : `SMC BOS Alcista: ruptura estructural confirmada sobre ${roundPrice(smc.latestBreak.brokenLevel)}`,
    );
  } else if (smc.marketStructure === "BULLISH") {
    bullP2 += 9;
    bullReasons.push("Estructura SMC alcista (máximos y mínimos crecientes HH/HL)");
  }

  if (smc.liquiditySweep?.direction === "BULLISH") {
    bullP2 += 10;
    bullReasons.push(
      `Barrida de liquidez alcista (Stop Hunt bajo ${roundPrice(smc.liquiditySweep.sweptLevel)} con recuperación)`,
    );
  }
  bullP2 = Math.min(22, bullP2);
  bullScore += bullP2;
  if (bullP2 >= 9) bullPillars++;

  // PILLAR 3: SMC Imbalances — FVG & IFVG (max 18)
  let bullP3 = 0;
  if (smc.inBullishIfvg) {
    bullP3 += 18;
    bullReasons.push(
      `SMC IFVG Alcista confirmado (${roundPrice(smc.inBullishIfvg.low)} – ${roundPrice(smc.inBullishIfvg.high)} invertido en soporte)`,
    );
  } else if (smc.inBullishFvg) {
    bullP3 += 16;
    bullReasons.push(
      `SMC FVG Alcista mitigado (${roundPrice(smc.inBullishFvg.low)} – ${roundPrice(smc.inBullishFvg.high)})`,
    );
  } else if (smc.activeBullishFvgs.length > 0) {
    const nearestFvg = smc.activeBullishFvgs[smc.activeBullishFvgs.length - 1];
    if (price > nearestFvg.high && price - nearestFvg.high <= atr14 * 1.6) {
      bullP3 += 9;
      bullReasons.push(
        `Impulso apoyado sobre FVG alcista reciente (${roundPrice(nearestFvg.low)} – ${roundPrice(nearestFvg.high)})`,
      );
    }
  }
  bullP3 = Math.min(18, bullP3);
  bullScore += bullP3;
  if (bullP3 >= 9) bullPillars++;

  // PILLAR 4: Volume Profile + Key Support Structure (max 16)
  let bullP4 = 0;
  if (nearestSupport) {
    const distToSupport = (price - nearestSupport.price) / price;
    const atrDist = (price - nearestSupport.price) / Math.max(atr14, 1e-8);
    const wickTouchedSupport =
      lastCandle.low <= nearestSupport.price * 1.006 && price > nearestSupport.price;

    if (wickTouchedSupport) {
      bullP4 += 11;
      bullReasons.push(
        `Rebote confirmado en soporte clave (${roundPrice(nearestSupport.price)} · ${nearestSupport.touches} toques)`,
      );
    } else if (distToSupport >= 0 && (distToSupport <= 0.018 || atrDist <= 1.25)) {
      bullP4 += 8;
      bullReasons.push(`Zona de soporte cercano (${roundPrice(nearestSupport.price)})`);
    }
  }

  if (vp) {
    const tol = Math.max(price * 0.009, atr14 * 0.75);
    const bouncedVal = lastCandle.low <= vp.val + tol && price >= vp.val && price <= vp.val + tol * 2.2;
    const bouncedPoc = lastCandle.low <= vp.poc + tol && price >= vp.poc && price <= vp.poc + tol * 2.0;
    const breakoutVah = prevCandle.close <= vp.vah && price > vp.vah;
    const valueAreaReentry = prevCandle.close < vp.val && price >= vp.val;

    if (valueAreaReentry || bouncedVal) {
      bullP4 += 10;
      bullReasons.push(`Volume Profile: soporte comprador en VAL (${roundPrice(vp.val)})`);
    } else if (bouncedPoc) {
      bullP4 += 9;
      bullReasons.push(`Volume Profile: apoyo institucional en POC (${roundPrice(vp.poc)})`);
    } else if (breakoutVah) {
      bullP4 += 9;
      bullReasons.push(`Volume Profile: ruptura alcista sobre VAH (${roundPrice(vp.vah)})`);
    } else if (price > vp.poc && vp.buyRatioAtPrice >= 0.53) {
      bullP4 += 6;
      bullReasons.push(`Volume Profile: aceptación alcista sobre POC (${roundPrice(vp.poc)})`);
    }
  }
  bullP4 = Math.min(16, bullP4);
  bullScore += bullP4;
  if (bullP4 >= 8) bullPillars++;

  // PILLAR 5: Quantitative Momentum & Strength — RSI + MACD + ADX (max 16)
  let bullP5 = 0;
  if (rsi14 !== null && rsi14 < 68) {
    if (prevRsi14 !== null && prevRsi14 <= 36 && rsi14 > prevRsi14) {
      bullP5 += 8;
      bullReasons.push(`RSI(14) girando al alza desde sobreventa (${prevRsi14.toFixed(1)} → ${rsi14.toFixed(1)})`);
    } else if (rsi14 <= 34) {
      bullP5 += 6;
      bullReasons.push(`RSI(14) en sobreventa (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && rsi14 >= 42 && rsi14 <= 64 && rsi14 > prevRsi14 + 0.5) {
      bullP5 += 6;
      bullReasons.push(`RSI(14) con momentum alcista saludable (${rsi14.toFixed(1)})`);
    }
  }

  if (macdHist !== null && prevMacdHist !== null) {
    const macdCrossUp = prevMacdHist <= 0 && macdHist > 0;
    const macdExpandingUp = macdHist > prevMacdHist && (macdHist > 0 || (macdLine !== null && macdSignal !== null && macdLine > macdSignal));
    const macdTurningUp = macdHist > prevMacdHist && prevMacdHist < 0;
    if (macdCrossUp) {
      bullP5 += 6;
      bullReasons.push("MACD (12,26,9): cruce alcista confirmado");
    } else if (macdExpandingUp) {
      bullP5 += 5;
      bullReasons.push("MACD: histograma alcista en expansión");
    } else if (macdTurningUp) {
      bullP5 += 3;
      bullReasons.push("MACD: desaceleración bajista y giro al alza");
    }
  }

  if (adx14 !== null && adx14 >= 18 && plusDi !== null && minusDi !== null && plusDi > minusDi) {
    bullP5 += 4;
    bullReasons.push(`ADX(14) en ${adx14.toFixed(1)} confirmando fuerza direccional alcista`);
  }
  bullP5 = Math.min(16, bullP5);
  bullScore += bullP5;
  if (bullP5 >= 7) bullPillars++;

  // PILLAR 6: Candlestick Pattern + Relative Institutional Volume (max 10)
  let bullP6 = 0;
  const isBullCandle = lastCandle.close > lastCandle.open;
  if (smc.candlePattern?.direction === "BULLISH") {
    bullP6 += smc.candlePattern.strength === "HIGH" ? 7 : 5;
    bullReasons.push(`Patrón confirmado: ${smc.candlePattern.name}`);
  } else if (isBullCandle) {
    bullP6 += 3;
  }

  if (volumeRatio !== null && volumeRatio >= 1.25 && isBullCandle) {
    bullP6 += 4;
    bullReasons.push(`Volumen institucional ${volumeRatio.toFixed(2)}x superior al promedio`);
  }
  bullP6 = Math.min(10, bullP6);
  bullScore += bullP6;
  if (bullP6 >= 5) bullPillars++;

  // Bullish Hard Quality Penalties (Anti-Fakeout Filters)
  const bullCounterTrend =
    ema200 !== null && wma200 !== null && price < ema200 && price < wma200;
  if (bullCounterTrend && !hasBullReversalSmc) {
    bullScore = Math.max(0, bullScore - 16);
  }
  if (adx14 !== null && adx14 < 15 && !smc.liquiditySweep && !smc.inBullishFvg && !smc.inBullishIfvg) {
    bullScore = Math.max(0, bullScore - 10);
  }
  const bullOverextended = rsi14 !== null && rsi14 >= 68;

  // =========================================================
  // BEARISH CONFLUENCE SCORING (0 - 100 across 6 pillars)
  // =========================================================
  let bearScore = 0;
  let bearPillars = 0;
  const bearReasons: string[] = [];

  // PILLAR 1: Multi-EMA Trend Alignment (max 18)
  let bearP1 = 0;
  if (ema200 !== null && wma200 !== null) {
    if (price < ema200 && price < wma200 && (ema50 === null || (price <= ema50 * 1.008 && ema50 < ema200))) {
      bearP1 = 18;
      bearReasons.push("Tendencia bajista alineada: precio debajo de EMA 50, EMA 200 y WMA 200");
    } else if (price < ema200 && price < wma200) {
      bearP1 = 15;
      bearReasons.push("Tendencia estructural bajista: precio debajo de EMA 200 y WMA 200");
    } else if (price < ema200 || price < wma200) {
      bearP1 = 9;
      bearReasons.push(
        price < ema200
          ? "Precio presionado por debajo de EMA 200"
          : "Precio presionado por debajo de WMA 200",
      );
    } else if (ema50 !== null && price < ema50) {
      bearP1 = 6;
      bearReasons.push("Debilidad de corto plazo bajo EMA 50");
    }
  } else if (ema200 !== null && price < ema200) {
    bearP1 = 14;
    bearReasons.push("Precio debajo de EMA 200");
  } else if (ema50 !== null && price < ema50) {
    bearP1 = 10;
    bearReasons.push("Precio debajo de EMA 50");
  }
  bearScore += bearP1;
  if (bearP1 >= 9) bearPillars++;

  // PILLAR 2: SMC Structure — BOS / CHoCH + Liquidity Sweep (max 22)
  let bearP2 = 0;
  const hasBearReversalSmc =
    (smc.latestBreak?.direction === "BEARISH" && smc.latestBreak.kind === "CHOCH") ||
    smc.liquiditySweep?.direction === "BEARISH" ||
    Boolean(smc.inBearishIfvg);

  if (smc.latestBreak?.direction === "BEARISH") {
    const pts = smc.latestBreak.kind === "CHOCH" ? 15 : 14;
    bearP2 += pts;
    bearReasons.push(
      smc.latestBreak.kind === "CHOCH"
        ? `SMC CHoCH Bajista: cambio de estructura rompiendo ${roundPrice(smc.latestBreak.brokenLevel)}`
        : `SMC BOS Bajista: ruptura estructural confirmada bajo ${roundPrice(smc.latestBreak.brokenLevel)}`,
    );
  } else if (smc.marketStructure === "BEARISH") {
    bearP2 += 9;
    bearReasons.push("Estructura SMC bajista (máximos y mínimos decrecientes LH/LL)");
  }

  if (smc.liquiditySweep?.direction === "BEARISH") {
    bearP2 += 10;
    bearReasons.push(
      `Barrida de liquidez bajista (Stop Hunt sobre ${roundPrice(smc.liquiditySweep.sweptLevel)} con rechazo)`,
    );
  }
  bearP2 = Math.min(22, bearP2);
  bearScore += bearP2;
  if (bearP2 >= 9) bearPillars++;

  // PILLAR 3: SMC Imbalances — FVG & IFVG (max 18)
  let bearP3 = 0;
  if (smc.inBearishIfvg) {
    bearP3 += 18;
    bearReasons.push(
      `SMC IFVG Bajista confirmado (${roundPrice(smc.inBearishIfvg.low)} – ${roundPrice(smc.inBearishIfvg.high)} invertido en resistencia)`,
    );
  } else if (smc.inBearishFvg) {
    bearP3 += 16;
    bearReasons.push(
      `SMC FVG Bajista mitigado (${roundPrice(smc.inBearishFvg.low)} – ${roundPrice(smc.inBearishFvg.high)})`,
    );
  } else if (smc.activeBearishFvgs.length > 0) {
    const nearestFvg = smc.activeBearishFvgs[smc.activeBearishFvgs.length - 1];
    if (price < nearestFvg.low && nearestFvg.low - price <= atr14 * 1.6) {
      bearP3 += 9;
      bearReasons.push(
        `Presión bajista desde FVG reciente (${roundPrice(nearestFvg.low)} – ${roundPrice(nearestFvg.high)})`,
      );
    }
  }
  bearP3 = Math.min(18, bearP3);
  bearScore += bearP3;
  if (bearP3 >= 9) bearPillars++;

  // PILLAR 4: Volume Profile + Key Resistance Structure (max 16)
  let bearP4 = 0;
  if (nearestResistance) {
    const distToRes = (nearestResistance.price - price) / price;
    const atrDist = (nearestResistance.price - price) / Math.max(atr14, 1e-8);
    const wickRejectedRes =
      lastCandle.high >= nearestResistance.price * 0.994 && price < nearestResistance.price;

    if (wickRejectedRes) {
      bearP4 += 11;
      bearReasons.push(
        `Rechazo en resistencia clave (${roundPrice(nearestResistance.price)} · ${nearestResistance.touches} toques)`,
      );
    } else if (distToRes >= 0 && (distToRes <= 0.018 || atrDist <= 1.25)) {
      bearP4 += 8;
      bearReasons.push(`Precio bajo resistencia inmediata (${roundPrice(nearestResistance.price)})`);
    }
  }

  if (vp) {
    const tol = Math.max(price * 0.009, atr14 * 0.75);
    const rejectedVah = lastCandle.high >= vp.vah - tol && price <= vp.vah && price >= vp.vah - tol * 2.2;
    const rejectedPoc = lastCandle.high >= vp.poc - tol && price <= vp.poc && price >= vp.poc - tol * 2.0;
    const breakdownVal = prevCandle.close >= vp.val && price < vp.val;
    const valueAreaFail = prevCandle.close > vp.vah && price <= vp.vah;

    if (valueAreaFail || rejectedVah) {
      bearP4 += 10;
      bearReasons.push(`Volume Profile: rechazo vendedor en VAH (${roundPrice(vp.vah)})`);
    } else if (rejectedPoc) {
      bearP4 += 9;
      bearReasons.push(`Volume Profile: techo institucional en POC (${roundPrice(vp.poc)})`);
    } else if (breakdownVal) {
      bearP4 += 9;
      bearReasons.push(`Volume Profile: quiebre bajista bajo VAL (${roundPrice(vp.val)})`);
    } else if (price < vp.poc && vp.buyRatioAtPrice <= 0.47) {
      bearP4 += 6;
      bearReasons.push(`Volume Profile: distribución bajista bajo POC (${roundPrice(vp.poc)})`);
    }
  }
  bearP4 = Math.min(16, bearP4);
  bearScore += bearP4;
  if (bearP4 >= 8) bearPillars++;

  // PILLAR 5: Quantitative Momentum & Strength — RSI + MACD + ADX (max 16)
  let bearP5 = 0;
  if (rsi14 !== null && rsi14 > 32) {
    if (prevRsi14 !== null && prevRsi14 >= 64 && rsi14 < prevRsi14) {
      bearP5 += 8;
      bearReasons.push(`RSI(14) cayendo desde sobrecompra (${prevRsi14.toFixed(1)} → ${rsi14.toFixed(1)})`);
    } else if (rsi14 >= 66) {
      bearP5 += 6;
      bearReasons.push(`RSI(14) en sobrecompra (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && rsi14 <= 58 && rsi14 >= 36 && rsi14 < prevRsi14 - 0.5) {
      bearP5 += 6;
      bearReasons.push(`RSI(14) perdiendo momentum a la baja (${rsi14.toFixed(1)})`);
    }
  }

  if (macdHist !== null && prevMacdHist !== null) {
    const macdCrossDown = prevMacdHist >= 0 && macdHist < 0;
    const macdExpandingDown = macdHist < prevMacdHist && (macdHist < 0 || (macdLine !== null && macdSignal !== null && macdLine < macdSignal));
    const macdTurningDown = macdHist < prevMacdHist && prevMacdHist > 0;
    if (macdCrossDown) {
      bearP5 += 6;
      bearReasons.push("MACD (12,26,9): cruce bajista confirmado");
    } else if (macdExpandingDown) {
      bearP5 += 5;
      bearReasons.push("MACD: histograma bajista en expansión");
    } else if (macdTurningDown) {
      bearP5 += 3;
      bearReasons.push("MACD: pérdida de impulso alcista y giro bajista");
    }
  }

  if (adx14 !== null && adx14 >= 18 && plusDi !== null && minusDi !== null && minusDi > plusDi) {
    bearP5 += 4;
    bearReasons.push(`ADX(14) en ${adx14.toFixed(1)} confirmando fuerza direccional bajista`);
  }
  bearP5 = Math.min(16, bearP5);
  bearScore += bearP5;
  if (bearP5 >= 7) bearPillars++;

  // PILLAR 6: Candlestick Pattern + Relative Institutional Volume (max 10)
  let bearP6 = 0;
  const isBearCandle = lastCandle.close < lastCandle.open;
  if (smc.candlePattern?.direction === "BEARISH") {
    bearP6 += smc.candlePattern.strength === "HIGH" ? 7 : 5;
    bearReasons.push(`Patrón confirmado: ${smc.candlePattern.name}`);
  } else if (isBearCandle) {
    bearP6 += 3;
  }

  if (volumeRatio !== null && volumeRatio >= 1.25 && isBearCandle) {
    bearP6 += 4;
    bearReasons.push(`Volumen vendedor ${volumeRatio.toFixed(2)}x superior al promedio`);
  }
  bearP6 = Math.min(10, bearP6);
  bearScore += bearP6;
  if (bearP6 >= 5) bearPillars++;

  // Bearish Hard Quality Penalties
  const bearCounterTrend =
    ema200 !== null && wma200 !== null && price > ema200 && price > wma200;
  if (bearCounterTrend && !hasBearReversalSmc) {
    bearScore = Math.max(0, bearScore - 16);
  }
  if (adx14 !== null && adx14 < 15 && !smc.liquiditySweep && !smc.inBearishFvg && !smc.inBearishIfvg) {
    bearScore = Math.max(0, bearScore - 10);
  }
  const bearOverextended = rsi14 !== null && rsi14 <= 32;

  bullScore = Math.min(100, Math.round(bullScore));
  bearScore = Math.min(100, Math.round(bearScore));

  const direction: "BULLISH" | "BEARISH" =
    bullScore >= bearScore ? "BULLISH" : "BEARISH";
  const topScore = direction === "BULLISH" ? bullScore : bearScore;
  const matchedPillars = direction === "BULLISH" ? bullPillars : bearPillars;
  const scoreMargin = Math.abs(bullScore - bearScore);
  const reasons = direction === "BULLISH" ? bullReasons : bearReasons;
  const isOverextended = direction === "BULLISH" ? bullOverextended : bearOverextended;

  // =========================================================
  // STRUCTURE-PROTECTED STOP LOSS & HIGH-PROBABILITY TAKE PROFIT
  // Gives SL generous breathing room behind real swing/support (>= 1.9 ATR) to stop wick stop-outs,
  // and targets realistic R:R (1.5R default) capped before nearby liquidity for higher Win Rate.
  // =========================================================
  const minRisk = Math.max(price * 0.007, atr14 * 1.9);
  const maxRisk = Math.max(minRisk * 1.45, atr14 * 3.3);
  let stopLoss: number;
  let takeProfit: number;

  if (direction === "BULLISH") {
    const swingCandidate =
      smc.recentSwingLow !== null &&
      smc.recentSwingLow < price &&
      price - smc.recentSwingLow <= maxRisk
        ? smc.recentSwingLow
        : null;
    const supportCandidate =
      nearestSupport && price - nearestSupport.price <= maxRisk
        ? nearestSupport.price
        : null;
    const valCandidate =
      vp && price > vp.val && price - vp.val <= maxRisk ? vp.val : null;

    const structuralFloor = swingCandidate ?? supportCandidate ?? valCandidate;
    const proposedSl =
      structuralFloor !== null ? structuralFloor - atr14 * 0.45 : price - atr14 * 1.9;
    const rawRisk = Math.min(maxRisk, Math.max(price - proposedSl, minRisk));
    stopLoss = price - rawRisk;

    // Realistic TP: aim for defaultRiskReward (1.8R), or snap cleanly right before major liquidity ceiling (min 1.35R)
    let targetTp = price + rawRisk * defaultRiskReward;
    const liquidityCeilings = [
      nearestResistance?.price,
      smc.recentSwingHigh,
      vp?.vah,
    ].filter(
      (lvl): lvl is number =>
        typeof lvl === "number" &&
        lvl >= price + rawRisk * 1.35 &&
        lvl < targetTp,
    );
    if (liquidityCeilings.length > 0) {
      const closestCeiling = Math.min(...liquidityCeilings);
      targetTp = closestCeiling - atr14 * 0.15;
    }
    takeProfit = targetTp;
  } else {
    const swingCandidate =
      smc.recentSwingHigh !== null &&
      smc.recentSwingHigh > price &&
      smc.recentSwingHigh - price <= maxRisk
        ? smc.recentSwingHigh
        : null;
    const resCandidate =
      nearestResistance && nearestResistance.price - price <= maxRisk
        ? nearestResistance.price
        : null;
    const vahCandidate =
      vp && price < vp.vah && vp.vah - price <= maxRisk ? vp.vah : null;

    const structuralRoof = swingCandidate ?? resCandidate ?? vahCandidate;
    const proposedSl =
      structuralRoof !== null ? structuralRoof + atr14 * 0.45 : price + atr14 * 1.9;
    const rawRisk = Math.min(maxRisk, Math.max(proposedSl - price, minRisk));
    stopLoss = price + rawRisk;

    let targetTp = price - rawRisk * defaultRiskReward;
    const liquidityFloors = [
      nearestSupport?.price,
      smc.recentSwingLow,
      vp?.val,
    ].filter(
      (lvl): lvl is number =>
        typeof lvl === "number" &&
        lvl <= price - rawRisk * 1.35 &&
        lvl > targetTp,
    );
    if (liquidityFloors.length > 0) {
      const closestFloor = Math.max(...liquidityFloors);
      targetTp = closestFloor + atr14 * 0.15;
    }
    takeProfit = Math.max(price * 0.05, targetTp);
  }

  const risk = Math.abs(price - stopLoss);
  const reward = Math.abs(takeProfit - price);
  const rr = risk > 0 ? Number((reward / risk).toFixed(2)) : defaultRiskReward;

  const signalType: SignalType =
    direction === "BEARISH"
      ? market === "CRYPTO" || market === "STOCK_FUTURES"
        ? "SHORT"
        : "VENTA"
      : market === "CRYPTO" || market === "STOCK_FUTURES"
        ? "LONG"
        : "COMPRA";

  const lowAdxChop =
    adx14 !== null &&
    adx14 < 16 &&
    !smc.liquiditySweep &&
    !smc.inBullishIfvg &&
    !smc.inBearishIfvg;

  const triggered =
    topScore >= minScore &&
    scoreMargin >= minDirectionalMargin &&
    matchedPillars >= minPillars &&
    !isOverextended &&
    !lowAdxChop &&
    reasons.length >= 3;

  const best: EvaluatedSignalCandidate = {
    direction,
    signalType,
    score: topScore,
    triggered,
    entryPrice: roundPrice(price),
    stopLoss: roundPrice(stopLoss),
    takeProfit: roundPrice(takeProfit),
    riskRewardRatio: rr,
    reasons,
    candleTimestamp: lastCandle.time,
    snapshot: {
      rsi14,
      prevRsi14,
      ema50,
      ema200,
      wma200,
      atr14,
      macdHistogram: macdHist,
      adx14,
      volumeRatio,
      nearestSupport: nearestSupport?.price ?? null,
      nearestResistance: nearestResistance?.price ?? null,
      poc: vp?.poc ?? null,
      vah: vp?.vah ?? null,
      val: vp?.val ?? null,
      volumeProfilePosition: vp?.pricePosition ?? null,
      trendBias: analysis.latest.trendBias,
      marketStructure: smc.marketStructure,
      structureBreak: smc.latestBreak
        ? `${smc.latestBreak.kind}_${smc.latestBreak.direction}`
        : null,
      fvgActive: Boolean(direction === "BULLISH" ? smc.inBullishFvg : smc.inBearishFvg),
      ifvgActive: Boolean(direction === "BULLISH" ? smc.inBullishIfvg : smc.inBearishIfvg),
      liquiditySweep: smc.liquiditySweep?.direction === direction,
      candlePattern: smc.candlePattern?.name ?? null,
    },
  };

  return {
    timeframe,
    best,
    bullishScore: bullScore,
    bearishScore: bearScore,
    analysis,
  };
}
