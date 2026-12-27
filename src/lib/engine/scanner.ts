import { ensureSqliteWal, prisma } from "@/lib/db";
import { fetchBinanceCandles } from "@/lib/market/binance";
import { calculateCedearPriceArs } from "@/lib/market/cedears";
import { getCclRate } from "@/lib/market/dolarapi";
import { fetchYahooCandles } from "@/lib/market/yahoo";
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
}

export interface ScanOptions {
  timeframes?: Timeframe[];
  market?: MarketType | "ALL";
  minScoreOverride?: number;
  persistSignals?: boolean;
  /** If true, persists signals into DB and Notification Center without firing popup/Telegram burst */
  silent?: boolean;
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

  let enabledTimeframes: Timeframe[] = ["1h", "4h"];
  try {
    const parsed = JSON.parse(config.enabledTimeframes) as Timeframe[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      enabledTimeframes = parsed;
    }
  } catch {
    // Use default
  }

  const timeframes = options.timeframes?.length ? options.timeframes : enabledTimeframes;
  const minScore = options.minScoreOverride ?? config.minConfluenceScore;
  const defaultRR = config.defaultRiskReward || 1.8;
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

  // Always evaluate market leaders (BTCUSDT for Crypto, SPY for USA/CEDEARs) FIRST
  const assets = [...rawAssets].sort((a, b) => {
    const prio = (sym: string) => (sym === "BTCUSDT" ? 0 : sym === "SPY" ? 1 : 2);
    return prio(a.symbol) - prio(b.symbol);
  });

  const activeSignals = await prisma.signal.findMany({
    where: { status: "ACTIVE" },
    select: { assetId: true, symbol: true, timeframe: true, type: true },
  });

  // Strict exclusivity: at most ONE active signal per (assetId, timeframe)
  const activeAssetTfSet = new Set(
    activeSignals.map((s) => `${s.assetId}:${s.timeframe}`),
  );

  // Track active leader signals to prevent contradictory signals (e.g. BTC SHORT vs ETH LONG)
  const activeBtcByTf = new Map<string, LeaderDirection>();
  let activeBtcAny: LeaderDirection = "NEUTRAL";
  const activeSpyByTf = new Map<string, LeaderDirection>();

  for (const s of activeSignals) {
    const dir: LeaderDirection = s.type === "SHORT" ? "BEARISH" : "BULLISH";
    if (s.symbol === "BTCUSDT") {
      activeBtcByTf.set(s.timeframe, dir);
      activeBtcAny = dir;
    }
    if (s.symbol === "SPY") {
      activeSpyByTf.set(s.timeframe, dir);
    }
  }

  const hasCedears = assets.some((a) => a.market === "CEDEAR");
  const ccl = hasCedears ? await getCclRate() : null;
  const cclRate = ccl?.venta ?? null;

  const candleMemo = new Map<string, Promise<Awaited<ReturnType<typeof fetchYahooCandles>>>>();

  const getCandlesForAsset = (
    market: MarketType,
    symbol: string,
    baseSymbol: string | null,
    tf: Timeframe,
  ) => {
    if (market === "CRYPTO") {
      const key = `CRYPTO:${symbol}:${tf}`;
      if (!candleMemo.has(key)) {
        candleMemo.set(key, fetchBinanceCandles(symbol, tf, 350));
      }
      return candleMemo.get(key)!;
    }
    const ticker = market === "CEDEAR" ? baseSymbol || symbol.replace(".CEDEAR", "") : symbol;
    const key = `USA:${ticker}:${tf}`;
    if (!candleMemo.has(key)) {
      candleMemo.set(key, fetchYahooCandles(ticker, tf, 350));
    }
    return candleMemo.get(key)!;
  };

  const radar: RadarEntry[] = [];
  const createdSignals: SignalEventPayload[] = [];

  const BATCH_SIZE = 4;
  for (const tf of timeframes) {
    // 1. Establish BTCUSDT & SPY market regime for this timeframe BEFORE scanning altcoins/indices
    let btcRegime: LeaderDirection = activeBtcByTf.get(tf) ?? activeBtcAny;
    let spyRegime: LeaderDirection = activeSpyByTf.get(tf) ?? "NEUTRAL";

    // Pre-fetch BTCUSDT regime even when scanning crypto altcoins
    if (assets.some((a) => a.market === "CRYPTO")) {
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
        // Keep activeBtc fallback
      }
    }

    // Pre-fetch SPY regime for index correlation (SPY <-> QQQ)
    if (assets.some((a) => a.symbol === "SPY" || a.symbol === "QQQ" || a.symbol === "QQQ.CEDEAR")) {
      try {
        const spyCandles = await getCandlesForAsset("USA", "SPY", null, tf);
        if (spyCandles && spyCandles.length >= 35) {
          const spyEval = evaluateConfluenceSignal(spyCandles, "USA", tf, {
            minScore,
            defaultRiskReward: defaultRR,
          });
          if (spyEval.best?.triggered) {
            spyRegime = spyEval.best.direction;
            activeSpyByTf.set(tf, spyRegime);
          }
        }
      } catch {
        // Keep fallback
      }
    }

