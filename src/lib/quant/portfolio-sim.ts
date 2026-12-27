import { calculateCedearPriceArs } from "@/lib/market/cedears";
import { Candle, MarketType } from "@/lib/types";
import { evaluateEquityInvestment } from "./equity-investment";

export type PortfolioMode = "USD_STOCKS" | "CEDEARS_ARS" | "USD_GLOBAL";
export type PortfolioPeriodKey = "30d" | "60d" | "90d" | "180d" | "365d";

export interface OpportunityAssetInput {
  symbol: string;
  displayName: string;
  market: MarketType;
  cedearRatio?: number | null;
  dailyCandles: Candle[];
}

export interface DetectedMacroOpportunity {
  symbol: string;
  displayName: string;
  market: MarketType;
  cedearRatio: number | null;
  time: number; // Unix seconds (candle close date)
  buyPriceUsd: number;
  score: number;
  tier: "GRAN OPORTUNIDAD" | "OPORTUNIDAD";
  valuationLabel: string;
  drawdownFrom52wPct: number;
  range52wPercentile: number;
  thesis: string;
  reasons: string[];
}

export interface PortfolioHeldLot {
  id: number;
  symbol: string;
  displayName: string;
  market: MarketType;
  tier: "GRAN OPORTUNIDAD" | "OPORTUNIDAD";
  score: number;
  valuationLabel: string;
  buyTime: number;
  buyPriceDisplay: number;
  currentPriceDisplay: number;
  investedAmount: number;
  currentValue: number;
  pnlAmount: number;
  pnlPct: number;
  status: "MANTENIENDO" | "TOMA PARCIAL";
  drawdownAtBuyPct: number;
  thesis: string;
  reasons: string[];
}

export interface AssetPortfolioSummary {
  symbol: string;
  displayName: string;
  buys: number;
  avgBuyPriceDisplay: number;
  currentPriceDisplay: number;
  investedAmount: number;
  currentValue: number;
  pnlAmount: number;
  pnlPct: number;
  weightPct: number;
}

export interface PortfolioPeriodSummary {
  key: PortfolioPeriodKey;
  label: string;
  days: number;
  currency: "USD" | "ARS";
  initialCapital: number;
  finalValue: number;
  investedCapital: number;
  cashRemaining: number;
  investedPct: number;
  netProfit: number;
  netReturnPct: number;
  roiOnInvestedPct: number;
  grossGains: number;
  grossLosses: number;
  feesPaid: number;
  opportunitiesCaptured: number;
  opportunitiesSkippedNoCash: number;
  winners: number;
  losers: number;
  winRate: number;
  maxDrawdownPct: number;
  bestPick: { symbol: string; pnlPct: number } | null;
  worstPick: { symbol: string; pnlPct: number } | null;
  equityCurve: Array<{ time: number; value: number }>;
  assetBreakdown: AssetPortfolioSummary[];
  lots: PortfolioHeldLot[];
}

export interface OpportunityPortfolioOptions {
  mode: PortfolioMode;
  initialCapital: number;
  cclRate: number;
  /** % of initial capital deployed per standard opportunity (default 15%) */
  tranchePct?: number;
  /** Minimum macro opportunity score to buy (default 62; >=76 = GRAN OPORTUNIDAD) */
  minOpportunityScore?: number;
  /** Max tranches allowed on the same asset inside a period (default 2) */
  maxTranchesPerAsset?: number;
  /** Cooldown days before buying the same asset again (default 28) */
  cooldownDaysPerAsset?: number;
  /** Brokerage fee % on buy */
  feeBuyPct?: number;
  nowSec?: number;
}

export const PORTFOLIO_PERIODS: Array<{
  key: PortfolioPeriodKey;
  label: string;
  days: number;
}> = [
  { key: "30d", label: "30 Días", days: 30 },
  { key: "60d", label: "2 Meses", days: 60 },
  { key: "90d", label: "3 Meses", days: 90 },
  { key: "180d", label: "6 Meses", days: 180 },
  { key: "365d", label: "1 Año", days: 365 },
];

function roundPrice(v: number): number {
  if (v >= 100) return Number(v.toFixed(2));
  if (v >= 1) return Number(v.toFixed(4));
  return Number(v.toFixed(6));
}

