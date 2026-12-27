"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  FlaskConical,
  Landmark,
  LayoutDashboard,
  Menu,
  Newspaper,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { useNotifications } from "@/components/providers/NotificationProvider";
import { useAppTheme } from "@/components/providers/ThemeProvider";
import { formatPercent, formatPrice, formatTimeAgo } from "@/lib/format";

const NAV_ITEMS = [
  { href: "/", label: "Resumen", icon: LayoutDashboard, badge: null },
  { href: "/markets", label: "Gráficos", icon: BarChart3, badge: "LIVE" },
  { href: "/signals", label: "Señales", icon: Bell, badge: null },
  { href: "/backtest", label: "Backtest", icon: FlaskConical, badge: "SIM" },
  { href: "/portfolio", label: "Cartera Simulada", icon: Briefcase, badge: "1A" },
  { href: "/trades", label: "Mis Operaciones", icon: Wallet, badge: "BYBIT" },
  { href: "/news", label: "Noticias", icon: Newspaper, badge: "WIRE" },
  { href: "/whales", label: "Ballenas", icon: Landmark, badge: "13F" },
  { href: "/settings", label: "Ajustes", icon: Settings, badge: null },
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
  const { isDark } = useAppTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [clock, setClock] = useState("");
  const notifRef = useRef<HTMLDivElement | null>(null);

  // Global Ctrl+K / Cmd+K shortcut for instant Command Palette
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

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
    <div
      className="flex min-h-screen transition-colors duration-200"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-main)" }}
    >
      {/* Mobile Responsive Sidebar Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="fixed inset-0 bg-black/65 backdrop-blur-xs" />
          <aside
            className="relative z-10 flex h-full w-[250px] flex-col border-r border-zinc-800 bg-[#18181B] text-zinc-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-15 items-center justify-between border-b border-white/[0.06] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-emerald-400 text-zinc-950">
                  <Sparkles className="h-4 w-4" />
                </div>
                <span className="text-sm font-bold text-zinc-50">QuantDesk</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.07] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                      active
                        ? "bg-white/[0.09] text-white"
                        : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`h-4 w-4 ${active ? "text-amber-400" : "text-zinc-400"}`} />
                      <span className="font-semibold">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Modelo 4 Hybrid Executive: Sleek Matte Charcoal Sidebar (Desktop) */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-zinc-800/80 bg-[#18181B] text-zinc-200 transition-all duration-200 lg:flex ${
          collapsed ? "w-[72px]" : "w-[228px]"
        }`}
      >
        {/* Brand */}
        <div className="flex h-15 items-center justify-between border-b border-white/[0.06] px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-emerald-400 text-zinc-950 shadow-sm">
              <Sparkles className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="leading-none">
                <div className="text-[14px] font-bold tracking-tight text-zinc-50">
                  QuantDesk
                </div>
                <div className="mt-1 text-[10px] font-medium tracking-wide text-zinc-400">
                  QUANT TERMINAL
                </div>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100"
            title={collapsed ? "Expandir menú" : "Colapsar menú"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Minimalist Navigation */}
        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                  active
                    ? "bg-white/[0.09] text-white shadow-sm ring-1 ring-white/[0.08]"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                }`}
                title={collapsed ? item.label : undefined}
              >
                {active && (
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-amber-400" />
                )}
                <span className="flex items-center gap-3 overflow-hidden">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition ${
                      active ? "text-amber-400" : "text-zinc-400 group-hover:text-zinc-200"
                    }`}
                  />
                  {!collapsed && <span className="truncate font-semibold">{item.label}</span>}
                </span>
                {!collapsed && item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
                      item.badge === "LIVE"
                        ? "bg-emerald-500/15 text-emerald-300"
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

        {/* Compact Live Feed Status */}
        <div className="border-t border-white/[0.06] p-3 pb-12">
          {!collapsed ? (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3 text-[11px]">
              <div className="mb-2 flex items-center justify-between font-semibold text-zinc-400">
                <span>Feeds en vivo</span>
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Crypto</span>
                  <span
                    className={`flex items-center gap-1.5 font-medium ${
                      wsStatus === "live" ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        wsStatus === "live" ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                    />
                    {wsStatus === "live" ? "En vivo" : "Conectando"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">USA · CCL</span>
                  <span
                    className={
                      sources.yahoo === "ok" && sources.dolarapi === "ok"
                        ? "font-medium text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {sources.yahoo === "ok" ? "Activo" : "Caché"}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex justify-center" title={`Crypto WS: ${wsStatus}`}>
              <Radio
                className={`h-4 w-4 ${wsStatus === "live" ? "text-emerald-400" : "text-amber-400"}`}
              />
            </div>
          )}
        </div>
      </aside>

      {/* Main Luminous Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimalist Theme-Aware Topbar */}
        <header
          className="sticky top-0 z-20 flex h-15 items-center justify-between gap-3 border-b px-5 backdrop-blur-md transition-colors duration-200"
          style={{
            backgroundColor: "var(--bg-topbar)",
            borderColor: "var(--border-main)",
          }}
        >
          {/* Left: Mobile Menu + Clean Market Pills */}
          <div className="flex items-center gap-2.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex shrink-0 items-center justify-center rounded-xl border p-2 lg:hidden"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-main)",
                color: "var(--text-main)",
              }}
              title="Abrir menú"
            >
              <Menu className="h-4 w-4" />
            </button>
            {/* Dólar CCL */}
            <div
              className="flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5"
              style={{
                backgroundColor: "var(--accent-soft-bg)",
                borderColor: "var(--accent-ring)",
              }}
              title={ccl ? `Compra ${formatPrice(ccl.compra, "ARS")} · Venta ${formatPrice(ccl.venta, "ARS")}` : "Dólar Contado con Liquidación"}
            >
              <DollarSign className="h-3.5 w-3.5" style={{ color: "var(--accent-soft-text)" }} />
              <span className="text-xs font-semibold" style={{ color: "var(--accent-soft-text)" }}>
                CCL
              </span>
              <span className="font-mono text-xs font-bold tabular-nums" style={{ color: "var(--text-main)" }}>
                {ccl ? formatPrice(ccl.venta, "ARS") : loading ? "..." : "N/D"}
              </span>
            </div>

            {/* BTC Mini Pill */}
            {btc && (
              <Link
                href="/markets?symbol=BTCUSDT"
                className="hidden shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 transition md:flex"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-main)",
                }}
              >
                <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  BTC
                </span>
                <span className="font-mono text-xs font-bold tabular-nums" style={{ color: "var(--text-main)" }}>
                  {formatPrice(btc.price, "USDT")}
                </span>
                <span
                  className="rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: (btc.change24h ?? 0) >= 0 ? "var(--bull-bg)" : "var(--bear-bg)",
                    color: (btc.change24h ?? 0) >= 0 ? "var(--bull-text)" : "var(--bear-text)",
                  }}
                >
                  {formatPercent(btc.change24h)}
                </span>
              </Link>
            )}

            {/* SPY Mini Pill */}
            {spy && (
              <Link
                href="/markets?symbol=SPY"
                className="hidden shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 transition lg:flex"
                style={{
                  backgroundColor: "var(--bg-card)",
                  borderColor: "var(--border-main)",
                }}
              >
                <span className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
                  SPY
                </span>
                <span className="font-mono text-xs font-bold tabular-nums" style={{ color: "var(--text-main)" }}>
                  {formatPrice(spy.price, "USD")}
                </span>
                <span
                  className="rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: (spy.change24h ?? 0) >= 0 ? "var(--bull-bg)" : "var(--bear-bg)",
                    color: (spy.change24h ?? 0) >= 0 ? "var(--bull-text)" : "var(--bear-text)",
                  }}
                >
                  {formatPercent(spy.change24h)}
                </span>
              </Link>
            )}
          </div>

          {/* Right: Quick Search Ctrl+K + Alerts + Refresh + Clock */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-main)",
                color: "var(--text-muted)",
              }}
              title="Búsqueda rápida de activos y vistas (Ctrl + K)"
            >
              <Search className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden md:inline">Buscar...</span>
              <kbd
                className="hidden rounded px-1.5 py-0.5 font-mono text-[10px] font-bold sm:inline"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-body)",
                }}
              >
                Ctrl K
              </kbd>
            </button>
            {permission === "default" && (
              <button
                onClick={() => void requestBrowserPermission()}
                className="hidden items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition xl:flex"
                style={{
                  backgroundColor: "var(--accent-soft-bg)",
                  borderColor: "var(--accent-ring)",
                  color: "var(--accent-soft-text)",
                }}
                title="Habilitar notificaciones nativas de escritorio"
              >
                <Bell className="h-3.5 w-3.5" />
                Alertas PC
              </button>
            )}

            {/* Persistent Notification Center */}
            <div ref={notifRef} className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                style={{
                  backgroundColor: notifOpen ? "var(--accent-soft-bg)" : "var(--bg-card)",
                  borderColor: notifOpen ? "var(--accent-ring)" : "var(--border-main)",
                  color: "var(--text-main)",
                }}
                title="Historial persistente de notificaciones"
              >
                <Bell
                  className="h-3.5 w-3.5"
                  style={{ color: unreadCount > 0 ? "var(--accent-soft-text)" : "var(--text-muted)" }}
                />
                <span className="hidden md:inline">Alertas</span>
                {unreadCount > 0 && (
                  <span className="flex h-4 min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1.5 font-mono text-[10px] font-bold text-white">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  className="fixed inset-x-3 top-17 z-40 max-h-[78vh] overflow-hidden rounded-2xl border shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[420px]"
                  style={{
                    backgroundColor: "var(--bg-card)",
                    borderColor: "var(--border-main)",
                    color: "var(--text-main)",
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-4 py-3"
                    style={{ borderColor: "var(--border-main)" }}
                  >
                    <div className="flex items-center gap-2">
                      <Bell className="h-4 w-4" style={{ color: "var(--accent-soft-text)" }} />
                      <span className="text-sm font-bold">Notificaciones</span>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[11px]"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-body)",
                        }}
                      >
                        {history.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition"
                          style={{ color: "var(--accent-soft-text)" }}
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Leídas
                        </button>
                      )}
                      <button
                        onClick={() => setNotifOpen(false)}
                        className="rounded-lg p-1 transition"
                        style={{ color: "var(--text-muted)" }}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="max-h-[58vh] overflow-y-auto">
                    {history.length === 0 ? (
                      <div
                        className="px-6 py-12 text-center text-xs"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Todavía no hay notificaciones guardadas. Cuando se detecte una señal o movimiento de ballena aparecerá aquí.
                      </div>
                    ) : (
                      history.map((item) => {
                        const unread = !isRead(item.id);
                        const isPositive = item.variant === "won" || item.variant === "bull";
                        return (
                          <div
                            key={item.id}
                            className="border-b px-4 py-3.5 transition"
                            style={{
                              borderColor: "var(--border-soft)",
                              backgroundColor: unread ? "var(--accent-soft-bg)" : "transparent",
                            }}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                                style={{
                                  backgroundColor: isPositive ? "var(--bull-bg)" : "var(--bear-bg)",
                                  color: isPositive ? "var(--bull-text)" : "var(--bear-text)",
                                }}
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
                                  <span
                                    className="truncate text-xs font-bold"
                                    style={{ color: "var(--text-main)" }}
                                  >
                                    {item.title}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {unread && (
                                      <span className="h-2 w-2 rounded-full bg-amber-500" />
                                    )}
                                    <span
                                      className="text-[11px]"
                                      style={{ color: "var(--text-muted)" }}
                                    >
                                      {formatTimeAgo(item.timestamp)}
                                    </span>
                                  </div>
                                </div>
                                <div
                                  className="mt-1 text-xs"
                                  style={{ color: "var(--text-body)" }}
                                >
                                  {item.subtitle}
                                </div>
                                <div className="mt-2 flex items-center justify-between">
                                  <span
                                    className="text-[11px]"
                                    style={{ color: "var(--text-muted)" }}
                                  >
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
                                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold transition"
                                    style={{
                                      backgroundColor: "var(--accent-soft-bg)",
                                      color: "var(--accent-soft-text)",
                                    }}
                                  >
                                    {item.kind === "whale_alert"
                                      ? "Ver Ballenas →"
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

                  <div
                    className="flex items-center justify-between border-t px-4 py-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      borderColor: "var(--border-main)",
                    }}
                  >
                    <span style={{ color: "var(--text-muted)" }}>Últimas 40 alertas</span>
                    <Link
                      href="/"
                      onClick={() => setNotifOpen(false)}
                      className="font-semibold"
                      style={{ color: "var(--accent-soft-text)" }}
                    >
                      Ver historial →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="flex items-center justify-center rounded-full border p-2 transition disabled:opacity-50"
              style={{
                backgroundColor: "var(--bg-card)",
                borderColor: "var(--border-main)",
                color: "var(--text-body)",
              }}
              title="Actualizar precios ahora"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                style={refreshing ? { color: "var(--accent-soft-text)" } : undefined}
              />
            </button>

            <div
              className="hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 font-mono text-[11px] tabular-nums sm:flex"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderColor: "var(--border-main)",
                color: "var(--text-muted)",
              }}
              title={sseConnected ? "Alertas en tiempo real conectadas" : "Reconectando..."}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sseConnected
                    ? isDark
                      ? "bg-emerald-400"
                      : "bg-emerald-600"
                    : "bg-amber-500"
                }`}
              />
              {clock || "--:--:--"}
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-5 lg:p-6">{children}</main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