    for (let i = 0; i < assets.length; i += BATCH_SIZE) {
      const batch = assets.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (asset) => {
          const market = asset.market as MarketType;
          const currency = asset.currency as "USDT" | "USD" | "ARS";

          const candles = await getCandlesForAsset(market, asset.symbol, asset.baseSymbol, tf);
          if (!candles || candles.length < 30) return;

          const evalRes = evaluateConfluenceSignal(candles, market, tf, {
            minScore,
            defaultRiskReward: defaultRR,
          });
          const best = evalRes.best;
          if (!best) return;

          // =========================================================
          // MARKET CORRELATION / ANTI-CONTRADICTION GATE
          // Altcoins cannot fire LONG if BTCUSDT regime/signal is BEARISH (and vice versa).
          // Correlated indices (QQQ / SPY) cannot contradict each other either.
          // =========================================================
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
            (asset.symbol === "QQQ" ||
              asset.symbol === "QQQ.CEDEAR" ||
              asset.symbol === "SPY.CEDEAR") &&
            spyRegime !== "NEUTRAL" &&
            best.direction !== spyRegime
          ) {
            blockedByLeader = true;
          }

          const effectiveTriggered = best.triggered && !blockedByLeader;

          // For CEDEARs, compute actionable ARS prices from USD technical levels
          let entryPrice = best.entryPrice;
          let stopLoss = best.stopLoss;
          let takeProfit = best.takeProfit;
          let ema200Display = best.snapshot.ema200;
          let wma200Display = best.snapshot.wma200;

          const cedearConversionAvailable =
            market === "CEDEAR" && cclRate && asset.cedearRatio && asset.cedearRatio > 0;

          if (cedearConversionAvailable && cclRate && asset.cedearRatio) {
            entryPrice = roundForCurrency(
              calculateCedearPriceArs(best.entryPrice, cclRate, asset.cedearRatio),
              "ARS",
            );
            stopLoss = roundForCurrency(
              calculateCedearPriceArs(best.stopLoss, cclRate, asset.cedearRatio),
              "ARS",
            );
            takeProfit = roundForCurrency(
              calculateCedearPriceArs(best.takeProfit, cclRate, asset.cedearRatio),
              "ARS",
            );
            if (ema200Display !== null) {
              ema200Display = roundForCurrency(
                calculateCedearPriceArs(ema200Display, cclRate, asset.cedearRatio),
                "ARS",
              );
            }
            if (wma200Display !== null) {
              wma200Display = roundForCurrency(
                calculateCedearPriceArs(wma200Display, cclRate, asset.cedearRatio),
                "ARS",
              );
            }
          }

          const effectiveCurrency: "USDT" | "USD" | "ARS" =
            market === "CEDEAR" && !cedearConversionAvailable ? "USD" : currency;

          const hasActive = activeAssetTfSet.has(`${asset.id}:${tf}`);

          radar.push({
            assetId: asset.id,
            symbol: asset.symbol,
            displayName: asset.displayName,
            market,
            timeframe: tf,
            currency: effectiveCurrency,
            price: entryPrice,
            signalType: best.signalType,
            score: best.score,
            bullishScore: evalRes.bullishScore,
            bearishScore: evalRes.bearishScore,
            triggered: effectiveTriggered,
            entryPrice,
            stopLoss,
            takeProfit,
            riskRewardRatio: best.riskRewardRatio,
            rsi14: best.snapshot.rsi14,
            ema200: ema200Display,
            wma200: wma200Display,
            trendBias: best.snapshot.trendBias,
            reasons: blockedByLeader
              ? [`Bloqueada por contradicción con líder (${market === "CRYPTO" ? "BTCUSDT" : "SPY"})`, ...reasonsList]
              : reasonsList,
            hasActiveSignal: hasActive,
          });

          if (!persistSignals || !effectiveTriggered) return;

          // Strict exclusivity: at most ONE active signal per (asset, timeframe)
          const assetTfKey = `${asset.id}:${tf}`;
          if (activeAssetTfSet.has(assetTfKey)) return;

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

          if (cedearConversionAvailable && cclRate && asset.cedearRatio) {
            reasonsList.push(
              `Valuación CEDEAR (${asset.cedearRatio}:1 · CCL $${cclRate.toFixed(2)} · Subyacente US$${best.entryPrice.toFixed(2)})`,
            );
          }

          const snapshotPayload = {
            ...best.snapshot,
            cclRate: cedearConversionAvailable ? cclRate : null,
            cedearRatio: asset.cedearRatio,
            underlyingUsdEntry: market === "CEDEAR" ? best.entryPrice : null,
            underlyingUsdStopLoss: market === "CEDEAR" ? best.stopLoss : null,
            underlyingUsdTakeProfit: market === "CEDEAR" ? best.takeProfit : null,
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
              entryPrice,
              stopLoss,
              takeProfit,
              riskRewardRatio: best.riskRewardRatio,
              currency: effectiveCurrency,
              reasons: JSON.stringify(reasonsList),
              indicatorsSnapshot: JSON.stringify(snapshotPayload),
              candleTimestamp: candleDate,
              notifiedTelegram: false,
            },
          });

          activeAssetTfSet.add(assetTfKey);
          if (asset.symbol === "BTCUSDT") {
            btcRegime = best.direction;
            activeBtcByTf.set(tf, best.direction);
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
                  .update({
                    where: { id: created.id },
                    data: { notifiedTelegram: true },
                  })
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
