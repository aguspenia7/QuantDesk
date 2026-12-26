import { Candle } from "@/lib/types";

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  type: "HIGH" | "LOW";
}

export interface StructureBreak {
  kind: "BOS" | "CHOCH";
  direction: "BULLISH" | "BEARISH";
  brokenLevel: number;
  breakIndex: number;
  breakTime: number;
  barsAgo: number;
}

export interface FairValueGap {
  direction: "BULLISH" | "BEARISH";
  low: number;
  high: number;
  createdIndex: number;
  createdTime: number;
  mitigated: boolean;
  /** True when price has closed completely across the FVG, turning it into an Inversion FVG (IFVG) */
  inverted: boolean;
  invertedIndex: number | null;
  invertedDirection: "BULLISH" | "BEARISH" | null;
}

export interface LiquiditySweep {
  direction: "BULLISH" | "BEARISH";
  sweptLevel: number;
  barsAgo: number;
}

export interface CandlePatternSignal {
  name: string;
  direction: "BULLISH" | "BEARISH";
  strength: "HIGH" | "MEDIUM";
}

export interface SmcAnalysisResult {
  marketStructure: "BULLISH" | "BEARISH" | "RANGING";
  recentSwingHigh: number | null;
  recentSwingLow: number | null;
  latestBreak: StructureBreak | null;
  activeBullishFvgs: FairValueGap[];
  activeBearishFvgs: FairValueGap[];
  activeBullishIfvgs: FairValueGap[];
  activeBearishIfvgs: FairValueGap[];
  inBullishFvg: FairValueGap | null;
  inBearishFvg: FairValueGap | null;
  inBullishIfvg: FairValueGap | null;
  inBearishIfvg: FairValueGap | null;
  liquiditySweep: LiquiditySweep | null;
  candlePattern: CandlePatternSignal | null;
}

/**
 * Smart Money Concepts (SMC) + Institutional Price Action Detector:
 * - Swing High / Swing Low structural mapping
 * - BOS (Break of Structure) & CHoCH (Change of Character)
 * - FVG (Fair Value Gap) & IFVG (Inversion Fair Value Gap)
 * - Liquidity Sweeps (Stop Hunts)
 * - High-probability Candlestick Patterns (Engulfing, Pin Bar, Morning/Evening Star, Displacement)
 */
