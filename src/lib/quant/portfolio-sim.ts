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

export interface DailyAssetSignal {
  symbol: string;
  displayName: string;
  market: MarketType;
  cedearRatio: number | null;
  time: number;
  priceUsd: number;
  action: "COMPRA" | "VENTA";
  score: number;
  tier: "GRAN OPORTUNIDAD" | "OPORTUNIDAD" | "RESISTENCIA" | "RUPTURA SOPORTE";
  valuationLabel: string;
  drawdownFrom52wPct: number;
  range52wPercentile: number;
  dailyRsi14: number | null;
  macroSupport: number | null;
  macroResistance: number | null;
  ema200Daily: number | null;
  /** True when today's candle closed decisively below macro support or broke down structurally */
  supportBroken: boolean;
  /** True when price rejected near macro resistance with upper wick / red close or high RSI */
  resistanceRejected: boolean;
  thesis: string;
}

export interface PortfolioPositionRecord {
  id: number;
  symbol: string;
  displayName: string;
  market: MarketType;
  tier: "GRAN OPORTUNIDAD" | "OPORTUNIDAD";
  buyScore: number;
  buyTime: number;
  buyPriceDisplay: number;
  exitTime: number | null; // null if still open/held
  exitPriceDisplay: number; // exit price if closed, current live price if still held
  investedAmount: number;
  currentOrExitValue: number;
  pnlAmount: number;
  pnlPct: number;
  status: "EN CARTERA" | "VENDIDA (RESISTENCIA)" | "ROTADA (MEJOR OPORTUNIDAD)" | "VENDIDA (SOPORTE ROTO)";
  buyThesis: string;
  exitReason: string | null;
  drawdownAtBuyPct: number;
  weightPct: number; // % of final portfolio (0 if closed)
}

export interface PortfolioPeriodSummary {
  key: PortfolioPeriodKey;
  label: string;
  shortLabel: string;
  days: number;
  currency: "USD" | "ARS";
  initialCapital: number;
  finalValue: number;
  investedNow: number;
  cashRemaining: number;
  investedPct: number;
  netProfit: number;
  netReturnPct: number;
  realizedProfit: number;
  unrealizedProfit: number;
  grossGains: number;
  grossLosses: number;
  feesPaid: number;
  totalOperations: number;
  activeCount: number;
  closedCount: number;
  rotationsCount: number;
  supportStopsCount: number;
  winners: number;
  losers: number;
  winRate: number;
  maxDrawdownPct: number;
  bestPick: { symbol: string; pnlPct: number } | null;
  worstPick: { symbol: string; pnlPct: number } | null;
  equityCurve: Array<{ time: number; value: number }>;
  openPositions: PortfolioPositionRecord[];
  closedPositions: PortfolioPositionRecord[];
}

export interface OpportunityPortfolioOptions {
  mode: PortfolioMode;
  initialCapital: number;
  cclRate: number;
  /** % of current equity deployed per standard opportunity (default 20%) */
  tranchePct?: number;
  /** Minimum macro buy score (default 62) */
  minOpportunityScore?: number;
  /** Max simultaneous tranches on the same ticker (default 2) */
  maxTranchesPerAsset?: number;
  /** Cooldown days before re-buying the same ticker (default 25) */
  cooldownDaysPerAsset?: number;
  /** Brokerage fee % per side (buy or sell) */
  feePerSidePct?: number;
  nowSec?: number;
}

