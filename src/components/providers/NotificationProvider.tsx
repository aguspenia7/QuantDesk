"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { Bell, CheckCircle2, Newspaper, TrendingDown, TrendingUp, X, XCircle } from "lucide-react";
import {
  NewsEventPayload,
  PriceAlertEventPayload,
  SignalEventPayload,
  TerminalEvent,
  WhaleEventPayload,
} from "@/lib/engine/event-bus";
import { formatPrice } from "@/lib/format";

const READ_STORAGE_KEY = "quant_terminal_read_alerts_v1";

export interface AlertHistoryItem {
  id: string;
  signalId: string;
  kind: "signal_created" | "signal_closed" | "whale_alert";
  symbol: string;
  market: string;
  timeframe: string;
  type: string;
  status: string;
  score: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  exitPrice?: number | null;
  pnlPercent?: number | null;
  currency: "USDT" | "USD" | "ARS";
  reasons: string[];
  title: string;
  subtitle: string;
  variant: "bull" | "bear" | "won" | "lost";
  timestamp: string;
  href?: string;
}

interface ToastItem {
  id: string;
  kind: "signal_created" | "signal_closed" | "whale_alert" | "test";
  title: string;
  subtitle: string;
  symbol?: string;
  timeframe?: string;
  href?: string;
  variant: "bull" | "bear" | "won" | "lost" | "info";
}

export interface NewsToastItem {
  id: string;
  symbol: string;
  shortHeadline: string;
  source: string;
  impact: "CRITICAL" | "HIGH" | "NORMAL";
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL";
  eventTag: string | null;
  url?: string;
}

