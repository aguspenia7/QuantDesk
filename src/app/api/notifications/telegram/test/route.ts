import { NextRequest, NextResponse } from "next/server";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";
import { sendTelegramMessage } from "@/lib/notifications/telegram";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json(
      { ok: false, error: "Modo Demo público activo: el envío de Telegram está deshabilitado por seguridad." },
      { status: 403 },
    );
  }
  await ensureSqliteWal();
  try {
    let body: { telegramBotToken?: string; telegramChatId?: string } = {};
    try {
      body = (await req.json()) as { telegramBotToken?: string; telegramChatId?: string };
    } catch {
      body = {};
    }

    const cfg = await prisma.appConfig.findUnique({ where: { id: "default" } });

    const tokenInput = body.telegramBotToken?.trim();
    const token =
      tokenInput && !tokenInput.includes("••••")
        ? tokenInput
        : cfg?.telegramBotToken || "";

    const chatId = body.telegramChatId?.trim() || cfg?.telegramChatId || "";

    if (!token || !chatId) {
      return NextResponse.json(
        { error: "Ingresá TELEGRAM_BOT_TOKEN y CHAT_ID antes de probar el envío." },
        { status: 400 },
      );
    }

    const now = new Date().toLocaleString("es-AR", {
      hour12: false,
      timeZone: "America/Argentina/Buenos_Aires",
    });

    const msg = [
      `🚀 <b>QUANT TERMINAL — Mensaje de Prueba</b>`,
      ``,
      `✅ La conexión con Telegram Bot API funciona correctamente.`,
      `🕒 Hora local (ART): <code>${now}</code>`,
      `📡 Recibirás alertas automáticas de nuevas señales (COMPRA / LONG / SHORT) y cierres por TP / SL.`,
    ].join("\n");

    const result = await sendTelegramMessage(token, chatId, msg);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error probando Telegram";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
