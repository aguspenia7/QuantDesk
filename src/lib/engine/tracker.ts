import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import {
  closeBybitLinearPosition,
  getBybitOpenPositions,
} from "@/lib/bybit/client";
import { getLiveMarketSnapshot } from "@/lib/market";
import { fetchBinanceCandles } from "@/lib/market/binance";
import { calculateCedearPriceArs } from "@/lib/market/cedears";
import { fetchStockPerpCandles } from "@/lib/market/stock-perps";
import { fetchYahooCandles } from "@/lib/market/yahoo";
import { checkSignalInvalidation } from "@/lib/quant/invalidation";
import {
  formatClosedSignalTelegramHtml,
  sendTelegramMessage,
} from "@/lib/notifications/telegram";
import { MarketType, Timeframe } from "@/lib/types";
import { publishTerminalEvent, PriceAlertEventPayload, SignalEventPayload } from "./event-bus";

export interface TrackResult {
  checkedCount: number;
  closedSignals: SignalEventPayload[];
  invalidatedCount: number;
  trackedAt: string;
}

// Throttle structural candle checks per (symbol:timeframe) so 30s price ticks don't hammer candle APIs
const lastCandleCheckMap = new Map<string, number>();
const CANDLE_CHECK_INTERVAL_MS = 55_000;

/**
 * Evaluates all ACTIVE signals against:
 * 1. Live market prices (Take Profit -> WON, Stop Loss -> LOST).
 * 2. BTC correlation contradictions (closes altcoin signals that contradict an active BTCUSDT signal).
 * 3. Closed-candle thesis invalidation (e.g. LONG fired above EMA200 and a subsequent candle CLOSED below EMA200 -> INVALIDATED).
 */
