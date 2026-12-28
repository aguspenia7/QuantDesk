import { prisma } from "@/lib/db";
import { formatPrice } from "@/lib/format";
import { SignalEventPayload } from "@/lib/engine/event-bus";

interface TelegramSendResult {
  ok: boolean;
  error?: string;
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  htmlMessage: string,
  signalId?: string,
): Promise<TelegramSendResult> {
  const token = botToken.trim();
  const chat = chatId.trim();

  if (!token || !chat) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN o CHAT_ID vacíos" };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text: htmlMessage,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json()) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) {
      const errMsg = data.description || `Telegram HTTP ${res.status}`;
      await prisma.notificationLog
        .create({
          data: {
            signalId: signalId ?? null,
            channel: "TELEGRAM",
            status: "FAILED",
            message: htmlMessage.slice(0, 300),
            error: errMsg,
          },
        })
        .catch(() => {});
      return { ok: false, error: errMsg };
    }

    await prisma.notificationLog
      .create({
        data: {
          signalId: signalId ?? null,
          channel: "TELEGRAM",
          status: "SENT",
          message: htmlMessage.slice(0, 300),
        },
      })
      .catch(() => {});

    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Error de red enviando a Telegram";
    await prisma.notificationLog
      .create({
        data: {
          signalId: signalId ?? null,
          channel: "TELEGRAM",
          status: "FAILED",
          message: htmlMessage.slice(0, 300),
          error: errMsg,
        },
      })
      .catch(() => {});
    return { ok: false, error: errMsg };
  }
}

export function formatNewSignalTelegramHtml(signal: SignalEventPayload): string {
  const isShort = signal.type === "SHORT";
  const emoji = isShort ? "🔴" : "🟢";
  const cur = signal.currency as "USDT" | "USD" | "ARS";
  const reasonsBlock = signal.reasons.map((r) => `• ${escapeHtml(r)}`).join("\n");

  const risk = Math.abs(signal.entryPrice - signal.stopLoss);
  const reward = Math.abs(signal.takeProfit - signal.entryPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "1.50";

  const edge = signal.historicalEdge;
  const edgeLine =
    edge && edge.totalTrades > 0
      ? `📈 Histórico ${escapeHtml(signal.symbol)} (${escapeHtml(signal.timeframe)}): <b>${edge.winRate.toFixed(1)}% Win Rate</b> · <b>${edge.totalReturnPct >= 0 ? "+" : ""}${edge.totalReturnPct.toFixed(1)}% retorno</b> (${edge.totalTrades} ops · PF ${edge.profitFactor} · Grado ${edge.grade})`
      : null;

  return [
    `${emoji} <b>NUEVA SEÑAL: ${escapeHtml(signal.type)} — ${escapeHtml(signal.symbol)}</b>`,
    `📊 Mercado: <b>${escapeHtml(signal.market)}</b> | TF: <b>${escapeHtml(signal.timeframe)}</b> | Confluencia: <b>${signal.score}/100</b>`,
    ...(edgeLine ? [edgeLine] : []),
    ``,
    `🎯 Entrada: <code>${escapeHtml(formatPrice(signal.entryPrice, cur))} ${cur}</code>`,
    `✅ Take Profit: <code>${escapeHtml(formatPrice(signal.takeProfit, cur))} ${cur}</code>`,
    `🛑 Stop Loss: <code>${escapeHtml(formatPrice(signal.stopLoss, cur))} ${cur}</code>`,
    `⚖️ Riesgo/Beneficio: <b>1:${rr}</b>`,
    ``,
    `<b>Confluencias detectadas:</b>`,
    reasonsBlock,
  ].join("\n");
}

export function formatClosedSignalTelegramHtml(signal: SignalEventPayload): string {
  const won = signal.status === "WON";
  const invalidated = signal.status === "INVALIDATED";
  const emoji = won ? "✅" : invalidated ? "⚠️" : "❌";
  const label = won
    ? "TAKE PROFIT ALCANZADO (GANADA)"
    : invalidated
      ? "SEÑAL INVALIDADA (CIERRE DE VELA CONTRARIO)"
      : "STOP LOSS ALCANZADO (PERDIDA)";
  const cur = signal.currency as "USDT" | "USD" | "ARS";
  const pnl =
    typeof signal.pnlPercent === "number"
      ? `${signal.pnlPercent >= 0 ? "+" : ""}${signal.pnlPercent.toFixed(2)}%`
      : "—";

  const lines = [
    `${emoji} <b>${label}</b>`,
    `📌 Activo: <b>${escapeHtml(signal.symbol)}</b> (${escapeHtml(signal.type)} · ${escapeHtml(signal.timeframe)})`,
    `🎯 Entrada: <code>${escapeHtml(formatPrice(signal.entryPrice, cur))}</code> → Cierre: <code>${escapeHtml(formatPrice(signal.exitPrice ?? signal.entryPrice, cur))} ${cur}</code>`,
    `📈 Resultado: <b>${pnl}</b>`,
  ];
  if (invalidated && signal.reasons?.[0]) {
    lines.push(`🔎 Motivo: ${escapeHtml(signal.reasons[0])}`);
  }
  return lines.join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
