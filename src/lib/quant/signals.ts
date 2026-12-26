import { Candle, MarketType, SignalType, Timeframe } from "@/lib/types";
import { computeTechnicalAnalysis, TechnicalAnalysisResult } from "./index";

export interface ConfluenceOptions {
  minScore?: number;
  defaultRiskReward?: number;
  /** Minimum gap between bullish and bearish scores to avoid whipsaws on choppy bars */
  minDirectionalMargin?: number;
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
    ema200: number | null;
    wma200: number | null;
    atr14: number | null;
    nearestSupport: number | null;
    nearestResistance: number | null;
    poc: number | null;
    vah: number | null;
    val: number | null;
    volumeProfilePosition: "ABOVE_VAH" | "IN_VALUE_AREA" | "BELOW_VAL" | null;
    trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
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

export function evaluateConfluenceSignal(
  candles: Candle[],
  market: MarketType,
  timeframe: Timeframe,
  options: ConfluenceOptions = {},
): ConfluenceEvaluation {
  const {
    minScore = 65,
    defaultRiskReward = 2.0,
    minDirectionalMargin = 18,
    useClosedCandle = true,
  } = options;

  // Evaluate indicators on closed candles (excluding the currently forming candle) to prevent repaint whipsaws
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

  const ema200 = analysis.latest.ema200;
  const wma200 = analysis.latest.wma200;
  const atr14 = analysis.latest.atr14 ?? price * 0.012;
  const rsi14 = analysis.latest.rsi14;
  const prevRsi14 =
    analysis.rsi14.length >= 2
      ? analysis.rsi14[analysis.rsi14.length - 2].value
      : null;

  const nearestSupport = analysis.latest.nearestSupport;
  const nearestResistance = analysis.latest.nearestResistance;
  const vp = analysis.volumeProfile;

  // =========================================================
  // BULLISH CONFLUENCE SCORING (0 - 100 across 5 pillars)
  // =========================================================
  let bullScore = 0;
  const bullReasons: string[] = [];

  // 1. Structural Trend EMA200 / WMA200 (max 20)
  if (ema200 !== null && wma200 !== null) {
    if (price > ema200 && price > wma200) {
      bullScore += 20;
      bullReasons.push("Tendencia alcista: precio sobre EMA 200 y WMA 200");
    } else if (price > ema200 || price > wma200) {
      bullScore += 12;
      bullReasons.push(
        price > ema200
          ? "Precio sostenido por encima de EMA 200"
          : "Precio sostenido por encima de WMA 200",
      );
    } else if (lastCandle.low <= ema200 && price >= ema200 * 0.994) {
      bullScore += 9;
      bullReasons.push("Precio testeando recuperación de EMA 200");
    }
  } else if (ema200 !== null && price > ema200) {
    bullScore += 16;
    bullReasons.push("Precio por encima de EMA 200");
  }

  // 2. Support & Resistance Structure (max 25)
  if (nearestSupport) {
    const distToSupport = (price - nearestSupport.price) / price;
    const atrDist = (price - nearestSupport.price) / Math.max(atr14, 1e-8);
    const wickTouchedSupport =
      lastCandle.low <= nearestSupport.price * 1.005 &&
      price > nearestSupport.price;

    if (wickTouchedSupport) {
      bullScore += 25;
      bullReasons.push(
        `Rebote confirmado en soporte clave (${roundPrice(nearestSupport.price)} · ${nearestSupport.touches} toques)`,
      );
    } else if (distToSupport >= 0 && (distToSupport <= 0.018 || atrDist <= 1.2)) {
      bullScore += 18;
      bullReasons.push(
        `Zona de soporte cercano (${roundPrice(nearestSupport.price)} · dist ${(distToSupport * 100).toFixed(2)}%)`,
      );
    } else if (distToSupport > 0.018 && distToSupport <= 0.032) {
      bullScore += 8;
      bullReasons.push(`Estructura apoyada sobre soporte en ${roundPrice(nearestSupport.price)}`);
    }
  }

  // 3. Volume Profile Institucional (POC / VAH / VAL / HVN) (max 25)
  if (vp) {
    const tol = Math.max(price * 0.009, atr14 * 0.75);
    const bouncedVal = lastCandle.low <= vp.val + tol && price >= vp.val && price <= vp.val + tol * 2.2;
    const bouncedPoc = lastCandle.low <= vp.poc + tol && price >= vp.poc && price <= vp.poc + tol * 2.0;
    const breakoutVah = prevCandle.close <= vp.vah && price > vp.vah;
    const valueAreaReentry = prevCandle.close < vp.val && price >= vp.val;

    if (valueAreaReentry) {
      bullScore += 25;
      bullReasons.push(
        `Volume Profile: reingreso alcista al Value Area sobre VAL (${roundPrice(vp.val)}) con objetivo POC (${roundPrice(vp.poc)})`,
      );
    } else if (bouncedVal) {
      bullScore += 24;
      bullReasons.push(
        `Volume Profile: rebote comprador en Value Area Low (VAL ${roundPrice(vp.val)})`,
      );
    } else if (bouncedPoc) {
      bullScore += 22;
      bullReasons.push(
        `Volume Profile: soporte institucional en Point of Control (POC ${roundPrice(vp.poc)})`,
      );
    } else if (breakoutVah) {
      bullScore += 22;
      bullReasons.push(
        `Volume Profile: ruptura alcista por encima de VAH (${roundPrice(vp.vah)})`,
      );
    } else if (price > vp.poc && vp.buyRatioAtPrice >= 0.54) {
      bullScore += 14;
      bullReasons.push(
        `Volume Profile: aceptación alcista sobre POC (${roundPrice(vp.poc)}) con presión compradora (${Math.round(vp.buyRatioAtPrice * 100)}%)`,
      );
    } else if (vp.nearestHvn && price >= vp.nearestHvn && price - vp.nearestHvn <= tol * 1.4) {
      bullScore += 12;
      bullReasons.push(`Volume Profile: apoyo en nodo de alto volumen HVN (${roundPrice(vp.nearestHvn)})`);
    }
  }

  // 4. RSI(14) Momentum (max 20)
  if (rsi14 !== null) {
    if (prevRsi14 !== null && prevRsi14 <= 34 && rsi14 > prevRsi14) {
      bullScore += 20;
      bullReasons.push(
        `RSI(14) saliendo de sobreventa (${prevRsi14.toFixed(1)} → ${rsi14.toFixed(1)})`,
      );
    } else if (rsi14 <= 32) {
      bullScore += 17;
      bullReasons.push(`RSI(14) en zona de sobreventa (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && rsi14 > 32 && rsi14 <= 54 && rsi14 > prevRsi14 + 0.8) {
      bullScore += 13;
      bullReasons.push(`RSI(14) girando al alza en zona de impulso (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && prevRsi14 < 50 && rsi14 >= 50) {
      bullScore += 12;
      bullReasons.push(`RSI(14) cruzó nivel 50 al alza (${rsi14.toFixed(1)})`);
    }
  }

  // 5. Price Action Confirmation (max 10)
  const body = Math.abs(lastCandle.close - lastCandle.open);
  const lowerWick = Math.min(lastCandle.open, lastCandle.close) - lastCandle.low;
  const upperWick = lastCandle.high - Math.max(lastCandle.open, lastCandle.close);
  const isBullCandle = lastCandle.close > lastCandle.open;
  const isBullEngulfing =
    isBullCandle &&
    prevCandle.close < prevCandle.open &&
    lastCandle.close > prevCandle.open &&
    lastCandle.open <= prevCandle.close;

  if (isBullEngulfing) {
    bullScore += 10;
    bullReasons.push("Vela envolvente alcista confirmada");
  } else {
    if (isBullCandle) {
      bullScore += 5;
      bullReasons.push("Cierre de vela alcista");
    }
    if (lowerWick > body * 0.7 && lowerWick > atr14 * 0.25) {
      bullScore += 5;
      bullReasons.push("Mecha inferior de absorción compradora");
    }
  }

  // =========================================================
  // BEARISH CONFLUENCE SCORING (0 - 100 across 5 pillars)
  // =========================================================
  let bearScore = 0;
  const bearReasons: string[] = [];

  // 1. Structural Trend EMA200 / WMA200 (max 20)
  if (ema200 !== null && wma200 !== null) {
    if (price < ema200 && price < wma200) {
      bearScore += 20;
      bearReasons.push("Tendencia bajista: precio debajo de EMA 200 y WMA 200");
    } else if (price < ema200 || price < wma200) {
      bearScore += 12;
      bearReasons.push(
        price < ema200
          ? "Precio presionado por debajo de EMA 200"
          : "Precio presionado por debajo de WMA 200",
      );
    } else if (lastCandle.high >= ema200 && price <= ema200 * 1.006) {
      bearScore += 9;
      bearReasons.push("Rechazo en zona de EMA 200");
    }
  } else if (ema200 !== null && price < ema200) {
    bearScore += 16;
    bearReasons.push("Precio debajo de EMA 200");
  }

  // 2. Resistance Rejection (max 25)
  if (nearestResistance) {
    const distToRes = (nearestResistance.price - price) / price;
    const atrDist = (nearestResistance.price - price) / Math.max(atr14, 1e-8);
    const wickRejectedRes =
      lastCandle.high >= nearestResistance.price * 0.995 &&
      price < nearestResistance.price;

    if (wickRejectedRes) {
      bearScore += 25;
      bearReasons.push(
        `Rechazo en resistencia clave (${roundPrice(nearestResistance.price)} · ${nearestResistance.touches} toques)`,
      );
    } else if (distToRes >= 0 && (distToRes <= 0.018 || atrDist <= 1.2)) {
      bearScore += 18;
      bearReasons.push(
        `Precio bajo resistencia inmediata (${roundPrice(nearestResistance.price)} · dist ${(distToRes * 100).toFixed(2)}%)`,
      );
    } else if (distToRes > 0.018 && distToRes <= 0.032) {
      bearScore += 8;
      bearReasons.push(`Techo de resistencia en ${roundPrice(nearestResistance.price)}`);
    }
  }

  // 3. Volume Profile Institucional (max 25)
  if (vp) {
    const tol = Math.max(price * 0.009, atr14 * 0.75);
    const rejectedVah = lastCandle.high >= vp.vah - tol && price <= vp.vah && price >= vp.vah - tol * 2.2;
    const rejectedPoc = lastCandle.high >= vp.poc - tol && price <= vp.poc && price >= vp.poc - tol * 2.0;
    const breakdownVal = prevCandle.close >= vp.val && price < vp.val;
    const valueAreaFail = prevCandle.close > vp.vah && price <= vp.vah;

    if (valueAreaFail) {
      bearScore += 25;
      bearReasons.push(
        `Volume Profile: rechazo y reingreso bajista bajo VAH (${roundPrice(vp.vah)}) hacia POC (${roundPrice(vp.poc)})`,
      );
    } else if (rejectedVah) {
      bearScore += 24;
      bearReasons.push(
        `Volume Profile: rechazo vendedor en Value Area High (VAH ${roundPrice(vp.vah)})`,
      );
    } else if (rejectedPoc) {
      bearScore += 22;
      bearReasons.push(
        `Volume Profile: techo institucional en Point of Control (POC ${roundPrice(vp.poc)})`,
      );
    } else if (breakdownVal) {
      bearScore += 22;
      bearReasons.push(
        `Volume Profile: quiebre bajista por debajo de VAL (${roundPrice(vp.val)})`,
      );
    } else if (price < vp.poc && vp.buyRatioAtPrice <= 0.46) {
      bearScore += 14;
      bearReasons.push(
        `Volume Profile: distribución bajista bajo POC (${roundPrice(vp.poc)}) con presión vendedora (${Math.round((1 - vp.buyRatioAtPrice) * 100)}%)`,
      );
    } else if (vp.nearestHvn && price <= vp.nearestHvn && vp.nearestHvn - price <= tol * 1.4) {
      bearScore += 12;
      bearReasons.push(`Volume Profile: techo en nodo de alto volumen HVN (${roundPrice(vp.nearestHvn)})`);
    }
  }

  // 4. RSI(14) Momentum (max 20)
  if (rsi14 !== null) {
    if (prevRsi14 !== null && prevRsi14 >= 66 && rsi14 < prevRsi14) {
      bearScore += 20;
      bearReasons.push(
        `RSI(14) cayendo desde sobrecompra (${prevRsi14.toFixed(1)} → ${rsi14.toFixed(1)})`,
      );
    } else if (rsi14 >= 68) {
      bearScore += 17;
      bearReasons.push(`RSI(14) en zona de sobrecompra (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && rsi14 < 68 && rsi14 >= 46 && rsi14 < prevRsi14 - 0.8) {
      bearScore += 13;
      bearReasons.push(`RSI(14) perdiendo momentum a la baja (${rsi14.toFixed(1)})`);
    } else if (prevRsi14 !== null && prevRsi14 > 50 && rsi14 <= 50) {
      bearScore += 12;
      bearReasons.push(`RSI(14) perforó nivel 50 a la baja (${rsi14.toFixed(1)})`);
    }
  }

  // 5. Price Action Confirmation (max 10)
  const isBearCandle = lastCandle.close < lastCandle.open;
  const isBearEngulfing =
    isBearCandle &&
    prevCandle.close > prevCandle.open &&
    lastCandle.close < prevCandle.open &&
    lastCandle.open >= prevCandle.close;

  if (isBearEngulfing) {
    bearScore += 10;
    bearReasons.push("Vela envolvente bajista confirmada");
  } else {
    if (isBearCandle) {
      bearScore += 5;
      bearReasons.push("Cierre de vela bajista");
    }
    if (upperWick > body * 0.7 && upperWick > atr14 * 0.25) {
      bearScore += 5;
      bearReasons.push("Mecha superior de rechazo vendedor");
    }
  }

  bullScore = Math.min(100, bullScore);
  bearScore = Math.min(100, bearScore);

  const direction: "BULLISH" | "BEARISH" =
    bullScore >= bearScore ? "BULLISH" : "BEARISH";
  const topScore = direction === "BULLISH" ? bullScore : bearScore;
  const scoreMargin = Math.abs(bullScore - bearScore);
  const reasons = direction === "BULLISH" ? bullReasons : bearReasons;

  // Risk-managed Stop Loss & Take Profit calculation (enhanced with Volume Profile VAH/VAL)
  const minRisk = price * 0.0045;
  let stopLoss: number;
  let takeProfit: number;

  if (direction === "BULLISH") {
    const structuralFloor =
      nearestSupport && price - nearestSupport.price <= atr14 * 2.6
        ? nearestSupport.price
        : vp && price > vp.val && price - vp.val <= atr14 * 2.4
          ? vp.val
          : null;

    const supportSl =
      structuralFloor !== null ? structuralFloor - atr14 * 0.35 : price - atr14 * 1.5;
    const rawRisk = Math.max(price - supportSl, minRisk);
    stopLoss = price - rawRisk;

    let targetTp = price + rawRisk * defaultRiskReward;
    const ceiling =
      nearestResistance && nearestResistance.price > price + rawRisk * 1.5
        ? nearestResistance.price
        : vp && vp.vah > price + rawRisk * 1.5
          ? vp.vah
          : null;

    if (ceiling !== null && ceiling < targetTp) {
      targetTp = ceiling - atr14 * 0.15;
    }
    takeProfit = targetTp;
  } else {
    const structuralRoof =
      nearestResistance && nearestResistance.price - price <= atr14 * 2.6
        ? nearestResistance.price
        : vp && price < vp.vah && vp.vah - price <= atr14 * 2.4
          ? vp.vah
          : null;

    const resSl =
      structuralRoof !== null ? structuralRoof + atr14 * 0.35 : price + atr14 * 1.5;
    const rawRisk = Math.max(resSl - price, minRisk);
    stopLoss = price + rawRisk;

    let targetTp = price - rawRisk * defaultRiskReward;
    const floor =
      nearestSupport && nearestSupport.price < price - rawRisk * 1.5
        ? nearestSupport.price
        : vp && vp.val < price - rawRisk * 1.5
          ? vp.val
          : null;

    if (floor !== null && floor > targetTp) {
      targetTp = floor + atr14 * 0.15;
    }
    takeProfit = Math.max(price * 0.05, targetTp);
  }

  const risk = Math.abs(price - stopLoss);
  const reward = Math.abs(takeProfit - price);
  const rr = risk > 0 ? Number((reward / risk).toFixed(2)) : defaultRiskReward;

  const signalType: SignalType =
    direction === "BEARISH"
      ? "SHORT"
      : market === "CRYPTO"
        ? "LONG"
        : "COMPRA";

  const best: EvaluatedSignalCandidate = {
    direction,
    signalType,
    score: topScore,
    // Require clear directional dominance (margin >= 18) so choppy bars never trigger conflicting signals
    triggered: topScore >= minScore && scoreMargin >= minDirectionalMargin && reasons.length >= 2,
    entryPrice: roundPrice(price),
    stopLoss: roundPrice(stopLoss),
    takeProfit: roundPrice(takeProfit),
    riskRewardRatio: rr,
    reasons,
    candleTimestamp: lastCandle.time,
    snapshot: {
      rsi14,
      prevRsi14,
      ema200,
      wma200,
      atr14,
      nearestSupport: nearestSupport?.price ?? null,
      nearestResistance: nearestResistance?.price ?? null,
      poc: vp?.poc ?? null,
      vah: vp?.vah ?? null,
      val: vp?.val ?? null,
      volumeProfilePosition: vp?.pricePosition ?? null,
      trendBias: analysis.latest.trendBias,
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
