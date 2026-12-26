import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureSqliteWal, prisma } from "@/lib/db";
import { isDemoMode } from "@/lib/demo";

export const dynamic = "force-dynamic";

const updateSettingsSchema = z.object({
  telegramBotToken: z.string().max(200).optional().nullable(),
  telegramChatId: z.string().max(100).optional().nullable(),
  telegramEnabled: z.boolean().optional(),
  bybitApiKey: z.string().max(200).optional().nullable(),
  bybitApiSecret: z.string().max(200).optional().nullable(),
  bybitTestnet: z.boolean().optional(),
  bybitEnabled: z.boolean().optional(),
  browserNotifEnabled: z.boolean().optional(),
  soundEnabled: z.boolean().optional(),
  scannerEnabled: z.boolean().optional(),
  scannerIntervalSec: z.number().int().min(60).max(3600).optional(),
  trackerIntervalSec: z.number().int().min(15).max(600).optional(),
  minConfluenceScore: z.number().int().min(40).max(95).optional(),
  defaultRiskReward: z.number().min(1.2).max(5).optional(),
  enabledTimeframes: z.array(z.enum(["1m", "5m", "15m", "1h", "4h", "1d"])).min(1).optional(),
});

function maskToken(token: string | null): string {
  if (!token) return "";
  if (token.length <= 10) return "••••••••";
  return `${token.slice(0, 6)}••••••${token.slice(-4)}`;
}