export const PORTFOLIO_PERIODS: Array<{
  key: PortfolioPeriodKey;
  label: string;
  shortLabel: string;
  days: number;
}> = [
  { key: "30d", label: "30 Días", shortLabel: "30D", days: 30 },
  { key: "60d", label: "2 Meses", shortLabel: "2M", days: 60 },
  { key: "90d", label: "3 Meses", shortLabel: "3M", days: 90 },
  { key: "180d", label: "6 Meses", shortLabel: "6M", days: 180 },
  { key: "365d", label: "1 Año", shortLabel: "1A", days: 365 },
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

/**
 * Scans daily candles chronologically (ZERO look-ahead bias) for BOTH:
 * 1. Macro Buy Opportunities (deep 52w pullbacks, macro supports, oversold RSI)
 * 2. Macro Exit Signals (resistance rejection near highs, or decisive macro support breakdown)
 */
export function scanMacroSignalsForAsset(
  asset: OpportunityAssetInput,
  options: {
    lookbackDays?: number;
    minBuyScore?: number;
    nowSec?: number;
  } = {},
): DailyAssetSignal[] {
  const {
    lookbackDays = 375,
    minBuyScore = 50,
    nowSec = Math.floor(Date.now() / 1000),
  } = options;

  const candles = asset.dailyCandles;
  if (candles.length < 130) return [];

  const cutoffSec = nowSec - lookbackDays * 86_400;
  const signals: DailyAssetSignal[] = [];

  for (let i = 110; i < candles.length; i++) {
    const bar = candles[i];
    if (bar.time < cutoffSec) continue;

    const prevBar = candles[i - 1];
    const windowStart = Math.max(0, i - 420);
    const slice = candles.slice(windowStart, i + 1);
    const ev = evaluateEquityInvestment(slice, asset.symbol, asset.displayName, {
      minScore: minBuyScore,
    });
    if (!ev) continue;

    // Check decisive macro support breakdown:
    // Price broke below its prior 40-day structural floor AND below EMA200 with bearish candle
    const recent40 = candles.slice(Math.max(0, i - 40), i);
    let floor40 = Infinity;
    for (const c of recent40) {
      if (c.low < floor40) floor40 = c.low;
    }
    const brokeFloor40 = Number.isFinite(floor40) && bar.close < floor40 * 0.968 && bar.close < bar.open;
    const brokeMacroSupport =
      ev.macroSupport !== null &&
      bar.close < ev.macroSupport * 0.955 &&
      bar.close < prevBar.close &&
      (ev.ema200Daily === null || bar.close < ev.ema200Daily * 0.97);
    const supportBroken = brokeFloor40 || brokeMacroSupport;

    // Check clear resistance rejection:
    // Near macro resistance or 52w highs + bearish rejection candle (red close or long upper wick) + high RSI
    const rangeBar = Math.max(bar.high - bar.low, 1e-6);
    const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / rangeBar;
    const bearishRejectionBar = bar.close < bar.open || upperWickRatio >= 0.42;
    const nearResistance =
      (ev.macroResistance !== null && bar.high >= ev.macroResistance * 0.985) ||
      ev.range52wPercentile >= 88;
    const resistanceRejected =
      nearResistance &&
      bearishRejectionBar &&
      ((ev.action === "VENTA" && ev.score >= 56) || (ev.dailyRsi14 !== null && ev.dailyRsi14 >= 68));

    // Emit BUY opportunity if genuine discount
    if (
      ev.action === "COMPRA" &&
      ev.score >= minBuyScore &&
      (ev.drawdownFrom52wHighPct <= -9.5 || ev.range52wPercentile <= 42)
    ) {
      const tier =
        ev.score >= 74 || ev.drawdownFrom52wHighPct <= -20
          ? ("GRAN OPORTUNIDAD" as const)
          : ("OPORTUNIDAD" as const);
      signals.push({
        symbol: asset.symbol,
        displayName: asset.displayName,
        market: asset.market,
        cedearRatio: asset.cedearRatio ?? null,
        time: bar.time,
        priceUsd: bar.close,
        action: "COMPRA",
        score: ev.score,
        tier,
        valuationLabel: ev.valuationLabel,
        drawdownFrom52wPct: ev.drawdownFrom52wHighPct,
        range52wPercentile: ev.range52wPercentile,
        dailyRsi14: ev.dailyRsi14,
        macroSupport: ev.macroSupport,
        macroResistance: ev.macroResistance,
        ema200Daily: ev.ema200Daily,
        supportBroken: false,
        resistanceRejected: false,
        thesis: ev.investmentThesis,
      });
      continue;
    }

    // Emit SELL / EXIT signal if resistance rejection or support breakdown
    if (supportBroken || resistanceRejected) {
      signals.push({
        symbol: asset.symbol,
        displayName: asset.displayName,
        market: asset.market,
        cedearRatio: asset.cedearRatio ?? null,
        time: bar.time,
        priceUsd: bar.close,
        action: "VENTA",
        score: ev.action === "VENTA" ? ev.score : supportBroken ? 72 : 60,
        tier: supportBroken ? "RUPTURA SOPORTE" : "RESISTENCIA",
        valuationLabel: ev.valuationLabel,
        drawdownFrom52wPct: ev.drawdownFrom52wHighPct,
        range52wPercentile: ev.range52wPercentile,
        dailyRsi14: ev.dailyRsi14,
        macroSupport: ev.macroSupport,
        macroResistance: ev.macroResistance,
        ema200Daily: ev.ema200Daily,
        supportBroken,
        resistanceRejected,
        thesis: ev.investmentThesis,
      });
    }
  }

  return signals;
}

function simulateDynamicPeriod(
  assets: OpportunityAssetInput[],
  allSignals: DailyAssetSignal[],
  period: { key: PortfolioPeriodKey; label: string; shortLabel: string; days: number },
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
    feePerSidePct,
    nowSec,
  } = opts;

  const isCedear = mode === "CEDEARS_ARS";
  const currency: "USD" | "ARS" = isCedear ? "ARS" : "USD";
  const windowStartSec = nowSec - period.days * 86_400;

  const assetMap = new Map(assets.map((a) => [a.symbol, a]));

  // Group signals by day timestamp so we process exits, smart rotations, and entries day-by-day!
  const signalsByDay = new Map<number, DailyAssetSignal[]>();
  const timelineSet = new Set<number>([windowStartSec]);

  for (const a of assets) {
    for (const c of a.dailyCandles) {
      if (c.time >= windowStartSec && c.time <= nowSec) {
        timelineSet.add(c.time);
      }
    }
  }

  for (const sig of allSignals) {
    if (sig.time < windowStartSec || sig.time > nowSec) continue;
    timelineSet.add(sig.time);
    const list = signalsByDay.get(sig.time) ?? [];
    list.push(sig);
    signalsByDay.set(sig.time, list);
  }

  const timeline = Array.from(timelineSet).sort((a, b) => a - b);

  interface OpenLot {
    id: number;
    symbol: string;
    displayName: string;
    market: MarketType;
    cedearRatio: number | null;
    tier: "GRAN OPORTUNIDAD" | "OPORTUNIDAD";
    buyScore: number;
    buyTime: number;
    buyPriceUsd: number;
    peakPriceUsd: number;
    investedGross: number;
    unitsUsdBasis: number;
    buyThesis: string;
    drawdownAtBuyPct: number;
  }

  let cash = initialCapital;
  let feesPaid = 0;
  let realizedProfit = 0;
  let rotationsCount = 0;
  let supportStopsCount = 0;
  let seq = 1;

  const openLots: OpenLot[] = [];
  const closedRecords: PortfolioPositionRecord[] = [];
  const lastBuyTimeByAsset = new Map<string, number>();
  const lastSellTimeByAsset = new Map<string, number>();

  const equityCurve: Array<{ time: number; value: number }> = [];
  let peakEquity = initialCapital;
  let maxDrawdownPct = 0;

  const closeLot = (
    lot: OpenLot,
    exitTime: number,
    exitPriceUsd: number,
    status: PortfolioPositionRecord["status"],
    exitReason: string,
  ) => {
    const idx = openLots.indexOf(lot);
    if (idx >= 0) openLots.splice(idx, 1);

    const grossProceeds = lot.unitsUsdBasis * exitPriceUsd;
    const fee = grossProceeds * (feePerSidePct / 100);
    const netProceeds = Math.max(0, grossProceeds - fee);
    const pnlAmount = netProceeds - lot.investedGross;
    const pnlPct =
      lot.investedGross > 0 ? Number(((pnlAmount / lot.investedGross) * 100).toFixed(2)) : 0;

    cash += netProceeds;
    feesPaid += fee;
    realizedProfit += pnlAmount;
    lastSellTimeByAsset.set(lot.symbol, exitTime);

    closedRecords.push({
      id: lot.id,
      symbol: lot.symbol,
      displayName: lot.displayName,
      market: lot.market,
      tier: lot.tier,
      buyScore: lot.buyScore,
      buyTime: lot.buyTime,
      buyPriceDisplay: toDisplayPrice(lot.buyPriceUsd, isCedear, cclRate, lot.cedearRatio),
      exitTime,
      exitPriceDisplay: toDisplayPrice(exitPriceUsd, isCedear, cclRate, lot.cedearRatio),
      investedAmount: Number(lot.investedGross.toFixed(2)),
      currentOrExitValue: Number(netProceeds.toFixed(2)),
      pnlAmount: Number(pnlAmount.toFixed(2)),
      pnlPct,
      status,
      buyThesis: lot.buyThesis,
      exitReason,
      drawdownAtBuyPct: lot.drawdownAtBuyPct,
      weightPct: 0,
    });
  };

  const getCurrentEquityAt = (t: number): number => {
    let holdings = 0;
    for (const lot of openLots) {
      const a = assetMap.get(lot.symbol);
      const px = a ? getPriceAtOrBefore(a.dailyCandles, t) ?? lot.buyPriceUsd : lot.buyPriceUsd;
      holdings += lot.unitsUsdBasis * px;
    }
    return cash + holdings;
  };

  for (let dIdx = 0; dIdx < timeline.length; dIdx++) {
    const t = timeline[dIdx];
    const daySignals = signalsByDay.get(t) ?? [];
    const buySignalsToday = daySignals
      .filter((s) => s.action === "COMPRA" && s.score >= minOpportunityScore)
      .sort((a, b) => b.score - a.score);
    const sellSignalBySymbol = new Map(
      daySignals.filter((s) => s.action === "VENTA").map((s) => [s.symbol, s]),
    );

    // Update trailing peak price for open lots
    for (const lot of openLots) {
      const a = assetMap.get(lot.symbol);
      const px = a ? getPriceAtOrBefore(a.dailyCandles, t) ?? lot.buyPriceUsd : lot.buyPriceUsd;
      if (px > lot.peakPriceUsd) lot.peakPriceUsd = px;
    }

    // ---------------------------------------------------------
    // STEP 1: Evaluate EXITS on open lots (Support Breakdown or Clear Resistance Rejection)
    // ---------------------------------------------------------
    const lotsSnapshot = [...openLots];
    for (const lot of lotsSnapshot) {
      const daysHeld = (t - lot.buyTime) / 86_400;
      if (daysHeld < 5) continue; // Avoid noisy immediate flip-flops

      const a = assetMap.get(lot.symbol);
      const px = a ? getPriceAtOrBefore(a.dailyCandles, t) ?? lot.buyPriceUsd : lot.buyPriceUsd;
      const pctFromBuy = ((px - lot.buyPriceUsd) / lot.buyPriceUsd) * 100;
      const pctFromPeak = ((px - lot.peakPriceUsd) / lot.peakPriceUsd) * 100;
      const sellSig = sellSignalBySymbol.get(lot.symbol);

      // 1A) Clear Support Breakdown Exit (capital protection)
      if (
        (sellSig?.supportBroken && (pctFromBuy <= -9 || pctFromPeak <= -14)) ||
        pctFromBuy <= -16
      ) {
        supportStopsCount += 1;
        closeLot(
          lot,
          t,
          px,
          "VENDIDA (SOPORTE ROTO)",
          sellSig?.supportBroken
            ? `Ruptura clara de soporte macro (${pctFromBuy.toFixed(1)}%) — se liquida para proteger capital y buscar mejor oportunidad.`
            : `Caída estructural de ${pctFromBuy.toFixed(1)}% rompiendo piso técnico — capital liberado.`,
        );
        continue;
      }

      // 1B) Clear Resistance Rejection with Meaningful Profit (only sell when justified!)
      if (sellSig?.resistanceRejected && pctFromBuy >= 15) {
        const strongExhaustion =
          (sellSig.score >= 74 && pctFromBuy >= 24) ||
          (sellSig.dailyRsi14 !== null && sellSig.dailyRsi14 >= 74 && pctFromBuy >= 22);

        // Is there a fresh high-conviction buy opportunity waiting on ANOTHER ticker right now?
        const waitingBetterOpp = buySignalsToday.find(
          (b) =>
            b.symbol !== lot.symbol &&
            b.score >= Math.max(minOpportunityScore + 3, 64) &&
            !openLots.some((ol) => ol.symbol === b.symbol),
        );
        const equityNow = getCurrentEquityAt(t);
        const lowCash = cash < equityNow * (tranchePct / 100) * 1.1;

        if (strongExhaustion) {
          closeLot(
            lot,
            t,
            px,
            "VENDIDA (RESISTENCIA)",
            `Rechazo en resistencia macro con +${pctFromBuy.toFixed(1)}% de ganancia (RSI ${sellSig.dailyRsi14?.toFixed(0) ?? "alto"}) — ganancia asegurada en liquidez.`,
          );
          continue;
        }

        // Smart Rotation: sell winner at resistance ONLY because a fresh undervalued opportunity needs cash!
        if (waitingBetterOpp && lowCash) {
          rotationsCount += 1;
          closeLot(
            lot,
            t,
            px,
            "ROTADA (MEJOR OPORTUNIDAD)",
            `Toma de ganancia en resistencia (+${pctFromBuy.toFixed(1)}%) para rotar liquidez hacia ${waitingBetterOpp.symbol} en descuento (${waitingBetterOpp.score}/100).`,
          );
          continue;
        }
      }
    }

    // ---------------------------------------------------------
    // STEP 2: Deploy Available Cash into Genuine BUY Opportunities
    // ---------------------------------------------------------
    for (const opp of buySignalsToday) {
      const openCountSame = openLots.filter((l) => l.symbol === opp.symbol).length;
      if (openCountSame >= maxTranchesPerAsset) continue;

      const lastBuy = lastBuyTimeByAsset.get(opp.symbol) ?? -Infinity;
      if ((t - lastBuy) / 86_400 < cooldownDaysPerAsset) continue;

      // Avoid immediate re-buy right after stopping out on support breakdown
      const lastSell = lastSellTimeByAsset.get(opp.symbol) ?? -Infinity;
      if ((t - lastSell) / 86_400 < 14) continue;

      // If already holding 1 tranche, only add a 2nd tranche if price dropped meaningfully lower (-7%)
      if (openCountSame > 0) {
        const existingLot = openLots.find((l) => l.symbol === opp.symbol);
        if (existingLot && opp.priceUsd > existingLot.buyPriceUsd * 0.93) continue;
      }

      const equityNow = getCurrentEquityAt(t);
      const multiplier = opp.tier === "GRAN OPORTUNIDAD" ? 1.2 : 1.0;
      const desiredDeploy = equityNow * (tranchePct / 100) * multiplier;
      const minDeploy = equityNow * 0.05;

      // If cash is tight (< minDeploy) AND this is a GRAN OPORTUNIDAD (score >= 74),
      // check if any currently held position is already up >= +20% and stalled near resistance -> rotate!
      if (cash < minDeploy && opp.score >= 74) {
        const candidateToRotate = openLots
          .map((l) => {
            const a = assetMap.get(l.symbol);
            const px = a ? getPriceAtOrBefore(a.dailyCandles, t) ?? l.buyPriceUsd : l.buyPriceUsd;
            const pnlPct = ((px - l.buyPriceUsd) / l.buyPriceUsd) * 100;
            return { lot: l, px, pnlPct };
          })
          .filter((x) => x.lot.symbol !== opp.symbol && x.pnlPct >= 20)
          .sort((a, b) => b.pnlPct - a.pnlPct)[0];

        if (candidateToRotate) {
          rotationsCount += 1;
          closeLot(
            candidateToRotate.lot,
            t,
            candidateToRotate.px,
            "ROTADA (MEJOR OPORTUNIDAD)",
            `Rotación activa: liquidó +${candidateToRotate.pnlPct.toFixed(1)}% de ganancia para capturar GRAN OPORTUNIDAD en ${opp.symbol} (${opp.score}/100).`,
          );
        }
      }

      if (cash < minDeploy) continue;

      const deployGross = Math.min(cash, desiredDeploy);
      const fee = deployGross * (feePerSidePct / 100);
      const deployNet = Math.max(0, deployGross - fee);
      const units = opp.priceUsd > 0 ? deployNet / opp.priceUsd : 0;

      cash -= deployGross;
      feesPaid += fee;

      openLots.push({
        id: seq++,
        symbol: opp.symbol,
        displayName: opp.displayName,
        market: opp.market,
        cedearRatio: opp.cedearRatio,
        tier: opp.tier === "GRAN OPORTUNIDAD" ? "GRAN OPORTUNIDAD" : "OPORTUNIDAD",
        buyScore: opp.score,
        buyTime: t,
        buyPriceUsd: opp.priceUsd,
        peakPriceUsd: opp.priceUsd,
        investedGross: deployGross,
        unitsUsdBasis: units,
        buyThesis: opp.thesis,
        drawdownAtBuyPct: opp.drawdownFrom52wPct,
      });

      lastBuyTimeByAsset.set(opp.symbol, t);
    }

    // ---------------------------------------------------------
    // STEP 3: Daily Mark-to-Market Equity Point
    // ---------------------------------------------------------
    const totalEquity = Math.max(1, getCurrentEquityAt(t));
    if (totalEquity > peakEquity) peakEquity = totalEquity;
    const dd = peakEquity > 0 ? ((peakEquity - totalEquity) / peakEquity) * 100 : 0;
    if (dd > maxDrawdownPct) maxDrawdownPct = dd;

    if (
      dIdx === 0 ||
      dIdx === timeline.length - 1 ||
      timeline.length <= 160 ||
      dIdx % 2 === 0 ||
      daySignals.length > 0
    ) {
      equityCurve.push({ time: t, value: Number(totalEquity.toFixed(2)) });
    }
  }

  // Final mark-to-market of open positions at latest candle close
  let openHoldingsVal = 0;
  let openInvestedCost = 0;
  let unrealizedProfit = 0;

  const openPositionsRaw = openLots.map((lot) => {
    const a = assetMap.get(lot.symbol);
    const latestPx =
      a && a.dailyCandles.length > 0
        ? a.dailyCandles[a.dailyCandles.length - 1].close
        : lot.buyPriceUsd;
    const currentValue = lot.unitsUsdBasis * latestPx;
    const pnlAmount = currentValue - lot.investedGross;
    const pnlPct =
      lot.investedGross > 0 ? Number(((pnlAmount / lot.investedGross) * 100).toFixed(2)) : 0;

    openHoldingsVal += currentValue;
    openInvestedCost += lot.investedGross;
    unrealizedProfit += pnlAmount;

    return {
      id: lot.id,
      symbol: lot.symbol,
      displayName: lot.displayName,
      market: lot.market,
      tier: lot.tier,
      buyScore: lot.buyScore,
      buyTime: lot.buyTime,
      buyPriceDisplay: toDisplayPrice(lot.buyPriceUsd, isCedear, cclRate, lot.cedearRatio),
      exitTime: null,
      exitPriceDisplay: toDisplayPrice(latestPx, isCedear, cclRate, lot.cedearRatio),
      investedAmount: Number(lot.investedGross.toFixed(2)),
      currentOrExitValue: Number(currentValue.toFixed(2)),
      pnlAmount: Number(pnlAmount.toFixed(2)),
      pnlPct,
      status: "EN CARTERA" as const,
      buyThesis: lot.buyThesis,
      exitReason: null,
      drawdownAtBuyPct: lot.drawdownAtBuyPct,
      weightPct: 0,
    };
  });

  const finalValue = Number((cash + openHoldingsVal).toFixed(2));
  const openPositions: PortfolioPositionRecord[] = openPositionsRaw
    .map((p) => ({
      ...p,
      weightPct: finalValue > 0 ? Number(((p.currentOrExitValue / finalValue) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.pnlAmount - a.pnlAmount);

  const allOps = [...openPositions, ...closedRecords];
  let grossGains = 0;
  let grossLosses = 0;
  for (const op of allOps) {
    if (op.pnlAmount > 0) grossGains += op.pnlAmount;
    else if (op.pnlAmount < 0) grossLosses += Math.abs(op.pnlAmount);
  }

  const winners = allOps.filter((o) => o.pnlAmount > 0).length;
  const losers = allOps.filter((o) => o.pnlAmount <= 0).length;
  const winRate = allOps.length > 0 ? Number(((winners / allOps.length) * 100).toFixed(1)) : 0;

  let bestPick: { symbol: string; pnlPct: number } | null = null;
  let worstPick: { symbol: string; pnlPct: number } | null = null;
  for (const op of allOps) {
    if (!bestPick || op.pnlPct > bestPick.pnlPct) {
      bestPick = { symbol: op.symbol, pnlPct: op.pnlPct };
    }
    if (!worstPick || op.pnlPct < worstPick.pnlPct) {
      worstPick = { symbol: op.symbol, pnlPct: op.pnlPct };
    }
  }

  const netProfit = Number((finalValue - initialCapital).toFixed(2));
  const netReturnPct = Number((((finalValue - initialCapital) / initialCapital) * 100).toFixed(2));
  const investedPct =
    finalValue > 0 ? Number(((openHoldingsVal / finalValue) * 100).toFixed(1)) : 0;

  // Deduplicate ascending curve points
  const curveMap = new Map<number, number>();
  for (const pt of equityCurve) curveMap.set(pt.time, pt.value);
  const cleanCurve = Array.from(curveMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time, value }));
  if (cleanCurve.length > 0) {
    cleanCurve[cleanCurve.length - 1] = {
      time: cleanCurve[cleanCurve.length - 1].time,
      value: finalValue,
    };
  }

  return {
    key: period.key,
    label: period.label,
    shortLabel: period.shortLabel,
    days: period.days,
    currency,
    initialCapital,
    finalValue,
    investedNow: Number(openHoldingsVal.toFixed(2)),
    cashRemaining: Number(cash.toFixed(2)),
    investedPct,
    netProfit,
    netReturnPct,
    realizedProfit: Number(realizedProfit.toFixed(2)),
    unrealizedProfit: Number(unrealizedProfit.toFixed(2)),
    grossGains: Number(grossGains.toFixed(2)),
    grossLosses: Number(grossLosses.toFixed(2)),
    feesPaid: Number(feesPaid.toFixed(2)),
    totalOperations: allOps.length,
    activeCount: openPositions.length,
    closedCount: closedRecords.length,
    rotationsCount,
    supportStopsCount,
    winners,
    losers,
    winRate,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    bestPick,
    worstPick,
    equityCurve: cleanCurve,
    openPositions,
    closedPositions: closedRecords.reverse(),
  };
}

/**
 * Dynamic Opportunity & Capital Rotation Portfolio Simulator across 30D / 2M / 3M / 6M / 1A:
 * - Starts 100% in cash and buys ONLY on real macro discount opportunities
 * - Holds winners while trend is healthy & no better opportunity needs capital
 * - Exits on decisive support breakdowns OR resistance rejection with gains to recycle liquidity
 */
export function runOpportunityPortfolioSimulation(
  assets: OpportunityAssetInput[],
  preScannedSignals: DailyAssetSignal[],
  options: OpportunityPortfolioOptions,
): PortfolioPeriodSummary[] {
  const fullOpts: Required<OpportunityPortfolioOptions> = {
    mode: options.mode,
    initialCapital: Math.max(100, options.initialCapital),
    cclRate: options.cclRate > 0 ? options.cclRate : 1200,
    tranchePct: Math.max(5, Math.min(50, options.tranchePct ?? 20)),
    minOpportunityScore: Math.max(48, Math.min(85, options.minOpportunityScore ?? 62)),
    maxTranchesPerAsset: Math.max(1, Math.min(3, options.maxTranchesPerAsset ?? 2)),
    cooldownDaysPerAsset: Math.max(10, Math.min(90, options.cooldownDaysPerAsset ?? 25)),
    feePerSidePct: options.feePerSidePct ?? (options.mode === "CEDEARS_ARS" ? 0.5 : 0.1),
    nowSec: options.nowSec ?? Math.floor(Date.now() / 1000),
  };

  return PORTFOLIO_PERIODS.map((period) =>
    simulateDynamicPeriod(assets, preScannedSignals, period, fullOpts),
  );
}