export function analyzeSmartMoneyConcepts(
  candles: Candle[],
  atr: number,
  options: { lookback?: number; pivotWindow?: number } = {},
): SmcAnalysisResult {
  const { lookback = 120, pivotWindow = 3 } = options;

  const empty: SmcAnalysisResult = {
    marketStructure: "RANGING",
    recentSwingHigh: null,
    recentSwingLow: null,
    latestBreak: null,
    activeBullishFvgs: [],
    activeBearishFvgs: [],
    activeBullishIfvgs: [],
    activeBearishIfvgs: [],
    inBullishFvg: null,
    inBearishFvg: null,
    inBullishIfvg: null,
    inBearishIfvg: null,
    liquiditySweep: null,
    candlePattern: null,
  };

  if (candles.length < pivotWindow * 2 + 6) return empty;

  const slice = candles.length > lookback ? candles.slice(-lookback) : candles;
  const n = slice.length;
  const lastIdx = n - 1;
  const last = slice[lastIdx];
  const prev = slice[lastIdx - 1];
  const safeAtr = Math.max(atr, last.close * 0.003);

  // 1. Detect confirmed Swing Highs and Swing Lows
  const swingHighs: SwingPoint[] = [];
  const swingLows: SwingPoint[] = [];

  for (let i = pivotWindow; i < n - pivotWindow; i++) {
    const c = slice[i];
    let isHigh = true;
    let isLow = true;
    for (let j = 1; j <= pivotWindow; j++) {
      if (slice[i - j].high >= c.high || slice[i + j].high > c.high) isHigh = false;
      if (slice[i - j].low <= c.low || slice[i + j].low < c.low) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) swingHighs.push({ index: i, time: c.time, price: c.high, type: "HIGH" });
    if (isLow) swingLows.push({ index: i, time: c.time, price: c.low, type: "LOW" });
  }

  const lastSH = swingHighs[swingHighs.length - 1] ?? null;
  const prevSH = swingHighs[swingHighs.length - 2] ?? null;
  const lastSL = swingLows[swingLows.length - 1] ?? null;
  const prevSL = swingLows[swingLows.length - 2] ?? null;

  // Determine structural trend from HH/HL vs LH/LL
  let marketStructure: "BULLISH" | "BEARISH" | "RANGING" = "RANGING";
  if (lastSH && prevSH && lastSL && prevSL) {
    if (lastSH.price > prevSH.price && lastSL.price > prevSL.price) {
      marketStructure = "BULLISH";
    } else if (lastSH.price < prevSH.price && lastSL.price < prevSL.price) {
      marketStructure = "BEARISH";
    }
  }

  // 2. Detect recent BOS (Break of Structure) or CHoCH (Change of Character)
  // Scan the last 10 bars for a clean candle-close break of the most recent prior swing
  let latestBreak: StructureBreak | null = null;
  const breakScanStart = Math.max(pivotWindow + 1, n - 10);

  for (let i = lastIdx; i >= breakScanStart; i--) {
    const bar = slice[i];
    const prevBar = slice[i - 1];

    // Most recent swing high strictly formed before bar i
    const priorSH = [...swingHighs].reverse().find((s) => s.index < i - 1);
    const priorSL = [...swingLows].reverse().find((s) => s.index < i - 1);

    if (priorSH && prevBar.close <= priorSH.price && bar.close > priorSH.price) {
      // Did structure previously have Lower Highs? If so, this upward break is a CHoCH; otherwise BOS
      const priorPriorSH = [...swingHighs].reverse().find((s) => s.index < priorSH.index);
      const wasDowntrend =
        (priorPriorSH && priorSH.price < priorPriorSH.price) || marketStructure === "BEARISH";
      latestBreak = {
        kind: wasDowntrend ? "CHOCH" : "BOS",
        direction: "BULLISH",
        brokenLevel: priorSH.price,
        breakIndex: i,
        breakTime: bar.time,
        barsAgo: lastIdx - i,
      };
      break;
    }

    if (priorSL && prevBar.close >= priorSL.price && bar.close < priorSL.price) {
      const priorPriorSL = [...swingLows].reverse().find((s) => s.index < priorSL.index);
      const wasUptrend =
        (priorPriorSL && priorSL.price > priorPriorSL.price) || marketStructure === "BULLISH";
      latestBreak = {
        kind: wasUptrend ? "CHOCH" : "BOS",
        direction: "BEARISH",
        brokenLevel: priorSL.price,
        breakIndex: i,
        breakTime: bar.time,
        barsAgo: lastIdx - i,
      };
      break;
    }
  }

  // 3. Detect Fair Value Gaps (FVG) & Inversion Fair Value Gaps (IFVG)
  const minGapSize = safeAtr * 0.22;
  const fvgScanStart = Math.max(2, n - 65);
  const allFvgs: FairValueGap[] = [];

  for (let i = fvgScanStart; i < n; i++) {
    const c0 = slice[i - 2];
    const c2 = slice[i];

    // Bullish FVG: c0.high < c2.low
    if (c2.low - c0.high >= minGapSize) {
      const low = c0.high;
      const high = c2.low;
      let mitigated = false;
      let inverted = false;
      let invertedIndex: number | null = null;

      for (let k = i + 1; k < n; k++) {
        if (slice[k].low <= high) mitigated = true;
        // Full close below FVG bottom invalidates bullish FVG -> becomes Bearish IFVG
        if (!inverted && slice[k].close < low) {
          inverted = true;
          invertedIndex = k;
        } else if (inverted && slice[k].close > high) {
          // Re-invalidated back up -> discard
          inverted = false;
          invertedIndex = null;
          mitigated = true;
        }
      }

      allFvgs.push({
        direction: "BULLISH",
        low,
        high,
        createdIndex: i,
        createdTime: c2.time,
        mitigated,
        inverted,
        invertedIndex,
        invertedDirection: inverted ? "BEARISH" : null,
      });
    }

    // Bearish FVG: c0.low > c2.high
    if (c0.low - c2.high >= minGapSize) {
      const low = c2.high;
      const high = c0.low;
      let mitigated = false;
      let inverted = false;
      let invertedIndex: number | null = null;

      for (let k = i + 1; k < n; k++) {
        if (slice[k].high >= low) mitigated = true;
        // Full close above FVG top invalidates bearish FVG -> becomes Bullish IFVG
        if (!inverted && slice[k].close > high) {
          inverted = true;
          invertedIndex = k;
        } else if (inverted && slice[k].close < low) {
          inverted = false;
          invertedIndex = null;
          mitigated = true;
        }
      }

      allFvgs.push({
        direction: "BEARISH",
        low,
        high,
        createdIndex: i,
        createdTime: c2.time,
        mitigated,
        inverted,
        invertedIndex,
        invertedDirection: inverted ? "BULLISH" : null,
      });
    }
  }

  const activeBullishFvgs = allFvgs
    .filter((f) => f.direction === "BULLISH" && !f.inverted)
    .slice(-5);
  const activeBearishFvgs = allFvgs
    .filter((f) => f.direction === "BEARISH" && !f.inverted)
    .slice(-5);

  // Recent IFVGs inverted within the last 18 bars are highest-value institutional flips
  const activeBullishIfvgs = allFvgs
    .filter(
      (f) =>
        f.inverted &&
        f.invertedDirection === "BULLISH" &&
        f.invertedIndex !== null &&
        lastIdx - f.invertedIndex <= 18,
    )
    .slice(-3);

  const activeBearishIfvgs = allFvgs
    .filter(
      (f) =>
        f.inverted &&
        f.invertedDirection === "BEARISH" &&
        f.invertedIndex !== null &&
        lastIdx - f.invertedIndex <= 18,
    )
    .slice(-3);

  const tol = safeAtr * 0.35;

  // Check if latest bar is tapping/bouncing from an active Bullish FVG or rejecting a Bearish FVG
  const inBullishFvg =
    [...activeBullishFvgs]
      .reverse()
      .find(
        (f) =>
          f.createdIndex < lastIdx &&
          last.low <= f.high + tol &&
          last.close >= f.low - tol * 0.25 &&
          last.close <= f.high + safeAtr * 1.1,
      ) ?? null;

  const inBearishFvg =
    [...activeBearishFvgs]
      .reverse()
      .find(
        (f) =>
          f.createdIndex < lastIdx &&
          last.high >= f.low - tol &&
          last.close <= f.high + tol * 0.25 &&
          last.close >= f.low - safeAtr * 1.1,
      ) ?? null;

  // Check if latest bar just created or is retesting a Bullish/Bearish IFVG
  const inBullishIfvg =
    [...activeBullishIfvgs]
      .reverse()
      .find(
        (f) =>
          (f.invertedIndex !== null && lastIdx - f.invertedIndex <= 3) ||
          (last.low <= f.high + tol && last.close >= f.low),
      ) ?? null;

  const inBearishIfvg =
    [...activeBearishIfvgs]
      .reverse()
      .find(
        (f) =>
          (f.invertedIndex !== null && lastIdx - f.invertedIndex <= 3) ||
          (last.high >= f.low - tol && last.close <= f.high),
      ) ?? null;

  // 4. Liquidity Sweep (Stop Hunt) detection on the last 3 bars
  let liquiditySweep: LiquiditySweep | null = null;
  for (let offset = 0; offset <= 2; offset++) {
    const idx = lastIdx - offset;
    if (idx < pivotWindow + 2) break;
    const bar = slice[idx];
    const priorLows = swingLows.filter((s) => s.index < idx - 1 && idx - s.index <= 40);
    const priorHighs = swingHighs.filter((s) => s.index < idx - 1 && idx - s.index <= 40);

    const sweptLow = priorLows.find((s) => bar.low < s.price && bar.close > s.price);
    if (sweptLow) {
      liquiditySweep = {
        direction: "BULLISH",
        sweptLevel: sweptLow.price,
        barsAgo: offset,
      };
      break;
    }
    const sweptHigh = priorHighs.find((s) => bar.high > s.price && bar.close < s.price);
    if (sweptHigh) {
      liquiditySweep = {
        direction: "BEARISH",
        sweptLevel: sweptHigh.price,
        barsAgo: offset,
      };
      break;
    }
  }

  // 5. High-Probability Candlestick Patterns on last closed candle
  let candlePattern: CandlePatternSignal | null = null;
  const cPrev2 = n >= 3 ? slice[lastIdx - 2] : null;
  const body = Math.abs(last.close - last.open);
  const range = Math.max(last.high - last.low, 1e-8);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const isBull = last.close > last.open;
  const isBear = last.close < last.open;

  const isBullEngulfing =
    isBull &&
    prev.close < prev.open &&
    last.close > prev.open &&
    last.open <= prev.close * 1.001 &&
    body >= Math.abs(prev.close - prev.open) * 1.05;

  const isBearEngulfing =
    isBear &&
    prev.close > prev.open &&
    last.close < prev.open &&
    last.open >= prev.close * 0.999 &&
    body >= Math.abs(prev.close - prev.open) * 1.05;

  const isHammerPinBar =
    lowerWick >= Math.max(body * 2.0, safeAtr * 0.45) &&
    upperWick <= range * 0.25 &&
    (last.close - last.low) / range >= 0.65;

  const isShootingStar =
    upperWick >= Math.max(body * 2.0, safeAtr * 0.45) &&
    lowerWick <= range * 0.25 &&
    (last.high - last.close) / range >= 0.65;

  const isMorningStar =
    cPrev2 !== null &&
    cPrev2.close < cPrev2.open &&
    Math.abs(prev.close - prev.open) < Math.abs(cPrev2.close - cPrev2.open) * 0.45 &&
    isBull &&
    last.close > (cPrev2.open + cPrev2.close) / 2;

  const isEveningStar =
    cPrev2 !== null &&
    cPrev2.close > cPrev2.open &&
    Math.abs(prev.close - prev.open) < Math.abs(cPrev2.close - cPrev2.open) * 0.45 &&
    isBear &&
    last.close < (cPrev2.open + cPrev2.close) / 2;

  const isBullDisplacement = isBull && body / range >= 0.65 && body >= safeAtr * 1.05;
  const isBearDisplacement = isBear && body / range >= 0.65 && body >= safeAtr * 1.05;

  if (isBullEngulfing) {
    candlePattern = { name: "Envolvente Alcista", direction: "BULLISH", strength: "HIGH" };
  } else if (isBearEngulfing) {
    candlePattern = { name: "Envolvente Bajista", direction: "BEARISH", strength: "HIGH" };
  } else if (isMorningStar) {
    candlePattern = { name: "Morning Star (Reversión 3 velas)", direction: "BULLISH", strength: "HIGH" };
  } else if (isEveningStar) {
    candlePattern = { name: "Evening Star (Reversión 3 velas)", direction: "BEARISH", strength: "HIGH" };
  } else if (isHammerPinBar) {
    candlePattern = { name: "Pin Bar / Martillo de rechazo", direction: "BULLISH", strength: "HIGH" };
  } else if (isShootingStar) {
    candlePattern = { name: "Shooting Star (Rechazo superior)", direction: "BEARISH", strength: "HIGH" };
  } else if (isBullDisplacement) {
    candlePattern = { name: "Vela de desplazamiento alcista", direction: "BULLISH", strength: "MEDIUM" };
  } else if (isBearDisplacement) {
    candlePattern = { name: "Vela de desplazamiento bajista", direction: "BEARISH", strength: "MEDIUM" };
  }

  return {
    marketStructure,
    recentSwingHigh: lastSH?.price ?? null,
    recentSwingLow: lastSL?.price ?? null,
    latestBreak,
    activeBullishFvgs,
    activeBearishFvgs,
    activeBullishIfvgs,
    activeBearishIfvgs,
    inBullishFvg,
    inBearishFvg,
    inBullishIfvg,
    inBearishIfvg,
    liquiditySweep,
    candlePattern,
  };
}