export async function GET() {
  const demoMode = isDemoMode();

  // In public DEMO_MODE, serve clean read-only defaults directly from memory (0 DB connections!)
  if (demoMode) {
    return NextResponse.json(
      {
        demoMode: true,
        config: {
          telegramEnabled: false,
          telegramChatId: "",
          hasTelegramToken: false,
          telegramBotTokenMasked: "",
          bybitEnabled: false,
          bybitTestnet: true,
          hasBybitKey: false,
          bybitApiKeyMasked: "",
          hasBybitSecret: false,
          bybitApiSecretMasked: "",
          browserNotifEnabled: true,
          soundEnabled: true,
          scannerEnabled: true,
          scannerIntervalSec: 120,
          trackerIntervalSec: 30,
          minConfluenceScore: 65,
          defaultRiskReward: 2.0,
          enabledTimeframes: ["15m", "1h", "4h", "1d"],
          lastCclRate: null,
          lastCclUpdatedAt: null,
        },
        logs: [],
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  await ensureSqliteWal();

  const cfg = await prisma.appConfig.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });

  const logs = await prisma.notificationLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  let enabledTimeframes: string[] = ["15m", "1h", "4h", "1d"];
  try {
    enabledTimeframes = JSON.parse(cfg.enabledTimeframes) as string[];
  } catch {
    // fallback
  }

  return NextResponse.json(
    {
      demoMode: false,
      config: {
        telegramEnabled: cfg.telegramEnabled,
        telegramChatId: cfg.telegramChatId ?? "",
        hasTelegramToken: Boolean(cfg.telegramBotToken),
        telegramBotTokenMasked: maskToken(cfg.telegramBotToken),
        bybitEnabled: cfg.bybitEnabled,
        bybitTestnet: cfg.bybitTestnet,
        hasBybitKey: Boolean(cfg.bybitApiKey),
        bybitApiKeyMasked: maskToken(cfg.bybitApiKey),
        hasBybitSecret: Boolean(cfg.bybitApiSecret),
        bybitApiSecretMasked: maskToken(cfg.bybitApiSecret),
        browserNotifEnabled: cfg.browserNotifEnabled,
        soundEnabled: cfg.soundEnabled,
        scannerEnabled: cfg.scannerEnabled,
        scannerIntervalSec: cfg.scannerIntervalSec,
        trackerIntervalSec: cfg.trackerIntervalSec,
        minConfluenceScore: cfg.minConfluenceScore,
        defaultRiskReward: cfg.defaultRiskReward,
        enabledTimeframes,
        lastCclRate: cfg.lastCclRate,
        lastCclUpdatedAt: cfg.lastCclUpdatedAt?.toISOString() ?? null,
      },
      logs: logs.map((l) => ({
        id: l.id,
        channel: l.channel,
        status: l.status,
        message: l.message,
        error: l.error,
        createdAt: l.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PUT(req: NextRequest) {
  if (isDemoMode()) {
    return NextResponse.json(
      { error: "Modo Demo público activo: los cambios de credenciales y ajustes están deshabilitados por seguridad." },
      { status: 403 },
    );
  }
  await ensureSqliteWal();
  try {
    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Parámetros inválidos", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const updateData: Record<string, unknown> = {};

    // Only overwrite token if user explicitly entered a new non-empty value (or explicitly cleared with null)
    if (d.telegramBotToken !== undefined) {
      if (d.telegramBotToken === null) {
        updateData.telegramBotToken = null;
      } else if (d.telegramBotToken.trim().length > 0 && !d.telegramBotToken.includes("••••")) {
        updateData.telegramBotToken = d.telegramBotToken.trim();
      }
    }

    if (d.telegramChatId !== undefined) {
      updateData.telegramChatId = d.telegramChatId ? d.telegramChatId.trim() : null;
    }
    if (d.telegramEnabled !== undefined) updateData.telegramEnabled = d.telegramEnabled;

    if (d.bybitApiKey !== undefined) {
      if (d.bybitApiKey === null) {
        updateData.bybitApiKey = null;
      } else if (d.bybitApiKey.trim().length > 0 && !d.bybitApiKey.includes("••••")) {
        updateData.bybitApiKey = d.bybitApiKey.trim();
      }
    }
    if (d.bybitApiSecret !== undefined) {
      if (d.bybitApiSecret === null) {
        updateData.bybitApiSecret = null;
      } else if (d.bybitApiSecret.trim().length > 0 && !d.bybitApiSecret.includes("••••")) {
        updateData.bybitApiSecret = d.bybitApiSecret.trim();
      }
    }
    if (d.bybitTestnet !== undefined) updateData.bybitTestnet = d.bybitTestnet;
    if (d.bybitEnabled !== undefined) updateData.bybitEnabled = d.bybitEnabled;
    if (d.browserNotifEnabled !== undefined) updateData.browserNotifEnabled = d.browserNotifEnabled;
    if (d.soundEnabled !== undefined) updateData.soundEnabled = d.soundEnabled;
    if (d.scannerEnabled !== undefined) updateData.scannerEnabled = d.scannerEnabled;
    if (d.scannerIntervalSec !== undefined) updateData.scannerIntervalSec = d.scannerIntervalSec;
    if (d.trackerIntervalSec !== undefined) updateData.trackerIntervalSec = d.trackerIntervalSec;
    if (d.minConfluenceScore !== undefined) updateData.minConfluenceScore = d.minConfluenceScore;
    if (d.defaultRiskReward !== undefined) updateData.defaultRiskReward = d.defaultRiskReward;
    if (d.enabledTimeframes !== undefined) {
      updateData.enabledTimeframes = JSON.stringify(d.enabledTimeframes);
    }

    const saved = await prisma.appConfig.upsert({
      where: { id: "default" },
      update: updateData,
      create: { id: "default", ...updateData },
    });

    return NextResponse.json({
      saved: true,
      hasTelegramToken: Boolean(saved.telegramBotToken),
      telegramBotTokenMasked: maskToken(saved.telegramBotToken),
      hasBybitKey: Boolean(saved.bybitApiKey),
      bybitApiKeyMasked: maskToken(saved.bybitApiKey),
      hasBybitSecret: Boolean(saved.bybitApiSecret),
      bybitApiSecretMasked: maskToken(saved.bybitApiSecret),
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "";
    const message = raw.includes("Unknown argument")
      ? "El servidor tiene en memoria la versión anterior de la base de datos. Frená npm run dev con Ctrl+C y volvé a iniciarlo."
      : "Error guardando configuración. Verificá los datos e intentá nuevamente.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
