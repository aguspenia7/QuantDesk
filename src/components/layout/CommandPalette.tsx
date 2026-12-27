"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Briefcase,
  FlaskConical,
  Landmark,
  LayoutDashboard,
  Newspaper,
  Search,
  Settings,
  Wallet,
  X,
} from "lucide-react";
import { useMarketData } from "@/components/providers/MarketDataProvider";
import { formatPercent, formatPrice } from "@/lib/format";

interface CommandItem {
  id: string;
  label: string;
  sublabel: string;
  badge?: string;
  badgeClass?: string;
  priceText?: string;
  changePct?: number | null;
  href: string;
  category: "NAV" | "ASSET";
}

const NAV_COMMANDS: CommandItem[] = [
  { id: "nav-home", label: "Resumen & Rendimiento", sublabel: "Panel principal y tasa de aciertos", href: "/", category: "NAV" },
  { id: "nav-markets", label: "Gráficos en Vivo", sublabel: "Velas TradingView, Volume Profile y SMC", href: "/markets", category: "NAV" },
  { id: "nav-signals", label: "Radar de Señales", sublabel: "Futuros Perpetuos Bybit e Inversión Macro en Acciones", href: "/signals", category: "NAV" },
  { id: "nav-backtest", label: "Backtest & Top Win Rate", sublabel: "Ranking de futuros con mayor Win Rate y simulador", href: "/backtest", category: "NAV" },
  { id: "nav-portfolio", label: "Cartera Simulada (USD / CEDEARs)", sublabel: "Simular $10K USD o $10M ARS en 30d, 2m, 6m y 1 año", href: "/portfolio", category: "NAV" },
  { id: "nav-trades", label: "Mis Operaciones & Cuenta Bybit", sublabel: "Saldo disponible, PyG en vivo y calculadora de riesgo", href: "/trades", category: "NAV" },
  { id: "nav-news", label: "Noticias de Mercado (Wire)", sublabel: "Titulares en español de Crypto, USA y CEDEARs", href: "/news", category: "NAV" },
  { id: "nav-whales", label: "Ballenas & Portafolios 13F", sublabel: "Mega-órdenes >= $10M USD", href: "/whales", category: "NAV" },
  { id: "nav-settings", label: "Ajustes & Temas", sublabel: "Grafito / Arena / Salvia, Bybit y Telegram", href: "/settings", category: "NAV" },
];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { assets } = useMarketData();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();

    const matchedNav = NAV_COMMANDS.filter((n) => {
      if (!q) return true;
      return n.label.toLowerCase().includes(q) || n.sublabel.toLowerCase().includes(q);
    });

    const matchedAssets: CommandItem[] = assets
      .filter((a) => {
        if (!q) return false;
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.displayName.toLowerCase().includes(q) ||
          (a.baseSymbol?.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 14)
      .map((a) => ({
        id: `asset-${a.id}`,
        label: a.symbol,
        sublabel: a.displayName,
        badge:
          a.market === "STOCK_FUTURES"
            ? "FUT. ACCIÓN"
            : a.market === "CEDEAR"
              ? `CEDEAR ${a.cedearRatio}:1`
              : a.market,
        badgeClass:
          a.market === "CRYPTO"
            ? "bg-violet-500/15 text-violet-300"
            : a.market === "STOCK_FUTURES"
              ? "bg-sky-500/15 text-sky-400"
              : a.market === "USA"
                ? "bg-teal-500/15 text-teal-300"
                : "bg-amber-500/15 text-amber-400",
        priceText: formatPrice(a.price, a.currency),
        changePct: a.change24h,
        href: `/markets?symbol=${encodeURIComponent(a.symbol)}`,
        category: "ASSET",
      }));

    // When query is present, prioritize matching assets first so typing "nbis" jumps straight to NBIS!
    return q ? [...matchedAssets, ...matchedNav] : matchedNav;
  }, [query, assets]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length > 0 ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          items.length > 0 ? (prev - 1 + items.length) % items.length : 0,
        );
      } else if (e.key === "Enter" && items[selectedIndex]) {
        e.preventDefault();
        router.push(items[selectedIndex].href);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, selectedIndex, router, onClose]);

  if (!open) return null;

  const getNavIcon = (id: string) => {
    switch (id) {
      case "nav-home":
        return <LayoutDashboard className="h-4 w-4 text-amber-400" />;
      case "nav-markets":
        return <BarChart3 className="h-4 w-4 text-emerald-400" />;
      case "nav-signals":
        return <Bell className="h-4 w-4 text-amber-400" />;
      case "nav-backtest":
        return <FlaskConical className="h-4 w-4 text-violet-400" />;
      case "nav-portfolio":
        return <Briefcase className="h-4 w-4 text-amber-400" />;
      case "nav-trades":
        return <Wallet className="h-4 w-4 text-emerald-400" />;
      case "nav-news":
        return <Newspaper className="h-4 w-4 text-sky-400" />;
      case "nav-whales":
        return <Landmark className="h-4 w-4 text-amber-400" />;
      default:
        return <Settings className="h-4 w-4 text-muted" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="surface-card w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl"
        style={{ backgroundColor: "var(--bg-card)", color: "var(--text-main)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 border-b px-4 py-3.5"
          style={{ borderColor: "var(--border-main)" }}
        >
          <Search className="h-4 w-4 shrink-0 text-amber-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscá cualquier activo (NVDA, NBIS, RKLB, BTC...) o sección..."
            className="w-full bg-transparent text-sm text-main placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:text-main"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-muted">
              No se encontraron activos ni secciones para &ldquo;{query}&rdquo;.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    router.push(item.href);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition"
                  style={
                    active
                      ? { backgroundColor: "var(--accent-soft-bg)" }
                      : undefined
                  }
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {item.category === "NAV" ? (
                      getNavIcon(item.id)
                    ) : (
                      <BarChart3 className="h-4 w-4 shrink-0 text-amber-400" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono text-xs font-bold text-main">
                          {item.label}
                        </span>
                        {item.badge && (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${item.badgeClass}`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-muted">{item.sublabel}</div>
                    </div>
                  </div>

                  {item.priceText && (
                    <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                      <div className="font-bold text-main">{item.priceText}</div>
                      {item.changePct !== undefined && item.changePct !== null && (
                        <div
                          className={`text-[10px] font-semibold ${
                            item.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {formatPercent(item.changePct)}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div
          className="flex items-center justify-between border-t px-4 py-2 text-[10px] text-muted"
          style={{
            backgroundColor: "var(--bg-subtle)",
            borderColor: "var(--border-main)",
          }}
        >
          <span>↑↓ navegar · Enter abrir · Esc cerrar</span>
          <span className="font-mono">{assets.length} activos indexados</span>
        </div>
      </div>
    </div>
  );
}
