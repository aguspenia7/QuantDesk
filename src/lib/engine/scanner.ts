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
  const defaultRR = config.defaultRiskReward || 2.0;
  const persistSignals = options.persistSignals ?? true;
  const silent = options.silent ?? false;

  const whereMarket =
    options.market && options.market !== "ALL"
      ? { isActive: true, market: options.market }
      : { isActive: true };

  const assets = await prisma.asset.findMany({
    where: whereMarket,
    orderBy: [{ market: "asc" }, { symbol: "asc" }],
  });

  const activeSignals = await prisma.signal.findMany({
    where: { status: "ACTIVE" },
    select: { assetId: true, timeframe: true, type: true },
  });
  // Strict exclusivity: at most ONE active signal per (assetId, timeframe) regardless of direction!
  const activeAssetTfSet = new Set(
    activeSignals.map((s) => `${s.assetId}:${s.timeframe}`),
  );

  const hasCedears = assets.some((a) => a.market === "CEDEAR");
  const ccl = hasCedears ? await getCclRate() : null;
  const cclRate = ccl?.venta ?? null;

  // Cache underlying Yahoo candles inside one scan run so AAPL and AAPL.CEDEAR share one fetch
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

  // Process assets in modest batches to avoid saturating external APIs
  const BATCH_SIZE = 4;
  for (const tf of timeframes) {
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
            triggered: best.triggered,
            entryPrice,
            stopLoss,
            takeProfit,
            riskRewardRatio: best.riskRewardRatio,
            rsi14: best.snapshot.rsi14,
            ema200: ema200Display,
            wma200: wma200Display,
            trendBias: best.snapshot.trendBias,
            reasons: best.reasons,
            hasActiveSignal: hasActive,
          });

          if (!persistSignals || !best.triggered) return;

          // Strict exclusivity: never open a second or opposite signal while one is already ACTIVE on the same (asset, timeframe)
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

          const reasonsList = [...best.reasons];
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

            // Telegram delivery if enabled & configured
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