export async function trackActiveSignals(): Promise<TrackResult> {
  await ensureSqliteWal();

  const activeSignals = await prisma.signal.findMany({
    where: { status: "ACTIVE" },
    include: {
      asset: {
        select: { baseSymbol: true, cedearRatio: true },
      },
    },
  });

  const activePriceAlerts = await prisma.priceAlert.findMany({
    where: { status: "ACTIVE" },
  });

  const trackedAt = new Date().toISOString();
  if (activeSignals.length === 0 && activePriceAlerts.length === 0) {
    publishTerminalEvent({
      kind: "engine_status",
      data: { lastTrackAt: trackedAt, closedCount: 0 },
    });
    return { checkedCount: 0, closedSignals: [], invalidatedCount: 0, trackedAt };
  }

  const snapshot = await getLiveMarketSnapshot();
  const priceBySymbol = new Map<string, number>();
  for (const asset of snapshot.assets) {
    if (typeof asset.price === "number" && Number.isFinite(asset.price) && asset.price > 0) {
      priceBySymbol.set(asset.symbol, asset.price);
    }
  }
  const cclRate = snapshot.ccl?.venta ?? null;

  // Map active BTCUSDT signals by timeframe to detect altcoin contradictions
  const activeBtcByTf = new Map<string, { type: string; createdAtMs: number }>();
  for (const s of activeSignals) {
    if (s.symbol === "BTCUSDT") {
      activeBtcByTf.set(s.timeframe, { type: s.type, createdAtMs: s.createdAt.getTime() });
    }
  }

  const config = await prisma.appConfig.findUnique({ where: { id: "default" } });
  const closedSignals: SignalEventPayload[] = [];
  let invalidatedCount = 0;

  // Deduplicate candle fetches within this tick
  const candleFetchMemo = new Map<string, Promise<Awaited<ReturnType<typeof fetchYahooCandles>>>>();
  const nowMs = Date.now();

  for (const sig of activeSignals) {
    const currentPrice = priceBySymbol.get(sig.symbol);
    if (currentPrice === undefined) continue;

    // Bad-tick guard: never close a signal on an impossible >35% single-tick price mismatch
    if (sig.entryPrice > 0 && Math.abs(currentPrice - sig.entryPrice) / sig.entryPrice > 0.35) {
      continue;
    }

    const isShort = sig.type === "SHORT" || sig.type === "VENTA";
    let newStatus: "WON" | "LOST" | "INVALIDATED" | null = null;
    let exitPrice = currentPrice;
    let invalidationReason: string | null = null;

    // 1. Check live TP / SL hit first (record realistic fill at TP/SL rather than noisy bad tick)
    if (isShort) {
      if (currentPrice <= sig.takeProfit) {
        newStatus = "WON";
        exitPrice = sig.takeProfit;
      } else if (currentPrice >= sig.stopLoss) {
        newStatus = "LOST";
        exitPrice = sig.stopLoss;
      }
    } else {
      if (currentPrice >= sig.takeProfit) {
        newStatus = "WON";
        exitPrice = sig.takeProfit;
      } else if (currentPrice <= sig.stopLoss) {
        newStatus = "LOST";
        exitPrice = sig.stopLoss;
      }
    }

    // 2. Check BTC leader contradiction for active Crypto Altcoin signals
    if (!newStatus && sig.market === "CRYPTO" && sig.symbol !== "BTCUSDT") {
      const btcSig = activeBtcByTf.get(sig.timeframe);
      if (btcSig) {
        const btcIsShort = btcSig.type === "SHORT";
        if (btcIsShort !== isShort) {
          newStatus = "INVALIDATED";
          exitPrice = currentPrice;
          invalidationReason = `Invalidada: BTCUSDT activó señal ${btcSig.type} en ${sig.timeframe} (contradice ${sig.type} en ${sig.symbol})`;
        }
      }
    }

    // 3. Check subsequent CLOSED candle thesis invalidation (e.g. closed back across EMA 200 / opposite BOS)
    if (!newStatus) {
      const tf = sig.timeframe as Timeframe;
      const market = sig.market as MarketType;
      const ticker =
        market === "CEDEAR"
          ? sig.asset.baseSymbol || sig.symbol.replace(".CEDEAR", "")
          : market === "STOCK_FUTURES"
            ? sig.asset.baseSymbol || sig.symbol.replace(/-PERP$/, "")
            : sig.symbol;
      const memoKey = `${market === "CRYPTO" ? "CRYPTO" : market === "STOCK_FUTURES" ? "PERP" : "USA"}:${ticker}:${tf}`;
      const lastChecked = lastCandleCheckMap.get(memoKey) ?? 0;

      if (nowMs - lastChecked >= CANDLE_CHECK_INTERVAL_MS) {
        if (!candleFetchMemo.has(memoKey)) {
          candleFetchMemo.set(
            memoKey,
            market === "CRYPTO"
              ? fetchBinanceCandles(sig.symbol, tf, 260)
              : market === "STOCK_FUTURES"
                ? fetchStockPerpCandles(ticker, tf, 260).then((res) =>
                    res && res.candles.length >= 35
                      ? res.candles
                      : fetchYahooCandles(ticker, tf, 260),
                  )
                : fetchYahooCandles(ticker, tf, 260),
          );
        }

        try {
          const candles = await candleFetchMemo.get(memoKey)!;
          lastCandleCheckMap.set(memoKey, nowMs);

          if (candles && candles.length >= 35) {
            let parsedReasons: string[] = [];
            let parsedSnap: {
              ema200?: number | null;
              wma200?: number | null;
              poc?: number | null;
              val?: number | null;
              vah?: number | null;
              underlyingUsdEntry?: number | null;
            } = {};
            try {
              parsedReasons = JSON.parse(sig.reasons) as string[];
            } catch {
              parsedReasons = [];
            }
            try {
              parsedSnap = JSON.parse(sig.indicatorsSnapshot) as typeof parsedSnap;
            } catch {
              parsedSnap = {};
            }

            const entryForEval =
              market === "CEDEAR" && typeof parsedSnap.underlyingUsdEntry === "number"
                ? parsedSnap.underlyingUsdEntry
                : sig.entryPrice;

            const inv = checkSignalInvalidation(
              {
                type: sig.type as "COMPRA" | "VENTA" | "LONG" | "SHORT",
                timeframe: tf,
                entryPrice: entryForEval,
                candleTimestampSec: Math.floor(sig.candleTimestamp.getTime() / 1000),
                reasons: parsedReasons,
                snapshot: parsedSnap,
              },
              candles,
              market,
            );

            if (inv.invalidated && inv.reason) {
              newStatus = "INVALIDATED";
              invalidationReason = inv.reason;
              if (inv.closePrice !== null) {
                exitPrice =
                  market === "CEDEAR" && cclRate && sig.asset.cedearRatio
                    ? Number(
                        calculateCedearPriceArs(inv.closePrice, cclRate, sig.asset.cedearRatio).toFixed(2),
                      )
                    : inv.closePrice;
              }
            }
          }
        } catch {
          // Resilient: keep signal active if candle fetch transiently fails
        }
      }
    }

    if (!newStatus) continue;

    if (newStatus === "INVALIDATED") invalidatedCount += 1;

    const rawPnlPct = isShort
      ? ((sig.entryPrice - exitPrice) / sig.entryPrice) * 100
      : ((exitPrice - sig.entryPrice) / sig.entryPrice) * 100;
    const pnlPercent = Number(rawPnlPct.toFixed(2));

    let reasons: string[] = [];
    try {
      reasons = JSON.parse(sig.reasons) as string[];
    } catch {
      reasons = [];
    }
    if (invalidationReason) {
      reasons = [invalidationReason, ...reasons];
    }

    // 4. AUTO-CLOSE IN BYBIT: if the signal was INVALIDATED and the user followed THIS signal in Bybit,
    // automatically submit a reduceOnly market close so the user exits early before hitting full SL!
    if (newStatus === "INVALIDATED" && (sig.market === "CRYPTO" || sig.market === "STOCK_FUTURES")) {
      try {
        const followedOrders = await prisma.bybitOrder.findMany({
          where: {
            signalId: sig.id,
            status: { in: ["SUBMITTED", "SIMULATED"] },
          },
          orderBy: { createdAt: "desc" },
        });

        if (followedOrders.length > 0) {
          if (isDemoMode()) {
            await prisma.bybitOrder.updateMany({
              where: { id: { in: followedOrders.map((o) => o.id) } },
              data: { status: "CLOSED_INVALIDATED" },
            });
            reasons = [
              "⚡ Posición Demo en Bybit cerrada automáticamente por invalidación",
              ...reasons,
            ];
          } else if (
            config?.bybitEnabled &&
            config.bybitApiKey &&
            config.bybitApiSecret
          ) {
            const creds = {
              apiKey: config.bybitApiKey,
              apiSecret: config.bybitApiSecret,
              testnet: config.bybitTestnet,
            };
            const openPositions = await getBybitOpenPositions(creds);
            const expectedSide = isShort ? "Sell" : "Buy";
            const cleanBase = sig.symbol.replace(/-PERP$/, "");
            const livePos = openPositions.find(
              (p) =>
                (p.symbol === sig.symbol ||
                  p.symbol === `${cleanBase}USDT` ||
                  p.symbol === `${cleanBase}XUSDT`) &&
                p.side === expectedSide &&
                p.size > 0,
            );

            if (livePos) {
              const closeRes = await closeBybitLinearPosition(creds, {
                symbol: livePos.symbol,
                positionSide: expectedSide,
                qty: String(livePos.size),
              });
              if (closeRes.ok) {
                await prisma.bybitOrder.updateMany({
                  where: { id: { in: followedOrders.map((o) => o.id) } },
                  data: { status: "CLOSED_INVALIDATED", error: null },
                });
                reasons = [
                  `⚡ Posición ${sig.type} en Bybit cerrada automáticamente (reduceOnly · ID ${closeRes.orderId || "OK"})`,
                  ...reasons,
                ];
              } else {
                reasons = [
                  `⚠️ No se pudo auto-cerrar en Bybit (${closeRes.error || "error de red"}) — cerrala manualmente`,
                  ...reasons,
                ];
              }
            } else {
              // Position was already closed manually or by TP/SL on Bybit
              await prisma.bybitOrder.updateMany({
                where: { id: { in: followedOrders.map((o) => o.id) } },
                data: { status: "CLOSED_INVALIDATED" },
              });
            }
          }
        }
      } catch {
        // Non-fatal: still finalize signal invalidation and notify user
      }
    }

    const updated = await prisma.signal.update({
      where: { id: sig.id },
      data: {
        status: newStatus,
        exitPrice,
        pnlPercent,
        reasons: JSON.stringify(reasons),
        closedAt: new Date(),
      },
    });

    const payload: SignalEventPayload = {
      id: updated.id,
      symbol: updated.symbol,
      market: updated.market,
      timeframe: updated.timeframe,
      type: updated.type,
      status: updated.status,
      score: updated.score,
      entryPrice: updated.entryPrice,
      stopLoss: updated.stopLoss,
      takeProfit: updated.takeProfit,
      exitPrice: updated.exitPrice,
      pnlPercent: updated.pnlPercent,
      currency: updated.currency,
      reasons,
      createdAt: updated.createdAt.toISOString(),
    };

    closedSignals.push(payload);
    publishTerminalEvent({ kind: "signal_closed", data: payload });

    if (config?.telegramEnabled && config.telegramBotToken && config.telegramChatId) {
      const html = formatClosedSignalTelegramHtml(payload);
      await sendTelegramMessage(config.telegramBotToken, config.telegramChatId, html, updated.id);
    }
  }

  // Evaluate custom user Price Alerts against live prices
  for (const pa of activePriceAlerts) {
    const livePx = priceBySymbol.get(pa.symbol);
    if (livePx === undefined) continue;
    const hit =
      pa.direction === "BELOW" ? livePx <= pa.targetPrice : livePx >= pa.targetPrice;
    if (!hit) continue;

    const triggeredAt = new Date();
    await prisma.priceAlert
      .update({
        where: { id: pa.id },
        data: { status: "TRIGGERED", triggeredPrice: livePx, triggeredAt },
      })
      .catch(() => {});

    const paPayload: PriceAlertEventPayload = {
      id: pa.id,
      symbol: pa.symbol,
      displayName: pa.displayName,
      direction: pa.direction as "ABOVE" | "BELOW",
      targetPrice: pa.targetPrice,
      triggeredPrice: livePx,
      currency: pa.currency,
      note: pa.note,
      triggeredAt: triggeredAt.toISOString(),
    };
    publishTerminalEvent({ kind: "price_alert", data: paPayload });

    if (config?.telegramEnabled && config.telegramBotToken && config.telegramChatId) {
      const dirWord = pa.direction === "BELOW" ? "bajó a" : "subió a";
      const html = [
        `🔔 <b>ALERTA DE PRECIO ALCANZADA — ${pa.symbol}</b>`,
        `📌 ${pa.displayName} ${dirWord} <code>${livePx.toFixed(2)} ${pa.currency}</code> (objetivo: ${pa.targetPrice.toFixed(2)})`,
        pa.note ? `📝 Nota: ${pa.note}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      await sendTelegramMessage(config.telegramBotToken, config.telegramChatId, html);
    }
  }

  publishTerminalEvent({
    kind: "engine_status",
    data: { lastTrackAt: trackedAt, closedCount: closedSignals.length },
  });

  return {
    checkedCount: activeSignals.length,
    closedSignals,
    invalidatedCount,
    trackedAt,
  };
}
