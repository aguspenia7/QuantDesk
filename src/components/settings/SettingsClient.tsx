"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  Cpu,
  KeyRound,
  Loader2,
  Palette,
  Save,
  Send,
  Sliders,
  Volume2,
  Wallet,
  XCircle,
} from "lucide-react";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { AppTheme, THEME_META, useAppTheme } from "@/components/providers/ThemeProvider";
import { Timeframe } from "@/lib/types";

interface SettingsPayload {
  demoMode?: boolean;
  config: {
    telegramEnabled: boolean;
    telegramChatId: string;
    hasTelegramToken: boolean;
    telegramBotTokenMasked: string;
    bybitEnabled: boolean;
    bybitTestnet: boolean;
    hasBybitKey: boolean;
    bybitApiKeyMasked: string;
    hasBybitSecret: boolean;
    bybitApiSecretMasked: string;
    browserNotifEnabled: boolean;
    soundEnabled: boolean;
    scannerEnabled: boolean;
    scannerIntervalSec: number;
    trackerIntervalSec: number;
    minConfluenceScore: number;
    defaultRiskReward: number;
    enabledTimeframes: Timeframe[];
  };
  logs: Array<{
    id: string;
    channel: string;
    status: string;
    message: string;
    error: string | null;
    createdAt: string;
  }>;
}

interface ManagedAsset {
  id: string;
  symbol: string;
  displayName: string;
  market: string;
  cedearRatio: number | null;
  isActive: boolean;
}

const ALL_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

