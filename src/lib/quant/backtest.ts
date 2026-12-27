import { Candle, MarketType, SignalType, Timeframe } from "@/lib/types";
import { checkSignalInvalidation } from "./invalidation";
import { evaluateConfluenceSignal } from "./signals";

export interface BacktestOptions {
  initialCapital?: number;
  riskPerTradePct?: number; // % of current equity risked per trade if SL is hit (default 2%)
  minScore?: number;
  defaultRiskReward?: number;
  enableInvalidation?: boolean;
  /** Cap how many recent candles to simulate (default 2500 for deep statistical samples) */
  maxEvalBars?: number;
  /** Evaluate new entries every N bars when flat (1 = every bar; SL/TP always checked every bar) */
  entryStep?: number;
  /** Restrict simulation to bullish / long-only entries (e.g., Spot Equities & CEDEARs) */
  longOnly?: boolean;
}

export interface BacktestTrade {
  id: number;
  type: SignalType;
  direction: "BULLISH" | "BEARISH";
  score: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  outcome: "WON" | "LOST" | "INVALIDATED" | "OPEN_END";
  exitReason: string;
  pnlPercent: number;
  pnlUsd: number;
  equityAfter: number;
  reasons: string[];
}

export interface BacktestResult {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  barsTested: number;
  periodDays: number;
  fromTime: number;
  toTime: number;
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  totalReturnUsd: number;
  totalTrades: number;
  wins: number;
  losses: number;
  invalidated: number;
  winRate: number; // WON / (WON + LOST) or overall positive rate
  wilsonWinRate: number; // 90% CI Wilson Lower Bound (penalizes tiny trade counts)
  sampleQuality: "ALTA" | "MEDIA" | "BAJA";
  overallPositiveRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  avgWinPct: number;
  avgLossPct: number;
  bestTradePct: number;
  worstTradePct: number;
  equityCurve: Array<{ time: number; value: number }>;
  trades: BacktestTrade[];
}

/**
 * Walk-forward bar-by-bar backtester with ZERO look-ahead bias.
 * Evaluates our exact SMC confluence engine (`evaluateConfluenceSignal`) + optional
 * closed-candle invalidation (`checkSignalInvalidation`) across historical candles.
 */