interface NotificationContextValue {
  permission: NotificationPermission | "unsupported";
  browserNotifEnabled: boolean;
  soundEnabled: boolean;
  sseConnected: boolean;
  lastEventSeq: number;
  history: AlertHistoryItem[];
  unreadCount: number;
  isRead: (alertId: string) => boolean;
  markRead: (alertId: string) => void;
  markAllRead: () => void;
  refreshHistory: () => Promise<void>;
  requestBrowserPermission: () => Promise<NotificationPermission | "unsupported">;
  triggerTestDesktopAlert: () => void;
  triggerNewsToastPreview: (item: Omit<NewsToastItem, "id">) => void;
  refreshPrefs: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

function playSynthTone(variant: "bull" | "bear" | "won" | "lost" | "info") {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs =
      variant === "won"
        ? [523.25, 659.25, 783.99]
        : variant === "bull"
          ? [523.25, 698.46]
          : variant === "lost"
            ? [440, 311.13]
            : variant === "bear"
              ? [493.88, 369.99]
              : [587.33, 880];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.24);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

function buildCreatedItem(sig: SignalEventPayload): AlertHistoryItem {
  const cur = (sig.currency || "USD") as "USDT" | "USD" | "ARS";
  const isShort = sig.type === "SHORT";
  return {
    id: `created:${sig.id}`,
    signalId: sig.id,
    kind: "signal_created",
    symbol: sig.symbol,
    market: sig.market,
    timeframe: sig.timeframe,
    type: sig.type,
    status: sig.status,
    score: sig.score,
    entryPrice: sig.entryPrice,
    stopLoss: sig.stopLoss,
    takeProfit: sig.takeProfit,
    exitPrice: sig.exitPrice,
    pnlPercent: sig.pnlPercent,
    currency: cur,
    reasons: sig.reasons ?? [],
    title: `Nueva Señal ${sig.type}: ${sig.symbol} (${sig.timeframe})`,
    subtitle: `${
      sig.historicalEdge && sig.historicalEdge.totalTrades > 0
        ? `Histórico ${sig.timeframe}: ${sig.historicalEdge.winRate.toFixed(0)}% WR · ${sig.historicalEdge.totalReturnPct >= 0 ? "+" : ""}${sig.historicalEdge.totalReturnPct.toFixed(0)}% ret. (${sig.historicalEdge.totalTrades} ops) · `
        : ""
    }Entrada ${formatPrice(sig.entryPrice, cur)} · TP ${formatPrice(sig.takeProfit, cur)} · SL ${formatPrice(sig.stopLoss, cur)} · Score ${sig.score}/100`,
    variant: isShort ? "bear" : "bull",
    timestamp: sig.createdAt,
  };
}

function buildClosedItem(sig: SignalEventPayload, closedAtIso?: string): AlertHistoryItem {
  const cur = (sig.currency || "USD") as "USDT" | "USD" | "ARS";
  const won = sig.status === "WON";
  const invalidated = sig.status === "INVALIDATED";
  const pnl =
    typeof sig.pnlPercent === "number"
      ? `${sig.pnlPercent >= 0 ? "+" : ""}${sig.pnlPercent.toFixed(2)}%`
      : "";
  return {
    id: `closed:${sig.id}`,
    signalId: sig.id,
    kind: "signal_closed",
    symbol: sig.symbol,
    market: sig.market,
    timeframe: sig.timeframe,
    type: sig.type,
    status: sig.status,
    score: sig.score,
    entryPrice: sig.entryPrice,
    stopLoss: sig.stopLoss,
    takeProfit: sig.takeProfit,
    exitPrice: sig.exitPrice,
    pnlPercent: sig.pnlPercent,
    currency: cur,
    reasons: sig.reasons ?? [],
    title: won
      ? `TP Alcanzado (Ganada): ${sig.symbol}`
      : invalidated
        ? `Señal Invalidada: ${sig.symbol} (${sig.timeframe})`
        : `SL Alcanzado (Perdida): ${sig.symbol}`,
    subtitle: invalidated
      ? `${sig.reasons?.[0] || "Cierre de vela contradijo la tesis"} · Salida ${formatPrice(sig.exitPrice ?? sig.entryPrice, cur)} ${pnl ? `(${pnl})` : ""}`
      : `${sig.type} (${sig.timeframe}) cerrada en ${formatPrice(sig.exitPrice ?? sig.entryPrice, cur)} ${pnl ? `(${pnl})` : ""}`,
    variant: won ? "won" : "lost",
    timestamp: closedAtIso || new Date().toISOString(),
  };
}

function buildWhaleItem(w: WhaleEventPayload): AlertHistoryItem {
  const isBear = w.action === "SELL" || w.action === "EXIT_POSITION" || w.action === "PUT";
  const usdLabel =
    w.usdValue >= 1_000_000
      ? `$${(w.usdValue / 1_000_000).toFixed(2)}M`
      : `$${(w.usdValue / 1_000).toFixed(0)}K`;
  return {
    id: `whale:${w.id}`,
    signalId: w.id,
    kind: "whale_alert",
    symbol: w.symbol,
    market: w.category === "CRYPTO_WHALE" ? "CRYPTO" : "USA",
    timeframe: w.instrument,
    type: w.action,
    status: w.action,
    score: 100,
    entryPrice: w.usdValue,
    stopLoss: 0,
    takeProfit: 0,
    currency: "USD",
    reasons: [w.summary],
    title: `Ballena: ${w.whaleName} · ${w.action} ${w.symbol} (${usdLabel})`,
    subtitle: w.summary,
    variant: isBear ? "bear" : "bull",
    timestamp: w.occurredAt,
    href: "/whales",
  };
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const [isDemoSession, setIsDemoSession] = useState(false);
  const [lastEventSeq, setLastEventSeq] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [newsToasts, setNewsToasts] = useState<NewsToastItem[]>([]);
  const [history, setHistory] = useState<AlertHistoryItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());

  const prefsRef = useRef({ browserNotifEnabled: true, soundEnabled: true });
  const sessionStartedAtRef = useRef<number>(Date.now());
  const lastSoundAtRef = useRef<number>(0);
  const lastPopupAtRef = useRef<number>(0);

