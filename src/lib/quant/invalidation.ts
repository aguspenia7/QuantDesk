import { Candle, MarketType, Timeframe } from "@/lib/types";
import { computeTechnicalAnalysis } from "./index";
import { evaluateConfluenceSignal } from "./signals";

export interface SignalInvalidationInput {
  type: "COMPRA" | "VENTA" | "LONG" | "SHORT";
  timeframe: Timeframe;
  entryPrice: number;
  candleTimestampSec: number;
  reasons: string[];
  snapshot: {
    ema200?: number | null;
    wma200?: number | null;
    poc?: number | null;
    val?: number | null;
    vah?: number | null;
  };
}

export interface SignalInvalidationResult {
  invalidated: boolean;
  reason: string | null;
  closePrice: number | null;
  closedCandleTime: number | null;
}

function fmtLvl(v: number): string {
  if (v >= 100) return v.toFixed(2);
  if (v >= 1) return v.toFixed(4);
  return v.toFixed(5);
}

/**
 * Evaluates whether subsequent CLOSED candles have contradicted the original thesis
 * of an ACTIVE signal (e.g. signal fired above EMA 200 and a later candle closed below EMA 200,
 * or opposite BOS/CHoCH occurred, or confluence flipped strongly to the opposite side).
 *
 * Always evaluates strictly on CLOSED candles (excluding the live forming bar) to avoid wick noise.
 */
export function checkSignalInvalidation(
  signal: SignalInvalidationInput,
  candles: Candle[],
  market: MarketType,
  options: { useClosedCandle?: boolean } = {},
): SignalInvalidationResult {
  const { useClosedCandle = true } = options;
  const none: SignalInvalidationResult = {
    invalidated: false,
    reason: null,
    closePrice: null,
    closedCandleTime: null,
  };

  if (candles.length < 35) return none;
  const evalCandles = useClosedCandle ? candles.slice(0, -1) : candles;
  const lastClosed = evalCandles[evalCandles.length - 1];

  // Must wait for at least ONE new closed candle AFTER the candle that triggered the signal
  if (!lastClosed || lastClosed.time <= signal.candleTimestampSec) {
    return none;
  }

  const analysis = computeTechnicalAnalysis(evalCandles);
  const close = lastClosed.close;
  const isShort = signal.type === "SHORT" || signal.type === "VENTA";
  const reasonsJoined = signal.reasons.join(" ").toUpperCase();

  const ema200 = analysis.latest.ema200;
  const wma200 = analysis.latest.wma200;
  const smc = analysis.smc;
  const vp = analysis.volumeProfile;

  // 1. EMA 200 / WMA 200 Thesis Contradiction (e.g. entered LONG above EMA200, later candle CLOSED below EMA200)
  const hadEma200Thesis =
    reasonsJoined.includes("EMA 200") ||
    (typeof signal.snapshot.ema200 === "number" &&
      (isShort
        ? signal.entryPrice < signal.snapshot.ema200
        : signal.entryPrice > signal.snapshot.ema200));

  const hadWma200Thesis =
    reasonsJoined.includes("WMA 200") ||
    (typeof signal.snapshot.wma200 === "number" &&
      (isShort
        ? signal.entryPrice < signal.snapshot.wma200
        : signal.entryPrice > signal.snapshot.wma200));

  if (!isShort) {
    if (hadEma200Thesis && ema200 !== null && close < ema200 * 0.999) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró debajo de EMA 200 (${fmtLvl(ema200)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
    if (hadWma200Thesis && wma200 !== null && close < wma200 * 0.999) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró debajo de WMA 200 (${fmtLvl(wma200)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
  } else {
    if (hadEma200Thesis && ema200 !== null && close > ema200 * 1.001) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró encima de EMA 200 (${fmtLvl(ema200)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
    if (hadWma200Thesis && wma200 !== null && close > wma200 * 1.001) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró encima de WMA 200 (${fmtLvl(wma200)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
  }

  // 2. Opposite SMC Structure Break (BOS / CHoCH) on a candle strictly AFTER the signal
  if (smc.latestBreak && smc.latestBreak.breakTime > signal.candleTimestampSec) {
    if (!isShort && smc.latestBreak.direction === "BEARISH") {
      return {
        invalidated: true,
        reason: `Invalidada: quiebre estructural bajista (${smc.latestBreak.kind}) en cierre de vela ${signal.timeframe}`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
    if (isShort && smc.latestBreak.direction === "BULLISH") {
      return {
        invalidated: true,
        reason: `Invalidada: quiebre estructural alcista (${smc.latestBreak.kind}) en cierre de vela ${signal.timeframe}`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
  }

  // 3. Volume Profile Boundary Invalidation (if signal relied on VAL support or VAH resistance)
  if (vp) {
    if (!isShort && reasonsJoined.includes("VAL") && close < vp.val * 0.996) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró por debajo del soporte VAL (${fmtLvl(vp.val)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
    if (isShort && reasonsJoined.includes("VAH") && close > vp.vah * 1.004) {
      return {
        invalidated: true,
        reason: `Invalidada: vela de ${signal.timeframe} cerró por encima del techo VAH (${fmtLvl(vp.vah)})`,
        closePrice: close,
        closedCandleTime: lastClosed.time,
      };
    }
  }

  // 4. Full Confluence Reversal to Opposite Direction
  const reEval = evaluateConfluenceSignal(evalCandles, market, signal.timeframe, {
    useClosedCandle: false,
  });
  const oppositeScore = isShort ? reEval.bullishScore : reEval.bearishScore;
  const originalSideScore = isShort ? reEval.bearishScore : reEval.bullishScore;
  if (oppositeScore >= 74 && oppositeScore - originalSideScore >= 20) {
    return {
      invalidated: true,
      reason: `Invalidada: las velas posteriores de ${signal.timeframe} invirtieron la confluencia (${oppositeScore}/100 en dirección contraria)`,
      closePrice: close,
      closedCandleTime: lastClosed.time,
    };
  }

  return none;
}
