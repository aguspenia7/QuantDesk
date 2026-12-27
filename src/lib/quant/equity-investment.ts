import { Candle } from "@/lib/types";
import { calculateATR, calculateEMA, calculateRSI, calculateWMA } from "./indicators";
import { detectSupportResistance } from "./support-resistance";
import { calculateVolumeProfile } from "./volume-profile";

export interface EquityInvestmentEvaluation {
  symbol: string;
  displayName: string;
  action: "COMPRA" | "VENTA";
  score: number;
  triggered: boolean;
  currentPrice: number;
  entryZoneLow: number;
  entryZoneHigh: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  high52w: number;
  low52w: number;
  drawdownFrom52wHighPct: number;
  range52wPercentile: number; // 0 = 52w low, 100 = 52w high
  dailyRsi14: number | null;
  weeklyRsi14: number | null;
  ema200Daily: number | null;
  wma200Daily: number | null;
  ema50Weekly: number | null;
  macroSupport: number | null;
  macroResistance: number | null;
  annualPoc: number | null;
  annualVal: number | null;
  annualVah: number | null;
  valuationLabel: "DESCUENTO PROFUNDO" | "VALUACIÓN ATRACTIVA" | "ZONA JUSTA" | "ZONA EXIGENTE" | "SOBREVALUADA";
  radarStatus: "BUY_NOW" | "ON_RADAR" | "SELL_ZONE" | "MONITOR";
  targetBuyLow: number;
  targetBuyHigh: number;
  /** Negative % indicating how much price must drop to reach `targetBuyHigh` (0 if already in buy zone) */
  distanceToTargetPct: number;
  watchReason: string;
  investmentThesis: string;
  reasons: string[];
  candleTimestamp: number;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function aggregateDailyToWeekly(daily: Candle[]): Candle[] {
  const buckets = new Map<number, Candle>();
  const WEEK_SEC = 7 * 86_400;

  for (const c of daily) {
    // Align weekly bucket to Monday UTC
    const weekStart = Math.floor((c.time + 3 * 86_400) / WEEK_SEC) * WEEK_SEC - 3 * 86_400;
    const existing = buckets.get(weekStart);
    if (!existing) {
      buckets.set(weekStart, { ...c, time: weekStart });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Deep Macro Investment Engine exclusively for Real Equities (USA) & CEDEARs.
 * Evaluates 1-3 years of Daily + Weekly structure, 52-week valuation percentile,
 * major multi-month Support/Resistance, Annual Volume Profile (POC/VAL/VAH),
 * EMA 200 Daily & EMA 50 Weekly, and outputs an actionable accumulation/distribution price RANGE
 * plus a plain-Spanish Equity Research thesis.
 */
export function evaluateEquityInvestment(
  dailyCandles: Candle[],
  symbol: string,
  displayName: string,
  options: { minScore?: number } = {},
): EquityInvestmentEvaluation | null {
  const { minScore = 76 } = options;
  if (dailyCandles.length < 90) return null;

  const last = dailyCandles[dailyCandles.length - 1];
  const price = last.close;

  // 52-week window (~252 trading days)
  const window52w = dailyCandles.slice(-252);
  let high52w = -Infinity;
  let low52w = Infinity;
  for (const c of window52w) {
    if (c.high > high52w) high52w = c.high;
    if (c.low < low52w) low52w = c.low;
  }

  const span52w = Math.max(high52w - low52w, 1e-6);
  const range52wPercentile = Math.max(
    0,
    Math.min(100, Number((((price - low52w) / span52w) * 100).toFixed(1))),
  );
  const drawdownFrom52wHighPct = Number((((price - high52w) / high52w) * 100).toFixed(1));

  // Macro Daily & Weekly Indicators
  const ema200Arr = calculateEMA(dailyCandles, 200);
  const wma200Arr = calculateWMA(dailyCandles, 200);
  const dailyRsiArr = calculateRSI(dailyCandles, 14);
  const dailyAtrArr = calculateATR(dailyCandles, 14);

  const weeklyCandles = aggregateDailyToWeekly(dailyCandles);
  const weeklyRsiArr = calculateRSI(weeklyCandles, 14);
  const ema50WeeklyArr = calculateEMA(weeklyCandles, 50);

  const ema200Daily = ema200Arr.length > 0 ? ema200Arr[ema200Arr.length - 1].value : null;
  const wma200Daily = wma200Arr.length > 0 ? wma200Arr[wma200Arr.length - 1].value : null;
  const dailyRsi14 = dailyRsiArr.length > 0 ? dailyRsiArr[dailyRsiArr.length - 1].value : null;
  const weeklyRsi14 = weeklyRsiArr.length > 0 ? weeklyRsiArr[weeklyRsiArr.length - 1].value : null;
  const ema50Weekly =
    ema50WeeklyArr.length > 0 ? ema50WeeklyArr[ema50WeeklyArr.length - 1].value : null;
  const dailyAtr =
    dailyAtrArr.length > 0 ? dailyAtrArr[dailyAtrArr.length - 1].value : price * 0.02;

  // Macro Support / Resistance (wide fractal window = 7 trading days on 2-year history)
  const macroLevels = detectSupportResistance(dailyCandles.slice(-420), {
    pivotWindow: 7,
    maxSupports: 4,
    maxResistances: 4,
  });
  const supports = macroLevels
    .filter((l) => l.type === "SUPPORT")
    .sort((a, b) => b.price - a.price);
  const resistances = macroLevels
    .filter((l) => l.type === "RESISTANCE")
    .sort((a, b) => a.price - b.price);

  const macroSupport = supports[0]?.price ?? low52w;
  const macroSupportTouches = supports[0]?.touches ?? 2;
  const macroResistance = resistances[0]?.price ?? high52w;
  const macroResistanceTouches = resistances[0]?.touches ?? 2;

  // Annual Volume Profile (252 trading days)
  const vp = calculateVolumeProfile(window52w, { numBins: 36, lookback: 252 });

  const distToEma200Pct =
    ema200Daily && ema200Daily > 0 ? ((price - ema200Daily) / ema200Daily) * 100 : null;

  // Valuation label
  let valuationLabel: EquityInvestmentEvaluation["valuationLabel"] = "ZONA JUSTA";
  if (range52wPercentile <= 22 || drawdownFrom52wHighPct <= -22) {
    valuationLabel = "DESCUENTO PROFUNDO";
  } else if (range52wPercentile <= 42 || drawdownFrom52wHighPct <= -12) {
    valuationLabel = "VALUACIÓN ATRACTIVA";
  } else if (range52wPercentile >= 90 && (distToEma200Pct ?? 0) >= 18) {
    valuationLabel = "SOBREVALUADA";
  } else if (range52wPercentile >= 78 && (distToEma200Pct ?? 0) >= 10) {
    valuationLabel = "ZONA EXIGENTE";
  }

  // =========================================================
  // MACRO BUY / ACCUMULATION SCORE (0 - 100)
  // =========================================================
  let buyScore = 0;
  const buyReasons: string[] = [];

  // 1. 52-Week Historical Discount (max 30)
  if (range52wPercentile <= 20 || drawdownFrom52wHighPct <= -22) {
    buyScore += 30;
    buyReasons.push(
      `Valuación en piso anual: percentil ${range52wPercentile}% del rango 52 sem. (${drawdownFrom52wHighPct}% desde máx. $${round2(high52w)})`,
    );
  } else if (range52wPercentile <= 38 || drawdownFrom52wHighPct <= -13) {
    buyScore += 22;
    buyReasons.push(
      `Descuento atractivo: ${drawdownFrom52wHighPct}% debajo de su máximo de 52 semanas ($${round2(high52w)})`,
    );
  } else if (drawdownFrom52wHighPct <= -8) {
    buyScore += 12;
    buyReasons.push(
      `Retroceso saludable (${drawdownFrom52wHighPct}% desde máximo anual de $${round2(high52w)})`,
    );
  }

  // 2. Major Macro Support & Annual Volume Profile VAL/POC (max 30)
  const distToSupportPct = macroSupport > 0 ? ((price - macroSupport) / price) * 100 : 99;
  if (distToSupportPct >= -1 && distToSupportPct <= 3.5) {
    buyScore += 22;
    buyReasons.push(
      `Apoyo directo en gran soporte macro diario ($${round2(macroSupport)} · ${macroSupportTouches} toques)`,
    );
  } else if (distToSupportPct > 3.5 && distToSupportPct <= 7.0) {
    buyScore += 13;
    buyReasons.push(`Cerca de soporte macro diario en $${round2(macroSupport)}`);
  }

  if (vp) {
    if (price <= vp.val * 1.02) {
      buyScore += 12;
      buyReasons.push(`Debajo o sobre piso de valor anual VAL ($${round2(vp.val)})`);
    } else if (price <= vp.poc * 1.02 && price >= vp.poc * 0.97) {
      buyScore += 8;
      buyReasons.push(`Zona de precio justo institucional anual POC ($${round2(vp.poc)})`);
    }
  }
  buyScore = Math.min(60, buyScore); // cap first two pillars at 60

  // 3. Daily & Weekly Oversold / Reset Momentum (max 22)
  let buyMom = 0;
  if (dailyRsi14 !== null && dailyRsi14 <= 34) {
    buyMom += 13;
    buyReasons.push(`RSI Diario en sobreventa profunda (${dailyRsi14.toFixed(1)})`);
  } else if (dailyRsi14 !== null && dailyRsi14 <= 44) {
    buyMom += 8;
    buyReasons.push(`RSI Diario enfriado en zona de acumulación (${dailyRsi14.toFixed(1)})`);
  }
  if (weeklyRsi14 !== null && weeklyRsi14 <= 42) {
    buyMom += 10;
    buyReasons.push(`RSI Semanal en zona baja histórica (${weeklyRsi14.toFixed(1)})`);
  } else if (weeklyRsi14 !== null && weeklyRsi14 <= 50) {
    buyMom += 5;
  }
  buyScore += Math.min(22, buyMom);

  // 4. Long-Term Institutional Moving Averages (EMA 200 Daily / EMA 50 Weekly) (max 18)
  let buyMa = 0;
  if (ema200Daily !== null) {
    const pctVsEma200 = ((price - ema200Daily) / ema200Daily) * 100;
    if (pctVsEma200 >= -3 && pctVsEma200 <= 3.5) {
      buyMa += 14;
      buyReasons.push(`Testeando EMA 200 Diaria institucional ($${round2(ema200Daily)})`);
    } else if (pctVsEma200 < -3 && pctVsEma200 >= -18) {
      buyMa += 12;
      buyReasons.push(`Cotizando con descuento (${pctVsEma200.toFixed(1)}%) bajo EMA 200 Diaria`);
    }
  }
  if (ema50Weekly !== null) {
    const pctVsW50 = ((price - ema50Weekly) / ema50Weekly) * 100;
    if (pctVsW50 >= -4 && pctVsW50 <= 4) {
      buyMa += 8;
      buyReasons.push(`Soporte dinámico en EMA 50 Semanal ($${round2(ema50Weekly)})`);
    }
  }
  buyScore += Math.min(18, buyMa);

  // =========================================================
  // MACRO SELL / DISTRIBUTION SCORE (0 - 100)
  // =========================================================
  let sellScore = 0;
  const sellReasons: string[] = [];

  if (range52wPercentile >= 92 && (distToEma200Pct ?? 0) >= 16) {
    sellScore += 30;
    sellReasons.push(
      `En máximos de 52 semanas (percentil ${range52wPercentile}%) muy extendida (+${distToEma200Pct?.toFixed(1)}% sobre EMA 200 Diaria)`,
    );
  } else if (range52wPercentile >= 84 && (distToEma200Pct ?? 0) >= 10) {
    sellScore += 20;
    sellReasons.push(`Cerca de techo anual ($${round2(high52w)}) con prima sobre EMA 200 Diaria`);
  }

  const distToResPct = macroResistance > 0 ? ((macroResistance - price) / price) * 100 : 99;
  if (distToResPct >= -1 && distToResPct <= 3.0) {
    sellScore += 22;
    sellReasons.push(
      `Chocando con resistencia macro diaria ($${round2(macroResistance)} · ${macroResistanceTouches} toques)`,
    );
  }
  if (vp && price >= vp.vah * 0.99) {
    sellScore += 10;
    sellReasons.push(`Sobre techo de valor anual VAH ($${round2(vp.vah)})`);
  }

  let sellMom = 0;
  if (dailyRsi14 !== null && dailyRsi14 >= 72) {
    sellMom += 13;
    sellReasons.push(`RSI Diario en sobrecompra extrema (${dailyRsi14.toFixed(1)})`);
  } else if (dailyRsi14 !== null && dailyRsi14 >= 66) {
    sellMom += 7;
  }
  if (weeklyRsi14 !== null && weeklyRsi14 >= 70) {
    sellMom += 10;
    sellReasons.push(`RSI Semanal sobrecomprado (${weeklyRsi14.toFixed(1)})`);
  }
  sellScore += Math.min(22, sellMom);

  if (ema200Daily !== null && distToEma200Pct !== null && distToEma200Pct >= 25) {
    sellScore += 14;
    sellReasons.push(`Desvío histórico alto (+${distToEma200Pct.toFixed(1)}%) respecto a EMA 200 Diaria`);
  }

  buyScore = Math.min(100, Math.round(buyScore));
  sellScore = Math.min(100, Math.round(sellScore));

  const action: "COMPRA" | "VENTA" = buyScore >= sellScore ? "COMPRA" : "VENTA";
  const topScore = action === "COMPRA" ? buyScore : sellScore;
  const reasons = action === "COMPRA" ? buyReasons : sellReasons;

  // =========================================================
  // ACTIONABLE ACCUMULATION / DISTRIBUTION RANGE + MACRO SL/TP
  // =========================================================
  let entryZoneLow: number;
  let entryZoneHigh: number;
  let stopLoss: number;
  let takeProfit: number;

  if (action === "COMPRA") {
    const anchorFloor =
      macroSupport < price && price - macroSupport <= price * 0.08
        ? macroSupport
        : vp && vp.val < price && price - vp.val <= price * 0.08
          ? vp.val
          : price - dailyAtr * 1.3;

    entryZoneLow = round2(Math.max(low52w * 0.97, anchorFloor * 0.99));
    entryZoneHigh = round2(Math.max(entryZoneLow + dailyAtr * 0.6, Math.min(price * 1.015, anchorFloor * 1.035)));
    if (price >= entryZoneLow && price <= entryZoneHigh * 1.02) {
      entryZoneHigh = round2(Math.max(entryZoneHigh, price * 1.008));
    }

    stopLoss = round2(Math.max(price * 0.5, entryZoneLow - Math.max(dailyAtr * 1.8, price * 0.04)));
    const risk = Math.max(price - stopLoss, price * 0.04);
    const naturalTarget = Math.max(
      macroResistance > price + risk * 1.6 ? macroResistance : 0,
      high52w > price + risk * 1.6 ? high52w * 0.97 : 0,
      price + risk * 2.2,
    );
    takeProfit = round2(Math.min(naturalTarget, price + risk * 3.0));
  } else {
    const anchorCeiling =
      macroResistance > price && macroResistance - price <= price * 0.08
        ? macroResistance
        : Math.max(price, high52w);

    entryZoneLow = round2(Math.min(price * 0.99, anchorCeiling * 0.975));
    entryZoneHigh = round2(Math.max(price * 1.018, anchorCeiling * 1.01));

    stopLoss = round2(entryZoneHigh + Math.max(dailyAtr * 1.8, price * 0.04));
    const risk = Math.max(stopLoss - price, price * 0.04);
    const naturalTarget =
      vp && vp.poc < price - risk * 1.4
        ? vp.poc
        : ema200Daily && ema200Daily < price - risk * 1.4
          ? ema200Daily
          : price - risk * 2.0;
    takeProfit = round2(Math.max(price * 0.4, naturalTarget));
  }

  const risk = Math.abs(price - stopLoss);
  const reward = Math.abs(takeProfit - price);
  const riskRewardRatio = risk > 0 ? Number((reward / risk).toFixed(2)) : 2.0;

  // Build plain-Spanish institutional thesis (exactly like user requested!)
  const cleanName = displayName.replace(/\s+(Inc\.|Corp\.|Co\.|CEDEAR)$/i, "").trim();
  const investmentThesis =
    action === "COMPRA"
      ? `${cleanName} (${symbol}) cotiza a $${round2(price)} USD (${drawdownFrom52wHighPct}% desde su máx. anual), en ${
          range52wPercentile <= 30
            ? "sus valuaciones más bajas del último año"
            : `zona de descuento (percentil ${range52wPercentile}% de 52 sem.)`
        } cerca de soporte macro en $${round2(macroSupport)}. Posible compra en el rango de $${entryZoneLow} a $${entryZoneHigh} USD.`
      : `${cleanName} (${symbol}) cotiza a $${round2(price)} USD (percentil ${range52wPercentile}% de 52 sem.${
          distToEma200Pct !== null ? `, ${distToEma200Pct >= 0 ? "+" : ""}${distToEma200Pct.toFixed(1)}% vs EMA 200 diaria` : ""
        }) cerca de resistencia macro en $${round2(macroResistance)}. Posible toma de ganancias / venta en el rango de $${entryZoneLow} a $${entryZoneHigh} USD.`;

  const triggered = topScore >= minScore && Math.abs(buyScore - sellScore) >= 22 && reasons.length >= 2;

  // =========================================================
  // 3 CLEAN BUCKETS FOR REAL EQUITIES:
  // 1) BUY_NOW   ("Zona de Oportunidades") — actionable discount right now
  // 2) ON_RADAR  ("Acciones en la Mira")   — strictly waiting for a pullback >= 2.5% to a real floor
  // 3) SELL_ZONE ("Toma de Ganancias")     — extended near 52w highs / macro resistance
  // =========================================================
  const isBuyNow =
    action === "COMPRA" &&
    (triggered ||
      (buyScore >= 62 &&
        (drawdownFrom52wHighPct <= -11 ||
          range52wPercentile <= 38 ||
          (macroSupport > 0 && price <= macroSupport * 1.035))));

  const isSellZone = !isBuyNow && action === "VENTA" && sellScore >= 60;

  // Find nearest structural floors STRICTLY >= 2.5% below current price for "En la Mira"
  const belowAnchors: Array<{ label: string; value: number }> = [];
  if (macroSupport > 0 && macroSupport <= price * 0.975) {
    belowAnchors.push({ label: `Soporte macro ($${round2(macroSupport)})`, value: macroSupport });
  }
  if (ema200Daily !== null && ema200Daily <= price * 0.975) {
    belowAnchors.push({ label: `EMA 200 diaria ($${round2(ema200Daily)})`, value: ema200Daily });
  }
  if (vp && vp.val <= price * 0.975) {
    belowAnchors.push({ label: `VAL anual ($${round2(vp.val)})`, value: vp.val });
  }
  if (ema50Weekly !== null && ema50Weekly <= price * 0.975) {
    belowAnchors.push({ label: `EMA 50 semanal ($${round2(ema50Weekly)})`, value: ema50Weekly });
  }
  belowAnchors.sort((a, b) => b.value - a.value); // Closest structural floor below price

  const bestFloor =
    belowAnchors[0]?.value ?? Math.max(low52w, price - Math.max(dailyAtr * 3, price * 0.055));

  let targetBuyLow: number;
  let targetBuyHigh: number;
  let distanceToTargetPct: number;

  if (isBuyNow) {
    targetBuyLow = entryZoneLow;
    targetBuyHigh = entryZoneHigh;
    distanceToTargetPct = 0;
  } else {
    // Strictly below current price so "En la Mira" NEVER displays "Falta 0%"
    targetBuyHigh = round2(Math.min(price * 0.975, bestFloor * 1.01));
    targetBuyLow = round2(
      Math.max(low52w * 0.95, Math.min(targetBuyHigh * 0.965, bestFloor * 0.975)),
    );
    distanceToTargetPct = Number((((targetBuyHigh - price) / price) * 100).toFixed(1));
  }

  let radarStatus: EquityInvestmentEvaluation["radarStatus"] = "MONITOR";
  if (isBuyNow) {
    radarStatus = "BUY_NOW";
  } else if (isSellZone) {
    radarStatus = "SELL_ZONE";
  } else if (distanceToTargetPct <= -2.0 && distanceToTargetPct >= -22.0) {
    radarStatus = "ON_RADAR";
  }

  const anchorSummary =
    belowAnchors
      .slice(0, 2)
      .map((a) => a.label)
      .join(" y ") || `soporte estimado ($${round2(bestFloor)})`;

  const watchReason =
    radarStatus === "BUY_NOW"
      ? `Ya está en zona de oportunidad ($${targetBuyLow}–$${targetBuyHigh} USD).`
      : radarStatus === "ON_RADAR"
        ? `Esperando corrección de ${distanceToTargetPct}% hacia $${targetBuyLow}–$${targetBuyHigh} USD (${anchorSummary}).`
        : radarStatus === "SELL_ZONE"
          ? `Extendida cerca de resistencia macro ($${round2(macroResistance)}); zona ideal para asegurar ganancias.`
          : `Lejos de soporte (${distanceToTargetPct}%); esperando retroceso hacia ${anchorSummary}.`;

  return {
    symbol,
    displayName,
    action,
    score: topScore,
    triggered,
    currentPrice: round2(price),
    entryZoneLow,
    entryZoneHigh,
    stopLoss,
    takeProfit,
    riskRewardRatio,
    high52w: round2(high52w),
    low52w: round2(low52w),
    drawdownFrom52wHighPct,
    range52wPercentile,
    dailyRsi14: dailyRsi14 !== null ? Number(dailyRsi14.toFixed(1)) : null,
    weeklyRsi14: weeklyRsi14 !== null ? Number(weeklyRsi14.toFixed(1)) : null,
    ema200Daily: ema200Daily !== null ? round2(ema200Daily) : null,
    wma200Daily: wma200Daily !== null ? round2(wma200Daily) : null,
    ema50Weekly: ema50Weekly !== null ? round2(ema50Weekly) : null,
    macroSupport: round2(macroSupport),
    macroResistance: round2(macroResistance),
    annualPoc: vp ? round2(vp.poc) : null,
    annualVal: vp ? round2(vp.val) : null,
    annualVah: vp ? round2(vp.vah) : null,
    valuationLabel,
    radarStatus,
    targetBuyLow,
    targetBuyHigh,
    distanceToTargetPct,
    watchReason,
    investmentThesis,
    reasons: [investmentThesis, ...reasons],
    candleTimestamp: last.time,
  };
}
