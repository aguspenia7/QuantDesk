"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Landmark,
  LayoutDashboard,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from "lucide-react";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { formatPercent, formatPrice, formatTimeAgo } from "@/lib/format";

const NAV_ITEMS = [
  { href: "/", label: "Inicio", desc: "Resumen y resultados", icon: LayoutDashboard, badge: null },
  { href: "/markets", label: "Gráficos en Vivo", desc: "Velas e indicadores", icon: BarChart3, badge: "LIVE" },
  { href: "/signals", label: "Radar de Señales", desc: "Oportunidades hoy", icon: Bell, badge: "AUTO" },
  { href: "/whales", label: "Ballenas", desc: "Fondos 13F y Crypto", icon: Landmark, badge: "13F" },
  { href: "/settings", label: "Ajustes", desc: "Alertas y Telegram", icon: Settings, badge: null },
] as const;

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { assets, ccl, sources, wsStatus, refreshPrices, loading } = useMarketData();
  const {
    permission,
    requestBrowserPermission,
    sseConnected,
    history,
    unreadCount,
    isRead,
    markRead,
    markAllRead,
  } = useNotifications();
  const [collapsed, setCollapsed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [clock, setClock] = useState("");
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [notifOpen]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClock(
        now.toLocaleTimeString("es-AR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }),
      );
    };
    updateClock();
    const t = setInterval(updateClock, 1000);
    return () => clearInterval(t);
  }, []);

  const btc = assets.find((a) => a.symbol === "BTCUSDT");
  const spy = assets.find((a) => a.symbol === "SPY");

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await refreshPrices();
    setTimeout(() => setRefreshing(false), 350);
  };

  return (
    <div className="flex min-h-screen text-zinc-200">
      {/* Modern Friendly Sidebar */}
      <aside
        className={`sticky top-0 flex h-screen flex-col border-r border-zinc-800/70 bg-[#101012]/95 backdrop-blur-xl transition-all duration-200 ${
          collapsed ? "w-[76px]" : "w-[252px]"
        }`}
      >
        {/* Brand */}
        <div className="flex h-16 items-center justify-between border-b border-zinc-800/60 px-4">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-emerald-400 text-zinc-950 shadow-lg shadow-amber-500/20">
              <Sparkles className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="leading-tight">
                <div className="text-sm font-bold tracking-tight text-white">
                  QuantDesk
                </div>
                <div className="text-[11px] font-medium text-zinc-400">
                  Monitor de Mercados
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800/80 hover:text-white"
            title={collapsed ? "Expandir menú" : "Colapsar menú"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1.5 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex items-center justify-between rounded-xl px-3 py-2.5 transition ${
                  active
                    ? "bg-gradient-to-r from-amber-500/20 to-emerald-500/10 text-white shadow-sm ring-1 ring-amber-400/30"
                    : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100"
                }`}
                title={collapsed ? item.label : undefined}
              >
                <span className="flex items-center gap-3 overflow-hidden">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                      active
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-zinc-800/60 text-zinc-400 group-hover:bg-zinc-800 group-hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  {!collapsed && (
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-[13px] font-semibold">{item.label}</div>
                      <div className="truncate text-[11px] text-zinc-500 group-hover:text-zinc-400">
                        {item.desc}
                      </div>
                    </div>
                  )}
                </span>
                {!collapsed && item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      item.badge === "LIVE"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : item.badge === "13F"
                          ? "bg-amber-500/15 text-amber-300"
                          : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Data Feeds Health Box (with bottom clearance so dev indicator never overlaps) */}
        <div className="border-t border-zinc-800/60 p-3 pb-12">
          {!collapsed ? (
            <div className="rounded-xl border border-zinc-800/70 bg-zinc-950/60 p-3 text-xs">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                <span>Conexión en vivo</span>
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Crypto (Binance)</span>
                  <span
                    className={`flex items-center gap-1.5 font-medium ${
                      wsStatus === "live"
                        ? "text-emerald-400"
                        : wsStatus === "connecting" || wsStatus === "reconnecting"
                          ? "text-amber-400"
                          : "text-rose-400"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        wsStatus === "live"
                          ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                          : "bg-amber-400"
                      }`}
                    />
                    {wsStatus === "live" ? "En vivo" : "Conectando"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Acciones USA</span>
                  <span className={sources.yahoo === "ok" ? "font-medium text-emerald-400" : "text-amber-400"}>
                    {sources.yahoo === "ok" ? "Activo" : "Caché"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Dólar CCL</span>
                  <span
                    className={sources.dolarapi === "ok" ? "font-medium text-emerald-400" : "text-amber-400"}
                  >
                    {sources.dolarapi === "ok" ? "Activo" : "Respaldo"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex justify-center" title={`Binance WS: ${wsStatus}`}>
              <Radio
                className={`h-4 w-4 ${wsStatus === "live" ? "text-emerald-400" : "text-amber-400"}`}
              />
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Friendly Topbar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-zinc-800/60 bg-[#101012]/85 px-6 backdrop-blur-xl">
          <div className="flex items-center gap-3 overflow-x-auto">
            {/* Dólar CCL Live Pill */}
            <div className="flex shrink-0 items-center gap-2 rounded-full border border-amber-400/25 bg-amber-500/10 px-3.5 py-1.5">
              <DollarSign className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-xs font-semibold text-amber-200">Dólar CCL</span>
              <span className="font-mono text-xs font-bold tabular-nums text-white">
                {ccl ? formatPrice(ccl.venta, "ARS") : loading ? "..." : "N/D"}
              </span>
              {ccl && (
                <span className="hidden text-[11px] text-amber-300/75 sm:inline">
                  Compra {formatPrice(ccl.compra, "ARS")}
                </span>
              )}
            </div>

            {/* Quick BTC Mini Ticker */}
            {btc && (
              <Link
                href="/markets?symbol=BTCUSDT"
                className="hidden shrink-0 items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3.5 py-1.5 transition hover:border-zinc-700 md:flex"
              >
                <span className="text-xs font-semibold text-zinc-400">Bitcoin</span>
                <span className="font-mono text-xs font-bold tabular-nums text-white">
                  {formatPrice(btc.price, "USDT")}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                    (btc.change24h ?? 0) >= 0
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {formatPercent(btc.change24h)}
                </span>
              </Link>
            )}

            {/* Quick SPY Mini Ticker */}
            {spy && (
              <Link
                href="/markets?symbol=SPY"
                className="hidden shrink-0 items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3.5 py-1.5 transition hover:border-zinc-700 lg:flex"
              >
                <span className="text-xs font-semibold text-zinc-400">S&amp;P 500</span>
                <span className="font-mono text-xs font-bold tabular-nums text-white">
                  {formatPrice(spy.price, "USD")}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                    (spy.change24h ?? 0) >= 0
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {formatPercent(spy.change24h)}
                </span>
              </Link>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {permission === "default" && (
              <button
                onClick={() => void requestBrowserPermission()}
                className="hidden items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 md:flex"
                title="Habilitar notificaciones nativas de escritorio"
              >
                <Bell className="h-3.5 w-3.5" />
                Activar Alertas PC
              </button>
            )}

            {/* Persistent Notification Center Button + Dropdown */}
            <div ref={notifRef} className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className={`relative flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  notifOpen
                    ? "border-amber-400/50 bg-amber-500/20 text-white"
                    : "border-zinc-800 bg-zinc-900/80 text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
                }`}
                title="Historial persistente de notificaciones"
              >
                <Bell className={`h-3.5 w-3.5 ${unreadCount > 0 ? "text-amber-400" : "text-zinc-400"}`} />
                <span className="hidden sm:inline">Alertas</span>
                {unreadCount > 0 && (
                  <span className="flex h-4 min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1.5 font-mono text-[10px] font-bold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="fixed inset-x-3 top-18 z-40 max-h-[78vh] overflow-hidden rounded-2xl border border-zinc-700/70 bg-[#16161A] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[430px]">
                  <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <Bell className="h-4 w-4 text-amber-400" />
                      <span className="text-sm font-bold text-white">
                        Notificaciones
                      </span>
                      <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                        {history.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-amber-400 hover:bg-zinc-800 hover:text-amber-300"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Marcar leídas
                        </button>
                      )}
                      <button
                        onClick={() => setNotifOpen(false)}
                        className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-[60vh] divide-y divide-zinc-800/70 overflow-y-auto">
                    {history.length === 0 ? (
                      <div className="px-6 py-12 text-center text-xs text-zinc-400">
                        Todavía no hay notificaciones guardadas. Cuando se detecte una oportunidad o movimiento de ballena aparecerá aquí.
                      </div>
                    ) : (
                      history.map((item) => {
                        const unread = !isRead(item.id);
                        return (
                          <div
                            key={item.id}
                            className={`px-4 py-3.5 transition hover:bg-zinc-800/40 ${
                              unread ? "bg-amber-500/[0.06]" : ""
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                  item.variant === "won" || item.variant === "bull"
                                    ? "bg-emerald-500/15 text-emerald-400"
                                    : "bg-rose-500/15 text-rose-400"
                                }`}
                              >
                                {item.variant === "won" ? (
                                  <CheckCircle2 className="h-4 w-4" />
                                ) : item.variant === "lost" ? (
                                  <XCircle className="h-4 w-4" />
                                ) : item.variant === "bull" ? (
                                  <TrendingUp className="h-4 w-4" />
                                ) : (
                                  <TrendingDown className="h-4 w-4" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-bold text-white">
                                    {item.title}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {unread && (
                                      <span className="h-2 w-2 rounded-full bg-amber-400" />
                                    )}
                                    <span className="text-[11px] text-zinc-400">
                                      {formatTimeAgo(item.timestamp)}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-1 text-xs text-zinc-300">
                                  {item.subtitle}
                                </div>
                                <div className="mt-2 flex items-center justify-between">
                                  <span className="text-[11px] text-zinc-500">
                                    {new Date(item.timestamp).toLocaleString("es-AR", {
                                      day: "2-digit",
                                      month: "2-digit",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                      hour12: false,
                                    })}
                                  </span>
                                  <Link
                                    href={
                                      item.href ||
                                      `/markets?symbol=${encodeURIComponent(item.symbol)}&timeframe=${encodeURIComponent(item.timeframe)}`
                                    }
                                    onClick={() => {
                                      markRead(item.id);
                                      setNotifOpen(false);
                                    }}
                                    className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
                                  >
                                    {item.kind === "whale_alert"
                                      ? "Ver en Ballenas →"
                                      : `Ver gráfico (${item.timeframe}) →`}
                                  </Link>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/60 px-4 py-2.5 text-xs">
                    <span className="text-zinc-400">Últimas 40 alertas guardadas</span>
                    <Link
                      href="/"
                      onClick={() => setNotifOpen(false)}
                      className="font-semibold text-amber-400 hover:text-amber-300"
                    >
                      Ver historial completo →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white disabled:opacity-50"
              title="Actualizar precios ahora"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-amber-400" : ""}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            <div
              className="hidden items-center gap-2 rounded-full border border-zinc-800/80 bg-zinc-950/70 px-3 py-1.5 font-mono text-xs tabular-nums text-zinc-400 sm:flex"
              title={sseConnected ? "Alertas en tiempo real conectadas" : "Reconectando..."}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  sseConnected ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {clock || "--:--:--"}
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
