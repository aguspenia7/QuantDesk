import { ensureSqliteWal, prisma } from "@/lib/db";
import { publishTerminalEvent, WhaleEventPayload } from "@/lib/engine/event-bus";
import { sendTelegramMessage } from "@/lib/notifications/telegram";
import { syncArkDailyHoldings } from "./ark";
import { fetchCryptoWhaleMoves } from "./crypto-whales";
import { fetchSec13FWhaleMoves, TRACKED_SEC_WHALES } from "./sec13f";

export type WhaleSyncSource = "13F" | "ARK" | "CRYPTO";

export interface SyncWhalesOptions {
  sources?: WhaleSyncSource[];
  notify?: boolean;
}

interface RawWhaleRecord {
  externalKey: string;
  category: string;
  whaleId: string;
  whaleName: string;
  symbol: string;
  assetName: string;
  action: string;
  instrument: string;
  usdValue: number;
  sharesOrQty: number | null;
  changePercent: number | null;
  portfolioWeight: number | null;
  summary: string;
  details: Record<string, unknown>;
  occurredAt: Date;
}

function formatWhaleTelegramHtml(w: WhaleEventPayload): string {
  const emoji =
    w.action === "CALL"
      ? "📈"
      : w.action === "PUT"
        ? "📉"
        : w.action === "NEW_POSITION" || w.action === "BUY"
          ? "🐋🟢"
          : "🐋🔴";

  const usdLabel =
    w.usdValue >= 1_000_000
      ? `$${(w.usdValue / 1_000_000).toFixed(2)}M`
      : `$${(w.usdValue / 1_000).toFixed(0)}K`;

  return [
    `${emoji} <b>ALERTA BALLENA — ${w.whaleName}</b>`,
    `📌 Activo: <b>${w.symbol}</b> (${w.instrument}) | Acción: <b>${w.action}</b>`,
    `💰 Monto estimado: <code>${usdLabel} USD</code>`,
    ``,
    w.summary,
  ].join("\n");
}

export const MIN_WHALE_USD = 10_000_000;
export const MIN_13F_WHALE_USD = 10_000_000;

export async function syncWhaleTrackers(options: SyncWhalesOptions = {}) {
  await ensureSqliteWal();
  const sources = options.sources ?? ["13F", "ARK", "CRYPTO"];

  // Avoid spamming notifications on the very first initial historical backfill
  const existingCount = await prisma.whaleAlert.count();
  const shouldNotify = (options.notify ?? true) && existingCount > 0;

  const incoming: RawWhaleRecord[] = [];

  if (sources.includes("13F")) {
    const settled = await Promise.allSettled(
      TRACKED_SEC_WHALES.map((fund) => fetchSec13FWhaleMoves(fund, 12)),
    );
    for (const r of settled) {
      if (r.status === "fulfilled") {
        incoming.push(...r.value.moves);
        if (r.value.portfolio.length > 0) {
          const wId = r.value.portfolio[0].whaleId;
          // Replace previous portfolio snapshot cleanly for this whale
          await prisma.whalePortfolioHolding
            .deleteMany({ where: { whaleId: wId } })
            .catch(() => {});
          for (const row of r.value.portfolio) {
            await prisma.whalePortfolioHolding
              .upsert({
                where: {
                  whaleId_cusip_instrument: {
                    whaleId: row.whaleId,
                    cusip: row.cusip,
                    instrument: row.instrument,
                  },
                },
                update: {
                  asOfDate: row.asOfDate,
                  shares: row.shares,
                  valueUsd: row.valueUsd,
                  weight: row.weight,
                },
                create: row,
              })
              .catch(() => {});
          }
        }
      }
    }
  }

  if (sources.includes("ARK")) {
    try {
      const ark = await syncArkDailyHoldings();
      incoming.push(...ark.moves);
    } catch {
      // Non-fatal
    }
  }

  if (sources.includes("CRYPTO")) {
    try {
      const cryptoMoves = await fetchCryptoWhaleMoves();
      incoming.push(...cryptoMoves);
    } catch {
      // Non-fatal
    }
  }

  const config = shouldNotify
    ? await prisma.appConfig.findUnique({ where: { id: "default" } })
    : null;

  const newlyCreated: WhaleEventPayload[] = [];

  for (const item of incoming) {
    const minRequired =
      item.category === "INSTITUTIONAL_13F" ? MIN_13F_WHALE_USD : MIN_WHALE_USD;
    if (!Number.isFinite(item.usdValue) || item.usdValue < minRequired) continue;
    try {
      const existing = await prisma.whaleAlert.findUnique({
        where: { externalKey: item.externalKey },
        select: { id: true },
      });
      if (existing) continue;

      const created = await prisma.whaleAlert.create({
        data: {
          externalKey: item.externalKey,
          category: item.category,
          whaleId: item.whaleId,
          whaleName: item.whaleName,
          symbol: item.symbol,
          assetName: item.assetName,
          action: item.action,
          instrument: item.instrument,
          usdValue: item.usdValue,
          sharesOrQty: item.sharesOrQty,
          changePercent: item.changePercent,
          portfolioWeight: item.portfolioWeight,
          summary: item.summary,
          details: JSON.stringify(item.details),
          occurredAt: item.occurredAt,
          notifiedTelegram: false,
        },
      });

      const payload: WhaleEventPayload = {
        id: created.id,
        category: created.category,
        whaleId: created.whaleId,
        whaleName: created.whaleName,
        symbol: created.symbol,
        assetName: created.assetName,
        action: created.action,
        instrument: created.instrument,
        usdValue: created.usdValue,
        summary: created.summary,
        occurredAt: created.occurredAt.toISOString(),
      };

      newlyCreated.push(payload);

      if (shouldNotify) {
        publishTerminalEvent({ kind: "whale_alert", data: payload });

        if (config?.telegramEnabled && config.telegramBotToken && config.telegramChatId) {
          const sent = await sendTelegramMessage(
            config.telegramBotToken,
            config.telegramChatId,
            formatWhaleTelegramHtml(payload),
          );
          if (sent.ok) {
            await prisma.whaleAlert
              .update({
                where: { id: created.id },
                data: { notifiedTelegram: true },
              })
              .catch(() => {});
          }
        }
      }
    } catch {
      // Ignore duplicate race
    }
  }

  return {
    fetchedCount: incoming.length,
    createdCount: newlyCreated.length,
    created: newlyCreated,
    syncedAt: new Date().toISOString(),
  };
}
