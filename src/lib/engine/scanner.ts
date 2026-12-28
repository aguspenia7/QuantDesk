import { ensureSqliteWal, prisma } from "@/lib/db";
import { fetchBinanceCandles } from "@/lib/market/binance";
import { calculateCedearPriceArs } from "@/lib/market/cedears";
import { getCclRate } from "@/lib/market/dolarapi";
import { fetchStockPerpCandles } from "@/lib/market/stock-perps";
import { fetchYahooCandles, fetchYahooQuotes } from "@/lib/market/yahoo";
import { evaluateEquityInvestment } from "@/lib/quant/equity-investment";
import { getHistoricalEdgeForPair } from "@/lib/quant/historical-edge";
import { computeTechnicalAnalysis } from "@/lib/quant";
import { evaluateConfluenceSignal } from "@/lib/quant/signals";
import {
  formatNewSignalTelegramHtml,
  sendTelegramMessage,
} from "@/lib/notifications/telegram";
import { MarketType, SignalType, Timeframe } from "@/lib/types";
import { publishTerminalEvent, SignalEventPayload } from "./event-bus";

export interface RadarEntry {
  assetId: string;
  symbol: string;
  displayName: string;
  market: MarketType;
  timeframe: Timeframe;
  currency: "USDT" | "USD" | "ARS";
  price: number;
  signalType: SignalType;
  score: number;
  bullishScore: number;
  bearishScore: number;
  triggered: boolean;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  rsi14: number | null;
  ema200: number | null;
  wma200: number | null;
  trendBias: "BULLISH" | "BEARISH" | "NEUTRAL";
  reasons: string[];
  hasActiveSignal: boolean;
  // Optional Macro Equity fields (for USA / CEDEAR real equities)
  entryZoneLow?: number | null;
  entryZoneHigh?: number | null;
  valuationLabel?: string | null;
  drawdownFrom52wHighPct?: number | null;
}

export interface ScanOptions {
  timeframes?: Timeframe[];
  market?: MarketType | "ALL";
  minScoreOverride?: number;
  persistSignals?: boolean;
  silent?: boolean;
  /** Limits scan to top liquid futures & equities so serverless cloud runs complete < 6s */
  prioritySymbolsOnly?: boolean;
}

export interface ScanResult {
  scannedCount: number;
  createdSignals: SignalEventPayload[];
  radar: RadarEntry[];
  scannedAt: string;
}

type LeaderDirection = "BULLISH" | "BEARISH" | "NEUTRAL";

function roundForCurrency(val: number, currency: "USDT" | "USD" | "ARS"): number {
  if (currency === "ARS" || val >= 100) return Number(val.toFixed(2));
  if (val >= 1) return Number(val.toFixed(4));
  return Number(val.toFixed(6));
}