  // Load persisted read alert IDs from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(READ_STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as string[];
        if (Array.isArray(arr)) {
          setReadIds(new Set(arr.slice(-150)));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistReadIds = useCallback((next: Set<string>) => {
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(next).slice(-150)));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const refreshPrefs = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const b = Boolean(data?.config?.browserNotifEnabled ?? true);
      const s = Boolean(data?.config?.soundEnabled ?? true);
      setIsDemoSession(Boolean(data?.demoMode));
      setBrowserNotifEnabled(b);
      setSoundEnabled(s);
      prefsRef.current = { browserNotifEnabled: b, soundEnabled: s };
    } catch {
      // Keep defaults
    }
  }, []);

  // Hydrate persistent notification history sequentially to keep serverless Postgres connections <= 1
  const refreshHistory = useCallback(async () => {
    try {
      const items: AlertHistoryItem[] = [];

      const sigRes = await fetch("/api/signals?limit=20", { cache: "no-store" });
      if (sigRes.ok) {
        const data = await sigRes.json();
        const signals = (data?.signals ?? []) as Array<
          SignalEventPayload & { closedAt?: string | null }
        >;
        for (const sig of signals) {
          if (
            (sig.status === "WON" || sig.status === "LOST" || sig.status === "INVALIDATED") &&
            sig.closedAt
          ) {
            items.push(buildClosedItem(sig, sig.closedAt));
          }
          items.push(buildCreatedItem(sig));
        }
      }

      const whaleRes = await fetch("/api/whales?limit=10", { cache: "no-store" });
      if (whaleRes.ok) {
        const wData = await whaleRes.json();
        const whales = ((wData?.alerts ?? []) as WhaleEventPayload[]).filter(
          (w) => Number(w.usdValue) >= 10_000_000,
        );
        for (const w of whales) {
          items.push(buildWhaleItem(w));
        }
      }

      items.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
      setHistory(items.slice(0, 40));
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("Notification" in window) {
        setPermission(Notification.permission);
      } else {
        setPermission("unsupported");
      }
    }
    void refreshPrefs();
    void refreshHistory();
  }, [refreshPrefs, refreshHistory]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 12_000);
  }, []);

  const pushNewsToast = useCallback((item: Omit<NewsToastItem, "id">) => {
    const id = `news-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setNewsToasts((prev) => [{ ...item, id }, ...prev].slice(0, 3));
    setTimeout(() => {
      setNewsToasts((prev) => prev.filter((t) => t.id !== id));
    }, 14_000);
  }, []);

  const dispatchNativeAlert = useCallback(
    (title: string, body: string, variant: ToastItem["variant"], eventIso?: string) => {
      // Never pop up historical/pre-existing alerts from before the user entered the session
      if (eventIso) {
        const eventMs = new Date(eventIso).getTime();
        if (Number.isFinite(eventMs) && eventMs < sessionStartedAtRef.current - 60_000) {
          return;
        }
      }

      const now = Date.now();
      // Cooldown prevents overlapping sound/popup bursts if a batch scan finds multiple alerts at once
      if (prefsRef.current.soundEnabled && now - lastSoundAtRef.current > 4_000) {
        lastSoundAtRef.current = now;
        playSynthTone(variant);
      }
      if (
        prefsRef.current.browserNotifEnabled &&
        now - lastPopupAtRef.current > 3_500 &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        lastPopupAtRef.current = now;
        try {
          new Notification(title, {
            body,
            tag: `quant-terminal-${now}`,
          });
        } catch {
          // Ignore browser restrictions
        }
      }
    },
    [],
  );

  // Connect to Server-Sent Events stream (skipped in serverless DEMO_MODE to avoid holding lambdas open)
  useEffect(() => {
    if (isDemoSession) {
      setSseConnected(true);
      return;
    }
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      es = new EventSource("/api/events");

      es.onopen = () => {
        if (!disposed) setSseConnected(true);
      };

      es.onmessage = (ev) => {
        if (disposed) return;
        try {
          const parsed = JSON.parse(ev.data) as TerminalEvent | { kind: "connected" };
          if (parsed.kind === "signal_created") {
            const item = buildCreatedItem(parsed.data);
            setHistory((prev) =>
              [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 40),
            );
            const isFresh =
              new Date(item.timestamp).getTime() >= sessionStartedAtRef.current - 60_000;
            if (isFresh) {
              pushToast({
                kind: "signal_created",
                title: item.title,
                subtitle: item.subtitle,
                symbol: item.symbol,
                timeframe: item.timeframe,
                variant: item.variant,
              });
              dispatchNativeAlert(item.title, item.subtitle, item.variant, item.timestamp);
            }
            setLastEventSeq((n) => n + 1);
          } else if (parsed.kind === "signal_closed") {
            const item = buildClosedItem(parsed.data);
            setHistory((prev) =>
              [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 40),
            );
            pushToast({
              kind: "signal_closed",
              title: item.title,
              subtitle: item.subtitle,
              symbol: item.symbol,
              timeframe: item.timeframe,
              variant: item.variant,
            });
            dispatchNativeAlert(item.title, item.subtitle, item.variant);
            setLastEventSeq((n) => n + 1);
          } else if (parsed.kind === "whale_alert") {
            // Hard client-side guard: only true mega-whales >= $10M USD can notify or appear
            if (!Number.isFinite(parsed.data.usdValue) || parsed.data.usdValue < 10_000_000) {
              return;
            }
            const item = buildWhaleItem(parsed.data);
            setHistory((prev) =>
              [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 40),
            );
            const isFresh =
              new Date(item.timestamp).getTime() >= sessionStartedAtRef.current - 5 * 60_000;
            if (isFresh) {
              pushToast({
                kind: "whale_alert",
                title: item.title,
                subtitle: item.subtitle,
                href: "/whales",
                variant: item.variant,
              });
              dispatchNativeAlert(item.title, item.subtitle, item.variant, item.timestamp);
            }
            setLastEventSeq((n) => n + 1);
          } else if (parsed.kind === "news_alert") {
            const n = parsed.data as NewsEventPayload;
            pushNewsToast({
              symbol: n.symbol,
              shortHeadline: n.shortHeadline,
              source: n.source,
              impact: n.impact,
              sentiment: n.sentiment,
              eventTag: n.eventTag,
              url: n.url,
            });
            dispatchNativeAlert(
              `Noticias · ${n.shortHeadline}`,
              `${n.source} · ${n.sentiment === "BEARISH" ? "Impacto bajista" : n.sentiment === "BULLISH" ? "Impacto alcista" : "Breaking"}`,
              n.sentiment === "BEARISH" ? "bear" : n.sentiment === "BULLISH" ? "bull" : "info",
              n.publishedAt,
            );
            setLastEventSeq((seq) => seq + 1);
          } else if (parsed.kind === "price_alert") {
            const pa = parsed.data as PriceAlertEventPayload;
            const cur = (pa.currency || "USD") as "USDT" | "USD" | "ARS";
            const dirLabel = pa.direction === "BELOW" ? "bajó al objetivo" : "subió al objetivo";
            const title = `🔔 Alerta de Precio: ${pa.symbol}`;
            const subtitle = `${dirLabel} ${formatPrice(pa.targetPrice, cur)} (actual ${formatPrice(pa.triggeredPrice, cur)})${pa.note ? ` · ${pa.note}` : ""}`;
            pushToast({
              kind: "signal_created",
              title,
              subtitle,
              symbol: pa.symbol,
              timeframe: "1d",
              variant: pa.direction === "BELOW" ? "bull" : "info",
            });
            dispatchNativeAlert(title, subtitle, "info", pa.triggeredAt);
            setLastEventSeq((seq) => seq + 1);
          } else if (parsed.kind === "engine_status") {
            if ((parsed.data.createdCount ?? 0) > 0 || (parsed.data.closedCount ?? 0) > 0) {
              setLastEventSeq((n) => n + 1);
              void refreshHistory();
            }
          }
        } catch {
          // Ignore malformed event
        }
      };

      es.onerror = () => {
        if (disposed) return;
        setSseConnected(false);
        es?.close();
        reconnectTimer = setTimeout(connect, 5_000);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [dispatchNativeAlert, pushNewsToast, pushToast, refreshHistory, isDemoSession]);

  const markRead = useCallback(
    (alertId: string) => {
      setReadIds((prev) => {
        if (prev.has(alertId)) return prev;
        const next = new Set(prev);
        next.add(alertId);
        persistReadIds(next);
        return next;
      });
    },
    [persistReadIds],
  );

  const markAllRead = useCallback(() => {
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const item of history) {
        next.add(item.id);
      }
      persistReadIds(next);
      return next;
    });
  }, [history, persistReadIds]);

  const isRead = useCallback((alertId: string) => readIds.has(alertId), [readIds]);

  const unreadCount = useMemo(
    () => history.reduce((acc, item) => (readIds.has(item.id) ? acc : acc + 1), 0),
    [history, readIds],
  );

  const requestBrowserPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return "unsupported" as const;
    }
    const res = await Notification.requestPermission();
    setPermission(res);
    return res;
  }, []);

  const triggerTestDesktopAlert = useCallback(() => {
    const title = "QUANT TERMINAL · Alerta de Prueba";
    const body = "Las notificaciones de escritorio y sonido están activas correctamente.";
    pushToast({
      kind: "test",
      title,
      subtitle: body,
      variant: "info",
    });
    if (prefsRef.current.soundEnabled) {
      playSynthTone("info");
    }
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore
      }
    }
  }, [pushToast]);

  const triggerNewsToastPreview = useCallback(
    (item: Omit<NewsToastItem, "id">) => {
      pushNewsToast(item);
      if (prefsRef.current.soundEnabled) {
        playSynthTone(
          item.sentiment === "BEARISH"
            ? "bear"
            : item.sentiment === "BULLISH"
              ? "bull"
              : "info",
        );
      }
    },
    [pushNewsToast],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      permission,
      browserNotifEnabled,
      soundEnabled,
      sseConnected,
      lastEventSeq,
      history,
      unreadCount,
      isRead,
      markRead,
      markAllRead,
      refreshHistory,
      requestBrowserPermission,
      triggerTestDesktopAlert,
      triggerNewsToastPreview,
      refreshPrefs,
    }),
    [
      permission,
      browserNotifEnabled,
      soundEnabled,
      sseConnected,
      lastEventSeq,
      history,
      unreadCount,
      isRead,
      markRead,
      markAllRead,
      refreshHistory,
      requestBrowserPermission,
      triggerTestDesktopAlert,
      triggerNewsToastPreview,
      refreshPrefs,
    ],
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}

      {/* LEFT-SIDE Breaking News Compact Stack (separate from right-side signals/whales) */}
      {newsToasts.length > 0 && (
        <div className="fixed bottom-4 left-4 z-50 flex w-[calc(100vw-2rem)] max-w-[340px] flex-col gap-2 sm:left-[244px]">
          {newsToasts.map((n) => {
            const isBear = n.sentiment === "BEARISH";
            const isBull = n.sentiment === "BULLISH";
            return (
              <div
                key={n.id}
                className="rounded-xl border border-l-4 px-3.5 py-2.5 shadow-2xl backdrop-blur-md"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-main)",
                  borderLeftColor: isBear ? "#E11D48" : isBull ? "#059669" : "#F59E0B",
                  color: "var(--text-main)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Newspaper className="h-3.5 w-3.5 text-amber-400" />
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-400">
                      {n.impact === "CRITICAL" ? "URGENTE" : "NOTICIA"}
                    </span>
                    {n.eventTag && (
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {n.eventTag}
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                        isBear
                          ? "bg-rose-500/15 text-rose-400"
                          : isBull
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-zinc-500/15 text-zinc-400"
                      }`}
                    >
                      {isBear ? "↓ BAJISTA" : isBull ? "↑ ALCISTA" : "NEUTRAL"}
                    </span>
                  </div>
                  <button
                    onClick={() => setNewsToasts((prev) => prev.filter((t) => t.id !== n.id))}
                    className="rounded p-0.5 opacity-60 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Compact breaking summary (max 2 clean lines in toast) */}
                <div className="mt-1.5 line-clamp-2 text-xs font-bold leading-snug">
                  {n.shortHeadline}
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[10px]">
                  <span style={{ color: "var(--text-muted)" }}>{n.source}</span>
                  <div className="flex items-center gap-2.5 font-semibold">
                    {n.symbol && n.symbol !== "MACRO" && (
                      <Link
                        href={`/markets?symbol=${encodeURIComponent(n.symbol)}`}
                        onClick={() => setNewsToasts((prev) => prev.filter((t) => t.id !== n.id))}
                        style={{ color: "var(--accent-soft-text)" }}
                        className="hover:underline"
                      >
                        Ver gráfico →
                      </Link>
                    )}
                    <Link
                      href="/news"
                      onClick={() => setNewsToasts((prev) => prev.filter((t) => t.id !== n.id))}
                      style={{ color: "var(--text-body)" }}
                      className="hover:underline"
                    >
                      Noticias
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* RIGHT-SIDE Floating Terminal Toast Stack (Signals & Whales) */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2">
          {toasts.map((toast) => {
            const isPositive = toast.variant === "bull" || toast.variant === "won";
            const isNegative = toast.variant === "bear" || toast.variant === "lost";
            return (
              <div
                key={toast.id}
                className="flex items-start gap-3 rounded-xl border border-l-4 p-3.5 shadow-xl backdrop-blur-md"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-main)",
                  borderLeftColor: isPositive
                    ? "#059669"
                    : isNegative
                      ? "#E11D48"
                      : "#D97706",
                  color: "var(--text-main)",
                }}
              >
                <div className="mt-0.5 shrink-0">
                  {toast.variant === "won" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : toast.variant === "lost" ? (
                    <XCircle className="h-4 w-4 text-rose-500" />
                  ) : toast.variant === "bull" ? (
                    <TrendingUp className="h-4 w-4 text-emerald-500" />
                  ) : toast.variant === "bear" ? (
                    <TrendingDown className="h-4 w-4 text-rose-500" />
                  ) : (
                    <Bell className="h-4 w-4 text-amber-500" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold">{toast.title}</div>
                  <div
                    className="mt-0.5 font-mono text-[11px]"
                    style={{ color: "var(--text-body)" }}
                  >
                    {toast.subtitle}
                  </div>
                  {(toast.symbol || toast.href) && (
                    <Link
                      href={
                        toast.href ||
                        `/markets?symbol=${encodeURIComponent(toast.symbol || "")}${
                          toast.timeframe ? `&timeframe=${encodeURIComponent(toast.timeframe)}` : ""
                        }`
                      }
                      onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                      className="mt-1.5 inline-block font-mono text-[11px] font-semibold underline"
                      style={{ color: "var(--accent-soft-text)" }}
                    >
                      {toast.href === "/whales"
                        ? "Ver en Tracker de Ballenas →"
                        : `Abrir gráfico (${toast.timeframe || "1h"}) →`}
                    </Link>
                  )}
                </div>
                <button
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotifications debe usarse dentro de NotificationProvider");
  }
  return ctx;
}
