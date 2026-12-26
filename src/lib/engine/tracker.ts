import { ensureSqliteWal, prisma } from "@/lib/db";
import { getLiveMarketSnapshot } from "@/lib/market";
import {
  formatClosedSignalTelegramHtml,
  sendTelegramMessage,
} from "@/lib/notifications/telegram";
import { publishTerminalEvent, SignalEventPayload } from "./event-bus";

export interface TrackResult {
  checkedCount: number;
  closedSignals: SignalEventPayload[];
  trackedAt: string;
}

/**
 * Evaluates all ACTIVE signals against live market prices.
 * Marks a signal as WON when Take Profit is reached or LOST when Stop Loss is reached.
 */
export async function trackActiveSignals(): Promise<TrackResult> {
  await ensureSqliteWal();

  const activeSignals = await prisma.signal.findMany({
    where: { status: "ACTIVE" },
  });

  const trackedAt = new Date().toISOString();
  if (activeSignals.length === 0) {
    publishTerminalEvent({
      kind: "engine_status",
      data: { lastTrackAt: trackedAt, closedCount: 0 },
    });
    return { checkedCount: 0, closedSignals: [], trackedAt };
  }

  const snapshot = await getLiveMarketSnapshot();
  const priceBySymbol = new Map<string, number>();
  for (const asset of snapshot.assets) {
    if (typeof asset.price === "number" && Number.isFinite(asset.price) && asset.price > 0) {
      priceBySymbol.set(asset.symbol, asset.price);
    }
  }

  const config = await prisma.appConfig.findUnique({ where: { id: "default" } });
  const closedSignals: SignalEventPayload[] = [];

  for (const sig of activeSignals) {
    const currentPrice = priceBySymbol.get(sig.symbol);
    if (currentPrice === undefined) continue;

    const isShort = sig.type === "SHORT";
    let newStatus: "WON" | "LOST" | null = null;

    if (isShort) {
      if (currentPrice <= sig.takeProfit) newStatus = "WON";
      else if (currentPrice >= sig.stopLoss) newStatus = "LOST";
    } else {
      if (currentPrice >= sig.takeProfit) newStatus = "WON";
      else if (currentPrice <= sig.stopLoss) newStatus = "LOST";
    }

    if (!newStatus) continue;

    const rawPnlPct = isShort
      ? ((sig.entryPrice - currentPrice) / sig.entryPrice) * 100
      : ((currentPrice - sig.entryPrice) / sig.entryPrice) * 100;
    const pnlPercent = Number(rawPnlPct.toFixed(2));

    const updated = await prisma.signal.update({
      where: { id: sig.id },
      data: {
        status: newStatus,
        exitPrice: currentPrice,
        pnlPercent,
        closedAt: new Date(),
      },
    });

    let reasons: string[] = [];
    try {
      reasons = JSON.parse(updated.reasons) as string[];
    } catch {
      reasons = [];
    }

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

  publishTerminalEvent({
    kind: "engine_status",
    data: { lastTrackAt: trackedAt, closedCount: closedSignals.length },
  });

  return {
    checkedCount: activeSignals.length,
    closedSignals,
    trackedAt,
  };
}