export async function scanMarketsForSignals(
  options: ScanOptions = {},
): Promise<ScanResult> {
  await ensureSqliteWal();

  const config = await prisma.appConfig.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });

  let enabledTimeframes: Timeframe[] = ["15m", "1h", "4h"];
  try {
    const parsed = JSON.parse(config.enabledTimeframes) as Timeframe[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      // Quality over quantity: never spam 1m/5m during automated scans
      const cleanTfs = parsed.filter((t) => t !== "1m" && t !== "5m");
      enabledTimeframes = cleanTfs.length > 0 ? cleanTfs : ["15m", "1h", "4h"];
    }
  } catch {
    // Use default
  }

  const timeframes = options.timeframes?.length ? options.timeframes : enabledTimeframes;
  const minScore = Math.max(84, options.minScoreOverride ?? config.minConfluenceScore);
  const defaultRR = config.defaultRiskReward || 1.5;
  const persistSignals = options.persistSignals ?? true;
  const silent = options.silent ?? false;

  const whereMarket =
    options.market && options.market !== "ALL"
      ? { isActive: true, market: options.market }
      : { isActive: true };

  const rawAssets = await prisma.asset.findMany({
    where: whereMarket,
    orderBy: [{ market: "asc" }, { symbol: "asc" }],
  });

  const PRIORITY_SCAN_SYMBOLS = new Set([
    "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT",
    "NVDA-PERP", "TSLA-PERP", "META-PERP", "AAPL-PERP", "MSFT-PERP",
    "AMZN-PERP", "GOOGL-PERP", "AMD-PERP", "PLTR-PERP", "MU-PERP",
    "SPY-PERP", "QQQ-PERP",
    "NVDA", "META", "GOOGL", "AAPL", "MSFT", "AMZN", "TSLA", "SPY", "QQQ",
  ]);

  const scopedAssets = options.prioritySymbolsOnly
    ? rawAssets.filter((a) => PRIORITY_SCAN_SYMBOLS.has(a.symbol))
    : rawAssets;

  // Separate TWO worlds cleanly:
  // 1) Tactical Futures (CRYPTO + STOCK_FUTURES): SMC >80 on intraday/swing timeframes (1m..1d)
  // 2) Real Equities Investment (USA + CEDEAR): Deep Macro Daily/Weekly engine ONLY (never 5m/15m noise!)
  const futuresAssets = scopedAssets
    .filter((a) => a.market === "CRYPTO" || a.market === "STOCK_FUTURES")
    .sort((a, b) => {
      const prio = (sym: string) =>
        sym === "BTCUSDT" ? 0 : sym === "SPY-PERP" ? 1 : 2;
      return prio(a.symbol) - prio(b.symbol);
    });

  const realEquityAssets = scopedAssets.filter(
    (a) => a.market === "USA" || a.market === "CEDEAR",
  );

  const activeSignals = await prisma.signal.findMany({
    where: { status: "ACTIVE" },
    select: { assetId: true, symbol: true, timeframe: true, type: true },
  });

  const activeAssetTfSet = new Set(
    activeSignals.map((s) => `${s.assetId}:${s.timeframe}`),
  );

  // 3-hour per-(asset, timeframe) cooldown so the same symbol never spams repeated alerts
  const cooldownCutoff = new Date(Date.now() - 3 * 60 * 60_000);
  const recentSignals = await prisma.signal.findMany({
    where: { createdAt: { gte: cooldownCutoff } },
    select: { assetId: true, timeframe: true },
  });
  const recentCooldownSet = new Set(
    recentSignals.map((s) => `${s.assetId}:${s.timeframe}`),
  );

  // Pre-fetch Yahoo reference prices for Stock Futures so 24/7 Perps never suffer crypto-ticker price collisions
  const stockPerpTickers = Array.from(
    new Set(
      futuresAssets
        .filter((a) => a.market === "STOCK_FUTURES")
        .map((a) => (a.baseSymbol || a.symbol.replace(/-PERP$/, "")).toUpperCase()),
    ),
  );
  const yahooRefQuotes: Record<string, { price?: number }> =
    stockPerpTickers.length > 0
      ? await fetchYahooQuotes(stockPerpTickers).catch(
          (): Record<string, { price?: number }> => ({}),
        )
      : {};
  const yahooRefPriceMap: Record<string, number> = {};
  for (const [k, v] of Object.entries(yahooRefQuotes)) {
    if (v && typeof v.price === "number" && v.price > 0) {
      yahooRefPriceMap[k.toUpperCase()] = v.price;
    }
  }

  // Track active market leaders to forbid contradictory signals
  const activeBtcByTf = new Map<string, LeaderDirection>();
  let activeBtcAny: LeaderDirection = "NEUTRAL";
  const activeSpyByTf = new Map<string, LeaderDirection>();
  let activeSpyAny: LeaderDirection = "NEUTRAL";

  for (const s of activeSignals) {
    const dir: LeaderDirection =
      s.type === "SHORT" || s.type === "VENTA" ? "BEARISH" : "BULLISH";
    if (s.symbol === "BTCUSDT") {
      activeBtcByTf.set(s.timeframe, dir);
      activeBtcAny = dir;
    }
    if (s.symbol === "SPY-PERP" || s.symbol === "SPY") {
      activeSpyByTf.set(s.timeframe, dir);
      activeSpyAny = dir;
    }
  }

  const hasCedears = realEquityAssets.some((a) => a.market === "CEDEAR");
  const ccl = hasCedears ? await getCclRate() : null;
  const cclRate = ccl?.venta ?? null;

  const candleMemo = new Map<string, Promise<Awaited<ReturnType<typeof fetchYahooCandles>>>>();

  const getCandlesForAsset = (
    market: MarketType,
    symbol: string,
    baseSymbol: string | null,
    tf: Timeframe,
    limit = 350,
  ) => {
    if (market === "CRYPTO") {
      const key = `CRYPTO:${symbol}:${tf}:${limit}`;
      if (!candleMemo.has(key)) {
        candleMemo.set(key, fetchBinanceCandles(symbol, tf, limit));
      }
      return candleMemo.get(key)!;
    }
    if (market === "STOCK_FUTURES") {
      const ticker = (baseSymbol || symbol.replace(/-PERP$/, "")).toUpperCase();
      const key = `PERP:${ticker}:${tf}:${limit}`;
      if (!candleMemo.has(key)) {
        const refPx = yahooRefPriceMap[ticker];
        candleMemo.set(
          key,
          fetchStockPerpCandles(ticker, tf, limit, refPx).then((res) =>
            res && res.candles.length >= 35
              ? res.candles
              : fetchYahooCandles(ticker, tf, limit),
          ),
        );
      }
      return candleMemo.get(key)!;
    }
    const ticker =
      market === "CEDEAR"
        ? baseSymbol || symbol.replace(".CEDEAR", "")
        : symbol;
    const key = `USA:${ticker}:${tf}:${limit}`;
    if (!candleMemo.has(key)) {
      candleMemo.set(key, fetchYahooCandles(ticker, tf, limit));
    }
    return candleMemo.get(key)!;
  };

  const radar: RadarEntry[] = [];
  const createdSignals: SignalEventPayload[] = [];

  const BATCH_SIZE = 4;

  // =========================================================
  // WORLD 1: TACTICAL FUTURES (CRYPTO + STOCK_FUTURES on Bybit)
  // =========================================================
  for (const tf of timeframes) {
    let btcRegime: LeaderDirection = activeBtcByTf.get(tf) ?? activeBtcAny;
    let spyPerpRegime: LeaderDirection = activeSpyByTf.get(tf) ?? activeSpyAny;

    // Evaluate BTCUSDT leader regime first for CRYPTO
    if (futuresAssets.some((a) => a.market === "CRYPTO")) {
      try {
        const btcCandles = await getCandlesForAsset("CRYPTO", "BTCUSDT", null, tf);
        if (btcCandles && btcCandles.length >= 35) {
          const btcEval = evaluateConfluenceSignal(btcCandles, "CRYPTO", tf, {
            minScore,
            defaultRiskReward: defaultRR,
          });
          if (btcEval.best?.triggered) {
            btcRegime = btcEval.best.direction;
            activeBtcByTf.set(tf, btcRegime);
          } else if (btcRegime === "NEUTRAL") {
            if (
              btcEval.bullishScore >= btcEval.bearishScore + 12 ||
              (btcEval.analysis.latest.trendBias === "BULLISH" &&
                btcEval.bullishScore > btcEval.bearishScore)
            ) {
              btcRegime = "BULLISH";
            } else if (
              btcEval.bearishScore >= btcEval.bullishScore + 12 ||
              (btcEval.analysis.latest.trendBias === "BEARISH" &&
                btcEval.bearishScore > btcEval.bullishScore)
            ) {
              btcRegime = "BEARISH";
            }
          }
        }
      } catch {
        // Fallback
      }
    }

    // Evaluate SPY leader regime first for STOCK_FUTURES (Equity Perpetuals)
    if (futuresAssets.some((a) => a.market === "STOCK_FUTURES")) {
      try {
        const spyCandles = await getCandlesForAsset("STOCK_FUTURES", "SPY-PERP", "SPY", tf);
        if (spyCandles && spyCandles.length >= 35) {
          const spyEval = evaluateConfluenceSignal(spyCandles, "STOCK_FUTURES", tf, {
            minScore,
            defaultRiskReward: defaultRR,
          });
          if (spyEval.best?.triggered) {
            spyPerpRegime = spyEval.best.direction;
            activeSpyByTf.set(tf, spyPerpRegime);
          } else if (spyPerpRegime === "NEUTRAL") {
            if (
              spyEval.bullishScore >= spyEval.bearishScore + 12 ||
              (spyEval.analysis.latest.trendBias === "BULLISH" &&
                spyEval.bullishScore > spyEval.bearishScore)
            ) {
              spyPerpRegime = "BULLISH";
            } else if (
              spyEval.bearishScore >= spyEval.bullishScore + 12 ||
              (spyEval.analysis.latest.trendBias === "BEARISH" &&
                spyEval.bearishScore > spyEval.bullishScore)
            ) {
              spyPerpRegime = "BEARISH";
            }
          }
        }
      } catch {
        // Fallback
      }
    }

    for (let i = 0; i < futuresAssets.length; i += BATCH_SIZE) {
      const batch = futuresAssets.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (asset) => {
          const market = asset.market as MarketType;
          const candles = await getCandlesForAsset(market, asset.symbol, asset.baseSymbol, tf);
          if (!candles || candles.length < 30) return;

          const evalRes = evaluateConfluenceSignal(candles, market, tf, {
            minScore,
            defaultRiskReward: defaultRR,
          });
          const best = evalRes.best;
          if (!best) return;

          // Anti-contradiction correlation gates:
          // - Crypto altcoins follow BTCUSDT regime
          // - Equity perpetuals follow SPY-PERP regime
          let blockedByLeader = false;
          const reasonsList = [...best.reasons];

          if (market === "CRYPTO" && asset.symbol !== "BTCUSDT" && btcRegime !== "NEUTRAL") {
            if (best.direction !== btcRegime) {
              blockedByLeader = true;
            } else {
              reasonsList.push(
                `Alineado con régimen líder de BTCUSDT (${btcRegime === "BULLISH" ? "alcista" : "bajista"})`,
              );
            }
          }

          if (
            market === "STOCK_FUTURES" &&
            asset.symbol !== "SPY-PERP" &&
            spyPerpRegime !== "NEUTRAL"
          ) {
            if (best.direction !== spyPerpRegime) {
              blockedByLeader = true;
            } else {
              reasonsList.push(
                `Alineado con régimen S&P 500 (SPY-PERP ${spyPerpRegime === "BULLISH" ? "alcista" : "bajista"})`,
              );
            }
          }

          const effectiveTriggered = best.triggered && !blockedByLeader;
          const hasActive = activeAssetTfSet.has(`${asset.id}:${tf}`);

          radar.push({
            assetId: asset.id,
            symbol: asset.symbol,
            displayName: asset.displayName,
            market,
            timeframe: tf,
            currency: "USDT",
            price: best.entryPrice,
            signalType: best.signalType,
            score: best.score,
            bullishScore: evalRes.bullishScore,
            bearishScore: evalRes.bearishScore,
            triggered: effectiveTriggered,
            entryPrice: best.entryPrice,
            stopLoss: best.stopLoss,
            takeProfit: best.takeProfit,
            riskRewardRatio: best.riskRewardRatio,
            rsi14: best.snapshot.rsi14,
            ema200: best.snapshot.ema200,
            wma200: best.snapshot.wma200,
            trendBias: best.snapshot.trendBias,
            reasons: blockedByLeader
              ? [
                  `Bloqueada por contradicción con líder (${market === "CRYPTO" ? "BTCUSDT" : "SPY-PERP"})`,
                  ...reasonsList,
                ]
              : reasonsList,
            hasActiveSignal: hasActive,
          });

          if (!persistSignals || !effectiveTriggered) return;

          const assetTfKey = `${asset.id}:${tf}`;
          if (activeAssetTfSet.has(assetTfKey) || recentCooldownSet.has(assetTfKey)) return;

          // Higher-Timeframe (HTF) Trend Alignment Gate:
          // Never open 15m against 1h trend, or 1h against 4h trend!
          const htfMap: Partial<Record<Timeframe, Timeframe>> = {
            "5m": "15m",
            "15m": "1h",
            "1h": "4h",
            "4h": "1d",
          };
          const higherTf = htfMap[tf];
          if (higherTf) {
            try {
              const htfCandles = await getCandlesForAsset(market, asset.symbol, asset.baseSymbol, higherTf, 260);
              if (htfCandles && htfCandles.length >= 60) {
                const htfAnalysis = computeTechnicalAnalysis(htfCandles.slice(0, -1));
                const htfBias = htfAnalysis.latest.trendBias;
                if (htfBias !== "NEUTRAL" && htfBias !== best.direction) {
                  return; // Blocked: fighting higher-timeframe institutional trend
                }
                if (htfBias === best.direction) {
                  reasonsList.push(
                    `Tendencia mayor (${higherTf}) confirmada ${htfBias === "BULLISH" ? "alcista" : "bajista"}`,
                  );
                }
              }
            } catch {
              // Non-fatal
            }
          }

          // Historical Backtest Edge Gate + Stats Enrichment:
          // Checks real historical Win Rate & Return for THIS exact symbol + timeframe!
          const histEdge = await getHistoricalEdgeForPair(
            asset.symbol,
            market,
            asset.baseSymbol,
            tf,
            { defaultRiskReward: defaultRR },
          );

          if (histEdge && !histEdge.passesQualityGate) {
            // Quality over quantity: reject combos where historical Win Rate / Return is losing!
            return;
          }
          if ((!histEdge || histEdge.totalTrades < 4) && best.score < 88) {
            // Without proven historical sample, require ultra-high sniper score (>= 88)
            return;
          }

          if (histEdge && histEdge.totalTrades > 0) {
            reasonsList.unshift(
              `Histórico ${asset.symbol} (${histEdge.timeframe}): ${histEdge.winRate.toFixed(1)}% Win Rate · ${histEdge.totalReturnPct >= 0 ? "+" : ""}${histEdge.totalReturnPct.toFixed(1)}% retorno (${histEdge.totalTrades} ops · PF ${histEdge.profitFactor})`,
            );
          }

          const candleDate = new Date(best.candleTimestamp * 1000);
          const sameCandleExists = await prisma.signal.findFirst({
            where: {
              assetId: asset.id,
              timeframe: tf,
              candleTimestamp: candleDate,
            },
            select: { id: true },
          });
          if (sameCandleExists) return;

          const enrichedSnapshot = {
            ...best.snapshot,
            historicalEdge: histEdge
              ? {
                  winRate: histEdge.winRate,
                  totalReturnPct: histEdge.totalReturnPct,
                  profitFactor: histEdge.profitFactor,
                  totalTrades: histEdge.totalTrades,
                  periodDays: histEdge.periodDays,
                  grade: histEdge.grade,
                }
              : null,
          };

          const created = await prisma.signal.create({
            data: {
              assetId: asset.id,
              symbol: asset.symbol,
              market,
              timeframe: tf,
              type: best.signalType,
              status: "ACTIVE",
              score: best.score,
              entryPrice: best.entryPrice,
              stopLoss: best.stopLoss,
              takeProfit: best.takeProfit,
              riskRewardRatio: best.riskRewardRatio,
              currency: "USDT",
              reasons: JSON.stringify(reasonsList),
              indicatorsSnapshot: JSON.stringify(enrichedSnapshot),
              candleTimestamp: candleDate,
              notifiedTelegram: false,
            },
          });

          activeAssetTfSet.add(assetTfKey);
          recentCooldownSet.add(assetTfKey);
          if (asset.symbol === "BTCUSDT") {
            btcRegime = best.direction;
            activeBtcByTf.set(tf, best.direction);
          }
          if (asset.symbol === "SPY-PERP") {
            spyPerpRegime = best.direction;
            activeSpyByTf.set(tf, best.direction);
          }

          const eventPayload: SignalEventPayload = {
            id: created.id,
            symbol: created.symbol,
            market: created.market,
            timeframe: created.timeframe,
            type: created.type,
            status: created.status,
            score: created.score,
            entryPrice: created.entryPrice,
            stopLoss: created.stopLoss,
            takeProfit: created.takeProfit,
            currency: created.currency,
            reasons: reasonsList,
            historicalEdge: enrichedSnapshot.historicalEdge,
            createdAt: created.createdAt.toISOString(),
          };

          createdSignals.push(eventPayload);

          if (!silent) {
            publishTerminalEvent({ kind: "signal_created", data: eventPayload });
            if (config.telegramEnabled && config.telegramBotToken && config.telegramChatId) {
              const html = formatNewSignalTelegramHtml(eventPayload);
              const sent = await sendTelegramMessage(
                config.telegramBotToken,
                config.telegramChatId,
                html,
                created.id,
              );
              if (sent.ok) {
                await prisma.signal
                  .update({ where: { id: created.id }, data: { notifiedTelegram: true } })
                  .catch(() => {});
              }
            }
          }
        }),
      );
    }
  }

  // =========================================================
  // WORLD 2: REAL EQUITIES & CEDEARS (DEEP MACRO DAILY/WEEKLY ONLY — NEVER 5m/15m NOISE!)
  // =========================================================
  if (realEquityAssets.length > 0) {
    const macroTf: Timeframe = "1d";
    const equityMinScore = Math.max(74, Math.min(82, minScore - 4));

    for (let i = 0; i < realEquityAssets.length; i += BATCH_SIZE) {
      const batch = realEquityAssets.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (asset) => {
          const market = asset.market as MarketType;
          const currency = asset.currency as "USD" | "ARS";
          const underlyingTicker =
            market === "CEDEAR"
              ? asset.baseSymbol || asset.symbol.replace(".CEDEAR", "")
              : asset.symbol;

          const dailyCandles = await getCandlesForAsset(
            market,
            asset.symbol,
            asset.baseSymbol,
            "1d",
            600,
          );
          if (!dailyCandles || dailyCandles.length < 90) return;

          const macroEval = evaluateEquityInvestment(
            dailyCandles,
            underlyingTicker,
            asset.displayName,
            { minScore: equityMinScore },
          );
          if (!macroEval) return;

          const cedearConversionAvailable =
            market === "CEDEAR" && cclRate && asset.cedearRatio && asset.cedearRatio > 0;

          const conv = (usdVal: number) =>
            cedearConversionAvailable && cclRate && asset.cedearRatio
              ? roundForCurrency(calculateCedearPriceArs(usdVal, cclRate, asset.cedearRatio), "ARS")
              : roundForCurrency(usdVal, "USD");

          const entryPrice = conv(macroEval.currentPrice);
          const stopLoss = conv(macroEval.stopLoss);
          const takeProfit = conv(macroEval.takeProfit);
          const entryZoneLow = conv(macroEval.entryZoneLow);
          const entryZoneHigh = conv(macroEval.entryZoneHigh);
          const ema200Display =
            macroEval.ema200Daily !== null ? conv(macroEval.ema200Daily) : null;
          const wma200Display =
            macroEval.wma200Daily !== null ? conv(macroEval.wma200Daily) : null;

          const effectiveCurrency: "USD" | "ARS" =
            market === "CEDEAR" && !cedearConversionAvailable ? "USD" : currency;

          const hasActive = activeAssetTfSet.has(`${asset.id}:${macroTf}`);
          const reasonsList = [...macroEval.reasons];
          if (cedearConversionAvailable && cclRate && asset.cedearRatio) {
            reasonsList.push(
              `Rango sugerido en ARS (CEDEAR ${asset.cedearRatio}:1 · CCL $${cclRate.toFixed(2)}): $${entryZoneLow.toLocaleString("es-AR")} – $${entryZoneHigh.toLocaleString("es-AR")} ARS`,
            );
          }

          radar.push({
            assetId: asset.id,
            symbol: asset.symbol,
            displayName: asset.displayName,
            market,
            timeframe: macroTf,
            currency: effectiveCurrency,
            price: entryPrice,
            signalType: macroEval.action,
            score: macroEval.score,
            bullishScore: macroEval.action === "COMPRA" ? macroEval.score : 100 - macroEval.score,
            bearishScore: macroEval.action === "VENTA" ? macroEval.score : 100 - macroEval.score,
            triggered: macroEval.triggered,
            entryPrice,
            stopLoss,
            takeProfit,
            riskRewardRatio: macroEval.riskRewardRatio,
            rsi14: macroEval.dailyRsi14,
            ema200: ema200Display,
            wma200: wma200Display,
            trendBias:
              macroEval.ema200Daily !== null
                ? macroEval.currentPrice >= macroEval.ema200Daily
                  ? "BULLISH"
                  : "BEARISH"
                : "NEUTRAL",
            reasons: reasonsList,
            hasActiveSignal: hasActive,
            entryZoneLow,
            entryZoneHigh,
            valuationLabel: macroEval.valuationLabel,
            drawdownFrom52wHighPct: macroEval.drawdownFrom52wHighPct,
          });

          if (!persistSignals || !macroEval.triggered) return;

          const assetTfKey = `${asset.id}:${macroTf}`;
          if (activeAssetTfSet.has(assetTfKey)) return;

          const candleDate = new Date(macroEval.candleTimestamp * 1000);
          const sameCandleExists = await prisma.signal.findFirst({
            where: {
              assetId: asset.id,
              timeframe: macroTf,
              candleTimestamp: candleDate,
            },
            select: { id: true },
          });
          if (sameCandleExists) return;

          const snapshotPayload = {
            rsi14: macroEval.dailyRsi14,
            weeklyRsi14: macroEval.weeklyRsi14,
            ema200: macroEval.ema200Daily,
            wma200: macroEval.wma200Daily,
            ema50Weekly: macroEval.ema50Weekly,
            nearestSupport: macroEval.macroSupport,
            nearestResistance: macroEval.macroResistance,
            poc: macroEval.annualPoc,
            vah: macroEval.annualVah,
            val: macroEval.annualVal,
            high52w: macroEval.high52w,
            low52w: macroEval.low52w,
            drawdownFrom52wHighPct: macroEval.drawdownFrom52wHighPct,
            range52wPercentile: macroEval.range52wPercentile,
            valuationLabel: macroEval.valuationLabel,
            entryZoneLow,
            entryZoneHigh,
            underlyingUsdEntryZoneLow: macroEval.entryZoneLow,
            underlyingUsdEntryZoneHigh: macroEval.entryZoneHigh,
            investmentThesis: macroEval.investmentThesis,
            cclRate: cedearConversionAvailable ? cclRate : null,
            cedearRatio: asset.cedearRatio,
            underlyingUsdEntry: market === "CEDEAR" ? macroEval.currentPrice : null,
            underlyingUsdStopLoss: market === "CEDEAR" ? macroEval.stopLoss : null,
            underlyingUsdTakeProfit: market === "CEDEAR" ? macroEval.takeProfit : null,
          };

          const created = await prisma.signal.create({
            data: {
              assetId: asset.id,
              symbol: asset.symbol,
              market,
              timeframe: macroTf,
              type: macroEval.action,
              status: "ACTIVE",
              score: macroEval.score,
              entryPrice,
              stopLoss,
              takeProfit,
              riskRewardRatio: macroEval.riskRewardRatio,
              currency: effectiveCurrency,
              reasons: JSON.stringify(reasonsList),
              indicatorsSnapshot: JSON.stringify(snapshotPayload),
              candleTimestamp: candleDate,
              notifiedTelegram: false,
            },
          });

          activeAssetTfSet.add(assetTfKey);

          const eventPayload: SignalEventPayload = {
            id: created.id,
            symbol: created.symbol,
            market: created.market,
            timeframe: created.timeframe,
            type: created.type,
            status: created.status,
            score: created.score,
            entryPrice: created.entryPrice,
            stopLoss: created.stopLoss,
            takeProfit: created.takeProfit,
            currency: created.currency,
            reasons: reasonsList,
            createdAt: created.createdAt.toISOString(),
          };

          createdSignals.push(eventPayload);

          if (!silent) {
            publishTerminalEvent({ kind: "signal_created", data: eventPayload });
            if (config.telegramEnabled && config.telegramBotToken && config.telegramChatId) {
              const html = formatNewSignalTelegramHtml(eventPayload);
              const sent = await sendTelegramMessage(
                config.telegramBotToken,
                config.telegramChatId,
                html,
                created.id,
              );
              if (sent.ok) {
                await prisma.signal
                  .update({ where: { id: created.id }, data: { notifiedTelegram: true } })
                  .catch(() => {});
              }
            }
          }
        }),
      );
    }
  }

  radar.sort((a, b) => b.score - a.score);
  const scannedAt = new Date().toISOString();

  publishTerminalEvent({
    kind: "engine_status",
    data: { lastScanAt: scannedAt, createdCount: createdSignals.length },
  });

  return {
    scannedCount: radar.length,
    createdSignals,
    radar,
    scannedAt,
  };
}
