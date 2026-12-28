import { fetchBinanceDeepCandles } from "@/lib/market/binance";
import { TtlCache } from "@/lib/market/cache";
import { fetchYahooDeepCandles } from "@/lib/market/yahoo";
import { MarketType, Timeframe } from "@/lib/types";
import { runWalkForwardBacktest } from "./backtest";

export interface HistoricalEdgeStats {
  symbol: string;
  timeframe: Timeframe;
  winRate: number;
  wilsonWinRate: number;
  totalReturnPct: number;
  profitFactor: number;
  totalTrades: number;
  wins: number;
  losses: number;
  periodDays: number;
  grade: "A+" | "A" | "B" | "C" | "POOR";
  passesQualityGate: boolean;
}

const edgeCache = new TtlCache<HistoricalEdgeStats>("historical-edge-stats", 45 * 60_000);

/**
 * Evaluates a symbol + timeframe's real historical walk-forward Win Rate & Return
 * over deep historical candles (up to 2y / 2,400 bars) with a 45-minute cache.
 * Used BOTH to block losing asset/timeframe combos AND to attach real performance
 * stats to every emitted signal (e.g. "IREN-PERP 15m: 60% WR · +80% retorno").
 */
export async function getHistoricalEdgeForPair(
  symbol: string,
  market: MarketType,
  baseSymbol: string | null,
  timeframe: Timeframe,
  options: {
    defaultRiskReward?: number;
    minScore?: number;
  } = {},
): Promise<HistoricalEdgeStats | null> {
  const { defaultRiskReward = 1.5, minScore = 74 } = options;
  const evalTf: Timeframe =
    timeframe === "1m" || timeframe === "5m" ? "15m" : timeframe;
  const cleanSym = symbol.trim().toUpperCase();
  const cacheKey = `edge:v1:${cleanSym}:${evalTf}:${defaultRiskReward}`;

  const cached = edgeCache.get(cacheKey);
  if (cached) return cached;

  try {
    const candles =
      market === "CRYPTO"
        ? await fetchBinanceDeepCandles(
            cleanSym,
            evalTf,
            evalTf === "15m" ? 2600 : evalTf === "1h" ? 2400 : 1600,
          )
        : await fetchYahooDeepCandles(
            (baseSymbol || cleanSym.replace(/(-PERP|\.CEDEAR)$/i, "")).toUpperCase(),
            evalTf,
          );

    if (!candles || candles.length < 220) return null;

    const bt = runWalkForwardBacktest(candles, cleanSym, market, evalTf, {
      initialCapital: 1000,
      riskPerTradePct: 2,
      minScore,
      defaultRiskReward,
      enableInvalidation: false, // Pure TP/SL honesty
      maxEvalBars: 2200,
      entryStep: 1,
    });

    const resolved = bt.wins + bt.losses;

    let grade: HistoricalEdgeStats["grade"] = "C";
    let passesQualityGate = true;

    if (resolved >= 6) {
      if (bt.winRate >= 60 && bt.totalReturnPct >= 25 && bt.profitFactor >= 1.7) {
        grade = "A+";
      } else if (bt.winRate >= 52 && bt.totalReturnPct >= 10 && bt.profitFactor >= 1.35) {
        grade = "A";
      } else if (bt.winRate >= 46 && bt.totalReturnPct > 0 && bt.profitFactor >= 1.1) {
        grade = "B";
      } else {
        grade = "POOR";
        passesQualityGate = false;
      }
    } else if (resolved >= 3) {
      if (bt.winRate < 40 || bt.totalReturnPct < -3) {
        grade = "POOR";
        passesQualityGate = false;
      } else if (bt.winRate >= 60 && bt.totalReturnPct > 0) {
        grade = "B";
      }
    }

    const stats: HistoricalEdgeStats = {
      symbol: cleanSym,
      timeframe: evalTf,
      winRate: bt.winRate,
      wilsonWinRate: bt.wilsonWinRate,
      totalReturnPct: bt.totalReturnPct,
      profitFactor: bt.profitFactor,
      totalTrades: resolved,
      wins: bt.wins,
      losses: bt.losses,
      periodDays: bt.periodDays,
      grade,
      passesQualityGate,
    };

    edgeCache.set(cacheKey, stats, 45 * 60_000);
    return stats;
  } catch {
    return null;
  }
}