export function runWalkForwardBacktest(
  candles: Candle[],
  symbol: string,
  market: MarketType,
  timeframe: Timeframe,
  options: BacktestOptions = {},
): BacktestResult {
  const {
    initialCapital = 1000,
    riskPerTradePct = 2.0,
    minScore = 76,
    defaultRiskReward = 1.8,
    enableInvalidation = true,
    maxEvalBars = 2500,
    entryStep = 1,
    longOnly = false,
  } = options;

  const WARMUP = Math.min(205, Math.max(60, Math.floor(candles.length * 0.2)));
  const startIdx = Math.max(WARMUP, candles.length - maxEvalBars);

  let equity = initialCapital;
  let peakEquity = initialCapital;
  let maxDrawdownPct = 0;

  const equityCurve: Array<{ time: number; value: number }> = [];
  const trades: BacktestTrade[] = [];

  interface OpenPos {
    id: number;
    type: SignalType;
    direction: "BULLISH" | "BEARISH";
    score: number;
    entryIndex: number;
    entryTime: number;
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    riskDollar: number;
    riskDist: number;
    reasons: string[];
    snapshot: {
      ema200?: number | null;
      wma200?: number | null;
      poc?: number | null;
      val?: number | null;
      vah?: number | null;
    };
  }

  let openPos: OpenPos | null = null;
  let tradeSeq = 1;

  if (candles.length > startIdx) {
    equityCurve.push({ time: candles[startIdx].time, value: Number(equity.toFixed(2)) });
  }

  const recordClose = (
    pos: OpenPos,
    exitPrice: number,
    exitTime: number,
    outcome: BacktestTrade["outcome"],
    exitReason: string,
  ) => {
    const isShort = pos.direction === "BEARISH";
    const priceDiff = isShort ? pos.entryPrice - exitPrice : exitPrice - pos.entryPrice;
    const pnlPercent = Number(((priceDiff / pos.entryPrice) * 100).toFixed(2));
    const rMultiple = pos.riskDist > 0 ? priceDiff / pos.riskDist : 0;
    const pnlUsd = Number((pos.riskDollar * rMultiple).toFixed(2));

    equity = Math.max(1, equity + pnlUsd);
    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    trades.push({
      id: pos.id,
      type: pos.type,
      direction: pos.direction,
      score: pos.score,
      entryTime: pos.entryTime,
      exitTime,
      entryPrice: pos.entryPrice,
      exitPrice: Number(exitPrice.toFixed(exitPrice >= 100 ? 2 : 4)),
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      outcome,
      exitReason,
      pnlPercent,
      pnlUsd,
      equityAfter: Number(equity.toFixed(2)),
      reasons: pos.reasons.slice(0, 3),
    });

    equityCurve.push({ time: exitTime, value: Number(equity.toFixed(2)) });
  };

  for (let i = startIdx; i < candles.length; i++) {
    const bar = candles[i];

    if (openPos) {
      const isShort = openPos.direction === "BEARISH";
      const hitSl = isShort ? bar.high >= openPos.stopLoss : bar.low <= openPos.stopLoss;
      const hitTp = isShort ? bar.low <= openPos.takeProfit : bar.high >= openPos.takeProfit;

      // Conservative rule: if both TP and SL are inside the same bar range, assume SL hit first
      if (hitSl) {
        recordClose(openPos, openPos.stopLoss, bar.time, "LOST", "Stop Loss alcanzado");
        openPos = null;
        continue;
      }
      if (hitTp) {
        recordClose(openPos, openPos.takeProfit, bar.time, "WON", "Take Profit alcanzado");
        openPos = null;
        continue;
      }

      // Optional closed-candle thesis invalidation (after at least 1 full candle)
      if (enableInvalidation && i > openPos.entryIndex) {
        const windowStart = Math.max(0, i - 240);
        const slice = candles.slice(windowStart, i + 1);
        const inv = checkSignalInvalidation(
          {
            type: openPos.type,
            timeframe,
            entryPrice: openPos.entryPrice,
            candleTimestampSec: openPos.entryTime,
            reasons: openPos.reasons,
            snapshot: openPos.snapshot,
          },
          slice,
          market,
          { useClosedCandle: false },
        );
        if (inv.invalidated && inv.reason) {
          recordClose(openPos, bar.close, bar.time, "INVALIDATED", inv.reason);
          openPos = null;
          continue;
        }
      }
    } else if (i < candles.length - 1 && (entryStep <= 1 || (i - startIdx) % entryStep === 0)) {
      // Evaluate entry strictly on closed candle `i` (ZERO look-ahead!)
      const windowStart = Math.max(0, i - 240);
      const slice = candles.slice(windowStart, i + 1);
      const ev = evaluateConfluenceSignal(slice, market, timeframe, {
        minScore,
        defaultRiskReward,
        useClosedCandle: false,
      });

      if (ev.best && ev.best.triggered && (!longOnly || ev.best.direction === "BULLISH")) {
        const riskDist = Math.abs(ev.best.entryPrice - ev.best.stopLoss);
        if (riskDist > 0) {
          openPos = {
            id: tradeSeq++,
            type: ev.best.signalType,
            direction: ev.best.direction,
            score: ev.best.score,
            entryIndex: i,
            entryTime: bar.time,
            entryPrice: ev.best.entryPrice,
            stopLoss: ev.best.stopLoss,
            takeProfit: ev.best.takeProfit,
            riskDollar: equity * (riskPerTradePct / 100),
            riskDist,
            reasons: ev.best.reasons,
            snapshot: {
              ema200: ev.best.snapshot.ema200,
              wma200: ev.best.snapshot.wma200,
              poc: ev.best.snapshot.poc,
              val: ev.best.snapshot.val,
              vah: ev.best.snapshot.vah,
            },
          };
        }
      }
    }

    // Add periodic equity points so the chart line is smooth even between trades
    if (i % 12 === 0 || i === candles.length - 1) {
      const lastPoint = equityCurve[equityCurve.length - 1];
      if (!lastPoint || lastPoint.time !== bar.time) {
        equityCurve.push({ time: bar.time, value: Number(equity.toFixed(2)) });
      }
    }
  }

  // Close any lingering position at the final bar close for transparent mark-to-market reporting
  if (openPos && candles.length > 0) {
    const finalBar = candles[candles.length - 1];
    recordClose(openPos, finalBar.close, finalBar.time, "OPEN_END", "Cierre al final de la ventana");
  }

  // Aggregate statistics
  const wins = trades.filter((t) => t.outcome === "WON").length;
  const losses = trades.filter((t) => t.outcome === "LOST").length;
  const invalidated = trades.filter((t) => t.outcome === "INVALIDATED").length;
  const resolvedTpSl = wins + losses;
  const positiveTrades = trades.filter((t) => t.pnlUsd > 0);
  const negativeTrades = trades.filter((t) => t.pnlUsd < 0);

  const grossProfit = positiveTrades.reduce((a, t) => a + t.pnlUsd, 0);
  const grossLoss = Math.abs(negativeTrades.reduce((a, t) => a + t.pnlUsd, 0));

  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : 0;

  const avgWinPct =
    positiveTrades.length > 0
      ? Number(
          (positiveTrades.reduce((a, t) => a + t.pnlPercent, 0) / positiveTrades.length).toFixed(2),
        )
      : 0;
  const avgLossPct =
    negativeTrades.length > 0
      ? Number(
          (negativeTrades.reduce((a, t) => a + t.pnlPercent, 0) / negativeTrades.length).toFixed(2),
        )
      : 0;

  const bestTradePct =
    trades.length > 0 ? Math.max(...trades.map((t) => t.pnlPercent)) : 0;
  const worstTradePct =
    trades.length > 0 ? Math.min(...trades.map((t) => t.pnlPercent)) : 0;

  const totalReturnUsd = Number((equity - initialCapital).toFixed(2));
  const totalReturnPct = Number((((equity - initialCapital) / initialCapital) * 100).toFixed(2));

  // Deduplicate ascending timestamps in equityCurve for Lightweight Charts
  const dedupCurveMap = new Map<number, number>();
  for (const pt of equityCurve) {
    dedupCurveMap.set(pt.time, pt.value);
  }
  const cleanCurve = Array.from(dedupCurveMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time, value }));

  const fromTime = candles[startIdx]?.time ?? candles[0]?.time ?? 0;
  const toTime = candles[candles.length - 1]?.time ?? 0;
  const periodDays =
    toTime > fromTime ? Math.max(1, Math.round((toTime - fromTime) / 86_400)) : 0;

  const closedTrades = trades.filter((t) => t.outcome !== "OPEN_END");
  const closedPositive = closedTrades.filter((t) => t.pnlUsd > 0).length;

  // Honest Win Rate:
  // - Pure TP/SL mode (no early invalidations): WON / (WON + LOST)
  // - Invalidation mode: ALL profitable closed trades / ALL closed trades (never hides invalidated losers)
  const usePureTpSl = !enableInvalidation && resolvedTpSl > 0;
  const sampleWins = usePureTpSl ? wins : closedPositive;
  const sampleN = usePureTpSl ? resolvedTpSl : closedTrades.length;
  const rawWinRate = sampleN > 0 ? (sampleWins / sampleN) * 100 : 0;

  // Wilson Score Lower Bound (90% CI, z = 1.64485): rewards high win rate backed by large sample sizes
  let wilsonWinRate = 0;
  if (sampleN > 0) {
    const z = 1.64485;
    const z2 = z * z;
    const p = sampleWins / sampleN;
    const denom = 1 + z2 / sampleN;
    const center = p + z2 / (2 * sampleN);
    const margin = z * Math.sqrt((p * (1 - p)) / sampleN + z2 / (4 * sampleN * sampleN));
    wilsonWinRate = Math.max(0, Math.min(100, ((center - margin) / denom) * 100));
  }

  const sampleQuality: BacktestResult["sampleQuality"] =
    sampleN >= 25 ? "ALTA" : sampleN >= 15 ? "MEDIA" : "BAJA";

  return {
    symbol,
    market,
    timeframe,
    barsTested: Math.max(0, candles.length - startIdx),
    periodDays,
    fromTime,
    toTime,
    initialCapital,
    finalEquity: Number(equity.toFixed(2)),
    totalReturnPct,
    totalReturnUsd,
    totalTrades: trades.length,
    wins,
    losses,
    invalidated,
    winRate: Number(rawWinRate.toFixed(1)),
    wilsonWinRate: Number(wilsonWinRate.toFixed(1)),
    sampleQuality,
    overallPositiveRate:
      trades.length > 0
        ? Number(((positiveTrades.length / trades.length) * 100).toFixed(1))
        : 0,
    profitFactor,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    avgWinPct,
    avgLossPct,
    bestTradePct,
    worstTradePct,
    equityCurve: cleanCurve,
    trades: trades.reverse(),
  };
}