function toDisplayPrice(
  usdPrice: number,
  isCedear: boolean,
  cclRate: number,
  ratio: number | null,
): number {
  if (!isCedear) return roundPrice(usdPrice);
  const safeRatio = ratio && ratio > 0 ? ratio : 1;
  return roundPrice(calculateCedearPriceArs(usdPrice, cclRate, safeRatio));
}

/**
 * Scans daily candles chronologically (ZERO look-ahead bias) over the last `lookbackDays`
 * using `evaluateEquityInvestment` to detect real macro buying opportunities (deep pullbacks,
 * 52-week discounts, macro support bounces, oversold daily/weekly RSI).
 */
export function scanMacroOpportunitiesForAsset(
  asset: OpportunityAssetInput,
  options: {
    lookbackDays?: number;
    minScore?: number;
    cooldownDays?: number;
    nowSec?: number;
  } = {},
): DetectedMacroOpportunity[] {
  const {
    lookbackDays = 370,
    minScore = 60,
    cooldownDays = 25,
    nowSec = Math.floor(Date.now() / 1000),
  } = options;

  const candles = asset.dailyCandles;
  if (candles.length < 130) return [];

  const cutoffSec = nowSec - lookbackDays * 86_400;
  const opportunities: DetectedMacroOpportunity[] = [];
  let lastTriggerTime = -Infinity;
  let lastTriggerPrice = Infinity;

  // Start after sufficient warmup (>= 110 daily bars) and inside the lookback window
  for (let i = 110; i < candles.length; i++) {
    const bar = candles[i];
    if (bar.time < cutoffSec) continue;

    // Respect per-asset cooldown so we don't emit duplicates every single day during a dip
    const daysSinceLast = (bar.time - lastTriggerTime) / 86_400;
    if (daysSinceLast < cooldownDays) continue;

    // Strictly slice up to day `i` (ZERO look-ahead!)
    const windowStart = Math.max(0, i - 420);
    const slice = candles.slice(windowStart, i + 1);
    const ev = evaluateEquityInvestment(slice, asset.symbol, asset.displayName, {
      minScore,
    });

    if (!ev || ev.action !== "COMPRA" || ev.score < minScore) continue;
    // Require genuine pullback/discount — never buy near 52w highs
    if (ev.drawdownFrom52wHighPct > -9.5 && ev.range52wPercentile > 42) continue;

    // If we already bought this asset recently (< 75d), require either a meaningfully lower price (-6%)
    // or a fresh high-conviction deep discount
    if (daysSinceLast < 75 && bar.close > lastTriggerPrice * 0.94 && ev.score < 74) {
      continue;
    }

    const tier: DetectedMacroOpportunity["tier"] =
      ev.score >= 74 || ev.drawdownFrom52wHighPct <= -20
        ? "GRAN OPORTUNIDAD"
        : "OPORTUNIDAD";

    opportunities.push({
      symbol: asset.symbol,
      displayName: asset.displayName,
      market: asset.market,
      cedearRatio: asset.cedearRatio ?? null,
      time: bar.time,
      buyPriceUsd: bar.close,
      score: ev.score,
      tier,
      valuationLabel: ev.valuationLabel,
      drawdownFrom52wPct: ev.drawdownFrom52wHighPct,
      range52wPercentile: ev.range52wPercentile,
      thesis: ev.investmentThesis,
      reasons: ev.reasons.slice(1, 4),
    });

    lastTriggerTime = bar.time;
    lastTriggerPrice = bar.close;
  }

  return opportunities;
}

/**
 * Helper to look up an asset's closing price on or just before timestamp `t` via binary search.
 */
function getPriceAtOrBefore(candles: Candle[], targetSec: number): number | null {
  if (candles.length === 0) return null;
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= targetSec) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? candles[ans].close : candles[0].close;
}