export function SettingsClient() {
  const { refreshPrices } = useMarketData();
  const { theme, setTheme } = useAppTheme();
  const {
    permission,
    requestBrowserPermission,
    triggerTestDesktopAlert,
    refreshPrefs,
  } = useNotifications();

  const [loading, setLoading] = useState(true);
  const [demoMode, setDemoMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingTg, setTestingTg] = useState(false);

  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [hasTelegramToken, setHasTelegramToken] = useState(false);
  const [maskedToken, setMaskedToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");

  const [bybitEnabled, setBybitEnabled] = useState(false);
  const [bybitTestnet, setBybitTestnet] = useState(false);
  const [bybitApiKey, setBybitApiKey] = useState("");
  const [bybitApiSecret, setBybitApiSecret] = useState("");
  const [hasBybitKey, setHasBybitKey] = useState(false);
  const [hasBybitSecret, setHasBybitSecret] = useState(false);
  const [maskedBybitKey, setMaskedBybitKey] = useState("");
  const [testingBybit, setTestingBybit] = useState(false);
  const [savingBybit, setSavingBybit] = useState(false);
  const [bybitFeedback, setBybitFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [browserNotifEnabled, setBrowserNotifEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [scannerEnabled, setScannerEnabled] = useState(true);
  const [scannerIntervalSec, setScannerIntervalSec] = useState(120);
  const [trackerIntervalSec, setTrackerIntervalSec] = useState(30);
  const [minConfluenceScore, setMinConfluenceScore] = useState(82);
  const [defaultRiskReward, setDefaultRiskReward] = useState(1.8);
  const [enabledTimeframes, setEnabledTimeframes] = useState<Timeframe[]>([
    "15m",
    "1h",
    "4h",
    "1d",
  ]);

  const [logs, setLogs] = useState<SettingsPayload["logs"]>([]);
  const [managedAssets, setManagedAssets] = useState<ManagedAsset[]>([]);
  const [ratioDrafts, setRatioDrafts] = useState<Record<string, string>>({});

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgFeedback, setTgFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [settingsRes, assetsRes] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/assets", { cache: "no-store" }),
      ]);

      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as SettingsPayload;
        setDemoMode(Boolean(sData.demoMode));
        const c = sData.config;
        setTelegramEnabled(c.telegramEnabled);
        setTelegramChatId(c.telegramChatId);
        setHasTelegramToken(c.hasTelegramToken);
        setMaskedToken(c.telegramBotTokenMasked);
        setBybitEnabled(Boolean(c.bybitEnabled));
        setBybitTestnet(Boolean(c.bybitTestnet));
        setHasBybitKey(Boolean(c.hasBybitKey));
        setHasBybitSecret(Boolean(c.hasBybitSecret));
        setMaskedBybitKey(c.bybitApiKeyMasked || "");
        setBrowserNotifEnabled(c.browserNotifEnabled);
        setSoundEnabled(c.soundEnabled);
        setScannerEnabled(c.scannerEnabled);
        setScannerIntervalSec(c.scannerIntervalSec);
        setTrackerIntervalSec(c.trackerIntervalSec);
        setMinConfluenceScore(c.minConfluenceScore);
        setDefaultRiskReward(c.defaultRiskReward);
        setEnabledTimeframes(c.enabledTimeframes);
        setLogs(sData.logs);
      }

      if (assetsRes.ok) {
        const aData = (await assetsRes.json()) as { assets: ManagedAsset[] };
        setManagedAssets(aData.assets);
        const drafts: Record<string, string> = {};
        for (const a of aData.assets) {
          if (a.cedearRatio !== null) drafts[a.id] = String(a.cedearRatio);
        }
        setRatioDrafts(drafts);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const payload: Record<string, unknown> = {
        telegramEnabled,
        telegramChatId,
        bybitEnabled,
        bybitTestnet,
        browserNotifEnabled,
        soundEnabled,
        scannerEnabled,
        scannerIntervalSec: Number(scannerIntervalSec),
        trackerIntervalSec: Number(trackerIntervalSec),
        minConfluenceScore: Number(minConfluenceScore),
        defaultRiskReward: Number(defaultRiskReward),
        enabledTimeframes,
      };
      if (telegramBotToken.trim().length > 0) {
        payload.telegramBotToken = telegramBotToken.trim();
      }
      if (bybitApiKey.trim().length > 0) {
        payload.bybitApiKey = bybitApiKey.trim();
      }
      if (bybitApiSecret.trim().length > 0) {
        payload.bybitApiSecret = bybitApiSecret.trim();
      }

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error || "No se pudo guardar" });
        return;
      }

      setTelegramBotToken("");
      setBybitApiKey("");
      setBybitApiSecret("");
      setHasTelegramToken(Boolean(json.hasTelegramToken));
      setMaskedToken(json.telegramBotTokenMasked || "");
      setHasBybitKey(Boolean(json.hasBybitKey));
      setHasBybitSecret(Boolean(json.hasBybitSecret));
      setMaskedBybitKey(json.bybitApiKeyMasked || "");
      await refreshPrefs();
      setFeedback({ ok: true, text: "Configuración guardada y aplicada al motor en vivo." });
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    setTgFeedback(null);
    try {
      const res = await fetch("/api/notifications/telegram/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegramBotToken: telegramBotToken.trim() || undefined,
          telegramChatId: telegramChatId.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setTgFeedback({ ok: false, text: json.error || "Falló el envío a Telegram." });
      } else {
        setTgFeedback({
          ok: true,
          text: "¡Mensaje de prueba enviado con éxito! Revisá tu chat de Telegram.",
        });
      }
      await loadAll();
    } finally {
      setTestingTg(false);
    }
  };

  const handleSaveBybitOnly = async () => {
    setSavingBybit(true);
    setBybitFeedback(null);
    try {
      const hasNewKeys = bybitApiKey.trim().length > 0 && bybitApiSecret.trim().length > 0;
      const effectiveEnabled = hasNewKeys ? true : bybitEnabled;
      const payload: Record<string, unknown> = {
        bybitEnabled: effectiveEnabled,
        bybitTestnet,
      };
      if (bybitApiKey.trim().length > 0) payload.bybitApiKey = bybitApiKey.trim();
      if (bybitApiSecret.trim().length > 0) payload.bybitApiSecret = bybitApiSecret.trim();

      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setBybitFeedback({ ok: false, text: json.error || "No se pudo guardar la cuenta de Bybit." });
        return;
      }
      setBybitEnabled(effectiveEnabled);
      setBybitApiKey("");
      setBybitApiSecret("");
      setHasBybitKey(Boolean(json.hasBybitKey));
      setHasBybitSecret(Boolean(json.hasBybitSecret));
      setMaskedBybitKey(json.bybitApiKeyMasked || "");
      setBybitFeedback({
        ok: true,
        text: "Cuenta de Bybit guardada y habilitada permanentemente.",
      });
    } finally {
      setSavingBybit(false);
    }
  };

  const handleTestBybit = async () => {
    setTestingBybit(true);
    setBybitFeedback(null);
    try {
      const res = await fetch("/api/bybit/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: bybitApiKey.trim() || undefined,
          apiSecret: bybitApiSecret.trim() || undefined,
          testnet: bybitTestnet,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBybitFeedback({ ok: false, text: json.error || "Falló la conexión con Bybit." });
      } else {
        const b = json.balance;
        setHasBybitKey(true);
        setHasBybitSecret(true);
        setBybitEnabled(true);
        if (json.bybitApiKeyMasked) setMaskedBybitKey(json.bybitApiKeyMasked);
        setBybitApiKey("");
        setBybitApiSecret("");
        setBybitFeedback({
          ok: true,
          text: `¡Conectado y guardado automáticamente! (${json.testnet ? "Testnet Demo" : "Mainnet Real"}) · Equity: $${b.totalEquity.toFixed(2)} USDT · Disponible: $${b.availableBalance.toFixed(2)} USDT · Posiciones abiertas: ${json.positions.length}`,
        });
      }
    } finally {
      setTestingBybit(false);
    }
  };

  const toggleTimeframe = (tf: Timeframe) => {
    setEnabledTimeframes((prev) => {
      if (prev.includes(tf)) {
        return prev.length > 1 ? prev.filter((x) => x !== tf) : prev;
      }
      return [...prev, tf];
    });
  };

  const handleToggleAssetActive = async (asset: ManagedAsset) => {
    await fetch(`/api/assets/${asset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !asset.isActive }),
    });
    await loadAll();
  };

  const handleSaveCedearRatio = async (asset: ManagedAsset) => {
    const val = Number(ratioDrafts[asset.id]);
    if (!Number.isFinite(val) || val <= 0) return;
    await fetch(`/api/assets/${asset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cedearRatio: val }),
    });
    await Promise.all([loadAll(), refreshPrices()]);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-[#141418] p-12 text-center font-mono text-xs text-zinc-400">
        Cargando configuración...
      </div>
    );
  }

  const cedearAssets = managedAssets.filter((a) => a.market === "CEDEAR");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-bold tracking-tight text-zinc-100">
          Configuración de Alertas, Telegram & Motor Cuantitativo
        </h1>
        <p className="text-xs text-zinc-400">
          Configurá tu bot de Telegram, notificaciones nativas del navegador, parámetros de señales y ratios BYMA de CEDEARs.
        </p>
      </div>

      {demoMode && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <b>Modo Demo Público Activo:</b> Esta instancia online es de demostración para portafolio. No almacena claves privadas y las credenciales están bloqueadas en solo lectura. Podés probar gráficos en vivo, el Radar, Ballenas y el simulador de órdenes de Bybit libremente.
        </div>
      )}

      {/* Apariencia y Tema Visual */}
      <section className="surface-card rounded-2xl p-5">
        <div className="mb-4 flex items-center justify-between border-b border-theme pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <Palette className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-main">
                Apariencia y Tema Visual
              </h2>
              <p className="text-[11px] text-muted">
                Elegí entre modo oscuro suave (Grafito, por defecto) o tonos claros sin blanco puro. El cambio se aplica al instante en toda la plataforma y en los gráficos.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(
            [
              {
                id: "twilight" as AppTheme,
                title: "Grafito (Oscuro suave)",
                desc: "Por defecto · Elegante y descansado para operar de noche.",
                bg: "#22272E",
                card: "#2B313B",
                badge: "Por defecto",
              },
              {
                id: "sand" as AppTheme,
                title: "Arena (Claro cálido)",
                desc: "Piedra suave y tarjetas marfil, sin blanco brillante.",
                bg: "#EFECE6",
                card: "#F9F7F3",
                badge: "Modo claro",
              },
              {
                id: "sage" as AppTheme,
                title: "Salvia (Claro menta)",
                desc: "Tono verde salvia nórdico con lectura nítida.",
                bg: "#E6EDEA",
                card: "#F4F8F6",
                badge: "Modo claro",
              },
            ] as const
          ).map((opt) => {
            const active = theme === opt.id;
            const meta = THEME_META[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={`flex flex-col rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40"
                    : "surface-subtle hover:border-amber-500/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-black/15 shadow-sm"
                      style={{ backgroundColor: opt.bg }}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-black/15"
                        style={{ backgroundColor: opt.card }}
                      />
                    </span>
                    <span className="text-xs font-bold text-main">{meta.label}</span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active
                        ? "bg-amber-400 text-zinc-950"
                        : "bg-zinc-800/60 text-muted"
                    }`}
                  >
                    {active ? "Activo" : opt.badge}
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-muted">
                  {opt.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Bybit Account Integration Card */}
        <section className="surface-card rounded-2xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">
                  Cuenta de Bybit (Ejecución 1-Clic en Futuros USDT)
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Vinculá tu API de Bybit para seguir solo las alertas que vos elijas con el monto y palanca que quieras.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={bybitTestnet}
                  onChange={(e) => setBybitTestnet(e.target.checked)}
                  className="h-4 w-4 rounded accent-amber-400"
                />
                Modo Testnet (Demo)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white">
                <input
                  type="checkbox"
                  checked={bybitEnabled}
                  onChange={(e) => setBybitEnabled(e.target.checked)}
                  className="h-4 w-4 rounded accent-emerald-400"
                />
                Habilitado
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                BYBIT_API_KEY{" "}
                {hasBybitKey && (
                  <span className="ml-1 font-mono text-[10px] text-emerald-400">
                    (Guardada: {maskedBybitKey})
                  </span>
                )}
              </label>
              <input
                type="text"
                name="bybit_api_key"
                autoComplete="off"
                spellCheck={false}
                value={bybitApiKey}
                onChange={(e) => setBybitApiKey(e.target.value)}
                placeholder={
                  hasBybitKey
                    ? "Dejá vacío para conservar la API Key guardada o pegá una nueva"
                    : "Pegá tu API Key de Bybit"
                }
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                BYBIT_API_SECRET{" "}
                {hasBybitSecret && (
                  <span className="ml-1 font-mono text-[10px] text-emerald-400">
                    (Secret guardado)
                  </span>
                )}
              </label>
              <input
                type="password"
                name="bybit_api_secret"
                autoComplete="new-password"
                value={bybitApiSecret}
                onChange={(e) => setBybitApiSecret(e.target.value)}
                placeholder={
                  hasBybitSecret
                    ? "Dejá vacío para conservar el Secret guardado"
                    : "Pegá tu API Secret de Bybit"
                }
                className="w-full rounded-xl border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveBybitOnly}
                disabled={savingBybit}
                className="flex items-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
              >
                {savingBybit ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Guardar Cuenta Bybit
              </button>
              <button
                type="button"
                onClick={handleTestBybit}
                disabled={testingBybit}
                className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                {testingBybit ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                Probar conexión y guardar
              </button>
            </div>
            <span className="text-[11px] text-zinc-500">
              Seguridad: al crear la API en Bybit habilitá solo <b>Read-Write (Unified / Contract Trade)</b> y dejá <b>desactivados los retiros</b>.
            </span>
          </div>

          {bybitFeedback && (
            <div
              className={`mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                bybitFeedback.ok
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-300"
              }`}
            >
              {bybitFeedback.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{bybitFeedback.text}</span>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Telegram Bot Integration */}
          <section className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Integración con Telegram Bot
                </h2>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={telegramEnabled}
                  onChange={(e) => setTelegramEnabled(e.target.checked)}
                  className="h-4 w-4 rounded accent-amber-500"
                />
                Habilitado
              </label>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  TELEGRAM_BOT_TOKEN{" "}
                  {hasTelegramToken && (
                    <span className="ml-1 font-mono text-[10px] text-emerald-400">
                      (Guardado: {maskedToken})
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  name="telegram_bot_token"
                  autoComplete="new-password"
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  placeholder={
                    hasTelegramToken
                      ? "Dejá vacío para conservar el token guardado o pegá uno nuevo"
                      : "123456789:ABCdefGHIjklMNOpqrSTUvwxYZ"
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  CHAT_ID (obtenible con @userinfobot)
                </label>
                <input
                  type="text"
                  name="telegram_chat_id"
                  autoComplete="off"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  placeholder="Ej: 123456789 o -1001234567890"
                  className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTestTelegram}
                  disabled={testingTg}
                  className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-50"
                >
                  {testingTg ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Enviar mensaje de prueba
                </button>
                <span className="text-[11px] text-zinc-500">
                  Creá tu bot en <code className="text-zinc-300">@BotFather</code> y escribile{" "}
                  <code className="text-zinc-300">/start</code> antes de probar.
                </span>
              </div>

              {tgFeedback && (
                <div
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                    tgFeedback.ok
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  {tgFeedback.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{tgFeedback.text}</span>
                </div>
              )}
            </div>
          </section>

          {/* Desktop PC Notifications & Audio */}
          <section className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Notificaciones de Escritorio (PC) & Sonido
                </h2>
              </div>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                  permission === "granted"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : permission === "denied"
                      ? "bg-rose-500/15 text-rose-400"
                      : "bg-amber-500/15 text-amber-300"
                }`}
              >
                {permission === "granted"
                  ? "PERMISO ACTIVO"
                  : permission === "denied"
                    ? "BLOQUEADO"
                    : permission === "unsupported"
                      ? "NO SOPORTADO"
                      : "PENDIENTE"}
              </span>
            </div>

            <div className="space-y-3.5">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3.5 py-2.5">
                <div>
                  <div className="text-xs font-semibold text-zinc-200">
                    Notificaciones nativas del navegador (Web Notifications)
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    Muestra un aviso en Windows cuando se dispara una señal o se cierra un TP/SL.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={browserNotifEnabled}
                  onChange={(e) => setBrowserNotifEnabled(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4 text-amber-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-200">
                      Sonido de alerta sintetizado (Web Audio)
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Tono distinto para señales alcistas/ganadas vs. bajistas/perdidas.
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {permission !== "granted" && permission !== "unsupported" && (
                  <button
                    type="button"
                    onClick={() => void requestBrowserPermission()}
                    className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
                  >
                    Solicitar permiso al navegador
                  </button>
                )}
                <button
                  type="button"
                  onClick={triggerTestDesktopAlert}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#0A0A0D] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                >
                  <Bell className="h-3.5 w-3.5 text-amber-400" />
                  Probar alerta de PC + sonido
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Quant Engine & Background Worker */}
        <section className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
          <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Motor Cuantitativo & Proceso en Segundo Plano
              </h2>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={scannerEnabled}
                onChange={(e) => setScannerEnabled(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              Scanner Automático Activo
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Score mínimo de confluencia (40–95)
              </label>
              <input
                type="number"
                min={40}
                max={95}
                value={minConfluenceScore}
                onChange={(e) => setMinConfluenceScore(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Ratio Riesgo / Beneficio (1:X)
              </label>
              <input
                type="number"
                step="0.1"
                min={1.2}
                max={5}
                value={defaultRiskReward}
                onChange={(e) => setDefaultRiskReward(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Intervalo Scanner (segundos)
              </label>
              <input
                type="number"
                min={60}
                max={3600}
                value={scannerIntervalSec}
                onChange={(e) => setScannerIntervalSec(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Intervalo Tracker TP/SL (segundos)
              </label>
              <input
                type="number"
                min={15}
                max={600}
                value={trackerIntervalSec}
                onChange={(e) => setTrackerIntervalSec(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#0A0A0D] px-3 py-2 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="mb-2 block text-xs text-zinc-400">
              Temporalidades monitoreadas por el Scanner automático
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_TIMEFRAMES.map((tf) => {
                const active = enabledTimeframes.includes(tf);
                return (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => toggleTimeframe(tf)}
                    className={`rounded-lg border px-3.5 py-1.5 font-mono text-xs font-bold transition ${
                      active
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                        : "border-zinc-800 bg-[#0A0A0D] text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {tf}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-4">
            <div>
              {feedback && (
                <span
                  className={`font-mono text-xs ${
                    feedback.ok ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {feedback.text}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Guardar Configuración
            </button>
          </div>
        </section>
      </form>

      {/* CEDEAR Ratios Editor & Telegram Delivery Logs */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Editable CEDEAR Ratios */}
        <section className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
          <div className="mb-3 flex items-center gap-2 border-b border-zinc-800 pb-2.5">
            <Sliders className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Tabla de Ratios CEDEAR (BYMA)
            </h2>
          </div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 font-mono text-xs">
            {cedearAssets.map((asset) => (
              <div
                key={asset.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-[#0A0A0D] px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={asset.isActive}
                    onChange={() => void handleToggleAssetActive(asset)}
                    title="Incluir en scanner automático"
                    className="h-3.5 w-3.5 accent-amber-400"
                  />
                  <span className="font-bold text-zinc-100">
                    {asset.symbol.replace(".CEDEAR", "")}
                  </span>
                  <span className="hidden text-[11px] text-zinc-500 sm:inline">
                    {asset.displayName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={ratioDrafts[asset.id] ?? ""}
                    onChange={(e) =>
                      setRatioDrafts((prev) => ({ ...prev, [asset.id]: e.target.value }))
                    }
                    className="w-16 rounded border border-zinc-800 bg-[#141418] px-2 py-1 text-right text-xs text-amber-300 focus:border-amber-400 focus:outline-none"
                  />
                  <span className="text-zinc-500">:1</span>
                  <button
                    type="button"
                    onClick={() => void handleSaveCedearRatio(asset)}
                    className="rounded border border-zinc-700 px-2 py-1 text-[10px] text-zinc-300 hover:bg-zinc-800"
                  >
                    OK
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Recent Telegram Logs */}
        <section className="rounded-xl border border-zinc-800/80 bg-[#141418] p-5">
          <div className="mb-3 flex items-center justify-between border-b border-zinc-800 pb-2.5">
            <h2 className="text-sm font-semibold text-zinc-100">
              Historial de Envíos (Telegram)
            </h2>
            <span className="font-mono text-[10px] text-zinc-500">Últimos {logs.length}</span>
          </div>
          {logs.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Aún no se realizaron envíos de Telegram.
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-[11px]">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-zinc-800/70 bg-[#0A0A0D] p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-bold ${
                        log.status === "SENT" ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {log.status} · {log.channel}
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      {new Date(log.createdAt).toLocaleString("es-AR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </span>
                  </div>
                  {log.error ? (
                    <div className="mt-1 text-rose-300">{log.error}</div>
                  ) : (
                    <div className="mt-1 line-clamp-2 text-zinc-400">
                      {log.message.replace(/<[^>]+>/g, "")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