function simulateOpportunityPeriod(
  assets: OpportunityAssetInput[],
  allOpportunities: DetectedMacroOpportunity[],
  period: { key: PortfolioPeriodKey; label: string; days: number },
  opts: Required<OpportunityPortfolioOptions>,
): PortfolioPeriodSummary {
  const {
    mode,
    initialCapital,
    cclRate,
    tranchePct,
    minOpportunityScore,
    maxTranchesPerAsset,
    cooldownDaysPerAsset,
    feeBuyPct,
    nowSec,
  } = opts;

  const isCedear = mode === "CEDEARS_ARS";
  const currency: "USD" | "ARS" = isCedear ? "ARS" : "USD";
  const windowStartSec = nowSec - period.days * 86_400;

  const assetMap = new Map(assets.map((a) => [a.symbol, a]));

  // Filter opportunities strictly inside this window, sorted chronologically (best score first on ties)
  const windowOpps = allOpportunities
    .filter((o) => o.time >= windowStartSec && o.score >= minOpportunityScore)
    .sort((a, b) => a.time - b.time || b.score - a.score);

  let cash = initialCapital;
  let totalInvested = 0;
  let feesPaid = 0;
  let skippedNoCash = 0;
  let seq = 1;

  interface BoughtLotInternal {
    id: number;
    opp: DetectedMacroOpportunity;
    investedGross: number;
    investedNet: number;
    unitsUsdBasis: number; // shares (or synthetic USD units) = investedNet / buyPriceUsd
  }

  const boughtLots: BoughtLotInternal[] = [];
  const buysCountByAsset = new Map<string, number>();
  const lastBuyTimeByAsset = new Map<string, number>();

  for (const opp of windowOpps) {
    const assetBuys = buysCountByAsset.get(opp.symbol) ?? 0;
    if (assetBuys >= maxTranchesPerAsset) continue;

    const prevTime = lastBuyTimeByAsset.get(opp.symbol) ?? -Infinity;
    if ((opp.time - prevTime) / 86_400 < cooldownDaysPerAsset) continue;

    // Larger conviction ("GRAN OPORTUNIDAD") allocates 1.25x tranche if cash permits
    const multiplier = opp.tier === "GRAN OPORTUNIDAD" ? 1.25 : 1.0;
    const desiredDeploy = initialCapital * (tranchePct / 100) * multiplier;
    const minDeployable = initialCapital * 0.04;

    if (cash < minDeployable) {
      skippedNoCash += 1;
      continue;
    }

    const deployGross = Math.min(cash, desiredDeploy);
    const fee = deployGross * (feeBuyPct / 100);
    const deployNet = Math.max(0, deployGross - fee);
    const units = opp.buyPriceUsd > 0 ? deployNet / opp.buyPriceUsd : 0;

    cash -= deployGross;
    totalInvested += deployGross;
    feesPaid += fee;

    boughtLots.push({
      id: seq++,
      opp,
      investedGross: deployGross,
      investedNet: deployNet,
      unitsUsdBasis: units,
    });

    buysCountByAsset.set(opp.symbol, assetBuys + 1);
    lastBuyTimeByAsset.set(opp.symbol, opp.time);
  }

  // Build authentic daily mark-to-market equity curve across the entire window
  // Collect unique daily timestamps from the reference assets inside [windowStartSec, nowSec]
  const timelineSet = new Set<number>([windowStartSec]);
  for (const a of assets) {
    for (const c of a.dailyCandles) {
      if (c.time >= windowStartSec && c.time <= nowSec) {
        timelineSet.add(c.time);
      }
    }
  }
  const timeline = Array.from(timelineSet).sort((a, b) => a - b);

  // Sample down if very dense (> 180 points) while always preserving buy dates and final day
  const buyTimes = new Set(boughtLots.map((l) => l.opp.time));
  const evalDates = timeline.filter(
    (t, idx) =>
      idx === 0 ||
      idx === timeline.length - 1 ||
      buyTimes.has(t) ||
      timeline.length <= 180 ||
      idx % 2 === 0,
  );

  const equityCurve: Array<{ time: number; value: number }> = [];
  let peakValue = initialCapital;
  let maxDrawdownPct = 0;

  for (const t of evalDates) {
    let cashAtT = initialCapital;
    let holdingsValAtT = 0;

    for (const lot of boughtLots) {
      if (lot.opp.time <= t) {
        cashAtT -= lot.investedGross;
        const assetData = assetMap.get(lot.opp.symbol);
        const pxAtT = assetData
          ? getPriceAtOrBefore(assetData.dailyCandles, t) ?? lot.opp.buyPriceUsd
          : lot.opp.buyPriceUsd;
        holdingsValAtT += lot.unitsUsdBasis * pxAtT;
      }
    }

    const totalVal = Math.max(1, cashAtT + holdingsValAtT);
    if (totalVal > peakValue) peakValue = totalVal;
    const dd = peakValue > 0 ? ((peakValue - totalVal) / peakValue) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    equityCurve.push({
      time: t,
      value: Number(totalVal.toFixed(2)),
    });
  }

  // Mark every held lot to today's latest closing price
  let currentHoldingsValue = 0;
  let grossGains = 0;
  let grossLosses = 0;

  const lots: PortfolioHeldLot[] = boughtLots.map((lot) => {
    const assetData = assetMap.get(lot.opp.symbol);
    const latestPriceUsd =
      assetData && assetData.dailyCandles.length > 0
        ? assetData.dailyCandles[assetData.dailyCandles.length - 1].close
        : lot.opp.buyPriceUsd;

    const currentValue = lot.unitsUsdBasis * latestPriceUsd;
    const pnlAmount = currentValue - lot.investedGross;
    const pnlPct =
      lot.investedGross > 0 ? Number(((pnlAmount / lot.investedGross) * 100).toFixed(2)) : 0;

    currentHoldingsValue += currentValue;
    if (pnlAmount > 0) grossGains += pnlAmount;
    else if (pnlAmount < 0) grossLosses += Math.abs(pnlAmount);

    return {
      id: lot.id,
      symbol: lot.opp.symbol,
      displayName: lot.opp.displayName,
      market: lot.opp.market,
      tier: lot.opp.tier,
      score: lot.opp.score,
      valuationLabel: lot.opp.valuationLabel,
      buyTime: lot.opp.time,
      buyPriceDisplay: toDisplayPrice(
        lot.opp.buyPriceUsd,
        isCedear,
        cclRate,
        lot.opp.cedearRatio,
      ),
      currentPriceDisplay: toDisplayPrice(
        latestPriceUsd,
        isCedear,
        cclRate,
        lot.opp.cedearRatio,
      ),
      investedAmount: Number(lot.investedGross.toFixed(2)),
      currentValue: Number(currentValue.toFixed(2)),
      pnlAmount: Number(pnlAmount.toFixed(2)),
      pnlPct,
      status: "MANTENIENDO",
      drawdownAtBuyPct: lot.opp.drawdownFrom52wPct,
      thesis: lot.opp.thesis,
      reasons: lot.opp.reasons,
    };
  });

  const finalValue = Number((cash + currentHoldingsValue).toFixed(2));
  const netProfit = Number((finalValue - initialCapital).toFixed(2));
  const netReturnPct = Number((((finalValue - initialCapital) / initialCapital) * 100).toFixed(2));
  const roiOnInvestedPct =
    totalInvested > 0
      ? Number((((currentHoldingsValue - totalInvested) / totalInvested) * 100).toFixed(2))
      : 0;
  const investedPct = Number(((totalInvested / initialCapital) * 100).toFixed(1));

  // Ensure the final curve point matches finalValue cleanly
  if (equityCurve.length > 0) {
    equityCurve[equityCurve.length - 1] = {
      time: equityCurve[equityCurve.length - 1].time,
      value: finalValue,
    };
  } else {
    equityCurve.push({ time: windowStartSec, value: initialCapital });
    equityCurve.push({ time: nowSec, value: finalValue });
  }

  const winners = lots.filter((l) => l.pnlAmount > 0).length;
  const losers = lots.filter((l) => l.pnlAmount <= 0).length;
  const winRate = lots.length > 0 ? Number(((winners / lots.length) * 100).toFixed(1)) : 0;

  let bestPick: { symbol: string; pnlPct: number } | null = null;
  let worstPick: { symbol: string; pnlPct: number } | null = null;
  for (const l of lots) {
    if (!bestPick || l.pnlPct > bestPick.pnlPct) {
      bestPick = { symbol: l.symbol, pnlPct: l.pnlPct };
    }
    if (!worstPick || l.pnlPct < worstPick.pnlPct) {
      worstPick = { symbol: l.symbol, pnlPct: l.pnlPct };
    }
  }

  // Group held lots by asset
  const grouped = new Map<
    string,
    {
      displayName: string;
      buys: number;
      invested: number;
      currentVal: number;
      weightedBuyPriceSum: number;
      currentPriceDisplay: number;
    }
  >();

  for (const l of lots) {
    const cur = grouped.get(l.symbol) ?? {
      displayName: l.displayName,
      buys: 0,
      invested: 0,
      currentVal: 0,
      weightedBuyPriceSum: 0,
      currentPriceDisplay: l.currentPriceDisplay,
    };
    cur.buys += 1;
    cur.invested += l.investedAmount;
    cur.currentVal += l.currentValue;
    cur.weightedBuyPriceSum += l.buyPriceDisplay * l.investedAmount;
    cur.currentPriceDisplay = l.currentPriceDisplay;
    grouped.set(l.symbol, cur);
  }

  const assetBreakdown: AssetPortfolioSummary[] = Array.from(grouped.entries())
    .map(([symbol, g]) => {
      const pnlAmount = g.currentVal - g.invested;
      const pnlPct = g.invested > 0 ? Number(((pnlAmount / g.invested) * 100).toFixed(2)) : 0;
      return {
        symbol,
        displayName: g.displayName,
        buys: g.buys,
        avgBuyPriceDisplay: roundPrice(
          g.invested > 0 ? g.weightedBuyPriceSum / g.invested : g.currentPriceDisplay,
        ),
        currentPriceDisplay: g.currentPriceDisplay,
        investedAmount: Number(g.invested.toFixed(2)),
        currentValue: Number(g.currentVal.toFixed(2)),
        pnlAmount: Number(pnlAmount.toFixed(2)),
        pnlPct,
        weightPct: finalValue > 0 ? Number(((g.currentVal / finalValue) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.pnlAmount - a.pnlAmount);

  return {
    key: period.key,
    label: period.label,
    days: period.days,
    currency,
    initialCapital,
    finalValue,
    investedCapital: Number(totalInvested.toFixed(2)),
    cashRemaining: Number(cash.toFixed(2)),
    investedPct,
    netProfit,
    netReturnPct,
    roiOnInvestedPct,
    grossGains: Number(grossGains.toFixed(2)),
    grossLosses: Number(grossLosses.toFixed(2)),
    feesPaid: Number(feesPaid.toFixed(2)),
    opportunitiesCaptured: lots.length,
    opportunitiesSkippedNoCash: skippedNoCash,
    winners,
    losers,
    winRate,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    bestPick,
    worstPick,
    equityCurve,
    assetBreakdown,
    lots: lots.reverse(),
  };
}

/**
 * Simulates an Opportunity-Driven Buy & Hold Portfolio across 30d, 2m, 3m, 6m, and 1y.
 * Starts 100% in cash and ONLY deploys capital when real macro buying opportunities appear
 * (e.g., NVDA dropping to $119, META pulling back to $550), holding winners to capture full upside.
 */
export function runOpportunityPortfolioSimulation(
  assets: OpportunityAssetInput[],
  preScannedOpportunities: DetectedMacroOpportunity[],
  options: OpportunityPortfolioOptions,
): PortfolioPeriodSummary[] {
  const fullOpts: Required<OpportunityPortfolioOptions> = {
    mode: options.mode,
    initialCapital: Math.max(100, options.initialCapital),
    cclRate: options.cclRate > 0 ? options.cclRate : 1200,
    tranchePct: Math.max(5, Math.min(50, options.tranchePct ?? 16)),
    minOpportunityScore: Math.max(45, Math.min(85, options.minOpportunityScore ?? 62)),
    maxTranchesPerAsset: Math.max(1, Math.min(4, options.maxTranchesPerAsset ?? 2)),
    cooldownDaysPerAsset: Math.max(10, Math.min(90, options.cooldownDaysPerAsset ?? 28)),
    feeBuyPct: options.feeBuyPct ?? (options.mode === "CEDEARS_ARS" ? 0.5 : 0.1),
    nowSec: options.nowSec ?? Math.floor(Date.now() / 1000),
  };

  return PORTFOLIO_PERIODS.map((period) =>
    simulateOpportunityPeriod(assets, preScannedOpportunities, period, fullOpts),
  );
}
